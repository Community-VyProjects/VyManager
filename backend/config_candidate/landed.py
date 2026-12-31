"""Whether a commit took effect, told from the config before and after it.

For a commit the router answers before it runs (one that changes its own
HTTPS service is applied in the background), the reply says nothing about
the outcome. What a commit that failed leaves is known, though: VyOS commits
feature by feature, and the part of a feature that failed is as it was
before. So a change the operations make that shows nowhere at its place in
the config read afterwards did not take effect.

"At its place" and not "with its value": the router may store a value in
another form than it was sent in, and may turn a leaf of an object into the
leaf beside it (a user's ``plaintext-password`` becomes its
``encrypted-password``).
"""

from typing import List, Sequence

from . import restore, tree
from .tree import Config, Kinds, Operation


def _steps(kinds: Kinds, path: Sequence[str]):
    try:
        return tree.split_path(kinds, path)[0]
    except tree.PathError:
        return None  # the router holds something the reference tree does not know


def _node(kinds: Kinds, path: Sequence[str]) -> List[str]:
    steps = _steps(kinds, path)
    return list(path) if steps is None else [step.name for step in steps]


def not_applied(before: Config, after: Config, kinds: Kinds, operations: Sequence[Operation]) -> List[Operation]:
    """The changes these operations make to ``before`` that ``after`` shows nothing of.

    Raises tree.PathError for an operation the reference tree does not know.
    """
    wanted = restore.operations_between(before, tree.apply_operations(before, kinds, operations))
    actual = restore.operations_between(before, after)
    changed = [_node(kinds, change["path"]) for change in actual]
    # The nodes in which a leaf changed: where the router may have rewritten a leaf of an object.
    rewritten = []
    for change in actual:
        steps = _steps(kinds, change["path"])
        if steps is not None and steps[-1].role == tree.LEAF:
            rewritten.append([step.name for step in steps[:-1]])

    missing = []
    for change in wanted:
        steps = tree.split_path(kinds, change["path"])[0]
        node = [step.name for step in steps]
        in_an_object = steps[-1].role == tree.LEAF and any(step.role == tree.TAG_VALUE for step in steps[:-1])
        if node in changed or (in_an_object and node[:-1] in rewritten):
            continue
        missing.append(change)
    return missing
