"""The letter case users' emails are stored in.

Better Auth saves emails in lower case and looks them up that way, so a user
whose email is stored with capitals cannot sign in.
"""

import asyncpg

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


async def lower_case_emails(conn: asyncpg.Connection) -> None:
    """Lower-case every stored email no other user has.

    For what the migration could not see: rows a restore wrote from an older
    backup, and a user left alone with an address by a delete or an edit.
    """
    try:
        async with conn.transaction():
            await conn.execute(LOWER_CASE_EMAILS)
    except asyncpg.UniqueViolationError:
        # Another save took one of the addresses in lower case after the statement looked.
        pass
