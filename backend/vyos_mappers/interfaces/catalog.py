"""Op-mode show commands behind the interface pickers, counters and diagnostics.

Commands both lab op trees have live on this class. A command only one
version has lives on that version's subclass in ``catalog_versions``.
"""
from typing import Dict, List, Tuple

from vyos_builders.value_checks import interface_name, op_argument

from ..base import VersionedNodeMapper


class InterfaceCatalogMapper(VersionedNodeMapper):
    """Shared mapper for ``show interfaces ...`` on every VyOS version."""

    # Op paths only one version has, keyed by the path below
    # ``show interfaces``, and the path method of each (on the version subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        "kernel json": ("get_kernel_json_show_path",),
    }
    _NODE_LABEL = "show interfaces {node}"

    # ==================== Core ====================

    def versioned_path(self, node: str) -> List[str]:
        """Op path of a version-only command; ``ValueError`` when absent."""
        self.require_node(node)
        return getattr(self, self._VERSIONED_NODES[node][0])()

    def _port(self, interface: str) -> str:
        return op_argument("interface", interface_name("interface", interface))

    # ==================== Shared commands ====================

    def get_summary_show_path(self) -> List[str]:
        """Op path of ``show interfaces``."""
        return ["interfaces"]

    def get_ethernet_offload_show_path(self, interface: str) -> List[str]:
        """Op path of ``show interfaces ethernet <interface> physical offload``: the settings its driver can change."""
        return ["interfaces", "ethernet", self._port(interface), "physical", "offload"]

    def get_counters_show_path(self) -> List[str]:
        """Op path of ``show interfaces counters``."""
        return ["interfaces", "counters"]

    def get_ethernet_show_path(self) -> List[str]:
        """Op path of ``show interfaces ethernet``."""
        return ["interfaces", "ethernet"]

    def get_ethernet_transceiver_show_path(self, interface: str) -> List[str]:
        """Op path of ``show interfaces ethernet <interface> transceiver``."""
        return ["interfaces", "ethernet", self._port(interface), "transceiver"]
