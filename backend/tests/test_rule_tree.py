"""The shared reorder walk (``vyos_mappers.rule_tree.tree_set_paths``) and its project lock.

A rule reorder renumbers by delete and set: each rule that moves is recreated
from the config subtree the device holds. One function turns that subtree into
set paths.

1. ``tree_set_paths`` keeps every leaf: a value, each value of a ``multi:``
   leaf, a leaf without a value and an empty node.
2. Every mapper method that hands out those paths (a name ending in
   ``rule_tree_paths``) only calls ``tree_set_paths`` on a rule path of its own.
3. No other backend function walks a config subtree into paths.

The tests enumerate the project; the only hand-kept list is ``EXEMPT`` (each
row with its reason).

Limits of the scan: one function is read at a time. A copy is a function that
tests a value with ``isinstance(..., dict)`` and extends a path with a
stringified part (``path + [str(key)]``); a walk that never calls ``str`` on
the part it appends, or that is split over two functions so that neither holds
both, is not seen.
"""

import ast
import functools
from pathlib import Path
from typing import Dict, Iterator, List, Set, Tuple

import pytest

from vyos_mappers.rule_tree import tree_set_paths

BACKEND = Path(__file__).resolve().parents[1]
SHARED = "vyos_mappers/rule_tree.py"
SKIPPED_DIRECTORIES = ("tests", "venv", ".venv", "node_modules")

# file -> function -> why it is not a copy of the reorder walk. They compare two
# whole configs (a diff or its undo); none recreates a rule under a new number.
EXEMPT: Dict[str, Dict[str, str]] = {
    "config_candidate/net.py": {
        "entry": "writes the lines of the pending-changes diff view, not set paths",
        "compare": "writes the lines of the pending-changes diff view, not set paths",
    },
    "config_candidate/restore.py": {
        "_set_all": "set operations of a config-to-config restore; a leaf or a multi leaf may be the root",
        "operations_between": "the delete and set operations between two whole configs",
    },
    "routers/config/config.py": {
        "_expand_set_ops": "set operations that undo a saved-config diff value (#1738)",
        "_expand_delete_ops": "delete operations that undo a saved-config diff value",
    },
}

BASE = ["policy", "route-map", "RM", "rule", "10"]


# =============================================================================
# 1. The walk
# =============================================================================


def test_every_leaf_of_a_subtree_is_one_set_path():
    tree = {
        "action": "permit",
        "match": {"ip": {"address": {"prefix-list": "PL"}}, "rpki": "valid"},
        "set": {"community": {"add": ["65000:1", "65000:2"]}, "as-path": {"exclude": "all"}},
        "source": {"any": {}, "exact-match": {}},
        "on-match": {},
        "metric": 5,
    }
    assert tree_set_paths(BASE, tree) == [
        BASE,
        BASE + ["action", "permit"],
        BASE + ["match", "ip", "address", "prefix-list", "PL"],
        BASE + ["match", "rpki", "valid"],
        BASE + ["set", "community", "add", "65000:1"],
        BASE + ["set", "community", "add", "65000:2"],
        BASE + ["set", "as-path", "exclude", "all"],
        BASE + ["source", "any"],
        BASE + ["source", "exact-match"],
        BASE + ["on-match"],
        BASE + ["metric", "5"],
    ]


@pytest.mark.parametrize("tree", [{}, None, "permit", ["a"], 5])
def test_a_rule_with_nothing_below_it_is_its_own_node(tree):
    assert tree_set_paths(BASE, tree) == [BASE]


def test_the_base_path_is_not_changed():
    base = list(BASE)
    paths = tree_set_paths(base, {"action": "deny", "source": {"any": {}}})
    assert base == BASE
    assert all(path[: len(BASE)] == BASE for path in paths)
    assert all(isinstance(part, str) for path in paths for part in path)


# =============================================================================
# 2 and 3. The project
# =============================================================================


def _sources() -> Iterator[Tuple[str, ast.Module]]:
    for path in sorted(BACKEND.rglob("*.py")):
        relative = path.relative_to(BACKEND)
        if relative.parts[0] in SKIPPED_DIRECTORIES:
            continue
        yield relative.as_posix(), ast.parse(path.read_text(encoding="utf-8"))


@functools.cache
def _project() -> Tuple[Tuple[str, ast.Module], ...]:
    return tuple(_sources())


def _is_call_of(node: ast.AST, name: str) -> bool:
    return isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == name


def _tests_for_a_dict(node: ast.AST) -> bool:
    return (
        _is_call_of(node, "isinstance")
        and isinstance(node, ast.Call)
        and len(node.args) == 2
        and any(isinstance(kind, ast.Name) and kind.id in ("dict", "Mapping") for kind in ast.walk(node.args[1]))
    )


def _extends_a_path(node: ast.AST) -> bool:
    """``path + [str(part)]``, in either order and with other parts beside it."""
    if not (isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add)):
        return False
    return any(
        isinstance(side, (ast.List, ast.Tuple)) and any(_is_call_of(part, "str") for part in side.elts)
        for side in (node.left, node.right)
    )


def _walks(module: ast.Module) -> Set[str]:
    """Names of the functions of ``module`` that walk a config subtree into paths."""
    found: Set[str] = set()
    for function in ast.walk(module):
        if not isinstance(function, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        nodes = list(ast.walk(function))
        if any(_tests_for_a_dict(node) for node in nodes) and any(_extends_a_path(node) for node in nodes):
            found.add(function.name)
    return found


def _walks_of(source: str) -> Set[str]:
    return _walks(ast.parse(source))


# The copies the project held, one per form, and code that is not one.
COPIES: Dict[str, str] = {
    "nested walk under a base": '''
def rule_tree_paths(self, name, rule, tree):
    paths = []

    def walk(prefix, node):
        if isinstance(node, dict):
            if not node and prefix:
                paths.append(prefix)
            for key, child in node.items():
                walk(prefix + [str(key)], child)
        elif isinstance(node, list):
            for item in node:
                paths.append(prefix + [str(item)])
        elif node is not None:
            paths.append(prefix + [str(node)])

    base = self.get_rule_path(name, rule)
    walk([], tree if isinstance(tree, dict) else {})
    return [base] + [base + path for path in paths]
''',
    "value leaves and flags only": '''
def rule_tree_paths(self, list_type, name, rule, tree):
    base = self.get_rule_path(list_type, name, rule)
    paths = [base]

    def walk(prefix, node):
        for key, value in node.items():
            path = prefix + [str(key)]
            if isinstance(value, dict):
                if value:
                    walk(path, value)
                else:
                    paths.append(path)
            elif isinstance(value, (str, int)) and not isinstance(value, bool):
                paths.append(path + [str(value)])

    walk(base, tree if isinstance(tree, dict) else {})
    return paths
''',
    "one level": '''
def rule_tree_paths(self, name, rule, tree):
    base = self.get_rule_path(name, rule)
    node = tree if isinstance(tree, dict) else {}
    paths = [base]
    for leaf, value in node.items():
        if isinstance(value, (str, int)) and not isinstance(value, bool):
            paths.append(base + [str(leaf), str(value)])
    return paths
''',
    "recursive function in a builder module": '''
def _set_paths(prefix, node):
    if node is None or node == {}:
        return [prefix]
    if isinstance(node, dict):
        return [path for key, child in node.items() for path in _set_paths(prefix + [str(key)], child)]
    if isinstance(node, list):
        return [prefix + [str(item)] for item in node]
    return [prefix + [str(node)]]
''',
    "part first and a Mapping test": '''
def paths_below(tree):
    if isinstance(tree, Mapping):
        return [[str(key)] + rest for key, child in tree.items() for rest in paths_below(child)]
    return [[]]
''',
}
NOT_COPIES: Dict[str, str] = {
    "a mapper method that calls the shared walk": '''
def rule_tree_paths(self, name, rule, tree):
    return tree_set_paths(self.get_rule_path(name, rule), tree)
''',
    "a path method": '''
def conntrack_rule_path(self, table, af, rule_number):
    return self.conntrack_rule_table_path(table, af) + [str(rule_number)]
''',
    "a parse that reads a dict": '''
def rule_trees(full_config, node):
    rules = full_config.get(node) if isinstance(full_config, dict) else {}
    return {int(number): tree for number, tree in rules.items()}
''',
}


@pytest.mark.parametrize("source", COPIES.values(), ids=COPIES.keys())
def test_the_scan_sees_each_form_the_copies_had(source):
    assert _walks_of(source), "a copy of the reorder walk went unseen"


@pytest.mark.parametrize("source", NOT_COPIES.values(), ids=NOT_COPIES.keys())
def test_the_scan_leaves_other_code_alone(source):
    assert _walks_of(source) == set()


def test_no_backend_function_but_the_shared_one_walks_a_subtree_into_paths():
    found = {file: names for file, module in _project() if (names := _walks(module))}
    assert found.pop(SHARED) == {"tree_set_paths", "walk"}
    assert found == {file: set(functions) for file, functions in EXEMPT.items()}


def _tree_path_methods() -> List[Tuple[str, ast.FunctionDef]]:
    return [
        (file, function)
        for file, module in _project()
        for function in ast.walk(module)
        if isinstance(function, ast.FunctionDef)
        and function.name.endswith("rule_tree_paths")
        and file != SHARED
    ]


def test_every_mapper_that_reorders_hands_out_the_shared_walk():
    methods = _tree_path_methods()
    # Policy route, route-map, access-list, prefix-list, the policy lists,
    # local route, the firewall families and system conntrack.
    assert len(methods) >= 8
    for file, function in methods:
        where = f"{file}:{function.name}"
        assert file.startswith("vyos_mappers/"), f"{where}: the paths of a rule come from its mapper"
        body = [
            statement
            for statement in function.body
            if not (isinstance(statement, ast.Expr) and isinstance(statement.value, ast.Constant))
        ]
        returned = body[-1].value if body and isinstance(body[-1], ast.Return) else None
        assert _is_call_of(returned, "tree_set_paths") if returned is not None else False, (
            f"{where}: must return tree_set_paths(<rule path>, tree)"
        )
        assert isinstance(returned, ast.Call) and len(returned.args) == 2 and not returned.keywords, where
        tree = returned.args[1]
        assert isinstance(tree, ast.Name) and tree.id == function.args.args[-1].arg == "tree", (
            f"{where}: the subtree is handed on unchanged"
        )
