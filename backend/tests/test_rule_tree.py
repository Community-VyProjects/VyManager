"""The shared reorder walk (``vyos_mappers.rule_tree.tree_set_paths``) and its project lock.

A rule reorder renumbers by delete and set: each rule that moves is recreated
from the config subtree the device holds. One function turns that subtree into
set paths.

1. ``tree_set_paths`` keeps every leaf: a value, each value of a ``multi:``
   leaf, a leaf without a value and an empty node.
2. Every mapper method that hands out those paths (a name ending in
   ``rule_tree_paths``) only returns ``tree_set_paths`` of a path built from
   its rule number and of the subtree it was given.
3. No other backend function walks a config subtree into paths.

The tests enumerate the project; the only hand-kept list is ``EXEMPT`` (each
row with its reason).

Limits of the scan: one function is read at a time. A copy is a function that
tests a value with ``isinstance(..., dict)`` and extends a path with a
stringified part (``path + [str(key)]`` or ``[*path, str(key)]``); a walk
that never calls ``str`` on the part it appends, or that is split over two
functions so that neither holds both, is not seen.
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

# file -> function -> why it is not a copy of the reorder walk. None recreates a
# rule under a new number.
EXEMPT: Dict[str, Dict[str, str]] = {
    "config_candidate/masking.py": {
        "masked_node": "returns a config tree with its secrets hidden, not set paths",
    },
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


def test_a_null_below_a_rule_is_no_path():
    # The router's config JSON holds no null; one is not written as the word "None".
    assert tree_set_paths(BASE, {"action": None, "match": {"rpki": None}, "log": {}}) == [BASE, BASE + ["log"]]


def test_every_part_of_a_path_is_text():
    assert tree_set_paths(BASE, {7: 9, "set": {"tag": [1, 2]}, 3: {}}) == [
        BASE,
        BASE + ["7", "9"],
        BASE + ["set", "tag", "1"],
        BASE + ["set", "tag", "2"],
        BASE + ["3"],
    ]


def test_the_base_path_is_not_changed():
    base = list(BASE)
    paths = tree_set_paths(base, {"action": "deny", "source": {"any": {}}})
    assert base == BASE
    assert [path[: len(BASE)] for path in paths] == [BASE] * 3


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


def _holds_a_text_part(node: ast.AST) -> bool:
    return isinstance(node, (ast.List, ast.Tuple)) and any(_is_call_of(part, "str") for part in node.elts)


def _extends_a_path(node: ast.AST) -> bool:
    """``path + [str(part)]`` in either order, or ``[*path, str(part)]``, with other parts beside it."""
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
        return _holds_a_text_part(node.left) or _holds_a_text_part(node.right)
    return (
        isinstance(node, (ast.List, ast.Tuple))
        and _holds_a_text_part(node)
        and any(isinstance(part, ast.Starred) for part in node.elts)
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


# The four forms the removed copies had, two more spellings of the same walk,
# and code that is not one.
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
    "a starred path": '''
def rule_tree_paths(self, name, rule, tree):
    paths = [self.get_rule_path(name, rule)]

    def walk(path, node):
        if isinstance(node, dict):
            for key, child in node.items():
                walk([*path, str(key)], child)
        else:
            paths.append([*path, str(node)])

    walk(paths[0], tree)
    return paths
''',
}
NOT_COPIES: Dict[str, str] = {
    "a mapper method that calls the shared walk": '''
def rule_tree_paths(self, name, rule, tree):
    return tree_set_paths(self.get_rule_path(name, rule), tree)
''',
    "a path method": '''
def conntrack_rule_path(self, table, af, rule):
    return self.conntrack_rule_table_path(table, af) + [str(rule)]
''',
    "a starred path method": '''
def rule_path(self, chain, rule_number, is_custom):
    return [*self._chain_base(chain, is_custom), "rule", str(rule_number)]
''',
    "a parse that reads a dict": '''
def rule_trees(full_config, node):
    rules = full_config.get(node) if isinstance(full_config, dict) else {}
    return {int(number): tree for number, tree in rules.items()}
''',
}


@pytest.mark.parametrize("source", COPIES.values(), ids=COPIES.keys())
def test_the_scan_sees_each_spelling_of_the_walk(source):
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


def _names(node: ast.AST) -> Set[str]:
    return {name.id for name in ast.walk(node) if isinstance(name, ast.Name)}


def _shared_walk_problem(function: ast.FunctionDef) -> str:
    """Why ``function`` is not ``return tree_set_paths(<its rule's path>, tree)``; empty when it is.

    Before the return it may only name parts of the path (``base = ...``).
    """
    parameters = [argument.arg for argument in function.args.args]
    rules = [name for name in parameters if name in ("rule", "rule_number")]
    if parameters[0] != "self" or parameters[-1] != "tree" or len(rules) != 1:
        return "takes self, one rule number and, last, the subtree"
    body = [
        statement
        for statement in function.body
        if not (isinstance(statement, ast.Expr) and isinstance(statement.value, ast.Constant))
    ]
    if not body or not isinstance(body[-1], ast.Return):
        return "ends in one return"
    named: Dict[str, Set[str]] = {}
    for statement in body[:-1]:
        target = statement.targets[0] if isinstance(statement, ast.Assign) and len(statement.targets) == 1 else None
        if not (isinstance(statement, ast.Assign) and isinstance(target, ast.Name)) or target.id in parameters:
            return "does nothing before the return but name a part of the path"
        used = _names(statement.value)
        named[target.id] = used.union(*(named.get(name, set()) for name in used))
    returned = body[-1].value
    if not (isinstance(returned, ast.Call) and _is_call_of(returned, "tree_set_paths")):
        return "returns tree_set_paths(...)"
    if len(returned.args) != 2 or returned.keywords:
        return "calls tree_set_paths(path, tree)"
    path, tree = returned.args
    if not (isinstance(tree, ast.Name) and tree.id == "tree"):
        return "hands the subtree on unchanged"
    used = _names(path)
    if rules[0] not in used.union(*(named.get(name, set()) for name in used)):
        return "builds the path from its rule number"
    return ""


METHOD = """
def rule_tree_paths(self, list_type, name, rule, tree):
    {body}
"""
SOUND_METHODS: Dict[str, str] = {
    "one return": "return tree_set_paths(self.get_rule_path(list_type, name, rule), tree)",
    "a named base": "base = self.a(rule) if list_type == 'ipv4' else self.b(rule)\n    return tree_set_paths(base, tree)",
    "a base named in two steps": (
        "number = str(rule)\n    base = self._path(name, 'rule', number)\n    return tree_set_paths(base, tree)"
    ),
}
UNSOUND_METHODS: Dict[str, str] = {
    "a private walk": "return [self.get_rule_path(list_type, name, rule)]",
    "a filtered subtree": (
        "tree = {k: v for k, v in tree.items() if k != 'description'}\n"
        "    return tree_set_paths(self.get_rule_path(list_type, name, rule), tree)"
    ),
    "an early return": (
        "if list_type == 'ipv6':\n        return [self.get_rule_path(list_type, name, rule)]\n"
        "    return tree_set_paths(self.get_rule_path(list_type, name, rule), tree)"
    ),
    "another subtree": "return tree_set_paths(self.get_rule_path(list_type, name, rule), dict(tree))",
    "the path of the list": "return tree_set_paths(self.get_access_list_path(list_type, name), tree)",
    "a base that leaves the rule out": (
        "base = self.get_access_list_path(list_type, name)\n    return tree_set_paths(base, tree)"
    ),
    "a third argument": "return tree_set_paths(self.get_rule_path(list_type, name, rule), tree, True)",
}


def _method(body: str) -> ast.FunctionDef:
    function = ast.parse(METHOD.format(body=body)).body[0]
    assert isinstance(function, ast.FunctionDef)
    return function


@pytest.mark.parametrize("body", SOUND_METHODS.values(), ids=SOUND_METHODS.keys())
def test_the_method_check_accepts_the_shared_walk(body):
    assert _shared_walk_problem(_method(body)) == ""


@pytest.mark.parametrize("body", UNSOUND_METHODS.values(), ids=UNSOUND_METHODS.keys())
def test_the_method_check_refuses_anything_else(body):
    assert _shared_walk_problem(_method(body)) != ""


def test_every_mapper_that_reorders_hands_out_the_shared_walk():
    methods = _tree_path_methods()
    # Policy route, route-map, access-list, prefix-list, the policy lists,
    # local route, the firewall families and system conntrack.
    assert len(methods) >= 8
    for file, function in methods:
        assert file.startswith("vyos_mappers/"), f"{file}:{function.name}: the paths of a rule come from its mapper"
        assert _shared_walk_problem(function) == "", f"{file}:{function.name}"
