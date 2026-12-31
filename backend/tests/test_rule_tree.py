"""The rules of a ``rule`` node (``vyos_mappers.rule_tree``): the shared reader, moves and walk, and their project lock.

``numbered_trees`` reads the rules, keyed by the text the router stores;
``reorder_moves`` says which rule gets which number when a request lists the
whole order, ``renumbered_rules`` which rules to delete and set again when it
lists the numbers that change.

A rule reorder renumbers by delete and set: each rule that moves is recreated
from the config subtree the device holds. One function turns that subtree into
set paths.

1. ``tree_set_paths`` keeps every leaf: a value, each value of a ``multi:``
   leaf, a leaf without a value and an empty node.
2. Every mapper method that hands out those paths (a name ending in
   ``rule_tree_paths``) only returns ``tree_set_paths`` of a path built from
   its rule number and of the subtree it was given.
3. No other backend function walks a config subtree into paths.
4. No other backend function reads the rules of a ``rule`` node.

The tests enumerate the project; the hand-kept lists are ``EXEMPT`` and
``OTHER_READERS`` (each row with its reason) and ``NOT_READS``.

Limits of the scan of the walk: one function is read at a time. A copy is a function that
tests a value with ``isinstance(..., dict)`` and extends a path with a
stringified part (``path + [str(key)]`` or ``[*path, str(key)]``); a walk
that never calls ``str`` on the part it appends, or that is split over two
functions so that neither holds both, is not seen.

Limits of the scan of the readers: it goes by the word ``"rule"`` where the
node is read. A function that is handed the node, or a path to it, and does
not rekey it is not seen.
"""

import ast
import functools
from typing import Dict, List, Set, Tuple

import pytest

from tests.backend_sources import backend_trees
from vyos_mappers.rule_tree import numbered_trees, renumbered_rules, reorder_moves, tree_set_paths

SHARED = "vyos_mappers/rule_tree.py"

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
# The reader and the moves
# =============================================================================


def test_rules_are_keyed_as_stored_and_run_by_number():
    # Both labs keep ``010`` as its own rule beside ``10``.
    node = {"100": {"action": "deny"}, 20: {}, "010": {"action": "permit"}, "9": None, "10": {}}
    trees = numbered_trees(node)
    assert list(trees) == ["9", "010", "10", "20", "100"]
    assert trees["010"] is node["010"]
    assert trees["9"] is None


def test_a_key_that_is_no_number_is_no_rule():
    # U+00B2 is a digit for ``isdigit`` and U+0663 a decimal; ``int`` refuses the first one.
    assert numbered_trees({"x": {}, "": {}, "-1": {}, "1.5": {}, "\u00b2": {}, "\u0663": {}, "7": {}}) == {"7": {}}


@pytest.mark.parametrize("node", [None, {}, "10", ["10"], 10])
def test_a_node_without_rules_has_none(node):
    assert numbered_trees(node) == {}


def test_a_moved_rule_takes_the_number_of_its_new_place():
    rules = {"100": {}, "010": {}, "20": {}}
    assert reorder_moves(rules, ["20", "010", "100"]) == [("20", "010"), ("010", "20")]
    assert reorder_moves(rules, ["010", "20", "100"]) == []


def test_two_spellings_of_one_number_are_two_rules():
    assert reorder_moves(["10", "010"], ["10", "010"]) == [("10", "010"), ("010", "10")]


@pytest.mark.parametrize("order", [[], ["10"], ["10", "20", "30"], ["10", "10"], ["010", "20"], ["10", "20", "20"]])
def test_an_order_that_is_not_every_rule_once_is_refused(order):
    with pytest.raises(ValueError, match="^The new order must list every configured rule number exactly once$"):
        reorder_moves(["10", "20"], order)


TREES = {"010": {"action": "accept"}, "10": {"action": "drop"}, "20": {}, "30": {"log": {}}}


def test_renumbered_rules_carry_the_subtree_the_router_holds():
    deleted, recreated = renumbered_rules(TREES, [("10", "20"), ("20", "10"), ("30", None), ("010", "010")], "chain X")
    assert deleted == ["10", "20", "30"]
    assert recreated == [("20", TREES["10"]), ("10", TREES["20"])]
    assert recreated[0][1] is TREES["10"]


def test_a_rule_that_keeps_its_number_is_neither_deleted_nor_set():
    assert renumbered_rules(TREES, [("10", "10"), ("010", "010")], "chain X") == ([], [])


@pytest.mark.parametrize("moves, message", [
    ([("40", "50")], "chain X has no rule 40"),
    ([("40", None)], "chain X has no rule 40"),
    ([("40", "40")], "chain X has no rule 40"),
    ([("020", "50")], "chain X has no rule 020"),
    ([("10", "20")], "chain X already has a rule 20"),
    ([("10", "20"), ("20", "20")], "chain X already has a rule 20"),
])
def test_a_move_the_rules_do_not_allow_is_refused(moves, message):
    with pytest.raises(ValueError, match=f"^{message}$"):
        renumbered_rules(TREES, moves, "chain X")


# file -> function -> why it reads a ``rule`` node by itself. None of them reads a rule's number.
OTHER_READERS: Dict[str, Dict[str, str]] = {
    "router_setup_firewall.py": {"own_firewall": "counts the rules"},
    "vyos_mappers/interfaces/vpp_config_parse.py": {"_feature_interfaces": "the interfaces the NAT44 exclude rules name"},
}

# Calls that take the word "rule" and read no config: a check of one number, and a path under a list.
NOT_READS = ("stored_number", "_stored_number", "_path")


def _is_rule(node: ast.AST) -> bool:
    return isinstance(node, ast.Constant) and node.value == "rule"


def _name(node: ast.AST) -> str:
    return node.id if isinstance(node, ast.Name) else node.attr if isinstance(node, ast.Attribute) else ""


def _ends_in_rule(node: ast.AST) -> bool:
    """A path ``[..., "rule"]``, on its own or added to another."""
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
        node = node.right
    return isinstance(node, (ast.List, ast.Tuple)) and bool(node.elts) and _is_rule(node.elts[-1])


def _reads_rules(node: ast.AST) -> bool:
    """``<x>["rule"]``, or a call that is given ``"rule"`` or a path that ends in it."""
    if isinstance(node, ast.Subscript):
        return _is_rule(node.slice) and _name(node.value) != "RANGES"
    if not isinstance(node, ast.Call) or _name(node.func) in NOT_READS:
        return False
    return any(_is_rule(arg) or _ends_in_rule(arg) for arg in [*node.args, *(word.value for word in node.keywords)])


def _rekeys(node: ast.AST) -> bool:
    """``{int(number): tree for number, tree in <x>.items()}``, or every child of a node under ``str(number)``."""
    if not isinstance(node, ast.DictComp) or not isinstance(node.key, ast.Call) or len(node.key.args) != 1:
        return False
    loop = node.generators[0]
    return (
        (_name(node.key.func) == "int" or (_name(node.key.func) == "str" and not loop.ifs))
        and isinstance(loop.iter, ast.Call)
        and _name(loop.iter.func) == "items"
        and isinstance(loop.target, ast.Tuple)
        and _name(node.key.args[0]) == _name(loop.target.elts[0]) != ""
    )


def _own_readers(module: ast.Module) -> Set[str]:
    """Functions that read a ``rule`` node without handing it straight to ``numbered_trees``, and names for "rule"."""
    found: Set[str] = {
        ast.unparse(target)
        for node in ast.walk(module) if isinstance(node, (ast.Assign, ast.AnnAssign)) and node.value and _is_rule(node.value)
        for target in (node.targets if isinstance(node, ast.Assign) else [node.target])
    }
    for function in ast.walk(module):
        if not isinstance(function, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        shared = {
            id(node.args[0]) for node in ast.walk(function)
            if isinstance(node, ast.Call) and _is_call_of(node, "numbered_trees") and node.args
        }
        if any((_reads_rules(node) and id(node) not in shared) or _rekeys(node) for node in ast.walk(function)):
            found.add(function.name)
    return found


@pytest.mark.parametrize("body", [
    # The eight copies this replaced, in their four spellings.
    'rules = _dict(_dict(family[name]).get("rule"))\n    return {int(number): tree for number, tree in rules.items() if str(number).isdigit()}',
    'return {int(number): tree for number, tree in _dict(_dict(raw).get("rule")).items() if str(number).isdecimal()}',
    'for key in table_path(table, af):\n        node = node.get(key)\n    return {str(number): subtree for number, subtree in node.items()}',
    'return [(family, int(n), r) for n, r in sorted(_entries(_node(raw, family), "rule").items(), key=lambda x: int(x[0]))]',
    # Other ways to the same node.
    'return x["rule"]',
    'return x.get("rule", {})',
    'return x.pop("rule", {})',
    'return self._entries(x, "rule")',
    'return _entries(x, "rule", {})',
    'return _section(x, "rule")',
    'return _node_at(x, ["policy", "route", name, "rule"])',
    'return _node_at(x, base + ["rule"])',
    'return _entries(x, name="rule")',
    'return _parse_rules(x.get("rule") or {})',
    'return numbered_trees(_dict(x.get("rule")))',
])
def test_the_scan_sees_a_private_reader(body):
    assert _own_readers(ast.parse(f"def f(x):\n    {body}\n")) == {"f"}


@pytest.mark.parametrize("name", ["RULE", "RULE: str"])
def test_the_scan_sees_another_name_for_the_node(name):
    assert _own_readers(ast.parse(f'{name} = "rule"\n\ndef f(x):\n    return x.get(RULE)\n')) == {"RULE"}


@pytest.mark.parametrize("body", [
    'numbered_trees(x.get("rule"))', 'numbered_trees(_entries(x, "rule"))', 'x.get("rules")', 'stored_number("rule", x, RANGES["rule"])',
    'self._path(name, "rule", rule)', '["policy", "route", name, "rule", rule]', '{int(old): int(new) for old, new in moves}',
    '{str(kind): name for kind, name in x.items() if name}',
])
def test_the_scan_leaves_other_code_alone(body):
    assert _own_readers(ast.parse(f"def f(x):\n    return {body}\n")) == set()


def test_no_other_function_reads_the_rules_of_a_config():
    found = {file: names for file, module in _project() if file != SHARED and (names := _own_readers(module))}
    assert found == {file: set(functions) for file, functions in OTHER_READERS.items()}


# =============================================================================
# 2 and 3. The project
# =============================================================================


@functools.cache
def _project() -> Tuple[Tuple[str, ast.Module], ...]:
    return tuple(backend_trees())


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
def rule_path(self, table, af, rule_number):
    return self.table_path(table, af) + [str(rule_number)]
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
    # local route, the firewall families, the bridge firewall, NAT, NAT64,
    # NAT66 and system conntrack.
    assert len(methods) >= 12
    for file, function in methods:
        assert file.startswith("vyos_mappers/"), f"{file}:{function.name}: the paths of a rule come from its mapper"
        assert _shared_walk_problem(function) == "", f"{file}:{function.name}"
