"""One walk over every interface node of the ``interfaces`` tree."""

from typing import Any, Dict, Iterator, Tuple

_VLAN_TAGS = ("vif", "vif-s", "vif-c")


def interface_nodes(interfaces: Any) -> Iterator[Tuple[str, Tuple[str, ...], Dict[str, Any]]]:
    """Each interface and sub-interface: its kernel name, its config path and its node.

    ``interfaces`` is the ``interfaces`` node of the config. Sub-interfaces
    are named as the kernel names them (``<if>.<vif>``, ``<if>.<vif-s>``,
    ``<if>.<vif-s>.<vif-c>``); the path starts at ``interfaces``. A node that
    is not a dict is skipped with everything below it.
    """

    def visit(name: str, path: Tuple[str, ...], node: Any) -> Iterator[Tuple[str, Tuple[str, ...], Dict[str, Any]]]:
        if not isinstance(node, dict):
            return
        yield name, path, node
        for key in _VLAN_TAGS:
            children = node.get(key)
            if isinstance(children, dict):
                for child, child_node in children.items():
                    yield from visit(f"{name}.{child}", (*path, key, child), child_node)

    if isinstance(interfaces, dict):
        for kind, entries in interfaces.items():
            if isinstance(entries, dict):
                for name, node in entries.items():
                    yield from visit(name, ("interfaces", kind, name), node)
