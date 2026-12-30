"""A builder gets every CLI path whole from a mapper method.

The walk reads what each ``add_set`` and ``add_delete`` call in ``vyos_builders`` is given, and what the
function assigned to the names in it, and reports a path the builder writes or extends: a list written
out, ``path + [leaf]``, ``[*path, leaf]``, ``path += [leaf]``, ``path.append(leaf)``. The arguments of a
mapper call are not read, and ``path[:-1]``, the delete of a value node, is allowed.

Limits: a path a helper returns is read in that helper only when the helper itself queues it, and an op
dict put on ``_operations`` directly is not read.
"""

import ast
from pathlib import Path
from typing import Dict, Iterator, List, Set, Tuple, Union

import pytest

BUILDERS = Path(__file__).resolve().parent.parent / "vyos_builders"
QUEUE = {"add_set", "add_delete"}
GROW = {"append", "extend", "insert"}
Function = Union[ast.FunctionDef, ast.AsyncFunctionDef]


def _written(expr: ast.AST, assigned: Dict[str, List[ast.AST]], seen: Set[str]) -> Iterator[ast.AST]:
    """The parts of a path expression that the builder writes itself."""
    if isinstance(expr, (ast.List, ast.Tuple, ast.ListComp, ast.BinOp)):
        yield expr
    elif isinstance(expr, ast.Name) and expr.id not in seen:
        seen.add(expr.id)
        for value in assigned.get(expr.id, []):
            yield from _written(value, assigned, seen)
    elif isinstance(expr, ast.IfExp):
        yield from _written(expr.body, assigned, seen)
        yield from _written(expr.orelse, assigned, seen)
    elif isinstance(expr, ast.BoolOp):
        for value in expr.values:
            yield from _written(value, assigned, seen)
    elif isinstance(expr, (ast.Subscript, ast.Starred, ast.NamedExpr)):
        yield from _written(expr.value, assigned, seen)
    elif isinstance(expr, ast.Call) and isinstance(expr.func, ast.Name) and expr.func.id in {"list", "tuple"}:
        for arg in expr.args:
            yield from _written(arg, assigned, seen)


def _assignments(function: Function) -> Dict[str, List[ast.AST]]:
    """What each local name is given; growing a list in place counts as a written part."""
    found: Dict[str, List[ast.AST]] = {}
    for node in ast.walk(function):
        if isinstance(node, ast.Assign):
            for target in node.targets:
                if isinstance(target, ast.Name):
                    found.setdefault(target.id, []).append(node.value)
        elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name) and node.value:
            found.setdefault(node.target.id, []).append(node.value)
        elif isinstance(node, ast.AugAssign) and isinstance(node.target, ast.Name):
            grown = ast.BinOp(node.target, node.op, node.value)
            found.setdefault(node.target.id, []).append(ast.copy_location(grown, node))
        elif (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and node.func.attr in GROW
            and isinstance(node.func.value, ast.Name)
        ):
            grown = ast.List(node.args, ast.Load())
            found.setdefault(node.func.value.id, []).append(ast.copy_location(grown, node))
    return found


def written_paths(source: str) -> List[Tuple[int, str]]:
    """Line and text of every path part a builder source writes itself."""
    hits: Set[Tuple[int, str]] = set()
    for function in ast.walk(ast.parse(source)):
        if not isinstance(function, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        assigned = _assignments(function)
        for node in ast.walk(function):
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr in QUEUE:
                for arg in [*node.args, *(keyword.value for keyword in node.keywords)]:
                    for part in _written(arg, assigned, set()):
                        hits.add((getattr(part, "lineno"), ast.unparse(part)))
    return sorted(hits)


def _queue_calls(source: str) -> int:
    return sum(
        isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr in QUEUE
        for node in ast.walk(ast.parse(source))
    )


def test_no_builder_writes_a_path_itself():
    files = sorted(BUILDERS.rglob("*.py"))
    assert sum(_queue_calls(path.read_text()) for path in files) > 1000
    assert {
        str(path.relative_to(BUILDERS)): hits for path in files if (hits := written_paths(path.read_text()))
    } == {}


@pytest.mark.parametrize("body", [
    "return self.add_delete(self.m.base() + ['leaf'])",
    "return self.add_set(self.m.base() + [value])",
    "return self.add_set(['service', 'ssh'])",
    "return self.add_set([*self.m.base(), 'leaf'])",
    "return self.add_set(path=self.m.base() + ['leaf'])",
    "path = self.m.base() + ['leaf']\n    return self.add_set(path)",
    "path: list = ['service']\n    return self.add_set(path)",
    "path = self.m.base()\n    path += ['leaf']\n    return self.add_set(path)",
    "path = self.m.base()\n    path.append('leaf')\n    return self.add_set(path)",
    "path = self.m.base()\n    path.extend(['leaf'])\n    return self.add_set(path)",
    "base = ['service']\n    path = base if value else self.m.base()\n    return self.add_set(path)",
    "return self.add_set(list(self.m.base() + ['leaf']))",
    "return self.add_delete((self.m.base() + ['leaf', value])[:-1])",
])
def test_a_path_the_builder_writes_is_reported(body):
    assert written_paths(f"def op(self, value):\n    {body}\n")


@pytest.mark.parametrize("body", [
    "return self.add_set(self.m.leaf(value))",
    "return self.add_set(self._versioned_path('timeout', 'get_timeout', ['tcp', 'close'], value))",
    "return self.add_delete(self.m.leaf(value)[:-1])",
    "path = self.m.leaf(value)\n    return self.add_set(path)",
    "names = ['a'] + [value]\n    return self.add_set(self.m.leaf(names))",
    "for path in self.m.rule_paths(value):\n        self.add_set(path)",
])
def test_a_mapper_path_is_not_reported(body):
    assert written_paths(f"def op(self, value):\n    {body}\n") == []
