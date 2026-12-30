"""Which router an instance row points at, and one write lock per router.

Router state (the commit-confirm timer, the saved and managed config
snapshots, the banner events) belongs to the router, not to the instance row:
two rows, in two sites or two organizations, can point at the same
``host:port``. Everything that keeps such state looks the key up here.

The key is the normalized ``host:port``. Two different names for one router
(a DNS name and its address) are not detected.

A row names its host (``note``) whenever VyManager learns it: on every request
that carries it (``require_session_instance``) and when a service is built.
It joins the router's shared state only once its own credentials have worked
against that router (``verified``: VyOS itself answered it, a parsed config
read or a commit reply in the VyOS API's own body; a 401/403 un-verifies it,
and a proxy's 5xx or HTML page does neither), so a row cannot see another
organization's banner or snapshots by typing that router's address. Until
then it keys by its own id. The router answers before VyManager records any
state for a request, so a row is verified before it writes shared state, with
these exceptions: a commit-confirm armed through a lost reply (502/504) is
stored under the router the row names even if it is not verified, since the
timer may be running there; that session names no starter row, and the
commit's history entry goes with it. And a commit from a row that was
verified when it was sent, or that VyOS answered while it ran, is written
into that router's history though the row is refused before the commit ends.

The row in the database changes whenever its settings are edited. Here the
row goes on naming its old router until the service built for the old
settings is retired (``session_vyos_service.mark_changed``, ``retire_marked``): that
waits for a write in flight to end with everything it records, and only
then is the row dropped (``forget``) and free to name another router.
Meanwhile no request notes another router for it. So while a service is in
use the row names the router that service talks to, and a retired service
records nothing more: not that the router answered it, and no config it
read. A request that read the row before it was changed is refused
(``changed_since``), so it cannot note the old host again or build a
service for it.

A pending commit-confirm still blocks an unverified row's commits
(``candidate_key``, and the write lock is keyed the same way): the router
would archive the commit whoever sent it. At startup the row that started a
pending commit-confirm is registered on its router (``register_key``) only
if it was verified when it armed it; otherwise the session names no row.
"""

import ipaddress
import threading
from contextlib import contextmanager
from typing import Dict, Iterator, NamedTuple, Optional, Set

_lock = threading.Lock()
_candidate_by_instance: Dict[str, str] = {}
_key_by_instance: Dict[str, str] = {}
_org_by_instance: Dict[str, Optional[str]] = {}
# How many times a row was changed (row_changed) so far, and the count at which each row last was.
# One number per row, kept until the backend stops.
_changes = 0
_changed_at: Dict[str, int] = {}
_write_locks: Dict[str, threading.RLock] = {}


class _Writes:
    """The VyManager writes to one router: how many began or ended, and the thread in one now."""

    __slots__ = ("count", "writer", "depth")

    def __init__(self) -> None:
        self.count = 0
        self.writer: Optional[int] = None
        self.depth = 0


class ReadMark(NamedTuple):
    """Taken before a read of a router's config; see :func:`read_mark`."""

    writes: _Writes
    count: int
    row: str
    dropped: int


_writes: Dict[str, _Writes] = {}
# Per instance id: how many times the row was dropped (forget).
_dropped: Dict[str, int] = {}


def device_key(host: str, port: int | str | None) -> str:
    """Normalized ``host:port``: lowercase, no IPv6 brackets, compressed IP."""
    name = (host or "").strip().lower()
    if name.startswith("[") and name.endswith("]"):
        name = name[1:-1]
    try:
        name = ipaddress.ip_address(name).compressed
    except ValueError:
        name = name.rstrip(".")
    return f"[{name}]:{int(port or 443)}" if ":" in name else f"{name}:{int(port or 443)}"


def note(instance_id: str, host: str, port: int | str | None, org_id: Optional[str] = None) -> str:
    """Record the router a row names and its organization; returns that router's key.

    A changed host takes the row out of its old router's shared state until
    its credentials are verified against the new one.
    """
    candidate = device_key(host, port)
    with _lock:
        if _candidate_by_instance.get(instance_id) != candidate:
            _candidate_by_instance[instance_id] = candidate
            if _key_by_instance.get(instance_id) != candidate:
                _key_by_instance.pop(instance_id, None)
        if org_id is not None or instance_id not in _org_by_instance:
            _org_by_instance[instance_id] = org_id
    return candidate


def verified(instance_id: str) -> bool:
    """The row's credentials worked against the router it names: share its state.

    Gives whether the row did not share it until now.

    Whoever tells this must be talking to that router with the row's present
    settings: a service does only until it is retired (``VyOSService.retire``).
    """
    with _lock:
        candidate = _candidate_by_instance.get(instance_id)
        if candidate is None or _key_by_instance.get(instance_id) == candidate:
            return False
        _key_by_instance[instance_id] = candidate
        return True


def rejected(instance_id: str) -> bool:
    """The router refused the row's credentials (401/403): it stops sharing the router's state.

    Gives whether the row shared it until now.
    """
    with _lock:
        return _key_by_instance.pop(instance_id, None) is not None


def register_key(instance_id: str, key: str) -> None:
    """A row known to share ``key`` (it started a commit-confirm persisted under it)."""
    with _lock:
        candidate = _candidate_by_instance.setdefault(instance_id, key)
        if candidate == key:
            _key_by_instance[instance_id] = key


def key_for(instance_id: str) -> str:
    """The key of the router state this row shares (its own id until verified)."""
    with _lock:
        return _key_by_instance.get(instance_id, instance_id)


def candidate_key(instance_id: str) -> str:
    """The router the row names, verified or not (its own id if unknown)."""
    with _lock:
        return _candidate_by_instance.get(instance_id, instance_id)


def instances_on(key: str) -> Set[str]:
    """Every verified instance id on this router (an unverified id is its own key)."""
    with _lock:
        found = {iid for iid, k in _key_by_instance.items() if k == key}
    return found or {key}


def orgs_on(key: str) -> Set[Optional[str]]:
    """The organizations of the verified instance rows on this router."""
    with _lock:
        return {_org_by_instance.get(iid) for iid, k in _key_by_instance.items() if k == key}


def write_lock(instance_id: str) -> threading.RLock:
    """The lock every VyManager write to this instance's router holds.

    Keyed by the router the row names, verified or not, so commits and
    commit-confirms from any rows on one router are serialized. Reentrant, so
    a write that calls another write (a batch, then its commit) holds it once.
    The router serializes commits anyway, so this costs no throughput; it
    makes check, commit and record one step.
    """
    return _write_lock_of(candidate_key(instance_id))


def router_write_lock(key: str) -> threading.RLock:
    """The write lock of this router, for what waits for its writes to end and writes nothing."""
    return _write_lock_of(key)


def _write_lock_of(key: str) -> threading.RLock:
    with _lock:
        lock = _write_locks.get(key)
        if lock is None:
            lock = _write_locks[key] = threading.RLock()
        return lock


def _writes_of(key: str) -> _Writes:
    """Call with ``_lock`` held."""
    writes = _writes.get(key)
    if writes is None:
        writes = _writes[key] = _Writes()
    return writes


@contextmanager
def writing(instance_id: str) -> Iterator[None]:
    """Hold the router's write lock for a write: anything that changes its config.

    A commit takes as long as the router needs, a minute on a large config.
    For that whole time its config is in between: a read can return part of
    the change, or all of it before VyManager has recorded the change as its
    own. A read that met a write says nothing about who changed what
    (:func:`undisturbed`). Reentrant like the lock.
    """
    # The router is looked up once: the lock and the count are the same router's.
    key = candidate_key(instance_id)
    with _write_lock_of(key):
        with _lock:
            writes = _writes_of(key)
            if writes.depth == 0:
                writes.count += 1
                writes.writer = threading.get_ident()
            writes.depth += 1
        try:
            yield
        finally:
            with _lock:
                writes.depth -= 1
                if writes.depth == 0:
                    writes.count += 1
                    writes.writer = None


def read_mark(instance_id: str) -> ReadMark:
    """Take this before reading the router's config, and give it to what judges the read."""
    key = candidate_key(instance_id)
    with _lock:
        writes = _writes_of(key)
        return ReadMark(writes, writes.count, instance_id, _dropped.get(instance_id, 0))


def undisturbed(mark: ReadMark) -> bool:
    """Whether no VyManager write to the router ran at any time since ``mark`` was taken.

    The thread that is writing reads its own router undisturbed: it took the
    mark inside its write, and nothing else writes meanwhile. A read through
    a row that was dropped since (``forget``) is not the row's any more.
    """
    with _lock:
        writes = mark.writes
        if _dropped.get(mark.row, 0) != mark.dropped:
            return False
        return writes.count == mark.count and writes.writer in (None, threading.get_ident())


def forget(instance_id: str) -> None:
    """Drop a row: it was deleted, or its connection settings changed.

    A config read through the row before (``read_mark``) is not judged as
    the row's afterwards; the other rows of the router it named are not
    touched.
    """
    with _lock:
        if _candidate_by_instance.pop(instance_id, None) is not None:
            _dropped[instance_id] = _dropped.get(instance_id, 0) + 1
        _key_by_instance.pop(instance_id, None)
        _org_by_instance.pop(instance_id, None)


def row_changed(instance_id: str) -> None:
    """The row's settings were changed, or the row was deleted: see :func:`changed_since`."""
    global _changes
    with _lock:
        _changes += 1
        _changed_at[instance_id] = _changes


# The key under which a request's instance (``request.state.instance``) carries read_time().
ROW_READ = "row_read"


def read_time() -> int:
    """Take this before reading an instance row from the database; see :func:`changed_since`."""
    with _lock:
        return _changes


def changed_since(instance_id: str, read: int) -> bool:
    """Whether the row was changed (:func:`row_changed`) after ``read`` was taken.

    A row read at that time may hold the settings from before the change, so
    nothing may be noted or built from it.
    """
    with _lock:
        return _changed_at.get(instance_id, 0) > read
