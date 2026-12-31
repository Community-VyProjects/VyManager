"""The rules below a ``rule`` tag node: read them, and renumber them.

The router keeps a rule number as it was typed: ``rule 010`` is another node
than ``rule 10``, and a delete of ``10`` does not find ``010``. So a rule is
named by its stored text; its number only orders the rules, finds a free
number, and matches a route-map target (``continue 10`` means either).
"""

from typing import Any, Dict, Iterable, List, Sequence, Tuple, Union

# What a rule's path takes: a number VyManager chose, or the text the router keeps.
RuleNumber = Union[int, str]


def _by_number(rule: str) -> Tuple[int, str]:
    return int(rule), rule


def numbered_trees(node: Any) -> Dict[str, Any]:
    """The subtree of each numbered child of a tag node, keyed as stored, lowest number first.

    ``node`` is the ``rule`` node of a config, or another numbered tag node (a
    NAT64 ``pool``). Anything but a dict holds no rules, and a key that is not
    a number is no rule.
    """
    if not isinstance(node, dict):
        return {}
    trees = {str(rule): tree for rule, tree in node.items()}
    # ASCII digits only: ``isdigit`` alone takes every digit of Unicode.
    numbered = [rule for rule in trees if rule.isascii() and rule.isdigit()]
    return {rule: trees[rule] for rule in sorted(numbered, key=_by_number)}


def reorder_moves(rules: Iterable[str], order: Sequence[str]) -> List[Tuple[str, str]]:
    """``(old, new)`` of each rule that gets another number when the rules run in ``order``.

    ``rules`` are the numbers the router holds and ``order`` is each of them,
    once. The same numbers are handed out again, lowest first, so the
    numbering scheme stays. ValueError when ``order`` is not exactly the rules.
    """
    numbers = sorted(rules, key=_by_number)
    if sorted(order) != sorted(numbers):
        raise ValueError("The new order must list every configured rule number exactly once")
    return [(old, new) for old, new in zip(order, numbers) if old != new]


def tree_set_paths(base: List[str], tree: Any) -> List[List[str]]:
    """``base`` and one path per leaf value below it (a reorder renumbers by delete and set).

    A ``multi:`` leaf is one path per value and an empty node (``{}``) the
    path itself, so everything the device holds is kept.
    """
    paths = [base]

    def walk(path: List[str], node: Any) -> None:
        if isinstance(node, dict):
            if not node:
                paths.append(path)
            for key, child in node.items():
                walk(path + [str(key)], child)
        elif isinstance(node, list):
            paths.extend(path + [str(item)] for item in node)
        elif node is not None:
            paths.append(path + [str(node)])

    if isinstance(tree, dict) and tree:
        walk(base, tree)
    return paths
