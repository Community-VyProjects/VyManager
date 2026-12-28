"""VyOS 1.5 Traffic Engineering mapper.

``protocols traffic-engineering`` exists only on 1.5. Path methods do not
re-check the node: the builder already called ``require_node``.

Leaves under ``protocols traffic-engineering``:

  admin-group <name>                       tag [-a-zA-Z0-9]+
    bit-position <0-31>                    required, unique per group
  interface <name>                         tag
    admin-group <name>                     multi, a configured admin-group
    max-bandwidth <1-4294967295>
    max-reservable-bandwidth <1-4294967295>
    metric <1-4294967295>
"""

from __future__ import annotations

import re
from typing import Dict, List

from vyos_builders.value_checks import interface_name, padded_number

from ..traffic_engineering import TrafficEngineeringMapper

BASE = ["protocols", "traffic-engineering"]

# Lab node.def regex of an admin-group name. ASCII and \Z so a non-ASCII digit
# or a trailing newline cannot pass.
_GROUP_NAME = re.compile(r"[-a-zA-Z0-9]+\Z", re.ASCII)

# Lab val_help ranges.
RANGES_V1_5: Dict[str, Dict[str, int]] = {
    "bit_position": {"min": 0, "max": 31},
    "max_bandwidth": {"min": 1, "max": 4294967295},
    "max_reservable_bandwidth": {"min": 1, "max": 4294967295},
    "metric": {"min": 1, "max": 4294967295},
}


class TrafficEngineeringMapperV1_5(TrafficEngineeringMapper):
    """Traffic Engineering mapper for VyOS 1.5 and rolling."""

    # ------------------------------------------------------------------
    # Value ranges
    # ------------------------------------------------------------------

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {**super().ranges(), **{key: dict(bounds) for key, bounds in RANGES_V1_5.items()}}

    # ------------------------------------------------------------------
    # Whole tree
    # ------------------------------------------------------------------

    def get_te_delete(self) -> List[str]:
        return list(BASE)

    # ------------------------------------------------------------------
    # Admin groups
    # ------------------------------------------------------------------

    def get_admin_group(self, name: str) -> List[str]:
        return BASE + ["admin-group", self._group_name(name)]

    def get_admin_group_delete(self, name: str) -> List[str]:
        return self.get_admin_group(name)

    def get_admin_group_bit_position(self, name: str, bit: str) -> List[str]:
        return self.get_admin_group(name) + [
            "bit-position",
            padded_number("Bit position", bit, RANGES_V1_5["bit_position"]),
        ]

    def get_admin_group_bit_position_delete(self, name: str) -> List[str]:
        return self.get_admin_group(name) + ["bit-position"]

    # ------------------------------------------------------------------
    # Interfaces
    # ------------------------------------------------------------------

    def get_interface(self, iface: str) -> List[str]:
        return BASE + ["interface", interface_name("interface", iface)]

    def get_interface_delete(self, iface: str) -> List[str]:
        return self.get_interface(iface)

    def get_interface_admin_group(self, iface: str, group: str) -> List[str]:
        return self.get_interface(iface) + ["admin-group", self._group_name(group)]

    def get_interface_admin_group_delete(self, iface: str, group: str) -> List[str]:
        return self.get_interface_admin_group(iface, group)

    def get_interface_max_bandwidth(self, iface: str, value: str) -> List[str]:
        return self.get_interface(iface) + [
            "max-bandwidth",
            padded_number("Max bandwidth", value, RANGES_V1_5["max_bandwidth"]),
        ]

    def get_interface_max_bandwidth_delete(self, iface: str) -> List[str]:
        return self.get_interface(iface) + ["max-bandwidth"]

    def get_interface_max_reservable_bandwidth(self, iface: str, value: str) -> List[str]:
        return self.get_interface(iface) + [
            "max-reservable-bandwidth",
            padded_number("Max reservable bandwidth", value, RANGES_V1_5["max_reservable_bandwidth"]),
        ]

    def get_interface_max_reservable_bandwidth_delete(self, iface: str) -> List[str]:
        return self.get_interface(iface) + ["max-reservable-bandwidth"]

    def get_interface_metric(self, iface: str, value: str) -> List[str]:
        return self.get_interface(iface) + ["metric", padded_number("Metric", value, RANGES_V1_5["metric"])]

    def get_interface_metric_delete(self, iface: str) -> List[str]:
        return self.get_interface(iface) + ["metric"]

    # ------------------------------------------------------------------
    # Value checks
    # ------------------------------------------------------------------

    @staticmethod
    def _group_name(name: str) -> str:
        if not _GROUP_NAME.match(name):
            raise ValueError("Admin group names must be letters, digits, and hyphens")
        return name
