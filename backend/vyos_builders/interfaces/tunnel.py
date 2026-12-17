"""
Tunnel Interface Batch Builder

Provides all batch operations for tunnel interfaces (`interfaces tunnel tunN`).
"""

from typing import Any, Dict, List, cast
from vyos_mappers import CommandMapperRegistry
from vyos_builders.base import BatchBuilder
from vyos_mappers.interfaces.tunnel import TunnelInterfaceMapper


class TunnelInterfaceBuilderMixin(BatchBuilder):
    """Complete batch builder for tunnel interface operations."""

    _INTERNAL_BUILDER_METHODS = frozenset({
        "add_set", "add_delete", "add_multiple_sets", "clear",
        "get_operations", "operation_count", "is_empty", "get_capabilities",
    })

    def __init__(self, version: str):
        super().__init__(version)
        self.interface_mapper_key = "interface_tunnel"
        self.mappers = {self.interface_mapper_key: CommandMapperRegistry.get_mapper(self.interface_mapper_key, version)}

    # =========================================================================
    # Core batch helpers
    # =========================================================================

    def add_multiple_sets(self, paths: List[List[str]]) -> "TunnelInterfaceBuilderMixin":
        for path in paths:
            self.add_set(path)
        return self

    def clear(self) -> None:
        self._operations = []

    def operation_count(self) -> int:
        return len(self._operations)

    def _mapper(self) -> TunnelInterfaceMapper:
        return cast(TunnelInterfaceMapper, self.mappers[self.interface_mapper_key])

    # =========================================================================
    # Capabilities
    # =========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        mapper = self._mapper()
        return {
            "version": self.version,
            "features": {
                "address_ipv6_network": {
                    "supported": mapper.address_allows_ipv6_network(),
                    "description": "An IPv6 network address (all-zero host bits) is a valid interface address",
                },
            },
            "values": {
                "encapsulation": mapper.encapsulation_values(),
                "source_validation": mapper.source_validation_values(),
                "ipv6_accept_dad": mapper.ipv6_accept_dad_values(),
                "erspan_direction": mapper.erspan_direction_values(),
                "erspan_version": mapper.erspan_version_values(),
            },
            "defaults": mapper.default_values(),
        }

    # =========================================================================
    # Interface lifecycle
    # =========================================================================

    def set_interface(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        """Create the bare tag node."""
        return self.add_set(self._mapper().get_interface(interface))

    def delete_interface(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_interface(interface))

    # =========================================================================
    # Basic properties
    # =========================================================================

    def set_interface_description(self, interface: str, description: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_description(interface, description))

    def delete_interface_description(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_description_path(interface))

    def set_interface_address(self, interface: str, address: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_address(interface, address))

    def delete_interface_address(self, interface: str, address: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_address(interface, address))

    def delete_interface_addresses(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        """Remove every address (the ``address`` node)."""
        return self.add_delete(self._mapper().get_address_path(interface))

    def set_interface_mtu(self, interface: str, mtu: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_mtu(interface, mtu))

    def delete_interface_mtu(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_mtu_path(interface))

    def set_interface_disable(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_disable(interface))

    def delete_interface_disable(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_disable(interface))

    def set_interface_vrf(self, interface: str, vrf: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vrf(interface, vrf))

    def delete_interface_vrf(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vrf_path(interface))

    def set_disable_link_detect(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_disable_link_detect(interface))

    def delete_disable_link_detect(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_disable_link_detect(interface))

    def set_enable_multicast(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_enable_multicast(interface))

    def delete_enable_multicast(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_enable_multicast(interface))

    # =========================================================================
    # Tunnel endpoints
    # =========================================================================

    def set_encapsulation(self, interface: str, encapsulation: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_encapsulation(interface, encapsulation))

    def delete_encapsulation(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_encapsulation_path(interface))

    def set_remote(self, interface: str, remote: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_remote(interface, remote))

    def delete_remote(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_remote_path(interface))

    def set_source_address(self, interface: str, address: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_source_address(interface, address))

    def delete_source_address(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_source_address_path(interface))

    def set_source_interface(self, interface: str, source: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_source_interface(interface, source))

    def delete_source_interface(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_source_interface_path(interface))

    def set_6rd_prefix(self, interface: str, prefix: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_6rd_prefix(interface, prefix))

    def delete_6rd_prefix(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_6rd_prefix_path(interface))

    def set_6rd_relay_prefix(self, interface: str, prefix: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_6rd_relay_prefix(interface, prefix))

    def delete_6rd_relay_prefix(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_6rd_relay_prefix_path(interface))

    # =========================================================================
    # Redirect
    # =========================================================================

    def set_redirect(self, interface: str, destination: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_redirect(interface, destination))

    def delete_redirect(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_redirect_path(interface))

    # =========================================================================
    # Mirror
    # =========================================================================

    def delete_mirror(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        """Delete the whole ``mirror`` node; a bare ``mirror {}`` still blocks redirect."""
        return self.add_delete(self._mapper().get_mirror_path(interface))

    def set_mirror_ingress(self, interface: str, destination: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_mirror_ingress(interface, destination))

    def delete_mirror_ingress(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_mirror_ingress_path(interface))

    def set_mirror_egress(self, interface: str, destination: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_mirror_egress(interface, destination))

    def delete_mirror_egress(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_mirror_egress_path(interface))

    # =========================================================================
    # IP settings
    # =========================================================================

    def set_ip_adjust_mss(self, interface: str, value: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_adjust_mss(interface, value))

    def delete_ip_adjust_mss(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_adjust_mss_path(interface))

    def set_ip_arp_cache_timeout(self, interface: str, timeout: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_arp_cache_timeout(interface, timeout))

    def delete_ip_arp_cache_timeout(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_arp_cache_timeout_path(interface))

    def set_ip_disable_arp_filter(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_disable_arp_filter(interface))

    def delete_ip_disable_arp_filter(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_disable_arp_filter(interface))

    def set_ip_disable_forwarding(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_disable_forwarding(interface))

    def delete_ip_disable_forwarding(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_disable_forwarding(interface))

    def set_ip_enable_arp_accept(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_enable_arp_accept(interface))

    def delete_ip_enable_arp_accept(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_enable_arp_accept(interface))

    def set_ip_enable_arp_announce(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_enable_arp_announce(interface))

    def delete_ip_enable_arp_announce(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_enable_arp_announce(interface))

    def set_ip_enable_arp_ignore(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_enable_arp_ignore(interface))

    def delete_ip_enable_arp_ignore(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_enable_arp_ignore(interface))

    def set_ip_enable_directed_broadcast(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_enable_directed_broadcast(interface))

    def delete_ip_enable_directed_broadcast(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_enable_directed_broadcast(interface))

    def set_ip_enable_proxy_arp(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_enable_proxy_arp(interface))

    def delete_ip_enable_proxy_arp(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_enable_proxy_arp(interface))

    def set_ip_proxy_arp_pvlan(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_proxy_arp_pvlan(interface))

    def delete_ip_proxy_arp_pvlan(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_proxy_arp_pvlan(interface))

    def set_ip_source_validation(self, interface: str, mode: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_source_validation(interface, mode))

    def delete_ip_source_validation(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_source_validation_path(interface))

    # =========================================================================
    # IPv6 settings
    # =========================================================================

    def set_ipv6_accept_dad(self, interface: str, value: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_accept_dad(interface, value))

    def delete_ipv6_accept_dad(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_accept_dad_path(interface))

    def set_ipv6_address_autoconf(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_address_autoconf(interface))

    def delete_ipv6_address_autoconf(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_address_autoconf(interface))

    def set_ipv6_address_eui64(self, interface: str, prefix: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_address_eui64(interface, prefix))

    def delete_ipv6_address_eui64(self, interface: str, prefix: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_address_eui64(interface, prefix))

    def delete_ipv6_address_eui64_all(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        """Remove every EUI-64 prefix (the ``eui64`` node)."""
        return self.add_delete(self._mapper().get_ipv6_address_eui64_path(interface))

    def set_ipv6_address_no_default_link_local(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_address_no_default_link_local(interface))

    def delete_ipv6_address_no_default_link_local(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_address_no_default_link_local(interface))

    def set_ipv6_adjust_mss(self, interface: str, value: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_adjust_mss(interface, value))

    def delete_ipv6_adjust_mss(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_adjust_mss_path(interface))

    def set_ipv6_base_reachable_time(self, interface: str, time: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_base_reachable_time(interface, time))

    def delete_ipv6_base_reachable_time(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_base_reachable_time_path(interface))

    def set_ipv6_disable_forwarding(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_disable_forwarding(interface))

    def delete_ipv6_disable_forwarding(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_disable_forwarding(interface))

    def set_ipv6_dup_addr_detect_transmits(self, interface: str, count: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_dup_addr_detect_transmits(interface, count))

    def delete_ipv6_dup_addr_detect_transmits(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_dup_addr_detect_transmits_path(interface))

    def set_ipv6_source_validation(self, interface: str, mode: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_source_validation(interface, mode))

    def delete_ipv6_source_validation(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_source_validation_path(interface))

    # =========================================================================
    # Parameters - ERSPAN
    # =========================================================================

    def set_parameters_erspan_direction(self, interface: str, direction: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_parameters_erspan_direction(interface, direction))

    def delete_parameters_erspan_direction(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_parameters_erspan_direction_path(interface))

    def set_parameters_erspan_hw_id(self, interface: str, hw_id: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_parameters_erspan_hw_id(interface, hw_id))

    def delete_parameters_erspan_hw_id(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_parameters_erspan_hw_id_path(interface))

    def set_parameters_erspan_index(self, interface: str, index: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_parameters_erspan_index(interface, index))

    def delete_parameters_erspan_index(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_parameters_erspan_index_path(interface))

    def set_parameters_erspan_version(self, interface: str, version: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_parameters_erspan_version(interface, version))

    def delete_parameters_erspan_version(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_parameters_erspan_version_path(interface))

    # =========================================================================
    # Parameters - IP
    # =========================================================================

    def set_parameters_ip_ignore_df(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_parameters_ip_ignore_df(interface))

    def delete_parameters_ip_ignore_df(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_parameters_ip_ignore_df(interface))

    def set_parameters_ip_key(self, interface: str, key: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_parameters_ip_key(interface, key))

    def delete_parameters_ip_key(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_parameters_ip_key_path(interface))

    def set_parameters_ip_no_pmtu_discovery(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_parameters_ip_no_pmtu_discovery(interface))

    def delete_parameters_ip_no_pmtu_discovery(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_parameters_ip_no_pmtu_discovery(interface))

    def set_parameters_ip_tos(self, interface: str, tos: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_parameters_ip_tos(interface, tos))

    def delete_parameters_ip_tos(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_parameters_ip_tos_path(interface))

    def set_parameters_ip_ttl(self, interface: str, ttl: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_parameters_ip_ttl(interface, ttl))

    def delete_parameters_ip_ttl(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_parameters_ip_ttl_path(interface))

    # =========================================================================
    # Parameters - IPv6
    # =========================================================================

    def set_parameters_ipv6_encaplimit(self, interface: str, limit: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_parameters_ipv6_encaplimit(interface, limit))

    def delete_parameters_ipv6_encaplimit(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_parameters_ipv6_encaplimit_path(interface))

    def set_parameters_ipv6_flowlabel(self, interface: str, label: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_parameters_ipv6_flowlabel(interface, label))

    def delete_parameters_ipv6_flowlabel(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_parameters_ipv6_flowlabel_path(interface))

    def set_parameters_ipv6_hoplimit(self, interface: str, limit: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_parameters_ipv6_hoplimit(interface, limit))

    def delete_parameters_ipv6_hoplimit(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_parameters_ipv6_hoplimit_path(interface))

    def set_parameters_ipv6_tclass(self, interface: str, tclass: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_parameters_ipv6_tclass(interface, tclass))

    def delete_parameters_ipv6_tclass(self, interface: str) -> "TunnelInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_parameters_ipv6_tclass_path(interface))
