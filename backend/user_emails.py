"""The letter case users' emails are stored in.

Better Auth saves emails in lower case and looks them up that way, so a user
whose email is stored with capitals cannot sign in.
"""

import logging

import asyncpg
from fastapi import Request

from org_scope import after_commit, org_unit_of_work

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


async def lower_case_emails(conn: asyncpg.Connection) -> None:
    """Lower-case every stored email no other user has.

    For what the migration could not see: rows a restore wrote from an older
    backup, and a user left alone with an address by a delete or an edit.

    Given up when another save is in its way, without undoing what the caller
    wrote: the next restore, delete or email edit runs it again.
    """
    try:
        async with conn.transaction():
            await conn.execute(f"SET LOCAL lock_timeout = {LOCK_WAIT_MS}")
            await conn.execute(LOWER_CASE_EMAILS)
    except asyncpg.PostgresError as stopped:
        logger.warning("Stored emails were left in their letter case: %s", type(stopped).__name__)


def lower_case_emails_once_committed(request: Request) -> None:
    """The same once the handler's unit of work is committed, in one of its own.

    For a handler that has changed or deleted a user: its transaction holds that
    row, and waiting for another user's row while holding it is how two such
    requests would end each other.
    """
    async def lower_case() -> None:
        async with org_unit_of_work(request) as conn:
            await lower_case_emails(conn)

    after_commit(request, lower_case)
