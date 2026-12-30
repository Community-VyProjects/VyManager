"""The operations that turn one config into another.

Used to take back what a failed commit left on the router (the config read
before the commit is what is wanted, the config read after it is what is
there) and to discard unsaved changes (the saved config is what is wanted,
the running one is what is there). Both are the JSON the router returns: a
node is a dict, a leaf a string, a multi leaf a list (or a string when it
holds one value), and a leaf without a value or an empty node an empty dict.
A leaf with one value cannot be told from a multi leaf holding one, so every
leaf is treated as a list of values: that is right for both.
"""

from typing import Any, List, Sequence

from .tree import DELETE, SET, Config, Operation


def _values(leaf: Any) -> List[str]:
    return [str(item) for item in leaf] if isinstance(leaf, list) else [str(leaf)]


def _set_all(path: List[str], wanted: Any) -> List[Operation]:
    """Create everything ``wanted`` holds at ``path``."""
    if isinstance(wanted, dict):
        if not wanted:
            return [{"op": SET, "path": path}]  # a leaf without a value, or an empty node
        operations: List[Operation] = []
        for name, child in wanted.items():
            operations.extend(_set_all(path + [str(name)], child))
        return operations
    return [{"op": SET, "path": path + [value]} for value in _values(wanted)]


def operations_between(current: Config, wanted: Config, path: Sequence[str] = ()) -> List[Operation]:
    """The set and delete operations that make ``current`` hold what ``wanted`` holds.

    Deletes come before sets at every level. The router keeps the values of
    a multi leaf in the order they were set and adds a new one at the end, so
    a leaf's values are kept up to the first that differs; the rest are
    deleted and set again in the wanted order.
    """
    here = list(path)
    operations: List[Operation] = [
        {"op": DELETE, "path": here + [str(name)]} for name in current if name not in wanted
    ]
    for name, want in wanted.items():
        at = here + [str(name)]
        if name not in current:
            operations.extend(_set_all(at, want))
            continue
        have = current[name]
        if isinstance(have, dict) and isinstance(want, dict):
            operations.extend(operations_between(have, want, at))
        elif isinstance(have, dict) or isinstance(want, dict):
            # A node where a leaf was, or the reverse: nothing of it can stay.
            operations.append({"op": DELETE, "path": at})
            operations.extend(_set_all(at, want))
        else:
            having, wanting = _values(have), _values(want)
            same = 0
            while same < min(len(having), len(wanting)) and having[same] == wanting[same]:
                same += 1
            operations.extend({"op": DELETE, "path": at + [value]} for value in having[same:])
            operations.extend({"op": SET, "path": at + [value]} for value in wanting[same:])
    return operations


def touching(operations: Sequence[Operation], nodes: Sequence[Sequence[str]]) -> List[Operation]:
    """The operations at, above or below one of these nodes."""
    def related(path: Sequence[str]) -> bool:
        return any(list(path[: len(node)]) == list(node[: len(path)]) for node in nodes)

    return [operation for operation in operations if related(operation["path"])]

