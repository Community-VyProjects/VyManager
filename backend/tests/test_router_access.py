"""Router access set up by VyManager: the plan, the staged commit, the SSH login and the removal (#2166)."""

import asyncio
import copy
import json
import threading
from types import SimpleNamespace
from typing import Any

import asyncssh
import pytest
import requests
from fastapi import HTTPException

import candidate_state
import commit_confirm_state
import config_commits
import config_revisions
import device_keys
import router_access
import router_save
import ssh_key_manager
import vyos_service
from config_candidate import kinds, tree
from pyvyos.core.rest_client import ApiResponse
from tests import test_staged_save as staged_save
from tests.test_staged_save import CHECKED, SENTINEL, batch, reply
from utils import api_cert
from utils.ssh import SshHostKeyRejected

_master_key, stored = staged_save._master_key, staged_save.stored

ROW = "inst2166"
HOST = "r-access.lab"
ROUTER = f"{HOST}:443"
KEY_NAME = f"vymanager-{ROW}"
ALICE = commit_confirm_state.Actor(user_id="u-alice", name="Alice", org_id="org-1")
BOB = commit_confirm_state.Actor(user_id="u-bob", name="Bob", org_id="org-1")
# A stored keypair whose private key does not open: enough for whatever only reads the public key.
KEYPAIR = router_access.Keypair(public_key="ssh-ed25519 AAAAbody", encrypted_private_key="enc", nonce="nonce")


def _opening_keypair():
    with pytest.MonkeyPatch.context() as patched:
        patched.setenv("SSH_ENCRYPTION_KEY", staged_save.KEY_A)
        return router_access.Keypair(**router_access.generate_keypair(ROW))


# One that opens under the tests' master key, and the body of its public key.
OPENS = _opening_keypair()
BODY = OPENS.public_key.split()[1]

GRAPHQL_OPS = [
    {"op": "set", "path": ["service", "https", "api", "graphql"]},
    {"op": "set", "path": ["service", "https", "api", "graphql", "authentication", "type", "key"]},
]
KEYS = ["system", "login", "user", "vymanager", "authentication", "public-keys"]


def ssh_ops(body, name=KEY_NAME):
    return [
        {"op": "set", "path": [*KEYS, name, "type", "ssh-ed25519"]},
        {"op": "set", "path": [*KEYS, name, "key", body]},
    ]


def config(graphql: Any = "absent", keys: Any = None) -> Any:
    """A router's config: ``graphql`` absent or the node's content; ``keys`` the managed user's, None for no such user."""
    api = {"keys": {"id": {"lab": {"key": "k"}}}}
    if graphql != "absent":
        api["graphql"] = graphql
    users = {"vyos": {"authentication": {"encrypted-password": "$6$x"}}}
    if keys is not None:
        users["vymanager"] = {"authentication": {"public-keys": keys} if keys else {}}
    return {"service": {"https": {"api": api}}, "system": {"host-name": "lab", "login": {"user": users}}}


def row(username=None, keypair=None, configured=False, instance_id=ROW):
    return router_access.Row(
        instance_id=instance_id, host=HOST, ssh_port=22, ssh_username=username,
        public_key=keypair and keypair.public_key,
        encrypted_private_key=keypair and keypair.encrypted_private_key,
        key_nonce=keypair and keypair.nonce,
        key_configured=configured,
    )


def held(body="AAAAbody", key_type="ssh-ed25519"):
    return {"type": key_type, "key": body}


# ---------------------------------------------------------------------------
# The plan
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("graphql, needed", [
    ("absent", True),
    ({}, False),  # a bare node is GraphQL enabled
    ({"authentication": {"type": "token"}}, False),  # the administrator's own choice is left alone
    ({"authentication": {"type": "key"}}, False),
])
def test_graphql_is_needed_only_when_the_node_is_absent(graphql, needed):
    change = router_access.plan(config(graphql=graphql), "1.5", row())[0]

    assert (change.id, change.needed) == ("graphql", needed)
    # Nothing would be sent for a node that is there: no command is shown as if it were on the router.
    assert change.commands == ([
        "set service https api graphql", "set service https api graphql authentication type key",
    ] if needed else [])


@pytest.mark.parametrize("keys, keypair, needed", [
    (None, OPENS, True),  # no such user
    ({}, OPENS, True),  # the user with no key
    ({"other": held(BODY)}, OPENS, True),  # the user with another instance's key only
    ({KEY_NAME: held(BODY)}, OPENS, False),
    ({KEY_NAME: held(BODY), "other": held("AAAAother")}, OPENS, False),
    ({KEY_NAME: held("AAAAolder")}, OPENS, True),  # another body under this instance's name
    ({KEY_NAME: held(BODY, key_type="ssh-rsa")}, OPENS, True),
    ({KEY_NAME: {"type": "ssh-ed25519"}}, OPENS, True),  # the name with no body
    ({KEY_NAME: held()}, KEYPAIR, True),  # the row's key does not open: it will be replaced
    ({KEY_NAME: held(BODY)}, None, True),  # the row holds no key: the one on the router is nobody's
])
def test_the_ssh_change_is_needed_unless_the_router_holds_the_rows_key(keys, keypair, needed):
    changes = router_access.plan(config(keys=keys), "1.5", row(keypair=keypair))

    assert [change.id for change in changes] == ["graphql", "ssh"]
    assert changes[1].needed is needed


def test_the_plan_shows_the_stored_key_and_a_placeholder_before_there_is_one():
    stored_key = router_access.plan(config(), "1.5", row(keypair=OPENS))[1]
    no_key = router_access.plan(config(), "1.5", row())[1]

    assert stored_key.commands == [
        f"set system login user vymanager authentication public-keys {KEY_NAME} type ssh-ed25519",
        f"set system login user vymanager authentication public-keys {KEY_NAME} key {BODY}",
    ]
    assert no_key.commands[1] == f"set system login user vymanager authentication public-keys {KEY_NAME} key <key>"
    on_router = router_access.plan(config(keys={KEY_NAME: held(BODY)}), "1.5", row(keypair=OPENS))[1]
    assert (on_router.needed, on_router.commands) == (False, [])
    # A key that does not open is not shown: the commands are those of the key that will replace it.
    unopened = router_access.plan(config(keys={KEY_NAME: held()}), "1.5", row(keypair=KEYPAIR))[1]
    assert unopened.needed is True and unopened.commands == no_key.commands


@pytest.mark.parametrize("master_key", [None, "22" * 32])
def test_a_key_stored_under_another_master_key_is_not_usable(monkeypatch, master_key):
    """A backup restored onto a host with another ``SSH_ENCRYPTION_KEY``."""
    assert router_access.usable_keypair(row(keypair=OPENS)) == OPENS
    if master_key is None:
        monkeypatch.delenv("SSH_ENCRYPTION_KEY")
    else:
        monkeypatch.setenv("SSH_ENCRYPTION_KEY", master_key)

    assert router_access.usable_keypair(row(keypair=OPENS)) is None
    assert router_access.plan(config(keys={KEY_NAME: held(BODY)}), "1.5", row(keypair=OPENS))[1].needed is True


def test_the_plan_of_a_row_with_its_own_user_does_not_open_its_key(monkeypatch):
    monkeypatch.setattr(router_access, "open_private_key", lambda *args: pytest.fail("opened"))

    assert [change.id for change in router_access.plan(config(), "1.5", row(username="netops", keypair=KEYPAIR))] == ["graphql"]


def test_a_row_stores_a_keypair_only_when_it_stores_all_of_it():
    whole = row(keypair=KEYPAIR)

    assert whole.keypair == KEYPAIR
    assert [
        router_access.Row(**{**vars(whole), column: None}).keypair
        for column in ("public_key", "encrypted_private_key", "key_nonce")
    ] == [None, None, None]


@pytest.mark.parametrize("username, offered", [(None, True), ("vymanager", True), ("netops", False)])
def test_no_ssh_change_is_offered_for_a_user_of_the_administrators_own(username, offered):
    changes = router_access.plan(config(), "1.5", row(username=username))

    assert ("ssh" in [change.id for change in changes]) is offered
    assert row(username=username).custom_user is not offered


# ---------------------------------------------------------------------------
# The operations
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("version", ["1.4.3", "1.5"])
def test_the_operations_are_the_builders_paths_on_both_versions(version):
    assert router_access.graphql_operations(version) == GRAPHQL_OPS
    assert router_access.ssh_operations(version, ROW, "AAAAbody") == ssh_ops("AAAAbody")


@pytest.mark.parametrize("version", ["1.4.3", "1.5"])
@pytest.mark.parametrize("keys, operations", [
    (None, []),
    ({}, []),
    ({"other": held()}, []),
    ({KEY_NAME: held()}, [{"op": "delete", "path": ["system", "login", "user", "vymanager"]}]),
    ({KEY_NAME: held(), "other": held()}, [{"op": "delete", "path": [*KEYS, KEY_NAME]}]),
])
def test_the_removal_takes_the_key_and_the_user_with_its_last_key(version, keys, operations):
    assert router_access.removal_operations(config(keys=keys), version, ROW) == operations


# ---------------------------------------------------------------------------
# A router, a row store and an SSH server to run against
# ---------------------------------------------------------------------------

def answered(status: int, result: Any = None, error: Any = False) -> Any:
    return ApiResponse(status=status, request={}, result=result, error=error)


def unanswered(status: int) -> Any:
    return answered(status, error="HTTP Error")


def config_text(node: Any, depth: int = 0) -> str:
    """A config as ``show configuration`` prints it."""
    lines = []
    for name, value in node.items():
        pad = "    " * depth
        if isinstance(value, dict):
            lines += [f"{pad}{name} {{", config_text(value, depth + 1), f"{pad}}}"]
        else:
            lines += [f'{pad}{name} "{item}"' for item in (value if isinstance(value, list) else [value])]
    return "\n".join(line for line in lines if line)


class Router:
    """The service's device: holds a config, checks a staged save and commits operations into the config.

    ``live`` is what it runs and ``saved`` its boot config. A test that sets ``live`` gives it a router that has that saved.
    """

    def __init__(self, live, version):
        self.live = live
        self.saves: Any = []
        # What a save answers in place of being carried out.
        self.save_answer: Any = None
        self.known = kinds.kinds_for(version)
        self.hostname = HOST
        self.checks, self.commits, self.reads = [], [], 0
        # What the next check, commit or read answers in place of being carried out.
        self.check_answer: Any = None
        self.commit_answer: Any = None
        self.read_answer: Any = None
        self.on_check: Any = lambda: None
        self.on_read: Any = lambda: None

    @property
    def live(self):
        return self._live

    @live.setter
    def live(self, config):
        self._live = config
        self.saved: Any = copy.deepcopy(config)

    def show(self, path=None):
        self.reads += 1
        self.on_read()
        if isinstance(self.read_answer, Exception):
            raise self.read_answer
        if self.read_answer is not None:
            return self.read_answer
        if path == ["configuration"]:
            return answered(200, config_text(self.live))
        if path is not None and path[0] == "file":
            return answered(200, f"FILE DATA\n{config_text(self.saved)}\n// vyos-config-version: \"x\"\n")
        return answered(200, json.dumps(self.live))

    def config_file_save(self, file=None):
        if self.save_answer is not None:
            return self.save_answer
        self.saved = copy.deepcopy(self.live)
        self.saves.append(self.saved)
        return reply()

    def configure_multiple_op(self, op_path: Any = None):
        if op_path[-1] == SENTINEL:
            self.checks.append(op_path[:-1])
            self.on_check()
            return self.check_answer or reply(CHECKED)
        self.commits.append(op_path)
        if isinstance(self.commit_answer, Exception):
            raise self.commit_answer
        if self.commit_answer is not None:
            return self.commit_answer
        # Another object than before the commit, and not saved.
        self._live = copy.deepcopy(self._live)
        for operation in op_path:
            tree.apply_operation(self._live, self.known, operation)
        return reply()


def service(live=None, version="1.5", commit_confirm=False, instance_id=ROW) -> Any:
    svc: Any = vyos_service.VyOSService(vyos_service.VyOSDeviceConfig(
        hostname=HOST, apikey="k", version=version, instance_id=instance_id, commit_confirm_enabled=commit_confirm,
    ))
    svc.device = Router(config() if live is None else live, version)
    return svc


class RowStore:
    """Records the writes with the row each was made for; one named in ``gone`` finds no row to write."""

    def __init__(self, events, gone=()):
        self.events = events
        self.gone = gone
        self.keypair: Any = None
        self.rows: Any = {}
        # The row as the run said it left it.
        self.left: Any = None

    def _write(self, name, the_row):
        if name in self.gone:
            return False
        self.events.append(name)
        self.rows[name] = the_row
        return True

    async def save_keypair(self, row, keypair):
        written = self._write("save_keypair", row)
        if written:
            self.keypair = keypair
        return written

    async def key_works(self, row):
        return self._write("key_works", row)

    async def key_off(self, row):
        return self._write("key_off", row)

    async def clear_key(self, row):
        return self._write("clear_key", row)


@pytest.fixture
def events():
    return []


@pytest.fixture
def ssh(monkeypatch, events):
    """The SSH server the login is tried against: ``ssh.error`` is raised in place of a login."""
    server = SimpleNamespace(error=None, logins=[], closed=0)

    async def connect(**kwargs):
        events.append("ssh")
        server.logins.append(kwargs)
        if server.error is not None:
            raise server.error

        async def wait_closed():
            events.append("ssh closed")

        return SimpleNamespace(close=lambda: setattr(server, "closed", server.closed + 1), wait_closed=wait_closed)

    monkeypatch.setattr(router_access, "connect_ssh", connect)
    return server


@pytest.fixture
def history(monkeypatch):
    entries = []
    monkeypatch.setattr(config_commits, "record", lambda **entry: entries.append(entry))
    return entries


def open_conn():
    raise AssertionError("the fake SSH server pins nothing")


def provision(svc, the_row, events, accepted=("graphql", "ssh"), test_ssh=False, gone=()):
    store = RowStore(events, gone)
    steps, store.left = asyncio.run(
        router_access.provision(svc, the_row, ALICE, accepted, test_ssh, store, open_conn)
    )
    return [(step.id, step.status, step.reason) for step in steps], store.left.key_configured, store


def stage_as(svc, actor, *operations):
    """A page save of another request: returns the staged change's id."""
    acting = commit_confirm_state.current_actor.set(actor)
    marked = candidate_state.staging_feature.set("system")
    try:
        response = svc.execute_batch(batch(*operations))
    finally:
        candidate_state.staging_feature.reset(marked)
        commit_confirm_state.current_actor.reset(acting)
    assert response.status == 200
    return response.result["staged"]


def pending_ids():
    return [change.id for change in candidate_state.pending_on(ROUTER)]


ALL_OK = [("api", "ok", None), ("commit", "ok", None), ("confirm", "skipped", None), ("save", "ok", None), ("ssh", "ok", None)]
UNSENT = [("api", "ok", None), ("commit", "skipped", None), ("confirm", "skipped", None), ("save", "skipped", None)]
DOMAIN = ("set", "system", "domain-name", "lab.example")


# ---------------------------------------------------------------------------
# Provisioning
# ---------------------------------------------------------------------------


def test_what_the_router_lacks_is_committed_as_one_change_and_the_login_is_tried(stored, ssh, history, events):
    svc = service()
    svc.device.on_check = lambda: events.append("check")

    steps, key_configured, store = provision(svc, row(), events)

    body = store.keypair.public_key.split()[1]
    assert steps == ALL_OK and key_configured is True
    assert svc.device.checks == svc.device.commits == [GRAPHQL_OPS + ssh_ops(body)]
    # The row holds the key before anything of it is sent, and is told it works only after the login.
    assert events == ["save_keypair", "check", "ssh", "ssh closed", "key_works"]
    # Each write is for the row as it was then: the one read, and the one that holds the new key.
    assert store.rows == {"save_keypair": row(), "key_works": row(username="vymanager", keypair=store.keypair)}
    (login,) = ssh.logins
    assert (login["instance_id"], login["host"], login["port"], login["username"]) == (ROW, HOST, 22, "vymanager")
    assert login["open_conn"] is open_conn and len(login["client_keys"]) == 1
    assert ssh.closed == 1
    assert pending_ids() == []
    (entry,) = history
    assert (entry["device_key"], entry["scope"], entry["status"], entry["actor_id"]) == (ROUTER, "mine", "applied", "u-alice")
    (change,) = entry["changes"]
    assert (change["feature"], change["author_name"]) == ("sites/router-access", "Alice")
    assert change["operations"][-1]["path"][-2:] == ["key", "********"]


def test_the_key_made_for_the_row_is_the_one_sent_and_the_one_the_login_uses(stored, ssh, events):
    svc = service()

    _steps, _configured, store = provision(svc, row(), events)

    made = ssh_key_manager.open_private_key(store.keypair.encrypted_private_key, store.keypair.nonce, ROW)
    assert made is not None
    assert store.keypair.public_key.startswith("ssh-ed25519 ")
    assert ssh.logins[0]["client_keys"][0].public_data == made.public_data
    assert made.export_public_key().decode().split()[1] == svc.device.commits[0][-1]["path"][-1]


@pytest.mark.parametrize("error, reason", [
    (SshHostKeyRejected(), "ssh_host_key"),
    (asyncssh.PermissionDenied("no"), "ssh_login"),
    (asyncio.TimeoutError(), "ssh_unreachable"),
    (ConnectionRefusedError(), "ssh_unreachable"),
    (asyncssh.ConnectionLost("gone"), "ssh_unreachable"),
])
def test_a_failed_login_undoes_nothing_and_a_retry_only_tries_the_login(stored, ssh, history, events, error, reason):
    svc = service()
    ssh.error = error

    steps, key_configured, store = provision(svc, row(), events)

    assert steps == ALL_OK[:4] + [("ssh", "failed", reason)] and key_configured is False
    assert "key_works" not in events and len(svc.device.commits) == 1 and len(history) == 1

    ssh.error = None
    events.clear()
    steps, key_configured, _store = provision(svc, row(username="vymanager", keypair=store.keypair), events)

    assert steps == UNSENT + [("ssh", "ok", None)]
    assert key_configured is True and events == ["ssh", "ssh closed", "key_works"]
    # Nothing more was asked of the router than its config, and nothing more is history.
    assert len(svc.device.checks) == len(svc.device.commits) == len(history) == 1


@pytest.mark.parametrize("stored_key, login_fails, accepted, gone, username, configured", [
    # A keypair made in this run makes the row managed, whatever becomes of the login.
    (False, True, ("ssh",), (), "vymanager", False),
    (False, False, ("ssh",), (), "vymanager", True),
    # A keypair the row held is used again: the row is written only once the login worked.
    (True, True, ("ssh",), (), None, False),
    (True, False, ("ssh",), (), "vymanager", True),
    (True, False, (), (), None, False),
    (False, False, ("graphql",), (), None, False),
    # A write that found no row changed nothing: the row is said to be as it was read.
    (False, False, ("ssh",), ("save_keypair",), None, False),
    (True, False, ("ssh",), ("key_works",), None, False),
    (False, False, ("ssh",), ("key_works",), "vymanager", False),
])
def test_the_run_says_which_ssh_user_the_row_has_afterwards(
    stored, ssh, events, stored_key, login_fails, accepted, gone, username, configured,
):
    keypair = router_access.Keypair(**router_access.generate_keypair(ROW)) if stored_key else None
    ssh.error = ConnectionRefusedError() if login_fails else None

    _steps, _configured, store = provision(service(), row(keypair=keypair), events, accepted=accepted, gone=gone)

    assert (store.left.ssh_username, store.left.key_configured) == (username, configured)
    # What the run says of the row is what its writes made of it.
    assert store.left.keypair == (store.keypair or keypair)
    assert (store.left.ssh_username == "vymanager") is bool({"save_keypair", "key_works"} & set(events))


def test_a_login_that_does_not_answer_is_given_up(stored, ssh, events, monkeypatch):
    async def never(**kwargs):
        await asyncio.sleep(30)

    monkeypatch.setattr(router_access, "connect_ssh", never)
    monkeypatch.setattr(router_access, "SSH_TIMEOUT_SECONDS", 0.05)

    steps, key_configured, _store = provision(service(), row(), events)

    assert steps[4] == ("ssh", "failed", "ssh_unreachable") and key_configured is False


def test_a_stored_key_is_used_again_and_not_replaced(stored, ssh, events):
    keypair = router_access.Keypair(**router_access.generate_keypair(ROW))
    svc = service()

    steps, key_configured, store = provision(svc, row(keypair=keypair), events)

    assert steps == ALL_OK and key_configured is True
    assert store.keypair is None and events == ["ssh", "ssh closed", "key_works"]
    assert svc.device.commits == [GRAPHQL_OPS + ssh_ops(keypair.public_key.split()[1])]


def test_a_stored_key_that_does_not_open_is_replaced_before_anything_is_staged(stored, ssh, events):
    svc = service(config(keys={KEY_NAME: held()}))
    svc.device.on_check = lambda: events.append("check")

    steps, key_configured, store = provision(svc, row(username="vymanager", keypair=KEYPAIR, configured=True), events)

    assert steps == ALL_OK and key_configured is True
    assert events[:2] == ["save_keypair", "check"] and store.rows["save_keypair"].public_key == KEYPAIR.public_key
    # The key's type is as the router has it under that name; its body is the new key's.
    assert store.keypair != KEYPAIR
    assert svc.device.commits == [GRAPHQL_OPS + ssh_ops(store.keypair.public_key.split()[1])[1:]]
    # The login is made with the new key, and the row is told that it works.
    assert events[-1] == "key_works" and store.left == row(username="vymanager", keypair=store.keypair, configured=True)
    new_key = router_access._private_key(store.left)
    assert new_key is not None and ssh.logins[0]["client_keys"][0].public_data == new_key.public_data


def test_a_login_test_alone_with_a_key_that_does_not_open_says_so_and_replaces_nothing(stored, ssh, events):
    svc = service(config(graphql={}, keys={KEY_NAME: held()}))
    unopened = row(username="vymanager", keypair=KEYPAIR, configured=True)

    steps, _configured, store = provision(svc, unopened, events, accepted=(), test_ssh=True)

    assert steps == UNSENT + [("ssh", "failed", "key_storage")]
    assert (store.keypair, events, svc.device.checks, ssh.logins, store.left) == (None, [], [], [], unopened)


def test_the_accepted_change_is_still_made_when_the_login_has_no_key_that_opens(stored, ssh, events):
    svc = service(config(keys={KEY_NAME: held()}))

    steps, _configured, store = provision(svc, row(keypair=KEYPAIR), events, accepted=("graphql",), test_ssh=True)

    assert steps == ALL_OK[:4] + [("ssh", "failed", "key_storage")]
    assert svc.device.commits == [GRAPHQL_OPS] and (store.keypair, ssh.logins) == (None, [])


def test_a_failed_commit_leaves_the_login_with_no_key_that_opens_skipped(stored, ssh, events):
    """One failure per answer: the steps after a failed one are skipped."""
    svc = service(config(keys={KEY_NAME: held()}))
    svc.device.commit_answer = reply(REJECTED)

    steps, _configured, store = provision(svc, row(keypair=KEYPAIR), events, accepted=("graphql",), test_ssh=True)

    assert steps == [("api", "ok", None), ("commit", "failed", "rejected"), ("confirm", "skipped", None), ("save", "skipped", None), ("ssh", "skipped", None)]
    assert (store.keypair, ssh.logins) == (None, [])


def test_a_row_with_its_own_user_is_not_told_about_a_key_that_does_not_open(stored, ssh, events, caplog):
    svc = service(config(graphql={}))

    steps, _configured, _store = provision(svc, row(username="netops", keypair=KEYPAIR), events, test_ssh=True)

    assert steps == UNSENT + [("ssh", "skipped", None)] and "does not open" not in caplog.text


@pytest.mark.parametrize("master_key", [None, "not-hex", "11" * 31])
@pytest.mark.parametrize("keypair", [None, "stored"])
def test_without_a_master_key_the_run_ends_with_its_steps_and_nothing_is_staged(
    stored, ssh, history, events, caplog, monkeypatch, master_key, keypair,
):
    stored_keypair = router_access.Keypair(**router_access.generate_keypair(ROW)) if keypair else None
    if master_key is None:
        monkeypatch.delenv("SSH_ENCRYPTION_KEY")
    else:
        monkeypatch.setenv("SSH_ENCRYPTION_KEY", master_key)
    svc = service()

    steps, key_configured, _store = provision(svc, row(keypair=stored_keypair), events)

    assert steps == UNSENT + [("ssh", "failed", "key_storage")] and key_configured is False
    assert (svc.device.checks, svc.device.commits, events, history, pending_ids()) == ([], [], [], [], [])
    assert "64 hex" not in caplog.text and "environment variable is required" not in caplog.text


def test_a_row_changed_before_its_key_is_stored_stops_the_run_before_anything_is_staged(stored, ssh, history, events):
    svc = service()

    steps, key_configured, _store = provision(svc, row(), events, gone=("save_keypair",))

    assert steps == UNSENT + [("ssh", "failed", "instance_changed")] and key_configured is False
    assert (svc.device.checks, svc.device.commits, events, history) == ([], [], [], [])


def test_a_row_changed_before_the_login_is_noted_is_not_told_its_key_works(stored, ssh, events):
    keypair = router_access.Keypair(**router_access.generate_keypair(ROW))
    svc = service(config(graphql={}, keys={KEY_NAME: held(keypair.public_key.split()[1])}))

    steps, key_configured, _store = provision(svc, row(keypair=keypair, configured=True), events, gone=("key_works",))

    assert steps == UNSENT + [("ssh", "failed", "instance_changed")] and key_configured is False
    assert len(ssh.logins) == 1


def test_the_login_alone_is_tried_for_a_key_the_router_holds(stored, ssh, history, events):
    keypair = router_access.Keypair(**router_access.generate_keypair(ROW))
    svc = service(config(keys={KEY_NAME: held(keypair.public_key.split()[1])}))

    steps, key_configured, _store = provision(svc, row(keypair=keypair), events, accepted=(), test_ssh=True)

    # GraphQL is lacking and was not accepted: it is not sent.
    assert steps == UNSENT + [("ssh", "ok", None)] and key_configured is True
    assert (svc.device.checks, svc.device.commits, history) == ([], [], [])


@pytest.mark.parametrize("keypair", [None, "stored"])
def test_the_login_alone_is_not_tried_for_a_key_the_router_lacks(stored, ssh, events, keypair):
    stored_keypair = router_access.Keypair(**router_access.generate_keypair(ROW)) if keypair else None
    svc = service()

    steps, _configured, store = provision(svc, row(keypair=stored_keypair), events, accepted=("graphql",), test_ssh=True)

    assert steps == ALL_OK[:4] + [("ssh", "skipped", None)]
    assert svc.device.commits == [GRAPHQL_OPS] and (store.keypair, ssh.logins) == (None, [])


def test_what_is_sent_is_decided_from_the_router_as_it_is_under_its_write_lock(stored, ssh, events):
    """Between the run's first read and its turn on the router, someone turned GraphQL on by hand."""
    svc = service()
    lock: Any = device_keys.write_lock(ROW)
    locked = []

    def read():
        locked.append(lock._is_owned())
        if locked == [False, True]:
            svc.device.live = config(graphql={"authentication": {"type": "token"}})

    svc.device.on_read = read

    steps, _configured, store = provision(svc, row(), events)

    assert steps == ALL_OK and locked[:2] == [False, True]
    assert svc.device.commits == [ssh_ops(store.keypair.public_key.split()[1])]


def test_nothing_is_written_when_both_changes_are_opted_out(stored, ssh, history, events):
    svc = service()

    steps, key_configured, _store = provision(svc, row(), events, accepted=())

    assert steps == UNSENT + [("ssh", "skipped", None)]
    assert key_configured is False
    assert (svc.device.checks, svc.device.commits, events, history, pending_ids()) == ([], [], [], [], [])


@pytest.mark.parametrize("accepted, sent_graphql, sent_ssh", [(("graphql",), True, False), (("ssh",), False, True)])
def test_only_the_accepted_change_is_sent(stored, ssh, events, accepted, sent_graphql, sent_ssh):
    svc = service()

    steps, _configured, store = provision(svc, row(), events, accepted=accepted)

    (commit,) = svc.device.commits
    assert (GRAPHQL_OPS[0] in commit, any(operation["path"][:3] == KEYS[:3] for operation in commit)) == (sent_graphql, sent_ssh)
    assert steps[4] == ("ssh", "ok" if sent_ssh else "skipped", None)
    assert (store.keypair is not None, bool(ssh.logins)) == (sent_ssh, sent_ssh)


def test_a_row_with_its_own_ssh_user_gets_graphql_only(stored, ssh, events):
    svc = service()

    steps, key_configured, store = provision(svc, row(username="netops", configured=True), events)

    assert steps == ALL_OK[:4] + [("ssh", "skipped", None)] and key_configured is True
    assert svc.device.commits == [GRAPHQL_OPS] and store.keypair is None and events == []


def test_a_router_that_holds_everything_is_sent_nothing_but_the_login_is_tried(stored, ssh, history, events):
    keypair = router_access.Keypair(**router_access.generate_keypair(ROW))
    svc = service(config(graphql={}, keys={KEY_NAME: held(keypair.public_key.split()[1])}))

    steps, key_configured, _store = provision(svc, row(keypair=keypair), events)

    assert steps == UNSENT + [("ssh", "ok", None)]
    assert key_configured is True and (svc.device.checks, svc.device.commits, history) == ([], [], [])


@pytest.mark.parametrize("answer, reason, detail", [
    (unanswered(401), "refused", None),
    (unanswered(403), "refused", None),
    (unanswered(500), "unreachable", None),
    (requests.exceptions.ConnectionError("https://r-access.lab/retrieve"), "unreachable", None),
    (requests.exceptions.SSLError(api_cert.ApiCertificateRefused(api_cert.CHANGED)), "certificate", api_cert.CHANGED),
])
def test_an_api_that_does_not_give_its_config_stops_the_run(stored, ssh, events, caplog, answer, reason, detail):
    svc = service()
    svc.device.read_answer = answer

    store = RowStore(events)
    steps, left = asyncio.run(
        router_access.provision(svc, row(), ALICE, ("graphql", "ssh"), False, store, open_conn)
    )

    assert [(step.id, step.status) for step in steps] == [
        ("api", "failed"), ("commit", "skipped"), ("confirm", "skipped"), ("save", "skipped"), ("ssh", "skipped"),
    ]
    assert (steps[0].reason, steps[0].detail, left) == (reason, detail, row())
    assert (svc.device.checks, svc.device.commits, events) == ([], [], [])
    assert "r-access.lab/retrieve" not in caplog.text


def test_the_plan_is_made_from_the_router_itself_not_from_what_is_pending(stored):
    svc = service()
    assert svc.get_full_config(refresh=True)  # the row has reached its router
    stage_as(svc, BOB, *[(operation["op"], *operation["path"]) for operation in GRAPHQL_OPS])
    marked = candidate_state.staging_feature.set("system")
    try:
        read = router_access.read_config(svc)
    finally:
        candidate_state.staging_feature.reset(marked)

    assert isinstance(read, dict) and "graphql" not in read["service"]["https"]["api"]


# ---------------------------------------------------------------------------
# The staged commit
# ---------------------------------------------------------------------------


def apply(svc, operations=None) -> Any:
    commit, confirm = router_access.apply(svc, ALICE, lambda config: GRAPHQL_OPS if operations is None else operations)
    return (commit.status, commit.reason, commit.detail), (confirm.status, confirm.reason)


def test_a_change_of_another_page_is_filed_under_it_and_its_timer_is_left_to_the_caller(reached, history, monkeypatch):
    """``commit_change``: what the first-run setup commits with. It decides from the router as it is now."""
    staged = []
    execute = reached.execute_batch

    def staging(changes):
        staged.append((candidate_state.staging_feature.get(), config_revisions.base.get()))
        return execute(changes)

    monkeypatch.setattr(reached, "execute_batch", staging)
    page = config_revisions.base.set("the revision a page was built from")
    try:
        outcome = router_access.commit_change(reached, ALICE, lambda config: GRAPHQL_OPS, "router-setup")
        nothing = router_access.commit_change(reached, ALICE, lambda config: [], "router-setup")
        why = router_access.Failure("cut_off", "eth0: 192.0.2.1")
        refused = router_access.commit_change(reached, ALICE, lambda config: why, "router-setup")
        assert config_revisions.base.get() == "the revision a page was built from"
    finally:
        config_revisions.base.reset(page)

    assert staged == [("router-setup", None)]
    assert isinstance(outcome, vyos_service.StagedCommit) and outcome.committed and outcome.confirm_until is None
    assert (nothing, refused) == (None, why)
    assert reached.device.commits == [GRAPHQL_OPS] and pending_ids() == [] and len(history) == 1


def test_nothing_to_send_is_nothing_staged(reached, history):
    assert apply(reached, []) == (("skipped", None, None), ("skipped", None))
    assert (reached.device.checks, reached.device.commits, pending_ids(), history) == ([], [], [], [])


@pytest.mark.parametrize("answer, reason", [(unanswered(401), "refused"), (unanswered(503), "unreachable")])
def test_a_router_that_cannot_be_read_under_the_lock_is_sent_nothing(reached, answer, reason):
    reached.device.read_answer = answer
    decided = []

    commit, confirm = router_access.apply(reached, ALICE, lambda config: decided.append(config) or GRAPHQL_OPS)

    assert (commit.status, commit.reason, confirm.status) == ("failed", reason, "skipped")
    assert (decided, reached.device.checks, reached.device.commits) == ([], [], [])


@pytest.fixture
def reached(stored):
    """A service whose row has reached its router, as the run's first read leaves it."""
    svc = service()
    assert svc.get_full_config(refresh=True)
    return svc


def test_only_this_change_is_committed_and_other_users_changes_stay_pending(reached, history):
    bobs = stage_as(reached, BOB, DOMAIN)
    mine = stage_as(reached, ALICE, ("set", "system", "name-server", "192.0.2.1"))

    assert apply(reached) == (("ok", None, None), ("skipped", None))

    assert reached.device.commits == [GRAPHQL_OPS]
    assert pending_ids() == [bobs, mine]
    assert "domain-name" not in reached.device.live["system"]
    assert [[change["feature"] for change in entry["changes"]] for entry in history] == [["sites/router-access"]]


@pytest.fixture
def request_marks():
    """The marks of the request the run is made in: whoever is acting there, and a page whose saves are staged."""
    acting = commit_confirm_state.current_actor.set(BOB)
    marked = candidate_state.staging_feature.set("system")
    yield
    candidate_state.staging_feature.reset(marked)
    commit_confirm_state.current_actor.reset(acting)


def marks():
    return candidate_state.staging_feature.get(), commit_confirm_state.current_actor.get()


def test_the_change_is_staged_as_the_callers_and_both_marks_are_put_back(reached, request_marks):
    seen = []
    execute_batch, commit_staged = reached.execute_batch, reached.commit_staged

    def staging(batch):
        seen.append(("stage", candidate_state.staging_feature.get(), commit_confirm_state.current_actor.get()))
        return execute_batch(batch)

    def committing(change_ids, **kwargs):
        (change,) = candidate_state.pending_on(ROUTER)
        seen.append(("commit", candidate_state.staging_feature.get(), change.feature, change.author.user_id))
        return commit_staged(change_ids, **kwargs)

    reached.execute_batch, reached.commit_staged = staging, committing

    apply(reached)

    assert seen == [("stage", "sites/router-access", ALICE), ("commit", "system", "sites/router-access", "u-alice")]
    assert marks() == ("system", BOB)


def test_the_marks_are_put_back_when_the_router_call_raises(reached, monkeypatch, request_marks):
    def gone(batch):
        raise HTTPException(status_code=409, detail=vyos_service.SETTINGS_CHANGED)

    monkeypatch.setattr(reached, "execute_batch", gone)

    with pytest.raises(HTTPException):
        apply(reached)

    assert marks() == ("system", BOB)


def test_the_routers_write_lock_is_held_from_the_read_to_the_removal(reached, monkeypatch):
    held_at = []
    lock: Any = device_keys.write_lock(ROW)
    remove_on = candidate_state.remove_on
    reached.device.on_read = lambda: held_at.append(("read", lock._is_owned()))
    reached.device.on_check = lambda: held_at.append(("check", lock._is_owned()))
    reached.device.commit_answer = reply("HTTP Error 400: no\n\nCommit failed\n")

    def removing(router, change_ids):
        held_at.append(("remove", lock._is_owned()))
        return remove_on(router, change_ids)

    monkeypatch.setattr(candidate_state, "remove_on", removing)

    apply(reached)

    assert held_at[0] == ("read", True) and all(owned for _at, owned in held_at)
    assert [at for at, _owned in held_at if at != "read"] == ["check", "remove"] and not lock._is_owned()


def test_a_save_the_router_does_not_take_is_not_staged(reached, history):
    reached.device.check_answer = reply("HTTP Error 400: Configuration path: [service https api graphql] is not valid\n\nSet failed\n")

    commit, confirm = apply(reached)

    assert commit[:2] == ("failed", "not_staged") and "is not valid" in commit[2]
    assert confirm == ("skipped", None)
    assert (reached.device.commits, pending_ids(), history) == ([], [], [])


@pytest.mark.parametrize("status, reason", [(401, "refused"), (503, "unreachable")])
def test_a_check_the_api_did_not_carry_out_is_not_a_refusal_of_the_change(reached, status, reason):
    reached.device.check_answer = unanswered(status)

    assert apply(reached)[0] == ("failed", reason, None)
    assert reached.device.commits == []


GRAPHQL_SAVE = [(operation["op"], *operation["path"]) for operation in GRAPHQL_OPS]


@pytest.mark.parametrize("theirs", [
    GRAPHQL_SAVE,  # the same settings: staging would drop ours and say it was done
    [("set", "service", "https", "api", "graphql", "introspection")],  # below a node of ours
    [("delete", "service", "https", "api")],  # above it
])
@pytest.mark.parametrize("author", [BOB, ALICE])
def test_nothing_is_staged_on_top_of_a_pending_change_on_the_same_nodes(reached, history, theirs, author):
    """Anyone's, the caller's own too: a new save of theirs would take the earlier operations into itself."""
    earlier = stage_as(reached, author, *theirs)
    checks = len(reached.device.checks)

    assert apply(reached) == (("failed", "already_pending", None), ("skipped", None))

    assert len(reached.device.checks) == checks and reached.device.commits == [] and history == []
    (kept,) = candidate_state.pending_on(ROUTER)
    assert kept.id == earlier and [(operation.op, *operation.path) for operation in kept.operations or ()] == theirs


def test_a_callers_own_change_elsewhere_survives_a_commit_that_fails(reached):
    mine = stage_as(reached, ALICE, DOMAIN)
    reached.device.commit_answer = reply(REJECTED)

    assert apply(reached)[0][:2] == ("failed", "rejected")

    (kept,) = candidate_state.pending_on(ROUTER)
    assert kept.id == mine and [(operation.op, *operation.path) for operation in kept.operations or ()] == [DOMAIN]


OWN_KEY = [*KEYS, KEY_NAME]
FULL_NAME = ("set", "system", "login", "user", "vymanager", "full-name", "x")
DELETE_KEY = [{"op": "delete", "path": OWN_KEY}]
DELETE_USER = [{"op": "delete", "path": ["system", "login", "user", "vymanager"]}]


@pytest.mark.parametrize("theirs", [
    ("set", *OWN_KEY, "key", "AAAAanother"),
    ("set", *OWN_KEY, "type", "ssh-rsa"),
])
@pytest.mark.parametrize("author", [BOB, ALICE])
def test_another_value_pending_for_the_same_leaf_is_on_the_same_node(reached, history, theirs, author):
    """Were it staged on top, the earlier operation would go into the new change and be lost with it."""
    earlier = stage_as(reached, author, theirs)
    reached.device.commit_answer = reply(REJECTED)

    assert apply(reached, ssh_ops("AAAAbody")) == (("failed", "already_pending", None), ("skipped", None))

    assert reached.device.commits == [] and history == []
    (kept,) = candidate_state.pending_on(ROUTER)
    assert kept.id == earlier and [(operation.op, *operation.path) for operation in kept.operations or ()] == [theirs]


@pytest.mark.parametrize("author", [BOB, ALICE])
@pytest.mark.parametrize("operations, blocked", [
    (ssh_ops("AAAAbody"), False), (DELETE_KEY, False), (DELETE_USER, True),
])
def test_a_pending_leaf_beside_the_keys_blocks_only_the_removal_of_the_whole_user(reached, author, operations, blocked):
    reached.device.live = config(keys={KEY_NAME: held("AAAAolder"), "other": held()})
    earlier = stage_as(reached, author, FULL_NAME)

    commit, _confirm = apply(reached, operations)

    assert commit[:2] == (("failed", "already_pending") if blocked else ("ok", None))
    # Of the key's two operations the router lacks the last: it holds the type.
    assert reached.device.commits == ([] if blocked else [operations[-1:]])
    (kept,) = candidate_state.pending_on(ROUTER)
    assert kept.id == earlier and [(operation.op, *operation.path) for operation in kept.operations or ()] == [FULL_NAME]


UNPLACED = [{"op": "set", "path": ["no-such-node", "x"]}]


def test_an_operation_of_the_run_that_cannot_be_placed_is_left_to_the_staging_when_nothing_is_pending(reached):
    commit, _confirm = apply(reached, UNPLACED)

    assert commit[:2] == ("failed", "not_staged") and commit[2]
    assert reached.device.commits == [] and pending_ids() == []


def test_an_operation_the_reference_tree_cannot_place_is_taken_to_touch(reached, monkeypatch):
    # Whatever is pending, an operation that cannot be placed cannot be shown to be clear of it.
    stage_as(reached, BOB, DOMAIN)

    assert apply(reached, UNPLACED)[0] == ("failed", "already_pending", None)

    (change,) = candidate_state.pending_on(ROUTER)
    assert change.operations is not None
    unknown = router_access.replace(change.operations[0], path=("no-such-node", "x"))
    damaged = router_access.replace(change, operations=(unknown,))
    monkeypatch.setattr(candidate_state, "pending_on", lambda router: (damaged,) if router == ROUTER else ())

    assert apply(reached)[0] == ("failed", "already_pending", None)
    assert reached.device.checks == [[{"op": "set", "path": list(DOMAIN[1:])}]] and reached.device.commits == []


def test_a_pending_change_that_cannot_be_read_is_taken_to_touch_the_nodes(reached, monkeypatch):
    earlier = stage_as(reached, BOB, DOMAIN)
    (change,) = candidate_state.pending_on(ROUTER)
    sealed = router_access.replace(change, operations=None)
    monkeypatch.setattr(candidate_state, "pending_on", lambda router: (sealed,) if router == ROUTER else ())

    assert apply(reached)[0] == ("failed", "already_pending", None)
    assert reached.device.commits == [] and earlier == sealed.id


def test_a_staging_that_gives_no_change_is_already_pending(reached, monkeypatch):
    monkeypatch.setattr(reached, "execute_batch", lambda batch: answered(200, {"staged": None}))

    assert apply(reached) == (("failed", "already_pending", None), ("skipped", None))
    assert reached.device.commits == []


REJECTED = "HTTP Error 400: [service https] bad\n\nCommit failed\n"


@pytest.mark.parametrize("answer, reason", [
    (reply(REJECTED), "rejected"),
    (unanswered(401), "refused"),
    (unanswered(503), "unreachable"),  # never carried
    (requests.exceptions.ConnectTimeout("no route"), "unreachable"),
    # Sent, and the answer lost: the router may still carry it out.
    (requests.exceptions.ReadTimeout("lost"), "outcome_unknown"),
    (unanswered(502), "outcome_unknown"),
    (unanswered(504), "outcome_unknown"),
])
def test_a_commit_that_does_not_apply_takes_its_change_out_again_and_nobody_elses(reached, answer, reason):
    bobs = stage_as(reached, BOB, DOMAIN)
    reached.device.commit_answer = answer

    commit, confirm = apply(reached)

    assert commit[:2] == ("failed", reason) and confirm == ("skipped", None)
    assert len(reached.device.commits) == 1 and reached.device.commits[0] == GRAPHQL_OPS
    # Also when the refusal took the row off its router: the change is the router's, not the row's.
    assert pending_ids() == [bobs]


def test_a_commit_that_breaks_takes_its_change_out_again_and_the_error_is_passed_on(reached, monkeypatch):
    bobs = stage_as(reached, BOB, DOMAIN)

    def broken(change_ids, **kwargs):
        assert pending_ids()[1:] == change_ids
        raise RuntimeError("broken")

    monkeypatch.setattr(reached, "commit_staged", broken)

    with pytest.raises(RuntimeError):
        apply(reached)

    assert pending_ids() == [bobs]


def test_a_rejected_commit_says_what_the_router_said_and_is_history_once(reached, history):
    reached.device.commit_answer = reply(REJECTED)

    commit, _confirm = apply(reached)

    assert commit[1] == "rejected" and "[service https] bad" in commit[2]
    assert [(entry["scope"], entry["status"]) for entry in history] == [("mine", "failed")]


def before_the_commit(svc, monkeypatch, happens):
    """Have something happen between the staging and the commit of the change."""
    commit_staged = svc.commit_staged

    def committing(change_ids, **kwargs):
        happens()
        return commit_staged(change_ids, **kwargs)

    monkeypatch.setattr(svc, "commit_staged", committing)


def test_a_router_that_changed_under_the_change_stops_the_commit(reached, history, monkeypatch):
    def changed_on_the_router():
        reached.device.live = config(graphql={"authentication": {"type": "token"}})

    before_the_commit(reached, monkeypatch, changed_on_the_router)

    commit, _confirm = apply(reached)

    assert commit == ("failed", "conflict", None)
    assert (reached.device.commits, pending_ids(), history) == ([], [], [])


def test_a_change_that_is_gone_before_its_commit_is_reported_with_the_reason(reached, monkeypatch):
    # Another request of the same user discards their pending changes in between.
    before_the_commit(reached, monkeypatch, lambda: candidate_state.remove_on(ROUTER, pending_ids()))

    assert apply(reached)[0] == ("failed", "not_staged", "There is nothing to commit.")


def test_a_pending_rollback_timer_stops_the_commit_and_the_change_does_not_stay(reached, history):
    commit_confirm_state.set_active(ROW, 5)

    commit, confirm = apply(reached)

    assert commit == ("failed", "commit_confirm_pending", None) and confirm == ("skipped", None)
    assert (reached.device.commits, pending_ids(), history) == ([], [], [])


def test_another_refusal_of_the_commit_is_passed_on_and_the_change_does_not_stay(reached, monkeypatch):
    def refused(change_ids, **kwargs):
        raise HTTPException(status_code=409, detail=vyos_service.SETTINGS_CHANGED)

    monkeypatch.setattr(reached, "commit_staged", refused)

    with pytest.raises(HTTPException) as passed_on:
        apply(reached)

    assert passed_on.value.detail == vyos_service.SETTINGS_CHANGED
    assert pending_ids() == []


def test_a_failed_commit_skips_the_login_unless_the_key_is_already_on_the_router(stored, ssh, events):
    svc = service()
    svc.device.commit_answer = reply(REJECTED)

    steps, key_configured, _store = provision(svc, row(), events)

    assert steps == [("api", "ok", None), ("commit", "failed", "rejected"), ("confirm", "skipped", None), ("save", "skipped", None), ("ssh", "skipped", None)]
    assert key_configured is False and ssh.logins == []

    keypair = router_access.Keypair(**router_access.generate_keypair(ROW))
    svc = service(config(keys={KEY_NAME: held(keypair.public_key.split()[1])}))
    svc.device.commit_answer = reply(REJECTED)

    steps, key_configured, _store = provision(svc, row(keypair=keypair), events)

    assert steps == [("api", "ok", None), ("commit", "failed", "rejected"), ("confirm", "skipped", None), ("save", "skipped", None), ("ssh", "ok", None)]
    assert key_configured is True and svc.device.commits == [GRAPHQL_OPS]


# ---------------------------------------------------------------------------
# Commit-confirm
# ---------------------------------------------------------------------------


@pytest.fixture
def confirming(stored, monkeypatch):
    """A service of an instance with commit-confirm on: the commit arms a timer, ``posts`` records the API calls."""
    svc = service(commit_confirm=True)
    svc.posts = []
    svc.confirm_answer = reply()

    def post_api(endpoint, data, **_):
        svc.posts.append((endpoint, data.get("op", "configure")))
        if endpoint == "configure":
            return svc.device.configure_multiple_op(op_path=data["commands"])
        return svc.confirm_answer

    monkeypatch.setattr(svc, "_post_api", post_api)
    assert svc.get_full_config(refresh=True)
    return svc


def test_the_rollback_timer_the_commit_armed_is_confirmed_once_the_api_answers(confirming, history, monkeypatch):
    confirmed = []
    monkeypatch.setattr(config_commits, "confirmed", lambda *args, **who: confirmed.append(who["actor_id"]))

    assert apply(confirming) == (("ok", None, None), ("ok", None))

    assert confirming.posts == [("configure", "configure"), ("config-file", "confirm")]
    assert commit_confirm_state.blocking(ROW) is None
    assert history[0]["confirm_until"] is not None and confirmed == ["u-alice"]


def after_the_commit(svc, monkeypatch, happens):
    """Have something happen between the commit of the change and the confirming of its timer."""
    commit_staged = svc.commit_staged

    def committing(change_ids, **kwargs):
        outcome = commit_staged(change_ids, **kwargs)
        happens()
        return outcome

    monkeypatch.setattr(svc, "commit_staged", committing)


def test_a_router_that_does_not_answer_after_the_commit_is_left_to_its_timer(confirming, monkeypatch):
    after_the_commit(confirming, monkeypatch, lambda: setattr(confirming.device, "read_answer", unanswered(503)))

    assert apply(confirming) == (("ok", None, None), ("failed", "confirm_failed"))
    assert ("config-file", "confirm") not in confirming.posts
    assert commit_confirm_state.blocking(ROW) is not None


def test_a_confirm_the_router_does_not_take_is_a_failed_step(confirming):
    confirming.confirm_answer = reply("HTTP Error 400: no")

    assert apply(confirming) == (("ok", None, None), ("failed", "confirm_failed"))
    assert commit_confirm_state.blocking(ROW) is not None


def test_a_timer_that_ran_out_before_the_confirm_is_a_failed_step(confirming, monkeypatch):
    after_the_commit(confirming, monkeypatch, lambda: commit_confirm_state.clear(ROW))

    assert apply(confirming) == (("ok", None, None), ("failed", "confirm_failed"))
    assert ("config-file", "confirm") not in confirming.posts


def test_a_timer_someone_else_armed_since_is_not_confirmed(confirming, history, monkeypatch):
    """The commit's own timer ran out and another commit armed one: that one is not this run's to stop."""
    confirmed = []
    monkeypatch.setattr(config_commits, "confirmed", lambda *args, **who: confirmed.append(who))

    def another_timer():
        commit_confirm_state.clear(ROW)
        commit_confirm_state.set_active(ROW, 9)

    after_the_commit(confirming, monkeypatch, another_timer)

    assert apply(confirming) == (("ok", None, None), ("failed", "confirm_failed"))
    assert ("config-file", "confirm") not in confirming.posts and confirmed == []
    pending = commit_confirm_state.blocking(ROW)
    assert pending is not None and pending.expires_at != history[0]["confirm_until"]


def test_a_failed_confirm_skips_the_login_for_a_key_the_router_is_taking_back(confirming, ssh, events):
    confirming.confirm_answer = reply("HTTP Error 400: no")

    steps, key_configured, _store = provision(confirming, row(), events)

    assert steps == [("api", "ok", None), ("commit", "ok", None), ("confirm", "failed", "confirm_failed"), ("save", "skipped", None), ("ssh", "skipped", None)]
    assert key_configured is False and ssh.logins == []


# ---------------------------------------------------------------------------
# One run per router
# ---------------------------------------------------------------------------


def test_a_second_run_for_the_instance_is_not_started_while_one_runs():
    with router_access.exclusive(ROW) as first:
        with router_access.exclusive(ROW) as second, router_access.exclusive("another") as other:
            assert (first, second, other) == (True, False, True)
        # The run that was turned away does not end the one in progress.
        with router_access.exclusive(ROW) as third:
            assert third is False
    with router_access.exclusive(ROW) as afterwards:
        assert afterwards is True


def test_a_run_that_fails_lets_the_next_one_start():
    with pytest.raises(RuntimeError):
        with router_access.exclusive(ROW):
            raise RuntimeError("the run failed")
    with router_access.exclusive(ROW) as afterwards:
        assert afterwards is True


def test_a_run_holds_up_one_for_another_row_of_the_same_router():
    for instance_id, host in ((ROW, HOST), ("inst-beside", HOST), ("inst-elsewhere", "192.0.2.99")):
        device_keys.note(instance_id, host, 443, "org-1")
    with router_access.exclusive(ROW), router_access.exclusive("inst-beside") as beside:
        with router_access.exclusive("inst-elsewhere") as elsewhere:
            assert (beside, elsewhere) == (False, True)
    with router_access.exclusive("inst-beside") as afterwards:
        assert afterwards is True


def test_a_run_that_was_not_started_fails_its_first_step_with_busy():
    assert [(step.id, step.status, step.reason) for step in router_access.busy_steps(["graphql"])] == [
        ("api", "failed", "busy"), ("commit", "skipped", None), ("confirm", "skipped", None), ("save", "skipped", None), ("ssh", "skipped", None),
    ]
    assert [step.id for step in router_access.busy_steps(["own_certificate"])] == [
        "api", "commit", "confirm", "own_certificate", "save", "ssh",
    ]


# ---------------------------------------------------------------------------
# The removal
# ---------------------------------------------------------------------------


MANAGED = row(username="vymanager", keypair=KEYPAIR)


def remove(svc, events, the_row=MANAGED, gone=()) -> Any:
    """Whether a delete was committed, by a removal that left nothing unsaved; for one that failed, its reason and detail."""
    removed = asyncio.run(router_access.remove(svc, the_row, ALICE, RowStore(events, gone)))
    if isinstance(removed, router_access.Failure):
        return removed.reason, removed.detail
    assert removed.unsaved is None
    return removed.committed


def test_another_instances_key_committed_just_before_the_removal_keeps_the_user(stored, ssh, events):
    """Two instances name one router. The removal decides from a read made under the lock, never an earlier one."""
    removing = service(config(keys={KEY_NAME: held()}))
    other = service(instance_id="inst-other")
    other.device = removing.device
    steps, _configured, _store = provision(other, row(instance_id="inst-other"), [], accepted=("ssh",))
    assert steps == ALL_OK
    lock: Any = device_keys.write_lock(ROW)
    locked = []
    removing.device.on_read = lambda: locked.append(lock._is_owned())

    assert remove(removing, events) is True

    assert locked and all(locked)
    assert removing.device.commits[-1] == [{"op": "delete", "path": [*KEYS, KEY_NAME]}]
    keys = removing.device.live["system"]["login"]["user"]["vymanager"]["authentication"]["public-keys"]
    assert list(keys) == ["vymanager-inst-other"]


def test_a_row_changed_before_its_key_is_forgotten_is_reported(stored, events):
    svc = service(config(keys={KEY_NAME: held()}))

    assert remove(svc, events, gone=("clear_key",)) == ("instance_changed", None)
    assert len(svc.device.commits) == 1 and events == []


def test_the_key_forgotten_is_the_one_the_row_was_read_with(stored, events):
    svc = service(config(keys={KEY_NAME: held()}))
    store = RowStore(events)

    assert asyncio.run(router_access.remove(svc, MANAGED, ALICE, store)) == router_access.Removal(committed=True)
    assert store.rows == {"clear_key": MANAGED}


def test_the_key_goes_and_the_user_stays_while_it_has_another_key(stored, history, events):
    svc = service(config(keys={KEY_NAME: held(), "other": held("AAAAother")}))

    assert remove(svc, events) is True

    assert svc.device.commits == [[{"op": "delete", "path": [*KEYS, KEY_NAME]}]]
    assert list(svc.device.live["system"]["login"]["user"]["vymanager"]["authentication"]["public-keys"]) == ["other"]
    assert events == ["clear_key"] and pending_ids() == []
    assert [(entry["scope"], entry["status"]) for entry in history] == [("mine", "applied")]


def test_the_user_goes_with_its_last_key(stored, events):
    svc = service(config(keys={KEY_NAME: held()}))

    assert remove(svc, events) is True

    assert svc.device.commits == [[{"op": "delete", "path": ["system", "login", "user", "vymanager"]}]]
    assert list(svc.device.live["system"]["login"]["user"]) == ["vyos"] and events == ["clear_key"]


@pytest.mark.parametrize("keys", [None, {}, {"other": held()}])
def test_with_nothing_of_the_instance_on_the_router_only_the_row_is_cleared(stored, history, events, keys):
    svc = service(config(keys=keys))

    assert remove(svc, events) is False

    assert (svc.device.checks, svc.device.commits, history, events) == ([], [], [], ["clear_key"])


def test_a_row_with_no_ssh_username_keeps_its_stored_key(stored, events):
    # Its key may be one installed by hand under another user: only this instance's key under the managed user goes.
    svc = service(config(keys={KEY_NAME: held()}))

    assert remove(svc, events, row(keypair=KEYPAIR, configured=True)) is True

    assert svc.device.commits == [[{"op": "delete", "path": ["system", "login", "user", "vymanager"]}]]
    assert events == []


def test_the_row_keeps_its_key_when_the_router_cannot_be_read(stored, events):
    svc = service(config(keys={KEY_NAME: held()}))
    svc.device.read_answer = unanswered(401)

    assert remove(svc, events) == ("refused", None)
    assert events == [] and svc.device.commits == []


def test_the_row_keeps_its_key_when_the_removal_is_not_committed(stored, events):
    svc = service(config(keys={KEY_NAME: held()}))
    svc.device.commit_answer = reply(REJECTED)

    reason, detail = remove(svc, events)

    assert reason == "rejected" and "[service https] bad" in detail
    assert events == [] and pending_ids() == []


def test_the_row_keeps_its_key_when_the_removals_rollback_timer_is_not_confirmed(confirming, events):
    confirming.device.live = config(keys={KEY_NAME: held()})
    confirming.confirm_answer = reply("HTTP Error 400: no")

    assert remove(confirming, events) == ("confirm_failed", None)
    assert events == []


def test_a_removal_whose_answer_was_lost_is_finished_by_the_next_one(stored, events):
    """The router carried the delete out after the request timed out."""
    svc = service(config(keys={KEY_NAME: held()}))
    svc.device.commit_answer = requests.exceptions.ReadTimeout("lost")

    assert remove(svc, events) == ("outcome_unknown", None)
    assert events == [] and pending_ids() == []

    svc.device.commit_answer = None
    svc.device._live = config()

    assert remove(svc, events) is False
    assert len(svc.device.commits) == 1 and events == ["clear_key"]


# ---------------------------------------------------------------------------
# Saving what was changed (#2234)
# ---------------------------------------------------------------------------


def by_hand(svc, **system):
    """Someone changes the router on its console and does not save."""
    svc.device._live = copy.deepcopy(svc.device._live)
    svc.device._live["system"].update(system)


def step_of(steps, name):
    (found,) = [step for step in steps if step[0] == name]
    return found


@pytest.mark.parametrize("version", ["1.4.3", "1.5"])
def test_a_setup_is_saved_before_the_login_and_whatever_becomes_of_it(stored, ssh, events, monkeypatch, version):
    emitted = []
    monkeypatch.setattr(router_save.event_manager, "emit", lambda instance, kind, _data: emitted.append((instance, kind)))
    ssh.error = ConnectionRefusedError()
    svc = service(version=version)
    saved_at_login = []

    async def login(**_kwargs):
        saved_at_login.append(len(svc.device.saves))
        raise ssh.error

    monkeypatch.setattr(router_access, "connect_ssh", login)

    steps, _configured, _store = provision(svc, row(), events)

    assert saved_at_login == [1]
    assert steps == ALL_OK[:4] + [("ssh", "failed", "ssh_unreachable")]
    assert svc.device.saves == [svc.device.live] and len(svc.device.commits) == 1
    # The unsaved-changes banner of whoever is connected is told by the save itself, not only by the commit.
    emitted.clear()
    assert router_access.save_config(svc) is None
    assert emitted == [(ROW, router_save.EVENT_CONFIG_DIFF)]


def test_another_unsaved_change_is_not_saved_along_and_the_step_says_so(stored, ssh, events):
    svc = service()
    by_hand(svc, **{"domain-name": "by.hand"})

    steps, key_configured, _store = provision(svc, row(), events)

    assert steps == ALL_OK[:3] + [("save", "failed", "unsaved_changes"), ("ssh", "ok", None)]
    # What was set up stays, and is said to work.
    assert svc.device.saves == [] and key_configured is True and len(svc.device.commits) == 1
    assert router_access.save_config(svc) is None
    assert svc.device.saved["system"]["domain-name"] == "by.hand" and svc.device.saved == svc.device.live


def test_an_unsaved_change_beside_the_flows_own_nodes_counts_as_another(stored, ssh, events):
    svc = service(config(keys={"other": held("AAAAother")}))
    svc.device.saved = config()  # the other key is on the router and not saved

    steps, _configured, _store = provision(svc, row(), events)

    assert step_of(steps, "save") == ("save", "failed", "unsaved_changes") and svc.device.saves == []


def test_a_saved_config_that_cannot_be_told_is_not_written_over(stored, ssh, events, monkeypatch):
    svc = service()
    monkeypatch.setattr(router_access.saved_config, "read_saved_config", lambda *_args: None)

    steps, _configured, _store = provision(svc, row(), events)

    assert step_of(steps, "save") == ("save", "failed", "saved_unknown") and svc.device.saves == []


def test_a_comparison_that_breaks_is_a_failed_step_and_the_login_is_still_tried(stored, ssh, events, monkeypatch):
    def broken(*_args):
        raise tree.PathError("no such node")

    monkeypatch.setattr(router_access, "_own_paths", broken)
    svc = service()

    steps, key_configured, _store = provision(svc, row(), events)

    assert step_of(steps, "save") == ("save", "failed", "saved_unknown") and svc.device.saves == []
    assert steps[-1] == ("ssh", "ok", None) and key_configured is True


def test_a_save_the_router_does_not_carry_out_is_a_failed_step_with_its_text(stored, ssh, events):
    svc = service()
    svc.device.save_answer = reply("disk full")

    steps, _row = asyncio.run(
        router_access.provision(svc, row(), ALICE, ("graphql",), False, RowStore(events), open_conn)
    )

    (save,) = [step for step in steps if step.id == "save"]
    assert (save.status, save.reason, save.detail) == ("failed", "save_failed", "disk full")
    assert router_access.save_config(svc) == router_access.Failure("save_failed", "disk full")


@pytest.mark.parametrize("detail, reason", [
    (vyos_service.SETTINGS_CHANGED, "instance_changed"), ("Bob's commit is waiting to be confirmed.", "commit_confirm_pending"),
])
@pytest.mark.parametrize("where", ["read", "save"])
def test_a_save_that_is_refused_says_why_and_names_nobody(stored, ssh, events, monkeypatch, where, detail, reason):
    def refuse(*_args, **_kwargs):
        raise HTTPException(status_code=409, detail=detail)

    svc = service()
    apply(svc)
    if where == "read":
        monkeypatch.setattr(svc, "get_full_config", refuse)
    else:
        monkeypatch.setattr(router_access.saved_config, "save_boot_config", refuse)

    assert router_access.save_own(svc) == router_access.Failure(reason)


def test_a_key_an_earlier_run_left_unsaved_is_saved_by_a_login_test(stored, ssh, events):
    keypair = router_access.Keypair(**router_access.generate_keypair(ROW))
    svc = service(config(keys={KEY_NAME: held(keypair.public_key.split()[1])}))
    svc.device.saved = config()

    steps, _configured, _store = provision(svc, row(keypair=keypair), events, accepted=(), test_ssh=True)

    assert steps == [*UNSENT[:3], ("save", "ok", None), ("ssh", "ok", None)]
    assert svc.device.saves == [svc.device.live] and svc.device.commits == []


def test_a_run_that_changed_nothing_does_not_save_what_others_left(stored, ssh, events):
    svc = service()
    by_hand(svc, **{"domain-name": "by.hand"})

    steps, _configured, _store = provision(svc, row(), events, accepted=())

    assert steps == UNSENT + [("ssh", "skipped", None)] and svc.device.saves == []


def test_the_write_lock_is_held_from_the_comparison_to_the_save(stored, ssh, events):
    svc = service()
    lock: Any = device_keys.write_lock(ROW)
    held_at = []
    saving = svc.device.config_file_save
    svc.device.config_file_save = lambda file=None: (held_at.append(lock._is_owned()), saving(file))[1]
    apply(svc)
    svc.device.on_read = lambda: held_at.append(lock._is_owned())

    assert router_access.save_own(svc) is True
    assert held_at and all(held_at)


@pytest.mark.parametrize("keys", [{KEY_NAME: held()}, {KEY_NAME: held(), "other": held("AAAAother")}])
def test_a_removal_is_saved(stored, events, keys):
    svc = service(config(keys=keys))

    assert remove(svc, events) is True

    assert svc.device.saves == [svc.device.live] and events == ["clear_key"]


@pytest.mark.parametrize("keys, left", [
    ({KEY_NAME: held()}, None), ({KEY_NAME: held(), "other": held("AAAAother")}, {"other": held("AAAAother")}),
])
def test_a_removal_beside_another_unsaved_change_says_that_a_restart_brings_the_key_back(stored, events, keys, left):
    svc = service(config(keys=keys))
    by_hand(svc, **{"domain-name": "by.hand"})
    unsaved = router_access.Failure("unsaved_changes")

    first = asyncio.run(router_access.remove(svc, MANAGED, ALICE, RowStore(events)))
    # Also when it is asked for again: the key is off the router, and still in its saved config.
    again = asyncio.run(router_access.remove(svc, MANAGED, ALICE, RowStore([])))

    assert (first, again) == (router_access.Removal(True, unsaved), router_access.Removal(False, unsaved))
    # The key is kept with the managed user until then, as one that does not work.
    assert events == ["key_off"] and svc.device.saves == []
    svc.device._live["system"].pop("domain-name")
    # Once the other change is gone, the next one saves the removal.
    assert asyncio.run(router_access.remove(svc, MANAGED, ALICE, RowStore(events))) == router_access.Removal(False)
    assert events == ["key_off", "clear_key"]
    assert svc.device.saved == svc.device.live == config(keys=left)


@pytest.mark.parametrize("keys", [None, {"other": held("AAAAother")}])
def test_a_removal_of_a_setup_that_was_never_saved_has_nothing_to_save(stored, ssh, events, keys):
    """The saved config holds no key a restart could bring back, so nobody's changes are saved for it."""
    svc = service(config(keys=keys))
    by_hand(svc, **{"domain-name": "by.hand"})
    steps, _configured, store = provision(svc, row(), events)
    assert step_of(steps, "save") == ("save", "failed", "unsaved_changes")

    removed = asyncio.run(
        router_access.remove(svc, row(username="vymanager", keypair=store.keypair), ALICE, RowStore(events))
    )

    assert removed == router_access.Removal(True) and events[-1] == "clear_key" and svc.device.saves == []


def test_a_removal_beside_an_unsaved_setup_of_vymanagers_is_saved_with_it(stored, events):
    svc = service(config(keys={KEY_NAME: held()}))
    svc.device._live = config(graphql={"authentication": {"type": "key"}}, keys={KEY_NAME: held()})

    assert remove(svc, events) is True and svc.device.saved == svc.device.live


def test_a_removal_that_is_not_saved_says_so_also_of_a_row_edited_meanwhile(stored, events):
    svc = service(config(keys={KEY_NAME: held()}))
    by_hand(svc, **{"domain-name": "by.hand"})

    removed = asyncio.run(router_access.remove(svc, MANAGED, ALICE, RowStore(events, ("key_off",))))

    assert removed == router_access.Removal(True, router_access.Failure("unsaved_changes"))


@pytest.mark.parametrize("retried", [("graphql", "ssh"), ("graphql",), ()])
def test_what_an_earlier_run_could_not_save_is_saved_by_the_next_whatever_it_asks_for(stored, ssh, events, retried):
    svc = service()
    svc.device.save_answer = reply("disk full")
    steps, _configured, store = provision(svc, row(), events)
    assert step_of(steps, "save") == ("save", "failed", "save_failed")
    svc.device.save_answer = None

    steps, _configured, _store = provision(svc, row(username="vymanager", keypair=store.keypair), events, accepted=retried)

    assert step_of(steps, "commit") == ("commit", "skipped", None) and step_of(steps, "save") == ("save", "ok", None)
    assert svc.device.saved == svc.device.live


def limited(description="VyManager API and SSH"):
    """The nodes of a WAN limit beside a rule of the administrator's."""
    return {
        "group": {"address-group": {"VYMANAGER": {"address": ["192.0.2.10"]}}},
        "ipv4": {"input": {"filter": {"rule": {
            "10": {"action": "accept", "description": description}, "20": {"action": "drop", "description": "mine"},
        }}}},
    }


@pytest.mark.parametrize("before, after, saved", [
    # The limit's nodes are VyManager's, also when the firewall had none before.
    ({}, {"firewall": limited()}, None),
    ({"firewall": {"ipv4": {"input": {"filter": {"rule": {"20": {"action": "drop", "description": "mine"}}}}}}}, {"firewall": limited()}, True),
    # A rule of someone else's is not.
    ({"firewall": {}}, {"firewall": limited("theirs")}, None),
])
def test_the_wan_limit_counts_as_vymanagers_and_a_rule_beside_it_does_not(stored, before, after, saved):
    svc = service()
    svc.device.live = {**config(), **before}
    svc.device._live = {**config(), **after}

    expected = True if saved else router_access.Failure("unsaved_changes")
    assert router_access.save_own(svc) == expected
    assert len(svc.device.saves) == (1 if saved else 0)


def everything():
    """A router whose saved config holds the whole setup."""
    live = copy.deepcopy(config(graphql={"authentication": {"type": "key"}}, keys={KEY_NAME: held()}))
    live["firewall"] = limited()
    live["service"]["https"]["certificates"] = {"certificate": "vymanager-api"}
    live["pki"] = {"certificate": {"vymanager-api": {"certificate": "AAAA"}, "office": {"certificate": "BBBB"}}}
    return live


SOMEONE_ELSES = {
    "another key": (("system", "login", "user", "vymanager", "authentication", "public-keys", "admin"), held("AAAAadmin")),
    "a password": (("system", "login", "user", "vymanager", "authentication", "plaintext-password"), "x"),
    "a key's options": (("system", "login", "user", "vymanager", "authentication", "public-keys", KEY_NAME, "options"), "x"),
    "graphql authentication": (("service", "https", "api", "graphql", "authentication", "type"), "token"),
    "graphql introspection": (("service", "https", "api", "graphql", "introspection"), {}),
    "a rule of the limit": (("firewall", "ipv4", "input", "filter", "rule", "10", "action"), "drop"),
    "another certificate": (("service", "https", "certificates", "certificate"), "office"),
    "the certificate's text": (("pki", "certificate", "vymanager-api", "certificate"), "CCCC"),
    "the group's description": (("firewall", "group", "address-group", "VYMANAGER", "description"), "x"),
}


@pytest.mark.parametrize("path, value", SOMEONE_ELSES.values(), ids=SOMEONE_ELSES.keys())
def test_a_change_inside_what_a_setup_made_is_someone_elses(stored, path, value):
    """Alone it is not VyManager's to save, and beside something of VyManager's it is said."""
    svc = service()
    svc.device.live = everything()

    def change(live):
        node = live
        for name in path[:-1]:
            node = node[name]
        node[path[-1]] = value
        return live

    svc.device._live = change(everything())
    assert router_access.save_own(svc) is False

    svc.device._live["firewall"]["group"]["address-group"]["VYMANAGER"]["address"] = ["192.0.2.10", "192.0.2.11"]
    assert router_access.save_own(svc) == router_access.Failure("unsaved_changes") and svc.device.saves == []


@pytest.mark.parametrize("path", [
    ("service", "https", "api", "graphql"), ("system", "login", "user", "vymanager"),
    ("firewall", "group", "address-group", "VYMANAGER"), ("firewall", "ipv4", "input", "filter", "rule", "10"),
])
def test_a_node_of_the_setup_that_one_config_lacks_is_saved(stored, path):
    without = everything()
    parent = without
    for name in path[:-1]:
        parent = parent[name]
    del parent[path[-1]]
    for before, after in ((without, everything()), (everything(), without)):
        svc = service()
        svc.device.live, svc.device._live = before, after

        assert router_access.save_own(svc) is True and svc.device.saved == after


def test_a_replaced_key_is_saved(stored):
    svc = service(config(keys={KEY_NAME: held("AAAAolder"), "other": held("AAAAother")}))
    svc.device._live = config(keys={KEY_NAME: held(), "other": held("AAAAother")})

    assert router_access.save_own(svc) is True


def test_a_limit_on_a_router_without_a_firewall_is_saved(stored):
    svc = service()
    firewall = limited()
    del firewall["ipv4"]["input"]["filter"]["rule"]["20"]
    svc.device._live = {**config(), "firewall": firewall}

    assert router_access.save_own(svc) is True and svc.device.saved == svc.device.live


@pytest.mark.parametrize("name, own", [("vymanager-api", True), ("vymanager-api-2", True), ("office", False)])
def test_only_a_certificate_of_vymanagers_own_name_counts_as_its_own(stored, name, own):
    svc = service()
    live = copy.deepcopy(config(graphql={}))
    live["service"]["https"]["certificates"] = {"certificate": name}
    live["pki"] = {"certificate": {name: {"certificate": "AAAA"}}}
    svc.device._live = live

    assert router_access.save_own(svc) == (True if own else router_access.Failure("unsaved_changes"))


def test_a_reordered_list_of_someone_elses_is_an_unsaved_change(stored):
    svc = service()
    servers = ["192.0.2.1", "192.0.2.2"]
    svc.device.live = config()
    svc.device.saved["system"]["name-server"] = servers
    svc.device._live = copy.deepcopy(config(graphql={}))
    svc.device._live["system"]["name-server"] = servers[::-1]

    assert router_access.save_own(svc) == router_access.Failure("unsaved_changes") and svc.device.saves == []


def test_nothing_is_saved_while_a_new_certificate_is_not_seen_through(stored, monkeypatch):
    svc = service()
    apply(svc)
    monkeypatch.setattr(router_access, "_certificate_unfinished", lambda _service: True)
    unfinished = router_access.Failure("certificate_unfinished")

    assert (router_access.save_own(svc), router_access.save_config(svc)) == (unfinished, unfinished)
    assert svc.device.saves == []


def test_a_removal_that_takes_the_user_with_its_last_key_is_saved_whatever_the_user_held(stored, events):
    live = config(keys={KEY_NAME: held()})
    live["system"]["login"]["user"]["vymanager"]["full-name"] = "VyManager"
    svc = service(live)

    assert remove(svc, events) is True and svc.device.saved == svc.device.live == config()


def test_a_removal_from_a_router_that_never_held_the_key_saves_nothing(stored, events):
    svc = service()
    by_hand(svc, **{"domain-name": "by.hand"})

    assert remove(svc, events) is False and svc.device.saves == []


# ---------------------------------------------------------------------------
# A rollback timer pending on the router
# ---------------------------------------------------------------------------

BLOCKED = [("api", "ok", None), ("commit", "failed", "commit_confirm_pending"), ("confirm", "skipped", None), ("save", "skipped", None), ("ssh", "skipped", None)]


def test_a_setup_whose_commit_answer_was_lost_is_not_finished_while_its_timer_is_pending(confirming, ssh, events):
    confirming.device.commit_answer = unanswered(504)

    steps, _configured, store = provision(confirming, row(), events, accepted=("ssh",))

    assert steps[1] == ("commit", "failed", "outcome_unknown") and commit_confirm_state.blocking(ROW) is not None

    # The router carried the commit out, timer and all. Until the timer is confirmed it can take the key back.
    confirming.device.commit_answer = None
    confirming.device._live = config(keys={KEY_NAME: held(store.keypair.public_key.split()[1])})
    managed = row(username="vymanager", keypair=store.keypair)
    events.clear()

    steps, key_configured, _store = provision(confirming, managed, events, accepted=("ssh",))

    assert steps == BLOCKED and key_configured is False
    assert (events, ssh.logins, len(confirming.device.commits)) == ([], [], 1)

    commit_confirm_state.clear(ROW)
    steps, key_configured, _store = provision(confirming, managed, events, accepted=("ssh",))

    assert steps == [*UNSENT[:3], ("save", "ok", None), ("ssh", "ok", None)]
    assert key_configured is True and events[-1] == "key_works" and confirming.device.saved == confirming.device.live


def test_a_removal_whose_commit_answer_was_lost_is_not_finished_while_its_timer_is_pending(confirming, events):
    confirming.device.live = config(keys={KEY_NAME: held()})
    confirming.device.commit_answer = unanswered(504)

    assert remove(confirming, events) == ("outcome_unknown", None)
    assert commit_confirm_state.blocking(ROW) is not None

    confirming.device.commit_answer = None
    confirming.device._live = config()

    assert remove(confirming, events) == ("commit_confirm_pending", None)
    assert events == [] and len(confirming.device.commits) == 1

    commit_confirm_state.clear(ROW)

    assert remove(confirming, events) is False and events == ["clear_key"]
    assert confirming.device.saved == confirming.device.live


def test_a_timer_someone_else_armed_stops_a_run_that_would_send_nothing_and_names_nobody(reached, ssh, events):
    keypair = router_access.Keypair(**router_access.generate_keypair(ROW))
    reached.device.live = config(graphql={}, keys={KEY_NAME: held(keypair.public_key.split()[1])})
    device_keys.note("inst-other", HOST, 443, "org-2")
    device_keys.verified("inst-other")
    acting = commit_confirm_state.current_actor.set(BOB)
    commit_confirm_state.set_active("inst-other", 5)
    commit_confirm_state.current_actor.reset(acting)
    store = RowStore(events)

    steps, left = asyncio.run(
        router_access.provision(reached, row(keypair=keypair), ALICE, ("graphql", "ssh"), True, store, open_conn)
    )

    assert [(step.id, step.status, step.reason, step.detail) for step in steps] == [(*step, None) for step in BLOCKED]
    assert left == row(keypair=keypair) and (events, ssh.logins, reached.device.checks) == ([], [], [])
    assert remove(reached, events) == ("commit_confirm_pending", None) and events == []


def test_no_keypair_is_stored_for_a_run_a_pending_timer_stops(reached, ssh, events):
    commit_confirm_state.set_active(ROW, 5)

    steps, _configured, store = provision(reached, row(), events)

    assert steps == BLOCKED and (store.keypair, events, store.left) == (None, [], row())


def test_a_timer_armed_while_the_run_waited_for_the_router_is_seen_under_its_write_lock(reached):
    lock: Any = device_keys.write_lock(ROW)
    decided = []
    steps = []
    run = threading.Thread(
        target=lambda: steps.append(router_access.apply(reached, ALICE, lambda fresh: decided.append(fresh) or []))
    )
    with lock:
        run.start()
        # Long enough for the run to get as far as the lock: a check made
        # before the lock would have found no timer by now.
        run.join(0.3)
        assert run.is_alive()
        commit_confirm_state.set_active(ROW, 5)
    run.join(10)

    assert not run.is_alive()
    commit, _confirm = steps[0]
    assert (commit.status, commit.reason, decided) == ("failed", "commit_confirm_pending", [])


def test_a_row_that_only_names_the_router_is_stopped_by_its_timer_and_told_nothing_more(stored):
    """Its credentials were never answered: it learns that a timer is pending, not whose."""
    svc = service()
    device_keys.note(ROW, HOST, 443, "org-1")
    device_keys.note("inst-other", HOST, 443, "org-2")
    device_keys.verified("inst-other")
    acting = commit_confirm_state.current_actor.set(BOB)
    commit_confirm_state.set_active("inst-other", 5)
    commit_confirm_state.current_actor.reset(acting)

    assert apply(svc) == (("failed", "commit_confirm_pending", None), ("skipped", None))
    assert (svc.device.reads, svc.device.checks, svc.device.commits) == (0, [], [])


# ---------------------------------------------------------------------------
# The login for a key that reached the router without a run
# ---------------------------------------------------------------------------


def login(the_row, events, gone=()):
    failure = asyncio.run(router_access.login_with_stored_key(the_row, RowStore(events, gone), open_conn))
    return failure and (failure.reason, failure.detail)


def test_a_login_with_the_stored_key_tells_the_row_that_it_works(ssh, events):
    managed = row(username="vymanager", keypair=OPENS)

    assert login(managed, events) is None
    assert events == ["ssh", "ssh closed", "key_works"]
    (tried,) = ssh.logins
    assert (tried["username"], tried["host"], tried["instance_id"]) == ("vymanager", HOST, ROW)
    assert tried["client_keys"][0].export_public_key().decode().split()[1] == BODY
    assert tried["open_conn"] is open_conn


@pytest.mark.parametrize("error, reason", [
    (OSError("refused"), "ssh_unreachable"),
    (asyncssh.PermissionDenied("no"), "ssh_login"),
    (SshHostKeyRejected(), "ssh_host_key"),
])
def test_a_login_with_the_stored_key_that_fails_says_why_and_the_row_is_not_told(ssh, events, error, reason):
    ssh.error = error

    assert login(row(username="vymanager", keypair=OPENS), events) == (reason, None)
    assert events == ["ssh"]


def test_a_stored_key_that_does_not_open_is_not_tried(ssh, events):
    assert login(row(username="vymanager", keypair=KEYPAIR), events) == ("key_storage", None)
    assert login(row(username="vymanager"), events) == ("key_storage", None)
    assert events == [] and ssh.logins == []


def test_no_login_with_the_stored_key_is_tried_while_a_rollback_timer_is_pending(ssh, events):
    device_keys.note(ROW, HOST, 443, "org-1")
    device_keys.verified(ROW)
    acting = commit_confirm_state.current_actor.set(BOB)
    commit_confirm_state.set_active(ROW, 5)
    commit_confirm_state.current_actor.reset(acting)
    managed = row(username="vymanager", keypair=OPENS)

    assert login(managed, events) == ("commit_confirm_pending", None)
    assert events == [] and ssh.logins == []

    commit_confirm_state.clear(ROW)

    assert login(managed, events) is None and events[-1] == "key_works"


def test_a_row_edited_before_the_login_with_the_stored_key_is_noted_is_not_told(ssh, events):
    assert login(row(username="vymanager", keypair=OPENS), events, gone=("key_works",)) == ("instance_changed", None)
    assert events == ["ssh", "ssh closed"]


@pytest.mark.parametrize("username", [None, "admin"])
def test_a_login_with_the_stored_key_is_only_for_a_row_of_the_managed_user(ssh, events, username):
    with pytest.raises(ValueError, match="managed user"):
        login(row(username=username, keypair=OPENS), events)
    assert events == [] and ssh.logins == []


def test_a_row_is_made_from_a_record_as_the_database_gives_it():
    record = {
        "instance_id": ROW, "host": HOST, "sshPort": 2222, "sshUsername": "", "sshPublicKey": KEYPAIR.public_key,
        "sshEncryptedPrivKey": KEYPAIR.encrypted_private_key, "sshKeyNonce": KEYPAIR.nonce, "sshKeyConfigured": None,
        "name": "edge",
    }

    made = router_access.Row.of(record)

    assert made == router_access.Row(ROW, HOST, 2222, None, KEYPAIR.public_key, "enc", "nonce", False)
    assert set(router_access.ROW_COLUMNS.replace('"', "").replace("id AS ", "").split(", ")) == set(record) - {"name"}
