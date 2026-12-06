"""
Router Advertisement Batch Builder

Generates VyOS set/delete operations for ``service router-advert``.

The 1.5-only leaves (interface ``captive-portal``, prefix ``base-interface``)
go through ``_versioned_path``: the mapper allowlist decides, and a leaf this
device lacks raises ``ValueError``.
"""

from typing import Any, Dict, List, cast

from vyos_builders.base import BatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.router_advert import RouterAdvertMapper

CAPTIVE_PORTAL = "captive-portal"
PREFIX_BASE_INTERFACE = "prefix base-interface"


class RouterAdvertBatchBuilder(BatchBuilder):
    def __init__(self, version: str):
        super().__init__(version)
        self.m = cast(RouterAdvertMapper, CommandMapperRegistry.get_mapper("router_advert", version))

    def _versioned_path(self, node: str, method: str, *args: Any) -> List[str]:
        """Path for a leaf only one VyOS version has; ValueError elsewhere."""
        self.m.require_node(node)
        return getattr(self.m, method)(*args)

    def get_capabilities(self) -> Dict[str, Any]:
        """Version-only leaves, value lists, ranges and defaults, read from the mapper."""
        m = self.m
        nodes = m.versioned_nodes()
        return {
            "version": self.version,
            "features": {
                "captive_portal": CAPTIVE_PORTAL in nodes,
                "prefix_base_interface": PREFIX_BASE_INTERFACE in nodes,
            },
            "values": {
                "preferences": m.preference_values(),
                "lifetime_keywords": m.lifetime_keywords(),
                "nat64_prefix_lengths": m.nat64_prefix_lengths(),
                "max_name_servers": m.max_name_servers(),
            },
            "ranges": m.ranges(),
            "defaults": m.defaults(),
        }

    # ========================================================================
    # Interface lifecycle
    # ========================================================================

    def delete_router_advert(self) -> "RouterAdvertBatchBuilder":
        """The whole ``service router-advert`` node (deleting the last interface leaves it bare)."""
        return self.add_delete(self.m.get_router_advert_path())

    def set_interface(self, interface: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_interface_path(interface))

    def delete_interface(self, interface: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_interface_path(interface))

    # ========================================================================
    # Interface-level attribute operations
    # ========================================================================

    def set_interface_auto_ignore(self, interface: str, auto_ignore: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_interface_auto_ignore(interface, auto_ignore))

    def delete_interface_auto_ignore(self, interface: str, auto_ignore: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_interface_auto_ignore(interface, auto_ignore))

    def set_interface_captive_portal(self, interface: str, value: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(
            self._versioned_path(CAPTIVE_PORTAL, "get_interface_captive_portal", interface, value)
        )

    def delete_interface_captive_portal(self, interface: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(
            self._versioned_path(CAPTIVE_PORTAL, "get_interface_captive_portal_path", interface)
        )

    def set_interface_default_lifetime(self, interface: str, value: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_interface_default_lifetime(interface, value))

    def delete_interface_default_lifetime(self, interface: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_interface_default_lifetime_path(interface))

    def set_interface_default_preference(self, interface: str, value: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_interface_default_preference(interface, value))

    def delete_interface_default_preference(self, interface: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_interface_default_preference_path(interface))

    def set_interface_dnssl(self, interface: str, domain: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_interface_dnssl(interface, domain))

    def delete_interface_dnssl(self, interface: str, domain: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_interface_dnssl(interface, domain))

    def set_interface_hop_limit(self, interface: str, value: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_interface_hop_limit(interface, value))

    def delete_interface_hop_limit(self, interface: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_interface_hop_limit_path(interface))

    def delete_interface_interval(self, interface: str) -> "RouterAdvertBatchBuilder":
        """``interval`` itself: deleting both leaves leaves the bare node."""
        return self.add_delete(self.m.get_interface_interval_path(interface))

    def set_interface_interval_max(self, interface: str, value: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_interface_interval_max(interface, value))

    def delete_interface_interval_max(self, interface: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_interface_interval_max_path(interface))

    def set_interface_interval_min(self, interface: str, value: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_interface_interval_min(interface, value))

    def delete_interface_interval_min(self, interface: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_interface_interval_min_path(interface))

    def set_interface_link_mtu(self, interface: str, value: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_interface_link_mtu(interface, value))

    def delete_interface_link_mtu(self, interface: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_interface_link_mtu_path(interface))

    def set_interface_managed_flag(self, interface: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_interface_managed_flag(interface))

    def delete_interface_managed_flag(self, interface: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_interface_managed_flag(interface))

    def set_interface_name_server(self, interface: str, address: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_interface_name_server(interface, address))

    def delete_interface_name_server(self, interface: str, address: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_interface_name_server(interface, address))

    def set_interface_name_server_lifetime(self, interface: str, value: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_interface_name_server_lifetime(interface, value))

    def delete_interface_name_server_lifetime(self, interface: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_interface_name_server_lifetime_path(interface))

    def set_interface_no_send_advert(self, interface: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_interface_no_send_advert(interface))

    def delete_interface_no_send_advert(self, interface: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_interface_no_send_advert(interface))

    def set_interface_no_send_interval(self, interface: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_interface_no_send_interval(interface))

    def delete_interface_no_send_interval(self, interface: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_interface_no_send_interval(interface))

    def set_interface_other_config_flag(self, interface: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_interface_other_config_flag(interface))

    def delete_interface_other_config_flag(self, interface: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_interface_other_config_flag(interface))

    def set_interface_reachable_time(self, interface: str, value: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_interface_reachable_time(interface, value))

    def delete_interface_reachable_time(self, interface: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_interface_reachable_time_path(interface))

    def set_interface_retrans_timer(self, interface: str, value: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_interface_retrans_timer(interface, value))

    def delete_interface_retrans_timer(self, interface: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_interface_retrans_timer_path(interface))

    def set_interface_source_address(self, interface: str, address: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_interface_source_address(interface, address))

    def delete_interface_source_address(self, interface: str, address: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_interface_source_address(interface, address))

    # ========================================================================
    # RA prefix operations
    # ========================================================================

    def set_prefix(self, interface: str, prefix: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_prefix_path(interface, prefix))

    def delete_prefix(self, interface: str, prefix: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_prefix_path(interface, prefix))

    def set_prefix_base_interface(self, interface: str, prefix: str, value: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(
            self._versioned_path(PREFIX_BASE_INTERFACE, "get_prefix_base_interface", interface, prefix, value)
        )

    def delete_prefix_base_interface(self, interface: str, prefix: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(
            self._versioned_path(PREFIX_BASE_INTERFACE, "get_prefix_base_interface_path", interface, prefix)
        )

    def set_prefix_decrement_lifetime(self, interface: str, prefix: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_prefix_decrement_lifetime(interface, prefix))

    def delete_prefix_decrement_lifetime(self, interface: str, prefix: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_prefix_decrement_lifetime(interface, prefix))

    def set_prefix_deprecate_prefix(self, interface: str, prefix: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_prefix_deprecate_prefix(interface, prefix))

    def delete_prefix_deprecate_prefix(self, interface: str, prefix: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_prefix_deprecate_prefix(interface, prefix))

    def set_prefix_no_autonomous_flag(self, interface: str, prefix: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_prefix_no_autonomous_flag(interface, prefix))

    def delete_prefix_no_autonomous_flag(self, interface: str, prefix: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_prefix_no_autonomous_flag(interface, prefix))

    def set_prefix_no_on_link_flag(self, interface: str, prefix: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_prefix_no_on_link_flag(interface, prefix))

    def delete_prefix_no_on_link_flag(self, interface: str, prefix: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_prefix_no_on_link_flag(interface, prefix))

    def set_prefix_preferred_lifetime(self, interface: str, prefix: str, value: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_prefix_preferred_lifetime(interface, prefix, value))

    def delete_prefix_preferred_lifetime(self, interface: str, prefix: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_prefix_preferred_lifetime_path(interface, prefix))

    def set_prefix_valid_lifetime(self, interface: str, prefix: str, value: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_prefix_valid_lifetime(interface, prefix, value))

    def delete_prefix_valid_lifetime(self, interface: str, prefix: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_prefix_valid_lifetime_path(interface, prefix))

    # ========================================================================
    # NAT64 prefix operations
    # ========================================================================

    def set_nat64prefix(self, interface: str, nat64prefix: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_nat64prefix_path(interface, nat64prefix))

    def delete_nat64prefix(self, interface: str, nat64prefix: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_nat64prefix_path(interface, nat64prefix))

    def set_nat64prefix_valid_lifetime(self, interface: str, nat64prefix: str, value: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_nat64prefix_valid_lifetime(interface, nat64prefix, value))

    def delete_nat64prefix_valid_lifetime(self, interface: str, nat64prefix: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_nat64prefix_valid_lifetime_path(interface, nat64prefix))

    # ========================================================================
    # Route operations
    # ========================================================================

    def set_route(self, interface: str, route: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_route_path(interface, route))

    def delete_route(self, interface: str, route: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_route_path(interface, route))

    def set_route_no_remove_route(self, interface: str, route: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_route_no_remove_route(interface, route))

    def delete_route_no_remove_route(self, interface: str, route: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_route_no_remove_route(interface, route))

    def set_route_preference(self, interface: str, route: str, value: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_route_preference(interface, route, value))

    def delete_route_preference(self, interface: str, route: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_route_preference_path(interface, route))

    def set_route_valid_lifetime(self, interface: str, route: str, value: str) -> "RouterAdvertBatchBuilder":
        return self.add_set(self.m.get_route_valid_lifetime(interface, route, value))

    def delete_route_valid_lifetime(self, interface: str, route: str) -> "RouterAdvertBatchBuilder":
        return self.add_delete(self.m.get_route_valid_lifetime_path(interface, route))

