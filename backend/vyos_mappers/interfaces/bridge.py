"""
Bridge Interface Mapper

Paths for ``interfaces bridge <brN>``, its ``member interface <name>`` ports
and its ``vif`` sub-interfaces (bridge has no vif-s / vif-c). The leaves both
VyOS 1.4 and 1.5 have live here; every leaf bridge shares with ethernet uses
the ethernet mapper's method name. The leaves only 1.5 has (``dhcpv6-options
no-request-dns`` / ``no-request-domain-name`` and ``ipv6 address
interface-identifier`` on the interface and each vif, and ``member interface
bpdu-guard`` / ``root-guard`` / ``disable-learning``) are path methods on
``bridge_versions.v1_5.BridgeMapper_v1_5``; capabilities and the builder read
``versioned_nodes()`` instead of the version string.
"""

from typing import Any, Dict, FrozenSet, List, Tuple

from vyos_builders.value_checks import interface_name

from ..base import BaseFeatureMapper
from .ip_ranges import ADJUST_MSS_RANGE, DAD_TRANSMITS_RANGE

# ``interfaces bridge`` tag syntax on both labs (node.def validate-value regex).
BRIDGE_NAME_PATTERN = r"br[0-9]+"


class BridgeInterfaceMapper(BaseFeatureMapper):
    """Bridge interface paths shared by VyOS 1.4 and 1.5."""

    interface_type = "bridge"

    # Every path method under a node only some versions have. A node counts as
    # present when all of its methods are on this mapper.
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        "dhcpv6-options no-request-dns": (
            "get_dhcpv6_options_no_request_dns",
            "get_vif_dhcpv6_options_no_request_dns",
        ),
        "dhcpv6-options no-request-domain-name": (
            "get_dhcpv6_options_no_request_domain_name",
            "get_vif_dhcpv6_options_no_request_domain_name",
        ),
        "ipv6 address interface-identifier": (
            "get_ipv6_address_interface_identifier",
            "get_ipv6_address_interface_identifier_path",
            "get_vif_ipv6_address_interface_identifier",
            "get_vif_ipv6_address_interface_identifier_path",
        ),
        "member interface bpdu-guard": (
            "get_member_interface_bpdu_guard",
        ),
        "member interface root-guard": (
            "get_member_interface_root_guard",
        ),
        "member interface disable-learning": (
            "get_member_interface_disable_learning",
        ),
    }

    def versioned_nodes(self) -> FrozenSet[str]:
        """Version-only bridge nodes this device has."""
        return frozenset(
            node
            for node, methods in self._VERSIONED_NODES.items()
            if all(callable(getattr(self, method, None)) for method in methods)
        )

    def require_node(self, node: str) -> None:
        if node not in self.versioned_nodes():
            raise ValueError(f"bridge {node} is not supported on this device")

    # ========================================================================
    # Value lists and ranges (lab ``allowed:`` / ``val_help``)
    # ========================================================================

    def protocol_values(self) -> List[str]:
        return ["802.1ad", "802.1q"]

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
        """Lab ``node.def`` defaults (same on 1.4 and 1.5).

        ``protocol`` names two defaults in its help; the generated second one
        (``802.1q``) is the real ``defaultValue``.
        """
        return {
            "mtu": "1500",
            "aging": "300",
            "forwarding_delay": "14",
            "hello_time": "2",
            "max_age": "20",
            "priority": "32768",
            "protocol": "802.1q",
            "member_cost": "100",
            "member_priority": "32",
        }

    def ranges(self) -> Dict[str, Dict[str, int]]:
        """Numeric bounds from the lab validators (identical on 1.4 and 1.5).

        ``ip_ranges`` bounds the two leaves whose top fails only at apply.
        ``aging`` accepts 0 (no learning, always flood) or 10-1000000: both
        pieces are here. ``member priority`` validates 1-63 although its
        val_help says 0-63; both labs refuse 0 at set. ``member_vlan`` bounds
        ``native-vlan`` and each id of an ``allowed-vlan`` ``a-b`` range.
        ``vlan_id`` is the vif id: the tag validates 0-4094, but a vif needs
        ``enable-vlan``, which refuses ``vif 1``, and ``vif 0`` fails at
        apply on both labs, so 2-4094 are the ids a bridge can hold.
        """
        return {
            "mtu": {"min": 68, "max": 16000},
            "vlan_id": {"min": 2, "max": 4094},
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
            "aging": {"min": 10, "max": 1000000},
            "aging_disabled": {"min": 0, "max": 0},
            "forwarding_delay": {"min": 0, "max": 200},
            "hello_time": {"min": 1, "max": 10},
            "max_age": {"min": 1, "max": 40},
            "priority": {"min": 0, "max": 65535},
            "member_cost": {"min": 1, "max": 65535},
            "member_priority": {"min": 1, "max": 63},
            "member_vlan": {"min": 1, "max": 4094},
        }

    # ========================================================================
    # Base paths
    # ========================================================================

    def _base(self, interface: str) -> List[str]:
        return ["interfaces", self.interface_type, interface_name("interface", interface)]

    def _member_base(self, interface: str, member: str) -> List[str]:
        return self._base(interface) + ["member", "interface", interface_name("member interface", member)]

    def _vif_base(self, interface: str, vlan_id: str) -> List[str]:
        return self._base(interface) + ["vif", vlan_id]

    def get_interface(self, interface: str) -> List[str]:
        return self._base(interface)

    def get_vif(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id)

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

    def get_mac(self, interface: str, mac: str) -> List[str]:
        return self._base(interface) + ["mac", mac]

    def get_mac_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mac"]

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

    def get_aging(self, interface: str, aging: str) -> List[str]:
        return self._base(interface) + ["aging", aging]

    def get_aging_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["aging"]

    def get_forwarding_delay(self, interface: str, delay: str) -> List[str]:
        return self._base(interface) + ["forwarding-delay", delay]

    def get_forwarding_delay_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["forwarding-delay"]

    def get_hello_time(self, interface: str, interval: str) -> List[str]:
        return self._base(interface) + ["hello-time", interval]

    def get_hello_time_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["hello-time"]

    def get_max_age(self, interface: str, age: str) -> List[str]:
        return self._base(interface) + ["max-age", age]

    def get_max_age_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["max-age"]

    def get_priority(self, interface: str, priority: str) -> List[str]:
        return self._base(interface) + ["priority", priority]

    def get_priority_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["priority"]

    def get_protocol(self, interface: str, protocol: str) -> List[str]:
        return self._base(interface) + ["protocol", protocol]

    def get_protocol_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["protocol"]

    def get_stp(self, interface: str) -> List[str]:
        return self._base(interface) + ["stp"]

    def get_enable_vlan(self, interface: str) -> List[str]:
        return self._base(interface) + ["enable-vlan"]

    def get_igmp_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["igmp"]

    def get_igmp_querier(self, interface: str) -> List[str]:
        return self._base(interface) + ["igmp", "querier"]

    def get_igmp_snooping(self, interface: str) -> List[str]:
        return self._base(interface) + ["igmp", "snooping"]

    def get_member_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["member"]

    def get_member_interface(self, interface: str, member: str) -> List[str]:
        return self._member_base(interface, member)

    # ========================================================================
    # Member interface (member interface <name>) paths
    # ========================================================================

    def get_member_interface_allowed_vlan(self, interface: str, member: str, vlan: str) -> List[str]:
        return self._member_base(interface, member) + ["allowed-vlan", vlan]

    def get_member_interface_cost(self, interface: str, member: str, cost: str) -> List[str]:
        return self._member_base(interface, member) + ["cost", cost]

    def get_member_interface_cost_path(self, interface: str, member: str) -> List[str]:
        return self._member_base(interface, member) + ["cost"]

    def get_member_interface_priority(self, interface: str, member: str, priority: str) -> List[str]:
        return self._member_base(interface, member) + ["priority", priority]

    def get_member_interface_priority_path(self, interface: str, member: str) -> List[str]:
        return self._member_base(interface, member) + ["priority"]

    def get_member_interface_native_vlan(self, interface: str, member: str, vlan: str) -> List[str]:
        return self._member_base(interface, member) + ["native-vlan", vlan]

    def get_member_interface_native_vlan_path(self, interface: str, member: str) -> List[str]:
        return self._member_base(interface, member) + ["native-vlan"]

    def get_member_interface_isolated(self, interface: str, member: str) -> List[str]:
        return self._member_base(interface, member) + ["isolated"]

    # ========================================================================
    # VIF (802.1q VLAN) paths
    # ========================================================================

    def get_vif_address(self, interface: str, vlan_id: str, address: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["address", address]

    def get_vif_description(self, interface: str, vlan_id: str, description: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["description", description]

    def get_vif_description_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["description"]

    def get_vif_mtu(self, interface: str, vlan_id: str, mtu: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["mtu", mtu]

    def get_vif_mtu_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["mtu"]

    def get_vif_mac(self, interface: str, vlan_id: str, mac: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["mac", mac]

    def get_vif_mac_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["mac"]

    def get_vif_vrf(self, interface: str, vlan_id: str, vrf: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["vrf", vrf]

    def get_vif_vrf_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["vrf"]

    def get_vif_disable(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["disable"]

    def get_vif_disable_link_detect(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["disable-link-detect"]

    def get_vif_redirect(self, interface: str, vlan_id: str, target: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["redirect", interface_name("redirect", target)]

    def get_vif_redirect_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["redirect"]

    def get_vif_mirror_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["mirror"]

    def get_vif_mirror_ingress(self, interface: str, vlan_id: str, target: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["mirror", "ingress", interface_name("mirror ingress", target)]

    def get_vif_mirror_ingress_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["mirror", "ingress"]

    def get_vif_mirror_egress(self, interface: str, vlan_id: str, target: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["mirror", "egress", interface_name("mirror egress", target)]

    def get_vif_mirror_egress_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["mirror", "egress"]

    def get_vif_dhcp_options_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options"]

    def get_vif_dhcp_options_client_id(self, interface: str, vlan_id: str, client_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "client-id", client_id]

    def get_vif_dhcp_options_client_id_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "client-id"]

    def get_vif_dhcp_options_default_route_distance(self, interface: str, vlan_id: str, distance: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "default-route-distance", distance]

    def get_vif_dhcp_options_default_route_distance_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "default-route-distance"]

    def get_vif_dhcp_options_host_name(self, interface: str, vlan_id: str, host_name: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "host-name", host_name]

    def get_vif_dhcp_options_host_name_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "host-name"]

    def get_vif_dhcp_options_mtu(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "mtu"]

    def get_vif_dhcp_options_no_default_route(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "no-default-route"]

    def get_vif_dhcp_options_reject(self, interface: str, vlan_id: str, address: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "reject", address]

    def get_vif_dhcp_options_user_class(self, interface: str, vlan_id: str, user_class: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "user-class", user_class]

    def get_vif_dhcp_options_user_class_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "user-class"]

    def get_vif_dhcp_options_vendor_class_id(self, interface: str, vlan_id: str, vendor_class_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "vendor-class-id", vendor_class_id]

    def get_vif_dhcp_options_vendor_class_id_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcp-options", "vendor-class-id"]

    def get_vif_dhcpv6_options_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options"]

    def get_vif_dhcpv6_options_duid(self, interface: str, vlan_id: str, duid: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options", "duid", duid]

    def get_vif_dhcpv6_options_duid_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options", "duid"]

    def get_vif_dhcpv6_options_no_release(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options", "no-release"]

    def get_vif_dhcpv6_options_parameters_only(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options", "parameters-only"]

    def get_vif_dhcpv6_options_rapid_commit(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options", "rapid-commit"]

    def get_vif_dhcpv6_options_temporary(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options", "temporary"]

    def get_vif_dhcpv6_options_pd(self, interface: str, vlan_id: str, pd_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options", "pd", pd_id]

    def get_vif_dhcpv6_options_pd_length(self, interface: str, vlan_id: str, pd_id: str, length: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options", "pd", pd_id, "length", length]

    def get_vif_dhcpv6_options_pd_length_path(self, interface: str, vlan_id: str, pd_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options", "pd", pd_id, "length"]

    def get_vif_dhcpv6_options_pd_interface(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + [
            "dhcpv6-options", "pd", pd_id, "interface", interface_name("dhcpv6-options pd interface", pd_interface),
        ]

    def get_vif_dhcpv6_options_pd_interface_address(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str, address: str) -> List[str]:
        return self.get_vif_dhcpv6_options_pd_interface(interface, vlan_id, pd_id, pd_interface) + ["address", address]

    def get_vif_dhcpv6_options_pd_interface_address_path(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str) -> List[str]:
        return self.get_vif_dhcpv6_options_pd_interface(interface, vlan_id, pd_id, pd_interface) + ["address"]

    def get_vif_dhcpv6_options_pd_interface_sla_id(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str, sla_id: str) -> List[str]:
        return self.get_vif_dhcpv6_options_pd_interface(interface, vlan_id, pd_id, pd_interface) + ["sla-id", sla_id]

    def get_vif_dhcpv6_options_pd_interface_sla_id_path(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str) -> List[str]:
        return self.get_vif_dhcpv6_options_pd_interface(interface, vlan_id, pd_id, pd_interface) + ["sla-id"]

    def get_vif_ip_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip"]

    def get_vif_ip_adjust_mss(self, interface: str, vlan_id: str, mss: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "adjust-mss", mss]

    def get_vif_ip_adjust_mss_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "adjust-mss"]

    def get_vif_ip_arp_cache_timeout(self, interface: str, vlan_id: str, timeout: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "arp-cache-timeout", timeout]

    def get_vif_ip_arp_cache_timeout_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "arp-cache-timeout"]

    def get_vif_ip_disable_arp_filter(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "disable-arp-filter"]

    def get_vif_ip_disable_forwarding(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "disable-forwarding"]

    def get_vif_ip_enable_arp_accept(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "enable-arp-accept"]

    def get_vif_ip_enable_arp_announce(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "enable-arp-announce"]

    def get_vif_ip_enable_arp_ignore(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "enable-arp-ignore"]

    def get_vif_ip_enable_directed_broadcast(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "enable-directed-broadcast"]

    def get_vif_ip_enable_proxy_arp(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "enable-proxy-arp"]

    def get_vif_ip_proxy_arp_pvlan(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "proxy-arp-pvlan"]

    def get_vif_ip_source_validation(self, interface: str, vlan_id: str, mode: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "source-validation", mode]

    def get_vif_ip_source_validation_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ip", "source-validation"]

    def get_vif_ipv6_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6"]

    def get_vif_ipv6_address_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "address"]

    def get_vif_ipv6_accept_dad(self, interface: str, vlan_id: str, count: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "accept-dad", count]

    def get_vif_ipv6_accept_dad_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "accept-dad"]

    def get_vif_ipv6_address_autoconf(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "address", "autoconf"]

    def get_vif_ipv6_address_eui64(self, interface: str, vlan_id: str, prefix: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "address", "eui64", prefix]

    def get_vif_ipv6_address_no_default_link_local(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "address", "no-default-link-local"]

    def get_vif_ipv6_adjust_mss(self, interface: str, vlan_id: str, mss: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "adjust-mss", mss]

    def get_vif_ipv6_adjust_mss_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "adjust-mss"]

    def get_vif_ipv6_base_reachable_time(self, interface: str, vlan_id: str, seconds: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "base-reachable-time", seconds]

    def get_vif_ipv6_base_reachable_time_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "base-reachable-time"]

    def get_vif_ipv6_disable_forwarding(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "disable-forwarding"]

    def get_vif_ipv6_dup_addr_detect_transmits(self, interface: str, vlan_id: str, count: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "dup-addr-detect-transmits", count]

    def get_vif_ipv6_dup_addr_detect_transmits_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "dup-addr-detect-transmits"]

    def get_vif_ipv6_source_validation(self, interface: str, vlan_id: str, mode: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "source-validation", mode]

    def get_vif_ipv6_source_validation_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "source-validation"]

    def get_vif_egress_qos(self, interface: str, vlan_id: str, mapping: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["egress-qos", mapping]

    def get_vif_egress_qos_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["egress-qos"]

    def get_vif_ingress_qos(self, interface: str, vlan_id: str, mapping: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ingress-qos", mapping]

    def get_vif_ingress_qos_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ingress-qos"]

    # ========================================================================
    # Config parsing (READ)
    # ========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .bridge_config_parse import parse_config as parse_bridge_config

        return parse_bridge_config(self, full_config)
