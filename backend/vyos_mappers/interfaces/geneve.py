"""
GENEVE Interface Command Mapper

Handles GENEVE (Generic Network Virtualization Encapsulation) interface commands.
Command paths live here; the config walk is ``geneve_config_parse``.
"""

from typing import FrozenSet, List, Dict, Any, Tuple

from vyos_builders.value_checks import interface_name

from ..base import BaseFeatureMapper
from .ip_ranges import ADJUST_MSS_RANGE, DAD_TRANSMITS_RANGE

# The lab tag regex for `interfaces geneve <name>` (same on 1.4 and 1.5).
GENEVE_NAME_PATTERN = r"gnv[0-9]+"

# Numeric bounds from the lab validators (same on 1.4 and 1.5).
RANGES: Dict[str, Dict[str, int]] = {
    "mtu": {"min": 1200, "max": 16000},
    "vni": {"min": 0, "max": 16777214},
    "port": {"min": 1, "max": 65535},
    "parameters_ip_tos": {"min": 0, "max": 99},
    "parameters_ip_ttl": {"min": 0, "max": 255},
    "adjust_mss": ADJUST_MSS_RANGE,
    "arp_cache_timeout": {"min": 1, "max": 86400},
    "base_reachable_time": {"min": 1, "max": 86400},
    "dup_addr_detect_transmits": DAD_TRANSMITS_RANGE,
}


class GeneveInterfaceMapper(BaseFeatureMapper):
    """GENEVE interface mapper with all geneve interface operations."""

    # Version-only node -> every path method under it (on the subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        "ipv6_address_interface_identifier": (
            "get_ipv6_address_interface_identifier",
            "get_ipv6_address_interface_identifier_path",
        ),
    }

    def __init__(self, version: str):
        super().__init__(version)
        self.interface_type = "geneve"

    def versioned_nodes(self) -> FrozenSet[str]:
        """1.5-only geneve leaves this device has.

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
            raise ValueError(f"geneve {node} is not supported on this device")

    # ========================================================================
    # Internal helpers
    # ========================================================================

    def _base(self, interface: str) -> List[str]:
        return ["interfaces", self.interface_type, interface_name("interface", interface)]

    # ========================================================================
    # Value lists (lab ``allowed:`` / ``val_help`` values, same on 1.4 and 1.5)
    # ========================================================================

    def source_validation_values(self) -> List[str]:
        return ["strict", "loose", "disable"]

    def parameters_ip_df_values(self) -> List[str]:
        return ["set", "unset", "inherit"]

    def ipv6_accept_dad_values(self) -> List[str]:
        return ["0", "1", "2"]

    def default_values(self) -> Dict[str, str]:
        """Lab ``node.def`` defaults (same on 1.4 and 1.5)."""
        return {"port": "6081"}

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
        from .geneve_config_parse import parse_config as parse_geneve_config

        return parse_geneve_config(self, full_config)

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

    def get_mac(self, interface: str, mac: str) -> List[str]:
        return self._base(interface) + ["mac", mac]

    def get_mac_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mac"]

    # --- GENEVE-specific ---
    def get_remote(self, interface: str, remote: str) -> List[str]:
        return self._base(interface) + ["remote", remote]

    def get_remote_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["remote"]

    def get_vni(self, interface: str, vni: str) -> List[str]:
        return self._base(interface) + ["vni", vni]

    def get_vni_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["vni"]

    def get_port(self, interface: str, port: str) -> List[str]:
        return self._base(interface) + ["port", port]

    def get_port_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["port"]

    # --- Parameters: IP ---
    def get_parameters_ip_df(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["parameters", "ip", "df", value]

    def get_parameters_ip_df_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["parameters", "ip", "df"]

    def get_parameters_ip_tos(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["parameters", "ip", "tos", value]

    def get_parameters_ip_tos_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["parameters", "ip", "tos"]

    def get_parameters_ip_ttl(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["parameters", "ip", "ttl", value]

    def get_parameters_ip_ttl_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["parameters", "ip", "ttl"]

    def get_parameters_ip_innerproto(self, interface: str) -> List[str]:
        return self._base(interface) + ["parameters", "ip", "innerproto"]

    # --- Parameters: IPv6 ---
    def get_parameters_ipv6_flowlabel(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["parameters", "ipv6", "flowlabel", value]

    def get_parameters_ipv6_flowlabel_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["parameters", "ipv6", "flowlabel"]

    # --- IP settings ---
    def get_ip_adjust_mss(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["ip", "adjust-mss", value]

    def get_ip_adjust_mss_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "adjust-mss"]

    def get_ip_arp_cache_timeout(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["ip", "arp-cache-timeout", value]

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

    def get_ipv6_adjust_mss(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["ipv6", "adjust-mss", value]

    def get_ipv6_adjust_mss_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "adjust-mss"]

    def get_ipv6_base_reachable_time(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["ipv6", "base-reachable-time", value]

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

    def get_ipv6_address_autoconf(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "autoconf"]

    def get_ipv6_address_eui64(self, interface: str, prefix: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "eui64", prefix]

    def get_ipv6_address_eui64_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "eui64"]

    def get_ipv6_address_no_default_link_local(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "no-default-link-local"]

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
