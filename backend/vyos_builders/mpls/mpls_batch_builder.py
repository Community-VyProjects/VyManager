"""
MPLS Batch Builder

Generates VyOS set/delete operations for the MPLS protocol and its
LDP (Label Distribution Protocol) sub-configuration.

protocols mpls has the same leaves on VyOS 1.4 and 1.5; the allowed values
come from the mapper.

Multi-argument builder methods receive their arguments comma-separated from
the router (e.g. set_ldp_neighbor_password -> "192.0.2.1,secret"). The last
argument keeps any further commas, so a password with a comma is preserved.
"""

from typing import Dict, Any, cast
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.mpls import MplsMapper
from vyos_builders.base import BatchBuilder

# val_help on both labs. ttl-security also allows `disable`, but that value
# fails at apply on both labs (the FRR template reads it as a dict), so the
# screen offers only a hop count.
MAXIMUM_TTL_RANGE = {"min": 1, "max": 255}
TIMER_RANGE = {"min": 1, "max": 65535}
SESSION_HOLDTIME_RANGE = {"min": 15, "max": 65535}
TTL_SECURITY_HOPS_RANGE = {"min": 1, "max": 254}
ACCESS_LIST_RANGE = {"min": 1, "max": 2699}


class MplsBatchBuilder(BatchBuilder):
    def __init__(self, version: str):
        super().__init__(version)
        self.m = cast(MplsMapper, CommandMapperRegistry.get_mapper("mpls", version))

    # -----------------------------------------------------------------------
    # Capabilities
    # -----------------------------------------------------------------------

    def get_capabilities(self) -> Dict[str, Any]:
        return {
            "version": self.version,
            "features": {
                "mpls": {
                    "supported": True,
                    "description": "Multiprotocol Label Switching (MPLS)",
                },
                "ldp": {
                    "supported": True,
                    "description": "Label Distribution Protocol (LDP)",
                },
                "ldp_discovery": {
                    "supported": True,
                    "description": "LDP discovery parameters (hello/session timers, transport addresses)",
                },
                "ldp_allocation": {
                    "supported": True,
                    "description": "LDP FEC allocation filtering via access-lists",
                },
                "ldp_export": {
                    "supported": True,
                    "description": "LDP label export with explicit-null and export filters",
                },
                "ldp_import": {
                    "supported": True,
                    "description": "LDP label import filtering via access-lists",
                },
                "ldp_targeted_neighbor": {
                    "supported": True,
                    "description": "LDP targeted neighbor sessions (IPv4 and IPv6)",
                },
                "ldp_neighbors": {
                    "supported": True,
                    "description": "LDP neighbor-specific settings (password, holdtime, TTL security)",
                },
                "parameters": {
                    "supported": True,
                    "description": "MPLS parameters (maximum TTL, TTL propagation)",
                },
            },
            "ranges": {
                "maximum_ttl": dict(MAXIMUM_TTL_RANGE),
                "hello_timer": dict(TIMER_RANGE),
                "session_holdtime": dict(SESSION_HOLDTIME_RANGE),
                "ttl_security_hops": dict(TTL_SECURITY_HOPS_RANGE),
                "access_list": dict(ACCESS_LIST_RANGE),
            },
        }

    # -----------------------------------------------------------------------
    # Delete entire MPLS config
    # -----------------------------------------------------------------------

    def delete_mpls(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_mpls_path())

    # -----------------------------------------------------------------------
    # Global — MPLS-enabled interfaces (multi-value leaf)
    # -----------------------------------------------------------------------

    def set_interface(self, iface: str) -> "MplsBatchBuilder":
        """Enable MPLS on a global interface."""
        return self.add_set(self.m.get_interface_path(iface))

    def delete_interface(self, iface: str) -> "MplsBatchBuilder":
        """Disable MPLS on a global interface."""
        return self.add_delete(self.m.get_interface_path(iface))

    # -----------------------------------------------------------------------
    # Global — Parameters
    # -----------------------------------------------------------------------

    def set_parameters_maximum_ttl(self, val: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_parameters_maximum_ttl_path(val))

    def delete_parameters_maximum_ttl(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_parameters_maximum_ttl_delete_path())

    def set_parameters_no_propagate_ttl(self) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_parameters_no_propagate_ttl_path())

    def delete_parameters_no_propagate_ttl(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_parameters_no_propagate_ttl_path())

    def delete_parameters(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_parameters_path())

    # -----------------------------------------------------------------------
    # LDP — root / router-id
    # -----------------------------------------------------------------------

    def delete_ldp(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_path())

    def set_ldp_router_id(self, router_id: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_router_id_path(router_id))

    def delete_ldp_router_id(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_router_id_delete_path())

    # -----------------------------------------------------------------------
    # LDP — Interfaces
    # -----------------------------------------------------------------------

    def set_ldp_interface(self, iface: str) -> "MplsBatchBuilder":
        """Add interface to LDP."""
        return self.add_set(self.m.get_ldp_interface_path(iface))

    def delete_ldp_interface(self, iface: str) -> "MplsBatchBuilder":
        """Remove interface from LDP."""
        return self.add_delete(self.m.get_ldp_interface_path(iface))

    def set_ldp_interface_disable_hello(self, iface: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_interface_disable_hello_path(iface))

    def delete_ldp_interface_disable_hello(self, iface: str) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_interface_disable_hello_path(iface))

    # -----------------------------------------------------------------------
    # LDP — Neighbors
    # -----------------------------------------------------------------------

    def set_ldp_neighbor(self, address: str) -> "MplsBatchBuilder":
        """Create LDP neighbor entry."""
        return self.add_set(self.m.get_ldp_neighbor_path(address))

    def delete_ldp_neighbor(self, address: str) -> "MplsBatchBuilder":
        """Remove LDP neighbor entry."""
        return self.add_delete(self.m.get_ldp_neighbor_path(address))

    def set_ldp_neighbor_password(self, address: str, password: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_neighbor_password_path(address, password))

    def delete_ldp_neighbor_password(self, address: str) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_neighbor_password_delete_path(address))

    def set_ldp_neighbor_session_holdtime(self, address: str, val: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_neighbor_session_holdtime_path(address, val))

    def delete_ldp_neighbor_session_holdtime(self, address: str) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_neighbor_session_holdtime_delete_path(address))

    def set_ldp_neighbor_ttl_security(self, address: str, val: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_neighbor_ttl_security_path(address, val))

    def delete_ldp_neighbor_ttl_security(self, address: str) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_neighbor_ttl_security_delete_path(address))

    # -----------------------------------------------------------------------
    # LDP — Discovery
    # -----------------------------------------------------------------------

    def delete_ldp_discovery(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_discovery_path())

    def set_ldp_discovery_hello_ipv4_holdtime(self, val: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_discovery_hello_ipv4_holdtime_path(val))

    def delete_ldp_discovery_hello_ipv4_holdtime(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_discovery_hello_ipv4_holdtime_delete_path())

    def set_ldp_discovery_hello_ipv4_interval(self, val: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_discovery_hello_ipv4_interval_path(val))

    def delete_ldp_discovery_hello_ipv4_interval(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_discovery_hello_ipv4_interval_delete_path())

    def set_ldp_discovery_hello_ipv6_holdtime(self, val: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_discovery_hello_ipv6_holdtime_path(val))

    def delete_ldp_discovery_hello_ipv6_holdtime(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_discovery_hello_ipv6_holdtime_delete_path())

    def set_ldp_discovery_hello_ipv6_interval(self, val: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_discovery_hello_ipv6_interval_path(val))

    def delete_ldp_discovery_hello_ipv6_interval(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_discovery_hello_ipv6_interval_delete_path())

    def set_ldp_discovery_session_ipv4_holdtime(self, val: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_discovery_session_ipv4_holdtime_path(val))

    def delete_ldp_discovery_session_ipv4_holdtime(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_discovery_session_ipv4_holdtime_delete_path())

    def set_ldp_discovery_session_ipv6_holdtime(self, val: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_discovery_session_ipv6_holdtime_path(val))

    def delete_ldp_discovery_session_ipv6_holdtime(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_discovery_session_ipv6_holdtime_delete_path())

    def set_ldp_discovery_transport_ipv4_address(self, addr: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_discovery_transport_ipv4_address_path(addr))

    def delete_ldp_discovery_transport_ipv4_address(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_discovery_transport_ipv4_address_delete_path())

    def set_ldp_discovery_transport_ipv6_address(self, addr: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_discovery_transport_ipv6_address_path(addr))

    def delete_ldp_discovery_transport_ipv6_address(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_discovery_transport_ipv6_address_delete_path())

    # -----------------------------------------------------------------------
    # LDP — Allocation
    # -----------------------------------------------------------------------

    def delete_ldp_allocation(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_allocation_path())

    def set_ldp_allocation_ipv4_access_list(self, acl: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_allocation_ipv4_access_list_path(acl))

    def delete_ldp_allocation_ipv4_access_list(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_allocation_ipv4_access_list_delete_path())

    def delete_ldp_allocation_ipv4(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_allocation_ipv4_path())

    def set_ldp_allocation_ipv6_access_list(self, acl: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_allocation_ipv6_access_list_path(acl))

    def delete_ldp_allocation_ipv6_access_list(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_allocation_ipv6_access_list_delete_path())

    def delete_ldp_allocation_ipv6(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_allocation_ipv6_path())

    # -----------------------------------------------------------------------
    # LDP — Export
    # -----------------------------------------------------------------------

    def delete_ldp_export(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_export_path())

    def delete_ldp_export_ipv4(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_export_ipv4_path())

    def set_ldp_export_ipv4_explicit_null(self) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_export_ipv4_explicit_null_path())

    def delete_ldp_export_ipv4_explicit_null(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_export_ipv4_explicit_null_path())

    def delete_ldp_export_ipv4_filter(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_export_ipv4_filter_path())

    def set_ldp_export_ipv4_filter_access_list(self, acl: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_export_ipv4_filter_access_list_path(acl))

    def delete_ldp_export_ipv4_filter_access_list(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_export_ipv4_filter_access_list_delete_path())

    def set_ldp_export_ipv4_neighbor_access_list(self, acl: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_export_ipv4_neighbor_access_list_path(acl))

    def delete_ldp_export_ipv4_neighbor_access_list(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_export_ipv4_neighbor_access_list_delete_path())

    def delete_ldp_export_ipv6(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_export_ipv6_path())

    def set_ldp_export_ipv6_explicit_null(self) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_export_ipv6_explicit_null_path())

    def delete_ldp_export_ipv6_explicit_null(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_export_ipv6_explicit_null_path())

    def delete_ldp_export_ipv6_filter(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_export_ipv6_filter_path())

    def set_ldp_export_ipv6_filter_access_list(self, acl: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_export_ipv6_filter_access_list_path(acl))

    def delete_ldp_export_ipv6_filter_access_list(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_export_ipv6_filter_access_list_delete_path())

    def set_ldp_export_ipv6_neighbor_access_list(self, acl: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_export_ipv6_neighbor_access_list_path(acl))

    def delete_ldp_export_ipv6_neighbor_access_list(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_export_ipv6_neighbor_access_list_delete_path())

    # -----------------------------------------------------------------------
    # LDP — Import
    # -----------------------------------------------------------------------

    def delete_ldp_import(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_import_path())

    def delete_ldp_import_ipv4(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_import_ipv4_path())

    def delete_ldp_import_ipv4_filter(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_import_ipv4_filter_path())

    def set_ldp_import_ipv4_filter_access_list(self, acl: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_import_ipv4_filter_access_list_path(acl))

    def delete_ldp_import_ipv4_filter_access_list(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_import_ipv4_filter_access_list_delete_path())

    def set_ldp_import_ipv4_neighbor_access_list(self, acl: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_import_ipv4_neighbor_access_list_path(acl))

    def delete_ldp_import_ipv4_neighbor_access_list(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_import_ipv4_neighbor_access_list_delete_path())

    def delete_ldp_import_ipv6(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_import_ipv6_path())

    def delete_ldp_import_ipv6_filter(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_import_ipv6_filter_path())

    def set_ldp_import_ipv6_filter_access_list(self, acl: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_import_ipv6_filter_access_list_path(acl))

    def delete_ldp_import_ipv6_filter_access_list(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_import_ipv6_filter_access_list_delete_path())

    def set_ldp_import_ipv6_neighbor_access_list(self, acl: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_import_ipv6_neighbor_access_list_path(acl))

    def delete_ldp_import_ipv6_neighbor_access_list(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_import_ipv6_neighbor_access_list_delete_path())

    # -----------------------------------------------------------------------
    # LDP — Targeted Neighbors
    # -----------------------------------------------------------------------

    def delete_ldp_targeted_neighbor(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_targeted_neighbor_path())

    # -----------------------------------------------------------------------
    # LDP — Targeted Neighbors IPv4
    # -----------------------------------------------------------------------

    def set_ldp_targeted_neighbor_ipv4_enable(self) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_targeted_neighbor_ipv4_enable_path())

    def delete_ldp_targeted_neighbor_ipv4_enable(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_targeted_neighbor_ipv4_enable_path())

    def set_ldp_targeted_neighbor_ipv4_address(self, addr: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_targeted_neighbor_ipv4_address_path(addr))

    def delete_ldp_targeted_neighbor_ipv4_address(self, addr: str) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_targeted_neighbor_ipv4_address_path(addr))

    def set_ldp_targeted_neighbor_ipv4_hello_holdtime(self, val: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_targeted_neighbor_ipv4_hello_holdtime_path(val))

    def delete_ldp_targeted_neighbor_ipv4_hello_holdtime(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_targeted_neighbor_ipv4_hello_holdtime_delete_path())

    def set_ldp_targeted_neighbor_ipv4_hello_interval(self, val: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_targeted_neighbor_ipv4_hello_interval_path(val))

    def delete_ldp_targeted_neighbor_ipv4_hello_interval(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_targeted_neighbor_ipv4_hello_interval_delete_path())

    def delete_ldp_targeted_neighbor_ipv4(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_targeted_neighbor_ipv4_path())

    # -----------------------------------------------------------------------
    # LDP — Targeted Neighbors IPv6
    # -----------------------------------------------------------------------

    def set_ldp_targeted_neighbor_ipv6_enable(self) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_targeted_neighbor_ipv6_enable_path())

    def delete_ldp_targeted_neighbor_ipv6_enable(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_targeted_neighbor_ipv6_enable_path())

    def set_ldp_targeted_neighbor_ipv6_address(self, addr: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_targeted_neighbor_ipv6_address_path(addr))

    def delete_ldp_targeted_neighbor_ipv6_address(self, addr: str) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_targeted_neighbor_ipv6_address_path(addr))

    def set_ldp_targeted_neighbor_ipv6_hello_holdtime(self, val: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_targeted_neighbor_ipv6_hello_holdtime_path(val))

    def delete_ldp_targeted_neighbor_ipv6_hello_holdtime(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_targeted_neighbor_ipv6_hello_holdtime_delete_path())

    def set_ldp_targeted_neighbor_ipv6_hello_interval(self, val: str) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_targeted_neighbor_ipv6_hello_interval_path(val))

    def delete_ldp_targeted_neighbor_ipv6_hello_interval(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_targeted_neighbor_ipv6_hello_interval_delete_path())

    def delete_ldp_targeted_neighbor_ipv6(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_targeted_neighbor_ipv6_path())

    # -----------------------------------------------------------------------
    # LDP — Parameters
    # -----------------------------------------------------------------------

    def set_ldp_parameters_cisco_interop_tlv(self) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_parameters_cisco_interop_tlv_path())

    def delete_ldp_parameters_cisco_interop_tlv(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_parameters_cisco_interop_tlv_path())

    def set_ldp_parameters_ordered_control(self) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_parameters_ordered_control_path())

    def delete_ldp_parameters_ordered_control(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_parameters_ordered_control_path())

    def set_ldp_parameters_transport_prefer_ipv4(self) -> "MplsBatchBuilder":
        return self.add_set(self.m.get_ldp_parameters_transport_prefer_ipv4_path())

    def delete_ldp_parameters_transport_prefer_ipv4(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_parameters_transport_prefer_ipv4_path())

    def delete_ldp_parameters(self) -> "MplsBatchBuilder":
        return self.add_delete(self.m.get_ldp_parameters_path())
