"""
VXLAN Interface Batch Builder

Provides all batch operations for VXLAN interface configuration.
The 1.5-only leaves (ipv6 address interface-identifier, vlan-to-vni
description) are gated on the mapper's versioned_nodes(), and a gpe
set on supports_gpe().
"""

from typing import Dict, Any, List, cast
from vyos_mappers import CommandMapperRegistry
from vyos_builders.base import BatchBuilder
from vyos_mappers.interfaces.vxlan import VxlanInterfaceMapper


class VxlanInterfaceBuilderMixin(BatchBuilder):
    """Complete batch builder for VXLAN interface operations."""

    def __init__(self, version: str):
        super().__init__(version)
        self.interface_mapper_key = "interface_vxlan"
        self.mappers = {self.interface_mapper_key: CommandMapperRegistry.get_mapper(self.interface_mapper_key, version)}

    # ========================================================================
    # Core
    # ========================================================================

    def _mapper(self) -> VxlanInterfaceMapper:
        return cast(VxlanInterfaceMapper, self.mappers[self.interface_mapper_key])

    def _versioned_path(self, node: str, method: str, *args: str) -> List[str]:
        """Path of a leaf under a version-only node; ValueError when the device lacks it."""
        mapper = self._mapper()
        mapper.require_node(node)
        return getattr(mapper, method)(*args)

    # ========================================================================
    # Interface-level Operations
    # ========================================================================

    def set_interface(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_interface_path(interface))

    def delete_interface(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_interface_path(interface))

    def set_interface_address(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_address(interface, value))

    def delete_interface_address(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_address(interface, value))

    def delete_interface_addresses(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_address_path(interface))

    def set_interface_description(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_description(interface, value))

    def delete_interface_description(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_description_path(interface))

    def set_interface_disable(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_disable_path(interface))

    def delete_interface_disable(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_disable_path(interface))

    def set_gpe(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        if not self._mapper().supports_gpe():
            raise ValueError("vxlan gpe is not supported on this device")
        return self.add_set(self._mapper().get_gpe_path(interface))

    def delete_gpe(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_gpe_path(interface))

    def set_group(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_group(interface, value))

    def delete_group(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_group_path(interface))

    def set_mac(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_mac(interface, value))

    def delete_mac(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_mac_path(interface))

    def set_interface_mtu(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_mtu(interface, value))

    def delete_interface_mtu(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_mtu_path(interface))

    def set_port(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_port(interface, value))

    def delete_port(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_port_path(interface))

    def set_redirect(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_redirect(interface, value))

    def delete_redirect(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_redirect_path(interface))

    def set_remote(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_remote(interface, value))

    def delete_remote(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_remote(interface, value))

    def delete_remote_all(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_remote_path(interface))

    def set_source_address(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_source_address(interface, value))

    def delete_source_address(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_source_address_path(interface))

    def set_source_interface(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_source_interface(interface, value))

    def delete_source_interface(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_source_interface_path(interface))

    def set_vni(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vni(interface, value))

    def delete_vni(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vni_path(interface))

    def set_interface_vrf(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vrf(interface, value))

    def delete_interface_vrf(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vrf_path(interface))

    # ========================================================================
    # IP Settings Operations
    # ========================================================================

    def set_ip_adjust_mss(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_adjust_mss(interface, value))

    def delete_ip_adjust_mss(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_adjust_mss_path(interface))

    def set_ip_arp_cache_timeout(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_arp_cache_timeout(interface, value))

    def delete_ip_arp_cache_timeout(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_arp_cache_timeout_path(interface))

    def set_ip_disable_arp_filter(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_disable_arp_filter_path(interface))

    def delete_ip_disable_arp_filter(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_disable_arp_filter_path(interface))

    def set_ip_disable_forwarding(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_disable_forwarding_path(interface))

    def delete_ip_disable_forwarding(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_disable_forwarding_path(interface))

    def set_ip_enable_arp_accept(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_enable_arp_accept_path(interface))

    def delete_ip_enable_arp_accept(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_enable_arp_accept_path(interface))

    def set_ip_enable_arp_announce(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_enable_arp_announce_path(interface))

    def delete_ip_enable_arp_announce(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_enable_arp_announce_path(interface))

    def set_ip_enable_arp_ignore(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_enable_arp_ignore_path(interface))

    def delete_ip_enable_arp_ignore(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_enable_arp_ignore_path(interface))

    def set_ip_enable_directed_broadcast(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_enable_directed_broadcast_path(interface))

    def delete_ip_enable_directed_broadcast(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_enable_directed_broadcast_path(interface))

    def set_ip_enable_proxy_arp(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_enable_proxy_arp_path(interface))

    def delete_ip_enable_proxy_arp(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_enable_proxy_arp_path(interface))

    def set_ip_proxy_arp_pvlan(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_proxy_arp_pvlan_path(interface))

    def delete_ip_proxy_arp_pvlan(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_proxy_arp_pvlan_path(interface))

    def set_ip_source_validation(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_source_validation(interface, value))

    def delete_ip_source_validation(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_source_validation_path(interface))

    # ========================================================================
    # IPv6 Settings Operations
    # ========================================================================

    def set_ipv6_accept_dad(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_accept_dad(interface, value))

    def delete_ipv6_accept_dad(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_accept_dad_path(interface))

    def set_ipv6_address_autoconf(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_address_autoconf_path(interface))

    def delete_ipv6_address_autoconf(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_address_autoconf_path(interface))

    def set_ipv6_address_eui64(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_address_eui64(interface, value))

    def delete_ipv6_address_eui64(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_address_eui64(interface, value))

    def delete_ipv6_address_eui64_all(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_address_eui64_path(interface))

    def set_ipv6_address_interface_identifier(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._versioned_path("ipv6_address_interface_identifier", "get_ipv6_address_interface_identifier", interface, value))

    def delete_ipv6_address_interface_identifier(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._versioned_path("ipv6_address_interface_identifier", "get_ipv6_address_interface_identifier_path", interface))

    def set_ipv6_address_no_default_link_local(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_address_no_default_link_local_path(interface))

    def delete_ipv6_address_no_default_link_local(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_address_no_default_link_local_path(interface))

    def set_ipv6_adjust_mss(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_adjust_mss(interface, value))

    def delete_ipv6_adjust_mss(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_adjust_mss_path(interface))

    def set_ipv6_base_reachable_time(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_base_reachable_time(interface, value))

    def delete_ipv6_base_reachable_time(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_base_reachable_time_path(interface))

    def set_ipv6_disable_forwarding(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_disable_forwarding_path(interface))

    def delete_ipv6_disable_forwarding(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_disable_forwarding_path(interface))

    def set_ipv6_dup_addr_detect_transmits(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_dup_addr_detect_transmits(interface, value))

    def delete_ipv6_dup_addr_detect_transmits(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_dup_addr_detect_transmits_path(interface))

    def set_ipv6_source_validation(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_source_validation(interface, value))

    def delete_ipv6_source_validation(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_source_validation_path(interface))

    # ========================================================================
    # Mirror Operations
    # ========================================================================

    def delete_mirror(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        """Delete the mirror node; deleting both leaves leaves a bare ``mirror`` that blocks redirect."""
        return self.add_delete(self._mapper().get_mirror_path(interface))

    def set_mirror_egress(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_mirror_egress(interface, value))

    def delete_mirror_egress(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_mirror_egress_path(interface))

    def set_mirror_ingress(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_mirror_ingress(interface, value))

    def delete_mirror_ingress(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_mirror_ingress_path(interface))

    # ========================================================================
    # Parameters Operations
    # ========================================================================

    def set_parameters_external(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_parameters_external_path(interface))

    def delete_parameters_external(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_parameters_external_path(interface))

    def set_parameters_ip_df(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_parameters_ip_df(interface, value))

    def delete_parameters_ip_df(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_parameters_ip_df_path(interface))

    def set_parameters_ip_tos(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_parameters_ip_tos(interface, value))

    def delete_parameters_ip_tos(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_parameters_ip_tos_path(interface))

    def set_parameters_ip_ttl(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_parameters_ip_ttl(interface, value))

    def delete_parameters_ip_ttl(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_parameters_ip_ttl_path(interface))

    def set_parameters_ipv6_flowlabel(self, interface: str, value: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_parameters_ipv6_flowlabel(interface, value))

    def delete_parameters_ipv6_flowlabel(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_parameters_ipv6_flowlabel_path(interface))

    def set_parameters_neighbor_suppress(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_parameters_neighbor_suppress_path(interface))

    def delete_parameters_neighbor_suppress(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_parameters_neighbor_suppress_path(interface))

    def set_parameters_nolearning(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_parameters_nolearning_path(interface))

    def delete_parameters_nolearning(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_parameters_nolearning_path(interface))

    def set_parameters_vni_filter(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_parameters_vni_filter_path(interface))

    def delete_parameters_vni_filter(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_parameters_vni_filter_path(interface))

    # ========================================================================
    # VLAN-to-VNI Operations
    # ========================================================================

    def set_vlan_to_vni(self, interface: str, vlan_id: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vlan_to_vni_path(interface, vlan_id))

    def delete_vlan_to_vni(self, interface: str, vlan_id: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vlan_to_vni_path(interface, vlan_id))

    def delete_vlan_to_vni_all(self, interface: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vlan_to_vni_all_path(interface))

    def set_vlan_to_vni_vni(self, interface: str, vlan_id: str, vni: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vlan_to_vni_vni(interface, vlan_id, vni))

    def delete_vlan_to_vni_vni(self, interface: str, vlan_id: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vlan_to_vni_vni_path(interface, vlan_id))

    def set_vlan_to_vni_description(self, interface: str, vlan_id: str, description: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_set(self._versioned_path("vlan_to_vni_description", "get_vlan_to_vni_description", interface, vlan_id, description))

    def delete_vlan_to_vni_description(self, interface: str, vlan_id: str) -> "VxlanInterfaceBuilderMixin":
        return self.add_delete(self._versioned_path("vlan_to_vni_description", "get_vlan_to_vni_description_path", interface, vlan_id))

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        mapper = self._mapper()
        nodes = mapper.versioned_nodes()

        return {
            "version": self.version,
            "features": {
                "vxlan": {"supported": True, "description": "VXLAN interface configuration"},
                "address": {"supported": True, "description": "IP address assignment (multi-value)"},
                "address_ipv6_network": {
                    "supported": mapper.address_allows_ipv6_network(),
                    "description": "An IPv6 network address (all-zero host bits) is a valid interface address",
                },
                "description": {"supported": True, "description": "Interface description"},
                "disable": {"supported": True, "description": "Administratively disable interface"},
                "gpe": {"supported": mapper.supports_gpe(), "description": "Generic Protocol Extension (VXLAN-GPE)"},
                "group": {"supported": True, "description": "Multicast group address"},
                "ip_settings": {"supported": True, "description": "IPv4 routing parameters"},
                "ipv6_settings": {"supported": True, "description": "IPv6 routing parameters"},
                "ipv6_address_interface_identifier": {
                    "supported": "ipv6_address_interface_identifier" in nodes,
                    "description": "SLAAC interface identifier",
                },
                "mac": {"supported": True, "description": "Custom MAC address"},
                "mirror": {"supported": True, "description": "Mirror ingress/egress packets"},
                "mtu": {"supported": True, "description": "Maximum Transmission Unit"},
                "parameters": {"supported": True, "description": "VXLAN tunnel parameters"},
                "port": {"supported": True, "description": "UDP port (default: 4789)"},
                "redirect": {"supported": True, "description": "Redirect to destination interface"},
                "remote": {"supported": True, "description": "Remote tunnel addresses (multi-value)"},
                "source_address": {"supported": True, "description": "Source IP address"},
                "source_interface": {"supported": True, "description": "Source interface"},
                "vlan_to_vni": {"supported": True, "description": "VLAN-to-VNI mappings for EVPN-VXLAN"},
                "vlan_to_vni_description": {
                    "supported": "vlan_to_vni_description" in nodes,
                    "description": "Description for VLAN-to-VNI mappings",
                },
                "vni": {"supported": True, "description": "Virtual Network Identifier"},
                "vrf": {"supported": True, "description": "VRF instance binding"},
            },
            "values": {
                "source_validation": mapper.source_validation_values(),
                "ipv6_accept_dad": mapper.ipv6_accept_dad_values(),
                "parameters_ip_df": mapper.parameters_ip_df_values(),
                "adjust_mss_keywords": mapper.adjust_mss_keywords(),
                "flowlabel_keywords": mapper.flowlabel_keywords(),
            },
            "defaults": mapper.default_values(),
            "ranges": mapper.ranges(),
        }
