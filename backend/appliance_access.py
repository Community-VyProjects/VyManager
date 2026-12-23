"""The appliance's own SSH access (#2166).

``install-vyos.sh`` makes a keypair on the router, commits the public key
under the managed login user (``router_access.MANAGED_USER``) with the key
name of the seeded instance, and leaves the private key in a file only the
backend can read. The start that finds the file stores the key on the seeded
instance's row, encrypted, and deletes the file. The backend never writes
that user through the router's API.

The login is then tried as a run of ``router_access`` tries it, which pins
the router's host key and tells the row that its key works. A login that
fails leaves the row with its key, not known to work: the instance's SSH
settings try it again.
"""

import asyncio
import logging
import os
from pathlib import Path
from typing import Any, AsyncContextManager, Callable, Optional

import asyncpg
import asyncssh

import appliance_mode
import router_access
from org_scope import org_scoped_conn
from ssh_key_manager import encrypt_private_key_pem

logger = logging.getLogger(__name__)

# Where the backend finds the private key the installer left for it.
KEY_FILE_ENV = "VYMANAGER_APPLIANCE_SSH_KEY_FILE"
# The router is still applying the installer's commit when the backend first starts.
LOGIN_ATTEMPTS = 6
LOGIN_PAUSE_SECONDS = 20
# What another try cannot change.
_FINAL = frozenset({router_access.KEY_STORAGE, router_access.SSH_HOST_KEY})

OpenConn = Callable[[], AsyncContextManager[Any]]


def _open_conn(pool: asyncpg.Pool) -> OpenConn:
    """Short connections that may read and write the seeded instance's row."""
    return lambda: org_scoped_conn(pool, appliance_mode.ORG_ID, True)


def _handed_keypair(path: Path) -> Optional[router_access.Keypair]:
    """The keypair of the file as a row stores one; None when the file holds no key that can be stored.

    The private half is encrypted for the seeded instance. Only a key of
    the type the managed user's keys have is taken, and none while
    ``SSH_ENCRYPTION_KEY`` is missing or malformed.
    """
    try:
        pem = path.read_bytes()
        public = asyncssh.import_private_key(pem).export_public_key().decode("ascii").split()
        if len(public) < 2 or public[0] != router_access.KEY_TYPE:
            raise ValueError("not a key of the managed user's type")
        sealed = encrypt_private_key_pem(pem, appliance_mode.INSTANCE_ID)
    except (OSError, ValueError) as exc:
        # The text of the error can quote the file: only its kind is logged.
        logger.error("The SSH key the installer left cannot be stored: %s", type(exc).__name__)
        return None
    return router_access.Keypair(f"{public[0]} {public[1]}", sealed["encrypted_private_key"], sealed["nonce"])


def _delete(path: Path) -> None:
    try:
        path.unlink()
    except OSError as exc:
        logger.error(
            "The SSH key file the installer left could not be deleted (%s): delete it on the router",
            type(exc).__name__,
        )


async def take_handed_key(pool: asyncpg.Pool) -> bool:
    """Store the private key the installer left on the seeded instance's row and delete the file.

    Returns whether the row now holds that key without knowing that it
    works, which is when the login is to be tried (``confirm_handed_key``).
    The installer has put the public half on the router under the managed
    user, replacing what was there under the instance's key name, so the key
    replaces the one a row of the managed user holds. A row with an SSH user
    of the administrator's own is left as it is. The file is deleted
    whatever it held, and stays only while the instance has no row to store
    it on: the next start finds it again.
    """
    name = (os.getenv(KEY_FILE_ENV) or "").strip()
    if not name or not Path(name).is_file():
        return False
    path = Path(name)
    keypair = _handed_keypair(path)
    waiting = False
    if keypair is not None:
        async with _open_conn(pool)() as conn:
            stored = await conn.fetchrow(
                'SELECT "sshUsername", "sshPublicKey", "sshKeyConfigured" FROM instances WHERE id = $1 FOR UPDATE',
                appliance_mode.INSTANCE_ID,
            )
            if stored is None:
                return False
            if (stored["sshUsername"] or router_access.MANAGED_USER) != router_access.MANAGED_USER:
                logger.warning("This router's instance has its own SSH user: the installer's SSH key is not stored")
            elif stored["sshPublicKey"] == keypair.public_key:
                waiting = not stored["sshKeyConfigured"]
            else:
                await conn.execute(
                    """
                    UPDATE instances
                    SET "sshPublicKey" = $2, "sshEncryptedPrivKey" = $3, "sshKeyNonce" = $4,
                        "sshKeyConfigured" = false, "sshUsername" = $5, "updatedAt" = NOW()
                    WHERE id = $1
                    """,
                    appliance_mode.INSTANCE_ID, keypair.public_key, keypair.encrypted_private_key, keypair.nonce,
                    router_access.MANAGED_USER,
                )
                waiting = True
    _delete(path)
    return waiting


async def _row(open_conn: OpenConn) -> Optional[router_access.Row]:
    async with open_conn() as conn:
        found = await conn.fetchrow(
            """
            SELECT host, "sshPort", "sshUsername", "sshPublicKey", "sshEncryptedPrivKey", "sshKeyNonce",
                   "sshKeyConfigured"
            FROM instances WHERE id = $1
            """,
            appliance_mode.INSTANCE_ID,
        )
    if found is None:
        return None
    return router_access.Row(
        instance_id=appliance_mode.INSTANCE_ID,
        host=found["host"],
        ssh_port=found["sshPort"],
        ssh_username=found["sshUsername"] or None,
        public_key=found["sshPublicKey"],
        encrypted_private_key=found["sshEncryptedPrivKey"],
        key_nonce=found["sshKeyNonce"],
        key_configured=bool(found["sshKeyConfigured"]),
    )


async def _pause() -> None:
    await asyncio.sleep(LOGIN_PAUSE_SECONDS)


async def _try_login(open_conn: OpenConn) -> None:
    store = router_access.RowStore(open_conn)
    for attempt in range(LOGIN_ATTEMPTS):
        if attempt:
            await _pause()
        row = await _row(open_conn)
        if row is None or row.ssh_username != router_access.MANAGED_USER or row.keypair is None or row.key_configured:
            # Set up, removed or given another user from the instance's settings meanwhile.
            return
        with router_access.exclusive(row.instance_id) as free:
            if not free:
                continue
            failure = await router_access.login_with_stored_key(row, store, open_conn)
        if failure is None:
            logger.info("This router's SSH login with the installer's key works")
            return
        if failure.reason in _FINAL:
            break
    logger.warning("This router's SSH login with the installer's key did not work: try it from the instance's SSH settings")


async def confirm_handed_key(pool: asyncpg.Pool) -> None:
    """Try the SSH login with the key ``take_handed_key`` stored, a few times, and tell the row when it worked.

    Runs beside the application, not in a request: a failure is logged and
    left to the instance's SSH settings. Gives way to a run started from
    there, and stops once the row is no longer waiting for this login.
    """
    try:
        await _try_login(_open_conn(pool))
    except Exception:
        logger.exception("This router's SSH login with the installer's key could not be tried")
