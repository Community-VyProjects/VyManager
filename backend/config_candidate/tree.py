"""Apply VyOS set/delete operations to a ``show configuration json`` tree.

The router keeps no candidate config between REST calls, so the config a
batch would produce is worked out here. The rules are the ones both lab
routers follow (1.4 sagitta and rolling). Batches recorded on both are replayed
in ``tests/test_config_candidate_tree.py``:

- a multi leaf is always a list, and deleting its last value removes the key;
- a valueless leaf is ``{}``;
- a plain node or a tag value emptied by a delete stays as ``{}``;
- a tag node whose last value is deleted disappears;
- deleting something that is not there changes nothing (the REST API is not
  strict);
- ``set`` of a tag node without a value, or of a value leaf without a value,
  is rejected.

Splitting a path into nodes and a value needs the kind of every node, which
comes from the reference tree in ``kinds.py``.
"""

from copy import deepcopy
from dataclasses import dataclass
from typing import Any, Dict, List, Mapping, Optional, Sequence, Tuple

from .kinds import KINDS_KEY, Kinds

SET = "set"
DELETE = "delete"

Config = Dict[str, Any]
Operation = Mapping[str, Any]

NODE = "node"
TAG_VALUE = "tag_value"
LEAF = "leaf"


class PathError(ValueError):
    """The path is not in the reference tree, or is malformed for its node."""


@dataclass(frozen=True)
class Step:
    """One key of the config tree that a path walks through."""

    role: str  # NODE, TAG_VALUE or LEAF
    name: str
    code: str  # kinds code of the reference node: T, N, L, Lm or Lv

    @property
    def is_tag_node(self) -> bool:
        return self.role == NODE and self.code.startswith("T")

    @property
    def is_multi(self) -> bool:
        return self.role == LEAF and "m" in self.code

    @property
    def is_valueless(self) -> bool:
        return self.role == LEAF and "v" in self.code


def _invalid(path: Sequence[str]) -> PathError:
    return PathError(f"Configuration path: [{' '.join(path)}] is not valid")


def split_path(kinds: Kinds, path: Sequence[str]) -> Tuple[List[Step], Optional[str]]:
    """Split a path into the tree keys it walks and the leaf value, if any."""
    if not path:
        raise PathError("Configuration path is empty")
    steps: List[Step] = []
    node = kinds
    index = 0
    while index < len(path):
        name = path[index]
        # The kinds key itself maps to a code string, so it is not a child either.
        child = node.get(name)
        if not isinstance(child, dict):
            raise _invalid(path[: index + 1])
        code = child.get(KINDS_KEY, "N")
        if code.startswith("L"):
            step = Step(LEAF, name, code)
            steps.append(step)
            rest = path[index + 1:]
            if len(rest) > (0 if step.is_valueless else 1):
                raise _invalid(path)
            return steps, (rest[0] if rest else None)
        steps.append(Step(NODE, name, code))
        index += 1
        if code.startswith("T") and index < len(path):
            steps.append(Step(TAG_VALUE, path[index], code))
            index += 1
        node = child
    return steps, None


def node_path(kinds: Kinds, path: Sequence[str]) -> List[str]:
    """The config node a path names: the path without a leaf's value."""
    steps, _value = split_path(kinds, path)
    return [step.name for step in steps]


def parse_operation(kinds: Kinds, operation: Operation) -> Tuple[str, List[Step], Optional[str]]:
    """Check one ``{"op", "path"}`` and return its op, tree keys and leaf value."""
    op = operation["op"]
    if op not in (SET, DELETE):
        raise PathError(f"'{op}' is not a valid operation")
    path = [str(part) for part in operation["path"]]
    steps, value = split_path(kinds, path)
    last = steps[-1]
    if op == SET and (last.is_tag_node or (last.role == LEAF and not last.is_valueless and value is None)):
        raise PathError(f"Configuration path: [{' '.join(path)}] requires a value")
    return op, steps, value


def _set(config: Config, steps: List[Step], value: Optional[str]) -> None:
    last = steps[-1]
    current = config
    for step in steps[:-1]:
        child = current.get(step.name)
        if not isinstance(child, dict):
            child = {}
            current[step.name] = child
        current = child
    if last.role != LEAF:
        if not isinstance(current.get(last.name), dict):
            current[last.name] = {}
    elif last.is_valueless:
        current[last.name] = {}
    elif last.is_multi:
        existing = current.get(last.name)
        values = list(existing) if isinstance(existing, list) else ([] if existing is None else [existing])
        if value not in values:
            values.append(value)
        current[last.name] = values
    else:
        current[last.name] = value


def _delete(config: Config, steps: List[Step], value: Optional[str]) -> None:
    parents: List[Config] = []
    current = config
    for step in steps[:-1]:
        child = current.get(step.name)
        if not isinstance(child, dict):
            return
        parents.append(current)
        current = child
    last = steps[-1]
    if last.name not in current:
        return
    if value is not None:
        existing = current[last.name]
        if isinstance(existing, list):
            if value not in existing:
                return
            remaining = [item for item in existing if item != value]
            if remaining:
                current[last.name] = remaining
                return
        elif existing != value:
            return
    del current[last.name]
    # A tag node with no values left disappears. Plain nodes and tag values stay.
    if last.role == TAG_VALUE and not current:
        del parents[-1][steps[-2].name]


def without_empty_tag_nodes(config: Config, kinds: Kinds) -> Config:
    """The config without its tag nodes that have no value. What the reference tree does not know stays."""
    kept: Config = {}
    for name, node in config.items():
        known = kinds.get(name)
        if isinstance(node, dict) and isinstance(known, dict):
            if known.get(KINDS_KEY, "N").startswith("T"):
                if not node:
                    continue
                node = {
                    value: without_empty_tag_nodes(below, known) if isinstance(below, dict) else below
                    for value, below in node.items()
                }
            else:
                node = without_empty_tag_nodes(node, known)
        kept[name] = node
    return kept


def apply_operation(config: Config, kinds: Kinds, operation: Operation) -> None:
    """Apply one ``{"op": "set"|"delete", "path": [...]}`` to config in place."""
    op, steps, value = parse_operation(kinds, operation)
    if op == SET:
        _set(config, steps, value)
    else:
        _delete(config, steps, value)


def apply_operations(config: Config, kinds: Kinds, operations: Sequence[Operation]) -> Config:
    """Return the config these operations produce, leaving config untouched."""
    result = deepcopy(config)
    for operation in operations:
        apply_operation(result, kinds, operation)
    return result
