"""
Bonding Interface Batch Builder

One op per lab leaf of ``interfaces bonding <bondN>`` and of every ``vif``,
``vif-s`` and ``vif-s <s> vif-c`` below it, plus the section deletes the
screen uses when it empties a container. Every leaf ethernet also has uses
the ethernet builder's op name and signature. Ops for leaves only some
versions have go through ``_versioned_path``, which raises ``ValueError`` when
the device lacks the node (the batch router turns that into a 400).
"""

from typing import Any, Dict, List, cast

from vyos_builders.base import BatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.bonding import BondingInterfaceMapper


class BondingInterfaceBuilderMixin(BatchBuilder):
    """Batch builder for bonding interface operations."""

    _INTERNAL_BUILDER_METHODS = frozenset({
        "add_set", "add_delete", "add_multiple_sets", "clear",
        "get_operations", "operation_count", "is_empty", "get_capabilities",
    })

    def __init__(self, version: str):
        super().__init__(version)
        self.interface_mapper_key = "interface_bonding"
        self.mappers = {
            self.interface_mapper_key: CommandMapperRegistry.get_mapper(self.interface_mapper_key, version)
        }

    # ========================================================================
    # Core
    # ========================================================================

    def add_multiple_sets(self, paths: List[List[str]]) -> "BondingInterfaceBuilderMixin":
        for path in paths:
            self.add_set(path)
        return self

    def clear(self) -> None:
        self._operations = []

    def operation_count(self) -> int:
        return len(self._operations)

    def _mapper(self) -> BondingInterfaceMapper:
        return cast(BondingInterfaceMapper, self.mappers[self.interface_mapper_key])

    def _versioned_path(self, node: str, method: str, *args: str) -> List[str]:
        """Path of a leaf under a version-only node; ValueError when the device lacks it."""
        mapper = self._mapper()
        mapper._require_interface_node(node)
        return getattr(mapper, method)(*args)

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        mapper = self._mapper()
        nodes = mapper.versioned_interface_nodes()
        return {
            "version": self.version,
            "features": {
                "address_ipv6_network": {
                    "supported": mapper.address_allows_ipv6_network(),
                    "description": "An IPv6 network address (all-zero host bits) is a valid interface address",
                },
                "eapol": {
                    "supported": "eapol" in nodes,
                    "description": "EAPoL (802.1X) authentication",
                },
                "dhcpv6_no_request_dns": {
                    "supported": "dhcpv6-options no-request-dns" in nodes,
                    "description": "DHCPv6 client does not request DNS servers",
                },
                "dhcpv6_no_request_domain_name": {
                    "supported": "dhcpv6-options no-request-domain-name" in nodes,
                    "description": "DHCPv6 client does not request a domain name",
                },
                "ipv6_interface_identifier": {
                    "supported": "ipv6 address interface-identifier" in nodes,
                    "description": "IPv6 SLAAC interface identifier",
                },
            },
            "values": {
                "mode": mapper.mode_values(),
                "hash_policy": mapper.hash_policy_values(),
                "lacp_rate": mapper.lacp_rate_values(),
                "source_validation": mapper.source_validation_values(),
                "accept_dad": mapper.accept_dad_values(),
                "address_keywords": mapper.address_keywords(),
                "adjust_mss_keywords": mapper.adjust_mss_keywords(),
                "vif_s_protocol": mapper.vif_s_protocol_values(),
            },
            "ranges": mapper.ranges(),
            "defaults": mapper.default_values(),
        }

    # ========================================================================
    # Interface
    # ========================================================================

    def set_interface(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_interface(interface))

    def delete_interface(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_interface(interface))

    def set_interface_address(self, interface: str, address: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_address(interface, address))

    def delete_interface_address(self, interface: str, address: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_address(interface, address))

    def set_interface_description(self, interface: str, description: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_description(interface, description))

    def delete_interface_description(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_description_path(interface))

    def set_interface_mtu(self, interface: str, mtu: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_mtu(interface, mtu))

    def delete_interface_mtu(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_mtu_path(interface))

    def set_interface_mac(self, interface: str, mac: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_mac(interface, mac))

    def delete_interface_mac(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_mac_path(interface))

    def set_interface_vrf(self, interface: str, vrf: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vrf(interface, vrf))

    def delete_interface_vrf(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vrf_path(interface))

    def set_interface_disable(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_disable(interface))

    def delete_interface_disable(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_disable(interface))

    def set_disable_link_detect(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_disable_link_detect(interface))

    def delete_disable_link_detect(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_disable_link_detect(interface))

    def set_redirect(self, interface: str, target: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_redirect(interface, target))

    def delete_redirect(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_redirect_path(interface))

    def delete_mirror(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_mirror_path(interface))

    def set_mirror_ingress(self, interface: str, target: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_mirror_ingress(interface, target))

    def delete_mirror_ingress(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_mirror_ingress_path(interface))

    def set_mirror_egress(self, interface: str, target: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_mirror_egress(interface, target))

    def delete_mirror_egress(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_mirror_egress_path(interface))

    def delete_dhcp_options(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_dhcp_options_path(interface))

    def set_dhcp_options_client_id(self, interface: str, client_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_dhcp_options_client_id(interface, client_id))

    def delete_dhcp_options_client_id(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_dhcp_options_client_id_path(interface))

    def set_dhcp_options_default_route_distance(self, interface: str, distance: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_dhcp_options_default_route_distance(interface, distance))

    def delete_dhcp_options_default_route_distance(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_dhcp_options_default_route_distance_path(interface))

    def set_dhcp_options_host_name(self, interface: str, host_name: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_dhcp_options_host_name(interface, host_name))

    def delete_dhcp_options_host_name(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_dhcp_options_host_name_path(interface))

    def set_dhcp_options_mtu(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_dhcp_options_mtu(interface))

    def delete_dhcp_options_mtu(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_dhcp_options_mtu(interface))

    def set_dhcp_options_no_default_route(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_dhcp_options_no_default_route(interface))

    def delete_dhcp_options_no_default_route(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_dhcp_options_no_default_route(interface))

    def set_dhcp_options_reject(self, interface: str, address: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_dhcp_options_reject(interface, address))

    def delete_dhcp_options_reject(self, interface: str, address: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_dhcp_options_reject(interface, address))

    def set_dhcp_options_user_class(self, interface: str, user_class: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_dhcp_options_user_class(interface, user_class))

    def delete_dhcp_options_user_class(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_dhcp_options_user_class_path(interface))

    def set_dhcp_options_vendor_class_id(self, interface: str, vendor_class_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_dhcp_options_vendor_class_id(interface, vendor_class_id))

    def delete_dhcp_options_vendor_class_id(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_dhcp_options_vendor_class_id_path(interface))

    def delete_dhcpv6_options(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_dhcpv6_options_path(interface))

    def set_dhcpv6_options_duid(self, interface: str, duid: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_dhcpv6_options_duid(interface, duid))

    def delete_dhcpv6_options_duid(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_dhcpv6_options_duid_path(interface))

    def set_dhcpv6_options_no_release(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_dhcpv6_options_no_release(interface))

    def delete_dhcpv6_options_no_release(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_dhcpv6_options_no_release(interface))

    def set_dhcpv6_options_no_request_dns(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._versioned_path("dhcpv6-options no-request-dns", "get_dhcpv6_options_no_request_dns", interface))

    def delete_dhcpv6_options_no_request_dns(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-dns", "get_dhcpv6_options_no_request_dns", interface))

    def set_dhcpv6_options_no_request_domain_name(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._versioned_path("dhcpv6-options no-request-domain-name", "get_dhcpv6_options_no_request_domain_name", interface))

    def delete_dhcpv6_options_no_request_domain_name(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-domain-name", "get_dhcpv6_options_no_request_domain_name", interface))

    def set_dhcpv6_options_parameters_only(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_dhcpv6_options_parameters_only(interface))

    def delete_dhcpv6_options_parameters_only(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_dhcpv6_options_parameters_only(interface))

    def set_dhcpv6_options_rapid_commit(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_dhcpv6_options_rapid_commit(interface))

    def delete_dhcpv6_options_rapid_commit(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_dhcpv6_options_rapid_commit(interface))

    def set_dhcpv6_options_temporary(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_dhcpv6_options_temporary(interface))

    def delete_dhcpv6_options_temporary(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_dhcpv6_options_temporary(interface))

    def delete_dhcpv6_options_pd(self, interface: str, pd_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_dhcpv6_options_pd(interface, pd_id))

    def set_dhcpv6_options_pd_length(self, interface: str, pd_id: str, length: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_dhcpv6_options_pd_length(interface, pd_id, length))

    def delete_dhcpv6_options_pd_length(self, interface: str, pd_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_dhcpv6_options_pd_length_path(interface, pd_id))

    def set_dhcpv6_options_pd_interface(self, interface: str, pd_id: str, pd_interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_dhcpv6_options_pd_interface(interface, pd_id, pd_interface))

    def delete_dhcpv6_options_pd_interface(self, interface: str, pd_id: str, pd_interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_dhcpv6_options_pd_interface(interface, pd_id, pd_interface))

    def set_dhcpv6_options_pd_interface_address(self, interface: str, pd_id: str, pd_interface: str, address: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_dhcpv6_options_pd_interface_address(interface, pd_id, pd_interface, address))

    def delete_dhcpv6_options_pd_interface_address(self, interface: str, pd_id: str, pd_interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_dhcpv6_options_pd_interface_address_path(interface, pd_id, pd_interface))

    def set_dhcpv6_options_pd_interface_sla_id(self, interface: str, pd_id: str, pd_interface: str, sla_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_dhcpv6_options_pd_interface_sla_id(interface, pd_id, pd_interface, sla_id))

    def delete_dhcpv6_options_pd_interface_sla_id(self, interface: str, pd_id: str, pd_interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_dhcpv6_options_pd_interface_sla_id_path(interface, pd_id, pd_interface))

    def delete_ip(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_path(interface))

    def set_ip_adjust_mss(self, interface: str, mss: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_adjust_mss(interface, mss))

    def delete_ip_adjust_mss(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_adjust_mss_path(interface))

    def set_ip_arp_cache_timeout(self, interface: str, timeout: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_arp_cache_timeout(interface, timeout))

    def delete_ip_arp_cache_timeout(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_arp_cache_timeout_path(interface))

    def set_ip_disable_arp_filter(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_disable_arp_filter(interface))

    def delete_ip_disable_arp_filter(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_disable_arp_filter(interface))

    def set_ip_disable_forwarding(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_disable_forwarding(interface))

    def delete_ip_disable_forwarding(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_disable_forwarding(interface))

    def set_ip_enable_arp_accept(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_enable_arp_accept(interface))

    def delete_ip_enable_arp_accept(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_enable_arp_accept(interface))

    def set_ip_enable_arp_announce(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_enable_arp_announce(interface))

    def delete_ip_enable_arp_announce(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_enable_arp_announce(interface))

    def set_ip_enable_arp_ignore(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_enable_arp_ignore(interface))

    def delete_ip_enable_arp_ignore(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_enable_arp_ignore(interface))

    def set_ip_enable_directed_broadcast(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_enable_directed_broadcast(interface))

    def delete_ip_enable_directed_broadcast(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_enable_directed_broadcast(interface))

    def set_ip_enable_proxy_arp(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_enable_proxy_arp(interface))

    def delete_ip_enable_proxy_arp(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_enable_proxy_arp(interface))

    def set_ip_proxy_arp_pvlan(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_proxy_arp_pvlan(interface))

    def delete_ip_proxy_arp_pvlan(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_proxy_arp_pvlan(interface))

    def set_ip_source_validation(self, interface: str, mode: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ip_source_validation(interface, mode))

    def delete_ip_source_validation(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ip_source_validation_path(interface))

    def delete_ipv6(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_path(interface))

    def delete_ipv6_address(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_address_path(interface))

    def set_ipv6_accept_dad(self, interface: str, count: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_accept_dad(interface, count))

    def delete_ipv6_accept_dad(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_accept_dad_path(interface))

    def set_ipv6_address_autoconf(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_address_autoconf(interface))

    def delete_ipv6_address_autoconf(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_address_autoconf(interface))

    def set_ipv6_address_eui64(self, interface: str, prefix: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_address_eui64(interface, prefix))

    def delete_ipv6_address_eui64(self, interface: str, prefix: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_address_eui64(interface, prefix))

    def set_ipv6_address_interface_identifier(self, interface: str, identifier: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._versioned_path("ipv6 address interface-identifier", "get_ipv6_address_interface_identifier", interface, identifier))

    def delete_ipv6_address_interface_identifier(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._versioned_path("ipv6 address interface-identifier", "get_ipv6_address_interface_identifier_path", interface))

    def set_ipv6_address_no_default_link_local(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_address_no_default_link_local(interface))

    def delete_ipv6_address_no_default_link_local(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_address_no_default_link_local(interface))

    def set_ipv6_adjust_mss(self, interface: str, mss: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_adjust_mss(interface, mss))

    def delete_ipv6_adjust_mss(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_adjust_mss_path(interface))

    def set_ipv6_base_reachable_time(self, interface: str, seconds: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_base_reachable_time(interface, seconds))

    def delete_ipv6_base_reachable_time(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_base_reachable_time_path(interface))

    def set_ipv6_disable_forwarding(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_disable_forwarding(interface))

    def delete_ipv6_disable_forwarding(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_disable_forwarding(interface))

    def set_ipv6_dup_addr_detect_transmits(self, interface: str, count: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_dup_addr_detect_transmits(interface, count))

    def delete_ipv6_dup_addr_detect_transmits(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_dup_addr_detect_transmits_path(interface))

    def set_ipv6_source_validation(self, interface: str, mode: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_ipv6_source_validation(interface, mode))

    def delete_ipv6_source_validation(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_ipv6_source_validation_path(interface))

    def set_mode(self, interface: str, mode: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_mode(interface, mode))

    def delete_mode(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_mode_path(interface))

    def set_hash_policy(self, interface: str, policy: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_hash_policy(interface, policy))

    def delete_hash_policy(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_hash_policy_path(interface))

    def set_lacp_rate(self, interface: str, rate: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_lacp_rate(interface, rate))

    def delete_lacp_rate(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_lacp_rate_path(interface))

    def set_min_links(self, interface: str, links: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_min_links(interface, links))

    def delete_min_links(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_min_links_path(interface))

    def set_mii_mon_interval(self, interface: str, interval: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_mii_mon_interval(interface, interval))

    def delete_mii_mon_interval(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_mii_mon_interval_path(interface))

    def set_primary(self, interface: str, primary: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_primary(interface, primary))

    def delete_primary(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_primary_path(interface))

    def set_system_mac(self, interface: str, mac: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_system_mac(interface, mac))

    def delete_system_mac(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_system_mac_path(interface))

    def delete_member(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_member_path(interface))

    def set_member_interface(self, interface: str, member: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_member_interface(interface, member))

    def delete_member_interface(self, interface: str, member: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_member_interface(interface, member))

    def delete_arp_monitor(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_arp_monitor_path(interface))

    def set_arp_monitor_interval(self, interface: str, interval: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_arp_monitor_interval(interface, interval))

    def delete_arp_monitor_interval(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_arp_monitor_interval_path(interface))

    def set_arp_monitor_target(self, interface: str, target: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_arp_monitor_target(interface, target))

    def delete_arp_monitor_target(self, interface: str, target: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_arp_monitor_target(interface, target))

    def delete_evpn(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_evpn_path(interface))

    def set_evpn_es_df_pref(self, interface: str, preference: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_evpn_es_df_pref(interface, preference))

    def delete_evpn_es_df_pref(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_evpn_es_df_pref_path(interface))

    def set_evpn_es_id(self, interface: str, es_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_evpn_es_id(interface, es_id))

    def delete_evpn_es_id(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_evpn_es_id_path(interface))

    def set_evpn_es_sys_mac(self, interface: str, mac: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_evpn_es_sys_mac(interface, mac))

    def delete_evpn_es_sys_mac(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_evpn_es_sys_mac_path(interface))

    def set_evpn_uplink(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_evpn_uplink(interface))

    def delete_evpn_uplink(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_evpn_uplink(interface))

    def delete_eapol(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._versioned_path("eapol", "get_eapol_path", interface))

    def set_eapol_ca_certificate(self, interface: str, ca: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._versioned_path("eapol", "get_eapol_ca_certificate", interface, ca))

    def delete_eapol_ca_certificate(self, interface: str, ca: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._versioned_path("eapol", "get_eapol_ca_certificate", interface, ca))

    def set_eapol_certificate(self, interface: str, certificate: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._versioned_path("eapol", "get_eapol_certificate", interface, certificate))

    def delete_eapol_certificate(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._versioned_path("eapol", "get_eapol_certificate_path", interface))

    def set_eapol_passphrase(self, interface: str, passphrase: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._versioned_path("eapol", "get_eapol_passphrase", interface, passphrase))

    def delete_eapol_passphrase(self, interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._versioned_path("eapol", "get_eapol_passphrase_path", interface))

    # ========================================================================
    # VIF (802.1q VLAN)
    # ========================================================================

    def set_vif(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif(interface, vlan_id))

    def delete_vif(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif(interface, vlan_id))

    def set_vif_address(self, interface: str, vlan_id: str, address: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_address(interface, vlan_id, address))

    def delete_vif_address(self, interface: str, vlan_id: str, address: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_address(interface, vlan_id, address))

    def set_vif_description(self, interface: str, vlan_id: str, description: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_description(interface, vlan_id, description))

    def delete_vif_description(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_description_path(interface, vlan_id))

    def set_vif_mtu(self, interface: str, vlan_id: str, mtu: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_mtu(interface, vlan_id, mtu))

    def delete_vif_mtu(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_mtu_path(interface, vlan_id))

    def set_vif_mac(self, interface: str, vlan_id: str, mac: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_mac(interface, vlan_id, mac))

    def delete_vif_mac(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_mac_path(interface, vlan_id))

    def set_vif_vrf(self, interface: str, vlan_id: str, vrf: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_vrf(interface, vlan_id, vrf))

    def delete_vif_vrf(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_vrf_path(interface, vlan_id))

    def set_vif_disable(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_disable(interface, vlan_id))

    def delete_vif_disable(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_disable(interface, vlan_id))

    def set_vif_disable_link_detect(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_disable_link_detect(interface, vlan_id))

    def delete_vif_disable_link_detect(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_disable_link_detect(interface, vlan_id))

    def set_vif_redirect(self, interface: str, vlan_id: str, target: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_redirect(interface, vlan_id, target))

    def delete_vif_redirect(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_redirect_path(interface, vlan_id))

    def delete_vif_mirror(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_mirror_path(interface, vlan_id))

    def set_vif_mirror_ingress(self, interface: str, vlan_id: str, target: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_mirror_ingress(interface, vlan_id, target))

    def delete_vif_mirror_ingress(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_mirror_ingress_path(interface, vlan_id))

    def set_vif_mirror_egress(self, interface: str, vlan_id: str, target: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_mirror_egress(interface, vlan_id, target))

    def delete_vif_mirror_egress(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_mirror_egress_path(interface, vlan_id))

    def delete_vif_dhcp_options(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_dhcp_options_path(interface, vlan_id))

    def set_vif_dhcp_options_client_id(self, interface: str, vlan_id: str, client_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_dhcp_options_client_id(interface, vlan_id, client_id))

    def delete_vif_dhcp_options_client_id(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_dhcp_options_client_id_path(interface, vlan_id))

    def set_vif_dhcp_options_default_route_distance(self, interface: str, vlan_id: str, distance: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_dhcp_options_default_route_distance(interface, vlan_id, distance))

    def delete_vif_dhcp_options_default_route_distance(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_dhcp_options_default_route_distance_path(interface, vlan_id))

    def set_vif_dhcp_options_host_name(self, interface: str, vlan_id: str, host_name: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_dhcp_options_host_name(interface, vlan_id, host_name))

    def delete_vif_dhcp_options_host_name(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_dhcp_options_host_name_path(interface, vlan_id))

    def set_vif_dhcp_options_mtu(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_dhcp_options_mtu(interface, vlan_id))

    def delete_vif_dhcp_options_mtu(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_dhcp_options_mtu(interface, vlan_id))

    def set_vif_dhcp_options_no_default_route(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_dhcp_options_no_default_route(interface, vlan_id))

    def delete_vif_dhcp_options_no_default_route(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_dhcp_options_no_default_route(interface, vlan_id))

    def set_vif_dhcp_options_reject(self, interface: str, vlan_id: str, address: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_dhcp_options_reject(interface, vlan_id, address))

    def delete_vif_dhcp_options_reject(self, interface: str, vlan_id: str, address: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_dhcp_options_reject(interface, vlan_id, address))

    def set_vif_dhcp_options_user_class(self, interface: str, vlan_id: str, user_class: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_dhcp_options_user_class(interface, vlan_id, user_class))

    def delete_vif_dhcp_options_user_class(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_dhcp_options_user_class_path(interface, vlan_id))

    def set_vif_dhcp_options_vendor_class_id(self, interface: str, vlan_id: str, vendor_class_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_dhcp_options_vendor_class_id(interface, vlan_id, vendor_class_id))

    def delete_vif_dhcp_options_vendor_class_id(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_dhcp_options_vendor_class_id_path(interface, vlan_id))

    def delete_vif_dhcpv6_options(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_path(interface, vlan_id))

    def set_vif_dhcpv6_options_duid(self, interface: str, vlan_id: str, duid: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_dhcpv6_options_duid(interface, vlan_id, duid))

    def delete_vif_dhcpv6_options_duid(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_duid_path(interface, vlan_id))

    def set_vif_dhcpv6_options_no_release(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_dhcpv6_options_no_release(interface, vlan_id))

    def delete_vif_dhcpv6_options_no_release(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_no_release(interface, vlan_id))

    def set_vif_dhcpv6_options_no_request_dns(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._versioned_path("dhcpv6-options no-request-dns", "get_vif_dhcpv6_options_no_request_dns", interface, vlan_id))

    def delete_vif_dhcpv6_options_no_request_dns(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-dns", "get_vif_dhcpv6_options_no_request_dns", interface, vlan_id))

    def set_vif_dhcpv6_options_no_request_domain_name(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._versioned_path("dhcpv6-options no-request-domain-name", "get_vif_dhcpv6_options_no_request_domain_name", interface, vlan_id))

    def delete_vif_dhcpv6_options_no_request_domain_name(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-domain-name", "get_vif_dhcpv6_options_no_request_domain_name", interface, vlan_id))

    def set_vif_dhcpv6_options_parameters_only(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_dhcpv6_options_parameters_only(interface, vlan_id))

    def delete_vif_dhcpv6_options_parameters_only(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_parameters_only(interface, vlan_id))

    def set_vif_dhcpv6_options_rapid_commit(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_dhcpv6_options_rapid_commit(interface, vlan_id))

    def delete_vif_dhcpv6_options_rapid_commit(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_rapid_commit(interface, vlan_id))

    def set_vif_dhcpv6_options_temporary(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_dhcpv6_options_temporary(interface, vlan_id))

    def delete_vif_dhcpv6_options_temporary(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_temporary(interface, vlan_id))

    def delete_vif_dhcpv6_options_pd(self, interface: str, vlan_id: str, pd_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_pd(interface, vlan_id, pd_id))

    def set_vif_dhcpv6_options_pd_length(self, interface: str, vlan_id: str, pd_id: str, length: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_dhcpv6_options_pd_length(interface, vlan_id, pd_id, length))

    def delete_vif_dhcpv6_options_pd_length(self, interface: str, vlan_id: str, pd_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_pd_length_path(interface, vlan_id, pd_id))

    def set_vif_dhcpv6_options_pd_interface(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_dhcpv6_options_pd_interface(interface, vlan_id, pd_id, pd_interface))

    def delete_vif_dhcpv6_options_pd_interface(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_pd_interface(interface, vlan_id, pd_id, pd_interface))

    def set_vif_dhcpv6_options_pd_interface_address(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str, address: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_dhcpv6_options_pd_interface_address(interface, vlan_id, pd_id, pd_interface, address))

    def delete_vif_dhcpv6_options_pd_interface_address(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_pd_interface_address_path(interface, vlan_id, pd_id, pd_interface))

    def set_vif_dhcpv6_options_pd_interface_sla_id(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str, sla_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_dhcpv6_options_pd_interface_sla_id(interface, vlan_id, pd_id, pd_interface, sla_id))

    def delete_vif_dhcpv6_options_pd_interface_sla_id(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_pd_interface_sla_id_path(interface, vlan_id, pd_id, pd_interface))

    def delete_vif_ip(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ip_path(interface, vlan_id))

    def set_vif_ip_adjust_mss(self, interface: str, vlan_id: str, mss: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_ip_adjust_mss(interface, vlan_id, mss))

    def delete_vif_ip_adjust_mss(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ip_adjust_mss_path(interface, vlan_id))

    def set_vif_ip_arp_cache_timeout(self, interface: str, vlan_id: str, timeout: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_ip_arp_cache_timeout(interface, vlan_id, timeout))

    def delete_vif_ip_arp_cache_timeout(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ip_arp_cache_timeout_path(interface, vlan_id))

    def set_vif_ip_disable_arp_filter(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_ip_disable_arp_filter(interface, vlan_id))

    def delete_vif_ip_disable_arp_filter(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ip_disable_arp_filter(interface, vlan_id))

    def set_vif_ip_disable_forwarding(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_ip_disable_forwarding(interface, vlan_id))

    def delete_vif_ip_disable_forwarding(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ip_disable_forwarding(interface, vlan_id))

    def set_vif_ip_enable_arp_accept(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_ip_enable_arp_accept(interface, vlan_id))

    def delete_vif_ip_enable_arp_accept(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ip_enable_arp_accept(interface, vlan_id))

    def set_vif_ip_enable_arp_announce(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_ip_enable_arp_announce(interface, vlan_id))

    def delete_vif_ip_enable_arp_announce(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ip_enable_arp_announce(interface, vlan_id))

    def set_vif_ip_enable_arp_ignore(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_ip_enable_arp_ignore(interface, vlan_id))

    def delete_vif_ip_enable_arp_ignore(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ip_enable_arp_ignore(interface, vlan_id))

    def set_vif_ip_enable_directed_broadcast(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_ip_enable_directed_broadcast(interface, vlan_id))

    def delete_vif_ip_enable_directed_broadcast(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ip_enable_directed_broadcast(interface, vlan_id))

    def set_vif_ip_enable_proxy_arp(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_ip_enable_proxy_arp(interface, vlan_id))

    def delete_vif_ip_enable_proxy_arp(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ip_enable_proxy_arp(interface, vlan_id))

    def set_vif_ip_proxy_arp_pvlan(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_ip_proxy_arp_pvlan(interface, vlan_id))

    def delete_vif_ip_proxy_arp_pvlan(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ip_proxy_arp_pvlan(interface, vlan_id))

    def set_vif_ip_source_validation(self, interface: str, vlan_id: str, mode: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_ip_source_validation(interface, vlan_id, mode))

    def delete_vif_ip_source_validation(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ip_source_validation_path(interface, vlan_id))

    def delete_vif_ipv6(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ipv6_path(interface, vlan_id))

    def delete_vif_ipv6_address(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ipv6_address_path(interface, vlan_id))

    def set_vif_ipv6_accept_dad(self, interface: str, vlan_id: str, count: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_ipv6_accept_dad(interface, vlan_id, count))

    def delete_vif_ipv6_accept_dad(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ipv6_accept_dad_path(interface, vlan_id))

    def set_vif_ipv6_address_autoconf(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_ipv6_address_autoconf(interface, vlan_id))

    def delete_vif_ipv6_address_autoconf(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ipv6_address_autoconf(interface, vlan_id))

    def set_vif_ipv6_address_eui64(self, interface: str, vlan_id: str, prefix: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_ipv6_address_eui64(interface, vlan_id, prefix))

    def delete_vif_ipv6_address_eui64(self, interface: str, vlan_id: str, prefix: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ipv6_address_eui64(interface, vlan_id, prefix))

    def set_vif_ipv6_address_interface_identifier(self, interface: str, vlan_id: str, identifier: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._versioned_path("ipv6 address interface-identifier", "get_vif_ipv6_address_interface_identifier", interface, vlan_id, identifier))

    def delete_vif_ipv6_address_interface_identifier(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._versioned_path("ipv6 address interface-identifier", "get_vif_ipv6_address_interface_identifier_path", interface, vlan_id))

    def set_vif_ipv6_address_no_default_link_local(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_ipv6_address_no_default_link_local(interface, vlan_id))

    def delete_vif_ipv6_address_no_default_link_local(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ipv6_address_no_default_link_local(interface, vlan_id))

    def set_vif_ipv6_adjust_mss(self, interface: str, vlan_id: str, mss: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_ipv6_adjust_mss(interface, vlan_id, mss))

    def delete_vif_ipv6_adjust_mss(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ipv6_adjust_mss_path(interface, vlan_id))

    def set_vif_ipv6_base_reachable_time(self, interface: str, vlan_id: str, seconds: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_ipv6_base_reachable_time(interface, vlan_id, seconds))

    def delete_vif_ipv6_base_reachable_time(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ipv6_base_reachable_time_path(interface, vlan_id))

    def set_vif_ipv6_disable_forwarding(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_ipv6_disable_forwarding(interface, vlan_id))

    def delete_vif_ipv6_disable_forwarding(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ipv6_disable_forwarding(interface, vlan_id))

    def set_vif_ipv6_dup_addr_detect_transmits(self, interface: str, vlan_id: str, count: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_ipv6_dup_addr_detect_transmits(interface, vlan_id, count))

    def delete_vif_ipv6_dup_addr_detect_transmits(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ipv6_dup_addr_detect_transmits_path(interface, vlan_id))

    def set_vif_ipv6_source_validation(self, interface: str, vlan_id: str, mode: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_ipv6_source_validation(interface, vlan_id, mode))

    def delete_vif_ipv6_source_validation(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ipv6_source_validation_path(interface, vlan_id))

    def set_vif_egress_qos(self, interface: str, vlan_id: str, mapping: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_egress_qos(interface, vlan_id, mapping))

    def delete_vif_egress_qos(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_egress_qos_path(interface, vlan_id))

    def set_vif_ingress_qos(self, interface: str, vlan_id: str, mapping: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_ingress_qos(interface, vlan_id, mapping))

    def delete_vif_ingress_qos(self, interface: str, vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_ingress_qos_path(interface, vlan_id))

    # ========================================================================
    # VIF-S (QinQ service VLAN)
    # ========================================================================

    def set_vif_s(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s(interface, s_vlan_id))

    def delete_vif_s(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s(interface, s_vlan_id))

    def set_vif_s_address(self, interface: str, s_vlan_id: str, address: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_address(interface, s_vlan_id, address))

    def delete_vif_s_address(self, interface: str, s_vlan_id: str, address: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_address(interface, s_vlan_id, address))

    def set_vif_s_description(self, interface: str, s_vlan_id: str, description: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_description(interface, s_vlan_id, description))

    def delete_vif_s_description(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_description_path(interface, s_vlan_id))

    def set_vif_s_mtu(self, interface: str, s_vlan_id: str, mtu: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_mtu(interface, s_vlan_id, mtu))

    def delete_vif_s_mtu(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_mtu_path(interface, s_vlan_id))

    def set_vif_s_mac(self, interface: str, s_vlan_id: str, mac: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_mac(interface, s_vlan_id, mac))

    def delete_vif_s_mac(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_mac_path(interface, s_vlan_id))

    def set_vif_s_vrf(self, interface: str, s_vlan_id: str, vrf: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_vrf(interface, s_vlan_id, vrf))

    def delete_vif_s_vrf(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_vrf_path(interface, s_vlan_id))

    def set_vif_s_disable(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_disable(interface, s_vlan_id))

    def delete_vif_s_disable(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_disable(interface, s_vlan_id))

    def set_vif_s_disable_link_detect(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_disable_link_detect(interface, s_vlan_id))

    def delete_vif_s_disable_link_detect(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_disable_link_detect(interface, s_vlan_id))

    def set_vif_s_redirect(self, interface: str, s_vlan_id: str, target: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_redirect(interface, s_vlan_id, target))

    def delete_vif_s_redirect(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_redirect_path(interface, s_vlan_id))

    def delete_vif_s_mirror(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_mirror_path(interface, s_vlan_id))

    def set_vif_s_mirror_ingress(self, interface: str, s_vlan_id: str, target: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_mirror_ingress(interface, s_vlan_id, target))

    def delete_vif_s_mirror_ingress(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_mirror_ingress_path(interface, s_vlan_id))

    def set_vif_s_mirror_egress(self, interface: str, s_vlan_id: str, target: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_mirror_egress(interface, s_vlan_id, target))

    def delete_vif_s_mirror_egress(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_mirror_egress_path(interface, s_vlan_id))

    def delete_vif_s_dhcp_options(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_path(interface, s_vlan_id))

    def set_vif_s_dhcp_options_client_id(self, interface: str, s_vlan_id: str, client_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_dhcp_options_client_id(interface, s_vlan_id, client_id))

    def delete_vif_s_dhcp_options_client_id(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_client_id_path(interface, s_vlan_id))

    def set_vif_s_dhcp_options_default_route_distance(self, interface: str, s_vlan_id: str, distance: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_dhcp_options_default_route_distance(interface, s_vlan_id, distance))

    def delete_vif_s_dhcp_options_default_route_distance(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_default_route_distance_path(interface, s_vlan_id))

    def set_vif_s_dhcp_options_host_name(self, interface: str, s_vlan_id: str, host_name: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_dhcp_options_host_name(interface, s_vlan_id, host_name))

    def delete_vif_s_dhcp_options_host_name(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_host_name_path(interface, s_vlan_id))

    def set_vif_s_dhcp_options_mtu(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_dhcp_options_mtu(interface, s_vlan_id))

    def delete_vif_s_dhcp_options_mtu(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_mtu(interface, s_vlan_id))

    def set_vif_s_dhcp_options_no_default_route(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_dhcp_options_no_default_route(interface, s_vlan_id))

    def delete_vif_s_dhcp_options_no_default_route(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_no_default_route(interface, s_vlan_id))

    def set_vif_s_dhcp_options_reject(self, interface: str, s_vlan_id: str, address: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_dhcp_options_reject(interface, s_vlan_id, address))

    def delete_vif_s_dhcp_options_reject(self, interface: str, s_vlan_id: str, address: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_reject(interface, s_vlan_id, address))

    def set_vif_s_dhcp_options_user_class(self, interface: str, s_vlan_id: str, user_class: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_dhcp_options_user_class(interface, s_vlan_id, user_class))

    def delete_vif_s_dhcp_options_user_class(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_user_class_path(interface, s_vlan_id))

    def set_vif_s_dhcp_options_vendor_class_id(self, interface: str, s_vlan_id: str, vendor_class_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_dhcp_options_vendor_class_id(interface, s_vlan_id, vendor_class_id))

    def delete_vif_s_dhcp_options_vendor_class_id(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_vendor_class_id_path(interface, s_vlan_id))

    def delete_vif_s_dhcpv6_options(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_path(interface, s_vlan_id))

    def set_vif_s_dhcpv6_options_duid(self, interface: str, s_vlan_id: str, duid: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_duid(interface, s_vlan_id, duid))

    def delete_vif_s_dhcpv6_options_duid(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_duid_path(interface, s_vlan_id))

    def set_vif_s_dhcpv6_options_no_release(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_no_release(interface, s_vlan_id))

    def delete_vif_s_dhcpv6_options_no_release(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_no_release(interface, s_vlan_id))

    def set_vif_s_dhcpv6_options_no_request_dns(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._versioned_path("dhcpv6-options no-request-dns", "get_vif_s_dhcpv6_options_no_request_dns", interface, s_vlan_id))

    def delete_vif_s_dhcpv6_options_no_request_dns(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-dns", "get_vif_s_dhcpv6_options_no_request_dns", interface, s_vlan_id))

    def set_vif_s_dhcpv6_options_no_request_domain_name(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._versioned_path("dhcpv6-options no-request-domain-name", "get_vif_s_dhcpv6_options_no_request_domain_name", interface, s_vlan_id))

    def delete_vif_s_dhcpv6_options_no_request_domain_name(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-domain-name", "get_vif_s_dhcpv6_options_no_request_domain_name", interface, s_vlan_id))

    def set_vif_s_dhcpv6_options_parameters_only(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_parameters_only(interface, s_vlan_id))

    def delete_vif_s_dhcpv6_options_parameters_only(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_parameters_only(interface, s_vlan_id))

    def set_vif_s_dhcpv6_options_rapid_commit(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_rapid_commit(interface, s_vlan_id))

    def delete_vif_s_dhcpv6_options_rapid_commit(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_rapid_commit(interface, s_vlan_id))

    def set_vif_s_dhcpv6_options_temporary(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_temporary(interface, s_vlan_id))

    def delete_vif_s_dhcpv6_options_temporary(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_temporary(interface, s_vlan_id))

    def delete_vif_s_dhcpv6_options_pd(self, interface: str, s_vlan_id: str, pd_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_pd(interface, s_vlan_id, pd_id))

    def set_vif_s_dhcpv6_options_pd_length(self, interface: str, s_vlan_id: str, pd_id: str, length: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_pd_length(interface, s_vlan_id, pd_id, length))

    def delete_vif_s_dhcpv6_options_pd_length(self, interface: str, s_vlan_id: str, pd_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_pd_length_path(interface, s_vlan_id, pd_id))

    def set_vif_s_dhcpv6_options_pd_interface(self, interface: str, s_vlan_id: str, pd_id: str, pd_interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_pd_interface(interface, s_vlan_id, pd_id, pd_interface))

    def delete_vif_s_dhcpv6_options_pd_interface(self, interface: str, s_vlan_id: str, pd_id: str, pd_interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_pd_interface(interface, s_vlan_id, pd_id, pd_interface))

    def set_vif_s_dhcpv6_options_pd_interface_address(self, interface: str, s_vlan_id: str, pd_id: str, pd_interface: str, address: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_pd_interface_address(interface, s_vlan_id, pd_id, pd_interface, address))

    def delete_vif_s_dhcpv6_options_pd_interface_address(self, interface: str, s_vlan_id: str, pd_id: str, pd_interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_pd_interface_address_path(interface, s_vlan_id, pd_id, pd_interface))

    def set_vif_s_dhcpv6_options_pd_interface_sla_id(self, interface: str, s_vlan_id: str, pd_id: str, pd_interface: str, sla_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_pd_interface_sla_id(interface, s_vlan_id, pd_id, pd_interface, sla_id))

    def delete_vif_s_dhcpv6_options_pd_interface_sla_id(self, interface: str, s_vlan_id: str, pd_id: str, pd_interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_pd_interface_sla_id_path(interface, s_vlan_id, pd_id, pd_interface))

    def delete_vif_s_ip(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_ip_path(interface, s_vlan_id))

    def set_vif_s_ip_adjust_mss(self, interface: str, s_vlan_id: str, mss: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_ip_adjust_mss(interface, s_vlan_id, mss))

    def delete_vif_s_ip_adjust_mss(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_ip_adjust_mss_path(interface, s_vlan_id))

    def set_vif_s_ip_arp_cache_timeout(self, interface: str, s_vlan_id: str, timeout: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_ip_arp_cache_timeout(interface, s_vlan_id, timeout))

    def delete_vif_s_ip_arp_cache_timeout(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_ip_arp_cache_timeout_path(interface, s_vlan_id))

    def set_vif_s_ip_disable_arp_filter(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_ip_disable_arp_filter(interface, s_vlan_id))

    def delete_vif_s_ip_disable_arp_filter(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_ip_disable_arp_filter(interface, s_vlan_id))

    def set_vif_s_ip_disable_forwarding(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_ip_disable_forwarding(interface, s_vlan_id))

    def delete_vif_s_ip_disable_forwarding(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_ip_disable_forwarding(interface, s_vlan_id))

    def set_vif_s_ip_enable_arp_accept(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_ip_enable_arp_accept(interface, s_vlan_id))

    def delete_vif_s_ip_enable_arp_accept(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_ip_enable_arp_accept(interface, s_vlan_id))

    def set_vif_s_ip_enable_arp_announce(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_ip_enable_arp_announce(interface, s_vlan_id))

    def delete_vif_s_ip_enable_arp_announce(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_ip_enable_arp_announce(interface, s_vlan_id))

    def set_vif_s_ip_enable_arp_ignore(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_ip_enable_arp_ignore(interface, s_vlan_id))

    def delete_vif_s_ip_enable_arp_ignore(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_ip_enable_arp_ignore(interface, s_vlan_id))

    def set_vif_s_ip_enable_directed_broadcast(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_ip_enable_directed_broadcast(interface, s_vlan_id))

    def delete_vif_s_ip_enable_directed_broadcast(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_ip_enable_directed_broadcast(interface, s_vlan_id))

    def set_vif_s_ip_enable_proxy_arp(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_ip_enable_proxy_arp(interface, s_vlan_id))

    def delete_vif_s_ip_enable_proxy_arp(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_ip_enable_proxy_arp(interface, s_vlan_id))

    def set_vif_s_ip_proxy_arp_pvlan(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_ip_proxy_arp_pvlan(interface, s_vlan_id))

    def delete_vif_s_ip_proxy_arp_pvlan(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_ip_proxy_arp_pvlan(interface, s_vlan_id))

    def set_vif_s_ip_source_validation(self, interface: str, s_vlan_id: str, mode: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_ip_source_validation(interface, s_vlan_id, mode))

    def delete_vif_s_ip_source_validation(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_ip_source_validation_path(interface, s_vlan_id))

    def delete_vif_s_ipv6(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_ipv6_path(interface, s_vlan_id))

    def delete_vif_s_ipv6_address(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_ipv6_address_path(interface, s_vlan_id))

    def set_vif_s_ipv6_accept_dad(self, interface: str, s_vlan_id: str, count: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_ipv6_accept_dad(interface, s_vlan_id, count))

    def delete_vif_s_ipv6_accept_dad(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_ipv6_accept_dad_path(interface, s_vlan_id))

    def set_vif_s_ipv6_address_autoconf(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_ipv6_address_autoconf(interface, s_vlan_id))

    def delete_vif_s_ipv6_address_autoconf(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_ipv6_address_autoconf(interface, s_vlan_id))

    def set_vif_s_ipv6_address_eui64(self, interface: str, s_vlan_id: str, prefix: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_ipv6_address_eui64(interface, s_vlan_id, prefix))

    def delete_vif_s_ipv6_address_eui64(self, interface: str, s_vlan_id: str, prefix: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_ipv6_address_eui64(interface, s_vlan_id, prefix))

    def set_vif_s_ipv6_address_interface_identifier(self, interface: str, s_vlan_id: str, identifier: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._versioned_path("ipv6 address interface-identifier", "get_vif_s_ipv6_address_interface_identifier", interface, s_vlan_id, identifier))

    def delete_vif_s_ipv6_address_interface_identifier(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._versioned_path("ipv6 address interface-identifier", "get_vif_s_ipv6_address_interface_identifier_path", interface, s_vlan_id))

    def set_vif_s_ipv6_address_no_default_link_local(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_ipv6_address_no_default_link_local(interface, s_vlan_id))

    def delete_vif_s_ipv6_address_no_default_link_local(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_ipv6_address_no_default_link_local(interface, s_vlan_id))

    def set_vif_s_ipv6_adjust_mss(self, interface: str, s_vlan_id: str, mss: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_ipv6_adjust_mss(interface, s_vlan_id, mss))

    def delete_vif_s_ipv6_adjust_mss(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_ipv6_adjust_mss_path(interface, s_vlan_id))

    def set_vif_s_ipv6_base_reachable_time(self, interface: str, s_vlan_id: str, seconds: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_ipv6_base_reachable_time(interface, s_vlan_id, seconds))

    def delete_vif_s_ipv6_base_reachable_time(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_ipv6_base_reachable_time_path(interface, s_vlan_id))

    def set_vif_s_ipv6_disable_forwarding(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_ipv6_disable_forwarding(interface, s_vlan_id))

    def delete_vif_s_ipv6_disable_forwarding(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_ipv6_disable_forwarding(interface, s_vlan_id))

    def set_vif_s_ipv6_dup_addr_detect_transmits(self, interface: str, s_vlan_id: str, count: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_ipv6_dup_addr_detect_transmits(interface, s_vlan_id, count))

    def delete_vif_s_ipv6_dup_addr_detect_transmits(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_ipv6_dup_addr_detect_transmits_path(interface, s_vlan_id))

    def set_vif_s_ipv6_source_validation(self, interface: str, s_vlan_id: str, mode: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_ipv6_source_validation(interface, s_vlan_id, mode))

    def delete_vif_s_ipv6_source_validation(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_ipv6_source_validation_path(interface, s_vlan_id))

    def set_vif_s_protocol(self, interface: str, s_vlan_id: str, protocol: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_s_protocol(interface, s_vlan_id, protocol))

    def delete_vif_s_protocol(self, interface: str, s_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_s_protocol_path(interface, s_vlan_id))

    # ========================================================================
    # VIF-C (QinQ customer VLAN)
    # ========================================================================

    def set_vif_c(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_address(self, interface: str, s_vlan_id: str, c_vlan_id: str, address: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_address(interface, s_vlan_id, c_vlan_id, address))

    def delete_vif_c_address(self, interface: str, s_vlan_id: str, c_vlan_id: str, address: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_address(interface, s_vlan_id, c_vlan_id, address))

    def set_vif_c_description(self, interface: str, s_vlan_id: str, c_vlan_id: str, description: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_description(interface, s_vlan_id, c_vlan_id, description))

    def delete_vif_c_description(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_description_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_mtu(self, interface: str, s_vlan_id: str, c_vlan_id: str, mtu: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_mtu(interface, s_vlan_id, c_vlan_id, mtu))

    def delete_vif_c_mtu(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_mtu_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_mac(self, interface: str, s_vlan_id: str, c_vlan_id: str, mac: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_mac(interface, s_vlan_id, c_vlan_id, mac))

    def delete_vif_c_mac(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_mac_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_vrf(self, interface: str, s_vlan_id: str, c_vlan_id: str, vrf: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_vrf(interface, s_vlan_id, c_vlan_id, vrf))

    def delete_vif_c_vrf(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_vrf_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_disable(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_disable(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_disable(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_disable(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_disable_link_detect(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_disable_link_detect(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_disable_link_detect(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_disable_link_detect(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_redirect(self, interface: str, s_vlan_id: str, c_vlan_id: str, target: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_redirect(interface, s_vlan_id, c_vlan_id, target))

    def delete_vif_c_redirect(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_redirect_path(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_mirror(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_mirror_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_mirror_ingress(self, interface: str, s_vlan_id: str, c_vlan_id: str, target: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_mirror_ingress(interface, s_vlan_id, c_vlan_id, target))

    def delete_vif_c_mirror_ingress(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_mirror_ingress_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_mirror_egress(self, interface: str, s_vlan_id: str, c_vlan_id: str, target: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_mirror_egress(interface, s_vlan_id, c_vlan_id, target))

    def delete_vif_c_mirror_egress(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_mirror_egress_path(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcp_options(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcp_options_client_id(self, interface: str, s_vlan_id: str, c_vlan_id: str, client_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_dhcp_options_client_id(interface, s_vlan_id, c_vlan_id, client_id))

    def delete_vif_c_dhcp_options_client_id(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_client_id_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcp_options_default_route_distance(self, interface: str, s_vlan_id: str, c_vlan_id: str, distance: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_dhcp_options_default_route_distance(interface, s_vlan_id, c_vlan_id, distance))

    def delete_vif_c_dhcp_options_default_route_distance(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_default_route_distance_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcp_options_host_name(self, interface: str, s_vlan_id: str, c_vlan_id: str, host_name: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_dhcp_options_host_name(interface, s_vlan_id, c_vlan_id, host_name))

    def delete_vif_c_dhcp_options_host_name(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_host_name_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcp_options_mtu(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_dhcp_options_mtu(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcp_options_mtu(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_mtu(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcp_options_no_default_route(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_dhcp_options_no_default_route(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcp_options_no_default_route(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_no_default_route(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcp_options_reject(self, interface: str, s_vlan_id: str, c_vlan_id: str, address: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_dhcp_options_reject(interface, s_vlan_id, c_vlan_id, address))

    def delete_vif_c_dhcp_options_reject(self, interface: str, s_vlan_id: str, c_vlan_id: str, address: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_reject(interface, s_vlan_id, c_vlan_id, address))

    def set_vif_c_dhcp_options_user_class(self, interface: str, s_vlan_id: str, c_vlan_id: str, user_class: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_dhcp_options_user_class(interface, s_vlan_id, c_vlan_id, user_class))

    def delete_vif_c_dhcp_options_user_class(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_user_class_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcp_options_vendor_class_id(self, interface: str, s_vlan_id: str, c_vlan_id: str, vendor_class_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_dhcp_options_vendor_class_id(interface, s_vlan_id, c_vlan_id, vendor_class_id))

    def delete_vif_c_dhcp_options_vendor_class_id(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_vendor_class_id_path(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcpv6_options(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcpv6_options_duid(self, interface: str, s_vlan_id: str, c_vlan_id: str, duid: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_duid(interface, s_vlan_id, c_vlan_id, duid))

    def delete_vif_c_dhcpv6_options_duid(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_duid_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcpv6_options_no_release(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_no_release(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcpv6_options_no_release(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_no_release(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcpv6_options_no_request_dns(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._versioned_path("dhcpv6-options no-request-dns", "get_vif_c_dhcpv6_options_no_request_dns", interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcpv6_options_no_request_dns(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-dns", "get_vif_c_dhcpv6_options_no_request_dns", interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcpv6_options_no_request_domain_name(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._versioned_path("dhcpv6-options no-request-domain-name", "get_vif_c_dhcpv6_options_no_request_domain_name", interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcpv6_options_no_request_domain_name(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-domain-name", "get_vif_c_dhcpv6_options_no_request_domain_name", interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcpv6_options_parameters_only(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_parameters_only(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcpv6_options_parameters_only(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_parameters_only(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcpv6_options_rapid_commit(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_rapid_commit(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcpv6_options_rapid_commit(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_rapid_commit(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcpv6_options_temporary(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_temporary(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcpv6_options_temporary(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_temporary(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcpv6_options_pd(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_pd(interface, s_vlan_id, c_vlan_id, pd_id))

    def set_vif_c_dhcpv6_options_pd_length(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, length: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_pd_length(interface, s_vlan_id, c_vlan_id, pd_id, length))

    def delete_vif_c_dhcpv6_options_pd_length(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_pd_length_path(interface, s_vlan_id, c_vlan_id, pd_id))

    def set_vif_c_dhcpv6_options_pd_interface(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, pd_interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_pd_interface(interface, s_vlan_id, c_vlan_id, pd_id, pd_interface))

    def delete_vif_c_dhcpv6_options_pd_interface(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, pd_interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_pd_interface(interface, s_vlan_id, c_vlan_id, pd_id, pd_interface))

    def set_vif_c_dhcpv6_options_pd_interface_address(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, pd_interface: str, address: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_pd_interface_address(interface, s_vlan_id, c_vlan_id, pd_id, pd_interface, address))

    def delete_vif_c_dhcpv6_options_pd_interface_address(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, pd_interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_pd_interface_address_path(interface, s_vlan_id, c_vlan_id, pd_id, pd_interface))

    def set_vif_c_dhcpv6_options_pd_interface_sla_id(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, pd_interface: str, sla_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_pd_interface_sla_id(interface, s_vlan_id, c_vlan_id, pd_id, pd_interface, sla_id))

    def delete_vif_c_dhcpv6_options_pd_interface_sla_id(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, pd_interface: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_pd_interface_sla_id_path(interface, s_vlan_id, c_vlan_id, pd_id, pd_interface))

    def delete_vif_c_ip(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_ip_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_adjust_mss(self, interface: str, s_vlan_id: str, c_vlan_id: str, mss: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_ip_adjust_mss(interface, s_vlan_id, c_vlan_id, mss))

    def delete_vif_c_ip_adjust_mss(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_ip_adjust_mss_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_arp_cache_timeout(self, interface: str, s_vlan_id: str, c_vlan_id: str, timeout: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_ip_arp_cache_timeout(interface, s_vlan_id, c_vlan_id, timeout))

    def delete_vif_c_ip_arp_cache_timeout(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_ip_arp_cache_timeout_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_disable_arp_filter(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_ip_disable_arp_filter(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_disable_arp_filter(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_ip_disable_arp_filter(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_disable_forwarding(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_ip_disable_forwarding(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_disable_forwarding(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_ip_disable_forwarding(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_enable_arp_accept(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_ip_enable_arp_accept(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_enable_arp_accept(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_ip_enable_arp_accept(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_enable_arp_announce(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_ip_enable_arp_announce(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_enable_arp_announce(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_ip_enable_arp_announce(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_enable_arp_ignore(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_ip_enable_arp_ignore(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_enable_arp_ignore(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_ip_enable_arp_ignore(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_enable_directed_broadcast(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_ip_enable_directed_broadcast(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_enable_directed_broadcast(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_ip_enable_directed_broadcast(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_enable_proxy_arp(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_ip_enable_proxy_arp(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_enable_proxy_arp(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_ip_enable_proxy_arp(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_proxy_arp_pvlan(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_ip_proxy_arp_pvlan(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_proxy_arp_pvlan(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_ip_proxy_arp_pvlan(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_source_validation(self, interface: str, s_vlan_id: str, c_vlan_id: str, mode: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_ip_source_validation(interface, s_vlan_id, c_vlan_id, mode))

    def delete_vif_c_ip_source_validation(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_ip_source_validation_path(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ipv6(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_ipv6_path(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ipv6_address(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_ipv6_address_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_accept_dad(self, interface: str, s_vlan_id: str, c_vlan_id: str, count: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_ipv6_accept_dad(interface, s_vlan_id, c_vlan_id, count))

    def delete_vif_c_ipv6_accept_dad(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_ipv6_accept_dad_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_address_autoconf(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_ipv6_address_autoconf(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ipv6_address_autoconf(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_ipv6_address_autoconf(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_address_eui64(self, interface: str, s_vlan_id: str, c_vlan_id: str, prefix: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_ipv6_address_eui64(interface, s_vlan_id, c_vlan_id, prefix))

    def delete_vif_c_ipv6_address_eui64(self, interface: str, s_vlan_id: str, c_vlan_id: str, prefix: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_ipv6_address_eui64(interface, s_vlan_id, c_vlan_id, prefix))

    def set_vif_c_ipv6_address_interface_identifier(self, interface: str, s_vlan_id: str, c_vlan_id: str, identifier: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._versioned_path("ipv6 address interface-identifier", "get_vif_c_ipv6_address_interface_identifier", interface, s_vlan_id, c_vlan_id, identifier))

    def delete_vif_c_ipv6_address_interface_identifier(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._versioned_path("ipv6 address interface-identifier", "get_vif_c_ipv6_address_interface_identifier_path", interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_address_no_default_link_local(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_ipv6_address_no_default_link_local(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ipv6_address_no_default_link_local(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_ipv6_address_no_default_link_local(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_adjust_mss(self, interface: str, s_vlan_id: str, c_vlan_id: str, mss: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_ipv6_adjust_mss(interface, s_vlan_id, c_vlan_id, mss))

    def delete_vif_c_ipv6_adjust_mss(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_ipv6_adjust_mss_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_base_reachable_time(self, interface: str, s_vlan_id: str, c_vlan_id: str, seconds: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_ipv6_base_reachable_time(interface, s_vlan_id, c_vlan_id, seconds))

    def delete_vif_c_ipv6_base_reachable_time(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_ipv6_base_reachable_time_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_disable_forwarding(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_ipv6_disable_forwarding(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ipv6_disable_forwarding(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_ipv6_disable_forwarding(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_dup_addr_detect_transmits(self, interface: str, s_vlan_id: str, c_vlan_id: str, count: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_ipv6_dup_addr_detect_transmits(interface, s_vlan_id, c_vlan_id, count))

    def delete_vif_c_ipv6_dup_addr_detect_transmits(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_ipv6_dup_addr_detect_transmits_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_source_validation(self, interface: str, s_vlan_id: str, c_vlan_id: str, mode: str) -> "BondingInterfaceBuilderMixin":
        return self.add_set(self._mapper().get_vif_c_ipv6_source_validation(interface, s_vlan_id, c_vlan_id, mode))

    def delete_vif_c_ipv6_source_validation(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "BondingInterfaceBuilderMixin":
        return self.add_delete(self._mapper().get_vif_c_ipv6_source_validation_path(interface, s_vlan_id, c_vlan_id))
