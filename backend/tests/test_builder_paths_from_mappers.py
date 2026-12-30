"""A builder gets every CLI path whole from a mapper method.

The scan reads what a builder hands on as a path: the arguments of the calls in ``TAKES_PATH`` and the
``"path"`` of an op written out as a dict. It follows a local name to what the function assigns it, and
a call of a helper in the same file to what that helper returns. A path the builder writes or extends
there is reported: a list written out, ``path + [leaf]``, ``[*path, leaf]``, ``path += [leaf]``,
``path.append(leaf)``. The arguments of a mapper call are not read, and ``path[:-1]``, the delete of a
value node, is allowed.

Limits: these are not followed: a path built by a helper of another file, by a comprehension, in an
attribute or in a module constant, one looped over from a named list, and one given to a helper that
queues it and is not in ``TAKES_PATH``.
"""

import ast
from pathlib import Path
from typing import Dict, Iterator, List, Optional, Set, Tuple

import pytest

BUILDERS = Path(__file__).resolve().parent.parent / "vyos_builders"
# The queue calls, the ipsec helper that queues its argument's parent, and the three that take the VRF prefix.
TAKES_PATH = {"add_set", "add_delete", "_delete_value_node", "_emit_leaf", "_install_prefix", "PathPrefixMapper"}
GROW = {"append", "extend", "insert"}
Names = Dict[str, List[ast.AST]]


def _called(node: ast.AST) -> Optional[str]:
    """The name a call uses: ``f`` of ``f()`` and of ``self.f()``."""
    if not isinstance(node, ast.Call):
        return None
    if isinstance(node.func, ast.Attribute):
        return node.func.attr
    return node.func.id if isinstance(node.func, ast.Name) else None


def _pairs(target: ast.AST, value: ast.AST) -> Iterator[Tuple[str, ast.AST]]:
    """Each local name an assignment gives a value, ``a, b = x, y`` included."""
    if isinstance(target, ast.Name):
        yield target.id, value
    elif isinstance(target, ast.Tuple) and isinstance(value, ast.Tuple):
        for name, part in zip(target.elts, value.elts):
            yield from _pairs(name, part)


def _assignments(function: ast.FunctionDef) -> Names:
    """What each local name is given; growing a list in place counts as a written part."""
    found: Names = {}
    for node in ast.walk(function):
        pairs: List[Tuple[str, ast.AST]] = []
        if isinstance(node, ast.Assign):
            pairs = [pair for target in node.targets for pair in _pairs(target, node.value)]
        elif isinstance(node, ast.AnnAssign) and node.value:
            pairs = [*_pairs(node.target, node.value)]
        elif isinstance(node, ast.For) and isinstance(node.iter, (ast.List, ast.Tuple)):
            pairs = [pair for item in node.iter.elts for pair in _pairs(node.target, item)]
        elif isinstance(node, ast.AugAssign):
            pairs = [*_pairs(node.target, ast.copy_location(ast.BinOp(node.target, node.op, node.value), node))]
        elif isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr in GROW:
            pairs = [*_pairs(node.func.value, ast.copy_location(ast.List(node.args, ast.Load()), node))]
        for name, value in pairs:
            found.setdefault(name, []).append(value)
    return found


class _Source:
    def __init__(self, source: str) -> None:
        self.functions = [node for node in ast.walk(ast.parse(source)) if isinstance(node, ast.FunctionDef)]
        self.names = {id(function): _assignments(function) for function in self.functions}

    def written(self, expr: ast.AST, names: Names, seen: Set[str]) -> Iterator[ast.expr]:
        """The parts of a path expression that the builder writes itself; ``seen`` stops a name or helper cycle."""
        if isinstance(expr, (ast.List, ast.BinOp)):
            yield expr
        elif isinstance(expr, ast.Subscript):
            yield from self.written(expr.value, names, seen)
        elif isinstance(expr, ast.IfExp):
            yield from self.written(expr.body, names, seen)
            yield from self.written(expr.orelse, names, seen)
        elif isinstance(expr, ast.Name) and expr.id not in seen:
            for value in names.get(expr.id, []):
                yield from self.written(value, names, seen | {expr.id})
        elif isinstance(expr, ast.Call) and _called(expr) == "list":
            for arg in expr.args:
                yield from self.written(arg, names, seen)
        elif isinstance(expr, ast.Call) and (isinstance(expr.func, ast.Name) or _on_self(expr.func)):
            helper = f"{_called(expr)}()"
            # The names in ``seen`` belong to the caller; only the helpers count inside another one.
            inside = {helper, *(entry for entry in seen if entry.endswith("()"))}
            for function in self.functions:
                if f"{function.name}()" == helper and helper not in seen:
                    for node in ast.walk(function):
                        if isinstance(node, ast.Return) and node.value:
                            yield from self.written(node.value, self.names[id(function)], inside)

    def hits(self) -> List[Tuple[int, str]]:
        found: Set[Tuple[int, str]] = set()
        for function in self.functions:
            for node in ast.walk(function):
                for expr in _path_expressions(node):
                    for part in self.written(expr, self.names[id(function)], set()):
                        found.add((part.lineno, ast.unparse(part)))
        return sorted(found)


def _on_self(func: ast.AST) -> bool:
    return isinstance(func, ast.Attribute) and isinstance(func.value, ast.Name) and func.value.id == "self"


def _path_expressions(node: ast.AST) -> List[ast.expr]:
    """The expressions a node hands on as a path."""
    if isinstance(node, ast.Call) and _called(node) in TAKES_PATH:
        return [*node.args, *(keyword.value for keyword in node.keywords)]
    if isinstance(node, ast.Dict):
        return [
            value for key, value in zip(node.keys, node.values) if isinstance(key, ast.Constant) and key.value == "path"
        ]
    return []


def written_paths(source: str) -> List[Tuple[int, str]]:
    """Line and text of every path part a builder source writes itself."""
    return _Source(source).hits()


def _calls(name: str) -> int:
    return sum(
        _called(node) == name for path in BUILDERS.rglob("*.py") for node in ast.walk(ast.parse(path.read_text()))
    )


def test_no_builder_writes_a_path_itself():
    assert {
        str(path.relative_to(BUILDERS)): hits
        for path in sorted(BUILDERS.rglob("*.py"))
        if (hits := written_paths(path.read_text()))
    } == {}


@pytest.mark.parametrize("name", sorted(TAKES_PATH))
def test_the_builders_still_call_what_the_scan_reads(name):
    """A renamed queue call would leave the scan with nothing to read."""
    assert _calls(name) > 0


@pytest.mark.parametrize("body", [
    "return self.add_delete(self.m.base() + ['leaf'])",
    "return self.add_set(self.m.base() + [value])",
    "return self.add_set(['service', 'ssh'])",
    "return self.add_set([*self.m.base(), 'leaf'])",
    "return self.add_set(path=self.m.base() + ['leaf'])",
    "return self.add_set(list(self.m.base() + ['leaf']))",
    "return self.add_delete((self.m.base() + ['leaf', value])[:-1])",
    "return self.add_set(self.m.base() + ['leaf'] if value else self.m.base())",
    "return self.add_set(self.m.base() if value else self.m.base() + ['leaf'])",
    "path = self.m.base() + ['leaf']\n    return self.add_set(path)",
    "path: list = ['service']\n    return self.add_set(path)",
    "path, other = self.m.base() + ['leaf'], value\n    return self.add_set(path)",
    "for path in [self.m.base(), self.m.base() + ['leaf']]:\n        self.add_set(path)",
    "for path in (self.m.base(), self.m.base() + ['leaf']):\n        self.add_set(path)",
    "path = self.m.base()\n    path += ['leaf']\n    return self.add_set(path)",
    "path = self.m.base()\n    path.append('leaf')\n    return self.add_set(path)",
    "path = self.m.base()\n    path.extend(['leaf'])\n    return self.add_set(path)",
    "path = self.m.base()\n    path.insert(0, 'service')\n    return self.add_set(path)",
    "return self._delete_value_node(self.m.base() + ['leaf', value])",
    "_install_prefix(self, ['vrf', 'name', value])",
    "return _emit_leaf(self, ['vrf', 'name', value])",
    "return PathPrefixMapper(self.m, ['vrf', 'name', value])",
    "self._operations.append({'op': 'set', 'path': self.m.base() + ['leaf']})",
])
def test_a_path_the_builder_writes_is_reported(body):
    assert written_paths(f"def op(self, value):\n    {body}\n")


@pytest.mark.parametrize("helper, call", [
    ("def _leaf(self):\n    return self.m.base() + ['leaf']", "self._leaf()"),
    ("def _leaf(mapper):\n    path = mapper.base() + ['leaf']\n    return path", "_leaf(self.m)"),
    (
        "def _a(self):\n    return self._b()\ndef _b(self):\n    if self.x:\n        return self._a()\n    return ['leaf']",
        "self._a()",
    ),
])
def test_a_path_a_helper_writes_is_reported(helper, call):
    assert written_paths(f"{helper}\ndef op(self):\n    path = {call}\n    return self.add_set(path)\n")


@pytest.mark.parametrize("body", [
    "return self.add_set(self.m.leaf(value))",
    "return self.add_set(self._versioned_path('timeout', 'get_timeout', ['tcp', 'close'], value))",
    "return self.add_delete(self.m.leaf(value)[:-1])",
    "path = self.m.leaf(value)\n    path = path[:-1]\n    return self.add_delete(path)",
    "names = ['a'] + [value]\n    return self.add_set(self.m.leaf(names))",
    "for path in self.m.rule_paths(value):\n        self.add_set(path)",
    "return self.add_set(self.op(value))",
])
def test_a_mapper_path_is_not_reported(body):
    assert written_paths(f"def op(self, value):\n    {body}\n") == []


def test_a_mapper_method_named_like_a_helper_is_not_the_helper():
    source = "def leaf():\n    return ['leaf']\ndef op(self):\n    return self.add_set(self.m.leaf())\n"
    assert written_paths(source) == []
