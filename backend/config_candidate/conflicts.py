"""Tell whether a staged operation still means what its author saw.

Two saves of the same leaf both succeed on the router and the second one
wins without a word to anyone, so the check has to happen here. When an
operation is staged, ``observe`` records the part of the config it depends
on. Before the commit, ``find_conflict`` takes the same reading from the live
config and compares.

The unit is the leaf, as on the router: two users changing different leaves
of one object do not collide. An operation collides when

- the leaf it sets changed underneath it, unless the config already holds the
  value it sets (CHANGED);
- something it deletes gained or changed content underneath it (CHANGED).
  Content that others only removed is no collision: the delete still leaves
  what its author meant;
- an object it sets something in was deleted (REMOVED). A delete inside an
  object that is already gone is no collision;
- an object that did not exist when it was staged exists now (CREATED).

Adding or removing one value of a multi leaf never collides on the leaf
itself: the list is a set, and both changes land. Its object being deleted or
created still does.

An observation holds config values, which can be secrets. It is plain JSON,
so it can be stored next to the operation and needs the same protection. It
is only comparable under the kinds tree it was taken with.
"""

from typing import Any, Dict, List, Optional, Sequence

from .kinds import Kinds
from .tree import DELETE, LEAF, TAG_VALUE, Config, Operation, Step, parse_operation

Observation = Dict[str, Any]

CHANGED = "changed"
REMOVED = "removed"
CREATED = "created"


class ObservationMismatch(ValueError):
    """The observation was not taken for this operation under this kinds tree."""


def _lookup(config: Config, names: Sequence[str]) -> Any:
    """The value at a node, or None when the node is not there."""
    current: Any = config
    for name in names:
        if not isinstance(current, dict) or name not in current:
            return None
        current = current[name]
    return current


def lookup(config: Config, names: Sequence[str]) -> Any:
    """The content of a node, or None when the node is not there."""
    return _lookup(config, names)


def holds_nothing_beyond(produced: Any, current: Any) -> bool:
    """Whether current holds only what produced holds: nothing added, nothing different."""
    return current is None or _only_removed(produced, current)


def _compares_content(op: str, last: Step, value: Optional[str]) -> bool:
    """Whether the operation depends on what its node holds, not only on it existing."""
    if last.is_multi and value is not None:
        return False  # one value of a set
    if op == DELETE:
        return True  # a leaf, or everything under a node
    return last.role == LEAF  # set of a leaf replaces it; set of a node only creates it


def _observe(config: Config, op: str, steps: List[Step], value: Optional[str]) -> Observation:
    names = [step.name for step in steps]
    objects: List[Dict[str, Any]] = []
    for index, step in enumerate(steps):
        if step.role == TAG_VALUE:
            path = names[: index + 1]
            objects.append({"path": path, "present": _lookup(config, path) is not None})
    observation: Observation = {"node": names, "objects": objects}
    if _compares_content(op, steps[-1], value):
        observation["value"] = _lookup(config, names)
    return observation


def observe(config: Config, kinds: Kinds, operation: Operation) -> Observation:
    """Record what this operation depends on in config.

    config is the live config the author's page was built from, not a tree
    that already holds other staged operations: an operation that edits an
    object created by an earlier staged one would otherwise look as if its
    object had been deleted.

    The result is ``{"node", "objects", "value"}``: the node the operation
    names, every named object (tag value) on the way to it with whether it
    exists, and, when the operation replaces or deletes what the node holds,
    that content.
    """
    op, steps, value = parse_operation(kinds, operation)
    return _observe(config, op, steps, value)


def _only_removed(base: Any, current: Any) -> bool:
    """Whether current is base with nothing added or changed, only parts removed."""
    if isinstance(base, dict) and isinstance(current, dict):
        return all(name in base and _only_removed(base[name], child) for name, child in current.items())
    if isinstance(base, list) and isinstance(current, list):
        return all(item in base for item in current)
    return base == current


def _still_means_the_same(op: str, last: Step, value: Optional[str], base: Any, current: Any) -> bool:
    if base == current:
        return True
    if op == DELETE:
        # Gone already, or others only removed parts of what this deletes.
        return current is None or _only_removed(base, current)
    # A set of a leaf: the leaf already holds the value.
    return current == ({} if last.is_valueless else value)


def _belongs(observed: Any, now: Observation) -> bool:
    """Whether observed has the shape a reading of this operation has."""
    try:
        return (
            observed["node"] == now["node"]
            and [item["path"] for item in observed["objects"]] == [item["path"] for item in now["objects"]]
            and all(isinstance(item["present"], bool) for item in observed["objects"])
            and ("value" in observed) == ("value" in now)
        )
    except (KeyError, TypeError):
        return False


def find_conflict(
    live: Config, kinds: Kinds, operation: Operation, observed: Observation
) -> Optional[Dict[str, Any]]:
    """Return what collides with this operation in live, or None.

    The result is ``{"path", "reason", "base", "current"}``: the node or
    object, one of CHANGED, REMOVED or CREATED, and for CHANGED the content
    the author saw and the content there now (both may be secrets).

    Raises ObservationMismatch when observed was taken for another operation
    or under another kinds tree (the device changed release train).
    """
    op, steps, value = parse_operation(kinds, operation)
    now = _observe(live, op, steps, value)
    if not _belongs(observed, now):
        raise ObservationMismatch(f"observation does not belong to [{' '.join(now['node'])}]")
    for was, is_now in zip(observed["objects"], now["objects"]):
        if was["present"] == is_now["present"]:
            continue
        if was["present"] and op == DELETE:
            # Deleting inside an object that is already gone changes nothing.
            return None
        reason = REMOVED if was["present"] else CREATED
        return {"path": was["path"], "reason": reason, "base": None, "current": None}
    if "value" not in now:
        return None
    if _still_means_the_same(op, steps[-1], value, observed["value"], now["value"]):
        return None
    return {"path": now["node"], "reason": CHANGED, "base": observed["value"], "current": now["value"]}
