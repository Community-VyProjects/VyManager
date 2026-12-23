"""The appliance's own SSH access: the key the installer leaves is stored, and the login is tried (#2166)."""

import asyncio
import contextlib
import logging
import re
import shutil
import subprocess
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import asyncpg
import asyncssh
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.asymmetric.rsa import generate_private_key as generate_rsa_key

import appliance_access
import appliance_mode
import commit_confirm_state
import router_access
from tests import test_staged_save as staged_save
from utils.ssh import SshHostKeyRejected

_master_key = staged_save._master_key

INSTANCE = appliance_mode.INSTANCE_ID
HOST = "192.0.2.1"
INSTALLER = Path(__file__).resolve().parents[2] / "install-vyos.sh"


def openssh(private_key) -> bytes:
    return private_key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.OpenSSH, serialization.NoEncryption(),
    )


def public_line(pem: bytes) -> str:
    """The ``<type> <body>`` of a private key, as a row stores it."""
    return " ".join(asyncssh.import_private_key(pem).export_public_key().decode("ascii").split()[:2])


def stored_key(pem: bytes, configured: bool = False, username: str = router_access.MANAGED_USER) -> dict:
    """The columns of a row that holds this key, which opens under the tests' master key."""
    with pytest.MonkeyPatch.context() as patched:
        patched.setenv("SSH_ENCRYPTION_KEY", staged_save.KEY_A)
        keypair = router_access.Keypair(**appliance_access.keypair_from_pem(pem, INSTANCE))
    return {
        "sshUsername": username, "sshPublicKey": keypair.public_key, "sshEncryptedPrivKey": keypair.encrypted_private_key,
        "sshKeyNonce": keypair.nonce, "sshKeyConfigured": configured,
    }


PEM = openssh(Ed25519PrivateKey.generate())
PUBLIC = public_line(PEM)
OTHER_PEM = openssh(Ed25519PrivateKey.generate())
# A line of the private key file: what no log may hold.
SECRET_LINE = PEM.decode().splitlines()[1]


class Database:
    """The pool, its one connection and the seeded instance's row, as the appliance reads and writes them."""

    def __init__(self):
        self.row: Any = {
            "id": INSTANCE, "host": HOST, "sshPort": 22, "sshUsername": None, "sshPublicKey": None,
            "sshEncryptedPrivKey": None, "sshKeyNonce": None, "sshKeyConfigured": False,
        }
        self.open = 0
        self.contexts = []
        self.writes = []
        self.fail_write: Any = None
        # Called before each read of the row: an edit made in between.
        self.on_read: Any = lambda: None

    @contextlib.asynccontextmanager
    async def acquire(self):
        self.open += 1
        try:
            yield self
        finally:
            self.open -= 1

    @contextlib.asynccontextmanager
    async def transaction(self):
        yield

    def _columns(self, query):
        """Only the columns the query names: a column left out of it is not answered."""
        named = re.findall(r"\w+", query.split("FROM")[0])
        return {name: value for name, value in self.row.items() if name in named}

    async def fetchrow(self, query, instance_id):
        assert self.contexts and self.contexts[-1] == (appliance_mode.ORG_ID, "true")
        self.on_read()
        if self.row is None or instance_id != self.row["id"]:
            return None
        return self._columns(query)

    async def execute(self, query, *args):
        if "set_config" in query:
            self.contexts.append(args)
            return
        query = " ".join(query.split())
        assert query == (
            'UPDATE instances SET "sshPublicKey" = $2, "sshEncryptedPrivKey" = $3, "sshKeyNonce" = $4, '
            '"sshKeyConfigured" = false, "sshUsername" = $5, "updatedAt" = NOW() WHERE id = $1'
        )
        if self.fail_write is not None:
            raise self.fail_write
        instance_id, public, encrypted, nonce, username = args
        assert instance_id == self.row["id"]
        self.writes.append("handed")
        self.row.update(
            sshPublicKey=public, sshEncryptedPrivKey=encrypted, sshKeyNonce=nonce, sshKeyConfigured=False,
            sshUsername=username,
        )

    async def fetchval(self, query, instance_id, host, ssh_port, public_key, username, *values):
        """The write of ``router_access.RowStore`` that tells the row its key works."""
        assert self.contexts and self.contexts[-1] == (appliance_mode.ORG_ID, "true")
        assert '"sshKeyConfigured" = true, "sshUsername" = $6' in query
        row = self.row
        as_read = (instance_id, host, ssh_port, public_key, username)
        if row is None or (row["id"], row["host"], row["sshPort"], row["sshPublicKey"], row["sshUsername"] or "") != as_read:
            return None
        self.writes.append("works")
        row.update(sshKeyConfigured=True, sshUsername=values[0])
        return row["id"]

    def stored_row(self) -> router_access.Row:
        return router_access.Row.of(self.row)


@pytest.fixture
def database():
    return Database()


@pytest.fixture
def key_file(tmp_path, monkeypatch):
    path = tmp_path / "ssh_key"
    path.write_bytes(PEM)
    path.chmod(0o600)
    monkeypatch.setenv(appliance_access.KEY_FILE_ENV, str(path))
    return path


def take(database) -> bool:
    return asyncio.run(appliance_access.take_handed_key(database))


# ---------------------------------------------------------------------------
# The key the installer left
# ---------------------------------------------------------------------------


def test_the_key_is_stored_encrypted_for_the_managed_user_and_the_file_is_deleted(database, key_file):
    assert take(database) is True
    row = database.stored_row()
    assert (row.ssh_username, row.public_key, row.key_configured) == (router_access.MANAGED_USER, PUBLIC, False)
    assert PEM.decode() not in (row.encrypted_private_key or "")
    assert router_access.usable_keypair(row) is not None
    opened = router_access._private_key(row)
    assert opened is not None and public_line(opened.export_private_key()) == PUBLIC
    assert not key_file.exists()
    assert database.open == 0


@pytest.mark.skipif(shutil.which("ssh-keygen") is None, reason="needs ssh-keygen")
def test_a_key_made_the_way_the_installer_makes_it_is_taken(database, key_file):
    key_file.unlink()
    assert '  ssh-keygen -q -t ed25519 -N "" -C "$SSH_KEY_NAME" -f "${KEY_TMP}/ssh_key"\n' in INSTALLER.read_text()
    subprocess.run(
        ["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", "vymanager-appliance_instance", "-f", str(key_file)],
        check=True,
    )
    body = key_file.with_suffix(".pub").read_text().split()[1]
    assert take(database) is True
    row = database.stored_row()
    # The body the installer puts in its set command is the one the row is compared with (router_access.plan).
    assert row.public_key == f"{router_access.KEY_TYPE} {body}"
    assert router_access._private_key(row) is not None
    assert not key_file.exists()


def test_nothing_is_read_without_the_variable_or_without_a_file(database, tmp_path, monkeypatch):
    monkeypatch.delenv(appliance_access.KEY_FILE_ENV, raising=False)
    assert take(database) is False
    monkeypatch.setenv(appliance_access.KEY_FILE_ENV, str(tmp_path / "absent"))
    assert take(database) is False
    monkeypatch.setenv(appliance_access.KEY_FILE_ENV, str(tmp_path))
    assert take(database) is False
    assert database.contexts == [] and database.writes == []


@pytest.mark.parametrize("held", [
    {"sshUsername": router_access.MANAGED_USER, "sshPublicKey": "ssh-ed25519 AAAAold", "sshEncryptedPrivKey": "enc",
     "sshKeyNonce": "nonce", "sshKeyConfigured": True},
    stored_key(OTHER_PEM),
    stored_key(OTHER_PEM, username=""),
    {"sshPublicKey": PUBLIC},
], ids=["works but does not open", "opens but not known to work", "no username", "public half only"])
def test_the_key_replaces_the_one_a_row_of_the_managed_user_holds(database, key_file, held):
    """A reinstall has put the new public key on the router under the same key name."""
    database.row.update(held)

    assert take(database) is True
    row = database.stored_row()
    assert (row.ssh_username, row.public_key, row.key_configured) == (router_access.MANAGED_USER, PUBLIC, False)
    assert router_access._private_key(row) is not None
    assert not key_file.exists()


def test_a_key_that_works_and_opens_is_not_replaced(database, key_file, caplog):
    """No installer run finds such a row: each makes a new master key. The file is still not left on disk."""
    database.row.update(stored_key(OTHER_PEM, configured=True))
    before = dict(database.row)

    with caplog.at_level(logging.WARNING, logger="appliance_access"):
        assert take(database) is False
    assert database.row == before and database.writes == []
    assert not key_file.exists()
    assert "an SSH key that works" in caplog.text


def test_a_row_with_its_own_ssh_user_is_left_as_it_is_and_the_file_is_deleted(database, key_file, caplog):
    database.row.update(sshUsername="admin", sshPublicKey="ssh-ed25519 AAAAown", sshKeyConfigured=True)
    before = dict(database.row)
    with caplog.at_level(logging.WARNING, logger="appliance_access"):
        assert take(database) is False
    assert database.row == before and database.writes == []
    assert not key_file.exists()
    assert "its own SSH user" in caplog.text


@pytest.mark.parametrize("configured", [False, True])
def test_a_key_the_row_already_holds_is_not_stored_again(database, key_file, configured):
    """The file of a start that could not delete it."""
    database.row.update(stored_key(PEM, configured=configured))
    before = dict(database.row)

    assert take(database) is False
    assert database.row == before and database.writes == []
    assert not key_file.exists()


def test_a_key_the_row_holds_but_cannot_open_is_stored_again(database, key_file, monkeypatch):
    assert take(database) is True
    key_file.write_bytes(PEM)
    monkeypatch.setenv("SSH_ENCRYPTION_KEY", "22" * 32)
    assert router_access._private_key(database.stored_row()) is None

    assert take(database) is True
    assert database.stored_row().public_key == PUBLIC and router_access._private_key(database.stored_row()) is not None
    assert database.writes == ["handed", "handed"]


def test_the_file_stays_while_the_instance_has_no_row(database, key_file):
    database.row = None
    assert take(database) is False
    assert key_file.read_bytes() == PEM


def test_the_file_stays_when_the_row_cannot_be_written(database, key_file):
    database.fail_write = asyncpg.PostgresError("no")
    with pytest.raises(asyncpg.PostgresError):
        take(database)
    assert key_file.read_bytes() == PEM
    assert database.open == 0


def _rsa() -> bytes:
    return openssh(generate_rsa_key(public_exponent=65537, key_size=2048))


def _under_a_passphrase() -> bytes:
    return Ed25519PrivateKey.generate().private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.OpenSSH,
        serialization.BestAvailableEncryption(b"passphrase"),
    )


@pytest.mark.parametrize(
    "content", [b"", b"not a key\n", PEM[: len(PEM) // 2], _rsa(), _under_a_passphrase()],
    ids=["empty", "text", "cut", "rsa", "passphrase"],
)
def test_a_file_that_holds_no_key_of_the_managed_users_type_is_deleted_and_nothing_is_stored(
    database, key_file, caplog, content,
):
    key_file.write_bytes(content)
    with caplog.at_level(logging.ERROR, logger="appliance_access"):
        assert take(database) is False
    assert database.contexts == [] and database.writes == []
    assert not key_file.exists()
    assert "cannot be stored" in caplog.text


@pytest.mark.parametrize("master_key", [None, "short"])
def test_without_a_master_key_nothing_is_stored_and_the_key_is_not_left_on_disk(
    database, key_file, monkeypatch, master_key,
):
    if master_key is None:
        monkeypatch.delenv("SSH_ENCRYPTION_KEY")
    else:
        monkeypatch.setenv("SSH_ENCRYPTION_KEY", master_key)
    assert take(database) is False
    assert database.writes == []
    assert not key_file.exists()


def test_an_error_that_quotes_the_key_is_logged_by_its_kind_only(database, key_file, monkeypatch, caplog):
    def quoting(pem, instance_id):
        raise ValueError(f"cannot read {pem.decode()}")

    monkeypatch.setattr(appliance_access, "keypair_from_pem", quoting)
    with caplog.at_level(logging.DEBUG):
        assert take(database) is False
    assert "ValueError" in caplog.text and SECRET_LINE not in caplog.text
    assert not key_file.exists()


def test_a_file_that_cannot_be_deleted_is_said_and_the_key_is_still_stored(database, key_file, monkeypatch, caplog):
    def refuse(self):
        raise PermissionError(13, f"denied {SECRET_LINE}")

    monkeypatch.setattr(appliance_access.Path, "unlink", refuse)
    with caplog.at_level(logging.DEBUG):
        assert take(database) is True
    assert database.stored_row().public_key == PUBLIC
    assert "could not be deleted (PermissionError)" in caplog.text and SECRET_LINE not in caplog.text


# ---------------------------------------------------------------------------
# The login
# ---------------------------------------------------------------------------


@pytest.fixture
def ssh(monkeypatch, database):
    """The SSH server the login is tried against: ``ssh.errors`` are raised in turn in place of a login."""
    server = SimpleNamespace(errors=[], logins=[], pauses=0, on_pause=lambda: None)

    async def connect(**kwargs):
        assert database.open == 0, "a database connection is held across the SSH handshake"
        assert router_access._running == {INSTANCE}
        server.logins.append(kwargs)
        if server.errors:
            error = server.errors.pop(0)
            if error is not None:
                raise error

        async def wait_closed():
            return None

        return SimpleNamespace(close=lambda: None, wait_closed=wait_closed)

    async def pause():
        server.pauses += 1
        server.on_pause()

    monkeypatch.setattr(router_access, "connect_ssh", connect)
    monkeypatch.setattr(appliance_access, "_pause", pause)
    return server


@pytest.fixture
def handed(database, key_file):
    assert take(database) is True
    database.writes.clear()
    return database


def try_login(database) -> None:
    asyncio.run(appliance_access.try_login(database))


def test_the_login_is_tried_as_the_managed_user_with_the_handed_key_and_the_row_is_told(handed, ssh, capsys):
    try_login(handed)
    assert "SSH login with its stored key works" in capsys.readouterr().out
    (login,) = ssh.logins
    assert (login["instance_id"], login["host"], login["port"], login["username"]) == (
        INSTANCE, HOST, 22, router_access.MANAGED_USER,
    )
    (key,) = login["client_keys"]
    assert public_line(key.export_private_key()) == PUBLIC
    assert handed.stored_row().key_configured is True and handed.writes == ["works"]
    assert ssh.pauses == 0 and router_access._running == set()


def test_the_pin_is_stored_through_a_connection_of_the_instances_organization(handed, ssh):
    try_login(handed)
    handed.contexts.clear()

    async def use():
        async with ssh.logins[0]["open_conn"]() as conn:
            assert conn is handed and handed.open == 1

    asyncio.run(use())
    assert handed.contexts == [(appliance_mode.ORG_ID, "true")]


@pytest.mark.parametrize("held", [
    {},
    stored_key(PEM, configured=True),
    stored_key(PEM, username="admin"),
    stored_key(PEM, username=""),
    {"sshUsername": router_access.MANAGED_USER, "sshPublicKey": PUBLIC},
], ids=["no key", "known to work", "own user", "no user", "public half only"])
def test_a_start_tries_no_login_for_a_row_that_does_not_wait_for_one(database, ssh, caplog, held):
    database.row.update(held)
    before = dict(database.row)

    with caplog.at_level(logging.DEBUG, logger="appliance_access"):
        try_login(database)
    assert ssh.logins == [] and ssh.pauses == 0 and database.row == before and caplog.records == []


def test_a_start_tries_the_login_of_a_key_an_earlier_start_stored(database, ssh):
    """The backend was restarted before the login was made, or the login did not work then."""
    database.row.update(stored_key(PEM))

    try_login(database)
    assert len(ssh.logins) == 1 and database.stored_row().key_configured is True


@pytest.mark.parametrize("error", [OSError("refused"), asyncssh.PermissionDenied("no")], ids=["unreachable", "login"])
def test_a_login_that_fails_is_tried_again_after_a_pause(handed, ssh, error):
    ssh.errors = [error, error, None]
    try_login(handed)
    assert len(ssh.logins) == 3 and ssh.pauses == 2
    assert handed.stored_row().key_configured is True


def test_a_login_that_keeps_failing_is_given_up_and_the_row_keeps_its_key(handed, ssh, caplog, capsys):
    ssh.errors = [OSError("refused")] * 99
    with caplog.at_level(logging.WARNING, logger="appliance_access"):
        try_login(handed)
    assert len(ssh.logins) == appliance_access.LOGIN_ATTEMPTS
    assert ssh.pauses == appliance_access.LOGIN_ATTEMPTS - 1
    assert "works" not in capsys.readouterr().out
    row = handed.stored_row()
    assert (row.key_configured, row.public_key, row.ssh_username) == (False, PUBLIC, router_access.MANAGED_USER)
    assert handed.writes == [] and "did not work (ssh_unreachable)" in caplog.text


def test_a_changed_host_key_is_not_tried_again(handed, ssh, caplog):
    ssh.errors = [SshHostKeyRejected()] * 99
    with caplog.at_level(logging.WARNING, logger="appliance_access"):
        try_login(handed)
    assert len(ssh.logins) == 1 and ssh.pauses == 0
    assert handed.stored_row().key_configured is False and "did not work (ssh_host_key)" in caplog.text


def test_a_key_that_does_not_open_is_not_tried_again(handed, ssh, monkeypatch, caplog):
    monkeypatch.setenv("SSH_ENCRYPTION_KEY", "22" * 32)
    with caplog.at_level(logging.WARNING, logger="appliance_access"):
        try_login(handed)
    assert ssh.logins == [] and ssh.pauses == 0
    assert handed.stored_row().key_configured is False and "did not work (key_storage)" in caplog.text


@pytest.mark.parametrize("change", [
    {"sshKeyConfigured": True},
    {"sshUsername": "admin"},
    {"sshUsername": None},
    {"sshPublicKey": None, "sshEncryptedPrivKey": None, "sshKeyNonce": None},
], ids=["set up", "own user", "no user", "key removed"])
def test_a_row_that_no_longer_waits_for_the_login_stops_it(handed, ssh, change, caplog):
    ssh.errors = [OSError("refused")] * 99
    ssh.on_pause = lambda: handed.row.update(change)

    with caplog.at_level(logging.DEBUG, logger="appliance_access"):
        try_login(handed)
    assert len(ssh.logins) == 1 and ssh.pauses == 1 and handed.writes == []
    assert [record for record in caplog.records if record.name == "appliance_access"] == []


def test_a_row_that_is_gone_stops_it(handed, ssh):
    handed.row = None
    try_login(handed)
    assert ssh.logins == []


def test_a_run_from_the_instances_settings_is_given_way_to_and_the_row_is_read_after_it(handed, ssh):
    """While such a run has the instance's turn nothing is read or tried; the next try is for the row it left."""
    router_access._running.add(INSTANCE)
    reads = []
    handed.on_read = lambda: reads.append(INSTANCE in router_access._running)

    def the_run_ends():
        if ssh.pauses == 2:
            handed.row["host"] = "192.0.2.2"
            router_access._running.discard(INSTANCE)

    ssh.on_pause = the_run_ends
    try:
        try_login(handed)
    finally:
        router_access._running.discard(INSTANCE)
    # Read only once it had the turn itself.
    assert reads == [True] and ssh.pauses == 2
    assert [login["host"] for login in ssh.logins] == ["192.0.2.2"] and handed.stored_row().key_configured is True


def test_a_run_that_never_ends_leaves_the_login_untried_and_says_so(handed, ssh, caplog):
    router_access._running.add(INSTANCE)
    try:
        with caplog.at_level(logging.WARNING, logger="appliance_access"):
            try_login(handed)
    finally:
        router_access._running.discard(INSTANCE)
    assert ssh.logins == [] and ssh.pauses == appliance_access.LOGIN_ATTEMPTS - 1
    assert "was not tried" in caplog.text and "did not work" not in caplog.text


def test_no_login_is_tried_while_a_rollback_timer_is_pending_on_the_router(handed, ssh, monkeypatch, caplog):
    pending = []
    monkeypatch.setattr(commit_confirm_state, "blocking", lambda instance_id: pending.append(instance_id) or object())
    with caplog.at_level(logging.WARNING, logger="appliance_access"):
        try_login(handed)
    assert ssh.logins == [] and pending == [INSTANCE] * appliance_access.LOGIN_ATTEMPTS
    assert handed.stored_row().key_configured is False and "did not work (commit_confirm_pending)" in caplog.text


def test_a_row_edited_before_it_could_be_told_is_read_again(handed, ssh):
    """The login worked at the old address: the row is not told, and the next try is for the row as it is."""
    real = handed.fetchval

    async def fetchval(query, *args):
        if len(ssh.logins) == 1:
            handed.row["host"] = "192.0.2.2"
        return await real(query, *args)

    handed.fetchval = fetchval
    try_login(handed)
    assert [login["host"] for login in ssh.logins] == [HOST, "192.0.2.2"]
    assert handed.stored_row().key_configured is True and handed.writes == ["works"]


def test_an_error_of_the_login_task_is_logged_by_its_kind_and_not_raised(handed, ssh, monkeypatch, caplog):
    async def broken(open_conn):
        raise RuntimeError(f"database gone {SECRET_LINE}")

    monkeypatch.setattr(appliance_access, "_row", broken)
    with caplog.at_level(logging.DEBUG):
        try_login(handed)
    assert "could not be tried: RuntimeError" in caplog.text and SECRET_LINE not in caplog.text
    assert router_access._running == set()


# ---------------------------------------------------------------------------
# The start of the backend
# ---------------------------------------------------------------------------


def test_the_start_takes_the_key_with_the_seed_and_tries_the_login_once_the_router_state_is_loaded():
    lifespan = (Path(__file__).resolve().parents[1] / "app.py").read_text().split("async def lifespan(", 1)[1]
    startup, shutdown = lifespan.split("    yield\n", 1)
    seeded = startup.index("await appliance_mode.seed_appliance(conn)")
    taken = startup.index("if await appliance_access.take_handed_key(db_pool):")
    timers = startup.index("await commit_confirm_state.load_and_attach(db_pool)")
    login = startup.index(
        "    if db_pool and appliance_mode.is_appliance():\n"
        "        appliance_login_task = asyncio.create_task(appliance_access.try_login(db_pool))\n"
    )
    # The key is taken in appliance mode only, after the row it is stored on is seeded.
    assert startup.rindex("if appliance_mode.is_appliance():", 0, seeded) == startup.rindex(
        "if appliance_mode.is_appliance():", 0, taken,
    )
    assert seeded < taken < timers < login
    assert startup.count("appliance_access.") == 2
    # The login is stopped before the pool it uses is closed.
    assert shutdown.index("appliance_login_task.cancel()") < shutdown.index("await app.state.db_pool.close()")
