"""
WWAN (cellular modem) Interface Batch Builder

One op per lab leaf of ``interfaces wwan <wwanN>``, plus the section deletes
the screen uses when it empties a container. Every leaf pseudo-ethernet and
ethernet also have at the interface level uses their op name and signature.
Ops for leaves only some versions have go through ``_versioned_path``, which
raises ``ValueError`` when the device lacks the node (the batch router turns
that into a 400).

There is no bare ``set_interface``: the device refuses a wwan interface
without ``apn``. Authentication commits only with both ``username`` and
``password`` set, and is removed with ``delete_authentication``.
"""

from typing import Any, Dict, List, cast

from vyos_builders.base import BatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.wwan import WwanInterfaceMapper


class WwanInterfaceBatchBuilder(BatchBuilder):
    """Batch builder for WWAN interface operations."""

    _INTERNAL_BUILDER_METHODS = frozenset({
        "add_set", "add_delete", "add_multiple_sets", "clear",
        "get_operations", "operation_count", "is_empty", "get_capabilities",
    })

    def __init__(self, version: str):
        super().__init__(version)
        self.interface_mapper_key = "interface_wwan"
        self.mappers = {
            self.interface_mapper_key: CommandMapperRegistry.get_mapper(self.interface_mapper_key, version)
        }

    # ========================================================================
    # Core
    # ========================================================================

    def add_multiple_sets(self, paths: List[List[str]]) -> "WwanInterfaceBatchBuilder":
        for path in paths:
            self.add_set(path)
        return self

    def clear(self) -> None:
        self._operations = []

    def operation_count(self) -> int:
        return len(self._operations)

    def _mapper(self) -> WwanInterfaceMapper:
        return cast(WwanInterfaceMapper, self.mappers[self.interface_mapper_key])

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
                "source_validation": mapper.source_validation_values(),
                "accept_dad": mapper.accept_dad_values(),
                "address_keywords": mapper.address_keywords(),
                "adjust_mss_keywords": mapper.adjust_mss_keywords(),
            },
            "ranges": mapper.ranges(),
            "defaults": mapper.default_values(),
            "limits": mapper.limits(),
        }

    # ========================================================================
    # Interface
    # ========================================================================

    def delete_interface(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete the interface."""
        return self.add_delete(self._mapper().get_interface(interface))

    def set_interface_address(self, interface: str, address: str) -> "WwanInterfaceBatchBuilder":
        """Set ``address <address>`` on the interface."""
        return self.add_set(self._mapper().get_address(interface, address))

    def delete_interface_address(self, interface: str, address: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``address <address>`` on the interface."""
        return self.add_delete(self._mapper().get_address(interface, address))

    def set_interface_description(self, interface: str, description: str) -> "WwanInterfaceBatchBuilder":
        """Set ``description <description>`` on the interface."""
        return self.add_set(self._mapper().get_description(interface, description))

    def delete_interface_description(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``description`` on the interface."""
        return self.add_delete(self._mapper().get_description_path(interface))

    def set_interface_mtu(self, interface: str, mtu: str) -> "WwanInterfaceBatchBuilder":
        """Set ``mtu <mtu>`` on the interface."""
        return self.add_set(self._mapper().get_mtu(interface, mtu))

    def delete_interface_mtu(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``mtu`` on the interface."""
        return self.add_delete(self._mapper().get_mtu_path(interface))

    def set_interface_vrf(self, interface: str, vrf: str) -> "WwanInterfaceBatchBuilder":
        """Set ``vrf <vrf>`` on the interface."""
        return self.add_set(self._mapper().get_vrf(interface, vrf))

    def delete_interface_vrf(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``vrf`` on the interface."""
        return self.add_delete(self._mapper().get_vrf_path(interface))

    def set_interface_disable(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Set ``disable`` on the interface."""
        return self.add_set(self._mapper().get_disable(interface))

    def delete_interface_disable(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``disable`` on the interface."""
        return self.add_delete(self._mapper().get_disable(interface))

    def set_disable_link_detect(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Set ``disable-link-detect`` on the interface."""
        return self.add_set(self._mapper().get_disable_link_detect(interface))

    def delete_disable_link_detect(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``disable-link-detect`` on the interface."""
        return self.add_delete(self._mapper().get_disable_link_detect(interface))

    def set_redirect(self, interface: str, target: str) -> "WwanInterfaceBatchBuilder":
        """Set ``redirect <target>`` on the interface."""
        return self.add_set(self._mapper().get_redirect(interface, target))

    def delete_redirect(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``redirect`` on the interface."""
        return self.add_delete(self._mapper().get_redirect_path(interface))

    def delete_mirror(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``mirror`` on the interface."""
        return self.add_delete(self._mapper().get_mirror_path(interface))

    def set_mirror_ingress(self, interface: str, target: str) -> "WwanInterfaceBatchBuilder":
        """Set ``mirror ingress <target>`` on the interface."""
        return self.add_set(self._mapper().get_mirror_ingress(interface, target))

    def delete_mirror_ingress(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``mirror ingress`` on the interface."""
        return self.add_delete(self._mapper().get_mirror_ingress_path(interface))

    def set_mirror_egress(self, interface: str, target: str) -> "WwanInterfaceBatchBuilder":
        """Set ``mirror egress <target>`` on the interface."""
        return self.add_set(self._mapper().get_mirror_egress(interface, target))

    def delete_mirror_egress(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``mirror egress`` on the interface."""
        return self.add_delete(self._mapper().get_mirror_egress_path(interface))

    def delete_dhcp_options(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``dhcp-options`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_path(interface))

    def set_dhcp_options_client_id(self, interface: str, client_id: str) -> "WwanInterfaceBatchBuilder":
        """Set ``dhcp-options client-id <client_id>`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_client_id(interface, client_id))

    def delete_dhcp_options_client_id(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``dhcp-options client-id`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_client_id_path(interface))

    def set_dhcp_options_default_route_distance(self, interface: str, distance: str) -> "WwanInterfaceBatchBuilder":
        """Set ``dhcp-options default-route-distance <distance>`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_default_route_distance(interface, distance))

    def delete_dhcp_options_default_route_distance(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``dhcp-options default-route-distance`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_default_route_distance_path(interface))

    def set_dhcp_options_host_name(self, interface: str, host_name: str) -> "WwanInterfaceBatchBuilder":
        """Set ``dhcp-options host-name <host_name>`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_host_name(interface, host_name))

    def delete_dhcp_options_host_name(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``dhcp-options host-name`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_host_name_path(interface))

    def set_dhcp_options_mtu(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Set ``dhcp-options mtu`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_mtu(interface))

    def delete_dhcp_options_mtu(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``dhcp-options mtu`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_mtu(interface))

    def set_dhcp_options_no_default_route(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Set ``dhcp-options no-default-route`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_no_default_route(interface))

    def delete_dhcp_options_no_default_route(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``dhcp-options no-default-route`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_no_default_route(interface))

    def set_dhcp_options_reject(self, interface: str, address: str) -> "WwanInterfaceBatchBuilder":
        """Set ``dhcp-options reject <address>`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_reject(interface, address))

    def delete_dhcp_options_reject(self, interface: str, address: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``dhcp-options reject <address>`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_reject(interface, address))

    def set_dhcp_options_user_class(self, interface: str, user_class: str) -> "WwanInterfaceBatchBuilder":
        """Set ``dhcp-options user-class <user_class>`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_user_class(interface, user_class))

    def delete_dhcp_options_user_class(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``dhcp-options user-class`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_user_class_path(interface))

    def set_dhcp_options_vendor_class_id(self, interface: str, vendor_class_id: str) -> "WwanInterfaceBatchBuilder":
        """Set ``dhcp-options vendor-class-id <vendor_class_id>`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_vendor_class_id(interface, vendor_class_id))

    def delete_dhcp_options_vendor_class_id(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``dhcp-options vendor-class-id`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_vendor_class_id_path(interface))

    def delete_dhcpv6_options(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``dhcpv6-options`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_path(interface))

    def set_dhcpv6_options_duid(self, interface: str, duid: str) -> "WwanInterfaceBatchBuilder":
        """Set ``dhcpv6-options duid <duid>`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_duid(interface, duid))

    def delete_dhcpv6_options_duid(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``dhcpv6-options duid`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_duid_path(interface))

    def set_dhcpv6_options_no_release(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Set ``dhcpv6-options no-release`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_no_release(interface))

    def delete_dhcpv6_options_no_release(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``dhcpv6-options no-release`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_no_release(interface))

    def set_dhcpv6_options_no_request_dns(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Set ``dhcpv6-options no-request-dns`` on the interface."""
        return self.add_set(self._versioned_path("dhcpv6-options no-request-dns", "get_dhcpv6_options_no_request_dns", interface))

    def delete_dhcpv6_options_no_request_dns(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``dhcpv6-options no-request-dns`` on the interface."""
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-dns", "get_dhcpv6_options_no_request_dns", interface))

    def set_dhcpv6_options_no_request_domain_name(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Set ``dhcpv6-options no-request-domain-name`` on the interface."""
        return self.add_set(self._versioned_path("dhcpv6-options no-request-domain-name", "get_dhcpv6_options_no_request_domain_name", interface))

    def delete_dhcpv6_options_no_request_domain_name(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``dhcpv6-options no-request-domain-name`` on the interface."""
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-domain-name", "get_dhcpv6_options_no_request_domain_name", interface))

    def set_dhcpv6_options_parameters_only(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Set ``dhcpv6-options parameters-only`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_parameters_only(interface))

    def delete_dhcpv6_options_parameters_only(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``dhcpv6-options parameters-only`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_parameters_only(interface))

    def set_dhcpv6_options_rapid_commit(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Set ``dhcpv6-options rapid-commit`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_rapid_commit(interface))

    def delete_dhcpv6_options_rapid_commit(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``dhcpv6-options rapid-commit`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_rapid_commit(interface))

    def set_dhcpv6_options_temporary(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Set ``dhcpv6-options temporary`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_temporary(interface))

    def delete_dhcpv6_options_temporary(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``dhcpv6-options temporary`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_temporary(interface))

    def set_dhcpv6_options_pd(self, interface: str, pd_id: str) -> "WwanInterfaceBatchBuilder":
        """Set ``dhcpv6-options pd <pd_id>`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_pd(interface, pd_id))

    def delete_dhcpv6_options_pd(self, interface: str, pd_id: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``dhcpv6-options pd <pd_id>`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_pd(interface, pd_id))

    def set_dhcpv6_options_pd_length(self, interface: str, pd_id: str, length: str) -> "WwanInterfaceBatchBuilder":
        """Set ``dhcpv6-options pd <pd_id> length <length>`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_pd_length(interface, pd_id, length))

    def delete_dhcpv6_options_pd_length(self, interface: str, pd_id: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``dhcpv6-options pd <pd_id> length`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_pd_length_path(interface, pd_id))

    def set_dhcpv6_options_pd_interface(self, interface: str, pd_id: str, pd_interface: str) -> "WwanInterfaceBatchBuilder":
        """Set ``dhcpv6-options pd <pd_id> interface <pd_interface>`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_pd_interface(interface, pd_id, pd_interface))

    def delete_dhcpv6_options_pd_interface(self, interface: str, pd_id: str, pd_interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``dhcpv6-options pd <pd_id> interface <pd_interface>`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_pd_interface(interface, pd_id, pd_interface))

    def set_dhcpv6_options_pd_interface_address(self, interface: str, pd_id: str, pd_interface: str, address: str) -> "WwanInterfaceBatchBuilder":
        """Set ``dhcpv6-options pd <pd_id> interface <pd_interface> address <address>`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_pd_interface_address(interface, pd_id, pd_interface, address))

    def delete_dhcpv6_options_pd_interface_address(self, interface: str, pd_id: str, pd_interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``dhcpv6-options pd <pd_id> interface <pd_interface> address`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_pd_interface_address_path(interface, pd_id, pd_interface))

    def set_dhcpv6_options_pd_interface_sla_id(self, interface: str, pd_id: str, pd_interface: str, sla_id: str) -> "WwanInterfaceBatchBuilder":
        """Set ``dhcpv6-options pd <pd_id> interface <pd_interface> sla-id <sla_id>`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_pd_interface_sla_id(interface, pd_id, pd_interface, sla_id))

    def delete_dhcpv6_options_pd_interface_sla_id(self, interface: str, pd_id: str, pd_interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``dhcpv6-options pd <pd_id> interface <pd_interface> sla-id`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_pd_interface_sla_id_path(interface, pd_id, pd_interface))

    def delete_ip(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ip`` on the interface."""
        return self.add_delete(self._mapper().get_ip_path(interface))

    def set_ip_adjust_mss(self, interface: str, mss: str) -> "WwanInterfaceBatchBuilder":
        """Set ``ip adjust-mss <mss>`` on the interface."""
        return self.add_set(self._mapper().get_ip_adjust_mss(interface, mss))

    def delete_ip_adjust_mss(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ip adjust-mss`` on the interface."""
        return self.add_delete(self._mapper().get_ip_adjust_mss_path(interface))

    def set_ip_arp_cache_timeout(self, interface: str, timeout: str) -> "WwanInterfaceBatchBuilder":
        """Set ``ip arp-cache-timeout <timeout>`` on the interface."""
        return self.add_set(self._mapper().get_ip_arp_cache_timeout(interface, timeout))

    def delete_ip_arp_cache_timeout(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ip arp-cache-timeout`` on the interface."""
        return self.add_delete(self._mapper().get_ip_arp_cache_timeout_path(interface))

    def set_ip_disable_arp_filter(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Set ``ip disable-arp-filter`` on the interface."""
        return self.add_set(self._mapper().get_ip_disable_arp_filter(interface))

    def delete_ip_disable_arp_filter(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ip disable-arp-filter`` on the interface."""
        return self.add_delete(self._mapper().get_ip_disable_arp_filter(interface))

    def set_ip_disable_forwarding(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Set ``ip disable-forwarding`` on the interface."""
        return self.add_set(self._mapper().get_ip_disable_forwarding(interface))

    def delete_ip_disable_forwarding(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ip disable-forwarding`` on the interface."""
        return self.add_delete(self._mapper().get_ip_disable_forwarding(interface))

    def set_ip_enable_arp_accept(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Set ``ip enable-arp-accept`` on the interface."""
        return self.add_set(self._mapper().get_ip_enable_arp_accept(interface))

    def delete_ip_enable_arp_accept(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ip enable-arp-accept`` on the interface."""
        return self.add_delete(self._mapper().get_ip_enable_arp_accept(interface))

    def set_ip_enable_arp_announce(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Set ``ip enable-arp-announce`` on the interface."""
        return self.add_set(self._mapper().get_ip_enable_arp_announce(interface))

    def delete_ip_enable_arp_announce(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ip enable-arp-announce`` on the interface."""
        return self.add_delete(self._mapper().get_ip_enable_arp_announce(interface))

    def set_ip_enable_arp_ignore(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Set ``ip enable-arp-ignore`` on the interface."""
        return self.add_set(self._mapper().get_ip_enable_arp_ignore(interface))

    def delete_ip_enable_arp_ignore(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ip enable-arp-ignore`` on the interface."""
        return self.add_delete(self._mapper().get_ip_enable_arp_ignore(interface))

    def set_ip_enable_directed_broadcast(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Set ``ip enable-directed-broadcast`` on the interface."""
        return self.add_set(self._mapper().get_ip_enable_directed_broadcast(interface))

    def delete_ip_enable_directed_broadcast(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ip enable-directed-broadcast`` on the interface."""
        return self.add_delete(self._mapper().get_ip_enable_directed_broadcast(interface))

    def set_ip_enable_proxy_arp(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Set ``ip enable-proxy-arp`` on the interface."""
        return self.add_set(self._mapper().get_ip_enable_proxy_arp(interface))

    def delete_ip_enable_proxy_arp(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ip enable-proxy-arp`` on the interface."""
        return self.add_delete(self._mapper().get_ip_enable_proxy_arp(interface))

    def set_ip_proxy_arp_pvlan(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Set ``ip proxy-arp-pvlan`` on the interface."""
        return self.add_set(self._mapper().get_ip_proxy_arp_pvlan(interface))

    def delete_ip_proxy_arp_pvlan(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ip proxy-arp-pvlan`` on the interface."""
        return self.add_delete(self._mapper().get_ip_proxy_arp_pvlan(interface))

    def set_ip_source_validation(self, interface: str, mode: str) -> "WwanInterfaceBatchBuilder":
        """Set ``ip source-validation <mode>`` on the interface."""
        return self.add_set(self._mapper().get_ip_source_validation(interface, mode))

    def delete_ip_source_validation(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ip source-validation`` on the interface."""
        return self.add_delete(self._mapper().get_ip_source_validation_path(interface))

    def delete_ipv6(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ipv6`` on the interface."""
        return self.add_delete(self._mapper().get_ipv6_path(interface))

    def delete_ipv6_address(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ipv6 address`` on the interface."""
        return self.add_delete(self._mapper().get_ipv6_address_path(interface))

    def set_ipv6_accept_dad(self, interface: str, count: str) -> "WwanInterfaceBatchBuilder":
        """Set ``ipv6 accept-dad <count>`` on the interface."""
        return self.add_set(self._mapper().get_ipv6_accept_dad(interface, count))

    def delete_ipv6_accept_dad(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ipv6 accept-dad`` on the interface."""
        return self.add_delete(self._mapper().get_ipv6_accept_dad_path(interface))

    def set_ipv6_address_autoconf(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Set ``ipv6 address autoconf`` on the interface."""
        return self.add_set(self._mapper().get_ipv6_address_autoconf(interface))

    def delete_ipv6_address_autoconf(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ipv6 address autoconf`` on the interface."""
        return self.add_delete(self._mapper().get_ipv6_address_autoconf(interface))

    def set_ipv6_address_eui64(self, interface: str, prefix: str) -> "WwanInterfaceBatchBuilder":
        """Set ``ipv6 address eui64 <prefix>`` on the interface."""
        return self.add_set(self._mapper().get_ipv6_address_eui64(interface, prefix))

    def delete_ipv6_address_eui64(self, interface: str, prefix: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ipv6 address eui64 <prefix>`` on the interface."""
        return self.add_delete(self._mapper().get_ipv6_address_eui64(interface, prefix))

    def set_ipv6_address_interface_identifier(self, interface: str, identifier: str) -> "WwanInterfaceBatchBuilder":
        """Set ``ipv6 address interface-identifier <identifier>`` on the interface."""
        return self.add_set(self._versioned_path("ipv6 address interface-identifier", "get_ipv6_address_interface_identifier", interface, identifier))

    def delete_ipv6_address_interface_identifier(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ipv6 address interface-identifier`` on the interface."""
        return self.add_delete(self._versioned_path("ipv6 address interface-identifier", "get_ipv6_address_interface_identifier_path", interface))

    def set_ipv6_address_no_default_link_local(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Set ``ipv6 address no-default-link-local`` on the interface."""
        return self.add_set(self._mapper().get_ipv6_address_no_default_link_local(interface))

    def delete_ipv6_address_no_default_link_local(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ipv6 address no-default-link-local`` on the interface."""
        return self.add_delete(self._mapper().get_ipv6_address_no_default_link_local(interface))

    def set_ipv6_adjust_mss(self, interface: str, mss: str) -> "WwanInterfaceBatchBuilder":
        """Set ``ipv6 adjust-mss <mss>`` on the interface."""
        return self.add_set(self._mapper().get_ipv6_adjust_mss(interface, mss))

    def delete_ipv6_adjust_mss(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ipv6 adjust-mss`` on the interface."""
        return self.add_delete(self._mapper().get_ipv6_adjust_mss_path(interface))

    def set_ipv6_base_reachable_time(self, interface: str, seconds: str) -> "WwanInterfaceBatchBuilder":
        """Set ``ipv6 base-reachable-time <seconds>`` on the interface."""
        return self.add_set(self._mapper().get_ipv6_base_reachable_time(interface, seconds))

    def delete_ipv6_base_reachable_time(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ipv6 base-reachable-time`` on the interface."""
        return self.add_delete(self._mapper().get_ipv6_base_reachable_time_path(interface))

    def set_ipv6_disable_forwarding(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Set ``ipv6 disable-forwarding`` on the interface."""
        return self.add_set(self._mapper().get_ipv6_disable_forwarding(interface))

    def delete_ipv6_disable_forwarding(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ipv6 disable-forwarding`` on the interface."""
        return self.add_delete(self._mapper().get_ipv6_disable_forwarding(interface))

    def set_ipv6_dup_addr_detect_transmits(self, interface: str, count: str) -> "WwanInterfaceBatchBuilder":
        """Set ``ipv6 dup-addr-detect-transmits <count>`` on the interface."""
        return self.add_set(self._mapper().get_ipv6_dup_addr_detect_transmits(interface, count))

    def delete_ipv6_dup_addr_detect_transmits(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ipv6 dup-addr-detect-transmits`` on the interface."""
        return self.add_delete(self._mapper().get_ipv6_dup_addr_detect_transmits_path(interface))

    def set_ipv6_source_validation(self, interface: str, mode: str) -> "WwanInterfaceBatchBuilder":
        """Set ``ipv6 source-validation <mode>`` on the interface."""
        return self.add_set(self._mapper().get_ipv6_source_validation(interface, mode))

    def delete_ipv6_source_validation(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``ipv6 source-validation`` on the interface."""
        return self.add_delete(self._mapper().get_ipv6_source_validation_path(interface))

    def set_apn(self, interface: str, apn: str) -> "WwanInterfaceBatchBuilder":
        """Set ``apn <apn>`` on the interface."""
        return self.add_set(self._mapper().get_apn(interface, apn))

    def delete_apn(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``apn`` on the interface."""
        return self.add_delete(self._mapper().get_apn_path(interface))

    def delete_authentication(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``authentication`` on the interface."""
        return self.add_delete(self._mapper().get_authentication_path(interface))

    def set_authentication_username(self, interface: str, username: str) -> "WwanInterfaceBatchBuilder":
        """Set ``authentication username <username>`` on the interface."""
        return self.add_set(self._mapper().get_authentication_username(interface, username))

    def delete_authentication_username(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``authentication username`` on the interface."""
        return self.add_delete(self._mapper().get_authentication_username_path(interface))

    def set_authentication_password(self, interface: str, password: str) -> "WwanInterfaceBatchBuilder":
        """Set ``authentication password <password>`` on the interface."""
        return self.add_set(self._mapper().get_authentication_password(interface, password))

    def delete_authentication_password(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``authentication password`` on the interface."""
        return self.add_delete(self._mapper().get_authentication_password_path(interface))

    def set_connect_on_demand(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Set ``connect-on-demand`` on the interface."""
        return self.add_set(self._mapper().get_connect_on_demand(interface))

    def delete_connect_on_demand(self, interface: str) -> "WwanInterfaceBatchBuilder":
        """Delete ``connect-on-demand`` on the interface."""
        return self.add_delete(self._mapper().get_connect_on_demand(interface))
