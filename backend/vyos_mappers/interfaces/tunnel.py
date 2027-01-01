"""
Tunnel Interface Command Mapper

Handles command paths for VyOS `interfaces tunnel tunN` (GRE, GRETAP, IPIP,
SIT, ERSPAN and their IPv6 variants). Command paths live here; the config
walk is ``tunnel_config_parse``. Both labs have the same leaves; only the
``address`` validator differs, which the 1.5 subclass reports.
"""

from typing import Any, Dict, List

from vyos_builders.value_checks import interface_name

from ..base import BaseFeatureMapper
from .ip_ranges import ADJUST_MSS_RANGE, DAD_TRANSMITS_RANGE

# The lab tag regex for `interfaces tunnel <name>` (same on 1.4 and 1.5).
TUNNEL_NAME_PATTERN = r"tun[0-9]+"

# Numeric bounds from the lab validators (same on 1.4 and 1.5).
RANGES: Dict[str, Dict[str, int]] = {
    "mtu": {"min": 68, "max": 16000},
    "parameters_ip_tos": {"min": 0, "max": 99},
    "parameters_ip_ttl": {"min": 0, "max": 255},
    "parameters_ip_key": {"min": 0, "max": 4294967295},
    "parameters_ipv6_encaplimit": {"min": 0, "max": 255},
    "parameters_ipv6_hoplimit": {"min": 0, "max": 255},
    "parameters_erspan_index": {"min": 0, "max": 63},
    # ``val_help`` says 0-1048575, but 64 and above fail at apply on both labs (``erspan_hwid``).
    "parameters_erspan_hw_id": {"min": 0, "max": 63},
    "adjust_mss": ADJUST_MSS_RANGE,
    "arp_cache_timeout": {"min": 1, "max": 86400},
    "base_reachable_time": {"min": 1, "max": 86400},
    "dup_addr_detect_transmits": DAD_TRANSMITS_RANGE,
}


class TunnelInterfaceMapper(BaseFeatureMapper):
    """Tunnel interface mapper with all tunnel interface paths."""

    # ========================================================================
    # Internal helpers
    # ========================================================================

    def _base(self, interface: str) -> List[str]:
        return ["interfaces", "tunnel", interface_name("interface", interface)]

    # ========================================================================
    # Value lists (lab ``allowed:`` / ``val_help`` values, same on 1.4 and 1.5)
    # ========================================================================

    def encapsulation_values(self) -> List[str]:
        return ["erspan", "gre", "gretap", "ip6erspan", "ip6gre", "ip6gretap", "ip6ip6", "ipip", "ipip6", "sit"]

    def source_validation_values(self) -> List[str]:
        return ["strict", "loose", "disable"]

    def ipv6_accept_dad_values(self) -> List[str]:
        return ["0", "1", "2"]

    def erspan_direction_values(self) -> List[str]:
        return ["ingress", "egress"]

    def erspan_version_values(self) -> List[str]:
        return ["1", "2"]

    def default_values(self) -> Dict[str, str]:
        """Lab ``node.def`` defaults both versions share."""
        return {
            "mtu": "1476",
            "parameters_erspan_version": "1",
            "parameters_ip_ttl": "64",
            "parameters_ipv6_encaplimit": "4",
            "parameters_ipv6_hoplimit": "64",
        }

    def adjust_mss_keywords(self) -> List[str]:
        return ["clamp-mss-to-pmtu"]

    def encaplimit_keywords(self) -> List[str]:
        """Keywords ``parameters ipv6 encaplimit`` takes beside a number."""
        return ["none"]

    def flowlabel_keywords(self) -> List[str]:
        """Keywords ``parameters ipv6 flowlabel`` takes beside a label."""
        return ["inherit"]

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
        from .tunnel_config_parse import parse_config as parse_tunnel_config

        return parse_tunnel_config(self, full_config)

    # ========================================================================
    # Interface-level Paths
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

    def get_disable_link_detect(self, interface: str) -> List[str]:
        return self._base(interface) + ["disable-link-detect"]

    def get_enable_multicast(self, interface: str) -> List[str]:
        return self._base(interface) + ["enable-multicast"]

    def get_vrf(self, interface: str, vrf: str) -> List[str]:
        return self._base(interface) + ["vrf", vrf]

    def get_vrf_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["vrf"]

    def get_encapsulation(self, interface: str, encapsulation: str) -> List[str]:
        return self._base(interface) + ["encapsulation", encapsulation]

    def get_encapsulation_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["encapsulation"]

    def get_remote(self, interface: str, remote: str) -> List[str]:
        return self._base(interface) + ["remote", remote]

    def get_remote_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["remote"]

    def get_source_address(self, interface: str, address: str) -> List[str]:
        return self._base(interface) + ["source-address", address]

    def get_source_address_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["source-address"]

    def get_source_interface(self, interface: str, source: str) -> List[str]:
        return self._base(interface) + ["source-interface", interface_name("source-interface", source)]

    def get_source_interface_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["source-interface"]

    def get_6rd_prefix(self, interface: str, prefix: str) -> List[str]:
        return self._base(interface) + ["6rd-prefix", prefix]

    def get_6rd_prefix_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["6rd-prefix"]

    def get_6rd_relay_prefix(self, interface: str, prefix: str) -> List[str]:
        return self._base(interface) + ["6rd-relay-prefix", prefix]

    def get_6rd_relay_prefix_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["6rd-relay-prefix"]

    # --- Redirect ---
    def get_redirect(self, interface: str, destination: str) -> List[str]:
        return self._base(interface) + ["redirect", interface_name("redirect", destination)]

    def get_redirect_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["redirect"]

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

    # ========================================================================
    # IP Settings Paths
    # ========================================================================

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

    # ========================================================================
    # IPv6 Settings Paths
    # ========================================================================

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

    def get_ipv6_dup_addr_detect_transmits(self, interface: str, count: str) -> List[str]:
        return self._base(interface) + ["ipv6", "dup-addr-detect-transmits", count]

    def get_ipv6_dup_addr_detect_transmits_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "dup-addr-detect-transmits"]

    def get_ipv6_source_validation(self, interface: str, mode: str) -> List[str]:
        return self._base(interface) + ["ipv6", "source-validation", mode]

    def get_ipv6_source_validation_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "source-validation"]

    # ========================================================================
    # Parameters - ERSPAN Paths
    # ========================================================================

    def get_parameters_erspan_direction(self, interface: str, direction: str) -> List[str]:
        return self._base(interface) + ["parameters", "erspan", "direction", direction]

    def get_parameters_erspan_direction_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["parameters", "erspan", "direction"]

    def get_parameters_erspan_hw_id(self, interface: str, hw_id: str) -> List[str]:
        return self._base(interface) + ["parameters", "erspan", "hw-id", hw_id]

    def get_parameters_erspan_hw_id_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["parameters", "erspan", "hw-id"]

    def get_parameters_erspan_index(self, interface: str, index: str) -> List[str]:
        return self._base(interface) + ["parameters", "erspan", "index", index]

    def get_parameters_erspan_index_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["parameters", "erspan", "index"]

    def get_parameters_erspan_version(self, interface: str, version: str) -> List[str]:
        return self._base(interface) + ["parameters", "erspan", "version", version]

    def get_parameters_erspan_version_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["parameters", "erspan", "version"]

    # ========================================================================
    # Parameters - IP Paths
    # ========================================================================

    def get_parameters_ip_ignore_df(self, interface: str) -> List[str]:
        return self._base(interface) + ["parameters", "ip", "ignore-df"]

    def get_parameters_ip_key(self, interface: str, key: str) -> List[str]:
        return self._base(interface) + ["parameters", "ip", "key", key]

    def get_parameters_ip_key_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["parameters", "ip", "key"]

    def get_parameters_ip_no_pmtu_discovery(self, interface: str) -> List[str]:
        return self._base(interface) + ["parameters", "ip", "no-pmtu-discovery"]

    def get_parameters_ip_tos(self, interface: str, tos: str) -> List[str]:
        return self._base(interface) + ["parameters", "ip", "tos", tos]

    def get_parameters_ip_tos_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["parameters", "ip", "tos"]

    def get_parameters_ip_ttl(self, interface: str, ttl: str) -> List[str]:
        return self._base(interface) + ["parameters", "ip", "ttl", ttl]

    def get_parameters_ip_ttl_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["parameters", "ip", "ttl"]

    # ========================================================================
    # Parameters - IPv6 Paths
    # ========================================================================

    def get_parameters_ipv6_encaplimit(self, interface: str, limit: str) -> List[str]:
        return self._base(interface) + ["parameters", "ipv6", "encaplimit", limit]

    def get_parameters_ipv6_encaplimit_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["parameters", "ipv6", "encaplimit"]

    def get_parameters_ipv6_flowlabel(self, interface: str, label: str) -> List[str]:
        return self._base(interface) + ["parameters", "ipv6", "flowlabel", label]

    def get_parameters_ipv6_flowlabel_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["parameters", "ipv6", "flowlabel"]

    def get_parameters_ipv6_hoplimit(self, interface: str, limit: str) -> List[str]:
        return self._base(interface) + ["parameters", "ipv6", "hoplimit", limit]

    def get_parameters_ipv6_hoplimit_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["parameters", "ipv6", "hoplimit"]

    def get_parameters_ipv6_tclass(self, interface: str, tclass: str) -> List[str]:
        return self._base(interface) + ["parameters", "ipv6", "tclass", tclass]

    def get_parameters_ipv6_tclass_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["parameters", "ipv6", "tclass"]
