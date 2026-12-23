"""The appliance's own SSH access (#2166).

``install-vyos.sh`` makes a keypair on the router, commits the public key
under the managed login user (``router_access.MANAGED_USER``) with the key
name of the seeded instance, and leaves the private key in a file for the
backend. A start that finds the file stores the key on the seeded
instance's row, encrypted, and deletes the file. The backend never writes
that user through the router's API.

Every start then tries the SSH login of a seeded instance that holds a key
of the managed user not known to work, as a run of ``router_access`` tries
it: that pins the router's host key and tells the row that its key works. A
login that fails leaves the row as it is, and the instance's SSH settings
try it again.
"""

import asyncio
import logging
import os
from pathlib import Path
from typing import Optional

import asyncpg

import appliance_mode
import router_access
from org_scope import org_scoped_conn
from ssh_key_manager import keypair_from_pem

logger = logging.getLogger(__name__)

# Where the backend finds the private key the installer left for it.
KEY_FILE_ENV = "VYMANAGER_APPLIANCE_SSH_KEY_FILE"
# The router is still applying the installer's commit when the backend first starts.
LOGIN_ATTEMPTS = 6
LOGIN_PAUSE_SECONDS = 20
# What another try cannot change.
_FINAL = frozenset({router_access.KEY_STORAGE, router_access.SSH_HOST_KEY})


def _open_conn(pool: asyncpg.Pool) -> router_access.OpenConn:
    """Short connections that may read and write the seeded instance's row."""
    return lambda: org_scoped_conn(pool, appliance_mode.ORG_ID, True)


def _handed_keypair(path: Path) -> Optional[router_access.Keypair]:
    """The keypair of the file as a row stores one; None when the file holds no key that can be stored.

    Only an unencrypted key of the type the managed user's keys have is
    one, and none is while ``SSH_ENCRYPTION_KEY`` is missing or malformed.
    """
    try:
        return router_access.Keypair(**keypair_from_pem(path.read_bytes(), appliance_mode.INSTANCE_ID))
    except (OSError, ValueError) as exc:
        # The text of the error can quote the file: only its kind is logged.
        logger.error("The SSH key the installer left cannot be stored: %s", type(exc).__name__)
        return None


def _delete(path: Path) -> None:
    try:
        path.unlink()
    except OSError as exc:
        logger.error(
            "The SSH key file the installer left could not be deleted (%s): delete it on the router",
            type(exc).__name__,
        )


async def take_handed_key(pool: asyncpg.Pool) -> bool:
    """Store the private key the installer left on the seeded instance's row and delete the file; whether it was stored.

    The installer has put the public half on the router under the managed
    user, replacing what was there under the instance's key name, so the key
    replaces the one a row of the managed user holds, unless that one is
    known to work and still opens: an installer run never finds such a row,
    since each one makes a new ``SSH_ENCRYPTION_KEY``. A row with an SSH
    user of the administrator's own is left as it is, and so is one that
    already holds this key. The file is deleted whatever it held. It stays
    only when there was no row to decide by: the instance has none, or the
    database did not answer. The next start finds it again.
    """
    name = (os.getenv(KEY_FILE_ENV) or "").strip()
    if not name or not Path(name).is_file():
        return False
    path = Path(name)
    keypair = _handed_keypair(path)
    stored = False
    if keypair is not None:
        async with _open_conn(pool)() as conn:
            found = await conn.fetchrow(
                f"SELECT {router_access.ROW_COLUMNS} FROM instances WHERE id = $1 FOR UPDATE",
                appliance_mode.INSTANCE_ID,
            )
            if found is None:
                return False
            row = router_access.Row.of(found)
            opens = router_access.usable_keypair(row) is not None
            if row.custom_user:
                logger.warning("This router's instance has its own SSH user: the installer's SSH key is not stored")
            elif row.key_configured and opens:
                logger.warning("This router's instance has an SSH key that works: the installer's SSH key is not stored")
            elif row.public_key != keypair.public_key or not opens:
                await conn.execute(
                    """
                    UPDATE instances
                    SET "sshPublicKey" = $2, "sshEncryptedPrivKey" = $3, "sshKeyNonce" = $4,
                        "sshKeyConfigured" = false, "sshUsername" = $5, "updatedAt" = NOW()
                    WHERE id = $1
                    """,
                    row.instance_id, keypair.public_key, keypair.encrypted_private_key, keypair.nonce,
                    router_access.MANAGED_USER,
                )
                stored = True
    _delete(path)
    return stored


async def _row(open_conn: router_access.OpenConn) -> Optional[router_access.Row]:
    async with open_conn() as conn:
        found = await conn.fetchrow(
            f"SELECT {router_access.ROW_COLUMNS} FROM instances WHERE id = $1", appliance_mode.INSTANCE_ID,
        )
    return None if found is None else router_access.Row.of(found)


def _waits_for_login(row: router_access.Row) -> bool:
    """Whether the row holds a key of the managed user that no login has been made with."""
    return row.ssh_username == router_access.MANAGED_USER and row.keypair is not None and not row.key_configured


async def _pause() -> None:
    await asyncio.sleep(LOGIN_PAUSE_SECONDS)


async def _try_login(open_conn: router_access.OpenConn) -> None:
    store = router_access.RowStore(open_conn)
    # Why the last login did not work; None while none was tried.
    reason: Optional[str] = None
    for attempt in range(LOGIN_ATTEMPTS):
        if attempt:
            await _pause()
        # A run from the instance's settings has the instance's turn: the row is read once this has it.
        with router_access.exclusive(appliance_mode.INSTANCE_ID) as free:
            if not free:
                continue
            row = await _row(open_conn)
            if row is None or not _waits_for_login(row):
                # Nothing to try, or set up, removed or given another user from the instance's settings meanwhile.
                return
            failure = await router_access.login_with_stored_key(row, store, open_conn)
        if failure is None:
            # Printed as the start's other steps are: the log shows nothing below a warning.
            print("  ✓ This router's SSH login with its stored key works", flush=True)
            return
        reason = failure.reason
        if reason in _FINAL:
            break
    if reason is None:
        logger.warning("This router's SSH login was not tried: a setup of the instance was in progress each time")
    else:
        logger.warning(
            "This router's SSH login with its stored key did not work (%s): retry it from the instance's SSH settings",
            reason,
        )


async def try_login(pool: asyncpg.Pool) -> None:
    """Try the SSH login of the seeded instance a few times if its key is not known to work, and tell the row.

    Runs beside the application, not in a request: a failure is logged and
    left to the instance's SSH settings. Gives way to a run started from
    there, and stops once the row no longer waits for a login.
    """
    try:
        await _try_login(_open_conn(pool))
    except Exception as exc:
        # Not the error's text: it is not known what it quotes.
        logger.error("This router's SSH login could not be tried: %s", type(exc).__name__)
