"""
VXLAN Interface Command Mapper

Handles command path generation for interfaces vxlan configuration.
Common paths shared between VyOS 1.4 and 1.5; the config walk is
``vxlan_config_parse``.

Config tree:
  interfaces vxlan/<NAME>/
    address          (multi, ipv4net/ipv6net)
    description      (txt)
    disable          (flag)
    gpe              (flag)
    group            (multicast address)
    ip/              (various IPv4 settings)
    ipv6/            (various IPv6 settings)
    mac              (macaddr)
    mirror/          (ingress/egress)
    mtu              (1200-16000)
    parameters/      (external, ip, ipv6, neighbor-suppress, nolearning, vni-filter)
    port             (1-65535)
    redirect         (interface)
    remote           (multi, ip address)
    source-address   (ip address)
    source-interface (interface)
    vlan-to-vni/<VLAN>/
      vni            (0-16777214)
    vni              (0-16777214)
    vrf              (txt)
"""

from typing import Any, Dict, FrozenSet, List, Tuple

from vyos_builders.value_checks import interface_name

from ..base import BaseFeatureMapper
from .ip_ranges import ADJUST_MSS_RANGE, DAD_TRANSMITS_RANGE

# The lab tag regex for `interfaces vxlan <name>` (same on 1.4 and 1.5).
VXLAN_NAME_PATTERN = r"vxlan[0-9]+"

# Numeric bounds from the lab validators (same on 1.4 and 1.5).
RANGES: Dict[str, Dict[str, int]] = {
    "mtu": {"min": 1200, "max": 16000},
    # ``vni`` and ``vlan-to-vni <id> vni``.
    "vni": {"min": 0, "max": 16777214},
    "vlan_id": {"min": 0, "max": 4094},
    "port": {"min": 1, "max": 65535},
    "parameters_ip_tos": {"min": 0, "max": 99},
    "parameters_ip_ttl": {"min": 0, "max": 255},
    "adjust_mss": ADJUST_MSS_RANGE,
    "arp_cache_timeout": {"min": 1, "max": 86400},
    "base_reachable_time": {"min": 1, "max": 86400},
    "dup_addr_detect_transmits": DAD_TRANSMITS_RANGE,
}


class VxlanInterfaceMapper(BaseFeatureMapper):
    """Mapper for VXLAN interface commands shared by VyOS 1.4 and 1.5."""

    # ========================================================================
    # Core
    # ========================================================================

    # Each 1.5-only CLI node and every path method under it.
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        "ipv6_address_interface_identifier": (
            "get_ipv6_address_interface_identifier",
            "get_ipv6_address_interface_identifier_path",
        ),
        "vlan_to_vni_description": (
            "get_vlan_to_vni_description",
            "get_vlan_to_vni_description_path",
        ),
    }

    def versioned_nodes(self) -> FrozenSet[str]:
        """1.5-only vxlan leaves this device has.

        IPv6 address interface-identifier and the vlan-to-vni description live
        on the 1.5 subclass as path methods. Capabilities and builder ops read
        this set instead of the version string.
        """
        return frozenset(
            node
            for node, methods in self._VERSIONED_NODES.items()
            if all(callable(getattr(self, method, None)) for method in methods)
        )

    def require_node(self, node: str) -> None:
        if node not in self.versioned_nodes():
            raise ValueError(f"vxlan {node} is not supported on this device")

    # ========================================================================
    # Value lists (lab ``allowed:`` / ``val_help`` values, same on 1.4 and 1.5)
    # ========================================================================

    def source_validation_values(self) -> List[str]:
        return ["strict", "loose", "disable"]

    def adjust_mss_keywords(self) -> List[str]:
        return ["clamp-mss-to-pmtu"]

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    def address_allows_ipv6_network(self) -> bool:
        """1.4 validates ``address`` as ``ip-host``: an IPv6 address whose host
        bits are all zero below /127 is rejected. The 1.5 subclass accepts it."""
        return False

    def ipv6_accept_dad_values(self) -> List[str]:
        return ["0", "1", "2"]

    def parameters_ip_df_values(self) -> List[str]:
        return ["set", "unset", "inherit"]

    def default_values(self) -> Dict[str, str]:
        """Lab ``node.def`` defaults (same on 1.4 and 1.5)."""
        return {"port": "4789"}

    def supports_gpe(self) -> bool:
        """Whether a ``gpe`` set can commit on this device.

        Both labs have the leaf, but the 1.4 verify looks for ``external`` at
        the interface root instead of under ``parameters``, so ``gpe`` with
        ``parameters external`` fails the 1.4 commit; 1.5 commits it.
        """
        return False

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .vxlan_config_parse import parse_config as parse_vxlan_config

        return parse_vxlan_config(self, full_config)

    def _base(self, interface: str) -> List[str]:
        return ["interfaces", "vxlan", interface_name("interface", interface)]

    # ========================================================================
    # Interface-level Paths
    # ========================================================================

    def get_interface_path(self, interface: str) -> List[str]:
        return self._base(interface)

    def get_address(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["address", value]

    def get_address_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["address"]

    def get_description(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["description", value]

    def get_description_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["description"]

    def get_disable_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["disable"]

    def get_gpe_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["gpe"]

    def get_group(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["group", value]

    def get_group_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["group"]

    def get_mac(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["mac", value]

    def get_mac_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mac"]

    def get_mtu(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["mtu", value]

    def get_mtu_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mtu"]

    def get_port(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["port", value]

    def get_port_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["port"]

    def get_redirect(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["redirect", interface_name("redirect", value)]

    def get_redirect_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["redirect"]

    def get_remote(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["remote", value]

    def get_remote_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["remote"]

    def get_source_address(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["source-address", value]

    def get_source_address_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["source-address"]

    def get_source_interface(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["source-interface", interface_name("source-interface", value)]

    def get_source_interface_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["source-interface"]

    def get_vni(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["vni", value]

    def get_vni_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["vni"]

    def get_vrf(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["vrf", value]

    def get_vrf_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["vrf"]

    # ========================================================================
    # IP Settings Paths
    # ========================================================================

    def get_ip_adjust_mss(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["ip", "adjust-mss", value]

    def get_ip_adjust_mss_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "adjust-mss"]

    def get_ip_arp_cache_timeout(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["ip", "arp-cache-timeout", value]

    def get_ip_arp_cache_timeout_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "arp-cache-timeout"]

    def get_ip_disable_arp_filter_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "disable-arp-filter"]

    def get_ip_disable_forwarding_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "disable-forwarding"]

    def get_ip_enable_arp_accept_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "enable-arp-accept"]

    def get_ip_enable_arp_announce_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "enable-arp-announce"]

    def get_ip_enable_arp_ignore_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "enable-arp-ignore"]

    def get_ip_enable_directed_broadcast_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "enable-directed-broadcast"]

    def get_ip_enable_proxy_arp_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "enable-proxy-arp"]

    def get_ip_proxy_arp_pvlan_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "proxy-arp-pvlan"]

    def get_ip_source_validation(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["ip", "source-validation", value]

    def get_ip_source_validation_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "source-validation"]

    # ========================================================================
    # IPv6 Settings Paths
    # ========================================================================

    def get_ipv6_accept_dad(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["ipv6", "accept-dad", value]

    def get_ipv6_accept_dad_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "accept-dad"]

    def get_ipv6_address_autoconf_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "autoconf"]

    def get_ipv6_address_eui64(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "eui64", value]

    def get_ipv6_address_eui64_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "eui64"]

    def get_ipv6_address_no_default_link_local_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "no-default-link-local"]

    def get_ipv6_adjust_mss(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["ipv6", "adjust-mss", value]

    def get_ipv6_adjust_mss_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "adjust-mss"]

    def get_ipv6_base_reachable_time(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["ipv6", "base-reachable-time", value]

    def get_ipv6_base_reachable_time_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "base-reachable-time"]

    def get_ipv6_disable_forwarding_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "disable-forwarding"]

    def get_ipv6_dup_addr_detect_transmits(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["ipv6", "dup-addr-detect-transmits", value]

    def get_ipv6_dup_addr_detect_transmits_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "dup-addr-detect-transmits"]

    def get_ipv6_source_validation(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["ipv6", "source-validation", value]

    def get_ipv6_source_validation_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "source-validation"]

    # ========================================================================
    # Mirror Paths
    # ========================================================================

    def get_mirror_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mirror"]

    def get_mirror_egress(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["mirror", "egress", interface_name("mirror egress", value)]

    def get_mirror_egress_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mirror", "egress"]

    def get_mirror_ingress(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["mirror", "ingress", interface_name("mirror ingress", value)]

    def get_mirror_ingress_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mirror", "ingress"]

    # ========================================================================
    # Parameters Paths
    # ========================================================================

    def get_parameters_external_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["parameters", "external"]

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

    def get_parameters_ipv6_flowlabel(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["parameters", "ipv6", "flowlabel", value]

    def get_parameters_ipv6_flowlabel_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["parameters", "ipv6", "flowlabel"]

    def get_parameters_neighbor_suppress_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["parameters", "neighbor-suppress"]

    def get_parameters_nolearning_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["parameters", "nolearning"]

    def get_parameters_vni_filter_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["parameters", "vni-filter"]

    # ========================================================================
    # VLAN-to-VNI Paths
    # ========================================================================

    def get_vlan_to_vni_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._base(interface) + ["vlan-to-vni", vlan_id]

    def get_vlan_to_vni_all_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["vlan-to-vni"]

    def get_vlan_to_vni_vni(self, interface: str, vlan_id: str, value: str) -> List[str]:
        return self._base(interface) + ["vlan-to-vni", vlan_id, "vni", value]

    def get_vlan_to_vni_vni_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._base(interface) + ["vlan-to-vni", vlan_id, "vni"]
