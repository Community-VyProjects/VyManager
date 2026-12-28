"""The letter case users' emails are stored in.

Better Auth saves emails in lower case and looks them up that way, so a user
whose email is stored with capitals cannot sign in.
"""

import logging

import asyncpg
from fastapi import Request

from org_scope import after_commit, independent_org_conn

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

# How long the lower-casing waits for the table, and so about how long a save of
# a user, a sign-in or a new grant that came after it can wait behind it.
LOCK_WAIT_MS = 500


def lower_case_emails_once_committed(request: Request) -> None:
    """Lower-case every stored email no other user has, once the handler's writes are committed.

    For what the migration could not see: rows a restore wrote from an older
    backup, and a user left alone with an address by a delete or an edit.

    On a connection of its own, which first takes the users table in EXCLUSIVE
    mode: until the statement is through nothing else writes users, adds a row
    that references a user (a new session, a new grant) or points such a row at
    another user; reads go on, and so do changes and deletes of those rows. It
    waits for that at most LOCK_WAIT_MS and then gives up. The mode is the point:

    - It is the only thing the lower-casing waits for, and it holds no row
      while it waits. Waiting for one user's row while holding another's is how
      it could outlast the deadlock check of the save it waits for and end it.
    - Once it has the table no save is half done, so the statement sees every
      user there is. Waiting for a single row, it would not see a user added
      meanwhile and could lower-case one of two users with an address.
    - A weaker mode would let foreign-key checks on users through, and the
      statement could then wait for the rows they hold.

    The handler's writes are committed before it starts and stay whatever
    happens to it; the next restore, delete or email edit runs it again. No
    organization is derived for it: users belong to none, and the caller may
    be in several, or no longer an administrator once a restore is through.
    """
    async def lower_case() -> None:
        try:
            async with independent_org_conn(request) as conn:
                await conn.execute(f"SET LOCAL lock_timeout = {LOCK_WAIT_MS}")
                await conn.execute("LOCK TABLE users IN EXCLUSIVE MODE")
                await conn.execute(LOWER_CASE_EMAILS)
        except asyncpg.PostgresError as stopped:
            logger.warning("Stored emails were left in their letter case: %s", type(stopped).__name__)

    after_commit(request, lower_case)
