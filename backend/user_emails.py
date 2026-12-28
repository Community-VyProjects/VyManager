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

# How long the statement waits for a row or an address another save holds.
LOCK_WAIT_MS = 500


def lower_case_emails_once_committed(request: Request) -> None:
    """Lower-case every stored email no other user has, once the handler's writes are committed.

    For what the migration could not see: rows a restore wrote from an older
    backup, and a user left alone with an address by a delete or an edit.

    In a unit of work of its own, so it starts with no lock held: no other save
    can have been waiting for it longer than the statement has run, and the
    wait limit, half of Postgres's shortest deadlock check (deadlock_timeout,
    1 s unless configured), ends its own wait before such a check can end the
    other save. The handler's writes are committed by then and stay. A statement
    given up runs again after the next restore, delete or email edit.
    """
    async def lower_case() -> None:
        try:
            async with org_unit_of_work(request) as conn:
                await conn.execute(f"SET LOCAL lock_timeout = {LOCK_WAIT_MS}")
                await conn.execute(LOWER_CASE_EMAILS)
        except asyncpg.PostgresError as stopped:
            logger.warning("Stored emails were left in their letter case: %s", type(stopped).__name__)

    after_commit(request, lower_case)
