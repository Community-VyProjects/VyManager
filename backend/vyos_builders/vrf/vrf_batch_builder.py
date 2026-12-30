"""
VRF Batch Builder

Provides all batch operations for VRF (Virtual Routing and Forwarding) configuration.
Handles version-specific differences through the mapper layer.

Prefixes global feature builders for OSPF, OSPFv3, ISIS, BGP, static,
failover, RPKI, DHCP, and DHCPv6 (vrf name <vrf> + the global feature tree).
"""

from typing import Dict, Any, cast
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.dhcp_server.dhcp_server import DHCPServerMapper
from vyos_mappers.dhcpv6_server.dhcpv6_server import DHCPv6ServerMapper
from vyos_mappers.static_routes.static_routes import IPV4_SEGMENTS, SOURCE_PROFILE, StaticRoutesMapper
from vyos_mappers.vrf import VrfMapper
from .vrf_protocol import (
    ArityError,
    parse_vrf_protocol_op,
    run_vrf_protocol_op,
    vrf_protocol_capabilities,
    vrf_protocol_op_exists,
)
from vyos_builders.base import BatchBuilder
from vyos_builders.value_checks import (
    DESCRIPTION_MAX_LENGTH,
    VRF_NAME_MAX_LENGTH,
    VRF_RESERVED_PREFIXES,
    description,
    number,
    route_map_name,
    vrf_name,
)


class VrfBatchBuilder(BatchBuilder):
    """Complete batch builder for VRF operations."""

    def __init__(self, version: str):
        super().__init__(version)
        self.mapper_key = "vrf"
        self.mappers = CommandMapperRegistry.get_mappers(
            (
                "vrf",
                "static_routes",
                "dhcp_server",
                "dhcpv6_server",
            ),
            version,
        )

    @property
    def m(self) -> VrfMapper:
        return cast(VrfMapper, self.mappers[self.mapper_key])

    def _checked_name(self, name: str) -> str:
        """``name`` when an instance on this device can have it, else ValueError.

        Every op names its instance, a delete too: a name the lab refuses is
        on no device.
        """
        vrf_name("vrf name", name, self.m.vrf_name_characters())
        if name in self.m.reserved_names():
            raise ValueError(f"vrf name {name} is reserved")
        return name

    def __getattr__(self, name: str):
        parsed = parse_vrf_protocol_op(name)
        if parsed is None:
            raise AttributeError(name)
        verb, proto, suffix = parsed
        if not vrf_protocol_op_exists(self, verb, proto, suffix):
            raise AttributeError(name)

        def _op(vrf_name: str, value: str | None = None) -> "VrfBatchBuilder":
            try:
                return run_vrf_protocol_op(self, verb, proto, suffix, vrf_name, value)
            except ArityError as e:
                raise ArityError(f"Operation {name} {e}") from e

        return _op

    # ========================================================================
    # Global VRF Operations
    # ========================================================================

    def set_bind_to_all(self) -> "VrfBatchBuilder":
        path = self.m.get_bind_to_all()
        return self.add_set(path)

    def delete_bind_to_all(self) -> "VrfBatchBuilder":
        path = self.m.get_bind_to_all()
        return self.add_delete(path)

    # ========================================================================
    # VRF Instance Operations
    # ========================================================================

    def set_vrf(self, name: str) -> "VrfBatchBuilder":
        path = self.m.get_vrf_path(self._checked_name(name))
        return self.add_set(path)

    def delete_vrf(self, name: str) -> "VrfBatchBuilder":
        path = self.m.get_vrf_path(self._checked_name(name))
        return self.add_delete(path)

    def set_vrf_description(self, name: str, value: str) -> "VrfBatchBuilder":
        path = self.m.get_vrf_description(self._checked_name(name), description(value))
        return self.add_set(path)

    def delete_vrf_description(self, name: str) -> "VrfBatchBuilder":
        path = self.m.get_vrf_description_delete(self._checked_name(name))
        return self.add_delete(path)

    def set_vrf_disable(self, name: str) -> "VrfBatchBuilder":
        path = self.m.get_vrf_disable(self._checked_name(name))
        return self.add_set(path)

    def delete_vrf_disable(self, name: str) -> "VrfBatchBuilder":
        path = self.m.get_vrf_disable(self._checked_name(name))
        return self.add_delete(path)

    def set_vrf_table(self, name: str, value: str) -> "VrfBatchBuilder":
        name = self._checked_name(name)
        # `ip` reads a leading zero as octal: `0201` commits and creates table 129.
        table = number("vrf table", value, self.m.ranges()["table"])
        if int(table) in self.m.reserved_tables():
            raise ValueError(f"vrf table {table} is reserved")
        path = self.m.get_vrf_table(name, table)
        return self.add_set(path)

    def delete_vrf_table(self, name: str) -> "VrfBatchBuilder":
        path = self.m.get_vrf_table_delete(self._checked_name(name))
        return self.add_delete(path)

    def set_vrf_vni(self, name: str, value: str) -> "VrfBatchBuilder":
        path = self.m.get_vrf_vni(self._checked_name(name), number("vrf vni", value, self.m.ranges()["vni"]))
        return self.add_set(path)

    def delete_vrf_vni(self, name: str) -> "VrfBatchBuilder":
        path = self.m.get_vrf_vni_delete(self._checked_name(name))
        return self.add_delete(path)

    # ========================================================================
    # IP Settings
    # ========================================================================

    def set_vrf_ip_disable_forwarding(self, name: str) -> "VrfBatchBuilder":
        path = self.m.get_vrf_ip_disable_forwarding(self._checked_name(name))
        return self.add_set(path)

    def delete_vrf_ip_disable_forwarding(self, name: str) -> "VrfBatchBuilder":
        path = self.m.get_vrf_ip_disable_forwarding(self._checked_name(name))
        return self.add_delete(path)

    def set_vrf_ip_nht_no_resolve_via_default(self, name: str) -> "VrfBatchBuilder":
        path = self.m.get_vrf_ip_nht_no_resolve_via_default(self._checked_name(name))
        return self.add_set(path)

    def delete_vrf_ip_nht_no_resolve_via_default(self, name: str) -> "VrfBatchBuilder":
        path = self.m.get_vrf_ip_nht_no_resolve_via_default(self._checked_name(name))
        return self.add_delete(path)

    def set_vrf_ip_protocol_route_map(self, name: str, value: str) -> "VrfBatchBuilder":
        """Set IP protocol route-map. Value format: 'protocol,route-map-name'."""
        protocol, _, route_map = value.partition(",")
        if not protocol or not route_map:
            raise ArityError("Operation set_vrf_ip_protocol_route_map requires 'protocol,route-map'")
        self.m.require_protocol("ip", protocol)
        name = self._checked_name(name)
        path = self.m.get_vrf_ip_protocol_route_map(name, protocol, route_map_name("route-map", route_map))
        return self.add_set(path)

    def delete_vrf_ip_protocol_route_map(self, name: str, value: str) -> "VrfBatchBuilder":
        """Delete IP protocol route-map. Value is the protocol name."""
        self.m.require_protocol("ip", value)
        path = self.m.get_vrf_ip_protocol_route_map_delete(self._checked_name(name), value)
        return self.add_delete(path)

    # ========================================================================
    # IPv6 Settings
    # ========================================================================

    def set_vrf_ipv6_disable_forwarding(self, name: str) -> "VrfBatchBuilder":
        path = self.m.get_vrf_ipv6_disable_forwarding(self._checked_name(name))
        return self.add_set(path)

    def delete_vrf_ipv6_disable_forwarding(self, name: str) -> "VrfBatchBuilder":
        path = self.m.get_vrf_ipv6_disable_forwarding(self._checked_name(name))
        return self.add_delete(path)

    def set_vrf_ipv6_nht_no_resolve_via_default(self, name: str) -> "VrfBatchBuilder":
        path = self.m.get_vrf_ipv6_nht_no_resolve_via_default(self._checked_name(name))
        return self.add_set(path)

    def delete_vrf_ipv6_nht_no_resolve_via_default(self, name: str) -> "VrfBatchBuilder":
        path = self.m.get_vrf_ipv6_nht_no_resolve_via_default(self._checked_name(name))
        return self.add_delete(path)

    def set_vrf_ipv6_protocol_route_map(self, name: str, value: str) -> "VrfBatchBuilder":
        """Set IPv6 protocol route-map. Value format: 'protocol,route-map-name'."""
        protocol, _, route_map = value.partition(",")
        if not protocol or not route_map:
            raise ArityError("Operation set_vrf_ipv6_protocol_route_map requires 'protocol,route-map'")
        self.m.require_protocol("ipv6", protocol)
        name = self._checked_name(name)
        path = self.m.get_vrf_ipv6_protocol_route_map(name, protocol, route_map_name("route-map", route_map))
        return self.add_set(path)

    def delete_vrf_ipv6_protocol_route_map(self, name: str, value: str) -> "VrfBatchBuilder":
        """Delete IPv6 protocol route-map. Value is the protocol name."""
        self.m.require_protocol("ipv6", value)
        path = self.m.get_vrf_ipv6_protocol_route_map_delete(self._checked_name(name), value)
        return self.add_delete(path)

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        vrf_mapper = self.m
        static_mapper = cast(StaticRoutesMapper, self.mappers["static_routes"])
        dhcp_mapper = cast(DHCPServerMapper, self.mappers["dhcp_server"])
        dhcpv6_mapper = cast(DHCPv6ServerMapper, self.mappers["dhcpv6_server"])

        return {
            "version": self.version,
            "features": {
                "vrf_instances": {
                    "supported": True,
                    "description": "VRF instance management (create, delete, configure)",
                },
                "bind_to_all": {
                    "supported": True,
                    "description": "Bind services to all VRFs",
                },
                "vni": {
                    "supported": True,
                    "description": "VXLAN Network Identifier assignment",
                },
                "ip_settings": {
                    "supported": True,
                    "description": "IPv4 forwarding and NHT settings per VRF",
                },
                "ipv6_settings": {
                    "supported": True,
                    "description": "IPv6 forwarding and NHT settings per VRF",
                },
                "protocol_route_maps": {
                    "supported": True,
                    "description": "Per-protocol route-map assignment in VRF",
                    "ip_protocols": vrf_mapper.ip_protocols(),
                    "ipv6_protocols": vrf_mapper.ipv6_protocols(),
                },
                "static_routes": {
                    "supported": True,
                    "description": "Static route configuration within VRF (IPv4 and IPv6)",
                },
                "rpki": {
                    "supported": vrf_mapper.supports_feature("rpki"),
                    "description": "RPKI configuration within VRF (VyOS 1.5+ only)",
                },
                "failover": {
                    "supported": vrf_mapper.supports_feature("failover"),
                    "description": "Failover route configuration within VRF (VyOS 1.5+ only)",
                },
                "ospf": {
                    "supported": True,
                    "description": "OSPF configuration within VRF",
                },
                "ospfv3": {
                    "supported": True,
                    "description": "OSPFv3 configuration within VRF",
                },
                "isis": {
                    "supported": True,
                    "description": "IS-IS configuration within VRF",
                },
                "bgp": {
                    "supported": True,
                    "description": "BGP configuration within VRF",
                },
                "dhcp_server": {
                    "supported": vrf_mapper.supports_feature("dhcp"),
                    "description": "DHCP server configuration within VRF (VyOS 1.5+ only)",
                },
                "dhcpv6_server": {
                    "supported": vrf_mapper.supports_feature("dhcpv6"),
                    "description": "DHCPv6 server configuration within VRF (VyOS 1.5+ only)",
                },
                "static_route_ipv4_segments": {
                    "supported": static_mapper.supports_node(IPV4_SEGMENTS),
                    "description": "SRv6 segments on IPv4 static route next-hops and interfaces",
                },
                "static_route_bfd_source_profile": {
                    "supported": static_mapper.supports_node(SOURCE_PROFILE),
                    "description": "BFD profile per static route multi-hop source address",
                },
                "static_route_dhcp_interface_multi": {
                    "supported": static_mapper.dhcp_interface_multi(),
                    "description": "Several DHCP interfaces per IPv4 static route (one on 1.4)",
                },
            },
            # Lab rules of the instance leaves, for the create and settings forms.
            "instance": {
                "name_max_length": VRF_NAME_MAX_LENGTH,
                "name_pattern": vrf_mapper.vrf_name_characters(),
                "reserved_names": list(vrf_mapper.reserved_names()),
                "reserved_prefixes": list(VRF_RESERVED_PREFIXES),
                "reserved_tables": list(vrf_mapper.reserved_tables()),
                "description_max_length": DESCRIPTION_MAX_LENGTH,
            },
            "ranges": vrf_mapper.ranges(),
            # `vrf name <vrf> protocols static` has the global route and route6 trees only.
            "static": {"ranges": static_mapper.route_ranges()},
            # The VRF DHCP and DHCPv6 trees are the global ones; None where the device has no such tree.
            "dhcp": (
                {
                    "ranges": {**dhcp_mapper.option_ranges(), **dhcp_mapper.ranges()},
                    "values": {
                        "ha_mode": dhcp_mapper.failover_modes(),
                        "ha_status": dhcp_mapper.failover_statuses(),
                        "ddns_toggle": dhcp_mapper.ddns_toggle_values(),
                        "ddns_replace_client_name": dhcp_mapper.ddns_replace_client_name_values(),
                    },
                }
                if vrf_mapper.supports_feature("dhcp")
                else None
            ),
            "dhcpv6": {"ranges": dhcpv6_mapper.ranges()} if vrf_mapper.supports_feature("dhcpv6") else None,
            # VRF OSPF, OSPFv3, IS-IS, BGP, RPKI and failover ops run the global
            # builders, so the VRF tabs read those builders' capabilities as
            # they hold below a VRF.
            "ospf": vrf_protocol_capabilities("ospf", self.version),
            "ospfv3": vrf_protocol_capabilities("ospfv3", self.version),
            "isis": vrf_protocol_capabilities("isis", self.version),
            "bgp": vrf_protocol_capabilities("bgp", self.version),
            "rpki": vrf_protocol_capabilities("rpki", self.version),
            "failover": vrf_protocol_capabilities("failover", self.version),
        }
