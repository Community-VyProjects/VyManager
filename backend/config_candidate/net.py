"""What staged changes do to the config, as opposed to what was sent.

A page sends the whole object it edits (every field it shows, plus a delete
for every field that could have been cleared), and a user who edits the same
thing twice sends two saves. The candidate therefore holds many operations
that change nothing, or that a later save of the same author makes moot.

- ``candidate_view``: the config with staged changes laid over it.
- ``without_no_ops``: the operations of one save that change something.
- ``superseded``: the operations of an author's earlier changes that a new
  save of theirs replaces.
- ``diff_lines``: the config with the changes highlighted, for review.

Pure functions, no I/O.
"""

from copy import deepcopy
from dataclasses import dataclass, field
from typing import Any, Dict, Final, Iterable, List, Literal, Optional, Sequence, Set, Tuple

from . import masking, tree
from .conflicts import lookup
from .kinds import KINDS_KEY, Kinds

Node = Tuple[str, ...]


@dataclass(frozen=True)
class ChangeOps:
    """One pending change as far as these functions need it."""

    id: str
    # None: the change does not open under this host's key.
    operations: Optional[Sequence[tree.Operation]]
    train: str


def candidate_view(
    live: tree.Config, known: Kinds, train: str, changes: Iterable[ChangeOps],
) -> Tuple[tree.Config, List[str], List[str]]:
    """``live`` with these changes applied in order: (view, ids applied, ids left out).

    A change is left out when it does not open, was staged for another
    release train, or one of its paths no longer fits the tree: all of a
    change or none of it, since every path is parsed before anything is
    applied. ``live`` is not changed.
    """
    view = deepcopy(live)
    applied: List[str] = []
    left_out: List[str] = []
    for change in changes:
        if change.operations is None or change.train != train:
            left_out.append(change.id)
            continue
        try:
            for operation in change.operations:
                tree.parse_operation(known, operation)
        except tree.PathError:
            left_out.append(change.id)
            continue
        for operation in change.operations:
            tree.apply_operation(view, known, operation)
        applied.append(change.id)
    return view, applied, left_out


def without_no_ops(before: tree.Config, known: Kinds, operations: Sequence[tree.Operation]) -> List[int]:
    """The indexes of the operations of one save that change something, given the config before it.

    The save is judged as a whole, node by node: an operation stays when the
    node it names holds something else once the whole save is applied (a
    delete and a set of the same value in one save change nothing), or when
    a delete above it in the same save stays (a delete of an object is
    followed by the sets that put back what should stay of it, and those
    are needed then even where they change nothing on their own). Raises
    tree.PathError for an operation that does not fit the tree.
    """
    parsed = [tree.parse_operation(known, operation) for operation in operations]
    nodes = [tuple(step.name for step in steps) for _op, steps, _value in parsed]
    after = deepcopy(before)
    for operation in operations:
        tree.apply_operation(after, known, operation)
    changed = {node for node in set(nodes) if lookup(after, node) != lookup(before, node)}
    # What a delete that stays takes with it has to be put back by the sets after it.
    wiped = {
        node for (op, _steps, value), node in zip(parsed, nodes) if op == tree.DELETE and value is None and node in changed
    }

    def below(node: Node) -> bool:
        return any(len(upper) < len(node) and node[: len(upper)] == upper for upper in wiped)

    def creates_nothing(index: int) -> bool:
        # A set of a node only creates it: one that was there already, and that no delete in
        # this save takes away first, adds nothing (its children's own operations say the rest).
        op, steps, _value = parsed[index]
        node = nodes[index]
        return (
            op == tree.SET and steps[-1].role != tree.LEAF and lookup(before, node) is not None
            and node not in wiped and not below(node)
        )

    return [
        index for index, node in enumerate(nodes)
        if (node in changed or below(node)) and not creates_nothing(index)
    ]


def _replaced_by(known: Kinds, operation: tree.Operation) -> Optional[Node]:
    """The node whose whole content this operation decides, whatever was done to it before.

    A delete without a value (everything at the node goes) and a set of a leaf
    that holds one value or none. Not a set of a node (it only creates it), nor
    one value of a multi leaf (the others stay).
    """
    op, steps, value = tree.parse_operation(known, operation)
    last = steps[-1]
    if op == tree.DELETE and value is None:
        return tuple(step.name for step in steps)
    if op == tree.SET and last.role == tree.LEAF and not last.is_multi:
        return tuple(step.name for step in steps)
    return None


def superseded(known: Kinds, earlier: Sequence[tree.Operation], new: Sequence[tree.Operation]) -> List[int]:
    """The indexes of ``earlier`` operations (an author's own, staged before) that ``new`` makes moot.

    An earlier operation goes when a new one decides the whole content of
    exactly its node (see _replaced_by). Only exact nodes: an earlier
    operation below or above that node can still matter (a child set of an
    object the new save deletes, a parent the new save only adds to), so it
    stays. Raises tree.PathError for an operation that does not fit the tree.
    """
    replaced = {node for node in (_replaced_by(known, operation) for operation in new) if node is not None}
    if not replaced:
        return []
    return [index for index, operation in enumerate(earlier) if tuple(tree.node_path(known, operation["path"])) in replaced]


# ---------------------------------------------------------------------------
# The highlighted config
# ---------------------------------------------------------------------------

Status = Literal["same", "added", "removed", "changed"]
SAME: Final = "same"
ADDED: Final = "added"
REMOVED: Final = "removed"
CHANGED: Final = "changed"


@dataclass
class DiffLine:
    """One line of the config as shown in review: a node, a tag value, or one value of a leaf.

    ``words`` and ``old_words`` are what is printed (secrets masked); ``node``
    is the unmasked node the line stands for, kept server-side to say which
    changes touch it. A line of status SAME with ``more`` above zero stands
    for that many unchanged entries left out of view.
    """

    depth: int
    status: Status
    words: List[str]
    node: Node = field(repr=False)
    old_words: Optional[List[str]] = None
    more: int = 0
    changes: List[str] = field(default_factory=list)


def _child_kinds(kinds_node: Optional[Kinds], name: str) -> Optional[Kinds]:
    if not isinstance(kinds_node, dict):
        return None
    child = kinds_node.get(name)
    return child if isinstance(child, dict) and name != KINDS_KEY else None


def _code(kinds_node: Optional[Kinds]) -> str:
    return kinds_node.get(KINDS_KEY, "N") if isinstance(kinds_node, dict) else ""


def _values(leaf: Any) -> List[str]:
    return [str(item) for item in leaf] if isinstance(leaf, list) else [str(leaf)]


def _keys(live: Any, view: Any) -> List[str]:
    """Names in the live order, then the ones only the view has."""
    first = list(live) if isinstance(live, dict) else []
    return first + [name for name in (view if isinstance(view, dict) else {}) if name not in first]


class _Writer:
    def __init__(self, train: str) -> None:
        self.train = train
        self.lines: List[DiffLine] = []

    def shown(self, path: List[str], count: int) -> List[str]:
        """The last ``count`` words of a path as printed: secrets masked by the whole path."""
        return masking.masked(path, self.train)[-count:]

    def line(self, depth: int, status: Status, path: List[str], count: int, node: Node, old: Optional[List[str]] = None) -> None:
        self.lines.append(DiffLine(
            depth=depth, status=status, words=self.shown(path, count), node=node,
            old_words=None if old is None else self.shown(old, count),
        ))

    def whole(self, status: Status, content: Any, kinds_node: Optional[Kinds], path: List[str], depth: int) -> None:
        """Every line of a node that was added or removed as a whole (the node's own line written by the caller)."""
        if not isinstance(content, dict):
            return
        for name in content:
            self.entry(status, name, content[name], _child_kinds(kinds_node, name), path, depth)

    def entry(self, status: Status, name: str, content: Any, kinds_node: Optional[Kinds], path: List[str], depth: int) -> None:
        """One name and what it holds, all added or all removed."""
        code = _code(kinds_node)
        here = path + [name]
        if code.startswith("T") and isinstance(content, dict):
            for tag, inner in content.items():
                self.line(depth, status, here + [str(tag)], 2, tuple(here + [str(tag)]))
                self.whole(status, inner, kinds_node, here + [str(tag)], depth + 1)
        elif isinstance(content, dict):
            self.line(depth, status, here, 1, tuple(here))
            if not code.startswith("L"):  # else a leaf without a value: nothing under it
                self.whole(status, content, kinds_node, here, depth + 1)
        else:
            for value in _values(content):
                self.line(depth, status, here + [value], 2, tuple(here))

    def compare(self, live: Dict[str, Any], view: Dict[str, Any], kinds_node: Optional[Kinds], path: List[str], depth: int) -> None:
        """The lines of what differs under a node present on both sides."""
        unchanged = 0
        for name in _keys(live, view):
            child = _child_kinds(kinds_node, name)
            here = path + [name]
            if name not in view:
                self.entry(REMOVED, name, live[name], child, path, depth)
            elif name not in live:
                self.entry(ADDED, name, view[name], child, path, depth)
            elif live[name] == view[name]:
                unchanged += 1
            elif _code(child).startswith("T") and isinstance(live[name], dict) and isinstance(view[name], dict):
                tags_unchanged = 0
                for tag in _keys(live[name], view[name]):
                    at = here + [str(tag)]
                    if tag not in view[name]:
                        self.line(depth, REMOVED, at, 2, tuple(at))
                        self.whole(REMOVED, live[name][tag], child, at, depth + 1)
                    elif tag not in live[name]:
                        self.line(depth, ADDED, at, 2, tuple(at))
                        self.whole(ADDED, view[name][tag], child, at, depth + 1)
                    elif live[name][tag] == view[name][tag]:
                        tags_unchanged += 1
                    else:
                        self._inside(live[name][tag], view[name][tag], child, at, depth, 2)
                self._more(tags_unchanged, depth)
            else:
                self._differs(name, live[name], view[name], child, path, depth)
        self._more(unchanged, depth)

    def _inside(self, live: Any, view: Any, kinds_node: Optional[Kinds], here: List[str], depth: int, count: int) -> None:
        """A node or tag value on both sides whose content differs: its line, then what differs inside."""
        if isinstance(live, dict) and isinstance(view, dict):
            self.line(depth, SAME, here, count, tuple(here))
            self.compare(live, view, kinds_node, here, depth + 1)
            return
        # Not the same shape on both sides (a node where a leaf was): nothing of it stays.
        self.line(depth, REMOVED, here, count, tuple(here))
        self.line(depth, ADDED, here, count, tuple(here))

    def _differs(self, name: str, live: Any, view: Any, kinds_node: Optional[Kinds], path: List[str], depth: int) -> None:
        code = _code(kinds_node)
        here = path + [name]
        if isinstance(live, dict) and isinstance(view, dict):
            self._inside(live, view, kinds_node, here, depth, 1)
            return
        if isinstance(live, dict) or isinstance(view, dict):
            self.entry(REMOVED, name, live, kinds_node, path, depth)
            self.entry(ADDED, name, view, kinds_node, path, depth)
            return
        having, wanting = _values(live), _values(view)
        multi = "m" in code if code else (isinstance(live, list) or isinstance(view, list))
        if not multi and len(having) == 1 and len(wanting) == 1:
            self.line(depth, CHANGED, here + wanting, 2, tuple(here), old=here + having)
            return
        # One value of a multi leaf is a line. Values on both sides stay unless their order
        # changed: the router keeps them in the order they were set, so then the values from
        # the first that differs go and come back in the new order.
        kept = [value for value in having if value in wanting]
        if kept == [value for value in wanting if value in having]:
            gone = [value for value in having if value not in wanting]
            new = [value for value in wanting if value not in having]
            same = len(kept)
        else:
            same = 0
            while having[same] == wanting[same]:
                same += 1
            gone, new = having[same:], wanting[same:]
        for value in gone:
            self.line(depth, REMOVED, here + [value], 2, tuple(here))
        for value in new:
            self.line(depth, ADDED, here + [value], 2, tuple(here))
        self._more(same, depth)

    def _more(self, count: int, depth: int) -> None:
        if count:
            self.lines.append(DiffLine(depth=depth, status=SAME, words=[], node=(), more=count))


def _touches(node: Node, operation_node: Node, op: str, line: DiffLine) -> bool:
    """Whether an operation at ``operation_node`` is part of what makes this line differ."""
    if operation_node == node:
        return True
    if len(operation_node) < len(node):
        # Above the line: only a delete takes what is under it along.
        return op == tree.DELETE and node[: len(operation_node)] == operation_node
    # Below the line: the line is an object that came or went with what is in it.
    return line.status in (ADDED, REMOVED) and operation_node[: len(node)] == node


def diff_lines(
    live: tree.Config, view: tree.Config, known: Kinds, train: str, changes: Sequence[ChangeOps],
) -> List[DiffLine]:
    """The config as it would be with the changes, against ``live``: only what differs, with its context.

    Every node above a difference is shown; what is unchanged beside it is
    counted (a SAME line with ``more``), not shown. A node added or removed is
    shown with everything in it. A leaf with one value that changed is one
    CHANGED line with its old value; a value of a multi leaf is a line of its
    own. Each line that differs names the changes (``changes``) whose
    operations are at its node, delete what is under it, or put something in
    the object it adds or removes. Secrets are masked by the path of each
    line (``masking.masked``), the old value of a changed leaf included.
    """
    writer = _Writer(train)
    writer.compare(live, view, known, [], 0)
    touching: List[Tuple[str, str, Node]] = []
    for change in changes:
        if change.operations is None or change.train != train:
            continue
        for operation in change.operations:
            try:
                touching.append((change.id, operation["op"], tuple(tree.node_path(known, operation["path"]))))
            except tree.PathError:
                continue
    for line in writer.lines:
        if line.status == SAME:
            continue
        seen: Set[str] = set()
        for change_id, op, operation_node in touching:
            if change_id not in seen and _touches(line.node, operation_node, op, line):
                seen.add(change_id)
                line.changes.append(change_id)
    return writer.lines
