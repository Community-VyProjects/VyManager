"""VyOS 1.5 LLDP mapper.

``interface <name> mode`` exists only on 1.5 (1.4 has ``disable`` instead).
Path methods do not re-check the node: the builder already called
``require_node``.
"""

from typing import Dict, List

from ..lldp import BASE, LLDPMapper

# `allowed:` on the 1.5 lab; rx-tx is the default.
MODE_VALUES = ["rx-tx", "rx", "tx", "disable"]


class LLDPMapperV1_5(LLDPMapper):
    """VyOS 1.5 LLDP mapper with the 1.5-only ``mode`` leaf."""

    def mode_values(self) -> List[str]:
        return list(MODE_VALUES)

    def defaults(self) -> Dict[str, str]:
        return {**super().defaults(), "mode": "rx-tx"}

    def get_interface_mode(self, name: str, mode: str) -> List[str]:
        return BASE + ["interface", name, "mode", mode]

    def get_interface_mode_delete(self, name: str) -> List[str]:
        return BASE + ["interface", name, "mode"]
