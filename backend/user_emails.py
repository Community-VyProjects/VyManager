"""The letter case users' emails are stored in.

Better Auth saves emails in lower case and looks them up that way, so a user
whose email is stored with capitals cannot sign in.
"""

import logging

import asyncpg

logger = logging.getLogger(__name__)

# The statement of migration 20261227120000. Emails that differ only in letter
# case are left alone: which of those users should have the address is not known.
LOWER_CASE_EMAILS = """
    UPDATE users u
    SET email = lower(u.email), "updatedAt" = NOW()
    WHERE u.email <> lower(u.email)
      AND NOT EXISTS (
          SELECT 1 FROM users o
          WHERE o.id <> u.id AND lower(o.email) = lower(u.email)
      )
"""

# How long the statement waits for a row or an address another save holds. Below
# Postgres's deadlock_timeout (1 s unless configured), so it gives up before
# Postgres would look for a deadlock and end one of the two saves.
LOCK_WAIT_MS = 500


async def lower_case_emails(conn: asyncpg.Connection) -> None:
    """Lower-case every stored email no other user has, in the caller's transaction.

    For what the migration could not see: rows a restore wrote from an older
    backup, and a user left alone with an address by a delete or an edit.

    Given up when another save is in its way, without undoing what the caller
    wrote: the next restore, delete or email edit runs it again.
    """
    try:
        async with conn.transaction():
            await conn.execute(f"SET LOCAL lock_timeout = {LOCK_WAIT_MS}")
            await conn.execute(LOWER_CASE_EMAILS)
            # A released savepoint keeps the setting: the caller's later statements wait as before.
            await conn.execute("SET LOCAL lock_timeout TO DEFAULT")
    except asyncpg.PostgresError as stopped:
        logger.warning("Stored emails were left in their letter case: %s", type(stopped).__name__)
