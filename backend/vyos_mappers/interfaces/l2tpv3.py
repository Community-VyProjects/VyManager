"""
L2TPv3 Interface Command Mapper

Handles L2TPv3 (Layer 2 Tunnel Protocol Version 3) interface commands.
Command paths live here; the config walk is ``l2tpv3_config_parse``.
"""

from typing import FrozenSet, List, Dict, Any, Tuple

from vyos_builders.value_checks import interface_name

from ..base import BaseFeatureMapper
from .ip_ranges import ADJUST_MSS_RANGE, DAD_TRANSMITS_RANGE

# The lab tag regex for `interfaces l2tpv3 <name>` (same on 1.4 and 1.5).
L2TPV3_NAME_PATTERN = r"l2tpeth[0-9]+"

# Numeric bounds from the lab validators (same on 1.4 and 1.5).
RANGES: Dict[str, Dict[str, int]] = {
    "mtu": {"min": 68, "max": 16000},
    "tunnel_id": {"min": 1, "max": 429496729},
    "peer_tunnel_id": {"min": 1, "max": 429496729},
    "session_id": {"min": 1, "max": 429496729},
    "peer_session_id": {"min": 1, "max": 429496729},
    "destination_port": {"min": 1, "max": 65535},
    "source_port": {"min": 1, "max": 65535},
    "adjust_mss": ADJUST_MSS_RANGE,
    "arp_cache_timeout": {"min": 1, "max": 86400},
    "base_reachable_time": {"min": 1, "max": 86400},
    "dup_addr_detect_transmits": DAD_TRANSMITS_RANGE,
}


class L2TPv3InterfaceMapper(BaseFeatureMapper):
    """L2TPv3 interface mapper with all L2TPv3 interface operations."""

    # Version-only node -> every path method under it (on the subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        "ipv6_address_interface_identifier": (
            "get_ipv6_address_interface_identifier",
            "get_ipv6_address_interface_identifier_path",
        ),
    }

    def __init__(self, version: str):
        super().__init__(version)
        self.interface_type = "l2tpv3"

    def versioned_nodes(self) -> FrozenSet[str]:
        """1.5-only l2tpv3 leaves this device has.

        A leaf counts when every path method below it is on this mapper.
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
            raise ValueError(f"l2tpv3 {node} is not supported on this device")

    # ========================================================================
    # Internal helpers
    # ========================================================================

    def _base(self, interface: str) -> List[str]:
        return ["interfaces", self.interface_type, interface_name("interface", interface)]

    # ========================================================================
    # Value lists (lab ``allowed:`` / ``val_help`` values, same on 1.4 and 1.5)
    # ========================================================================

    def encapsulation_values(self) -> List[str]:
        return ["udp", "ip"]

    def source_validation_values(self) -> List[str]:
        return ["strict", "loose", "disable"]

    def ipv6_accept_dad_values(self) -> List[str]:
        return ["0", "1", "2"]

    def default_values(self) -> Dict[str, str]:
        """Lab ``node.def`` defaults (same on 1.4 and 1.5)."""
        return {
            "mtu": "1488",
            "encapsulation": "udp",
            "destination_port": "5000",
            "source_port": "5000",
        }

    def adjust_mss_keywords(self) -> List[str]:
        return ["clamp-mss-to-pmtu"]

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    def address_allows_ipv6_network(self) -> bool:
        """1.4 validates ``address`` as ``ip-host``: an IPv6 address whose host
        bits are all zero below /127 is rejected. The 1.5 subclass accepts it."""
        return False

    # ========================================================================
    # Config Parsing (for READ operations)
    # ========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .l2tpv3_config_parse import parse_config as parse_l2tpv3_config

        return parse_l2tpv3_config(self, full_config)

    # ========================================================================
    # Command Path Methods (for WRITE operations)
    # ========================================================================

    def get_interface(self, interface: str) -> List[str]:
        return self._base(interface)

    def get_description(self, interface: str, description: str) -> List[str]:
        return self._base(interface) + ["description", description]

    def get_description_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["description"]

    def get_address(self, interface: str, address: str) -> List[str]:
        return self._base(interface) + ["address", address]

    def get_address_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["address"]

    def get_mtu(self, interface: str, mtu: str) -> List[str]:
        return self._base(interface) + ["mtu", mtu]

    def get_mtu_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mtu"]

    def get_disable(self, interface: str) -> List[str]:
        return self._base(interface) + ["disable"]

    def get_vrf(self, interface: str, vrf: str) -> List[str]:
        return self._base(interface) + ["vrf", vrf]

    def get_vrf_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["vrf"]

    # --- L2TPv3-specific tunnel settings ---
    def get_remote(self, interface: str, address: str) -> List[str]:
        return self._base(interface) + ["remote", address]

    def get_remote_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["remote"]

    def get_source_address(self, interface: str, address: str) -> List[str]:
        return self._base(interface) + ["source-address", address]

    def get_source_address_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["source-address"]

    def get_tunnel_id(self, interface: str, tid: str) -> List[str]:
        return self._base(interface) + ["tunnel-id", tid]

    def get_tunnel_id_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["tunnel-id"]

    def get_peer_tunnel_id(self, interface: str, tid: str) -> List[str]:
        return self._base(interface) + ["peer-tunnel-id", tid]

    def get_peer_tunnel_id_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["peer-tunnel-id"]

    def get_session_id(self, interface: str, sid: str) -> List[str]:
        return self._base(interface) + ["session-id", sid]

    def get_session_id_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["session-id"]

    def get_peer_session_id(self, interface: str, sid: str) -> List[str]:
        return self._base(interface) + ["peer-session-id", sid]

    def get_peer_session_id_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["peer-session-id"]

    def get_encapsulation(self, interface: str, encap: str) -> List[str]:
        return self._base(interface) + ["encapsulation", encap]

    def get_encapsulation_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["encapsulation"]

    def get_destination_port(self, interface: str, port: str) -> List[str]:
        return self._base(interface) + ["destination-port", port]

    def get_destination_port_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["destination-port"]

    def get_source_port(self, interface: str, port: str) -> List[str]:
        return self._base(interface) + ["source-port", port]

    def get_source_port_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["source-port"]

    # --- IP settings ---
    def get_ip_adjust_mss(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["ip", "adjust-mss", value]

    def get_ip_adjust_mss_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "adjust-mss"]

    def get_ip_arp_cache_timeout(self, interface: str, timeout: str) -> List[str]:
        return self._base(interface) + ["ip", "arp-cache-timeout", timeout]

    def get_ip_arp_cache_timeout_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "arp-cache-timeout"]

    def get_ip_disable_arp_filter(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "disable-arp-filter"]

    def get_ip_disable_forwarding(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "disable-forwarding"]

    def get_ip_enable_arp_accept(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "enable-arp-accept"]

    def get_ip_enable_arp_announce(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "enable-arp-announce"]

    def get_ip_enable_arp_ignore(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "enable-arp-ignore"]

    def get_ip_enable_directed_broadcast(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "enable-directed-broadcast"]

    def get_ip_enable_proxy_arp(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "enable-proxy-arp"]

    def get_ip_proxy_arp_pvlan(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "proxy-arp-pvlan"]

    def get_ip_source_validation(self, interface: str, mode: str) -> List[str]:
        return self._base(interface) + ["ip", "source-validation", mode]

    def get_ip_source_validation_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "source-validation"]

    # --- IPv6 settings ---
    def get_ipv6_accept_dad(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["ipv6", "accept-dad", value]

    def get_ipv6_accept_dad_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "accept-dad"]

    def get_ipv6_address_autoconf(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "autoconf"]

    def get_ipv6_address_eui64(self, interface: str, prefix: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "eui64", prefix]

    def get_ipv6_address_eui64_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "eui64"]

    def get_ipv6_address_no_default_link_local(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "no-default-link-local"]

    def get_ipv6_adjust_mss(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["ipv6", "adjust-mss", value]

    def get_ipv6_adjust_mss_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "adjust-mss"]

    def get_ipv6_base_reachable_time(self, interface: str, time: str) -> List[str]:
        return self._base(interface) + ["ipv6", "base-reachable-time", time]

    def get_ipv6_base_reachable_time_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "base-reachable-time"]

    def get_ipv6_disable_forwarding(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "disable-forwarding"]

    def get_ipv6_dup_addr_detect_transmits(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["ipv6", "dup-addr-detect-transmits", value]

    def get_ipv6_dup_addr_detect_transmits_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "dup-addr-detect-transmits"]

    def get_ipv6_source_validation(self, interface: str, mode: str) -> List[str]:
        return self._base(interface) + ["ipv6", "source-validation", mode]

    def get_ipv6_source_validation_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "source-validation"]

    # --- Mirror ---
    def get_mirror_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mirror"]

    def get_mirror_ingress(self, interface: str, destination: str) -> List[str]:
        return self._base(interface) + ["mirror", "ingress", interface_name("mirror ingress", destination)]

    def get_mirror_ingress_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mirror", "ingress"]

    def get_mirror_egress(self, interface: str, destination: str) -> List[str]:
        return self._base(interface) + ["mirror", "egress", interface_name("mirror egress", destination)]

    def get_mirror_egress_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mirror", "egress"]
