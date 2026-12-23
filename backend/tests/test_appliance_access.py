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


PEM = openssh(Ed25519PrivateKey.generate())
PUBLIC = public_line(PEM)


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
        assert '"sshKeyConfigured" = true, "sshUsername" = $6' in query
        row = self.row
        as_read = (instance_id, host, ssh_port, public_key, username)
        if row is None or (row["id"], row["host"], row["sshPort"], row["sshPublicKey"], row["sshUsername"] or "") != as_read:
            return None
        self.writes.append("works")
        row.update(sshKeyConfigured=True, sshUsername=values[0])
        return row["id"]

    def stored_row(self) -> router_access.Row:
        row = self.row
        return router_access.Row(
            instance_id=row["id"], host=row["host"], ssh_port=row["sshPort"], ssh_username=row["sshUsername"],
            public_key=row["sshPublicKey"], encrypted_private_key=row["sshEncryptedPrivKey"],
            key_nonce=row["sshKeyNonce"], key_configured=row["sshKeyConfigured"],
        )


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


def test_the_key_replaces_the_one_a_row_of_the_managed_user_holds(database, key_file):
    database.row.update(
        sshUsername=router_access.MANAGED_USER, sshPublicKey="ssh-ed25519 AAAAold", sshEncryptedPrivKey="enc",
        sshKeyNonce="nonce", sshKeyConfigured=True,
    )
    assert take(database) is True
    row = database.stored_row()
    assert (row.public_key, row.key_configured) == (PUBLIC, False)
    assert router_access._private_key(row) is not None
    assert not key_file.exists()


def test_a_row_with_its_own_ssh_user_is_left_as_it_is_and_the_file_is_deleted(database, key_file, caplog):
    database.row.update(sshUsername="admin", sshPublicKey="ssh-ed25519 AAAAown", sshKeyConfigured=True)
    before = dict(database.row)
    with caplog.at_level(logging.WARNING, logger="appliance_access"):
        assert take(database) is False
    assert database.row == before and database.writes == []
    assert not key_file.exists()
    assert "its own SSH user" in caplog.text


@pytest.mark.parametrize("configured, waiting", [(False, True), (True, False)])
def test_a_key_the_row_already_holds_is_not_stored_again(database, key_file, configured, waiting):
    assert take(database) is True
    key_file.write_bytes(PEM)
    stored = dict(database.row, sshKeyConfigured=configured)
    database.row = dict(stored)
    assert take(database) is waiting
    assert database.row == stored and database.writes == ["handed"]
    assert not key_file.exists()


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


@pytest.mark.parametrize("content", [b"", b"not a key\n", PEM[: len(PEM) // 2], _rsa()], ids=["empty", "text", "cut", "rsa"])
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
    database, key_file, monkeypatch, caplog, master_key,
):
    if master_key is None:
        monkeypatch.delenv("SSH_ENCRYPTION_KEY")
    else:
        monkeypatch.setenv("SSH_ENCRYPTION_KEY", master_key)
    with caplog.at_level(logging.ERROR, logger="appliance_access"):
        assert take(database) is False
    assert database.writes == []
    assert not key_file.exists()
    assert PEM.decode().splitlines()[1] not in caplog.text


def test_a_file_that_cannot_be_deleted_is_said_and_the_key_is_still_stored(database, key_file, monkeypatch, caplog):
    def refuse(self):
        raise PermissionError(13, "denied")

    monkeypatch.setattr(appliance_access.Path, "unlink", refuse)
    with caplog.at_level(logging.ERROR, logger="appliance_access"):
        assert take(database) is True
    assert database.stored_row().public_key == PUBLIC
    assert "could not be deleted" in caplog.text


# ---------------------------------------------------------------------------
# The login
# ---------------------------------------------------------------------------


@pytest.fixture
def ssh(monkeypatch, database):
    """The SSH server the login is tried against: ``ssh.errors`` are raised in turn in place of a login."""
    server = SimpleNamespace(errors=[], logins=[], pauses=0)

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

    monkeypatch.setattr(router_access, "connect_ssh", connect)
    monkeypatch.setattr(appliance_access, "_pause", pause)
    return server


@pytest.fixture
def handed(database, key_file):
    assert take(database) is True
    database.writes.clear()
    return database


def confirm(database) -> None:
    asyncio.run(appliance_access.confirm_handed_key(database))


def test_the_login_is_tried_as_the_managed_user_with_the_handed_key_and_the_row_is_told(handed, ssh, caplog):
    with caplog.at_level(logging.INFO, logger="appliance_access"):
        confirm(handed)
    (login,) = ssh.logins
    assert (login["instance_id"], login["host"], login["port"], login["username"]) == (
        INSTANCE, HOST, 22, router_access.MANAGED_USER,
    )
    (key,) = login["client_keys"]
    assert public_line(key.export_private_key()) == PUBLIC
    assert handed.stored_row().key_configured is True and handed.writes == ["works"]
    assert ssh.pauses == 0 and router_access._running == set()
    assert "works" in caplog.text


def test_the_pin_is_stored_through_a_connection_of_the_instances_organization(handed, ssh):
    confirm(handed)
    handed.contexts.clear()

    async def use():
        async with ssh.logins[0]["open_conn"]() as conn:
            assert conn is handed and handed.open == 1

    asyncio.run(use())
    assert handed.contexts == [(appliance_mode.ORG_ID, "true")]


@pytest.mark.parametrize("error", [OSError("refused"), asyncssh.PermissionDenied("no")], ids=["unreachable", "login"])
def test_a_login_that_fails_is_tried_again_after_a_pause(handed, ssh, error):
    ssh.errors = [error, error, None]
    confirm(handed)
    assert len(ssh.logins) == 3 and ssh.pauses == 2
    assert handed.stored_row().key_configured is True


def test_a_login_that_keeps_failing_is_given_up_and_the_row_keeps_its_key(handed, ssh, caplog):
    ssh.errors = [OSError("refused")] * 99
    with caplog.at_level(logging.WARNING, logger="appliance_access"):
        confirm(handed)
    assert len(ssh.logins) == appliance_access.LOGIN_ATTEMPTS
    assert ssh.pauses == appliance_access.LOGIN_ATTEMPTS - 1
    row = handed.stored_row()
    assert (row.key_configured, row.public_key, row.ssh_username) == (False, PUBLIC, router_access.MANAGED_USER)
    assert handed.writes == [] and "did not work" in caplog.text


def test_a_changed_host_key_is_not_tried_again(handed, ssh, caplog):
    ssh.errors = [SshHostKeyRejected()] * 99
    with caplog.at_level(logging.WARNING, logger="appliance_access"):
        confirm(handed)
    assert len(ssh.logins) == 1 and ssh.pauses == 0
    assert handed.stored_row().key_configured is False and "did not work" in caplog.text


def test_a_key_that_does_not_open_is_not_tried_again(handed, ssh, monkeypatch):
    monkeypatch.setenv("SSH_ENCRYPTION_KEY", "22" * 32)
    confirm(handed)
    assert ssh.logins == [] and ssh.pauses == 0
    assert handed.stored_row().key_configured is False


@pytest.mark.parametrize("change", [
    {"sshKeyConfigured": True},
    {"sshUsername": "admin"},
    {"sshUsername": None},
    {"sshPublicKey": None, "sshEncryptedPrivKey": None, "sshKeyNonce": None},
], ids=["set up", "own user", "no user", "key removed"])
def test_a_row_that_no_longer_waits_for_the_login_stops_it(handed, ssh, change):
    ssh.errors = [OSError("refused")] * 99

    def edit():
        if len(ssh.logins) == 1:
            handed.row.update(change)

    handed.on_read = edit
    confirm(handed)
    assert len(ssh.logins) == 1 and handed.writes == []


def test_a_row_that_is_gone_stops_it(handed, ssh):
    handed.row = None
    confirm(handed)
    assert ssh.logins == []


def test_a_run_from_the_instances_settings_is_given_way_to(handed, ssh):
    """While such a run has the instance's turn no login is tried; the next try finds what that run left."""
    router_access._running.add(INSTANCE)
    reads = []

    def release():
        reads.append(len(ssh.logins))
        if len(reads) == 3:
            router_access._running.discard(INSTANCE)

    handed.on_read = release
    try:
        confirm(handed)
    finally:
        router_access._running.discard(INSTANCE)
    assert reads == [0, 0, 0] and ssh.pauses == 2
    assert len(ssh.logins) == 1 and handed.stored_row().key_configured is True


def test_no_login_is_tried_while_a_rollback_timer_is_pending_on_the_router(handed, ssh, monkeypatch):
    pending = []
    monkeypatch.setattr(commit_confirm_state, "blocking", lambda instance_id: pending.append(instance_id) or object())
    confirm(handed)
    assert ssh.logins == [] and pending == [INSTANCE] * appliance_access.LOGIN_ATTEMPTS
    assert handed.stored_row().key_configured is False


def test_a_row_edited_before_it_could_be_told_is_read_again(handed, ssh):
    """The login worked at the old address: the row is not told, and the next try is for the row as it is."""
    def edit():
        if len(ssh.logins) == 1 and handed.row["host"] == HOST:
            handed.row["host"] = "192.0.2.2"

    real = handed.fetchval

    async def fetchval(query, *args):
        edit()
        return await real(query, *args)

    handed.fetchval = fetchval
    confirm(handed)
    assert [login["host"] for login in ssh.logins] == [HOST, "192.0.2.2"]
    assert handed.stored_row().key_configured is True and handed.writes == ["works"]


def test_an_error_of_the_login_task_is_logged_and_not_raised(handed, ssh, monkeypatch, caplog):
    async def broken(open_conn):
        raise RuntimeError("database gone")

    monkeypatch.setattr(appliance_access, "_row", broken)
    with caplog.at_level(logging.ERROR, logger="appliance_access"):
        confirm(handed)
    assert "could not be tried" in caplog.text and router_access._running == set()
