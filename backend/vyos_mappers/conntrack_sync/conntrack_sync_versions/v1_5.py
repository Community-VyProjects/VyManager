"""VyOS 1.5 Conntrack-Sync mapper.

``service conntrack-sync purge-timeout`` exists only on 1.5, and 1.5 accepts
IPv6 for the interface peer, listen-address and mcast-group.
"""
from typing import Any, Dict, List

from ..conntrack_sync import BASE, ConntrackSyncMapper

# Lab val_help bounds of the leaf only 1.5 has; seconds.
RANGES_V1_5: Dict[str, Dict[str, int]] = {
    "purge_timeout": {"min": 1, "max": 2147483647},
}


class ConntrackSyncMapperV1_5(ConntrackSyncMapper):
    """VyOS 1.5 conntrack-sync mapper with purge-timeout and IPv6 addresses."""

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {**super().ranges(), **{key: dict(bounds) for key, bounds in RANGES_V1_5.items()}}

    def defaults(self) -> Dict[str, Any]:
        return {**super().defaults(), "purge_timeout": 60}

    def address_families(self) -> List[str]:
        return ["ipv4", "ipv6"]

    def get_purge_timeout(self, timeout: str) -> List[str]:
        return BASE + ["purge-timeout", timeout]

    def get_purge_timeout_delete(self) -> List[str]:
        return BASE + ["purge-timeout"]
