"""
WWAN (cellular modem) Interface Mapper

Paths for ``interfaces wwan <wwanN>``. The tree is the leaf set an ethernet
interface shares with its sub-interfaces, without ``mac``, plus ``apn``,
``authentication username`` / ``password`` and ``connect-on-demand``; it has
no vif, vif-s or vif-c. The leaves both VyOS 1.4 and 1.5 have live here. The
leaves only 1.5 has (``dhcpv6-options no-request-dns`` /
``no-request-domain-name`` and ``ipv6 address interface-identifier``) are path
methods on ``wwan_versions.v1_5.WwanMapper_v1_5``; capabilities and the
builder read ``versioned_nodes()`` instead of the version string.
"""

from typing import Any, Dict, FrozenSet, List, Tuple

from vyos_builders.value_checks import interface_name

from ..base import BaseFeatureMapper
from .ip_ranges import ADJUST_MSS_RANGE, DAD_TRANSMITS_RANGE

# ``interfaces wwan`` tag syntax on both labs (node.def validate-value regex).
WWAN_NAME_PATTERN = r"wwan[0-9]+"


class WwanInterfaceMapper(BaseFeatureMapper):
    """WWAN interface paths shared by VyOS 1.4 and 1.5."""

    interface_type = "wwan"

    # Every path method under a node only some versions have. A node counts as
    # present when all of its methods are on this mapper.
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        "dhcpv6-options no-request-dns": (
            "get_dhcpv6_options_no_request_dns",
        ),
        "dhcpv6-options no-request-domain-name": (
            "get_dhcpv6_options_no_request_domain_name",
        ),
        "ipv6 address interface-identifier": (
            "get_ipv6_address_interface_identifier",
            "get_ipv6_address_interface_identifier_path",
        ),
    }

    def versioned_nodes(self) -> FrozenSet[str]:
        """Version-only wwan nodes this device has."""
        return frozenset(
            node
            for node, methods in self._VERSIONED_NODES.items()
            if all(callable(getattr(self, method, None)) for method in methods)
        )

    def require_node(self, node: str) -> None:
        if node not in self.versioned_nodes():
            raise ValueError(f"wwan {node} is not supported on this device")

    # ========================================================================
    # Value lists, ranges, defaults and limits (lab ``allowed:`` / ``val_help``)
    # ========================================================================

    def source_validation_values(self) -> List[str]:
        return ["strict", "loose", "disable"]

    def accept_dad_values(self) -> List[str]:
        return ["0", "1", "2"]

    def address_keywords(self) -> List[str]:
        return ["dhcp", "dhcpv6"]

    def adjust_mss_keywords(self) -> List[str]:
        return ["clamp-mss-to-pmtu"]

    def address_allows_ipv6_network(self) -> bool:
        """1.4 validates ``address`` as ``ip-host``: an IPv6 address whose host
        bits are all zero below /127 is rejected. The 1.5 subclass accepts it."""
        return False

    def default_values(self) -> Dict[str, str]:
        """Lab ``node.def`` defaults (same on 1.4 and 1.5)."""
        return {"mtu": "1430", "dhcpv6_pd_length": "64"}

    def limits(self) -> Dict[str, int]:
        """Longest value the lab validators take, in ASCII characters.

        1.4 limits the password to 128; the 1.5 subclass raises it to 512.
        """
        return {"authentication_username": 128, "authentication_password": 128}

    def ranges(self) -> Dict[str, Dict[str, int]]:
        """Numeric bounds from the lab validators (identical on 1.4 and 1.5).

        ``ip_ranges`` bounds the two leaves whose top fails only at apply.
        """
        return {
            "mtu": {"min": 68, "max": 1500},
            "description_bytes": {"min": 0, "max": 255},
            "adjust_mss": dict(ADJUST_MSS_RANGE),
            "arp_cache_timeout": {"min": 1, "max": 86400},
            "base_reachable_time": {"min": 1, "max": 86400},
            "dup_addr_detect_transmits": dict(DAD_TRANSMITS_RANGE),
            "dhcp_default_route_distance": {"min": 1, "max": 255},
            "pd_id": {"min": 0, "max": 4294967295},
            "pd_length": {"min": 32, "max": 64},
            "pd_interface_address": {"min": 0, "max": 4294967295},
            "pd_sla_id": {"min": 0, "max": 65535},
        }

    # ========================================================================
    # Base paths
    # ========================================================================

    def _base(self, interface: str) -> List[str]:
        return ["interfaces", self.interface_type, interface_name("interface", interface)]

    def get_interface(self, interface: str) -> List[str]:
        return self._base(interface)

    # ========================================================================
    # Interface paths
    # ========================================================================

    def get_address(self, interface: str, address: str) -> List[str]:
        return self._base(interface) + ["address", address]

    def get_description(self, interface: str, description: str) -> List[str]:
        return self._base(interface) + ["description", description]

    def get_description_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["description"]

    def get_mtu(self, interface: str, mtu: str) -> List[str]:
        return self._base(interface) + ["mtu", mtu]

    def get_mtu_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mtu"]

    def get_vrf(self, interface: str, vrf: str) -> List[str]:
        return self._base(interface) + ["vrf", vrf]

    def get_vrf_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["vrf"]

    def get_disable(self, interface: str) -> List[str]:
        return self._base(interface) + ["disable"]

    def get_disable_link_detect(self, interface: str) -> List[str]:
        return self._base(interface) + ["disable-link-detect"]

    def get_redirect(self, interface: str, target: str) -> List[str]:
        return self._base(interface) + ["redirect", interface_name("redirect", target)]

    def get_redirect_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["redirect"]

    def get_mirror_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mirror"]

    def get_mirror_ingress(self, interface: str, target: str) -> List[str]:
        return self._base(interface) + ["mirror", "ingress", interface_name("mirror ingress", target)]

    def get_mirror_ingress_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mirror", "ingress"]

    def get_mirror_egress(self, interface: str, target: str) -> List[str]:
        return self._base(interface) + ["mirror", "egress", interface_name("mirror egress", target)]

    def get_mirror_egress_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mirror", "egress"]

    def get_dhcp_options_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options"]

    def get_dhcp_options_client_id(self, interface: str, client_id: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "client-id", client_id]

    def get_dhcp_options_client_id_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "client-id"]

    def get_dhcp_options_default_route_distance(self, interface: str, distance: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "default-route-distance", distance]

    def get_dhcp_options_default_route_distance_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "default-route-distance"]

    def get_dhcp_options_host_name(self, interface: str, host_name: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "host-name", host_name]

    def get_dhcp_options_host_name_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "host-name"]

    def get_dhcp_options_mtu(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "mtu"]

    def get_dhcp_options_no_default_route(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "no-default-route"]

    def get_dhcp_options_reject(self, interface: str, address: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "reject", address]

    def get_dhcp_options_user_class(self, interface: str, user_class: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "user-class", user_class]

    def get_dhcp_options_user_class_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "user-class"]

    def get_dhcp_options_vendor_class_id(self, interface: str, vendor_class_id: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "vendor-class-id", vendor_class_id]

    def get_dhcp_options_vendor_class_id_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcp-options", "vendor-class-id"]

    def get_dhcpv6_options_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options"]

    def get_dhcpv6_options_duid(self, interface: str, duid: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "duid", duid]

    def get_dhcpv6_options_duid_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "duid"]

    def get_dhcpv6_options_no_release(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "no-release"]

    def get_dhcpv6_options_parameters_only(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "parameters-only"]

    def get_dhcpv6_options_rapid_commit(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "rapid-commit"]

    def get_dhcpv6_options_temporary(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "temporary"]

    def get_dhcpv6_options_pd(self, interface: str, pd_id: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "pd", pd_id]

    def get_dhcpv6_options_pd_length(self, interface: str, pd_id: str, length: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "pd", pd_id, "length", length]

    def get_dhcpv6_options_pd_length_path(self, interface: str, pd_id: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "pd", pd_id, "length"]

    def get_dhcpv6_options_pd_interface(self, interface: str, pd_id: str, pd_interface: str) -> List[str]:
        return self._base(interface) + [
            "dhcpv6-options", "pd", pd_id, "interface", interface_name("dhcpv6-options pd interface", pd_interface),
        ]

    def get_dhcpv6_options_pd_interface_address(self, interface: str, pd_id: str, pd_interface: str, address: str) -> List[str]:
        return self.get_dhcpv6_options_pd_interface(interface, pd_id, pd_interface) + ["address", address]

    def get_dhcpv6_options_pd_interface_address_path(self, interface: str, pd_id: str, pd_interface: str) -> List[str]:
        return self.get_dhcpv6_options_pd_interface(interface, pd_id, pd_interface) + ["address"]

    def get_dhcpv6_options_pd_interface_sla_id(self, interface: str, pd_id: str, pd_interface: str, sla_id: str) -> List[str]:
        return self.get_dhcpv6_options_pd_interface(interface, pd_id, pd_interface) + ["sla-id", sla_id]

    def get_dhcpv6_options_pd_interface_sla_id_path(self, interface: str, pd_id: str, pd_interface: str) -> List[str]:
        return self.get_dhcpv6_options_pd_interface(interface, pd_id, pd_interface) + ["sla-id"]

    def get_ip_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip"]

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

    def get_ipv6_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6"]

    def get_ipv6_address_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address"]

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

    def get_ipv6_base_reachable_time(self, interface: str, seconds: str) -> List[str]:
        return self._base(interface) + ["ipv6", "base-reachable-time", seconds]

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

    def get_apn(self, interface: str, apn: str) -> List[str]:
        return self._base(interface) + ["apn", apn]

    def get_apn_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["apn"]

    def get_authentication_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["authentication"]

    def get_authentication_username(self, interface: str, username: str) -> List[str]:
        return self._base(interface) + ["authentication", "username", username]

    def get_authentication_username_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["authentication", "username"]

    def get_authentication_password(self, interface: str, password: str) -> List[str]:
        return self._base(interface) + ["authentication", "password", password]

    def get_authentication_password_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["authentication", "password"]

    def get_connect_on_demand(self, interface: str) -> List[str]:
        return self._base(interface) + ["connect-on-demand"]

    # ========================================================================
    # Config parsing (READ)
    # ========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .wwan_config_parse import parse_config as parse_wwan_config

        return parse_wwan_config(self, full_config)
