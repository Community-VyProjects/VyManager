"""The candidate of each router: the changes staged for it and not committed yet.

Kept in memory per router (see ``device_keys``), so every verified instance
row that points at the router sees the same candidate, and written through to
the ``staged_changes`` table (``config_candidate.store``), so the candidate is
still there when the backend starts again. The memory is the authority while
the process lives, and it never holds a change the table was not given:
staging waits for its row to be written and refuses the save when that fails.
Reading a page and removing a change do not wait. Loading the stored
candidates (startup) and the shutdown flush wait for the saves in flight, and
no save starts while either runs.

A row takes part only once its own credentials have worked against the router
(``device_keys.key_for``): until then it sees an empty candidate and cannot
stage, so a row cannot read or add to another organization's pending changes
by typing that router's address.

Callers pass an instance id; it is mapped to the router here. Whoever adds to
a router's candidate holds that router's write lock (``device_keys.write_lock``).

A change keeps the instance id it was staged from in memory; the table drops
it when that instance row is deleted.
"""

import asyncio
import contextlib
import contextvars
import logging
import threading
from concurrent.futures import Future
from typing import Any, Dict, List, Optional, Sequence, Tuple

import commit_confirm_state
import device_keys
from config_candidate import store
from config_candidate.store import Author, StagedChange, StagedOperation
from events.event_manager import EVENT_PENDING_CHANGES, event_manager
from ordered_writes import OrderedWrites

logger = logging.getLogger(__name__)


# What this request's page saves and config reads do. None: a save is committed
# at once and a read gives the router's own config. A string: a save is staged
# and a read gives the router's config with its candidate laid over it; the
# string names the page (the request path's directory), kept with the change.
# Set per request by session_vyos_service, read in the threadpool.
staging_feature: contextvars.ContextVar[Optional[str]] = contextvars.ContextVar("staging_feature", default=None)

# The permission groups this request passed a write check for (noted by
# fastapi_permissions). Kept with a change staged in the request: its author
# must still hold them to commit it as their own.
write_checked: contextvars.ContextVar[frozenset] = contextvars.ContextVar("write_checked", default=frozenset())


def note_write_check(group: str) -> None:
    """This request was let through a write check for this permission group."""
    write_checked.set(write_checked.get() | {group})


@contextlib.contextmanager
def live_reads():
    """Inside, reads give the router's own config, whatever the request is.

    For code that compares the router with something or acts on it now: the
    unsaved-changes baseline, save, discard, what a commit left behind.
    """
    token = staging_feature.set(None)
    try:
        yield
    finally:
        staging_feature.reset(token)


class CannotStage(RuntimeError):
    """The change was not staged; the message says why and can be shown."""


_lock = threading.Lock()
# Router key -> its staged changes in seq order.
_candidates: Dict[str, List[StagedChange]] = {}
# Router key -> the highest seq it has had since the candidates were loaded. A
# new change goes above it even after the candidate was emptied, so its insert
# cannot meet a row whose delete has not been written yet.
_last_seq: Dict[str, int] = {}
# Why the stored candidates could not be loaded; staging is refused while set,
# because a change added now would sit beside rows this process cannot see.
_load_error: Optional[str] = None

# Saves waiting for their row right now, and whether a load or the shutdown
# flush is under way. The two never overlap: a load waits for the saves in
# flight and new saves are refused until it is done, so a save's row and the
# delete behind a refused one are always written under the attachment the
# save started with, and a load never reads the table around a row in flight.
_saves_waiting = 0
_reloading = False

_writes = OrderedWrites("staged changes")

# How long a save waits for its row to be written before it is refused.
STORE_TIMEOUT_SECONDS = 10.0
NOT_STORED = "The change could not be stored, so it was not staged. Try again."
UNVERIFIED = "This instance has not reached its router yet, so nothing can be staged for it."
NO_KEY = "SSH_ENCRYPTION_KEY is missing or malformed, so the change cannot be stored encrypted."
RELOADING = "Staged changes are being loaded or the backend is stopping, so nothing can be staged right now."


def _router(instance_id: str) -> Optional[str]:
    """The router key this row shares, or None while it is not verified."""
    key = device_keys.key_for(instance_id)
    return None if key == instance_id else key


def pending(instance_id: str) -> Tuple[StagedChange, ...]:
    """The candidate of this row's router, oldest first; empty for an unverified row."""
    key = _router(instance_id)
    if key is None:
        return ()
    with _lock:
        return tuple(_candidates.get(key, ()))


# An earlier change and what is left of it once a new save of its author made part of it moot
# (``config_candidate.net.superseded``); nothing left: it goes.
Trim = Tuple[StagedChange, Tuple[StagedOperation, ...]]


def stage(
    instance_id: str,
    operations: Sequence[StagedOperation],
    train: str,
    feature: str,
    trims: Sequence[Trim] = (),
) -> Optional[StagedChange]:
    """Add one save to the candidate of this row's router, once its row is written.

    ``trims`` cut down changes already in the candidate that this save makes
    moot (the caller decides which: same author, same node). They are made
    together with the new change, after its row is written, and only to a
    change that is still the one the caller read (a change removed or
    reloaded meanwhile is left as it is). A change left with no operation is
    removed. With no operations and only trims, nothing new is staged and
    None is returned.

    The author is the request's actor (``commit_confirm_state.current_actor``).
    Raises CannotStage when there is nothing to stage or trim, the row is not
    verified on its router, the stored candidates could not be loaded or are
    being loaded, the backend is stopping, or a change cannot be encrypted or
    stored. A change that was not stored is in nobody's
    candidate, but it keeps its place in the order: its insert may still land,
    and the delete queued behind it then removes it. Nothing is trimmed then.

    Waits for the database, so it runs on a worker thread, never on the event
    loop (which is where the write runs).
    """
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        pass
    else:
        raise RuntimeError("candidate_state.stage waits for the database and cannot run on the event loop")
    key = _router(instance_id)
    if key is None:
        raise CannotStage(UNVERIFIED)
    actor = commit_confirm_state.current_actor.get()
    author = Author(
        user_id=actor.user_id if actor else None,
        name=actor.name if actor else None,
        org_id=actor.org_id if actor else None,
    )
    if not operations and not trims:
        raise CannotStage("There is nothing to stage.")
    try:
        # Sealed before anything changes: a key that does not work leaves the candidate as it was.
        cut = [(old, store.reseal_change(old, keep) if keep else None) for old, keep in trims]
    except ValueError as exc:
        raise CannotStage(NO_KEY) from exc
    if not operations:
        with _lock:
            _refuse_unless_ready()
            trimmed, not_queued = _trim(key, cut)
        _writes.warn(not_queued)
        if trimmed:
            _tell(key)
        return None
    global _saves_waiting
    with _lock:
        _refuse_unless_ready()
        seq = _last_seq.get(key, 0) + 1
        try:
            sealed = store.seal_change(
                device_key=key, seq=seq, train=train, operations=operations,
                author=author, feature=feature, instance_id=instance_id,
                groups=sorted(write_checked.get()),
            )
        except ValueError as exc:
            # No usable master key. A fixed text in place of Python's own (a hex parsing error).
            raise CannotStage(NO_KEY) from exc
        _last_seq[key] = seq
        change = sealed.change
        stored: "Future[None]" = Future()

        async def write(pool: Any) -> None:
            try:
                async with pool.acquire() as conn:
                    await store.insert(conn, sealed)
            except BaseException as exc:
                stored.set_exception(exc)
                raise
            stored.set_result(None)

        # Under the lock, so writes are queued in the order the places were
        # given; a write that could not be queued is said once the lock is released.
        not_queued = _writes.schedule(write)
        if not_queued is None:
            _saves_waiting += 1  # a load waits for this one from here on
    _writes.warn(not_queued)
    if not_queued is not None:
        raise CannotStage(NOT_STORED)
    try:
        try:
            stored.result(timeout=STORE_TIMEOUT_SECONDS)
        except BaseException as exc:
            # Failed, or still waiting (it may yet land): its delete goes behind it.
            _queue_delete(key, [change.id])
            raise CannotStage(NOT_STORED) from exc
        with _lock:
            changes = _candidates.setdefault(key, [])
            changes.append(change)
            # Saves on one router come one at a time (its write lock); without it, by place.
            changes.sort(key=lambda known: known.seq)
            _trimmed, not_queued = _trim(key, cut)
        _writes.warn(not_queued)
    finally:
        with _lock:
            _saves_waiting -= 1
    _tell(key)
    return change


def _not_ready() -> Optional[str]:
    """Under ``_lock``: why nothing can be staged now (stored candidates not loaded, being loaded, or stopping)."""
    if _load_error is not None:
        return _load_error
    if _reloading:
        return RELOADING
    return None


def _refuse_unless_ready() -> None:
    """Under ``_lock``: raise CannotStage while nothing can be staged (see _not_ready)."""
    reason = _not_ready()
    if reason is not None:
        raise CannotStage(reason)


def refusal(instance_id: str) -> Optional[str]:
    """Why a save on this row cannot be staged now, or None.

    The checks ``stage`` makes before anything else, for a caller that must
    know before it judges a save against the candidate (one that was not
    loaded holds nothing to judge by). ``stage`` still makes them itself.
    """
    if _router(instance_id) is None:
        return UNVERIFIED
    with _lock:
        return _not_ready()


def _trim(key: str, cut: Sequence[Tuple[StagedChange, Optional[store.SealedChange]]]) -> Tuple[bool, Optional[str]]:
    """Put the cut-down changes in place of the ones they were cut from, under ``_lock``.

    Only where the candidate still holds that very change. Returns whether
    anything changed, and why its write could not be queued (None when it was).
    """
    changes = _candidates.get(key, [])
    gone: List[str] = []
    rewritten: List[store.SealedChange] = []
    for old, sealed in cut:
        at = next((index for index, change in enumerate(changes) if change is old), None)
        if at is None:
            continue
        if sealed is None:
            del changes[at]
            gone.append(old.id)
        else:
            changes[at] = sealed.change
            rewritten.append(sealed)
    if not gone and not rewritten:
        return False, None
    if not changes:
        _candidates.pop(key, None)

    async def write(pool: Any) -> None:
        async with pool.acquire() as conn:
            for sealed in rewritten:
                await store.replace_operations(conn, sealed)
            await store.remove(conn, key, gone)

    return True, _writes.schedule(write)


def _tell(key: str) -> None:
    """Tell every row on this router that its pending changes changed (they fetch what they may see)."""
    for instance_id in device_keys.instances_on(key):
        event_manager.emit_to_instance(instance_id, EVENT_PENDING_CHANGES, None)


def _queue_delete(key: str, change_ids: List[str]) -> None:
    async def write(pool: Any) -> None:
        async with pool.acquire() as conn:
            await store.remove(conn, key, change_ids)

    with _lock:
        not_queued = _writes.schedule(write)
    _writes.warn(not_queued)


def router_of(instance_id: str) -> Optional[str]:
    """The router whose candidate this row shares, or None while the row is not verified."""
    return _router(instance_id)


def pending_on(key: str) -> Tuple[StagedChange, ...]:
    """The candidate of this router, oldest first."""
    with _lock:
        return tuple(_candidates.get(key, ()))


def remove(instance_id: str, change_ids: Sequence[str]) -> List[str]:
    """Take these changes out of the candidate of this row's router; returns the ids removed."""
    key = _router(instance_id)
    if key is None:
        return []
    return remove_on(key, change_ids)


def remove_on(key: str, change_ids: Sequence[str]) -> List[str]:
    """Take these changes out of this router's candidate; returns the ids removed.

    For a caller that looked the router up once and must not lose it in
    between (a commit: the row can stop being verified while it runs).
    """
    wanted = set(change_ids)
    with _lock:
        changes = _candidates.get(key, [])
        removed = [change.id for change in changes if change.id in wanted]
        if not removed:
            return []
        kept = [change for change in changes if change.id not in wanted]
        if kept:
            _candidates[key] = kept
        else:
            del _candidates[key]

        async def write(pool: Any) -> None:
            async with pool.acquire() as conn:
                await store.remove(conn, key, removed)

        not_queued = _writes.schedule(write)
    _writes.warn(not_queued)
    _tell(key)
    return removed


def clear(instance_id: str) -> int:
    """Empty the candidate of this row's router; returns how many changes it held.

    Only the changes that are in the candidate now are deleted from the table,
    by id, so a change staged right after is not caught by this delete.
    """
    return len(remove(instance_id, [change.id for change in pending(instance_id)]))


# ============================================================================
# Persistence
# ============================================================================

def load_error() -> Optional[str]:
    """Why the stored candidates could not be loaded, or None when they were."""
    with _lock:
        return _load_error


async def load_and_attach(pool: Any) -> int:
    """Load every router's candidate at startup and start writing through.

    Returns the number of changes loaded. If they cannot be loaded (the
    database, or no usable SSH_ENCRYPTION_KEY), memory is left empty, nothing
    is written through and staging is refused until a load succeeds
    (``load_error`` says why): this process cannot see what is already staged.

    Saves waiting for their row are waited for and new ones are refused until
    the load is done. Writes still queued from before are finished first, and
    what is in memory is replaced by what the table holds.
    """
    global _reloading
    try:
        await _no_saves_in_flight()
        return await _load_and_attach(pool)
    finally:
        with _lock:
            _reloading = False


async def _no_saves_in_flight() -> None:
    """Refuse new saves and wait for those already waiting for their row.

    They need this loop to finish (their writes run on it), and each gives up
    after STORE_TIMEOUT_SECONDS, so this ends.
    """
    global _reloading
    while True:
        with _lock:
            _reloading = True
            if not _saves_waiting:
                return
        await asyncio.sleep(0.01)


async def _load_and_attach(pool: Any) -> int:
    global _load_error
    await _writes.flush_and_detach()
    try:
        async with pool.acquire() as conn:
            changes = await store.list_all(conn)
    except Exception as exc:
        logger.exception("Could not load staged changes")
        if isinstance(exc, ValueError):
            reason = "SSH_ENCRYPTION_KEY is missing or malformed"
        else:
            reason = "the database could not be read"
        with _lock:
            _candidates.clear()
            _last_seq.clear()
            _load_error = (
                f"Staged changes could not be loaded ({reason}), "
                "so nothing can be staged until the backend is started again."
            )
        return 0
    with _lock:
        _load_error = None
        _candidates.clear()
        _last_seq.clear()
        for change in changes:
            _candidates.setdefault(change.device_key, []).append(change)
        for key, loaded in _candidates.items():
            loaded.sort(key=lambda change: change.seq)
            _last_seq[key] = loaded[-1].seq
        routers = len(_candidates)
        # Attached under the lock: no change can be made in between and miss its write.
        _writes.attach(pool, asyncio.get_running_loop())
    if changes:
        logger.info("Loaded %d staged change(s) on %d router(s)", len(changes), routers)
    return len(changes)


async def flush_and_detach_store() -> None:
    """Finish the saves and writes already made, then stop writing (before the pool closes)."""
    global _reloading
    try:
        await _no_saves_in_flight()
        await _writes.flush_and_detach()
    finally:
        with _lock:
            _reloading = False


def reset() -> None:
    """Forget everything in memory and stop writing through (tests, between cases)."""
    global _load_error, _reloading
    _writes.detach()
    with _lock:
        _candidates.clear()
        _last_seq.clear()
        _load_error = None
        _reloading = False
