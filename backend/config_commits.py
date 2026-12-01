"""The history of the commits of staged changes sent to each router.

One entry is one commit that reached the router: who committed, with which
scope, how it ended, and the staged changes that went with it. It is written
after the commit and is for showing only: the operations are kept with
everything after a secret node masked (the caller masks them), so an entry
holds no config secret and needs no key to read.

Like the staged changes, entries belong to the router (``device_keys``), so
every instance row on it shows the same history. A write is handed to the
app's event loop and not waited for (``ordered_writes``): the commit is done
whether or not its entry could be written, and a failed write is logged.
"""

import asyncio
import json
import logging
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import asyncpg

from ordered_writes import OrderedWrites

logger = logging.getLogger(__name__)

APPLIED = "applied"  # the router has every change
REVERTED = "reverted"  # the router rejected the commit; what it had applied was taken back
PARTIAL = "partial"  # the router rejected the commit and part of it stayed on the router
FAILED = "failed"  # the commit failed and it is not known to have left anything or been taken back

MOST_SHOWN = 100

_writes = OrderedWrites("commit history")
_pool: Optional[Any] = None


@dataclass(frozen=True)
class Entry:
    id: str
    device_key: str
    instance_id: Optional[str]
    actor_id: Optional[str]
    actor_name: Optional[str]
    actor_org_id: Optional[str]
    scope: str
    status: str
    # Each: {"id", "feature", "train", "author_id", "author_name", "author_org_id", "operations"}; operations
    # is a list of {"op", "path"} with secrets masked, or None for a change that could not be read.
    changes: List[Dict[str, Any]]
    created_at: datetime  # in UTC; the column is a TIMESTAMP(3) without a zone, like every Prisma DateTime


def attach(pool: Any, loop: asyncio.AbstractEventLoop) -> None:
    global _pool
    _pool = pool
    _writes.attach(pool, loop)


async def flush_and_detach() -> None:
    """Finish the writes already made, then stop writing (before the pool closes)."""
    global _pool
    await _writes.flush_and_detach()
    _pool = None


def _now() -> datetime:
    return datetime.now(timezone.utc)


def record(
    *,
    device_key: str,
    instance_id: Optional[str],
    actor_id: Optional[str],
    actor_name: Optional[str],
    actor_org_id: Optional[str],
    scope: str,
    status: str,
    changes: List[Dict[str, Any]],
) -> Entry:
    """Note one commit. Never raises and never waits: the commit already happened."""
    entry = Entry(
        id=uuid.uuid4().hex, device_key=device_key, instance_id=instance_id,
        actor_id=actor_id, actor_name=actor_name, actor_org_id=actor_org_id,
        scope=scope, status=status, changes=changes, created_at=_now(),
    )

    async def write(pool: Any) -> None:
        async with pool.acquire() as conn:
            await insert(conn, entry)

    _writes.warn(_writes.schedule(write))
    return entry


async def insert(conn: Any, entry: Entry) -> None:
    """Store an entry. If the instance row it was committed from has been deleted
    since (the only foreign key), it is stored without it, as deleting the row
    later would have left it. conn must not be inside a transaction: the
    refused insert would abort it.
    """
    async def run(instance_id: Optional[str]) -> None:
        await conn.execute(
            '''
            INSERT INTO config_commits
                (id, "deviceKey", "instanceId", "actorId", "actorName", "actorOrgId",
                 scope, status, changes, "createdAt")
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)
            ''',
            entry.id, entry.device_key, instance_id, entry.actor_id, entry.actor_name, entry.actor_org_id,
            entry.scope, entry.status, json.dumps(entry.changes), entry.created_at.replace(tzinfo=None),
        )

    try:
        await run(entry.instance_id)
    except asyncpg.ForeignKeyViolationError:
        await run(None)


def _from_row(row: Any) -> Entry:
    changes = row["changes"]
    return Entry(
        id=row["id"], device_key=row["deviceKey"], instance_id=row["instanceId"],
        actor_id=row["actorId"], actor_name=row["actorName"], actor_org_id=row["actorOrgId"],
        scope=row["scope"], status=row["status"],
        changes=json.loads(changes) if isinstance(changes, str) else changes,
        created_at=row["createdAt"].replace(tzinfo=timezone.utc),
    )


async def latest(conn: Any, device_key: str, limit: int) -> List[Entry]:
    rows = await conn.fetch(
        '''
        SELECT id, "deviceKey", "instanceId", "actorId", "actorName", "actorOrgId", scope, status, changes, "createdAt"
        FROM config_commits WHERE "deviceKey" = $1
        ORDER BY "createdAt" DESC, id DESC LIMIT $2
        ''',
        device_key, max(1, min(int(limit), MOST_SHOWN)),
    )
    return [_from_row(row) for row in rows]


async def recent(device_key: str, limit: int = 50) -> List[Entry]:
    """The router's latest commits, newest first; none when there is no database."""
    pool = _pool
    if pool is None:
        return []
    async with pool.acquire() as conn:
        return await latest(conn, device_key, limit)
