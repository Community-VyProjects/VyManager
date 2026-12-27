"""The history of the commits VyManager sent to each router.

One entry is one commit that reached the router: who committed, what kind
of commit it was (``scope``: staged changes, or one made at once), how it
ended, the changes that went with it, and, when the
commit armed the router's rollback timer, when that runs out and who
confirmed it. One other thing is kept here though nothing was sent: staged
changes of other users that someone took out (``REMOVE``), so their authors
are told and it can be looked up who did it. Each router keeps its newest
MOST_KEPT entries. An entry is written after the commit (or the removal)
and is for showing only: the operations are kept with everything after a
secret node masked (the caller masks them), so an entry holds no config
secret and needs no key to read.

Like the staged changes, entries belong to the router (``device_keys``), so
every instance row on it shows the same history. A write is handed to the
app's event loop and not waited for (``ordered_writes``): the commit is done
whether or not its entry could be written, and a failed write is logged.
Once an entry is written, everyone watching the router is told its id
(``config_committed`` on the banner stream).
"""

import asyncio
import json
import logging
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import asyncpg

from commit_confirm_state import Actor
from config_candidate import masking
from config_candidate.store import StagedChange
from events.event_manager import EVENT_CONFIG_COMMITTED, event_manager
from ordered_writes import OrderedWrites, column_time

logger = logging.getLogger(__name__)

APPLIED = "applied"  # the router has every change
REVERTED = "reverted"  # the router rejected the commit; what it had applied was taken back
PARTIAL = "partial"  # the router rejected the commit and part of it stayed on the router
FAILED = "failed"  # the router rejected the commit and nothing of it is on the router
UNKNOWN = "unknown"  # the commit failed and what it left on the router is not known (a lost answer, a failed read)
# A commit that did not go through staging and that the router rejected: nothing takes such a
# commit back, so part of it can be on the router (the unsaved-changes banner shows it).
REJECTED = "rejected"

# What was committed (``scope``). Staged changes: everyone's, or the committer's own.
ALL = "all"
MINE = "mine"
# Not through staging: operations committed at once (an API token, a page that acts on the
# router itself), a config archive loaded onto the router, the unsaved changes discarded.
DIRECT = "direct"
RESTORE = "restore"
DISCARD = "discard"
# No commit: staged changes of other users taken out of the candidate before any commit.
# Its status is REMOVED; the entry lists the changes that will not reach the router.
REMOVE = "remove"
REMOVED = "removed"

MOST_SHOWN = 100
# The entries kept per router: the newest. Older ones are deleted when one is written.
MOST_KEPT = 2000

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
    # A commit made at once is one change with no feature (the page is not known); a loaded
    # archive has none (what it changed is the file's whole content).
    changes: List[Dict[str, Any]]
    created_at: datetime  # in UTC; the column is a TIMESTAMP(3) without a zone, like every Prisma DateTime
    # A commit that armed the router's rollback timer (commit-confirm): when the timer runs out,
    # and, once someone confirmed it through VyManager before that, when and who. A timer that
    # ran out unconfirmed made the router go back to what it had before the commit.
    confirm_until: Optional[datetime] = None
    confirmed_at: Optional[datetime] = None
    confirmer_id: Optional[str] = None
    confirmer_name: Optional[str] = None
    confirmer_org_id: Optional[str] = None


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
    confirm_until: Optional[datetime] = None,
) -> Entry:
    """Note one commit (or one removal, ``REMOVE``). Never raises and never waits: it already happened."""
    entry = Entry(
        id=uuid.uuid4().hex, device_key=device_key, instance_id=instance_id,
        actor_id=actor_id, actor_name=actor_name, actor_org_id=actor_org_id,
        scope=scope, status=status, changes=changes, created_at=_now(), confirm_until=confirm_until,
    )

    async def write(pool: Any) -> None:
        async with pool.acquire() as conn:
            await insert(conn, entry)
            # Told once the entry can be read, and only then: whoever hears of it asks for it.
            event_manager.emit_to_router(device_key, EVENT_CONFIG_COMMITTED, {"id": entry.id})
            try:
                await prune(conn, device_key, MOST_KEPT)
            except Exception:
                # The entry is written and told; only the old ones stay a while longer.
                logger.exception("Could not prune the commit history of %s", device_key)

    _writes.warn(_writes.schedule(write))
    return entry


def noted(change: StagedChange) -> Dict[str, Any]:
    """A staged change as a history entry keeps it: secrets masked, so it needs no key to read."""
    return {
        "id": change.id,
        "feature": change.feature,
        "train": change.train,
        "author_id": change.author.user_id,
        "author_name": change.author.name,
        "author_org_id": change.author.org_id,
        "operations": None if change.operations is None else [
            {"op": operation.op, "path": masking.masked(list(operation.path), change.train)}
            for operation in change.operations
        ],
    }


def note_staged_commit(instance_id: str, actor: Optional[Actor], scope: str, outcome: Any) -> None:
    """Write a commit of staged changes into the router's history, unless nothing was sent to the router.

    ``outcome`` is the ``StagedCommit`` of ``VyOSService.commit_staged``, which
    calls this before it lets go of the router. A commit that was refused,
    stopped by collisions, whose request never left (the router could not be
    read or reached) or that the router turned away before running anything
    (401, 403) is not history. One that the router already held in full is:
    its changes left the candidate as committed. The entry lists the changes
    that went, which can be fewer than were chosen (one withdrawn before the
    commit took the router's lock), as the commit read them under that lock
    (``outcome.changes``).
    """
    if outcome.response is None or outcome.response.status == 200:
        status, ids = APPLIED, outcome.committed
    elif outcome.reverted:
        status, ids = REVERTED, outcome.sent
    elif outcome.left:
        status, ids = PARTIAL, outcome.sent
    elif outcome.unknown:
        status, ids = UNKNOWN, outcome.sent
    else:
        status, ids = FAILED, outcome.sent
    held = {change.id: change for change in outcome.changes}
    went = [held[change_id] for change_id in ids if change_id in held]
    if not went or outcome.router is None:
        return
    record(
        device_key=outcome.router,
        instance_id=instance_id,
        actor_id=actor.user_id if actor else None,
        actor_name=actor.name if actor else None,
        actor_org_id=actor.org_id if actor else None,
        scope=scope,
        status=status,
        changes=[noted(change) for change in went],
        confirm_until=outcome.confirm_until,
    )


def confirmed(
    device_key: str, until: datetime, *,
    actor_id: Optional[str], actor_name: Optional[str], actor_org_id: Optional[str],
) -> None:
    """Note that this router's rollback timer, the one running out at ``until``, was confirmed.

    Never raises and never waits, like record. The writes keep the order they
    were made in, and a commit is noted before its router's write lock is
    released (``commit_staged``), so the entry is there to mark.
    """
    when = _now()

    async def write(pool: Any) -> None:
        async with pool.acquire() as conn:
            await mark_confirmed(conn, device_key, until, when, actor_id, actor_name, actor_org_id)

    _writes.warn(_writes.schedule(write))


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
                 scope, status, changes, "createdAt", "confirmUntil")
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11)
            ''',
            entry.id, entry.device_key, instance_id, entry.actor_id, entry.actor_name, entry.actor_org_id,
            entry.scope, entry.status, json.dumps(entry.changes), _stored(entry.created_at),
            _stored(entry.confirm_until),
        )

    try:
        await run(entry.instance_id)
    except asyncpg.ForeignKeyViolationError:
        await run(None)


async def prune(conn: Any, device_key: str, keep: int) -> None:
    """Delete this router's entries beyond its newest ``keep``."""
    await conn.execute(
        '''
        DELETE FROM config_commits WHERE "deviceKey" = $1 AND id IN (
            SELECT id FROM config_commits WHERE "deviceKey" = $1
            ORDER BY "createdAt" DESC, id DESC OFFSET $2
        )
        ''',
        device_key, keep,
    )


async def mark_confirmed(
    conn: Any, device_key: str, until: datetime, when: datetime,
    actor_id: Optional[str], actor_name: Optional[str], actor_org_id: Optional[str],
) -> None:
    """Mark the commit on this router whose timer runs out at ``until`` as confirmed at ``when``.

    The timer is named by its end, as the entry stored it: no other commit's
    entry is marked, whatever timers ran on the router before.
    """
    await conn.execute(
        '''
        UPDATE config_commits
        SET "confirmedAt" = $3, "confirmerId" = $4, "confirmerName" = $5, "confirmerOrgId" = $6
        WHERE "deviceKey" = $1 AND "confirmUntil" = $2 AND "confirmedAt" IS NULL
        ''',
        device_key, _stored(until), _stored(when), actor_id, actor_name, actor_org_id,
    )


def _stored(moment: Optional[datetime]) -> Optional[datetime]:
    # As the columns hold it, by the one rule the commit-confirm sessions are stored with too:
    # a confirmation finds its commit by the end of the timer as the session knows it, which
    # after a restart is the value read back from the session's row.
    return None if moment is None else column_time(moment)


def _read(moment: Optional[datetime]) -> Optional[datetime]:
    return None if moment is None else moment.replace(tzinfo=timezone.utc)


def _from_row(row: Any) -> Entry:
    changes = row["changes"]
    return Entry(
        id=row["id"], device_key=row["deviceKey"], instance_id=row["instanceId"],
        actor_id=row["actorId"], actor_name=row["actorName"], actor_org_id=row["actorOrgId"],
        scope=row["scope"], status=row["status"],
        changes=json.loads(changes) if isinstance(changes, str) else changes,
        created_at=row["createdAt"].replace(tzinfo=timezone.utc),
        confirm_until=_read(row["confirmUntil"]), confirmed_at=_read(row["confirmedAt"]),
        confirmer_id=row["confirmerId"], confirmer_name=row["confirmerName"], confirmer_org_id=row["confirmerOrgId"],
    )


async def latest(conn: Any, device_key: str, limit: int) -> List[Entry]:
    rows = await conn.fetch(
        '''
        SELECT id, "deviceKey", "instanceId", "actorId", "actorName", "actorOrgId", scope, status, changes, "createdAt",
               "confirmUntil", "confirmedAt", "confirmerId", "confirmerName", "confirmerOrgId"
        FROM config_commits WHERE "deviceKey" = $1
        ORDER BY "createdAt" DESC, id DESC LIMIT $2
        ''',
        device_key, max(1, min(int(limit), MOST_SHOWN)),
    )
    return [_from_row(row) for row in rows]


async def recent(device_key: str, limit: int = 50) -> List[Entry]:
    """The router's latest entries, newest first; none when there is no database."""
    pool = _pool
    if pool is None:
        return []
    async with pool.acquire() as conn:
        return await latest(conn, device_key, limit)
