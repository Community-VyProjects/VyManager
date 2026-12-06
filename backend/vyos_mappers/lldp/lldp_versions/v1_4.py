"""VyOS 1.4 LLDP mapper.

``interface <name> disable`` exists only on 1.4 (1.5 has ``mode`` instead).
Path methods do not re-check the node: the builder already called
``require_node``.
"""

from typing import List

from ..lldp import BASE, LLDPMapper


class LLDPMapperV1_4(LLDPMapper):
    """VyOS 1.4 LLDP mapper with the 1.4-only ``disable`` flag."""

    def get_interface_disable(self, name: str) -> List[str]:
        return BASE + ["interface", name, "disable"]
