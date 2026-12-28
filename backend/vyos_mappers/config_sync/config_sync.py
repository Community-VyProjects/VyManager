"""Config-Sync Service Command Mapper.

One class holds the commands both VyOS versions have. ``section system
login`` exists only on 1.5; those path methods live on
``config_sync_versions.v1_5.ConfigSyncMapperV1_5``.
"""
from typing import Any, Dict, FrozenSet, List, Tuple

from ..base import BaseFeatureMapper

BASE = ["service", "config-sync"]

# Lab `allowed:` line of mode, the same on 1.4 and 1.5.
MODE_VALUES = ["load", "set"]

# Help-text defaults of the secondary leaves.
PORT_DEFAULT = 443
TIMEOUT_DEFAULT = 60

# `section <name>` nodes both versions have, each with the children that
# narrow it. A section without children syncs the whole tree under it.
SECTIONS: Dict[str, Tuple[str, ...]] = {
    "firewall": (),
    "interfaces": (
        "bonding", "bridge", "dummy", "ethernet", "geneve", "input", "l2tpv3",
        "loopback", "macsec", "openvpn", "pppoe", "pseudo-ethernet", "sstpc",
        "tunnel", "virtual-ethernet", "vti", "vxlan", "wireguard", "wireless", "wwan",
    ),
    "nat": (),
    "nat66": (),
    "pki": (),
    "policy": (),
    "protocols": (
        "babel", "bfd", "bgp", "failover", "igmp-proxy", "isis", "mpls", "nhrp",
        "ospf", "ospfv3", "pim", "pim6", "rip", "ripng", "rpki", "segment-routing", "static",
    ),
    "qos": ("interface", "policy"),
    "service": (
        "console-server", "dhcp-relay", "dhcp-server", "dhcpv6-relay", "dhcpv6-server",
        "dns", "lldp", "mdns", "monitoring", "ndp-proxy", "ntp", "snmp", "tftp-server", "webproxy",
    ),
    "system": (
        "conntrack", "flow-accounting", "option", "sflow", "static-host-mapping", "sysctl", "time-zone",
    ),
    "vpn": (),
    "vrf": (),
}

# Numeric bounds from the lab val_help, the same on 1.4 and 1.5; the timeout is in seconds.
RANGES: Dict[str, Dict[str, int]] = {
    "port": {"min": 1, "max": 65535},
    "timeout": {"min": 1, "max": 3600},
}


class ConfigSyncMapper(BaseFeatureMapper):
    # Version-only CLI node -> every path method under it (on the subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        "system_login": ("get_section_system_login", "get_section_system_login_delete"),
    }

    # ========================================================================
    # Version allowlist
    # ========================================================================

    def versioned_nodes(self) -> FrozenSet[str]:
        """Config-sync nodes only some VyOS versions have.

        A node counts when every path method below it is on this mapper.
        Capabilities and the builder read this set instead of the version
        string.
        """
        return frozenset(
            node
            for node, methods in self._VERSIONED_NODES.items()
            if all(callable(getattr(self, method, None)) for method in methods)
        )

    def require_node(self, node: str) -> None:
        if node not in self.versioned_nodes():
            raise ValueError(f"config-sync {node} is not supported on this device")

    # ========================================================================
    # Value lists
    # ========================================================================

    def mode_values(self) -> List[str]:
        return list(MODE_VALUES)

    def section_tree(self) -> Dict[str, List[str]]:
        """Every `section` node both versions have and the children that narrow it.

        ``system login`` is not listed: it is the versioned ``system_login``
        node, and capabilities add it where the allowlist has it.
        """
        return {name: list(children) for name, children in SECTIONS.items()}

    # ========================================================================
    # Config read
    # ========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_config_sync_config

        return parse_config_sync_config(self, full_config)

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    # ========================================================================
    # Service-level
    # ========================================================================

    def get_config_sync_delete(self) -> List[str]:
        return list(BASE)

    # ========================================================================
    # Mode
    # ========================================================================

    def get_mode(self, value: str) -> List[str]:
        return BASE + ["mode", value]

    def get_mode_delete(self) -> List[str]:
        return BASE + ["mode"]

    # ========================================================================
    # Secondary
    # ========================================================================

    def get_secondary_address(self, address: str) -> List[str]:
        return BASE + ["secondary", "address", address]

    def get_secondary_address_delete(self) -> List[str]:
        return BASE + ["secondary", "address"]

    def get_secondary_key(self, key: str) -> List[str]:
        return BASE + ["secondary", "key", key]

    def get_secondary_key_delete(self) -> List[str]:
        return BASE + ["secondary", "key"]

    def get_secondary_port(self, port: str) -> List[str]:
        return BASE + ["secondary", "port", port]

    def get_secondary_port_delete(self) -> List[str]:
        return BASE + ["secondary", "port"]

    def get_secondary_timeout(self, timeout: str) -> List[str]:
        return BASE + ["secondary", "timeout", timeout]

    def get_secondary_timeout_delete(self) -> List[str]:
        return BASE + ["secondary", "timeout"]

    # ========================================================================
    # Sections
    # ========================================================================

    def get_section(self, section_name: str) -> List[str]:
        if section_name not in SECTIONS:
            raise ValueError(f"Unsupported config-sync section: {section_name}")
        return BASE + ["section", section_name]

    def get_section_sub(self, section_name: str, sub_name: str) -> List[str]:
        if sub_name not in SECTIONS.get(section_name, ()):
            raise ValueError(f"Unsupported config-sync section subtype: {section_name},{sub_name}")
        return BASE + ["section", section_name, sub_name]
