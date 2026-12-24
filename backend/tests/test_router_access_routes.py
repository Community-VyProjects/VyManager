"""The router-access routes: who may call them, what they answer and what they write to the row (#2166)."""

import contextlib
import logging
from types import SimpleNamespace
from typing import Any

import pytest
import requests
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient

import device_keys
import managed_instance
import router_access
import commit_confirm_state
import config_commits
import session_vyos_service
import vyos_service
from middleware.session import _SecureStr
from routers.session import router_access as routes
from tests import instance_rows
from tests import test_staged_save as staged_save
from tests.test_router_access import (
    GRAPHQL_OPS, HOST, KEY_NAME, KEYS, REJECTED, ROUTER, ROW, Router, answered, config, held, ssh_ops, unanswered,
)
from tests.test_staged_save import reply

_master_key, stored = staged_save._master_key, staged_save.stored

URL = f"/session/instances/{ROW}/router-access"
ADMIN = {"x-user": "u-alice"}


class Database:
    """The instance row and the users' roles, as the routes read and write them."""

    def __init__(self):
        self.roles = {"u-alice": "ADMIN", "u-viewer": "USER"}
        self.row = {
            "id": ROW, "siteId": "site-1", "orgId": "org-1", "name": "edge", "isActive": True,
            "host": HOST, "port": 443, "apiKey": "k",
            "protocol": "https", "verifySsl": False, "vyosVersion": "1.5", "timeout": 10,
            "commitConfirmEnabled": False, "commitConfirmMinutes": 5, "sshPort": 2222, "sshUsername": None,
            "sshPublicKey": None, "sshEncryptedPrivKey": None, "sshKeyNonce": None, "sshKeyConfigured": False,
        }
        self.open = 0
        self.writes = []
        # For each read of the row: whether a run for the instance was in progress then.
        self.read_in_a_run = []
        # Called before each write to the row: an edit or a delete made in between.
        self.on_write: Any = lambda: None

    @contextlib.asynccontextmanager
    async def unit_of_work(self, request):
        self.open += 1
        request.state.org_conn = self
        try:
            yield self
        finally:
            request.state.org_conn = None
            self.open -= 1

    async def fetchrow(self, query, instance_id):
        self.read_in_a_run.append(instance_id in router_access._running)
        if self.row is None or instance_id != self.row["id"]:
            return None
        return instance_rows.select(self.row, query)

    async def fetchval(self, query, *args):
        if "FROM users" in query:
            return self.roles.get(args[0])
        # Every write of the row is one of the run's, held to the row as it was read.
        assert "IS NOT DISTINCT FROM" in query
        self.on_write()
        written = instance_rows.update(self.row, query, args)
        if written is not None:
            self.writes.append(" ".join(query.split()))
        return written


@pytest.fixture
def database(monkeypatch):
    made = Database()
    monkeypatch.setattr(routes, "org_unit_of_work", made.unit_of_work)
    return made


class Lab(Router):
    """The router behind the instance, with the services the routes were given and what each was asked for with."""

    def __init__(self):
        super().__init__(config(), "1.5")
        self.built_from, self.services = [], []


@pytest.fixture
def lab(monkeypatch, database, stored):
    """The instance's router, wired into the service the routes get; no database is held while it works."""
    router = Lab()
    real = routes.instance_service

    def wired(instance, org_id):
        router.built_from.append((instance, org_id))
        service: Any = real(instance, org_id)
        service.device = router
        router.services.append(service)
        return service

    def working(name, call):
        def checked(*args, **kwargs):
            assert database.open == 0, f"a database connection is held across the router's {name}"
            return call(*args, **kwargs)
        return checked

    router.show = working("show", router.show)
    router.configure_multiple_op = working("configure", router.configure_multiple_op)
    monkeypatch.setattr(routes, "instance_service", wired)
    return router


@pytest.fixture
def ssh(monkeypatch, database):
    server = SimpleNamespace(error=None, logins=[])

    async def connect(**kwargs):
        assert database.open == 0, "a database connection is held across the SSH handshake"
        server.logins.append(kwargs)
        if server.error is not None:
            raise server.error

        async def wait_closed():
            return None

        return SimpleNamespace(close=lambda: None, wait_closed=wait_closed)

    monkeypatch.setattr(router_access, "connect_ssh", connect)
    return server


@pytest.fixture
def client(database):
    app = FastAPI()

    @app.middleware("http")
    async def signed_in(request: Request, call_next):
        user = request.headers.get("x-user")
        request.state.user = {"id": user, "name": None, "email": f"{user}@lab.example"} if user else None
        request.state.api_token_scopes = request.headers.get("x-scopes", "").split()
        request.state.api_token_allowed_instance_ids = request.headers.get("x-instances", "").split()
        request.state.api_token_allowed_site_ids = request.headers.get("x-sites", "").split()
        return await call_next(request)

    app.include_router(routes.router)
    return TestClient(app)


def call(client, method, **kwargs):
    if method == "POST":
        kwargs.setdefault("json", {"graphql": True, "ssh": True})
    return client.request(method, URL, **kwargs)


def untouched(database, lab):
    return (database.writes, lab.checks, lab.commits) == ([], [], [])


METHODS = ["GET", "POST", "DELETE"]


# ---------------------------------------------------------------------------
# Who may
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("method", METHODS)
def test_nobody_but_a_signed_in_site_admin_reaches_the_router(client, database, lab, method):
    assert call(client, method).status_code == 401
    assert call(client, method, headers={"x-user": "u-viewer"}).status_code == 403
    assert lab.reads == 0 and untouched(database, lab)


@pytest.mark.parametrize("method", METHODS)
@pytest.mark.parametrize("row", ["missing", "no organization", "another instance"])
def test_an_instance_that_is_not_there_is_a_404(client, database, lab, method, row):
    if row == "missing":
        database.row = None
    elif row == "no organization":
        database.row["orgId"] = None
    else:
        database.row["id"] = "inst-other"

    answer = call(client, method, headers=ADMIN)

    assert (answer.status_code, answer.json()["detail"]) == (404, "Instance not found")
    assert lab.reads == 0 and lab.built_from == []


@pytest.mark.parametrize("method", METHODS)
def test_another_organizations_instance_is_a_404(client, database, lab, monkeypatch, method):
    asked = []

    async def other_org(request, conn, org_id):
        asked.append(org_id)
        raise HTTPException(status_code=404, detail="Not found")

    monkeypatch.setattr(managed_instance, "assert_row_in_acting_org", other_org)

    assert call(client, method, headers=ADMIN).status_code == 404
    assert asked == ["org-1"] and lab.reads == 0 and lab.built_from == []


@pytest.mark.parametrize("method", ["POST", "DELETE"])
def test_a_read_only_token_changes_nothing(client, database, lab, method):
    answer = call(client, method, headers={**ADMIN, "x-scopes": "read"})

    assert answer.status_code == 403 and "read-only" in answer.json()["detail"]
    assert lab.reads == 0 and untouched(database, lab)


def test_a_read_only_token_reads_the_plan(client, lab):
    assert call(client, "GET", headers={**ADMIN, "x-scopes": "read"}).status_code == 200


@pytest.mark.parametrize("method", METHODS)
@pytest.mark.parametrize("scope, status", [
    ({"x-instances": "inst-other"}, 404),
    ({"x-sites": "site-other"}, 404),
    ({"x-instances": f"inst-other {ROW}"}, 200),
    ({"x-sites": "site-1"}, 200),
])
def test_a_token_restricted_to_other_instances_does_not_reach_this_one(client, lab, ssh, method, scope, status):
    answer = call(client, method, headers={**ADMIN, **scope})

    assert answer.status_code == status
    assert (lab.reads > 0) is (status == 200)


# ---------------------------------------------------------------------------
# The plan
# ---------------------------------------------------------------------------


def test_the_plan_of_a_new_row_lists_every_change_and_writes_nothing(client, database, lab):
    answer = call(client, "GET", headers=ADMIN)

    assert answer.status_code == 200
    assert answer.json() == {
        "managed_user": "vymanager",
        "ssh_username": None,
        "custom_user": False,
        "has_key": False,
        "key_configured": False,
        "api": {"ok": True, "reason": None, "detail": None},
        "changes": [
            {"id": "graphql", "needed": True, "commands": [
                "set service https api graphql",
                "set service https api graphql authentication type key",
            ]},
            {"id": "ssh", "needed": True, "commands": [
                f"set system login user vymanager authentication public-keys vymanager-{ROW} type ssh-ed25519",
                f"set system login user vymanager authentication public-keys vymanager-{ROW} key <key>",
            ]},
            {"id": "own_certificate", "needed": True, "commands": [
                "set pki certificate vymanager-api certificate <certificate>",
                "set pki certificate vymanager-api private key <key>",
                "set service https certificates certificate vymanager-api",
            ]},
        ],
        "wan": None,
        "wan_limited_on": [],
    }
    assert untouched(database, lab)


@pytest.mark.parametrize("method", ["GET", "POST"])
def test_an_instance_that_is_not_active_is_refused_as_connecting_to_it_is(client, database, lab, method):
    database.row["isActive"] = False

    answer = call(client, method, headers=ADMIN)

    assert (answer.status_code, answer.json()["detail"]) == (400, "Instance 'edge' is not active")
    assert lab.reads == 0 and lab.built_from == [] and untouched(database, lab)


def test_the_plan_of_a_row_with_its_own_user_leaves_out_the_ssh_change(client, database, lab):
    database.row.update(sshUsername="netops", sshKeyConfigured=True)
    lab.live = config(graphql={})

    plan = call(client, "GET", headers=ADMIN).json()

    assert (plan["ssh_username"], plan["custom_user"], plan["key_configured"]) == ("netops", True, True)
    assert plan["changes"][0] == {"id": "graphql", "needed": False, "commands": []}
    assert [change["id"] for change in plan["changes"]] == ["graphql", "own_certificate"]


@pytest.mark.parametrize("change", [{"protocol": "http"}, {"verifySsl": True}])
def test_the_certificate_is_offered_only_where_it_is_pinned(client, database, lab, change):
    database.row.update(change)

    plan = call(client, "GET", headers=ADMIN).json()

    assert [offered["id"] for offered in plan["changes"]] == ["graphql", "ssh"]


def test_the_certificate_is_made_only_when_it_is_asked_for(client, database, lab, ssh, monkeypatch):
    asked = []

    async def provision(service, row, actor, accepted, *_args, **_kwargs):
        asked.append(list(accepted))
        return [], row

    monkeypatch.setattr(router_access, "provision", provision)

    for body in ({}, {"graphql": True, "ssh": True}, {"own_certificate": True}):
        assert call(client, "POST", headers=ADMIN, json=body).status_code == 200

    assert asked == [[], ["graphql", "ssh"], ["own_certificate"]]


def test_the_plan_says_the_stored_key_is_on_the_router(client, database, lab):
    keypair = stored_keypair(database, sshUsername="vymanager")
    lab.live = config(keys={KEY_NAME: held(keypair["public_key"].split()[1])})

    plan = call(client, "GET", headers=ADMIN).json()

    assert (plan["ssh_username"], plan["has_key"]) == ("vymanager", True)
    assert [(change["id"], change["needed"]) for change in plan["changes"]][:2] == [("graphql", True), ("ssh", False)]
    assert plan["changes"][1]["commands"] == []


def test_the_plan_shows_the_stored_key_the_router_lacks(client, database, lab):
    keypair = stored_keypair(database, sshUsername="vymanager")

    plan = call(client, "GET", headers=ADMIN).json()

    assert plan["changes"][1]["needed"] is True
    assert plan["changes"][1]["commands"][1].endswith(" key " + keypair["public_key"].split()[1])


def test_the_plan_of_a_managed_row_whose_key_does_not_open_is_that_of_a_row_with_no_key(client, database, lab):
    """A backup restored under another master key: the key is on the router and of no use here."""
    managed_row(database)
    lab.live = config(graphql={}, keys={KEY_NAME: held()})

    plan = call(client, "GET", headers=ADMIN).json()

    assert (plan["has_key"], plan["key_configured"], plan["ssh_username"]) == (False, True, "vymanager")
    assert plan["changes"][1] == {"id": "ssh", "needed": True, "commands": [
        f"set system login user vymanager authentication public-keys vymanager-{ROW} type ssh-ed25519",
        f"set system login user vymanager authentication public-keys vymanager-{ROW} key <key>",
    ]}
    assert database.writes == []


def test_applying_that_plan_replaces_the_key_under_the_same_name_and_the_login_works(client, database, lab, ssh):
    managed_row(database)
    lab.live = config(graphql={}, keys={KEY_NAME: held()})

    answer = call(client, "POST", headers=ADMIN, json={"ssh": True, "test_ssh": True}).json()

    assert [step["status"] for step in answer["steps"]] == ["ok", "ok", "skipped", "ok", "ok"]
    assert (answer["key_configured"], answer["ssh_username"]) == (True, "vymanager")
    body = database.row["sshPublicKey"].split()[1]
    assert body != "AAAAbody" and database.row["sshEncryptedPrivKey"] != "e" and database.row["sshKeyConfigured"] is True
    assert lab.commits == [ssh_ops(body)[1:]] and len(ssh.logins) == 1
    assert lab.live["system"]["login"]["user"]["vymanager"]["authentication"]["public-keys"] == {KEY_NAME: held(body)}


def test_a_login_test_with_a_key_that_does_not_open_fails_with_the_reason(client, database, lab, ssh):
    managed_row(database)
    lab.live = config(graphql={}, keys={KEY_NAME: held()})
    before = key_columns(database)

    answer = call(client, "POST", headers=ADMIN, json={"test_ssh": True}).json()

    assert answer["steps"][4] == {"id": "ssh", "status": "failed", "reason": "key_storage", "detail": None}
    assert key_columns(database) == before and untouched(database, lab) and ssh.logins == []


def test_the_plan_of_a_row_with_its_own_user_says_what_the_row_stores(client, database, lab):
    managed_row(database)
    database.row["sshUsername"] = "netops"

    plan = call(client, "GET", headers=ADMIN).json()

    assert (plan["has_key"], plan["custom_user"], [change["id"] for change in plan["changes"]]) == (
        True, True, ["graphql", "own_certificate"],
    )


def test_a_key_without_its_private_half_is_no_key(client, database, lab):
    database.row.update(sshPublicKey="ssh-ed25519 AAAAbody")
    lab.live = config(keys={KEY_NAME: held()})

    plan = call(client, "GET", headers=ADMIN).json()

    assert plan["has_key"] is False and plan["changes"][1]["needed"] is True


def test_an_api_that_refuses_the_key_gives_no_changes(client, lab):
    lab.read_answer = unanswered(401)

    plan = call(client, "GET", headers=ADMIN).json()

    assert plan["api"] == {"ok": False, "reason": "refused", "detail": None} and plan["changes"] == []


def test_the_service_is_the_instances_own_built_from_the_row_as_a_session_builds_it(client, lab):
    before = device_keys.read_time()

    assert call(client, "GET", headers=ADMIN).status_code == 200

    ((instance, org_id),) = lab.built_from
    assert org_id == "org-1" and instance[device_keys.ROW_READ] == before
    assert str(instance["api_key"]) == "[REDACTED]" and instance["api_key"].value == "k"
    assert device_keys.orgs_on(ROUTER) == {"org-1"}
    # The row as the session middleware hands it to a request connected to the instance: one service for both.
    session_row = {
        "id": ROW, "name": "edge", "host": HOST, "port": 443, "api_key": _SecureStr("k"), "is_active": True,
        "vyos_version": "1.5", "protocol": "https", "verify_ssl": False, "commit_confirm_enabled": False,
        "commit_confirm_minutes": 5, "timeout": 10,
    }
    assert session_vyos_service.instance_service(session_row, None) is lab.services[0]


# ---------------------------------------------------------------------------
# Applying it
# ---------------------------------------------------------------------------


def test_the_run_sets_the_router_up_and_the_row_holds_the_key_that_works(client, database, lab, ssh, monkeypatch):
    pins = object()
    monkeypatch.setattr(routes, "independent_org_conn", lambda request: pins)

    answer = call(client, "POST", headers=ADMIN)

    assert answer.status_code == 200
    assert answer.json() == {
        "steps": [
            {"id": "api", "status": "ok", "reason": None, "detail": None},
            {"id": "commit", "status": "ok", "reason": None, "detail": None},
            {"id": "confirm", "status": "skipped", "reason": None, "detail": None},
            {"id": "save", "status": "ok", "reason": None, "detail": None},
            {"id": "ssh", "status": "ok", "reason": None, "detail": None},
        ],
        "key_configured": True,
        "ssh_username": "vymanager",
    }
    row = database.row
    assert (row["sshUsername"], row["sshKeyConfigured"]) == ("vymanager", True)
    assert row["sshPublicKey"].startswith("ssh-ed25519 ") and row["sshEncryptedPrivKey"] and row["sshKeyNonce"]
    assert lab.commits == [GRAPHQL_OPS + ssh_ops(row["sshPublicKey"].split()[1])]
    (login,) = ssh.logins
    assert (login["host"], login["port"], login["username"]) == (HOST, 2222, "vymanager")
    assert login["open_conn"]() is pins  # a connection of its own for the host key pin
    (change,) = lab.checks
    assert change == lab.commits[0]


def test_the_change_is_staged_as_the_calling_user(client, database, lab, ssh, monkeypatch):
    authors = []
    monkeypatch.setattr(config_commits, "record", lambda **entry: authors.append(
        (entry["actor_id"], entry["actor_name"], entry["actor_org_id"], entry["changes"][0]["author_id"])
    ))

    call(client, "POST", headers=ADMIN)

    assert authors == [("u-alice", "u-alice@lab.example", "org-1", "u-alice")]


def test_a_failed_login_leaves_the_key_unconfigured_and_the_next_call_tries_again(client, database, lab, ssh):
    ssh.error = ConnectionRefusedError()

    first = call(client, "POST", headers=ADMIN).json()

    assert first["steps"][4] == {"id": "ssh", "status": "failed", "reason": "ssh_unreachable", "detail": None}
    # The row is managed from the moment its keypair is stored, though the login failed.
    assert (first["key_configured"], first["ssh_username"]) == (False, "vymanager")
    stored_key = database.row["sshPublicKey"]
    assert (database.row["sshUsername"], database.row["sshKeyConfigured"]) == ("vymanager", False)

    ssh.error = None
    again = call(client, "POST", headers=ADMIN).json()

    assert [step["status"] for step in again["steps"]] == ["ok", "skipped", "skipped", "skipped", "ok"]
    assert (again["key_configured"], again["ssh_username"]) == (True, "vymanager")
    assert database.row["sshKeyConfigured"] is True
    assert database.row["sshPublicKey"] == stored_key and len(lab.commits) == 1


def test_a_change_that_was_not_accepted_is_not_made(client, database, lab, ssh):
    answer = call(client, "POST", headers=ADMIN, json={})

    assert [step["status"] for step in answer.json()["steps"]] == ["ok", "skipped", "skipped", "skipped", "skipped"]
    assert (answer.json()["key_configured"], answer.json()["ssh_username"]) == (False, None)
    assert untouched(database, lab) and ssh.logins == []


def stored_keypair(database, **columns):
    keypair = router_access.generate_keypair(ROW)
    database.row.update(
        sshPublicKey=keypair["public_key"], sshEncryptedPrivKey=keypair["encrypted_private_key"],
        sshKeyNonce=keypair["nonce"], **columns,
    )
    return keypair


def test_a_stored_key_that_already_works_for_another_user_is_kept_until_the_managed_login_works(client, database, lab, ssh):
    keypair = stored_keypair(database, sshKeyConfigured=True)
    ssh.error = ConnectionRefusedError()

    failed = call(client, "POST", headers=ADMIN).json()

    # The keypair was the row's already: nothing was written, so the row has no SSH username still.
    assert (failed["key_configured"], failed["ssh_username"]) == (True, None)
    assert (database.row["sshUsername"], database.row["sshKeyConfigured"], database.writes) == (None, True, [])

    ssh.error = None
    assert call(client, "POST", headers=ADMIN).json()["ssh_username"] == "vymanager"

    assert (database.row["sshUsername"], database.row["sshPublicKey"]) == ("vymanager", keypair["public_key"])


def test_a_public_key_stored_without_its_private_half_is_replaced(client, database, lab, ssh):
    database.row.update(sshPublicKey="ssh-ed25519 AAAAbody")

    answer = call(client, "POST", headers=ADMIN).json()

    assert answer["key_configured"] is True
    assert database.row["sshPublicKey"] != "ssh-ed25519 AAAAbody" and database.row["sshEncryptedPrivKey"]


def test_the_login_is_tried_for_a_key_on_the_router_without_accepting_a_change(client, database, lab, ssh):
    keypair = stored_keypair(database, sshUsername="vymanager")
    lab.live = config(keys={KEY_NAME: held(keypair["public_key"].split()[1])})

    answer = call(client, "POST", headers=ADMIN, json={"test_ssh": True}).json()

    # GraphQL is lacking, and was not accepted.
    assert [step["status"] for step in answer["steps"]] == ["ok", "skipped", "skipped", "skipped", "ok"]
    assert answer["key_configured"] is True and database.row["sshKeyConfigured"] is True
    assert (lab.checks, lab.commits, len(ssh.logins)) == ([], [], 1)


EDITS = [
    ("host", "moved.lab"), ("sshPort", 22), ("sshUsername", "netops"), ("sshPublicKey", "ssh-ed25519 AAAAother"),
]


@pytest.mark.parametrize("column, value", EDITS[:3] + [("deleted", None)])
def test_a_row_edited_or_deleted_before_its_key_is_stored_gets_none_and_nothing_is_sent(
    client, database, lab, ssh, column, value,
):
    def meanwhile():
        if column == "deleted":
            database.row = None
        else:
            database.row[column] = value

    database.on_write = meanwhile

    answer = call(client, "POST", headers=ADMIN).json()

    assert [(step["status"], step["reason"]) for step in answer["steps"]] == [
        ("ok", None), *[("skipped", None)] * 3, ("failed", "instance_changed"),
    ]
    assert answer["key_configured"] is False and untouched(database, lab) and ssh.logins == []
    # No keypair was stored, so the run did not make the row managed.
    assert answer["ssh_username"] != "vymanager"
    assert database.row is None or database.row["sshPublicKey"] is None


@pytest.mark.parametrize("column, value", EDITS)
def test_a_row_edited_during_the_login_is_not_told_its_key_works(client, database, lab, ssh, column, value):
    keypair = stored_keypair(database, sshUsername="vymanager")
    lab.live = config(graphql={}, keys={KEY_NAME: held(keypair["public_key"].split()[1])})
    database.on_write = lambda: database.row.update({column: value})

    answer = call(client, "POST", headers=ADMIN).json()

    assert answer["steps"][4] == {"id": "ssh", "status": "failed", "reason": "instance_changed", "detail": None}
    assert answer["key_configured"] is False and len(ssh.logins) == 1
    assert database.row["sshKeyConfigured"] is False and database.writes == []


@pytest.mark.parametrize("master_key", [None, "not-hex"])
def test_a_master_key_that_is_missing_or_malformed_is_a_failed_step_not_a_500(
    client, database, lab, ssh, monkeypatch, master_key,
):
    if master_key is None:
        monkeypatch.delenv("SSH_ENCRYPTION_KEY")
    else:
        monkeypatch.setenv("SSH_ENCRYPTION_KEY", master_key)

    answer = call(client, "POST", headers=ADMIN)

    assert answer.status_code == 200
    assert answer.json()["steps"][4] == {"id": "ssh", "status": "failed", "reason": "key_storage", "detail": None}
    assert untouched(database, lab)


@pytest.mark.parametrize("method", ["POST", "DELETE"])
def test_the_row_is_read_once_the_run_has_its_turn(client, database, lab, ssh, method):
    """Not before: a run that starts as another ends then reads the row that one left."""
    call(client, method, headers=ADMIN)

    # The first read only decides whether the caller may; the run works from the one made in its turn.
    assert database.read_in_a_run == [False, True]
    assert ROW not in router_access._running


@pytest.mark.parametrize("method", ["POST", "DELETE"])
@pytest.mark.parametrize("headers, status", [({}, 401), ({"x-user": "u-viewer"}, 403)])
def test_a_caller_who_may_not_never_takes_the_instances_turn(client, database, monkeypatch, method, headers, status):
    """Otherwise such a call would have an administrator's run answered busy."""
    taken = []

    @contextlib.contextmanager
    def exclusive(instance_id):
        taken.append(instance_id)
        yield True

    monkeypatch.setattr(router_access, "exclusive", exclusive)

    assert call(client, method, headers=headers).status_code == status
    assert taken == []


@pytest.mark.parametrize("method", ["POST", "DELETE"])
def test_a_second_run_for_the_instance_is_answered_busy(client, database, lab, ssh, method):
    database.row.update(sshUsername="vymanager")
    with router_access.exclusive(ROW):
        answer = call(client, method, headers=ADMIN)

    assert answer.status_code == 200
    if method == "POST":
        assert [(step["status"], step["reason"]) for step in answer.json()["steps"]] == [
            ("failed", "busy"), *[("skipped", None)] * 4,
        ]
        assert (answer.json()["key_configured"], answer.json()["ssh_username"]) == (False, "vymanager")
    else:
        assert answer.json() == {"success": False, "removed": False, "reason": "busy", "detail": None, "unsaved": None}
    assert lab.reads == 0 and untouched(database, lab)
    # The run that was turned away did not leave the instance busy: the next one is started.
    after = call(client, method, headers=ADMIN).json()
    assert (after["steps"][0] if method == "POST" else after)["reason"] != "busy"


@pytest.mark.parametrize("method", ["POST", "DELETE"])
@pytest.mark.parametrize("headers, status", [({}, 401), ({"x-user": "u-viewer"}, 403)])
def test_a_caller_who_may_not_is_not_told_that_a_run_is_in_progress(client, database, lab, method, headers, status):
    with router_access.exclusive(ROW):
        assert call(client, method, headers=headers).status_code == status


@pytest.mark.parametrize("method, run", [("GET", "read_config"), ("POST", "provision"), ("DELETE", "remove")])
def test_a_refusal_from_below_is_passed_on_as_it_is(client, lab, monkeypatch, method, run):
    def refused(*args, **kwargs):
        raise HTTPException(status_code=409, detail=vyos_service.SETTINGS_CHANGED)

    monkeypatch.setattr(router_access, run, refused)

    answer = call(client, method, headers=ADMIN)

    assert (answer.status_code, answer.json()["detail"]) == (409, vyos_service.SETTINGS_CHANGED)


@pytest.mark.parametrize("method, run", [("GET", "read_config"), ("POST", "provision"), ("DELETE", "remove")])
def test_an_unexpected_error_is_logged_and_answered_in_fixed_words(client, lab, monkeypatch, caplog, method, run):
    def broken(*args, **kwargs):
        raise RuntimeError("the router said: api-key-of-the-lab")

    monkeypatch.setattr(router_access, run, broken)

    with caplog.at_level(logging.ERROR):
        answer = call(client, method, headers=ADMIN)

    assert (answer.status_code, answer.json()) == (500, {"detail": "Internal server error"})
    assert [record.exc_info is not None for record in caplog.records] == [True]


@pytest.mark.parametrize("method, run", [("POST", "provision"), ("DELETE", "remove")])
def test_a_run_that_ended_in_an_error_lets_the_next_one_start(client, lab, ssh, monkeypatch, method, run):
    def broken(*args, **kwargs):
        raise RuntimeError("broken")

    with monkeypatch.context() as only_this_run:
        only_this_run.setattr(router_access, run, broken)
        assert call(client, method, headers=ADMIN).status_code == 500

    after = call(client, method, headers=ADMIN)

    assert after.status_code == 200
    assert (after.json()["steps"][0]["status"] if method == "POST" else after.json()["success"]) in ("ok", True)


# ---------------------------------------------------------------------------
# Taking it off again
# ---------------------------------------------------------------------------


def managed_row(database):
    database.row.update(
        sshUsername="vymanager", sshPublicKey="ssh-ed25519 AAAAbody", sshEncryptedPrivKey="e", sshKeyNonce="n",
        sshKeyConfigured=True,
    )


def key_columns(database):
    row = database.row
    return (row["sshUsername"], row["sshPublicKey"], row["sshEncryptedPrivKey"], row["sshKeyNonce"], row["sshKeyConfigured"])


@pytest.mark.parametrize("keys, sent", [
    ({KEY_NAME: held()}, [[{"op": "delete", "path": ["system", "login", "user", "vymanager"]}]]),
    (
        {KEY_NAME: held(), "other": held()},
        [[{"op": "delete", "path": [*KEYS, KEY_NAME]}]],
    ),
    (None, []),
])
def test_the_removal_takes_the_key_off_the_router_and_then_off_the_row(client, database, lab, keys, sent):
    managed_row(database)
    lab.live = config(keys=keys)

    answer = call(client, "DELETE", headers=ADMIN)

    assert answer.status_code == 200
    # Removed only when a delete was committed: not when the router held nothing of this instance.
    assert answer.json() == {"success": True, "removed": bool(sent), "reason": None, "detail": None, "unsaved": None}
    assert lab.commits == sent
    assert key_columns(database) == (None, None, None, None, False)


def test_a_removal_the_router_rejects_leaves_the_row_as_it_was(client, database, lab):
    managed_row(database)
    lab.live = config(keys={KEY_NAME: held()})
    lab.commit_answer = reply(REJECTED)
    before = key_columns(database)

    answer = call(client, "DELETE", headers=ADMIN).json()

    assert (answer["success"], answer["removed"], answer["reason"]) == (False, False, "rejected") and "[service https] bad" in answer["detail"]
    assert key_columns(database) == before and database.writes == []


def test_a_router_that_cannot_be_read_leaves_the_row_as_it_was(client, database, lab):
    managed_row(database)
    lab.read_answer = unanswered(401)

    assert call(client, "DELETE", headers=ADMIN).json() == {
        "success": False, "removed": False, "reason": "refused", "detail": None, "unsaved": None,
    }
    assert database.writes == []


def test_nothing_is_removed_for_a_user_of_the_administrators_own(client, database, lab):
    managed_row(database)
    database.row["sshUsername"] = "netops"
    lab.live = config(keys={KEY_NAME: held()})

    answer = call(client, "DELETE", headers=ADMIN)

    assert answer.status_code == 400 and "own SSH user" in answer.json()["detail"]
    assert lab.reads == 0 and untouched(database, lab)


def test_the_removal_leaves_the_key_of_a_row_with_no_ssh_username(client, database, lab):
    """Such a row's key may be one installed by hand under another user, which the removal did not take off."""
    managed_row(database)
    database.row["sshUsername"] = None
    before = key_columns(database)

    answer = call(client, "DELETE", headers=ADMIN)

    assert answer.json()["success"] is True
    assert key_columns(database) == before and database.writes == []


@pytest.mark.parametrize("column, value", EDITS[:2] + EDITS[3:])
def test_the_key_of_a_row_edited_during_the_removal_is_not_forgotten(client, database, lab, column, value):
    """Another key stored meanwhile is not the one that was taken off the router."""
    managed_row(database)
    lab.live = config(keys={KEY_NAME: held()})
    database.on_write = lambda: database.row.update({column: value})

    answer = call(client, "DELETE", headers=ADMIN).json()

    assert answer == {"success": False, "removed": False, "reason": "instance_changed", "detail": None, "unsaved": None}
    assert len(lab.commits) == 1 and database.writes == [] and database.row["sshEncryptedPrivKey"] == "e"


def test_the_key_of_an_instance_that_is_not_active_can_be_removed(client, database, lab):
    """Else deleting a managed instance that was set inactive would leave its key on the router."""
    managed_row(database)
    database.row["isActive"] = False
    lab.live = config(keys={KEY_NAME: held()})

    answer = call(client, "DELETE", headers=ADMIN)

    assert (answer.status_code, answer.json()["removed"]) == (200, True)
    assert "vymanager" not in lab.live["system"]["login"]["user"]
    assert key_columns(database) == (None, None, None, None, False)


def test_a_removal_whose_answer_was_lost_says_so_and_a_second_call_finishes_it(client, database, lab):
    managed_row(database)
    lab.live = config(keys={KEY_NAME: held()})
    lab.commit_answer = requests.exceptions.ReadTimeout("lost")
    before = key_columns(database)

    first = call(client, "DELETE", headers=ADMIN).json()

    assert first == {"success": False, "removed": False, "reason": "outcome_unknown", "detail": None, "unsaved": None}
    assert key_columns(database) == before

    # The router carried the delete out after the request timed out.
    lab.commit_answer = None
    lab._live = config()
    second = call(client, "DELETE", headers=ADMIN).json()

    assert second == {"success": True, "removed": False, "reason": None, "detail": None, "unsaved": None}
    assert len(lab.commits) == 1 and key_columns(database) == (None, None, None, None, False)
    assert lab.saved == lab.live


# ---------------------------------------------------------------------------
# Saving everything, for what was not saved by itself (#2234)
# ---------------------------------------------------------------------------


def unsaved_by_others(lab):
    """Someone changed the router on its console and did not save."""
    lab._live = {**lab.live, "protocols": {"static": {}}}


def test_a_setup_beside_another_unsaved_change_is_saved_once_that_is_asked_for(client, database, lab, ssh):
    unsaved_by_others(lab)

    answer = call(client, "POST", headers=ADMIN).json()

    assert answer["steps"][3] == {"id": "save", "status": "failed", "reason": "unsaved_changes", "detail": None}
    assert lab.saves == [] and answer["key_configured"] is True

    saved = client.post(f"{URL}/save", headers=ADMIN)

    assert (saved.status_code, saved.json()) == (200, {"success": True, "reason": None, "detail": None})
    assert lab.saves == [lab.live] and len(lab.commits) == 1


def test_a_removal_beside_another_unsaved_change_says_that_it_is_not_saved(client, database, lab):
    managed_row(database)
    database.row["isActive"] = False
    lab.live = config(keys={KEY_NAME: held()})
    unsaved_by_others(lab)

    answer = call(client, "DELETE", headers=ADMIN).json()

    assert answer == {
        "success": True, "removed": True, "reason": None, "detail": None,
        "unsaved": {"reason": "unsaved_changes", "detail": None},
    }
    # The row keeps the key until the removal is saved, as one that does not work.
    assert lab.saves == [] and key_columns(database)[0] == "vymanager" and key_columns(database)[-1] is False
    # Also for an instance that is not active, whose key can be removed as well.
    assert client.post(f"{URL}/save", headers=ADMIN).json()["success"] is True
    assert "vymanager" not in lab.saved["system"]["login"]["user"]
    assert call(client, "DELETE", headers=ADMIN).json()["unsaved"] is None
    assert key_columns(database) == (None, None, None, None, False)


def test_a_save_that_fails_is_answered_with_its_reason(client, database, lab):
    lab.save_answer = reply("disk full")

    assert client.post(f"{URL}/save", headers=ADMIN).json() == {
        "success": False, "reason": "save_failed", "detail": "disk full",
    }


def test_nothing_is_saved_while_a_run_or_a_rollback_timer_is_in_progress(client, database, lab):
    with router_access.exclusive(ROW):
        busy = client.post(f"{URL}/save", headers=ADMIN).json()
    assert call(client, "GET", headers=ADMIN).status_code == 200  # the row has reached its router
    commit_confirm_state.set_active(ROW, 5)
    waiting = client.post(f"{URL}/save", headers=ADMIN).json()

    assert (busy["reason"], waiting) == ("busy", {"success": False, "reason": "commit_confirm_pending", "detail": None})
    assert lab.saves == []


@pytest.mark.parametrize("headers, status", [
    ({}, 401), ({"x-user": "u-viewer"}, 403), ({**ADMIN, "x-scopes": "read"}, 403),
])
def test_the_save_is_for_a_site_admin_who_may_write(client, database, lab, headers, status):
    assert client.post(f"{URL}/save", headers=headers).status_code == status
    assert lab.saves == [] and lab.reads == 0


@pytest.mark.parametrize("headers, status", [
    ({**ADMIN, "x-instances": "inst-other"}, 404), ({**ADMIN, "x-sites": "site-other"}, 404),
    ({**ADMIN, "x-instances": f"inst-other {ROW}"}, 200),
])
def test_a_save_with_a_token_for_other_instances_is_not_made(client, database, lab, headers, status):
    assert client.post(f"{URL}/save", headers=headers).status_code == status
    assert len(lab.saves) == (status == 200)


def test_a_save_for_another_instance_or_organization_is_not_made(client, database, lab, monkeypatch):
    async def other_org(*_args, **_kwargs):
        raise HTTPException(status_code=404, detail="Not found")

    assert client.post(f"{URL.replace(ROW, 'inst-none')}/save", headers=ADMIN).status_code == 404
    monkeypatch.setattr(managed_instance, "assert_row_in_acting_org", other_org)
    assert client.post(f"{URL}/save", headers=ADMIN).status_code == 404
    assert lab.saves == []


def test_a_user_who_may_not_save_is_not_told_that_a_run_is_in_progress(client, database, lab):
    with router_access.exclusive(ROW):
        assert client.post(f"{URL}/save", headers={"x-user": "u-viewer"}).status_code == 403


def test_a_save_that_breaks_is_logged_and_answered_in_fixed_words(client, database, lab, monkeypatch, caplog):
    def broken(_service):
        raise RuntimeError("secret-ish")

    monkeypatch.setattr(router_access, "save_config", broken)

    answer = client.post(f"{URL}/save", headers=ADMIN)

    assert (answer.status_code, answer.json()["detail"]) == (500, "Internal server error")
    assert "save_router_config" in caplog.text


@pytest.mark.parametrize("method", ["POST", "DELETE"])
def test_a_rollback_timer_pending_on_the_router_stops_the_run_until_it_is_gone(client, database, lab, ssh, method):
    """Also a run with nothing left to send: the router can still take back what it would find done."""
    keypair = stored_keypair(database, sshUsername="vymanager")
    on_router = config(graphql={}, keys={KEY_NAME: held(keypair["public_key"].split()[1])})
    lab.live = on_router if method == "POST" else config()
    assert call(client, "GET", headers=ADMIN).status_code == 200  # the row has reached its router
    commit_confirm_state.set_active(ROW, 5)
    before = key_columns(database)

    answer = call(client, method, headers=ADMIN).json()

    if method == "POST":
        assert [(step["status"], step["reason"], step["detail"]) for step in answer["steps"]] == [
            ("ok", None, None), ("failed", "commit_confirm_pending", None), *[("skipped", None, None)] * 3,
        ]
        assert (answer["key_configured"], answer["ssh_username"]) == (False, "vymanager")
    else:
        assert answer == {"success": False, "removed": False, "reason": "commit_confirm_pending", "detail": None, "unsaved": None}
    assert key_columns(database) == before and untouched(database, lab) and ssh.logins == []

    commit_confirm_state.clear(ROW)
    answer = call(client, method, headers=ADMIN).json()

    assert answer.get("success", answer.get("key_configured")) is True
    assert key_columns(database)[4] is (method == "POST")


# ---------------------------------------------------------------------------
# The WAN limit
# ---------------------------------------------------------------------------

PREVIEW = f"{URL}/wan"
CHOICE = {"interface": "eth0", "addresses": ["203.0.113.10"]}


@pytest.fixture
def wan_lab(lab, monkeypatch):
    def post_api(_service, endpoint, data, **_):
        return lab.configure_multiple_op(data["commands"]) if endpoint == "configure" else reply()

    # The commit with a rollback timer and its confirming do not go through the device.
    monkeypatch.setattr(vyos_service.VyOSService, "_post_api", post_api)
    lab.live["interfaces"] = {"ethernet": {"eth0": {"description": "uplink"}}}
    show = lab.show
    lab.show = lambda path=None: (
        answered(200, "tcp        0      0 198.51.100.2:443        203.0.113.10:50026      ESTABLISHED\n") if path == ["system", "connections"] else show(path)
    )
    return lab


def test_the_plan_says_what_the_limit_is_picked_from(client, database, wan_lab):
    answer = call(client, "GET", headers=ADMIN).json()

    assert answer["changes"][-1] == {"id": "wan", "needed": True, "commands": []}
    assert answer["wan"] == {
        "interfaces": [{"name": "eth0", "type": "ethernet", "description": "uplink"}], "addresses": ["203.0.113.10"],
    }
    assert untouched(database, wan_lab)


def test_the_preview_gives_the_commands_the_run_then_sends(client, database, wan_lab, ssh):
    preview = client.get(PREVIEW, params=CHOICE, headers=ADMIN)

    assert preview.status_code == 200 and untouched(database, wan_lab)
    assert (preview.json()["reason"], len(preview.json()["commands"])) == (None, 17)
    answer = call(client, "POST", headers=ADMIN, json={"wan": {"interface": "eth0", "addresses": ["203.0.113.10"]}})

    assert [step["status"] for step in answer.json()["steps"]][:2] == ["ok", "ok"]
    assert router_access.command_lines(wan_lab.commits[0]) == preview.json()["commands"]
    # With the limit in place there is nothing left to pick.
    again = call(client, "GET", headers=ADMIN).json()
    assert again["changes"][-1] == {"id": "wan", "needed": False, "commands": []}
    assert (again["wan"], again["wan_limited_on"]) == (None, ["eth0"])


def test_the_preview_says_why_a_choice_cannot_be_made(client, wan_lab):
    refused = client.get(PREVIEW, params={**CHOICE, "addresses": ["192.0.2.1"]}, headers=ADMIN).json()
    assert refused == {"commands": [], "reason": "wan_cut_off", "detail": "203.0.113.10"}

    wan_lab.read_answer = unanswered(401)
    assert client.get(PREVIEW, params=CHOICE, headers=ADMIN).json()["reason"] == "refused"


@pytest.mark.parametrize("headers, status", [({}, 401), ({"x-user": "u-viewer"}, 403)])
def test_the_preview_is_for_a_site_admin(client, wan_lab, headers, status):
    assert client.get(PREVIEW, params=CHOICE, headers=headers).status_code == status
    assert wan_lab.reads == 0


@pytest.mark.parametrize("choice", [
    {"interface": "", "addresses": ["203.0.113.10"]}, {"interface": "eth0"}, {"interface": "eth0", "addresses": ["office"]},
])
def test_a_choice_that_is_none_is_a_422(client, wan_lab, choice):
    assert client.get(PREVIEW, params=choice, headers=ADMIN).status_code == 422
    assert call(client, "POST", headers=ADMIN, json={"wan": choice}).status_code == 422
    assert wan_lab.reads == 0


def test_an_appliance_is_not_offered_the_limit_and_refuses_it(client, database, wan_lab, monkeypatch):
    monkeypatch.setenv("VYMANAGER_MODE", "appliance")

    plan = call(client, "GET", headers=ADMIN).json()
    assert ([change["id"] for change in plan["changes"]], plan["wan"]) == (["graphql", "ssh", "own_certificate"], None)
    assert client.get(PREVIEW, params=CHOICE, headers=ADMIN).status_code == 400
    body = {"wan": {"interface": "eth0", "addresses": ["203.0.113.10"]}}
    assert call(client, "POST", headers=ADMIN, json=body).status_code == 400
    assert untouched(database, wan_lab)


def test_a_preview_that_breaks_is_logged_and_answered_in_fixed_words(client, wan_lab, monkeypatch, caplog):
    def breaks(*_args):
        raise RuntimeError("secret")

    monkeypatch.setattr(router_access, "wan_change", breaks)

    answer = client.get(PREVIEW, params=CHOICE, headers=ADMIN)

    assert (answer.status_code, answer.json()["detail"]) == (500, "Internal server error")
    assert "Unhandled error in preview_wan_limit" in caplog.text


def test_the_routes_are_part_of_the_application():
    from app import app

    path = app.openapi()["paths"]["/session/instances/{instance_id}/router-access"]

    assert sorted(path) == ["delete", "get", "post"]
