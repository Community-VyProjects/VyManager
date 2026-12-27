"""Set paths that recreate a config subtree (a rule reorder renumbers by delete and set)."""

from typing import Any, List


def tree_set_paths(base: List[str], tree: Any) -> List[List[str]]:
    """``base`` and one path per leaf value below it.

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
