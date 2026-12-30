"""
MACsec Interface Command Mapper

Handles MACsec interface commands for VyOS.
MACsec (Media Access Control Security) provides layer-2 encryption
over Ethernet links using IEEE 802.1AE.
Command paths live here; the config walk is ``macsec_config_parse``.
"""

from typing import Any, Dict, FrozenSet, List, Tuple

from vyos_builders.value_checks import interface_name

from ..base import BaseFeatureMapper
from .ip_ranges import ADJUST_MSS_RANGE, DAD_TRANSMITS_RANGE

# The lab tag regex for `interfaces macsec <name>` (same on 1.4 and 1.5).
MACSEC_NAME_PATTERN = r"macsec[0-9]+"

# Numeric bounds from the lab validators; ``ip_ranges`` bounds the two leaves
# whose top fails only at apply.
RANGES: Dict[str, Dict[str, int]] = {
    "mtu": {"min": 68, "max": 16000},
    "replay_window": {"min": 0, "max": 4294967295},
    "mka_priority": {"min": 0, "max": 255},
    "adjust_mss": ADJUST_MSS_RANGE,
    "arp_cache_timeout": {"min": 1, "max": 86400},
    "base_reachable_time": {"min": 1, "max": 86400},
    "dup_addr_detect_transmits": DAD_TRANSMITS_RANGE,
    "dhcp_default_route_distance": {"min": 1, "max": 255},
    # `numeric --non-negative` with no upper bound; 4294967295 is a chosen maximum,
    # as for pd_interface_address.
    "pd_id": {"min": 0, "max": 4294967295},
    "pd_length": {"min": 32, "max": 64},
    "pd_interface_address": {"min": 0, "max": 4294967295},
    "pd_sla_id": {"min": 0, "max": 65535},
}


class MacsecInterfaceMapper(BaseFeatureMapper):
    """MACsec interface mapper with all MACsec interface operations."""

    # Version-only node -> every path method under it (on the subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        "ipv6_address_interface_identifier": (
            "get_ipv6_address_interface_identifier",
            "get_ipv6_address_interface_identifier_path",
        ),
        "dhcpv6_options_no_request_dns": (
            "get_dhcpv6_options_no_request_dns",
        ),
        "dhcpv6_options_no_request_domain_name": (
            "get_dhcpv6_options_no_request_domain_name",
        ),
    }

    def __init__(self, version: str):
        super().__init__(version)
        self.interface_type = "macsec"

    def versioned_nodes(self) -> FrozenSet[str]:
        """1.5-only macsec leaves this device has.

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
            raise ValueError(f"macsec {node} is not supported on this device")

    # ========================================================================
    # Internal helpers
    # ========================================================================

    def _base(self, interface: str) -> List[str]:
        return ["interfaces", self.interface_type, interface_name("interface", interface)]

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

    def get_disable(self, interface: str) -> List[str]:
        return self._base(interface) + ["disable"]

    def get_mtu(self, interface: str, mtu: str) -> List[str]:
        return self._base(interface) + ["mtu", mtu]

    def get_mtu_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mtu"]

    def get_source_interface(self, interface: str, source: str) -> List[str]:
        return self._base(interface) + ["source-interface", interface_name("source-interface", source)]

    def get_source_interface_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["source-interface"]

    def get_vrf(self, interface: str, vrf: str) -> List[str]:
        return self._base(interface) + ["vrf", vrf]

    def get_vrf_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["vrf"]

    # --- Security ---
    def get_security_cipher(self, interface: str, cipher: str) -> List[str]:
        return self._base(interface) + ["security", "cipher", cipher]

    def get_security_cipher_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "cipher"]

    def get_security_encrypt(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "encrypt"]

    def get_security_replay_window(self, interface: str, window: str) -> List[str]:
        return self._base(interface) + ["security", "replay-window", window]

    def get_security_replay_window_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "replay-window"]

    # --- Security MKA (MACsec Key Agreement) ---
    def get_security_mka_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "mka"]

    def get_security_mka_cak(self, interface: str, cak: str) -> List[str]:
        return self._base(interface) + ["security", "mka", "cak", cak]

    def get_security_mka_cak_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "mka", "cak"]

    def get_security_mka_ckn(self, interface: str, ckn: str) -> List[str]:
        return self._base(interface) + ["security", "mka", "ckn", ckn]

    def get_security_mka_ckn_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "mka", "ckn"]

    def get_security_mka_priority(self, interface: str, priority: str) -> List[str]:
        return self._base(interface) + ["security", "mka", "priority", priority]

    def get_security_mka_priority_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "mka", "priority"]

    # --- Security Static ---
    def get_security_static_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "static"]

    def get_security_static_key(self, interface: str, key: str) -> List[str]:
        return self._base(interface) + ["security", "static", "key", key]

    def get_security_static_key_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "static", "key"]

    def get_security_static_peer(self, interface: str, peer: str) -> List[str]:
        return self._base(interface) + ["security", "static", "peer", peer]

    def get_security_static_peer_disable(self, interface: str, peer: str) -> List[str]:
        return self._base(interface) + ["security", "static", "peer", peer, "disable"]

    def get_security_static_peer_key(self, interface: str, peer: str, key: str) -> List[str]:
        return self._base(interface) + ["security", "static", "peer", peer, "key", key]

    def get_security_static_peer_key_path(self, interface: str, peer: str) -> List[str]:
        return self._base(interface) + ["security", "static", "peer", peer, "key"]

    def get_security_static_peer_mac(self, interface: str, peer: str, mac: str) -> List[str]:
        return self._base(interface) + ["security", "static", "peer", peer, "mac", mac]

    def get_security_static_peer_mac_path(self, interface: str, peer: str) -> List[str]:
        return self._base(interface) + ["security", "static", "peer", peer, "mac"]

    # --- IP settings ---
    def get_ip_adjust_mss(self, interface: str, mss: str) -> List[str]:
        return self._base(interface) + ["ip", "adjust-mss", mss]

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

    def get_ip_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip"]

    # --- IPv6 settings ---
    def get_ipv6_accept_dad(self, interface: str, count: str) -> List[str]:
        return self._base(interface) + ["ipv6", "accept-dad", count]

    def get_ipv6_accept_dad_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "accept-dad"]

    def get_ipv6_address_autoconf(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "autoconf"]

    def get_ipv6_address_eui64(self, interface: str, prefix: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "eui64", prefix]

    def get_ipv6_address_no_default_link_local(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "no-default-link-local"]

    def get_ipv6_adjust_mss(self, interface: str, mss: str) -> List[str]:
        return self._base(interface) + ["ipv6", "adjust-mss", mss]

    def get_ipv6_adjust_mss_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "adjust-mss"]

    def get_ipv6_base_reachable_time(self, interface: str, time: str) -> List[str]:
        return self._base(interface) + ["ipv6", "base-reachable-time", time]

    def get_ipv6_base_reachable_time_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "base-reachable-time"]

    def get_ipv6_disable_forwarding(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "disable-forwarding"]

    def get_ipv6_dup_addr_detect_transmits(self, interface: str, count: str) -> List[str]:
        return self._base(interface) + ["ipv6", "dup-addr-detect-transmits", count]

    def get_ipv6_dup_addr_detect_transmits_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "dup-addr-detect-transmits"]

    def get_ipv6_source_validation(self, interface: str, mode: str) -> List[str]:
        return self._base(interface) + ["ipv6", "source-validation", mode]

    def get_ipv6_source_validation_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "source-validation"]

    def get_ipv6_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6"]

    # --- DHCP options ---
    def get_dhcp_options_client_id(self, interface: str, client_id: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "client-id", client_id]

    def get_dhcp_options_client_id_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "client-id"]

    def get_dhcp_options_host_name(self, interface: str, hostname: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "host-name", hostname]

    def get_dhcp_options_host_name_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "host-name"]

    def get_dhcp_options_vendor_class_id(self, interface: str, vendor_id: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "vendor-class-id", vendor_id]

    def get_dhcp_options_vendor_class_id_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "vendor-class-id"]

    def get_dhcp_options_no_default_route(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "no-default-route"]

    def get_dhcp_options_default_route_distance(self, interface: str, distance: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "default-route-distance", distance]

    def get_dhcp_options_default_route_distance_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "default-route-distance"]

    def get_dhcp_options_reject(self, interface: str, server: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "reject", server]

    def get_dhcp_options_user_class(self, interface: str, user_class: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "user-class", user_class]

    def get_dhcp_options_user_class_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "user-class"]

    def get_dhcp_options_mtu(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "mtu"]

    def get_dhcp_options_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options"]

    # --- DHCPv6 options ---
    def get_dhcpv6_options_duid(self, interface: str, duid: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "duid", duid]

    def get_dhcpv6_options_duid_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "duid"]

    def get_dhcpv6_options_rapid_commit(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "rapid-commit"]

    def get_dhcpv6_options_no_release(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "no-release"]

    def get_dhcpv6_options_parameters_only(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "parameters-only"]

    def get_dhcpv6_options_temporary(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "temporary"]

    def get_dhcpv6_options_pd(self, interface: str, pd_id: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "pd", pd_id]

    def get_dhcpv6_options_pd_length(self, interface: str, pd_id: str, length: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "pd", pd_id, "length", length]

    def get_dhcpv6_options_pd_length_path(self, interface: str, pd_id: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "pd", pd_id, "length"]

    def get_dhcpv6_options_pd_interface(self, interface: str, pd_id: str, pd_iface: str) -> List[str]:
        return self._base(interface) + [
            "dhcpv6-options", "pd", pd_id, "interface", interface_name("dhcpv6-options pd interface", pd_iface),
        ]

    def get_dhcpv6_options_pd_interface_address(self, interface: str, pd_id: str, pd_iface: str, address: str) -> List[str]:
        return self.get_dhcpv6_options_pd_interface(interface, pd_id, pd_iface) + ["address", address]

    def get_dhcpv6_options_pd_interface_address_path(self, interface: str, pd_id: str, pd_iface: str) -> List[str]:
        return self.get_dhcpv6_options_pd_interface(interface, pd_id, pd_iface) + ["address"]

    def get_dhcpv6_options_pd_interface_sla_id(self, interface: str, pd_id: str, pd_iface: str, sla_id: str) -> List[str]:
        return self.get_dhcpv6_options_pd_interface(interface, pd_id, pd_iface) + ["sla-id", sla_id]

    def get_dhcpv6_options_pd_interface_sla_id_path(self, interface: str, pd_id: str, pd_iface: str) -> List[str]:
        return self.get_dhcpv6_options_pd_interface(interface, pd_id, pd_iface) + ["sla-id"]

    def get_dhcpv6_options_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options"]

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

    # --- Redirect ---
    def get_redirect(self, interface: str, destination: str) -> List[str]:
        return self._base(interface) + ["redirect", interface_name("redirect", destination)]

    def get_redirect_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["redirect"]

    # ========================================================================
    # Enumerated values (node.def allowed:, same on 1.4 and 1.5)
    # ========================================================================

    def cipher_values(self) -> List[str]:
        return ["gcm-aes-128", "gcm-aes-256"]

    def source_validation_values(self) -> List[str]:
        return ["strict", "loose", "disable"]

    def address_allows_ipv6_network(self) -> bool:
        """1.4 validates ``address`` as ``ip-host``: an IPv6 address whose host
        bits are all zero below /127 is rejected. The 1.5 subclass accepts it."""
        return False

    def ipv6_accept_dad_values(self) -> List[str]:
        return ["0", "1", "2"]

    def adjust_mss_keywords(self) -> List[str]:
        return ["clamp-mss-to-pmtu"]

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    def default_values(self) -> Dict[str, str]:
        """Lab ``node.def`` defaults both versions share (``help: ... (default: N)``)."""
        return {"mtu": "1460", "mka_priority": "255"}

    # ========================================================================
    # Config Parsing (for READ operations)
    # ========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .macsec_config_parse import parse_config as parse_macsec_config

        return parse_macsec_config(self, full_config)
