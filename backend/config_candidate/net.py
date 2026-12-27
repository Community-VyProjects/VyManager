"""What staged changes do to the config, as opposed to what was sent.

A page sends the whole object it edits (every field it shows, plus a delete
for every field that could have been cleared), and a user who edits the same
thing twice sends two saves. The candidate therefore holds many operations
that change nothing, or that a later save of the same author makes moot.

- ``candidate_view``: the config with staged changes laid over it.
- ``without_no_ops``: the operations of one save that change something
  (``held_by_candidate``: whether the ones dropped are pending already).
- ``folds``: the operations of an author's earlier changes that a new save
  of theirs replaces.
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

    @classmethod
    def of(cls, change: Any, operations: Optional[Sequence[Any]] = None) -> "ChangeOps":
        """A pending change (``store.StagedChange``), or that change holding ``operations`` instead of its own."""
        held = change.operations if operations is None else operations
        return cls(
            id=change.id, train=change.train,
            operations=None if held is None else [operation.as_operation() for operation in held],
        )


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


def _holds(config: tree.Config, node: Node, value: str) -> bool:
    """Whether a multi leaf holds this value."""
    leaf = lookup(config, node)
    values = leaf if isinstance(leaf, list) else ([] if leaf is None or isinstance(leaf, dict) else [leaf])
    return value in [str(item) for item in values]


def _above(upper: Node, node: Node) -> bool:
    return len(upper) < len(node) and node[: len(upper)] == upper


def _applied(config: tree.Config, known: Kinds, operations: Iterable[tree.Operation]) -> tree.Config:
    """A copy of ``config`` with these operations applied in order."""
    result = deepcopy(config)
    for operation in operations:
        tree.apply_operation(result, known, operation)
    return result


def _parents(node: Node) -> List[Node]:
    """The nodes above this one, the top first."""
    return [node[:length] for length in range(1, len(node))]


def without_no_ops(before: tree.Config, known: Kinds, operations: Sequence[tree.Operation]) -> List[int]:
    """The indexes of the operations of one save that change something, given the config before it.

    The save is judged as a whole: an operation stays when what it names
    holds something else once the whole save is applied (a delete and a set
    of the same value in one save change nothing). What it names is its node,
    or for one value of a multi leaf that value alone: a form that sends
    every value of a list back with a new one stages the new one, not the
    others, which carry no observation and would put back a value someone
    removed meanwhile. A delete of something that is not there is dropped. A
    set of a node only creates it, so it is dropped where the node was there.
    What a delete that stays takes away has to be put back by the sets in the
    same save, so every operation at or below such a delete stays, even where
    it changes nothing on its own.

    A set also creates the nodes above it. Where a dropped set is what
    creates one that the save leaves behind (``set service ssh port 2222``
    then ``delete service ssh port`` leaves ``service ssh``), it stays with
    the operations after it under that node. What stays is checked to give
    the config the whole save gives; if it does not, the whole save stays.
    Raises tree.PathError for an operation that does not fit the tree.
    """
    parsed = [tree.parse_operation(known, operation) for operation in operations]
    nodes = [tuple(step.name for step in steps) for _op, steps, _value in parsed]
    after = _applied(before, known, operations)
    changed = {node for node in set(nodes) if lookup(after, node) != lookup(before, node)}
    wiped = {
        node for (op, _steps, value), node in zip(parsed, nodes)
        if op == tree.DELETE and value is None and node in changed and lookup(before, node) is not None
    }

    def stays(index: int) -> bool:
        op, steps, value = parsed[index]
        node = nodes[index]
        if node in wiped or any(_above(upper, node) for upper in wiped):
            return True
        if steps[-1].is_multi and value is not None:
            return _holds(before, node, value) != _holds(after, node, value)
        if op == tree.DELETE and lookup(before, node) is None:
            return False  # nothing there to delete
        if op == tree.SET and steps[-1].role != tree.LEAF and lookup(before, node) is not None:
            return False  # a set of a node only creates it, and it was there
        return node in changed

    kept = {index for index in range(len(operations)) if stays(index)}
    if len(kept) == len(operations):
        return sorted(kept)
    created = {
        parent for index, node in enumerate(nodes)
        if index not in kept and parsed[index][0] == tree.SET
        for parent in _parents(node)
        if lookup(before, parent) is None and lookup(after, parent) is not None
        and not any(parsed[at][0] == tree.SET and nodes[at][: len(parent)] == parent for at in kept)
    }
    for parent in sorted(created, key=len):
        start = next(
            (index for index in range(len(operations))
             if index not in kept and parsed[index][0] == tree.SET and nodes[index][: len(parent)] == parent),
            None,
        )
        if start is None:
            continue  # put back already, under a parent above
        kept.update(index for index in range(start, len(operations)) if nodes[index][: len(parent)] == parent)
    if _applied(before, known, [operations[index] for index in sorted(kept)]) != after:
        return list(range(len(operations)))
    return sorted(kept)


def held_by_candidate(
    live: tree.Config, before: tree.Config, known: Kinds, operations: Sequence[tree.Operation], kept: Sequence[int],
) -> bool:
    """Whether an operation of a save that ``without_no_ops`` dropped is a no-op only because of the candidate.

    ``before`` is ``live`` with the candidate on it. Each dropped operation
    is compared on what it decides: a value of a multi leaf by that value, a
    set of a node or a delete without a value by whether the node is there,
    any other by the leaf's value. A change elsewhere inside the same object
    does not count. The page is then told its save is pending.
    """
    staying = set(kept)
    for index, operation in enumerate(operations):
        if index in staying:
            continue
        op, steps, value = tree.parse_operation(known, operation)
        node = tuple(step.name for step in steps)
        if steps[-1].is_multi and value is not None:
            differs = _holds(before, node, value) != _holds(live, node, value)
        elif op == tree.SET and steps[-1].role != tree.LEAF or op == tree.DELETE and value is None:
            differs = (lookup(before, node) is None) != (lookup(live, node) is None)
        else:
            differs = lookup(before, node) != lookup(live, node)
        if differs:
            return True
    return False


Parsed = Tuple[str, List[tree.Step], Optional[str]]


def _replaced(new: Sequence[Parsed]) -> Set[Node]:
    """The nodes whose whole content these operations decide.

    A set of a leaf that holds one value or none, or a delete without a value.
    """
    return {
        tuple(step.name for step in steps) for op, steps, value in new
        if op == tree.DELETE and value is None or op == tree.SET and steps[-1].role == tree.LEAF and not steps[-1].is_multi
    }


def _moot(replaced: Set[Node], earlier: Sequence[Parsed]) -> List[int]:
    """The indexes of ``earlier`` operations (one change of the author's own) a new save may make moot.

    ``replaced``: the nodes whose whole content the new save decides (see
    _replaced). An earlier operation is a candidate when it is at exactly
    one of them: one below or above can still matter (a child set of an
    object the new save deletes, a parent the new save only adds to). An
    earlier operation below a delete (without a value) of its own change
    stays: it puts back part of what that delete takes, and the change
    taken on its own (removed, committed alone) would no longer do so.
    ``folds`` decides which candidates go.
    """
    if not replaced:
        return []
    nodes = [tuple(step.name for step in steps) for _op, steps, _value in earlier]
    deleted = {node for (op, _steps, value), node in zip(earlier, nodes) if op == tree.DELETE and value is None}
    return [
        index for index, node in enumerate(nodes)
        if node in replaced and not any(_above(upper, node) for upper in deleted)
    ]


def folds(
    live: tree.Config, known: Kinds, train: str, changes: Sequence[ChangeOps], mine: Set[str],
    new: Sequence[tree.Operation],
) -> Dict[str, List[int]]:
    """What a new save makes moot in its author's pending changes: by change id, the indexes that go.

    ``changes`` is the candidate in order, ``mine`` the ids of the author's
    own (only those are cut), ``live`` the config the save is judged
    against. The candidates are those of ``_moot``, and a cut never
    changes the config a commit gives on ``live``: an earlier set at a node
    the new save only deletes also creates the nodes above it, so it goes
    only where each of those is in ``live`` and no pending change or the new
    save deletes one of them. On top of that, and only to stay on the safe
    side, it stays when one of those is a tag node a value of which is
    deleted (the new save's own delete of the node, which replaces the set,
    aside). ``set service ssh port 2222`` then
    ``delete service ssh port`` leaves ``service ssh`` where the router has
    none. A change that does not open, is for another release or does not
    fit the tree is not cut. Raises tree.PathError for a new operation that
    does not fit the tree.
    """
    parsed_new = [tree.parse_operation(known, operation) for operation in new]
    replaced = _replaced(parsed_new)
    set_by_new = {
        tuple(step.name for step in steps) for op, steps, _value in parsed_new
        if op == tree.SET and steps[-1].role == tree.LEAF and not steps[-1].is_multi
    }
    # Every delete that may take a node above another away: (node, a tag value, the new save's own).
    deletes: List[Tuple[Node, bool, bool]] = [
        (tuple(step.name for step in steps), steps[-1].role == tree.TAG_VALUE, True)
        for op, steps, _value in parsed_new if op == tree.DELETE
    ]
    for change in changes:
        if change.operations is None or change.train != train:
            continue
        try:
            parsed_change = [tree.parse_operation(known, operation) for operation in change.operations]
        except tree.PathError:
            continue  # left out of the candidate: it deletes nothing
        deletes.extend(
            (tuple(step.name for step in steps), steps[-1].role == tree.TAG_VALUE, False)
            for op, steps, _value in parsed_change if op == tree.DELETE
        )

    deleted_nodes = {deleted for deleted, _tag_value, _new_one in deletes}
    # Tag node -> the deletes of its values (each with whether it is the new save's own).
    tag_values: Dict[Node, List[Tuple[Node, bool]]] = {}
    for deleted, tag_value, new_one in deletes:
        if tag_value:
            tag_values.setdefault(deleted[:-1], []).append((deleted, new_one))

    def parents_stay(node: Node) -> bool:
        for parent in _parents(node):
            if lookup(live, parent) is None or parent in deleted_nodes:
                return False
            if any(not (new_one and deleted == node) for deleted, new_one in tag_values.get(parent, ())):
                return False
        return True

    cut: Dict[str, List[int]] = {}
    for change in changes:
        if change.id not in mine or change.operations is None or change.train != train:
            continue
        try:
            parsed = [tree.parse_operation(known, operation) for operation in change.operations]
        except tree.PathError:
            continue
        moot = _moot(replaced, parsed)
        going = [
            index for index in moot
            if parsed[index][0] != tree.SET or tuple(step.name for step in parsed[index][1]) in set_by_new
            or parents_stay(tuple(step.name for step in parsed[index][1]))
        ]
        if going:
            cut[change.id] = going
    return cut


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
    # For a value of a multi leaf that is on both sides and only moved (the router keeps the
    # values in the order they were set): the leaf, so the changes that moved it are named.
    moved_in: Node = field(default=(), repr=False)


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
            multi = "m" in code if code else isinstance(content, list)
            for value in _values(content):
                self.line(depth, status, here + [value], 2, tuple(here) + ((value,) if multi else ()))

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
                unchanged += tags_unchanged
            else:
                unchanged += self._differs(name, live[name], view[name], child, path, depth)
        # One count for everything left out beside the lines shown here: the names, the tag values of a
        # tag node and the values of a multi leaf that are the same on both sides.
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

    def _differs(self, name: str, live: Any, view: Any, kinds_node: Optional[Kinds], path: List[str], depth: int) -> int:
        """The lines of a name whose content differs; returns how many of its values are left out unchanged."""
        code = _code(kinds_node)
        here = path + [name]
        if isinstance(live, dict) and isinstance(view, dict):
            self._inside(live, view, kinds_node, here, depth, 1)
            return 0
        if isinstance(live, dict) or isinstance(view, dict):
            self.entry(REMOVED, name, live, kinds_node, path, depth)
            self.entry(ADDED, name, view, kinds_node, path, depth)
            return 0
        having, wanting = _values(live), _values(view)
        multi = "m" in code if code else (isinstance(live, list) or isinstance(view, list))
        if not multi and len(having) == 1 and len(wanting) == 1:
            self.line(depth, CHANGED, here + wanting, 2, tuple(here), old=here + having)
            return 0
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
        sides: Tuple[Tuple[Status, List[str]], ...] = ((REMOVED, gone), (ADDED, new))
        for status, values in sides:
            for value in values:
                self.line(depth, status, here + [value], 2, tuple(here) + (value,))
                if value in having and value in wanting:
                    self.lines[-1].moved_in = tuple(here)
        return same

    def _more(self, count: int, depth: int) -> None:
        if count:
            self.lines.append(DiffLine(depth=depth, status=SAME, words=[], node=(), more=count))


def _touches(node: Node, operation_node: Node, op: str, line: DiffLine, stays: bool, overwritten: Optional[Node]) -> bool:
    """Whether an operation at ``operation_node`` is part of what makes this line differ.

    At the line's node (for a value of a multi leaf: at that value), unless
    it is a set of what is removed or a delete of what is added: that
    operation lost to a later one, or took away nothing. ``stays`` says
    whether the line's node is on both sides (a node where a leaf was: its
    removed and added lines are both the operation's). A delete above a line
    it takes away or changes; a set inside an object it adds.

    ``overwritten``: the node from which a later operation took over what
    this one did (its own node, or the node above it a later delete
    removed), or None. Such an operation is behind no line but the added
    objects above that node, which its set created.
    """
    if overwritten is not None:
        return op == tree.SET and line.status == ADDED and _above(node, overwritten)
    if operation_node == node:
        if line.status == REMOVED and op == tree.SET or line.status == ADDED and op == tree.DELETE:
            return stays
        return True
    if _above(operation_node, node):
        return op == tree.DELETE and line.status in (REMOVED, CHANGED)
    return _above(node, operation_node) and op == tree.SET and line.status == ADDED


def diff_lines(
    live: tree.Config, known: Kinds, train: str, changes: Sequence[ChangeOps],
) -> Tuple[List[DiffLine], List[str]]:
    """The config as the changes would leave it, against ``live``: only what differs, with its context.

    Returns the lines and the ids of the changes left out (see
    candidate_view). Every node above a difference is shown; what is
    unchanged beside it is counted (a SAME line with ``more``), not shown. A
    node added or removed is shown with everything in it. A leaf with one
    value that changed is one CHANGED line with its old value; a value of a
    multi leaf is a line of its own. Each line that differs names the
    changes that were applied with an operation at its node, a delete above
    what it takes away or changes, or a set inside what it adds. Secrets are
    masked by the path of each line (``masking.masked``), the old value of a
    changed leaf included.
    """
    view, applied, left_out = candidate_view(live, known, train, changes)
    writer = _Writer(train)
    writer.compare(live, view, known, [], 0)
    # In the order they are applied, each with whether it decides the whole content of its node.
    applied_ops: List[Tuple[str, str, Node, bool]] = []
    for change in changes:
        if change.id not in applied:
            continue
        for operation in change.operations or ():
            op, steps, value = tree.parse_operation(known, operation)  # it fits: the change was applied
            node = tuple(step.name for step in steps)
            if steps[-1].is_multi and value is not None:
                applied_ops.append((change.id, op, node + (value,), True))
            else:
                decides = op == tree.DELETE and value is None or op == tree.SET and steps[-1].role == tree.LEAF
                applied_ops.append((change.id, op, node, decides))
    # Where a later operation (of any change) took over from each one: the highest node above it a
    # later delete (without a value) removed, else its own node when a later operation decides it.
    # Walked from the last.
    touching: List[Tuple[str, str, Node, Optional[Node]]] = []
    decided: Set[Node] = set()
    wiped: Set[Node] = set()
    for change_id, op, node, decides in reversed(applied_ops):
        overwritten = next(
            (node[:length] for length in range(len(node)) if node[:length] in wiped),
            node if node in decided else None,
        )
        touching.append((change_id, op, node, overwritten))
        if decides:
            decided.add(node)
            if op == tree.DELETE:
                wiped.add(node)
    touching.reverse()
    for line in writer.lines:
        if line.status == SAME:
            continue
        stays = lookup(live, line.node) is not None and lookup(view, line.node) is not None
        for change_id, op, operation_node, overwritten in touching:
            if change_id not in line.changes and _touches(line.node, operation_node, op, line, stays, overwritten):
                line.changes.append(change_id)
        if not line.changes and line.moved_in:
            # A value that only moved: the changes that deleted the leaf or a value it had, or set
            # again a value it had, moved it (adding or deleting a value it did not have moves nothing).
            leaf = line.moved_in
            had = _values(lookup(live, leaf))
            for change_id, op, operation_node, _decides in applied_ops:
                if change_id in line.changes or operation_node[: len(leaf)] != leaf:
                    continue
                if operation_node == leaf and op == tree.DELETE or operation_node[len(leaf):] and operation_node[len(leaf)] in had:
                    line.changes.append(change_id)
    return writer.lines, left_out
