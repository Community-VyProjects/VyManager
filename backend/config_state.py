"""Per-router configuration snapshots used to classify external changes.

Two snapshots are kept per router (see ``device_keys``: two instance rows
that point at one router share them, so each row's banner sees the other's
edits as VyManager's, not as external). Callers pass an instance id.

``saved``
    The baseline the unsaved-changes banner diffs live config against. It
    tracks the last state written to disk, advanced to absorb changes made
    outside VyManager. A router seen for the first time (after a backend
    restart) gets it from its boot file, see ``saved_config``.

``managed``
    Live config as VyManager itself last produced it. Anything in live config
    that differs from ``managed`` was made by some other session (SSH, the
    CLI, another tool). For a router seeded from its boot file it starts as
    the running config read then: what was unsaved at that moment, whoever
    made it, counts as VyManager's and stays in the banner.

Reconciliation is the read-modify-write of both snapshots. It runs from the
SSE poller task as well as from request handlers, so it must not be split
into a check-then-act pair across a module boundary: callers go through
:func:`reconcile_baseline`, which holds the lock for the whole operation and
hands back the baseline to diff against.

A read of the router that met a VyManager write is not reconciled at all
(``read``, a ``device_keys.ReadMark`` taken before the read). While a commit
runs, which can be a minute, the router's config is partly changed, or fully
changed with the managed snapshot still the old one; either would be taken
for a change made outside VyManager and folded into the baseline, and the
commit would never show as unsaved.
"""

import threading
from copy import deepcopy
from typing import Any, Dict, FrozenSet, Iterable, List, Sequence, Tuple

from config_candidate.kinds import KINDS_KEY, Kinds, kinds_for
from device_keys import ReadMark, candidate_key, key_for, undisturbed

# Guards both snapshot dicts. The banner poller and request handlers reconcile
# concurrently, and reconciliation is a read-modify-write of both.
_lock = threading.RLock()
_saved_config_snapshots: Dict[str, Dict[str, Any]] = {}
_managed_config_snapshots: Dict[str, Dict[str, Any]] = {}
# Nodes of the saved snapshot whose value only the router's boot file gave
# (see saved_config): kept for Discard, masked in what clients are shown.
_boot_only_paths: Dict[str, FrozenSet[Tuple[str, ...]]] = {}
_MISSING = object()
# What a client sees in place of a value only the boot file gave.
BOOT_ONLY_MASK = "****************"


def set_saved_config(instance_id: str, config: Dict[str, Any]) -> None:
    """Set the baseline and the expected live state for an instance.

    Called when live config and disk agree: initial load, save, and discard.
    """
    key = key_for(instance_id)
    with _lock:
        snapshot = deepcopy(config)
        _saved_config_snapshots[key] = snapshot
        _managed_config_snapshots[key] = deepcopy(snapshot)
        _boot_only_paths.pop(key, None)


def set_baseline(
    instance_id: str, saved: Dict[str, Any], live: Dict[str, Any],
    boot_only: Iterable[Tuple[str, ...]] = (),
) -> None:
    """Seed a router whose saved config was read from its boot file.

    ``saved`` is what is on disk and ``live`` the running config read with it.
    What differs between them is not saved yet: it shows in the banner and
    Discard reverts it, whoever made it (after a restart that is not known).
    ``boot_only`` names the nodes of ``saved`` whose value the running config
    never gave; see :func:`shown_baseline`.
    """
    key = key_for(instance_id)
    with _lock:
        _saved_config_snapshots[key] = deepcopy(saved)
        _managed_config_snapshots[key] = deepcopy(live)
        _boot_only_paths[key] = frozenset(tuple(path) for path in boot_only)


def node_at(config: Dict[str, Any], path: Tuple[str, ...]) -> Any:
    """The node at ``path``, or None when the config has none there."""
    node = _node_at(config, list(path))
    return None if node is _MISSING else node


def with_node_as_in(
    baseline: Dict[str, Any], current: Dict[str, Any], kept: Tuple[str, ...],
) -> Tuple[Dict[str, Any], bool]:
    """``baseline`` with the node at ``kept`` as ``current`` has it, and whether that changed it.

    What a discard that leaves that node alone goes back to. The baseline
    itself is returned, not a copy, when the node is the same in both.
    """
    now = _node_at(current, list(kept))
    if _node_at(baseline, list(kept)) == now:
        return baseline, False
    target = deepcopy(baseline)
    _replace_node(target, list(kept), now)
    _drop_emptied_parents(target, kept, current)
    return target, True


def _drop_emptied_parents(tree: Dict[str, Any], path: Tuple[str, ...], like: Dict[str, Any]) -> None:
    """Remove the parents of ``path`` that taking the node out left empty, where ``like`` has none.

    An empty parent the other tree does not have would show as a change of its own.
    """
    for depth in range(len(path) - 1, 0, -1):
        parent = list(path[:depth])
        if _node_at(tree, parent) != {} or _node_at(like, parent) is not _MISSING:
            return
        _replace_node(tree, parent, _MISSING)


def set_saved_config_except(instance_id: str, config: Dict[str, Any], kept: Sequence[Tuple[str, ...]]) -> None:
    """Set the baseline after a discard that left the nodes in ``kept`` alone.

    Like :func:`set_saved_config`, but those nodes of the baseline stay as
    they were: they were not reverted, so what differs there is still not saved
    and stays in the banner. What only the boot file gave there stays masked.
    """
    key = key_for(instance_id)
    with _lock:
        snapshot = deepcopy(config)
        before = _saved_config_snapshots.get(key)
        if before is not None:
            for node in kept:
                _replace_node(snapshot, list(node), _node_at(before, list(node)))
                _drop_emptied_parents(snapshot, node, before)
        _saved_config_snapshots[key] = snapshot
        _managed_config_snapshots[key] = deepcopy(config)
        # A path above a node covers it too.
        still = frozenset(
            path for path in _boot_only_paths.get(key, ())
            if any(path[:len(node)] == node[:len(path)] for node in kept)
        )
        if before is not None and still:
            _boot_only_paths[key] = still
        else:
            _boot_only_paths.pop(key, None)


def _leaf_values(leaf: Any) -> List[Any]:
    return leaf if isinstance(leaf, list) else [leaf]


def _masked_where_it_differs(value: Any, current: Any) -> Any:
    """``value`` with each leaf that is not what ``current`` has replaced by the mask."""
    if isinstance(value, dict):
        children = current if isinstance(current, dict) else {}
        return {name: _masked_where_it_differs(child, children.get(name, _MISSING)) for name, child in value.items()}
    if not isinstance(current, dict) and current is not _MISSING and _leaf_values(value) == _leaf_values(current):
        # One value of a multi leaf is a string in one tree and a list of one
        # in the other; the diff takes them as equal, and so does this.
        return deepcopy(value)
    if isinstance(value, list):
        return [BOOT_ONLY_MASK for _item in value]
    return BOOT_ONLY_MASK


class ReadMetWrite(Exception):
    """The config handed in was read while VyManager was writing to that router.

    It may be a half-applied commit. Nothing was reconciled; the caller reads
    again later, or shows what is known (:func:`trees_during_a_write`).
    """


def _settled(read: ReadMark | None) -> bool:
    """Call with ``_lock`` held: a write records what it produced under it, after it began."""
    return read is None or undisturbed(read)


def trees_during_a_write(
    instance_id: str, current: Dict[str, Any] | None,
) -> Tuple[Dict[str, Any], Dict[str, Any]] | None:
    """(live config, the baseline as a client may see it) to diff while a write runs; reconciles nothing.

    The live config is the one VyManager last produced or read, not
    ``current``, which may be half of a commit. Only with no such record is
    it ``current``: the baseline is not moved either way, so the worst is a
    banner that lists part of the running commit until the next read.
    ``current`` is None when the router did not answer the read. None with no
    baseline yet, and with neither a record nor a read.
    """
    with _lock:
        key = key_for(instance_id)
        saved = _saved_config_snapshots.get(key)
        if saved is None:
            return None
        live = _managed_config_snapshots.get(key)
        if live is None:
            live = current
        if live is None:
            return None
        return live, _shown(key, saved, live)


def _shown(key: str, baseline: Dict[str, Any], current: Dict[str, Any]) -> Dict[str, Any]:
    """Call with ``_lock`` held: ``baseline`` with what only the boot file gave masked."""
    paths = _boot_only_paths.get(key)
    if not paths:
        return baseline
    shown = deepcopy(baseline)
    for path in sorted(paths):
        value = _node_at(shown, list(path))
        if value is not _MISSING:
            _replace_node(shown, list(path), _masked_where_it_differs(value, _node_at(current, list(path))))
    return shown


def shown_baseline(
    instance_id: str, current: Dict[str, Any], *, read: ReadMark | None = None, version: str | None = None,
) -> Dict[str, Any] | None:
    """Reconcile, and return the baseline as a client may see it; None with no baseline yet.

    Raises :class:`ReadMetWrite` when ``current`` was read while VyManager was
    writing to the router (``read`` and ``version``: see :func:`reconcile_baseline`).

    The diff sent to clients is taken against this. A value only the boot
    file gave (a secret that was changed and not saved, anything under a node
    that was deleted and not saved) is masked: a client reads the running
    config, never the boot file. The change still shows, without the saved
    value. Discard uses the real baseline (:func:`reconcile_baseline`). A leaf
    that is back to what the running config has is not masked, since that
    would show as a change.

    One step under the lock, for one router: the row's router is looked up
    once, and its baseline and what is boot-only in it are read together. A
    save in between, or the row being verified on another router's key, cannot
    pair a baseline with the wrong mask or with none.
    """
    with _lock:
        if not _settled(read):
            raise ReadMetWrite(instance_id)
        key = key_for(instance_id)
        baseline = _reconcile(key, current, version)
        if baseline is None:
            return None
        return _shown(key, baseline, current)


def clear_saved_config(instance_id: str) -> None:
    """Drop both snapshots when live config could not be read after a save or discard.

    The next diff then seeds a new baseline (see ``saved_config.seed_baseline``)
    instead of diffing against one that no longer matches the router.
    """
    key = key_for(instance_id)
    with _lock:
        _saved_config_snapshots.pop(key, None)
        _managed_config_snapshots.pop(key, None)
        _boot_only_paths.pop(key, None)


def set_managed_config(instance_id: str, config: Dict[str, Any]) -> None:
    """Record the live state produced by a successful VyManager operation."""
    key = key_for(instance_id)
    with _lock:
        _managed_config_snapshots[key] = deepcopy(config)


def _node_at(tree: Any, path: List[str]) -> Any:
    node = tree
    for name in path:
        if not isinstance(node, dict) or name not in node:
            return _MISSING
        node = node[name]
    return node


def _replace_node(tree: Dict[str, Any], path: List[str], value: Any) -> None:
    """Set ``tree[path]`` to ``value``, or remove it when ``value`` is _MISSING."""
    node = tree
    for name in path[:-1]:
        child = node.get(name)
        if not isinstance(child, dict):
            if value is _MISSING:
                return
            child = {}
            node[name] = child
        node = child
    if value is _MISSING:
        node.pop(path[-1], None)
    else:
        node[path[-1]] = deepcopy(value)


def record_failed_commit(
    instance_id: str, current: Dict[str, Any], node_paths: List[List[str]],
) -> bool:
    """Record the part of a failed commit that still reached the router.

    VyOS commits feature by feature, so a rejected commit can leave some of
    its nodes changed in live config. Those nodes are VyManager's change: they
    are copied from ``current`` into the managed snapshot, so reconciliation
    keeps them in the unsaved-changes banner instead of folding them into the
    baseline as an external edit. Nodes the batch did not touch are left
    alone, so a real external edit made meanwhile is still treated as one.

    Without a managed snapshot the saved baseline is the reference (an
    earlier unsaved edit to the same node then also counts as landed); it is
    left alone, because reconciliation does not move a baseline it has no
    managed snapshot for, so the landed nodes still show in the banner.

    Returns True when a touched node differs from the reference, False when
    none does or there is no baseline yet (nothing to show a change against).
    """
    key = key_for(instance_id)
    with _lock:
        managed = _managed_config_snapshots.get(key)
        reference = managed if managed is not None else _saved_config_snapshots.get(key)
        if reference is None:
            return False
        landed = [
            path for path in node_paths
            if path and _node_at(current, path) != _node_at(reference, path)
        ]
        if landed and managed is not None:
            updated = deepcopy(managed)
            for path in landed:
                _replace_node(updated, path, _node_at(current, path))
            _managed_config_snapshots[key] = updated
        return bool(landed)


def clear_managed_config(instance_id: str) -> None:
    """Remove the managed marker when a post-mutation read cannot be trusted.

    A stale managed snapshot is worse than none: reconciliation would see live
    config differing from it, classify the VyManager edit as external, and
    fold it into the baseline, hiding the edit from the unsaved-changes
    banner. With no managed snapshot, :func:`reconcile_baseline` leaves the
    baseline alone and the edit stays visible.

    The router the row names is cleared too, verified or not: a commit from
    a row not verified yet still went there. Dropping a marker reveals
    nothing, so this is safe for any row.
    """
    keys = {key_for(instance_id), candidate_key(instance_id)}
    with _lock:
        for key in keys:
            _managed_config_snapshots.pop(key, None)


def get_saved_config(instance_id: str) -> Dict[str, Any] | None:
    key = key_for(instance_id)
    with _lock:
        return _saved_config_snapshots.get(key)


def get_managed_config(instance_id: str) -> Dict[str, Any] | None:
    key = key_for(instance_id)
    with _lock:
        return _managed_config_snapshots.get(key)


def _merge_external_changes(saved: Any, managed: Any, current: Any, known: Kinds, at_tag_node: bool = False) -> Any:
    """Accept external changes while preserving VyManager-owned changes.

    The three states are compared in this order:
    - ``current == managed``: no external change; keep the old baseline.
    - ``managed == saved``: VyManager did not change this value; accept live state.
    - otherwise: both sides changed or the values conflict; keep the old baseline.

    ``known`` is the reference tree at this node (``config_candidate.kinds``),
    empty where it is not known; at a tag node it is that of each value. The
    router has no tag node without a value (``interfaces dummy`` alone), so
    one that is absent is the same as one with no values: what is added by
    hand beside VyManager's own values is accepted, and one left with no
    values is not in the result.

    ``_MISSING`` is used only as an internal return value and is never copied
    into a configuration snapshot.
    """
    if current == managed:
        return _MISSING if saved is _MISSING else deepcopy(saved)
    if managed == saved:
        return _MISSING if current is _MISSING else deepcopy(current)

    if isinstance(saved, dict) and isinstance(managed, dict) and isinstance(current, dict):
        merged: Dict[str, Any] = {}
        for name in set(saved) | set(managed) | set(current):
            below = known if at_tag_node else known.get(name)
            below = below if isinstance(below, dict) else {}
            is_tag_node = not at_tag_node and below.get(KINDS_KEY, "").startswith("T")
            absent = {} if is_tag_node else _MISSING
            value = _merge_external_changes(
                saved.get(name, absent), managed.get(name, absent), current.get(name, absent), below, is_tag_node,
            )
            if value is not _MISSING and not (is_tag_node and value == {}):
                merged[name] = value
        return merged

    return _MISSING if saved is _MISSING else deepcopy(saved)


def reconcile_baseline(
    instance_id: str, current: Dict[str, Any], *, read: ReadMark | None = None, version: str | None = None,
) -> Dict[str, Any] | None:
    """Absorb external changes and return the baseline to diff ``current`` against.

    ``read`` is the mark taken before ``current`` was read
    (``device_keys.read_mark``). Raises :class:`ReadMetWrite` when a VyManager
    write to the router ran at any time since: nothing is reconciled then.
    ``version`` is the router's: it tells a tag node from a plain one (see
    :func:`_merge_external_changes`). Every caller outside the tests passes both.

    This is the only safe entry point for the banner and discard paths. It
    holds the lock across the whole read-modify-write, so a concurrent poller
    tick cannot reconcile between a caller's check and its read, and it hands
    back the exact baseline it produced rather than making the caller re-read
    the dict.

    Returns ``None`` when the instance has no baseline yet; the caller decides
    whether to seed one (``saved_config.seed_baseline``).
    """
    with _lock:
        if not _settled(read):
            raise ReadMetWrite(instance_id)
        return _reconcile(key_for(instance_id), current, version)


def _reconcile(key: str, current: Dict[str, Any], version: str | None) -> Dict[str, Any] | None:
    with _lock:
        saved = _saved_config_snapshots.get(key)
        if saved is None:
            return None

        managed = _managed_config_snapshots.get(key)
        if managed is None or managed == current:
            # Either nothing external happened, or there is no trustworthy
            # record of what VyManager produced (see clear_managed_config).
            # Both mean: leave the baseline alone rather than guess which side
            # owns the difference.
            return saved

        merged = _merge_external_changes(saved, managed, current, {} if version is None else kinds_for(version))
        _saved_config_snapshots[key] = merged
        _managed_config_snapshots[key] = deepcopy(current)
        return merged
