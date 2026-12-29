"""One walk over every interface node of the ``interfaces`` tree."""

from typing import Any, Dict, Iterator, NamedTuple, Optional, Tuple

_VLAN_TAGS = ("vif", "vif-s", "vif-c")


class InterfaceNode(NamedTuple):
    """One interface or sub-interface: its kernel name, its config path and its node."""

    name: str
    path: Tuple[str, ...]
    node: Dict[str, Any]

    @property
    def kind(self) -> str:
        """The interface type it is configured under (``ethernet``), for a sub-interface its parent's."""
        return self.path[1]

    @property
    def vlan_tag(self) -> Optional[str]:
        """``vif``, ``vif-s`` or ``vif-c`` for a sub-interface, None for an interface."""
        return self.path[-2] if len(self.path) > 3 else None


def interface_nodes(interfaces: Any) -> Iterator[InterfaceNode]:
    """Each interface and sub-interface: its kernel name, its config path and its node.

    ``interfaces`` is the ``interfaces`` node of the config. Sub-interfaces
    are named as the kernel names them (``<if>.<vif>``, ``<if>.<vif-s>``,
    ``<if>.<vif-s>.<vif-c>``); the path starts at ``interfaces``. A node that
    is not a dict is an interface with no settings: its node is empty.
    """

    def visit(name: str, path: Tuple[str, ...], node: Any) -> Iterator[InterfaceNode]:
        found = InterfaceNode(name, path, node if isinstance(node, dict) else {})
        yield found
        for key in _VLAN_TAGS:
            children = found.node.get(key)
            if isinstance(children, dict):
                for child, child_node in children.items():
                    yield from visit(f"{name}.{child}", (*path, key, child), child_node)

    if isinstance(interfaces, dict):
        for kind, entries in interfaces.items():
            if isinstance(entries, dict):
                for name, node in entries.items():
                    yield from visit(name, ("interfaces", kind, name), node)
