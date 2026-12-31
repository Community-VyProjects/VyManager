"""VyOS 1.5 high-availability mapper.

1.5 adds ``health-check timeout`` under VRRP groups and sync groups and
``vrrp snmp trap``, and takes an IPv6 network address as a virtual address.
"""

from typing import Dict, List

from ..high_availability import BASE, HighAvailabilityMapper

# Bounds of the 1.5-only leaf, and the one 1.5 changed.
RANGES_V1_5: Dict[str, Dict[str, int]] = {
    # `numeric --positive`; the val_help is a u32.
    "health_check_timeout": {"min": 1, "max": 4294967295},
    # 0 disables persistent connections.
    "persistence_timeout": {"min": 0, "max": 86400},
}


class HighAvailabilityMapperV1_5(HighAvailabilityMapper):
    """VyOS 1.5 high-availability mapper."""

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {**super().ranges(), **{key: dict(bounds) for key, bounds in RANGES_V1_5.items()}}

    def address_allows_ipv6_network(self) -> bool:
        return True

    def get_vrrp_group_health_check_timeout_path(self, name: str, value: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "health-check", "timeout", self._number("health-check timeout", "health_check_timeout", value)]

    def get_vrrp_group_health_check_timeout_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "health-check", "timeout"]

    def get_vrrp_sync_group_health_check_timeout_path(self, name: str, value: str) -> List[str]:
        return BASE + ["vrrp", "sync-group", name, "health-check", "timeout", self._number("health-check timeout", "health_check_timeout", value)]

    def get_vrrp_sync_group_health_check_timeout_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "sync-group", name, "health-check", "timeout"]

    def get_vrrp_snmp_trap_path(self) -> List[str]:
        return BASE + ["vrrp", "snmp", "trap"]
