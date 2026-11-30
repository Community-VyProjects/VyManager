"""Tell whether a staged operation still means what its author saw.

Two saves of the same leaf both succeed on the router and the second one
wins without a word to anyone, so the check has to happen here. When an
operation is staged, ``observe`` records the part of the config it depends
on. Before the commit, ``find_conflict`` takes the same reading from the live
config and compares.

The unit is the leaf, as on the router: two users changing different leaves
of one object do not collide. An operation collides when

- the leaf or subtree it replaces or deletes changed underneath it, unless
  the config already holds the result the operation would produce;
- an object it sits in was deleted (REMOVED), or an object that did not
  exist when it was staged exists now (CREATED).

Adding or removing one value of a multi leaf never collides: the list is a
set, and both changes land.

An observation holds config values, which can be secrets. It is plain JSON,
so it can be stored next to the operation and needs the same protection.
"""

from typing import Any, Dict, List, Optional, Sequence, Tuple

from .kinds import Kinds
from .tree import LEAF, TAG_VALUE, Config, Operation, PathError, Step, split_path

Observation = Dict[str, Any]

CHANGED = "changed"
REMOVED = "removed"
CREATED = "created"


def _lookup(config: Config, names: Sequence[str]) -> Any:
    """The value at a node, or None when the node is not there."""
    current: Any = config
    for name in names:
        if not isinstance(current, dict) or name not in current:
            return None
        current = current[name]
    return current


def _compares_content(operation: Operation, last: Step, value: Optional[str]) -> bool:
    """Whether the operation depends on what its node holds, not only on it existing."""
    if last.is_multi and value is not None:
        return False  # one value of a set
    if operation["op"] == "delete":
        return True  # a leaf, or everything under a node
    return last.role == LEAF  # set of a leaf replaces it; set of a node only creates it


def _split(kinds: Kinds, operation: Operation) -> Tuple[List[Step], Optional[str]]:
    if operation["op"] not in ("set", "delete"):
        raise PathError(f"'{operation['op']}' is not a valid operation")
    return split_path(kinds, [str(part) for part in operation["path"]])


def _observe(config: Config, operation: Operation, steps: List[Step], value: Optional[str]) -> Observation:
    names = [step.name for step in steps]
    objects: List[Dict[str, Any]] = []
    for index, step in enumerate(steps):
        if step.role == TAG_VALUE:
            path = names[: index + 1]
            objects.append({"path": path, "present": _lookup(config, path) is not None})
    observation: Observation = {"node": names, "objects": objects}
    if _compares_content(operation, steps[-1], value):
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
    steps, value = _split(kinds, operation)
    return _observe(config, operation, steps, value)


def _already_done(operation: Operation, last: Step, value: Optional[str], current: Any) -> bool:
    """Whether the node already holds what the operation would leave there."""
    if operation["op"] == "delete":
        return current is None
    return current == ({} if last.is_valueless else value)


def find_conflict(
    live: Config, kinds: Kinds, operation: Operation, observed: Observation
) -> Optional[Dict[str, Any]]:
    """Return what collides with this operation in live, or None.

    The result is ``{"path", "reason", "base", "current"}``: the node or
    object, one of CHANGED, REMOVED or CREATED, and for CHANGED the content
    the author saw and the content there now (both may be secrets).
    """
    steps, value = _split(kinds, operation)
    now = _observe(live, operation, steps, value)
    deleting = operation["op"] == "delete"
    for was, is_now in zip(observed["objects"], now["objects"]):
        if was["present"] == is_now["present"]:
            continue
        if was["present"] and deleting:
            # Deleting inside an object that is already gone changes nothing.
            return None
        reason = REMOVED if was["present"] else CREATED
        return {"path": was["path"], "reason": reason, "base": None, "current": None}
    if "value" not in observed:
        return None
    if observed["value"] == now["value"] or _already_done(operation, steps[-1], value, now["value"]):
        return None
    return {"path": now["node"], "reason": CHANGED, "base": observed["value"], "current": now["value"]}
