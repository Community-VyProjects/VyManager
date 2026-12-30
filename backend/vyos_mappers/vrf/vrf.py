"""
VRF Command Mapper

Handles command path generation for VRF (Virtual Routing and Forwarding) configuration.
The shared class is the VyOS 1.4 tree: it names the feature trees only 1.5 has
and returns the 1.4 ``ip``/``ipv6 protocol`` values. The 1.5 subclass in
``vrf_versions`` turns those trees on and returns its own protocol values and
name rule.
"""

from typing import Any, Dict, FrozenSet, List, Tuple

from vyos_builders.value_checks import supported

from ..base import BaseFeatureMapper
from ..vrf_names import VRF_NAME_COMMITS_V1_4, VRF_RESERVED_NAMES


class VrfMapper(BaseFeatureMapper):
    """VRF paths for both labs, with the VyOS 1.4 version-only values."""

    # Feature trees below ``vrf name <vrf>`` only one version has, keyed by
    # the VRF builder's feature key. A tree not listed here (static, and the
    # other routing protocols) is on both labs.
    _VERSIONED_FEATURES: Dict[str, str] = {
        "failover": "protocols failover",
        "rpki": "protocols rpki",
        "dhcp": "service dhcp-server",
        "dhcpv6": "service dhcpv6-server",
    }

    # ========================================================================
    # Core
    # ========================================================================

    def versioned_nodes(self) -> FrozenSet[str]:
        """Version-only trees below ``vrf name <vrf>`` this device has.

        The version subclass lists its trees. Capabilities and the builder
        read this set instead of the version string.
        """
        return frozenset()

    def supports_feature(self, feature: str) -> bool:
        """Whether this device has the VRF tree of builder key ``feature``."""
        node = self._VERSIONED_FEATURES.get(feature)
        return node is None or node in self.versioned_nodes()

    def require_feature(self, feature: str) -> None:
        if not self.supports_feature(feature):
            node = self._VERSIONED_FEATURES[feature]
            raise ValueError(f"vrf {node} is not supported on this device")

    def require_protocol(self, family: str, protocol: str) -> None:
        """Reject an ``ip``/``ipv6 protocol`` value this device does not accept."""
        allowed = self.ip_protocols() if family == "ip" else self.ipv6_protocols()
        supported(f"vrf {family} protocol", protocol, allowed)

    # ========================================================================
    # Lab rules of the instance leaves
    # ========================================================================

    def vrf_name_characters(self) -> str:
        """Regex a whole instance name has to match on this version."""
        return VRF_NAME_COMMITS_V1_4

    def reserved_names(self) -> Tuple[str, ...]:
        """Names the validator takes and the commit refuses, the same on both labs."""
        return tuple(sorted(VRF_RESERVED_NAMES))

    def reserved_tables(self) -> Tuple[int, ...]:
        """Tables inside the ``table`` range the commit refuses: 254 is the main table."""
        return (254,)

    def ranges(self) -> Dict[str, Dict[str, int]]:
        """Bounds of the numeric leaves.

        ``vni``: the template takes 0, but FRR refuses the rendered line, so
        the commit fails.
        """
        return {
            "table": {"min": 100, "max": 65535},
            "vni": {"min": 1, "max": 16777214},
        }

    def parse_config(self, full_config: Any) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_vrf_config

        return parse_vrf_config(self, full_config)

    # ========================================================================
    # Global VRF Paths
    # ========================================================================

    def get_bind_to_all(self) -> List[str]:
        return ["vrf", "bind-to-all"]

    # ========================================================================
    # VRF Instance Paths
    # ========================================================================

    def get_vrf_path(self, name: str) -> List[str]:
        return ["vrf", "name", name]

    def get_vrf_protocol(self, name: str, protocol: str) -> List[str]:
        return ["vrf", "name", name, "protocols", protocol]

    def get_vrf_subtree(self, name: str, path: List[str]) -> List[str]:
        """A global feature path (``protocols ospf ...``) under the instance."""
        return ["vrf", "name", name, *path]

    def get_vrf_description(self, name: str, value: str) -> List[str]:
        return ["vrf", "name", name, "description", value]

    def get_vrf_description_delete(self, name: str) -> List[str]:
        return ["vrf", "name", name, "description"]

    def get_vrf_disable(self, name: str) -> List[str]:
        return ["vrf", "name", name, "disable"]

    def get_vrf_table(self, name: str, value: str) -> List[str]:
        return ["vrf", "name", name, "table", value]

    def get_vrf_table_delete(self, name: str) -> List[str]:
        return ["vrf", "name", name, "table"]

    def get_vrf_vni(self, name: str, value: str) -> List[str]:
        return ["vrf", "name", name, "vni", value]

    def get_vrf_vni_delete(self, name: str) -> List[str]:
        return ["vrf", "name", name, "vni"]

    # ========================================================================
    # IP Settings
    # ========================================================================

    def get_vrf_ip_disable_forwarding(self, name: str) -> List[str]:
        return ["vrf", "name", name, "ip", "disable-forwarding"]

    def get_vrf_ip_nht_no_resolve_via_default(self, name: str) -> List[str]:
        return ["vrf", "name", name, "ip", "nht", "no-resolve-via-default"]

    def ip_protocols(self) -> List[str]:
        """``vrf name <vrf> ip protocol`` values this device accepts."""
        return [
            "any", "babel", "bgp", "connected", "eigrp", "isis",
            "kernel", "ospf", "rip", "static", "table",
        ]

    def get_vrf_ip_protocol_route_map(self, name: str, protocol: str, route_map: str) -> List[str]:
        return ["vrf", "name", name, "ip", "protocol", protocol, "route-map", route_map]

    def get_vrf_ip_protocol_route_map_delete(self, name: str, protocol: str) -> List[str]:
        """The whole ``protocol <p>`` tag: without its route-map the commit fails on both labs."""
        return ["vrf", "name", name, "ip", "protocol", protocol]

    # ========================================================================
    # IPv6 Settings
    # ========================================================================

    def get_vrf_ipv6_disable_forwarding(self, name: str) -> List[str]:
        return ["vrf", "name", name, "ipv6", "disable-forwarding"]

    def get_vrf_ipv6_nht_no_resolve_via_default(self, name: str) -> List[str]:
        return ["vrf", "name", name, "ipv6", "nht", "no-resolve-via-default"]

    def ipv6_protocols(self) -> List[str]:
        """``vrf name <vrf> ipv6 protocol`` values this device accepts."""
        return [
            "any", "babel", "bgp", "connected", "isis",
            "kernel", "ospfv3", "ripng", "static", "table",
        ]

    def get_vrf_ipv6_protocol_route_map(self, name: str, protocol: str, route_map: str) -> List[str]:
        return ["vrf", "name", name, "ipv6", "protocol", protocol, "route-map", route_map]

    def get_vrf_ipv6_protocol_route_map_delete(self, name: str, protocol: str) -> List[str]:
        """The whole ``protocol <p>`` tag: without its route-map the commit fails on both labs."""
        return ["vrf", "name", name, "ipv6", "protocol", protocol]
