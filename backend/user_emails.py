"""The letter case users' emails are stored in.

Better Auth saves emails in lower case and looks them up that way, so a user
whose email is stored with capitals cannot sign in.
"""

import logging

import asyncpg
from fastapi import Request

from org_scope import after_commit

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
# Postgres would look for a deadlock and end the other save instead.
LOCK_WAIT_MS = 500


def lower_case_emails_once_committed(request: Request) -> None:
    """Lower-case every stored email no other user has, once this handler's writes are committed.

    For what the migration could not see: rows a restore wrote from an older
    backup, and a user left alone with an address by a delete or an edit.

    After the commit and in a transaction of its own, so it holds none of the
    handler's rows while it waits and cannot undo the handler's write. Given up
    when another save is in its way; the next restore, delete or email edit runs
    it again.
    """
    pool = request.app.state.db_pool

    async def lower_case() -> None:
        try:
            async with pool.acquire() as conn, conn.transaction():
                await conn.execute(f"SET LOCAL lock_timeout = {LOCK_WAIT_MS}")
                await conn.execute(LOWER_CASE_EMAILS)
        except asyncpg.PostgresError as stopped:
            logger.warning("Stored emails were left in their letter case: %s", type(stopped).__name__)

    after_commit(request, lower_case)
