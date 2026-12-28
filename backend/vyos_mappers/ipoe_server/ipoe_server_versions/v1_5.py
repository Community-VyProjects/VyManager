"""VyOS 1.5 IPoE server mapper.

``service ipoe-server idle-timeout`` and ``interface <x> vlan-mon`` exist only
on 1.5. Path methods do not re-check the node: the builder already called
``require_node``.
"""

from typing import Dict, List

from ..ipoe_server import BASE, IPoEServerMapper

# Lab validators of the 1.5-only leaves.
RANGES_V1_5: Dict[str, Dict[str, float]] = {
    "idle_timeout": {"min": 0, "max": 86400},
}


class IPoEServerMapperV1_5(IPoEServerMapper):
    """VyOS 1.5 IPoE server mapper with idle-timeout and vlan-mon."""

    def ranges(self) -> Dict[str, Dict[str, float]]:
        return {
            **super().ranges(),
            **{key: dict(bounds) for key, bounds in RANGES_V1_5.items()},
        }

    def get_idle_timeout(self, value: str) -> List[str]:
        return BASE + ["idle-timeout", value]

    def get_idle_timeout_delete(self) -> List[str]:
        return BASE + ["idle-timeout"]

    def get_interface_vlan_mon(self, iface: str) -> List[str]:
        return BASE + ["interface", iface, "vlan-mon"]
