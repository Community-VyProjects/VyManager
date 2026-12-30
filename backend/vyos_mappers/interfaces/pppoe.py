"""
PPPoE Interface Command Mapper

Handles PPPoE (Point-to-Point Protocol over Ethernet) interface commands for VyOS.
PPPoE is used to dial up to an upstream access concentrator (typical consumer ISP
uplink) over an Ethernet/source interface, obtaining an IPv4 and/or IPv6 address.
Command paths live here; the config walk is ``pppoe_config_parse``.
"""

from typing import Any, Dict, FrozenSet, List, Tuple

from vyos_builders.value_checks import interface_name

from ..base import BaseFeatureMapper
from .ip_ranges import ADJUST_MSS_RANGE

# The lab tag regex for `interfaces pppoe <name>` (same on 1.4 and 1.5).
PPPOE_NAME_PATTERN = r"pppoe[0-9]+"

# Numeric bounds from the lab validators; ``ip_ranges`` bounds ``adjust-mss``,
# whose top fails only at apply.
RANGES: Dict[str, Dict[str, int]] = {
    # The validator takes 68, but the commit refuses an MTU below the IPv6 minimum.
    "mtu": {"min": 1280, "max": 1500},
    "mru": {"min": 128, "max": 16384},
    "default_route_distance": {"min": 1, "max": 255},
    # Seconds, as the next one.
    "holdoff": {"min": 0, "max": 86400},
    "idle_timeout": {"min": 0, "max": 86400},
    "adjust_mss": ADJUST_MSS_RANGE,
    # `numeric --non-negative` with no upper bound; 4294967295 is a chosen maximum,
    # as for pd_interface_address.
    "pd_id": {"min": 0, "max": 4294967295},
    "pd_length": {"min": 32, "max": 64},
    "pd_interface_address": {"min": 0, "max": 4294967295},
    "pd_sla_id": {"min": 0, "max": 65535},
}


class PppoeInterfaceMapper(BaseFeatureMapper):
    """PPPoE interface mapper: the leaves both lab versions have."""

    # 1.5-only leaf -> every path method under it (on the 1.5 subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        "address": ("get_address", "get_address_path"),
        "dhcpv6_no_request_dns": ("get_dhcpv6_no_request_dns",),
        "dhcpv6_no_request_domain_name": ("get_dhcpv6_no_request_domain_name",),
        "ipv6_address_interface_identifier": (
            "get_ipv6_address_interface_identifier",
            "get_ipv6_address_interface_identifier_path",
        ),
    }

    def __init__(self, version: str):
        super().__init__(version)
        self.interface_type = "pppoe"

    def versioned_nodes(self) -> FrozenSet[str]:
        """1.5-only pppoe leaves this device has.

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
            raise ValueError(f"pppoe {node} is not supported on this device")

    # ========================================================================
    # Internal helpers
    # ========================================================================

    def _base(self, interface: str) -> List[str]:
        return ["interfaces", self.interface_type, interface_name("interface", interface)]

    # ========================================================================
    # Value lists, defaults and limits (lab ``allowed:`` / ``node.def`` values)
    # ========================================================================

    def source_validation_values(self) -> List[str]:
        return ["strict", "loose", "disable"]

    def address_values(self) -> List[str]:
        """``address`` does not exist on 1.4; the 1.5 subclass lists its values."""
        return []

    def adjust_mss_keywords(self) -> List[str]:
        return ["clamp-mss-to-pmtu"]

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    def default_values(self) -> Dict[str, str]:
        """Lab ``node.def`` defaults (same on 1.4 and 1.5)."""
        return {
            "mtu": "1492",
            "default_route_distance": "1",
            "dhcpv6_pd_length": "64",
        }

    def limits(self) -> Dict[str, int]:
        """Longest value the lab validators take, in ASCII characters.

        1.4 limits the password to 128; the 1.5 subclass raises it to 512.
        """
        return {"authentication_username": 128, "authentication_password": 128}

    # ========================================================================
    # Config Parsing (for READ operations)
    # ========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .pppoe_config_parse import parse_config as parse_pppoe_config

        return parse_pppoe_config(self, full_config)

    # ========================================================================
    # Basic Interface
    # ========================================================================

    def get_interface(self, interface: str) -> List[str]:
        return self._base(interface)

    def get_description(self, interface: str, description: str) -> List[str]:
        return self._base(interface) + ["description", description]

    def get_description_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["description"]

    def get_disable(self, interface: str) -> List[str]:
        return self._base(interface) + ["disable"]

    def get_access_concentrator(self, interface: str, name: str) -> List[str]:
        return self._base(interface) + ["access-concentrator", name]

    def get_access_concentrator_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["access-concentrator"]

    def get_service_name(self, interface: str, name: str) -> List[str]:
        return self._base(interface) + ["service-name", name]

    def get_service_name_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["service-name"]

    def get_source_interface(self, interface: str, source: str) -> List[str]:
        return self._base(interface) + ["source-interface", interface_name("source-interface", source)]

    def get_source_interface_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["source-interface"]

    def get_vrf(self, interface: str, vrf: str) -> List[str]:
        return self._base(interface) + ["vrf", vrf]

    def get_vrf_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["vrf"]

    def get_redirect(self, interface: str, destination: str) -> List[str]:
        return self._base(interface) + ["redirect", interface_name("redirect", destination)]

    def get_redirect_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["redirect"]

    # ========================================================================
    # Connection / Timer behavior
    # ========================================================================

    def get_connect_on_demand(self, interface: str) -> List[str]:
        return self._base(interface) + ["connect-on-demand"]

    def get_default_route_distance(self, interface: str, distance: str) -> List[str]:
        return self._base(interface) + ["default-route-distance", distance]

    def get_default_route_distance_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["default-route-distance"]

    def get_no_default_route(self, interface: str) -> List[str]:
        return self._base(interface) + ["no-default-route"]

    def get_no_peer_dns(self, interface: str) -> List[str]:
        return self._base(interface) + ["no-peer-dns"]

    def get_holdoff(self, interface: str, seconds: str) -> List[str]:
        return self._base(interface) + ["holdoff", seconds]

    def get_holdoff_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["holdoff"]

    def get_idle_timeout(self, interface: str, seconds: str) -> List[str]:
        return self._base(interface) + ["idle-timeout", seconds]

    def get_idle_timeout_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["idle-timeout"]

    def get_host_uniq(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["host-uniq", value]

    def get_host_uniq_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["host-uniq"]

    def get_mtu(self, interface: str, mtu: str) -> List[str]:
        return self._base(interface) + ["mtu", mtu]

    def get_mtu_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mtu"]

    def get_mru(self, interface: str, mru: str) -> List[str]:
        return self._base(interface) + ["mru", mru]

    def get_mru_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mru"]

    def get_local_address(self, interface: str, address: str) -> List[str]:
        return self._base(interface) + ["local-address", address]

    def get_local_address_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["local-address"]

    def get_remote_address(self, interface: str, address: str) -> List[str]:
        return self._base(interface) + ["remote-address", address]

    def get_remote_address_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["remote-address"]

    # ========================================================================
    # Authentication
    # ========================================================================

    def get_authentication_username(self, interface: str, username: str) -> List[str]:
        return self._base(interface) + ["authentication", "username", username]

    def get_authentication_username_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["authentication", "username"]

    def get_authentication_password(self, interface: str, password: str) -> List[str]:
        return self._base(interface) + ["authentication", "password", password]

    def get_authentication_password_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["authentication", "password"]

    def get_authentication_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["authentication"]

    # ========================================================================
    # DHCPv6 options
    # ========================================================================

    def get_dhcpv6_options_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options"]

    def get_dhcpv6_duid(self, interface: str, duid: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "duid", duid]

    def get_dhcpv6_duid_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "duid"]

    def get_dhcpv6_no_release(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "no-release"]

    def get_dhcpv6_parameters_only(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "parameters-only"]

    def get_dhcpv6_rapid_commit(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "rapid-commit"]

    def get_dhcpv6_temporary(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "temporary"]

    # --- DHCPv6 Prefix Delegation ---
    def get_dhcpv6_pd_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "pd"]

    def get_dhcpv6_pd_instance(self, interface: str, instance: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "pd", instance]

    def get_dhcpv6_pd_length(self, interface: str, instance: str, length: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "pd", instance, "length", length]

    def get_dhcpv6_pd_length_path(self, interface: str, instance: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "pd", instance, "length"]

    def get_dhcpv6_pd_interface(self, interface: str, instance: str, delegated_iface: str) -> List[str]:
        return self._base(interface) + [
            "dhcpv6-options", "pd", instance, "interface", interface_name("dhcpv6-options pd interface", delegated_iface),
        ]

    def get_dhcpv6_pd_interface_path(self, interface: str, instance: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "pd", instance, "interface"]

    def get_dhcpv6_pd_interface_address(self, interface: str, instance: str, delegated_iface: str, address: str) -> List[str]:
        return self.get_dhcpv6_pd_interface(interface, instance, delegated_iface) + ["address", address]

    def get_dhcpv6_pd_interface_address_path(self, interface: str, instance: str, delegated_iface: str) -> List[str]:
        return self.get_dhcpv6_pd_interface(interface, instance, delegated_iface) + ["address"]

    def get_dhcpv6_pd_interface_sla_id(self, interface: str, instance: str, delegated_iface: str, sla_id: str) -> List[str]:
        return self.get_dhcpv6_pd_interface(interface, instance, delegated_iface) + ["sla-id", sla_id]

    def get_dhcpv6_pd_interface_sla_id_path(self, interface: str, instance: str, delegated_iface: str) -> List[str]:
        return self.get_dhcpv6_pd_interface(interface, instance, delegated_iface) + ["sla-id"]

    # ========================================================================
    # IP (IPv4) settings
    # ========================================================================

    def get_ip_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip"]

    def get_ip_adjust_mss(self, interface: str, mss: str) -> List[str]:
        return self._base(interface) + ["ip", "adjust-mss", mss]

    def get_ip_adjust_mss_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "adjust-mss"]

    def get_ip_disable_forwarding(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "disable-forwarding"]

    def get_ip_source_validation(self, interface: str, mode: str) -> List[str]:
        return self._base(interface) + ["ip", "source-validation", mode]

    def get_ip_source_validation_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "source-validation"]

    # ========================================================================
    # IPv6 settings
    # ========================================================================

    def get_ipv6_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6"]

    def get_ipv6_adjust_mss(self, interface: str, mss: str) -> List[str]:
        return self._base(interface) + ["ipv6", "adjust-mss", mss]

    def get_ipv6_adjust_mss_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "adjust-mss"]

    def get_ipv6_disable_forwarding(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "disable-forwarding"]

    def get_ipv6_address_autoconf(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "autoconf"]

    def get_ipv6_address_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address"]

    # ========================================================================
    # Mirror
    # ========================================================================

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
