"""
Wireless (WiFi) Interface Batch Builder

One op per lab leaf of ``interfaces wireless <wlanN>`` and of every ``vif``,
``vif-s`` and ``vif-s <s> vif-c`` below it, plus the section deletes the screen
uses when it empties a container. Every leaf ethernet also has uses the
ethernet builder's op name and signature.
Ops for leaves only some versions have go through ``_versioned_path``, which
raises ``ValueError`` when the device lacks the node (the batch router turns
that into a 400).

A RADIUS server commits only with its ``key``, so the key has a set and no
delete; the server delete removes it. The stored WEP keys never leave the
backend, so one key cannot be deleted by value: ``delete_security_wep_key_all``
followed by the new keys replaces them, and ``delete_security_wep`` clears
them.
"""

from typing import Any, Dict, List, cast

from vyos_builders.base import BatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.wireless import WirelessInterfaceMapper


class WirelessInterfaceBatchBuilder(BatchBuilder):
    """Batch builder for wireless interface operations."""

    def __init__(self, version: str):
        super().__init__(version)
        self.interface_mapper_key = "interface_wireless"
        self.mappers = {
            self.interface_mapper_key: CommandMapperRegistry.get_mapper(self.interface_mapper_key, version)
        }

    # ========================================================================
    # Core
    # ========================================================================

    def add_multiple_sets(self, paths: List[List[str]]) -> "WirelessInterfaceBatchBuilder":
        for path in paths:
            self.add_set(path)
        return self

    def clear(self) -> None:
        self._operations = []

    def operation_count(self) -> int:
        return len(self._operations)

    def _mapper(self) -> WirelessInterfaceMapper:
        return cast(WirelessInterfaceMapper, self.mappers[self.interface_mapper_key])

    def _versioned_path(self, node: str, method: str, *args: str) -> List[str]:
        """Path of a leaf under a version-only node; ValueError when the device lacks it."""
        mapper = self._mapper()
        mapper.require_node(node)
        return getattr(mapper, method)(*args)

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        mapper = self._mapper()
        nodes = mapper.versioned_nodes()
        return {
            "version": self.version,
            "features": {
                "address_ipv6_network": {
                    "supported": mapper.address_allows_ipv6_network(),
                    "description": "An IPv6 network address (all-zero host bits) is a valid interface address",
                },
                "country_code": {
                    "supported": "country-code" in nodes,
                    "description": "Regulatory country code on the interface",
                },
                "bssid": {
                    "supported": "bssid" in nodes,
                    "description": "BSSID of the access point a station connects to",
                },
                "wpa_username": {
                    "supported": "security wpa username" in nodes,
                    "description": "WPA-Enterprise username",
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
                "vif_s_protocol": mapper.vif_s_protocol_values(),
                "type": mapper.type_values(),
                "mode": mapper.mode_values(),
                "mgmt_frame_protection": mapper.mgmt_frame_protection_values(),
                "country_code": mapper.country_code_values(),
                "wpa_mode": mapper.wpa_mode_values(),
                "wpa_cipher": mapper.wpa_cipher_values(),
                "wpa_group_mgmt_cipher": mapper.wpa_group_mgmt_cipher_values(),
                "station_address_mode": mapper.station_address_mode_values(),
                "ht_channel_set_width": mapper.ht_channel_set_width_values(),
                "ht_max_amsdu": mapper.ht_max_amsdu_values(),
                "ht_short_gi": mapper.ht_short_gi_values(),
                "ht_smps": mapper.ht_smps_values(),
                "vht_beamform": mapper.vht_beamform_values(),
                "vht_channel_set_width": mapper.vht_channel_set_width_values(),
                "vht_link_adaptation": mapper.vht_link_adaptation_values(),
                "vht_max_mpdu": mapper.vht_max_mpdu_values(),
                "vht_short_gi": mapper.vht_short_gi_values(),
                "he_beamform": mapper.he_beamform_values(),
                "he_channel_set_width": mapper.he_channel_set_width_values(),
                "he_coding_scheme": mapper.he_coding_scheme_values(),
            },
            "patterns": mapper.patterns(),
            "ranges": mapper.ranges(),
            "defaults": mapper.default_values(),
            "limits": mapper.limits(),
        }

    # ========================================================================
    # Interface (leaves shared with ethernet)
    # ========================================================================

    def delete_interface(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete the interface."""
        return self.add_delete(self._mapper().get_interface(interface))

    def set_interface_address(self, interface: str, address: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``address <address>`` on the interface."""
        return self.add_set(self._mapper().get_address(interface, address))

    def delete_interface_address(self, interface: str, address: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``address <address>`` on the interface."""
        return self.add_delete(self._mapper().get_address(interface, address))

    def set_interface_description(self, interface: str, description: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``description <description>`` on the interface."""
        return self.add_set(self._mapper().get_description(interface, description))

    def delete_interface_description(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``description`` on the interface."""
        return self.add_delete(self._mapper().get_description_path(interface))

    def set_interface_vrf(self, interface: str, vrf: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vrf <vrf>`` on the interface."""
        return self.add_set(self._mapper().get_vrf(interface, vrf))

    def delete_interface_vrf(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vrf`` on the interface."""
        return self.add_delete(self._mapper().get_vrf_path(interface))

    def set_interface_disable(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``disable`` on the interface."""
        return self.add_set(self._mapper().get_disable(interface))

    def delete_interface_disable(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``disable`` on the interface."""
        return self.add_delete(self._mapper().get_disable(interface))

    def set_disable_link_detect(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``disable-link-detect`` on the interface."""
        return self.add_set(self._mapper().get_disable_link_detect(interface))

    def delete_disable_link_detect(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``disable-link-detect`` on the interface."""
        return self.add_delete(self._mapper().get_disable_link_detect(interface))

    def set_redirect(self, interface: str, target: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``redirect <target>`` on the interface."""
        return self.add_set(self._mapper().get_redirect(interface, target))

    def delete_redirect(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``redirect`` on the interface."""
        return self.add_delete(self._mapper().get_redirect_path(interface))

    def delete_mirror(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``mirror`` on the interface."""
        return self.add_delete(self._mapper().get_mirror_path(interface))

    def set_mirror_ingress(self, interface: str, target: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``mirror ingress <target>`` on the interface."""
        return self.add_set(self._mapper().get_mirror_ingress(interface, target))

    def delete_mirror_ingress(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``mirror ingress`` on the interface."""
        return self.add_delete(self._mapper().get_mirror_ingress_path(interface))

    def set_mirror_egress(self, interface: str, target: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``mirror egress <target>`` on the interface."""
        return self.add_set(self._mapper().get_mirror_egress(interface, target))

    def delete_mirror_egress(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``mirror egress`` on the interface."""
        return self.add_delete(self._mapper().get_mirror_egress_path(interface))

    def delete_dhcp_options(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``dhcp-options`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_path(interface))

    def set_dhcp_options_client_id(self, interface: str, client_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``dhcp-options client-id <client_id>`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_client_id(interface, client_id))

    def delete_dhcp_options_client_id(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``dhcp-options client-id`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_client_id_path(interface))

    def set_dhcp_options_default_route_distance(self, interface: str, distance: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``dhcp-options default-route-distance <distance>`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_default_route_distance(interface, distance))

    def delete_dhcp_options_default_route_distance(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``dhcp-options default-route-distance`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_default_route_distance_path(interface))

    def set_dhcp_options_host_name(self, interface: str, host_name: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``dhcp-options host-name <host_name>`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_host_name(interface, host_name))

    def delete_dhcp_options_host_name(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``dhcp-options host-name`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_host_name_path(interface))

    def set_dhcp_options_mtu(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``dhcp-options mtu`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_mtu(interface))

    def delete_dhcp_options_mtu(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``dhcp-options mtu`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_mtu(interface))

    def set_dhcp_options_no_default_route(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``dhcp-options no-default-route`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_no_default_route(interface))

    def delete_dhcp_options_no_default_route(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``dhcp-options no-default-route`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_no_default_route(interface))

    def set_dhcp_options_reject(self, interface: str, address: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``dhcp-options reject <address>`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_reject(interface, address))

    def delete_dhcp_options_reject(self, interface: str, address: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``dhcp-options reject <address>`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_reject(interface, address))

    def set_dhcp_options_user_class(self, interface: str, user_class: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``dhcp-options user-class <user_class>`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_user_class(interface, user_class))

    def delete_dhcp_options_user_class(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``dhcp-options user-class`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_user_class_path(interface))

    def set_dhcp_options_vendor_class_id(self, interface: str, vendor_class_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``dhcp-options vendor-class-id <vendor_class_id>`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_vendor_class_id(interface, vendor_class_id))

    def delete_dhcp_options_vendor_class_id(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``dhcp-options vendor-class-id`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_vendor_class_id_path(interface))

    def delete_dhcpv6_options(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``dhcpv6-options`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_path(interface))

    def set_dhcpv6_options_duid(self, interface: str, duid: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``dhcpv6-options duid <duid>`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_duid(interface, duid))

    def delete_dhcpv6_options_duid(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``dhcpv6-options duid`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_duid_path(interface))

    def set_dhcpv6_options_no_release(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``dhcpv6-options no-release`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_no_release(interface))

    def delete_dhcpv6_options_no_release(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``dhcpv6-options no-release`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_no_release(interface))

    def set_dhcpv6_options_no_request_dns(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``dhcpv6-options no-request-dns`` on the interface."""
        return self.add_set(self._versioned_path("dhcpv6-options no-request-dns", "get_dhcpv6_options_no_request_dns", interface))

    def delete_dhcpv6_options_no_request_dns(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``dhcpv6-options no-request-dns`` on the interface."""
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-dns", "get_dhcpv6_options_no_request_dns", interface))

    def set_dhcpv6_options_no_request_domain_name(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``dhcpv6-options no-request-domain-name`` on the interface."""
        return self.add_set(self._versioned_path("dhcpv6-options no-request-domain-name", "get_dhcpv6_options_no_request_domain_name", interface))

    def delete_dhcpv6_options_no_request_domain_name(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``dhcpv6-options no-request-domain-name`` on the interface."""
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-domain-name", "get_dhcpv6_options_no_request_domain_name", interface))

    def set_dhcpv6_options_parameters_only(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``dhcpv6-options parameters-only`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_parameters_only(interface))

    def delete_dhcpv6_options_parameters_only(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``dhcpv6-options parameters-only`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_parameters_only(interface))

    def set_dhcpv6_options_rapid_commit(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``dhcpv6-options rapid-commit`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_rapid_commit(interface))

    def delete_dhcpv6_options_rapid_commit(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``dhcpv6-options rapid-commit`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_rapid_commit(interface))

    def set_dhcpv6_options_temporary(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``dhcpv6-options temporary`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_temporary(interface))

    def delete_dhcpv6_options_temporary(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``dhcpv6-options temporary`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_temporary(interface))

    def set_dhcpv6_options_pd(self, interface: str, pd_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``dhcpv6-options pd <pd_id>`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_pd(interface, pd_id))

    def delete_dhcpv6_options_pd(self, interface: str, pd_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``dhcpv6-options pd <pd_id>`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_pd(interface, pd_id))

    def set_dhcpv6_options_pd_length(self, interface: str, pd_id: str, length: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``dhcpv6-options pd <pd_id> length <length>`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_pd_length(interface, pd_id, length))

    def delete_dhcpv6_options_pd_length(self, interface: str, pd_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``dhcpv6-options pd <pd_id> length`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_pd_length_path(interface, pd_id))

    def set_dhcpv6_options_pd_interface(self, interface: str, pd_id: str, pd_interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``dhcpv6-options pd <pd_id> interface <pd_interface>`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_pd_interface(interface, pd_id, pd_interface))

    def delete_dhcpv6_options_pd_interface(self, interface: str, pd_id: str, pd_interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``dhcpv6-options pd <pd_id> interface <pd_interface>`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_pd_interface(interface, pd_id, pd_interface))

    def set_dhcpv6_options_pd_interface_address(self, interface: str, pd_id: str, pd_interface: str, address: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``dhcpv6-options pd <pd_id> interface <pd_interface> address <address>`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_pd_interface_address(interface, pd_id, pd_interface, address))

    def delete_dhcpv6_options_pd_interface_address(self, interface: str, pd_id: str, pd_interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``dhcpv6-options pd <pd_id> interface <pd_interface> address`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_pd_interface_address_path(interface, pd_id, pd_interface))

    def set_dhcpv6_options_pd_interface_sla_id(self, interface: str, pd_id: str, pd_interface: str, sla_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``dhcpv6-options pd <pd_id> interface <pd_interface> sla-id <sla_id>`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_pd_interface_sla_id(interface, pd_id, pd_interface, sla_id))

    def delete_dhcpv6_options_pd_interface_sla_id(self, interface: str, pd_id: str, pd_interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``dhcpv6-options pd <pd_id> interface <pd_interface> sla-id`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_pd_interface_sla_id_path(interface, pd_id, pd_interface))

    def delete_ip(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ip`` on the interface."""
        return self.add_delete(self._mapper().get_ip_path(interface))

    def set_ip_adjust_mss(self, interface: str, mss: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``ip adjust-mss <mss>`` on the interface."""
        return self.add_set(self._mapper().get_ip_adjust_mss(interface, mss))

    def delete_ip_adjust_mss(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ip adjust-mss`` on the interface."""
        return self.add_delete(self._mapper().get_ip_adjust_mss_path(interface))

    def set_ip_arp_cache_timeout(self, interface: str, timeout: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``ip arp-cache-timeout <timeout>`` on the interface."""
        return self.add_set(self._mapper().get_ip_arp_cache_timeout(interface, timeout))

    def delete_ip_arp_cache_timeout(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ip arp-cache-timeout`` on the interface."""
        return self.add_delete(self._mapper().get_ip_arp_cache_timeout_path(interface))

    def set_ip_disable_arp_filter(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``ip disable-arp-filter`` on the interface."""
        return self.add_set(self._mapper().get_ip_disable_arp_filter(interface))

    def delete_ip_disable_arp_filter(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ip disable-arp-filter`` on the interface."""
        return self.add_delete(self._mapper().get_ip_disable_arp_filter(interface))

    def set_ip_disable_forwarding(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``ip disable-forwarding`` on the interface."""
        return self.add_set(self._mapper().get_ip_disable_forwarding(interface))

    def delete_ip_disable_forwarding(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ip disable-forwarding`` on the interface."""
        return self.add_delete(self._mapper().get_ip_disable_forwarding(interface))

    def set_ip_enable_arp_accept(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``ip enable-arp-accept`` on the interface."""
        return self.add_set(self._mapper().get_ip_enable_arp_accept(interface))

    def delete_ip_enable_arp_accept(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ip enable-arp-accept`` on the interface."""
        return self.add_delete(self._mapper().get_ip_enable_arp_accept(interface))

    def set_ip_enable_arp_announce(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``ip enable-arp-announce`` on the interface."""
        return self.add_set(self._mapper().get_ip_enable_arp_announce(interface))

    def delete_ip_enable_arp_announce(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ip enable-arp-announce`` on the interface."""
        return self.add_delete(self._mapper().get_ip_enable_arp_announce(interface))

    def set_ip_enable_arp_ignore(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``ip enable-arp-ignore`` on the interface."""
        return self.add_set(self._mapper().get_ip_enable_arp_ignore(interface))

    def delete_ip_enable_arp_ignore(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ip enable-arp-ignore`` on the interface."""
        return self.add_delete(self._mapper().get_ip_enable_arp_ignore(interface))

    def set_ip_enable_directed_broadcast(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``ip enable-directed-broadcast`` on the interface."""
        return self.add_set(self._mapper().get_ip_enable_directed_broadcast(interface))

    def delete_ip_enable_directed_broadcast(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ip enable-directed-broadcast`` on the interface."""
        return self.add_delete(self._mapper().get_ip_enable_directed_broadcast(interface))

    def set_ip_enable_proxy_arp(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``ip enable-proxy-arp`` on the interface."""
        return self.add_set(self._mapper().get_ip_enable_proxy_arp(interface))

    def delete_ip_enable_proxy_arp(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ip enable-proxy-arp`` on the interface."""
        return self.add_delete(self._mapper().get_ip_enable_proxy_arp(interface))

    def set_ip_proxy_arp_pvlan(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``ip proxy-arp-pvlan`` on the interface."""
        return self.add_set(self._mapper().get_ip_proxy_arp_pvlan(interface))

    def delete_ip_proxy_arp_pvlan(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ip proxy-arp-pvlan`` on the interface."""
        return self.add_delete(self._mapper().get_ip_proxy_arp_pvlan(interface))

    def set_ip_source_validation(self, interface: str, mode: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``ip source-validation <mode>`` on the interface."""
        return self.add_set(self._mapper().get_ip_source_validation(interface, mode))

    def delete_ip_source_validation(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ip source-validation`` on the interface."""
        return self.add_delete(self._mapper().get_ip_source_validation_path(interface))

    def delete_ipv6(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ipv6`` on the interface."""
        return self.add_delete(self._mapper().get_ipv6_path(interface))

    def delete_ipv6_address(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ipv6 address`` on the interface."""
        return self.add_delete(self._mapper().get_ipv6_address_path(interface))

    def set_ipv6_accept_dad(self, interface: str, count: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``ipv6 accept-dad <count>`` on the interface."""
        return self.add_set(self._mapper().get_ipv6_accept_dad(interface, count))

    def delete_ipv6_accept_dad(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ipv6 accept-dad`` on the interface."""
        return self.add_delete(self._mapper().get_ipv6_accept_dad_path(interface))

    def set_ipv6_address_autoconf(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``ipv6 address autoconf`` on the interface."""
        return self.add_set(self._mapper().get_ipv6_address_autoconf(interface))

    def delete_ipv6_address_autoconf(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ipv6 address autoconf`` on the interface."""
        return self.add_delete(self._mapper().get_ipv6_address_autoconf(interface))

    def set_ipv6_address_eui64(self, interface: str, prefix: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``ipv6 address eui64 <prefix>`` on the interface."""
        return self.add_set(self._mapper().get_ipv6_address_eui64(interface, prefix))

    def delete_ipv6_address_eui64(self, interface: str, prefix: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ipv6 address eui64 <prefix>`` on the interface."""
        return self.add_delete(self._mapper().get_ipv6_address_eui64(interface, prefix))

    def set_ipv6_address_interface_identifier(self, interface: str, identifier: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``ipv6 address interface-identifier <identifier>`` on the interface."""
        return self.add_set(self._versioned_path("ipv6 address interface-identifier", "get_ipv6_address_interface_identifier", interface, identifier))

    def delete_ipv6_address_interface_identifier(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ipv6 address interface-identifier`` on the interface."""
        return self.add_delete(self._versioned_path("ipv6 address interface-identifier", "get_ipv6_address_interface_identifier_path", interface))

    def set_ipv6_address_no_default_link_local(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``ipv6 address no-default-link-local`` on the interface."""
        return self.add_set(self._mapper().get_ipv6_address_no_default_link_local(interface))

    def delete_ipv6_address_no_default_link_local(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ipv6 address no-default-link-local`` on the interface."""
        return self.add_delete(self._mapper().get_ipv6_address_no_default_link_local(interface))

    def set_ipv6_adjust_mss(self, interface: str, mss: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``ipv6 adjust-mss <mss>`` on the interface."""
        return self.add_set(self._mapper().get_ipv6_adjust_mss(interface, mss))

    def delete_ipv6_adjust_mss(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ipv6 adjust-mss`` on the interface."""
        return self.add_delete(self._mapper().get_ipv6_adjust_mss_path(interface))

    def set_ipv6_base_reachable_time(self, interface: str, seconds: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``ipv6 base-reachable-time <seconds>`` on the interface."""
        return self.add_set(self._mapper().get_ipv6_base_reachable_time(interface, seconds))

    def delete_ipv6_base_reachable_time(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ipv6 base-reachable-time`` on the interface."""
        return self.add_delete(self._mapper().get_ipv6_base_reachable_time_path(interface))

    def set_ipv6_disable_forwarding(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``ipv6 disable-forwarding`` on the interface."""
        return self.add_set(self._mapper().get_ipv6_disable_forwarding(interface))

    def delete_ipv6_disable_forwarding(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ipv6 disable-forwarding`` on the interface."""
        return self.add_delete(self._mapper().get_ipv6_disable_forwarding(interface))

    def set_ipv6_dup_addr_detect_transmits(self, interface: str, count: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``ipv6 dup-addr-detect-transmits <count>`` on the interface."""
        return self.add_set(self._mapper().get_ipv6_dup_addr_detect_transmits(interface, count))

    def delete_ipv6_dup_addr_detect_transmits(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ipv6 dup-addr-detect-transmits`` on the interface."""
        return self.add_delete(self._mapper().get_ipv6_dup_addr_detect_transmits_path(interface))

    def set_ipv6_source_validation(self, interface: str, mode: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``ipv6 source-validation <mode>`` on the interface."""
        return self.add_set(self._mapper().get_ipv6_source_validation(interface, mode))

    def delete_ipv6_source_validation(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ipv6 source-validation`` on the interface."""
        return self.add_delete(self._mapper().get_ipv6_source_validation_path(interface))

    # ========================================================================
    # Radio
    # ========================================================================

    def set_interface_mac(self, interface: str, mac: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``mac <mac>`` on the interface."""
        return self.add_set(self._mapper().get_mac(interface, mac))

    def delete_interface_mac(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``mac`` on the interface."""
        return self.add_delete(self._mapper().get_mac_path(interface))

    def set_interface_type(self, interface: str, wireless_type: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``type <wireless_type>`` on the interface."""
        return self.add_set(self._mapper().get_type(interface, wireless_type))

    def delete_interface_type(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``type`` on the interface."""
        return self.add_delete(self._mapper().get_type_path(interface))

    def set_interface_mode(self, interface: str, mode: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``mode <mode>`` on the interface."""
        return self.add_set(self._mapper().get_mode(interface, mode))

    def delete_interface_mode(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``mode`` on the interface."""
        return self.add_delete(self._mapper().get_mode_path(interface))

    def set_interface_ssid(self, interface: str, ssid: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``ssid <ssid>`` on the interface."""
        return self.add_set(self._mapper().get_ssid(interface, ssid))

    def delete_interface_ssid(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``ssid`` on the interface."""
        return self.add_delete(self._mapper().get_ssid_path(interface))

    def set_interface_channel(self, interface: str, channel: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``channel <channel>`` on the interface."""
        return self.add_set(self._mapper().get_channel(interface, channel))

    def delete_interface_channel(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``channel`` on the interface."""
        return self.add_delete(self._mapper().get_channel_path(interface))

    def set_interface_hw_id(self, interface: str, hw_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``hw-id <hw_id>`` on the interface."""
        return self.add_set(self._mapper().get_hw_id(interface, hw_id))

    def delete_interface_hw_id(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``hw-id`` on the interface."""
        return self.add_delete(self._mapper().get_hw_id_path(interface))

    def set_interface_physical_device(self, interface: str, phy: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``physical-device <phy>`` on the interface."""
        return self.add_set(self._mapper().get_physical_device(interface, phy))

    def delete_interface_physical_device(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``physical-device`` on the interface."""
        return self.add_delete(self._mapper().get_physical_device_path(interface))

    def set_country_code(self, interface: str, code: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``country-code <code>`` on the interface."""
        return self.add_set(self._versioned_path("country-code", "get_country_code", interface, code))

    def delete_country_code(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``country-code`` on the interface."""
        return self.add_delete(self._versioned_path("country-code", "get_country_code_path", interface))

    def set_bssid(self, interface: str, bssid: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``bssid <bssid>`` on the interface."""
        return self.add_set(self._versioned_path("bssid", "get_bssid", interface, bssid))

    def delete_bssid(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``bssid`` on the interface."""
        return self.add_delete(self._versioned_path("bssid", "get_bssid_path", interface))

    def set_disable_broadcast_ssid(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``disable-broadcast-ssid`` on the interface."""
        return self.add_set(self._mapper().get_disable_broadcast_ssid(interface))

    def delete_disable_broadcast_ssid(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``disable-broadcast-ssid`` on the interface."""
        return self.add_delete(self._mapper().get_disable_broadcast_ssid(interface))

    def set_expunge_failing_stations(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``expunge-failing-stations`` on the interface."""
        return self.add_set(self._mapper().get_expunge_failing_stations(interface))

    def delete_expunge_failing_stations(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``expunge-failing-stations`` on the interface."""
        return self.add_delete(self._mapper().get_expunge_failing_stations(interface))

    def set_isolate_stations(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``isolate-stations`` on the interface."""
        return self.add_set(self._mapper().get_isolate_stations(interface))

    def delete_isolate_stations(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``isolate-stations`` on the interface."""
        return self.add_delete(self._mapper().get_isolate_stations(interface))

    def set_max_stations(self, interface: str, count: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``max-stations <count>`` on the interface."""
        return self.add_set(self._mapper().get_max_stations(interface, count))

    def delete_max_stations(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``max-stations`` on the interface."""
        return self.add_delete(self._mapper().get_max_stations_path(interface))

    def set_mgmt_frame_protection(self, interface: str, mode: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``mgmt-frame-protection <mode>`` on the interface."""
        return self.add_set(self._mapper().get_mgmt_frame_protection(interface, mode))

    def delete_mgmt_frame_protection(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``mgmt-frame-protection`` on the interface."""
        return self.add_delete(self._mapper().get_mgmt_frame_protection_path(interface))

    def set_per_client_thread(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``per-client-thread`` on the interface."""
        return self.add_set(self._mapper().get_per_client_thread(interface))

    def delete_per_client_thread(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``per-client-thread`` on the interface."""
        return self.add_delete(self._mapper().get_per_client_thread(interface))

    def set_reduce_transmit_power(self, interface: str, dbm: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``reduce-transmit-power <dbm>`` on the interface."""
        return self.add_set(self._mapper().get_reduce_transmit_power(interface, dbm))

    def delete_reduce_transmit_power(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``reduce-transmit-power`` on the interface."""
        return self.add_delete(self._mapper().get_reduce_transmit_power_path(interface))

    def set_stationary_ap(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``stationary-ap`` on the interface."""
        return self.add_set(self._mapper().get_stationary_ap(interface))

    def delete_stationary_ap(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``stationary-ap`` on the interface."""
        return self.add_delete(self._mapper().get_stationary_ap(interface))

    def set_enable_bf_protection(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``enable-bf-protection`` on the interface."""
        return self.add_set(self._mapper().get_enable_bf_protection(interface))

    def delete_enable_bf_protection(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``enable-bf-protection`` on the interface."""
        return self.add_delete(self._mapper().get_enable_bf_protection(interface))

    # ========================================================================
    # Security
    # ========================================================================

    def delete_security(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``security`` on the interface."""
        return self.add_delete(self._mapper().get_security_path(interface))

    def delete_security_wpa(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``security wpa`` on the interface."""
        return self.add_delete(self._mapper().get_security_wpa_path(interface))

    def set_security_wpa_mode(self, interface: str, mode: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``security wpa mode <mode>`` on the interface."""
        return self.add_set(self._mapper().get_security_wpa_mode(interface, mode))

    def delete_security_wpa_mode(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``security wpa mode`` on the interface."""
        return self.add_delete(self._mapper().get_security_wpa_mode_path(interface))

    def set_security_wpa_passphrase(self, interface: str, passphrase: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``security wpa passphrase <passphrase>`` on the interface."""
        return self.add_set(self._mapper().get_security_wpa_passphrase(interface, passphrase))

    def delete_security_wpa_passphrase(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``security wpa passphrase`` on the interface."""
        return self.add_delete(self._mapper().get_security_wpa_passphrase_path(interface))

    def set_security_wpa_username(self, interface: str, username: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``security wpa username <username>`` on the interface."""
        return self.add_set(self._versioned_path("security wpa username", "get_security_wpa_username", interface, username))

    def delete_security_wpa_username(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``security wpa username`` on the interface."""
        return self.add_delete(self._versioned_path("security wpa username", "get_security_wpa_username_path", interface))

    def set_security_wpa_cipher(self, interface: str, cipher: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``security wpa cipher <cipher>`` on the interface."""
        return self.add_set(self._mapper().get_security_wpa_cipher(interface, cipher))

    def delete_security_wpa_cipher(self, interface: str, cipher: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``security wpa cipher <cipher>`` on the interface."""
        return self.add_delete(self._mapper().get_security_wpa_cipher(interface, cipher))

    def delete_security_wpa_cipher_all(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete every ``security wpa cipher`` value on the interface."""
        return self.add_delete(self._mapper().get_security_wpa_cipher_path(interface))

    def set_security_wpa_group_cipher(self, interface: str, cipher: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``security wpa group-cipher <cipher>`` on the interface."""
        return self.add_set(self._mapper().get_security_wpa_group_cipher(interface, cipher))

    def delete_security_wpa_group_cipher(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``security wpa group-cipher`` on the interface."""
        return self.add_delete(self._mapper().get_security_wpa_group_cipher_path(interface))

    def set_security_wpa_group_mgmt_cipher(self, interface: str, cipher: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``security wpa group-mgmt-cipher <cipher>`` on the interface."""
        return self.add_set(self._mapper().get_security_wpa_group_mgmt_cipher(interface, cipher))

    def delete_security_wpa_group_mgmt_cipher(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``security wpa group-mgmt-cipher`` on the interface."""
        return self.add_delete(self._mapper().get_security_wpa_group_mgmt_cipher_path(interface))

    def delete_security_wpa_radius(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``security wpa radius`` on the interface."""
        return self.add_delete(self._mapper().get_security_wpa_radius_path(interface))

    def set_security_wpa_radius_server(self, interface: str, server: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``security wpa radius server <server>`` on the interface."""
        return self.add_set(self._mapper().get_security_wpa_radius_server(interface, server))

    def delete_security_wpa_radius_server(self, interface: str, server: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``security wpa radius server <server>`` on the interface."""
        return self.add_delete(self._mapper().get_security_wpa_radius_server(interface, server))

    def set_security_wpa_radius_server_key(self, interface: str, server: str, key: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``security wpa radius server <server> key <key>`` on the interface."""
        return self.add_set(self._mapper().get_security_wpa_radius_server_key(interface, server, key))

    def set_security_wpa_radius_server_port(self, interface: str, server: str, port: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``security wpa radius server <server> port <port>`` on the interface."""
        return self.add_set(self._mapper().get_security_wpa_radius_server_port(interface, server, port))

    def delete_security_wpa_radius_server_port(self, interface: str, server: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``security wpa radius server <server> port`` on the interface."""
        return self.add_delete(self._mapper().get_security_wpa_radius_server_port_path(interface, server))

    def set_security_wpa_radius_server_accounting(self, interface: str, server: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``security wpa radius server <server> accounting`` on the interface."""
        return self.add_set(self._mapper().get_security_wpa_radius_server_accounting(interface, server))

    def delete_security_wpa_radius_server_accounting(self, interface: str, server: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``security wpa radius server <server> accounting`` on the interface."""
        return self.add_delete(self._mapper().get_security_wpa_radius_server_accounting(interface, server))

    def set_security_wpa_radius_server_disable(self, interface: str, server: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``security wpa radius server <server> disable`` on the interface."""
        return self.add_set(self._mapper().get_security_wpa_radius_server_disable(interface, server))

    def delete_security_wpa_radius_server_disable(self, interface: str, server: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``security wpa radius server <server> disable`` on the interface."""
        return self.add_delete(self._mapper().get_security_wpa_radius_server_disable(interface, server))

    def set_security_wpa_radius_source_address(self, interface: str, address: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``security wpa radius source-address <address>`` on the interface."""
        return self.add_set(self._mapper().get_security_wpa_radius_source_address(interface, address))

    def delete_security_wpa_radius_source_address(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``security wpa radius source-address`` on the interface."""
        return self.add_delete(self._mapper().get_security_wpa_radius_source_address_path(interface))

    def delete_security_wep(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``security wep`` on the interface."""
        return self.add_delete(self._mapper().get_security_wep_path(interface))

    def set_security_wep_key(self, interface: str, key: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``security wep key <key>`` on the interface."""
        return self.add_set(self._mapper().get_security_wep_key(interface, key))

    def delete_security_wep_key_all(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete every ``security wep key`` value on the interface."""
        return self.add_delete(self._mapper().get_security_wep_key_path(interface))

    def delete_security_station_address(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``security station-address`` on the interface."""
        return self.add_delete(self._mapper().get_security_station_address_path(interface))

    def set_security_station_address_mode(self, interface: str, mode: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``security station-address mode <mode>`` on the interface."""
        return self.add_set(self._mapper().get_security_station_address_mode(interface, mode))

    def delete_security_station_address_mode(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``security station-address mode`` on the interface."""
        return self.add_delete(self._mapper().get_security_station_address_mode_path(interface))

    def delete_security_station_accept(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``security station-address accept`` on the interface."""
        return self.add_delete(self._mapper().get_security_station_accept_path(interface))

    def set_security_station_accept_mac(self, interface: str, mac: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``security station-address accept mac <mac>`` on the interface."""
        return self.add_set(self._mapper().get_security_station_accept_mac(interface, mac))

    def delete_security_station_accept_mac(self, interface: str, mac: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``security station-address accept mac <mac>`` on the interface."""
        return self.add_delete(self._mapper().get_security_station_accept_mac(interface, mac))

    def delete_security_station_deny(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``security station-address deny`` on the interface."""
        return self.add_delete(self._mapper().get_security_station_deny_path(interface))

    def set_security_station_deny_mac(self, interface: str, mac: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``security station-address deny mac <mac>`` on the interface."""
        return self.add_set(self._mapper().get_security_station_deny_mac(interface, mac))

    def delete_security_station_deny_mac(self, interface: str, mac: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``security station-address deny mac <mac>`` on the interface."""
        return self.add_delete(self._mapper().get_security_station_deny_mac(interface, mac))

    # ========================================================================
    # Capabilities
    # ========================================================================

    def set_capabilities(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set the bare ``capabilities`` node on the interface."""
        return self.add_set(self._mapper().get_capabilities_path(interface))

    def delete_capabilities(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities`` on the interface."""
        return self.add_delete(self._mapper().get_capabilities_path(interface))

    def set_cap_require_ht(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities require-ht`` on the interface."""
        return self.add_set(self._mapper().get_cap_require_ht(interface))

    def delete_cap_require_ht(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities require-ht`` on the interface."""
        return self.add_delete(self._mapper().get_cap_require_ht(interface))

    def set_cap_require_vht(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities require-vht`` on the interface."""
        return self.add_set(self._mapper().get_cap_require_vht(interface))

    def delete_cap_require_vht(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities require-vht`` on the interface."""
        return self.add_delete(self._mapper().get_cap_require_vht(interface))

    def set_cap_require_he(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities require-he`` on the interface."""
        return self.add_set(self._mapper().get_cap_require_he(interface))

    def delete_cap_require_he(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities require-he`` on the interface."""
        return self.add_delete(self._mapper().get_cap_require_he(interface))

    # ========================================================================
    # Capabilities: HT (802.11n)
    # ========================================================================

    def set_cap_ht(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set the bare ``capabilities ht`` node on the interface."""
        return self.add_set(self._mapper().get_cap_ht_path(interface))

    def delete_cap_ht(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities ht`` on the interface."""
        return self.add_delete(self._mapper().get_cap_ht_path(interface))

    def set_cap_ht_40mhz_incapable(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities ht 40mhz-incapable`` on the interface."""
        return self.add_set(self._mapper().get_cap_ht_40mhz_incapable(interface))

    def delete_cap_ht_40mhz_incapable(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities ht 40mhz-incapable`` on the interface."""
        return self.add_delete(self._mapper().get_cap_ht_40mhz_incapable(interface))

    def set_cap_ht_auto_powersave(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities ht auto-powersave`` on the interface."""
        return self.add_set(self._mapper().get_cap_ht_auto_powersave(interface))

    def delete_cap_ht_auto_powersave(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities ht auto-powersave`` on the interface."""
        return self.add_delete(self._mapper().get_cap_ht_auto_powersave(interface))

    def set_cap_ht_channel_set_width(self, interface: str, width: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities ht channel-set-width <width>`` on the interface."""
        return self.add_set(self._mapper().get_cap_ht_channel_set_width(interface, width))

    def delete_cap_ht_channel_set_width(self, interface: str, width: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities ht channel-set-width <width>`` on the interface."""
        return self.add_delete(self._mapper().get_cap_ht_channel_set_width(interface, width))

    def delete_cap_ht_channel_set_width_all(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete every ``capabilities ht channel-set-width`` value on the interface."""
        return self.add_delete(self._mapper().get_cap_ht_channel_set_width_path(interface))

    def set_cap_ht_delayed_block_ack(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities ht delayed-block-ack`` on the interface."""
        return self.add_set(self._mapper().get_cap_ht_delayed_block_ack(interface))

    def delete_cap_ht_delayed_block_ack(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities ht delayed-block-ack`` on the interface."""
        return self.add_delete(self._mapper().get_cap_ht_delayed_block_ack(interface))

    def set_cap_ht_dsss_cck_40(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities ht dsss-cck-40`` on the interface."""
        return self.add_set(self._mapper().get_cap_ht_dsss_cck_40(interface))

    def delete_cap_ht_dsss_cck_40(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities ht dsss-cck-40`` on the interface."""
        return self.add_delete(self._mapper().get_cap_ht_dsss_cck_40(interface))

    def set_cap_ht_greenfield(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities ht greenfield`` on the interface."""
        return self.add_set(self._mapper().get_cap_ht_greenfield(interface))

    def delete_cap_ht_greenfield(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities ht greenfield`` on the interface."""
        return self.add_delete(self._mapper().get_cap_ht_greenfield(interface))

    def set_cap_ht_ldpc(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities ht ldpc`` on the interface."""
        return self.add_set(self._mapper().get_cap_ht_ldpc(interface))

    def delete_cap_ht_ldpc(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities ht ldpc`` on the interface."""
        return self.add_delete(self._mapper().get_cap_ht_ldpc(interface))

    def set_cap_ht_lsig_protection(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities ht lsig-protection`` on the interface."""
        return self.add_set(self._mapper().get_cap_ht_lsig_protection(interface))

    def delete_cap_ht_lsig_protection(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities ht lsig-protection`` on the interface."""
        return self.add_delete(self._mapper().get_cap_ht_lsig_protection(interface))

    def set_cap_ht_max_amsdu(self, interface: str, size: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities ht max-amsdu <size>`` on the interface."""
        return self.add_set(self._mapper().get_cap_ht_max_amsdu(interface, size))

    def delete_cap_ht_max_amsdu(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities ht max-amsdu`` on the interface."""
        return self.add_delete(self._mapper().get_cap_ht_max_amsdu_path(interface))

    def set_cap_ht_short_gi(self, interface: str, width: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities ht short-gi <width>`` on the interface."""
        return self.add_set(self._mapper().get_cap_ht_short_gi(interface, width))

    def delete_cap_ht_short_gi(self, interface: str, width: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities ht short-gi <width>`` on the interface."""
        return self.add_delete(self._mapper().get_cap_ht_short_gi(interface, width))

    def delete_cap_ht_short_gi_all(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete every ``capabilities ht short-gi`` value on the interface."""
        return self.add_delete(self._mapper().get_cap_ht_short_gi_path(interface))

    def set_cap_ht_smps(self, interface: str, mode: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities ht smps <mode>`` on the interface."""
        return self.add_set(self._mapper().get_cap_ht_smps(interface, mode))

    def delete_cap_ht_smps(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities ht smps`` on the interface."""
        return self.add_delete(self._mapper().get_cap_ht_smps_path(interface))

    def delete_cap_ht_stbc(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities ht stbc`` on the interface."""
        return self.add_delete(self._mapper().get_cap_ht_stbc_path(interface))

    def set_cap_ht_stbc_rx(self, interface: str, streams: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities ht stbc rx <streams>`` on the interface."""
        return self.add_set(self._mapper().get_cap_ht_stbc_rx(interface, streams))

    def delete_cap_ht_stbc_rx(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities ht stbc rx`` on the interface."""
        return self.add_delete(self._mapper().get_cap_ht_stbc_rx_path(interface))

    def set_cap_ht_stbc_tx(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities ht stbc tx`` on the interface."""
        return self.add_set(self._mapper().get_cap_ht_stbc_tx(interface))

    def delete_cap_ht_stbc_tx(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities ht stbc tx`` on the interface."""
        return self.add_delete(self._mapper().get_cap_ht_stbc_tx(interface))

    # ========================================================================
    # Capabilities: VHT (802.11ac)
    # ========================================================================

    def set_cap_vht(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set the bare ``capabilities vht`` node on the interface."""
        return self.add_set(self._mapper().get_cap_vht_path(interface))

    def delete_cap_vht(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities vht`` on the interface."""
        return self.add_delete(self._mapper().get_cap_vht_path(interface))

    def set_cap_vht_antenna_count(self, interface: str, count: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities vht antenna-count <count>`` on the interface."""
        return self.add_set(self._mapper().get_cap_vht_antenna_count(interface, count))

    def delete_cap_vht_antenna_count(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities vht antenna-count`` on the interface."""
        return self.add_delete(self._mapper().get_cap_vht_antenna_count_path(interface))

    def set_cap_vht_antenna_pattern_fixed(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities vht antenna-pattern-fixed`` on the interface."""
        return self.add_set(self._mapper().get_cap_vht_antenna_pattern_fixed(interface))

    def delete_cap_vht_antenna_pattern_fixed(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities vht antenna-pattern-fixed`` on the interface."""
        return self.add_delete(self._mapper().get_cap_vht_antenna_pattern_fixed(interface))

    def set_cap_vht_beamform(self, interface: str, mode: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities vht beamform <mode>`` on the interface."""
        return self.add_set(self._mapper().get_cap_vht_beamform(interface, mode))

    def delete_cap_vht_beamform(self, interface: str, mode: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities vht beamform <mode>`` on the interface."""
        return self.add_delete(self._mapper().get_cap_vht_beamform(interface, mode))

    def delete_cap_vht_beamform_all(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete every ``capabilities vht beamform`` value on the interface."""
        return self.add_delete(self._mapper().get_cap_vht_beamform_path(interface))

    def delete_cap_vht_center_channel_freq(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities vht center-channel-freq`` on the interface."""
        return self.add_delete(self._mapper().get_cap_vht_center_channel_freq_path(interface))

    def set_cap_vht_center_channel_freq_1(self, interface: str, channel: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities vht center-channel-freq freq-1 <channel>`` on the interface."""
        return self.add_set(self._mapper().get_cap_vht_center_channel_freq_1(interface, channel))

    def delete_cap_vht_center_channel_freq_1(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities vht center-channel-freq freq-1`` on the interface."""
        return self.add_delete(self._mapper().get_cap_vht_center_channel_freq_1_path(interface))

    def set_cap_vht_center_channel_freq_2(self, interface: str, channel: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities vht center-channel-freq freq-2 <channel>`` on the interface."""
        return self.add_set(self._mapper().get_cap_vht_center_channel_freq_2(interface, channel))

    def delete_cap_vht_center_channel_freq_2(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities vht center-channel-freq freq-2`` on the interface."""
        return self.add_delete(self._mapper().get_cap_vht_center_channel_freq_2_path(interface))

    def set_cap_vht_channel_set_width(self, interface: str, width: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities vht channel-set-width <width>`` on the interface."""
        return self.add_set(self._mapper().get_cap_vht_channel_set_width(interface, width))

    def delete_cap_vht_channel_set_width(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities vht channel-set-width`` on the interface."""
        return self.add_delete(self._mapper().get_cap_vht_channel_set_width_path(interface))

    def set_cap_vht_ldpc(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities vht ldpc`` on the interface."""
        return self.add_set(self._mapper().get_cap_vht_ldpc(interface))

    def delete_cap_vht_ldpc(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities vht ldpc`` on the interface."""
        return self.add_delete(self._mapper().get_cap_vht_ldpc(interface))

    def set_cap_vht_link_adaptation(self, interface: str, mode: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities vht link-adaptation <mode>`` on the interface."""
        return self.add_set(self._mapper().get_cap_vht_link_adaptation(interface, mode))

    def delete_cap_vht_link_adaptation(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities vht link-adaptation`` on the interface."""
        return self.add_delete(self._mapper().get_cap_vht_link_adaptation_path(interface))

    def set_cap_vht_max_mpdu_exp(self, interface: str, exponent: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities vht max-mpdu-exp <exponent>`` on the interface."""
        return self.add_set(self._mapper().get_cap_vht_max_mpdu_exp(interface, exponent))

    def delete_cap_vht_max_mpdu_exp(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities vht max-mpdu-exp`` on the interface."""
        return self.add_delete(self._mapper().get_cap_vht_max_mpdu_exp_path(interface))

    def set_cap_vht_max_mpdu(self, interface: str, size: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities vht max-mpdu <size>`` on the interface."""
        return self.add_set(self._mapper().get_cap_vht_max_mpdu(interface, size))

    def delete_cap_vht_max_mpdu(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities vht max-mpdu`` on the interface."""
        return self.add_delete(self._mapper().get_cap_vht_max_mpdu_path(interface))

    def set_cap_vht_short_gi(self, interface: str, width: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities vht short-gi <width>`` on the interface."""
        return self.add_set(self._mapper().get_cap_vht_short_gi(interface, width))

    def delete_cap_vht_short_gi(self, interface: str, width: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities vht short-gi <width>`` on the interface."""
        return self.add_delete(self._mapper().get_cap_vht_short_gi(interface, width))

    def delete_cap_vht_short_gi_all(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete every ``capabilities vht short-gi`` value on the interface."""
        return self.add_delete(self._mapper().get_cap_vht_short_gi_path(interface))

    def delete_cap_vht_stbc(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities vht stbc`` on the interface."""
        return self.add_delete(self._mapper().get_cap_vht_stbc_path(interface))

    def set_cap_vht_stbc_rx(self, interface: str, streams: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities vht stbc rx <streams>`` on the interface."""
        return self.add_set(self._mapper().get_cap_vht_stbc_rx(interface, streams))

    def delete_cap_vht_stbc_rx(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities vht stbc rx`` on the interface."""
        return self.add_delete(self._mapper().get_cap_vht_stbc_rx_path(interface))

    def set_cap_vht_stbc_tx(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities vht stbc tx`` on the interface."""
        return self.add_set(self._mapper().get_cap_vht_stbc_tx(interface))

    def delete_cap_vht_stbc_tx(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities vht stbc tx`` on the interface."""
        return self.add_delete(self._mapper().get_cap_vht_stbc_tx(interface))

    def set_cap_vht_tx_powersave(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities vht tx-powersave`` on the interface."""
        return self.add_set(self._mapper().get_cap_vht_tx_powersave(interface))

    def delete_cap_vht_tx_powersave(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities vht tx-powersave`` on the interface."""
        return self.add_delete(self._mapper().get_cap_vht_tx_powersave(interface))

    def set_cap_vht_vht_cf(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities vht vht-cf`` on the interface."""
        return self.add_set(self._mapper().get_cap_vht_vht_cf(interface))

    def delete_cap_vht_vht_cf(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities vht vht-cf`` on the interface."""
        return self.add_delete(self._mapper().get_cap_vht_vht_cf(interface))

    # ========================================================================
    # Capabilities: HE (802.11ax)
    # ========================================================================

    def set_cap_he(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set the bare ``capabilities he`` node on the interface."""
        return self.add_set(self._mapper().get_cap_he_path(interface))

    def delete_cap_he(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities he`` on the interface."""
        return self.add_delete(self._mapper().get_cap_he_path(interface))

    def set_cap_he_antenna_pattern_fixed(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities he antenna-pattern-fixed`` on the interface."""
        return self.add_set(self._mapper().get_cap_he_antenna_pattern_fixed(interface))

    def delete_cap_he_antenna_pattern_fixed(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities he antenna-pattern-fixed`` on the interface."""
        return self.add_delete(self._mapper().get_cap_he_antenna_pattern_fixed(interface))

    def set_cap_he_beamform(self, interface: str, mode: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities he beamform <mode>`` on the interface."""
        return self.add_set(self._mapper().get_cap_he_beamform(interface, mode))

    def delete_cap_he_beamform(self, interface: str, mode: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities he beamform <mode>`` on the interface."""
        return self.add_delete(self._mapper().get_cap_he_beamform(interface, mode))

    def delete_cap_he_beamform_all(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities he beamform`` on the interface."""
        return self.add_delete(self._mapper().get_cap_he_beamform_path(interface))

    def set_cap_he_bss_color(self, interface: str, color: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities he bss-color <color>`` on the interface."""
        return self.add_set(self._mapper().get_cap_he_bss_color(interface, color))

    def delete_cap_he_bss_color(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities he bss-color`` on the interface."""
        return self.add_delete(self._mapper().get_cap_he_bss_color_path(interface))

    def delete_cap_he_center_channel_freq(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities he center-channel-freq`` on the interface."""
        return self.add_delete(self._mapper().get_cap_he_center_channel_freq_path(interface))

    def set_cap_he_center_channel_freq_1(self, interface: str, channel: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities he center-channel-freq freq-1 <channel>`` on the interface."""
        return self.add_set(self._mapper().get_cap_he_center_channel_freq_1(interface, channel))

    def delete_cap_he_center_channel_freq_1(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities he center-channel-freq freq-1`` on the interface."""
        return self.add_delete(self._mapper().get_cap_he_center_channel_freq_1_path(interface))

    def set_cap_he_center_channel_freq_2(self, interface: str, channel: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities he center-channel-freq freq-2 <channel>`` on the interface."""
        return self.add_set(self._mapper().get_cap_he_center_channel_freq_2(interface, channel))

    def delete_cap_he_center_channel_freq_2(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities he center-channel-freq freq-2`` on the interface."""
        return self.add_delete(self._mapper().get_cap_he_center_channel_freq_2_path(interface))

    def set_cap_he_channel_set_width(self, interface: str, width: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities he channel-set-width <width>`` on the interface."""
        return self.add_set(self._mapper().get_cap_he_channel_set_width(interface, width))

    def delete_cap_he_channel_set_width(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities he channel-set-width`` on the interface."""
        return self.add_delete(self._mapper().get_cap_he_channel_set_width_path(interface))

    def set_cap_he_coding_scheme(self, interface: str, scheme: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``capabilities he coding-scheme <scheme>`` on the interface."""
        return self.add_set(self._mapper().get_cap_he_coding_scheme(interface, scheme))

    def delete_cap_he_coding_scheme(self, interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``capabilities he coding-scheme`` on the interface."""
        return self.add_delete(self._mapper().get_cap_he_coding_scheme_path(interface))

    # ========================================================================
    # VIF (802.1q VLAN)
    # ========================================================================

    def set_vif(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id>`` on the interface."""
        return self.add_set(self._mapper().get_vif(interface, vlan_id))

    def delete_vif(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id>`` on the interface."""
        return self.add_delete(self._mapper().get_vif(interface, vlan_id))

    def set_vif_address(self, interface: str, vlan_id: str, address: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> address <address>`` on the interface."""
        return self.add_set(self._mapper().get_vif_address(interface, vlan_id, address))

    def delete_vif_address(self, interface: str, vlan_id: str, address: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> address <address>`` on the interface."""
        return self.add_delete(self._mapper().get_vif_address(interface, vlan_id, address))

    def set_vif_description(self, interface: str, vlan_id: str, description: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> description <description>`` on the interface."""
        return self.add_set(self._mapper().get_vif_description(interface, vlan_id, description))

    def delete_vif_description(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> description`` on the interface."""
        return self.add_delete(self._mapper().get_vif_description_path(interface, vlan_id))

    def set_vif_mtu(self, interface: str, vlan_id: str, mtu: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> mtu <mtu>`` on the interface."""
        return self.add_set(self._mapper().get_vif_mtu(interface, vlan_id, mtu))

    def delete_vif_mtu(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> mtu`` on the interface."""
        return self.add_delete(self._mapper().get_vif_mtu_path(interface, vlan_id))

    def set_vif_mac(self, interface: str, vlan_id: str, mac: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> mac <mac>`` on the interface."""
        return self.add_set(self._mapper().get_vif_mac(interface, vlan_id, mac))

    def delete_vif_mac(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> mac`` on the interface."""
        return self.add_delete(self._mapper().get_vif_mac_path(interface, vlan_id))

    def set_vif_vrf(self, interface: str, vlan_id: str, vrf: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> vrf <vrf>`` on the interface."""
        return self.add_set(self._mapper().get_vif_vrf(interface, vlan_id, vrf))

    def delete_vif_vrf(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> vrf`` on the interface."""
        return self.add_delete(self._mapper().get_vif_vrf_path(interface, vlan_id))

    def set_vif_disable(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> disable`` on the interface."""
        return self.add_set(self._mapper().get_vif_disable(interface, vlan_id))

    def delete_vif_disable(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> disable`` on the interface."""
        return self.add_delete(self._mapper().get_vif_disable(interface, vlan_id))

    def set_vif_disable_link_detect(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> disable-link-detect`` on the interface."""
        return self.add_set(self._mapper().get_vif_disable_link_detect(interface, vlan_id))

    def delete_vif_disable_link_detect(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> disable-link-detect`` on the interface."""
        return self.add_delete(self._mapper().get_vif_disable_link_detect(interface, vlan_id))

    def set_vif_redirect(self, interface: str, vlan_id: str, target: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> redirect <target>`` on the interface."""
        return self.add_set(self._mapper().get_vif_redirect(interface, vlan_id, target))

    def delete_vif_redirect(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> redirect`` on the interface."""
        return self.add_delete(self._mapper().get_vif_redirect_path(interface, vlan_id))

    def delete_vif_mirror(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> mirror`` on the interface."""
        return self.add_delete(self._mapper().get_vif_mirror_path(interface, vlan_id))

    def set_vif_mirror_ingress(self, interface: str, vlan_id: str, target: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> mirror ingress <target>`` on the interface."""
        return self.add_set(self._mapper().get_vif_mirror_ingress(interface, vlan_id, target))

    def delete_vif_mirror_ingress(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> mirror ingress`` on the interface."""
        return self.add_delete(self._mapper().get_vif_mirror_ingress_path(interface, vlan_id))

    def set_vif_mirror_egress(self, interface: str, vlan_id: str, target: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> mirror egress <target>`` on the interface."""
        return self.add_set(self._mapper().get_vif_mirror_egress(interface, vlan_id, target))

    def delete_vif_mirror_egress(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> mirror egress`` on the interface."""
        return self.add_delete(self._mapper().get_vif_mirror_egress_path(interface, vlan_id))

    def delete_vif_dhcp_options(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> dhcp-options`` on the interface."""
        return self.add_delete(self._mapper().get_vif_dhcp_options_path(interface, vlan_id))

    def set_vif_dhcp_options_client_id(self, interface: str, vlan_id: str, client_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> dhcp-options client-id <client_id>`` on the interface."""
        return self.add_set(self._mapper().get_vif_dhcp_options_client_id(interface, vlan_id, client_id))

    def delete_vif_dhcp_options_client_id(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> dhcp-options client-id`` on the interface."""
        return self.add_delete(self._mapper().get_vif_dhcp_options_client_id_path(interface, vlan_id))

    def set_vif_dhcp_options_default_route_distance(self, interface: str, vlan_id: str, distance: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> dhcp-options default-route-distance <distance>`` on the interface."""
        return self.add_set(self._mapper().get_vif_dhcp_options_default_route_distance(interface, vlan_id, distance))

    def delete_vif_dhcp_options_default_route_distance(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> dhcp-options default-route-distance`` on the interface."""
        return self.add_delete(self._mapper().get_vif_dhcp_options_default_route_distance_path(interface, vlan_id))

    def set_vif_dhcp_options_host_name(self, interface: str, vlan_id: str, host_name: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> dhcp-options host-name <host_name>`` on the interface."""
        return self.add_set(self._mapper().get_vif_dhcp_options_host_name(interface, vlan_id, host_name))

    def delete_vif_dhcp_options_host_name(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> dhcp-options host-name`` on the interface."""
        return self.add_delete(self._mapper().get_vif_dhcp_options_host_name_path(interface, vlan_id))

    def set_vif_dhcp_options_mtu(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> dhcp-options mtu`` on the interface."""
        return self.add_set(self._mapper().get_vif_dhcp_options_mtu(interface, vlan_id))

    def delete_vif_dhcp_options_mtu(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> dhcp-options mtu`` on the interface."""
        return self.add_delete(self._mapper().get_vif_dhcp_options_mtu(interface, vlan_id))

    def set_vif_dhcp_options_no_default_route(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> dhcp-options no-default-route`` on the interface."""
        return self.add_set(self._mapper().get_vif_dhcp_options_no_default_route(interface, vlan_id))

    def delete_vif_dhcp_options_no_default_route(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> dhcp-options no-default-route`` on the interface."""
        return self.add_delete(self._mapper().get_vif_dhcp_options_no_default_route(interface, vlan_id))

    def set_vif_dhcp_options_reject(self, interface: str, vlan_id: str, address: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> dhcp-options reject <address>`` on the interface."""
        return self.add_set(self._mapper().get_vif_dhcp_options_reject(interface, vlan_id, address))

    def delete_vif_dhcp_options_reject(self, interface: str, vlan_id: str, address: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> dhcp-options reject <address>`` on the interface."""
        return self.add_delete(self._mapper().get_vif_dhcp_options_reject(interface, vlan_id, address))

    def set_vif_dhcp_options_user_class(self, interface: str, vlan_id: str, user_class: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> dhcp-options user-class <user_class>`` on the interface."""
        return self.add_set(self._mapper().get_vif_dhcp_options_user_class(interface, vlan_id, user_class))

    def delete_vif_dhcp_options_user_class(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> dhcp-options user-class`` on the interface."""
        return self.add_delete(self._mapper().get_vif_dhcp_options_user_class_path(interface, vlan_id))

    def set_vif_dhcp_options_vendor_class_id(self, interface: str, vlan_id: str, vendor_class_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> dhcp-options vendor-class-id <vendor_class_id>`` on the interface."""
        return self.add_set(self._mapper().get_vif_dhcp_options_vendor_class_id(interface, vlan_id, vendor_class_id))

    def delete_vif_dhcp_options_vendor_class_id(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> dhcp-options vendor-class-id`` on the interface."""
        return self.add_delete(self._mapper().get_vif_dhcp_options_vendor_class_id_path(interface, vlan_id))

    def delete_vif_dhcpv6_options(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> dhcpv6-options`` on the interface."""
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_path(interface, vlan_id))

    def set_vif_dhcpv6_options_duid(self, interface: str, vlan_id: str, duid: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> dhcpv6-options duid <duid>`` on the interface."""
        return self.add_set(self._mapper().get_vif_dhcpv6_options_duid(interface, vlan_id, duid))

    def delete_vif_dhcpv6_options_duid(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> dhcpv6-options duid`` on the interface."""
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_duid_path(interface, vlan_id))

    def set_vif_dhcpv6_options_no_release(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> dhcpv6-options no-release`` on the interface."""
        return self.add_set(self._mapper().get_vif_dhcpv6_options_no_release(interface, vlan_id))

    def delete_vif_dhcpv6_options_no_release(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> dhcpv6-options no-release`` on the interface."""
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_no_release(interface, vlan_id))

    def set_vif_dhcpv6_options_no_request_dns(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> dhcpv6-options no-request-dns`` on the interface."""
        return self.add_set(self._versioned_path("dhcpv6-options no-request-dns", "get_vif_dhcpv6_options_no_request_dns", interface, vlan_id))

    def delete_vif_dhcpv6_options_no_request_dns(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> dhcpv6-options no-request-dns`` on the interface."""
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-dns", "get_vif_dhcpv6_options_no_request_dns", interface, vlan_id))

    def set_vif_dhcpv6_options_no_request_domain_name(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> dhcpv6-options no-request-domain-name`` on the interface."""
        return self.add_set(self._versioned_path("dhcpv6-options no-request-domain-name", "get_vif_dhcpv6_options_no_request_domain_name", interface, vlan_id))

    def delete_vif_dhcpv6_options_no_request_domain_name(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> dhcpv6-options no-request-domain-name`` on the interface."""
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-domain-name", "get_vif_dhcpv6_options_no_request_domain_name", interface, vlan_id))

    def set_vif_dhcpv6_options_parameters_only(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> dhcpv6-options parameters-only`` on the interface."""
        return self.add_set(self._mapper().get_vif_dhcpv6_options_parameters_only(interface, vlan_id))

    def delete_vif_dhcpv6_options_parameters_only(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> dhcpv6-options parameters-only`` on the interface."""
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_parameters_only(interface, vlan_id))

    def set_vif_dhcpv6_options_rapid_commit(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> dhcpv6-options rapid-commit`` on the interface."""
        return self.add_set(self._mapper().get_vif_dhcpv6_options_rapid_commit(interface, vlan_id))

    def delete_vif_dhcpv6_options_rapid_commit(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> dhcpv6-options rapid-commit`` on the interface."""
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_rapid_commit(interface, vlan_id))

    def set_vif_dhcpv6_options_temporary(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> dhcpv6-options temporary`` on the interface."""
        return self.add_set(self._mapper().get_vif_dhcpv6_options_temporary(interface, vlan_id))

    def delete_vif_dhcpv6_options_temporary(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> dhcpv6-options temporary`` on the interface."""
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_temporary(interface, vlan_id))

    def delete_vif_dhcpv6_options_pd(self, interface: str, vlan_id: str, pd_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> dhcpv6-options pd <pd_id>`` on the interface."""
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_pd(interface, vlan_id, pd_id))

    def set_vif_dhcpv6_options_pd_length(self, interface: str, vlan_id: str, pd_id: str, length: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> dhcpv6-options pd <pd_id> length <length>`` on the interface."""
        return self.add_set(self._mapper().get_vif_dhcpv6_options_pd_length(interface, vlan_id, pd_id, length))

    def delete_vif_dhcpv6_options_pd_length(self, interface: str, vlan_id: str, pd_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> dhcpv6-options pd <pd_id> length`` on the interface."""
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_pd_length_path(interface, vlan_id, pd_id))

    def set_vif_dhcpv6_options_pd_interface(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> dhcpv6-options pd <pd_id> interface <pd_interface>`` on the interface."""
        return self.add_set(self._mapper().get_vif_dhcpv6_options_pd_interface(interface, vlan_id, pd_id, pd_interface))

    def delete_vif_dhcpv6_options_pd_interface(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> dhcpv6-options pd <pd_id> interface <pd_interface>`` on the interface."""
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_pd_interface(interface, vlan_id, pd_id, pd_interface))

    def set_vif_dhcpv6_options_pd_interface_address(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str, address: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> dhcpv6-options pd <pd_id> interface <pd_interface> address <address>`` on the interface."""
        return self.add_set(self._mapper().get_vif_dhcpv6_options_pd_interface_address(interface, vlan_id, pd_id, pd_interface, address))

    def delete_vif_dhcpv6_options_pd_interface_address(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> dhcpv6-options pd <pd_id> interface <pd_interface> address`` on the interface."""
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_pd_interface_address_path(interface, vlan_id, pd_id, pd_interface))

    def set_vif_dhcpv6_options_pd_interface_sla_id(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str, sla_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> dhcpv6-options pd <pd_id> interface <pd_interface> sla-id <sla_id>`` on the interface."""
        return self.add_set(self._mapper().get_vif_dhcpv6_options_pd_interface_sla_id(interface, vlan_id, pd_id, pd_interface, sla_id))

    def delete_vif_dhcpv6_options_pd_interface_sla_id(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> dhcpv6-options pd <pd_id> interface <pd_interface> sla-id`` on the interface."""
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_pd_interface_sla_id_path(interface, vlan_id, pd_id, pd_interface))

    def delete_vif_ip(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ip`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ip_path(interface, vlan_id))

    def set_vif_ip_adjust_mss(self, interface: str, vlan_id: str, mss: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> ip adjust-mss <mss>`` on the interface."""
        return self.add_set(self._mapper().get_vif_ip_adjust_mss(interface, vlan_id, mss))

    def delete_vif_ip_adjust_mss(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ip adjust-mss`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ip_adjust_mss_path(interface, vlan_id))

    def set_vif_ip_arp_cache_timeout(self, interface: str, vlan_id: str, timeout: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> ip arp-cache-timeout <timeout>`` on the interface."""
        return self.add_set(self._mapper().get_vif_ip_arp_cache_timeout(interface, vlan_id, timeout))

    def delete_vif_ip_arp_cache_timeout(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ip arp-cache-timeout`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ip_arp_cache_timeout_path(interface, vlan_id))

    def set_vif_ip_disable_arp_filter(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> ip disable-arp-filter`` on the interface."""
        return self.add_set(self._mapper().get_vif_ip_disable_arp_filter(interface, vlan_id))

    def delete_vif_ip_disable_arp_filter(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ip disable-arp-filter`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ip_disable_arp_filter(interface, vlan_id))

    def set_vif_ip_disable_forwarding(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> ip disable-forwarding`` on the interface."""
        return self.add_set(self._mapper().get_vif_ip_disable_forwarding(interface, vlan_id))

    def delete_vif_ip_disable_forwarding(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ip disable-forwarding`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ip_disable_forwarding(interface, vlan_id))

    def set_vif_ip_enable_arp_accept(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> ip enable-arp-accept`` on the interface."""
        return self.add_set(self._mapper().get_vif_ip_enable_arp_accept(interface, vlan_id))

    def delete_vif_ip_enable_arp_accept(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ip enable-arp-accept`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ip_enable_arp_accept(interface, vlan_id))

    def set_vif_ip_enable_arp_announce(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> ip enable-arp-announce`` on the interface."""
        return self.add_set(self._mapper().get_vif_ip_enable_arp_announce(interface, vlan_id))

    def delete_vif_ip_enable_arp_announce(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ip enable-arp-announce`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ip_enable_arp_announce(interface, vlan_id))

    def set_vif_ip_enable_arp_ignore(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> ip enable-arp-ignore`` on the interface."""
        return self.add_set(self._mapper().get_vif_ip_enable_arp_ignore(interface, vlan_id))

    def delete_vif_ip_enable_arp_ignore(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ip enable-arp-ignore`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ip_enable_arp_ignore(interface, vlan_id))

    def set_vif_ip_enable_directed_broadcast(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> ip enable-directed-broadcast`` on the interface."""
        return self.add_set(self._mapper().get_vif_ip_enable_directed_broadcast(interface, vlan_id))

    def delete_vif_ip_enable_directed_broadcast(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ip enable-directed-broadcast`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ip_enable_directed_broadcast(interface, vlan_id))

    def set_vif_ip_enable_proxy_arp(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> ip enable-proxy-arp`` on the interface."""
        return self.add_set(self._mapper().get_vif_ip_enable_proxy_arp(interface, vlan_id))

    def delete_vif_ip_enable_proxy_arp(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ip enable-proxy-arp`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ip_enable_proxy_arp(interface, vlan_id))

    def set_vif_ip_proxy_arp_pvlan(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> ip proxy-arp-pvlan`` on the interface."""
        return self.add_set(self._mapper().get_vif_ip_proxy_arp_pvlan(interface, vlan_id))

    def delete_vif_ip_proxy_arp_pvlan(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ip proxy-arp-pvlan`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ip_proxy_arp_pvlan(interface, vlan_id))

    def set_vif_ip_source_validation(self, interface: str, vlan_id: str, mode: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> ip source-validation <mode>`` on the interface."""
        return self.add_set(self._mapper().get_vif_ip_source_validation(interface, vlan_id, mode))

    def delete_vif_ip_source_validation(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ip source-validation`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ip_source_validation_path(interface, vlan_id))

    def delete_vif_ipv6(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ipv6`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ipv6_path(interface, vlan_id))

    def delete_vif_ipv6_address(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ipv6 address`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ipv6_address_path(interface, vlan_id))

    def set_vif_ipv6_accept_dad(self, interface: str, vlan_id: str, count: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> ipv6 accept-dad <count>`` on the interface."""
        return self.add_set(self._mapper().get_vif_ipv6_accept_dad(interface, vlan_id, count))

    def delete_vif_ipv6_accept_dad(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ipv6 accept-dad`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ipv6_accept_dad_path(interface, vlan_id))

    def set_vif_ipv6_address_autoconf(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> ipv6 address autoconf`` on the interface."""
        return self.add_set(self._mapper().get_vif_ipv6_address_autoconf(interface, vlan_id))

    def delete_vif_ipv6_address_autoconf(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ipv6 address autoconf`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ipv6_address_autoconf(interface, vlan_id))

    def set_vif_ipv6_address_eui64(self, interface: str, vlan_id: str, prefix: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> ipv6 address eui64 <prefix>`` on the interface."""
        return self.add_set(self._mapper().get_vif_ipv6_address_eui64(interface, vlan_id, prefix))

    def delete_vif_ipv6_address_eui64(self, interface: str, vlan_id: str, prefix: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ipv6 address eui64 <prefix>`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ipv6_address_eui64(interface, vlan_id, prefix))

    def set_vif_ipv6_address_interface_identifier(self, interface: str, vlan_id: str, identifier: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> ipv6 address interface-identifier <identifier>`` on the interface."""
        return self.add_set(self._versioned_path("ipv6 address interface-identifier", "get_vif_ipv6_address_interface_identifier", interface, vlan_id, identifier))

    def delete_vif_ipv6_address_interface_identifier(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ipv6 address interface-identifier`` on the interface."""
        return self.add_delete(self._versioned_path("ipv6 address interface-identifier", "get_vif_ipv6_address_interface_identifier_path", interface, vlan_id))

    def set_vif_ipv6_address_no_default_link_local(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> ipv6 address no-default-link-local`` on the interface."""
        return self.add_set(self._mapper().get_vif_ipv6_address_no_default_link_local(interface, vlan_id))

    def delete_vif_ipv6_address_no_default_link_local(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ipv6 address no-default-link-local`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ipv6_address_no_default_link_local(interface, vlan_id))

    def set_vif_ipv6_adjust_mss(self, interface: str, vlan_id: str, mss: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> ipv6 adjust-mss <mss>`` on the interface."""
        return self.add_set(self._mapper().get_vif_ipv6_adjust_mss(interface, vlan_id, mss))

    def delete_vif_ipv6_adjust_mss(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ipv6 adjust-mss`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ipv6_adjust_mss_path(interface, vlan_id))

    def set_vif_ipv6_base_reachable_time(self, interface: str, vlan_id: str, seconds: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> ipv6 base-reachable-time <seconds>`` on the interface."""
        return self.add_set(self._mapper().get_vif_ipv6_base_reachable_time(interface, vlan_id, seconds))

    def delete_vif_ipv6_base_reachable_time(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ipv6 base-reachable-time`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ipv6_base_reachable_time_path(interface, vlan_id))

    def set_vif_ipv6_disable_forwarding(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> ipv6 disable-forwarding`` on the interface."""
        return self.add_set(self._mapper().get_vif_ipv6_disable_forwarding(interface, vlan_id))

    def delete_vif_ipv6_disable_forwarding(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ipv6 disable-forwarding`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ipv6_disable_forwarding(interface, vlan_id))

    def set_vif_ipv6_dup_addr_detect_transmits(self, interface: str, vlan_id: str, count: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> ipv6 dup-addr-detect-transmits <count>`` on the interface."""
        return self.add_set(self._mapper().get_vif_ipv6_dup_addr_detect_transmits(interface, vlan_id, count))

    def delete_vif_ipv6_dup_addr_detect_transmits(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ipv6 dup-addr-detect-transmits`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ipv6_dup_addr_detect_transmits_path(interface, vlan_id))

    def set_vif_ipv6_source_validation(self, interface: str, vlan_id: str, mode: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> ipv6 source-validation <mode>`` on the interface."""
        return self.add_set(self._mapper().get_vif_ipv6_source_validation(interface, vlan_id, mode))

    def delete_vif_ipv6_source_validation(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ipv6 source-validation`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ipv6_source_validation_path(interface, vlan_id))

    def set_vif_egress_qos(self, interface: str, vlan_id: str, mapping: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> egress-qos <mapping>`` on the interface."""
        return self.add_set(self._mapper().get_vif_egress_qos(interface, vlan_id, mapping))

    def delete_vif_egress_qos(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> egress-qos`` on the interface."""
        return self.add_delete(self._mapper().get_vif_egress_qos_path(interface, vlan_id))

    def set_vif_ingress_qos(self, interface: str, vlan_id: str, mapping: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif <vlan_id> ingress-qos <mapping>`` on the interface."""
        return self.add_set(self._mapper().get_vif_ingress_qos(interface, vlan_id, mapping))

    def delete_vif_ingress_qos(self, interface: str, vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif <vlan_id> ingress-qos`` on the interface."""
        return self.add_delete(self._mapper().get_vif_ingress_qos_path(interface, vlan_id))

    # ========================================================================
    # VIF-S (QinQ service VLAN)
    # ========================================================================

    def set_vif_s(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s(interface, s_vlan_id))

    def delete_vif_s(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id>`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s(interface, s_vlan_id))

    def set_vif_s_address(self, interface: str, s_vlan_id: str, address: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> address <address>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_address(interface, s_vlan_id, address))

    def delete_vif_s_address(self, interface: str, s_vlan_id: str, address: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> address <address>`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_address(interface, s_vlan_id, address))

    def set_vif_s_description(self, interface: str, s_vlan_id: str, description: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> description <description>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_description(interface, s_vlan_id, description))

    def delete_vif_s_description(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> description`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_description_path(interface, s_vlan_id))

    def set_vif_s_mtu(self, interface: str, s_vlan_id: str, mtu: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> mtu <mtu>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_mtu(interface, s_vlan_id, mtu))

    def delete_vif_s_mtu(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> mtu`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_mtu_path(interface, s_vlan_id))

    def set_vif_s_mac(self, interface: str, s_vlan_id: str, mac: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> mac <mac>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_mac(interface, s_vlan_id, mac))

    def delete_vif_s_mac(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> mac`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_mac_path(interface, s_vlan_id))

    def set_vif_s_vrf(self, interface: str, s_vlan_id: str, vrf: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vrf <vrf>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_vrf(interface, s_vlan_id, vrf))

    def delete_vif_s_vrf(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vrf`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_vrf_path(interface, s_vlan_id))

    def set_vif_s_disable(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> disable`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_disable(interface, s_vlan_id))

    def delete_vif_s_disable(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> disable`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_disable(interface, s_vlan_id))

    def set_vif_s_disable_link_detect(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> disable-link-detect`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_disable_link_detect(interface, s_vlan_id))

    def delete_vif_s_disable_link_detect(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> disable-link-detect`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_disable_link_detect(interface, s_vlan_id))

    def set_vif_s_redirect(self, interface: str, s_vlan_id: str, target: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> redirect <target>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_redirect(interface, s_vlan_id, target))

    def delete_vif_s_redirect(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> redirect`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_redirect_path(interface, s_vlan_id))

    def delete_vif_s_mirror(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> mirror`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_mirror_path(interface, s_vlan_id))

    def set_vif_s_mirror_ingress(self, interface: str, s_vlan_id: str, target: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> mirror ingress <target>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_mirror_ingress(interface, s_vlan_id, target))

    def delete_vif_s_mirror_ingress(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> mirror ingress`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_mirror_ingress_path(interface, s_vlan_id))

    def set_vif_s_mirror_egress(self, interface: str, s_vlan_id: str, target: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> mirror egress <target>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_mirror_egress(interface, s_vlan_id, target))

    def delete_vif_s_mirror_egress(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> mirror egress`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_mirror_egress_path(interface, s_vlan_id))

    def delete_vif_s_dhcp_options(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> dhcp-options`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_path(interface, s_vlan_id))

    def set_vif_s_dhcp_options_client_id(self, interface: str, s_vlan_id: str, client_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> dhcp-options client-id <client_id>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_dhcp_options_client_id(interface, s_vlan_id, client_id))

    def delete_vif_s_dhcp_options_client_id(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> dhcp-options client-id`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_client_id_path(interface, s_vlan_id))

    def set_vif_s_dhcp_options_default_route_distance(self, interface: str, s_vlan_id: str, distance: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> dhcp-options default-route-distance <distance>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_dhcp_options_default_route_distance(interface, s_vlan_id, distance))

    def delete_vif_s_dhcp_options_default_route_distance(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> dhcp-options default-route-distance`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_default_route_distance_path(interface, s_vlan_id))

    def set_vif_s_dhcp_options_host_name(self, interface: str, s_vlan_id: str, host_name: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> dhcp-options host-name <host_name>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_dhcp_options_host_name(interface, s_vlan_id, host_name))

    def delete_vif_s_dhcp_options_host_name(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> dhcp-options host-name`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_host_name_path(interface, s_vlan_id))

    def set_vif_s_dhcp_options_mtu(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> dhcp-options mtu`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_dhcp_options_mtu(interface, s_vlan_id))

    def delete_vif_s_dhcp_options_mtu(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> dhcp-options mtu`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_mtu(interface, s_vlan_id))

    def set_vif_s_dhcp_options_no_default_route(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> dhcp-options no-default-route`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_dhcp_options_no_default_route(interface, s_vlan_id))

    def delete_vif_s_dhcp_options_no_default_route(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> dhcp-options no-default-route`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_no_default_route(interface, s_vlan_id))

    def set_vif_s_dhcp_options_reject(self, interface: str, s_vlan_id: str, address: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> dhcp-options reject <address>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_dhcp_options_reject(interface, s_vlan_id, address))

    def delete_vif_s_dhcp_options_reject(self, interface: str, s_vlan_id: str, address: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> dhcp-options reject <address>`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_reject(interface, s_vlan_id, address))

    def set_vif_s_dhcp_options_user_class(self, interface: str, s_vlan_id: str, user_class: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> dhcp-options user-class <user_class>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_dhcp_options_user_class(interface, s_vlan_id, user_class))

    def delete_vif_s_dhcp_options_user_class(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> dhcp-options user-class`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_user_class_path(interface, s_vlan_id))

    def set_vif_s_dhcp_options_vendor_class_id(self, interface: str, s_vlan_id: str, vendor_class_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> dhcp-options vendor-class-id <vendor_class_id>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_dhcp_options_vendor_class_id(interface, s_vlan_id, vendor_class_id))

    def delete_vif_s_dhcp_options_vendor_class_id(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> dhcp-options vendor-class-id`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_vendor_class_id_path(interface, s_vlan_id))

    def delete_vif_s_dhcpv6_options(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> dhcpv6-options`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_path(interface, s_vlan_id))

    def set_vif_s_dhcpv6_options_duid(self, interface: str, s_vlan_id: str, duid: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> dhcpv6-options duid <duid>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_duid(interface, s_vlan_id, duid))

    def delete_vif_s_dhcpv6_options_duid(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> dhcpv6-options duid`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_duid_path(interface, s_vlan_id))

    def set_vif_s_dhcpv6_options_no_release(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> dhcpv6-options no-release`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_no_release(interface, s_vlan_id))

    def delete_vif_s_dhcpv6_options_no_release(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> dhcpv6-options no-release`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_no_release(interface, s_vlan_id))

    def set_vif_s_dhcpv6_options_no_request_dns(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> dhcpv6-options no-request-dns`` on the interface."""
        return self.add_set(self._versioned_path("dhcpv6-options no-request-dns", "get_vif_s_dhcpv6_options_no_request_dns", interface, s_vlan_id))

    def delete_vif_s_dhcpv6_options_no_request_dns(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> dhcpv6-options no-request-dns`` on the interface."""
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-dns", "get_vif_s_dhcpv6_options_no_request_dns", interface, s_vlan_id))

    def set_vif_s_dhcpv6_options_no_request_domain_name(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> dhcpv6-options no-request-domain-name`` on the interface."""
        return self.add_set(self._versioned_path("dhcpv6-options no-request-domain-name", "get_vif_s_dhcpv6_options_no_request_domain_name", interface, s_vlan_id))

    def delete_vif_s_dhcpv6_options_no_request_domain_name(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> dhcpv6-options no-request-domain-name`` on the interface."""
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-domain-name", "get_vif_s_dhcpv6_options_no_request_domain_name", interface, s_vlan_id))

    def set_vif_s_dhcpv6_options_parameters_only(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> dhcpv6-options parameters-only`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_parameters_only(interface, s_vlan_id))

    def delete_vif_s_dhcpv6_options_parameters_only(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> dhcpv6-options parameters-only`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_parameters_only(interface, s_vlan_id))

    def set_vif_s_dhcpv6_options_rapid_commit(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> dhcpv6-options rapid-commit`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_rapid_commit(interface, s_vlan_id))

    def delete_vif_s_dhcpv6_options_rapid_commit(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> dhcpv6-options rapid-commit`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_rapid_commit(interface, s_vlan_id))

    def set_vif_s_dhcpv6_options_temporary(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> dhcpv6-options temporary`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_temporary(interface, s_vlan_id))

    def delete_vif_s_dhcpv6_options_temporary(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> dhcpv6-options temporary`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_temporary(interface, s_vlan_id))

    def delete_vif_s_dhcpv6_options_pd(self, interface: str, s_vlan_id: str, pd_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> dhcpv6-options pd <pd_id>`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_pd(interface, s_vlan_id, pd_id))

    def set_vif_s_dhcpv6_options_pd_length(self, interface: str, s_vlan_id: str, pd_id: str, length: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> dhcpv6-options pd <pd_id> length <length>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_pd_length(interface, s_vlan_id, pd_id, length))

    def delete_vif_s_dhcpv6_options_pd_length(self, interface: str, s_vlan_id: str, pd_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> dhcpv6-options pd <pd_id> length`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_pd_length_path(interface, s_vlan_id, pd_id))

    def set_vif_s_dhcpv6_options_pd_interface(self, interface: str, s_vlan_id: str, pd_id: str, pd_interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> dhcpv6-options pd <pd_id> interface <pd_interface>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_pd_interface(interface, s_vlan_id, pd_id, pd_interface))

    def delete_vif_s_dhcpv6_options_pd_interface(self, interface: str, s_vlan_id: str, pd_id: str, pd_interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> dhcpv6-options pd <pd_id> interface <pd_interface>`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_pd_interface(interface, s_vlan_id, pd_id, pd_interface))

    def set_vif_s_dhcpv6_options_pd_interface_address(self, interface: str, s_vlan_id: str, pd_id: str, pd_interface: str, address: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> dhcpv6-options pd <pd_id> interface <pd_interface> address <address>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_pd_interface_address(interface, s_vlan_id, pd_id, pd_interface, address))

    def delete_vif_s_dhcpv6_options_pd_interface_address(self, interface: str, s_vlan_id: str, pd_id: str, pd_interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> dhcpv6-options pd <pd_id> interface <pd_interface> address`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_pd_interface_address_path(interface, s_vlan_id, pd_id, pd_interface))

    def set_vif_s_dhcpv6_options_pd_interface_sla_id(self, interface: str, s_vlan_id: str, pd_id: str, pd_interface: str, sla_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> dhcpv6-options pd <pd_id> interface <pd_interface> sla-id <sla_id>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_pd_interface_sla_id(interface, s_vlan_id, pd_id, pd_interface, sla_id))

    def delete_vif_s_dhcpv6_options_pd_interface_sla_id(self, interface: str, s_vlan_id: str, pd_id: str, pd_interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> dhcpv6-options pd <pd_id> interface <pd_interface> sla-id`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_pd_interface_sla_id_path(interface, s_vlan_id, pd_id, pd_interface))

    def delete_vif_s_ip(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ip`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_ip_path(interface, s_vlan_id))

    def set_vif_s_ip_adjust_mss(self, interface: str, s_vlan_id: str, mss: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> ip adjust-mss <mss>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_ip_adjust_mss(interface, s_vlan_id, mss))

    def delete_vif_s_ip_adjust_mss(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ip adjust-mss`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_ip_adjust_mss_path(interface, s_vlan_id))

    def set_vif_s_ip_arp_cache_timeout(self, interface: str, s_vlan_id: str, timeout: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> ip arp-cache-timeout <timeout>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_ip_arp_cache_timeout(interface, s_vlan_id, timeout))

    def delete_vif_s_ip_arp_cache_timeout(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ip arp-cache-timeout`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_ip_arp_cache_timeout_path(interface, s_vlan_id))

    def set_vif_s_ip_disable_arp_filter(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> ip disable-arp-filter`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_ip_disable_arp_filter(interface, s_vlan_id))

    def delete_vif_s_ip_disable_arp_filter(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ip disable-arp-filter`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_ip_disable_arp_filter(interface, s_vlan_id))

    def set_vif_s_ip_disable_forwarding(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> ip disable-forwarding`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_ip_disable_forwarding(interface, s_vlan_id))

    def delete_vif_s_ip_disable_forwarding(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ip disable-forwarding`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_ip_disable_forwarding(interface, s_vlan_id))

    def set_vif_s_ip_enable_arp_accept(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> ip enable-arp-accept`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_ip_enable_arp_accept(interface, s_vlan_id))

    def delete_vif_s_ip_enable_arp_accept(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ip enable-arp-accept`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_ip_enable_arp_accept(interface, s_vlan_id))

    def set_vif_s_ip_enable_arp_announce(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> ip enable-arp-announce`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_ip_enable_arp_announce(interface, s_vlan_id))

    def delete_vif_s_ip_enable_arp_announce(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ip enable-arp-announce`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_ip_enable_arp_announce(interface, s_vlan_id))

    def set_vif_s_ip_enable_arp_ignore(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> ip enable-arp-ignore`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_ip_enable_arp_ignore(interface, s_vlan_id))

    def delete_vif_s_ip_enable_arp_ignore(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ip enable-arp-ignore`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_ip_enable_arp_ignore(interface, s_vlan_id))

    def set_vif_s_ip_enable_directed_broadcast(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> ip enable-directed-broadcast`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_ip_enable_directed_broadcast(interface, s_vlan_id))

    def delete_vif_s_ip_enable_directed_broadcast(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ip enable-directed-broadcast`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_ip_enable_directed_broadcast(interface, s_vlan_id))

    def set_vif_s_ip_enable_proxy_arp(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> ip enable-proxy-arp`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_ip_enable_proxy_arp(interface, s_vlan_id))

    def delete_vif_s_ip_enable_proxy_arp(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ip enable-proxy-arp`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_ip_enable_proxy_arp(interface, s_vlan_id))

    def set_vif_s_ip_proxy_arp_pvlan(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> ip proxy-arp-pvlan`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_ip_proxy_arp_pvlan(interface, s_vlan_id))

    def delete_vif_s_ip_proxy_arp_pvlan(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ip proxy-arp-pvlan`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_ip_proxy_arp_pvlan(interface, s_vlan_id))

    def set_vif_s_ip_source_validation(self, interface: str, s_vlan_id: str, mode: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> ip source-validation <mode>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_ip_source_validation(interface, s_vlan_id, mode))

    def delete_vif_s_ip_source_validation(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ip source-validation`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_ip_source_validation_path(interface, s_vlan_id))

    def delete_vif_s_ipv6(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ipv6`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_ipv6_path(interface, s_vlan_id))

    def delete_vif_s_ipv6_address(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ipv6 address`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_ipv6_address_path(interface, s_vlan_id))

    def set_vif_s_ipv6_accept_dad(self, interface: str, s_vlan_id: str, count: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> ipv6 accept-dad <count>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_ipv6_accept_dad(interface, s_vlan_id, count))

    def delete_vif_s_ipv6_accept_dad(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ipv6 accept-dad`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_ipv6_accept_dad_path(interface, s_vlan_id))

    def set_vif_s_ipv6_address_autoconf(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> ipv6 address autoconf`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_ipv6_address_autoconf(interface, s_vlan_id))

    def delete_vif_s_ipv6_address_autoconf(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ipv6 address autoconf`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_ipv6_address_autoconf(interface, s_vlan_id))

    def set_vif_s_ipv6_address_eui64(self, interface: str, s_vlan_id: str, prefix: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> ipv6 address eui64 <prefix>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_ipv6_address_eui64(interface, s_vlan_id, prefix))

    def delete_vif_s_ipv6_address_eui64(self, interface: str, s_vlan_id: str, prefix: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ipv6 address eui64 <prefix>`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_ipv6_address_eui64(interface, s_vlan_id, prefix))

    def set_vif_s_ipv6_address_interface_identifier(self, interface: str, s_vlan_id: str, identifier: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> ipv6 address interface-identifier <identifier>`` on the interface."""
        return self.add_set(self._versioned_path("ipv6 address interface-identifier", "get_vif_s_ipv6_address_interface_identifier", interface, s_vlan_id, identifier))

    def delete_vif_s_ipv6_address_interface_identifier(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ipv6 address interface-identifier`` on the interface."""
        return self.add_delete(self._versioned_path("ipv6 address interface-identifier", "get_vif_s_ipv6_address_interface_identifier_path", interface, s_vlan_id))

    def set_vif_s_ipv6_address_no_default_link_local(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> ipv6 address no-default-link-local`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_ipv6_address_no_default_link_local(interface, s_vlan_id))

    def delete_vif_s_ipv6_address_no_default_link_local(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ipv6 address no-default-link-local`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_ipv6_address_no_default_link_local(interface, s_vlan_id))

    def set_vif_s_ipv6_adjust_mss(self, interface: str, s_vlan_id: str, mss: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> ipv6 adjust-mss <mss>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_ipv6_adjust_mss(interface, s_vlan_id, mss))

    def delete_vif_s_ipv6_adjust_mss(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ipv6 adjust-mss`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_ipv6_adjust_mss_path(interface, s_vlan_id))

    def set_vif_s_ipv6_base_reachable_time(self, interface: str, s_vlan_id: str, seconds: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> ipv6 base-reachable-time <seconds>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_ipv6_base_reachable_time(interface, s_vlan_id, seconds))

    def delete_vif_s_ipv6_base_reachable_time(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ipv6 base-reachable-time`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_ipv6_base_reachable_time_path(interface, s_vlan_id))

    def set_vif_s_ipv6_disable_forwarding(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> ipv6 disable-forwarding`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_ipv6_disable_forwarding(interface, s_vlan_id))

    def delete_vif_s_ipv6_disable_forwarding(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ipv6 disable-forwarding`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_ipv6_disable_forwarding(interface, s_vlan_id))

    def set_vif_s_ipv6_dup_addr_detect_transmits(self, interface: str, s_vlan_id: str, count: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> ipv6 dup-addr-detect-transmits <count>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_ipv6_dup_addr_detect_transmits(interface, s_vlan_id, count))

    def delete_vif_s_ipv6_dup_addr_detect_transmits(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ipv6 dup-addr-detect-transmits`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_ipv6_dup_addr_detect_transmits_path(interface, s_vlan_id))

    def set_vif_s_ipv6_source_validation(self, interface: str, s_vlan_id: str, mode: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> ipv6 source-validation <mode>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_ipv6_source_validation(interface, s_vlan_id, mode))

    def delete_vif_s_ipv6_source_validation(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> ipv6 source-validation`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_ipv6_source_validation_path(interface, s_vlan_id))

    def set_vif_s_protocol(self, interface: str, s_vlan_id: str, protocol: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> protocol <protocol>`` on the interface."""
        return self.add_set(self._mapper().get_vif_s_protocol(interface, s_vlan_id, protocol))

    def delete_vif_s_protocol(self, interface: str, s_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> protocol`` on the interface."""
        return self.add_delete(self._mapper().get_vif_s_protocol_path(interface, s_vlan_id))

    # ========================================================================
    # VIF-C (QinQ customer VLAN)
    # ========================================================================

    def set_vif_c(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id>`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_address(self, interface: str, s_vlan_id: str, c_vlan_id: str, address: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> address <address>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_address(interface, s_vlan_id, c_vlan_id, address))

    def delete_vif_c_address(self, interface: str, s_vlan_id: str, c_vlan_id: str, address: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> address <address>`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_address(interface, s_vlan_id, c_vlan_id, address))

    def set_vif_c_description(self, interface: str, s_vlan_id: str, c_vlan_id: str, description: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> description <description>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_description(interface, s_vlan_id, c_vlan_id, description))

    def delete_vif_c_description(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> description`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_description_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_mtu(self, interface: str, s_vlan_id: str, c_vlan_id: str, mtu: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> mtu <mtu>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_mtu(interface, s_vlan_id, c_vlan_id, mtu))

    def delete_vif_c_mtu(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> mtu`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_mtu_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_mac(self, interface: str, s_vlan_id: str, c_vlan_id: str, mac: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> mac <mac>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_mac(interface, s_vlan_id, c_vlan_id, mac))

    def delete_vif_c_mac(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> mac`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_mac_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_vrf(self, interface: str, s_vlan_id: str, c_vlan_id: str, vrf: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> vrf <vrf>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_vrf(interface, s_vlan_id, c_vlan_id, vrf))

    def delete_vif_c_vrf(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> vrf`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_vrf_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_disable(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> disable`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_disable(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_disable(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> disable`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_disable(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_disable_link_detect(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> disable-link-detect`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_disable_link_detect(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_disable_link_detect(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> disable-link-detect`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_disable_link_detect(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_redirect(self, interface: str, s_vlan_id: str, c_vlan_id: str, target: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> redirect <target>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_redirect(interface, s_vlan_id, c_vlan_id, target))

    def delete_vif_c_redirect(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> redirect`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_redirect_path(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_mirror(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> mirror`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_mirror_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_mirror_ingress(self, interface: str, s_vlan_id: str, c_vlan_id: str, target: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> mirror ingress <target>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_mirror_ingress(interface, s_vlan_id, c_vlan_id, target))

    def delete_vif_c_mirror_ingress(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> mirror ingress`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_mirror_ingress_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_mirror_egress(self, interface: str, s_vlan_id: str, c_vlan_id: str, target: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> mirror egress <target>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_mirror_egress(interface, s_vlan_id, c_vlan_id, target))

    def delete_vif_c_mirror_egress(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> mirror egress`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_mirror_egress_path(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcp_options(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcp-options`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcp_options_client_id(self, interface: str, s_vlan_id: str, c_vlan_id: str, client_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcp-options client-id <client_id>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_dhcp_options_client_id(interface, s_vlan_id, c_vlan_id, client_id))

    def delete_vif_c_dhcp_options_client_id(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcp-options client-id`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_client_id_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcp_options_default_route_distance(self, interface: str, s_vlan_id: str, c_vlan_id: str, distance: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcp-options default-route-distance <distance>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_dhcp_options_default_route_distance(interface, s_vlan_id, c_vlan_id, distance))

    def delete_vif_c_dhcp_options_default_route_distance(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcp-options default-route-distance`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_default_route_distance_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcp_options_host_name(self, interface: str, s_vlan_id: str, c_vlan_id: str, host_name: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcp-options host-name <host_name>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_dhcp_options_host_name(interface, s_vlan_id, c_vlan_id, host_name))

    def delete_vif_c_dhcp_options_host_name(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcp-options host-name`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_host_name_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcp_options_mtu(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcp-options mtu`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_dhcp_options_mtu(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcp_options_mtu(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcp-options mtu`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_mtu(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcp_options_no_default_route(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcp-options no-default-route`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_dhcp_options_no_default_route(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcp_options_no_default_route(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcp-options no-default-route`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_no_default_route(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcp_options_reject(self, interface: str, s_vlan_id: str, c_vlan_id: str, address: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcp-options reject <address>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_dhcp_options_reject(interface, s_vlan_id, c_vlan_id, address))

    def delete_vif_c_dhcp_options_reject(self, interface: str, s_vlan_id: str, c_vlan_id: str, address: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcp-options reject <address>`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_reject(interface, s_vlan_id, c_vlan_id, address))

    def set_vif_c_dhcp_options_user_class(self, interface: str, s_vlan_id: str, c_vlan_id: str, user_class: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcp-options user-class <user_class>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_dhcp_options_user_class(interface, s_vlan_id, c_vlan_id, user_class))

    def delete_vif_c_dhcp_options_user_class(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcp-options user-class`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_user_class_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcp_options_vendor_class_id(self, interface: str, s_vlan_id: str, c_vlan_id: str, vendor_class_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcp-options vendor-class-id <vendor_class_id>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_dhcp_options_vendor_class_id(interface, s_vlan_id, c_vlan_id, vendor_class_id))

    def delete_vif_c_dhcp_options_vendor_class_id(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcp-options vendor-class-id`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_vendor_class_id_path(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcpv6_options(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcpv6_options_duid(self, interface: str, s_vlan_id: str, c_vlan_id: str, duid: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options duid <duid>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_duid(interface, s_vlan_id, c_vlan_id, duid))

    def delete_vif_c_dhcpv6_options_duid(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options duid`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_duid_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcpv6_options_no_release(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options no-release`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_no_release(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcpv6_options_no_release(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options no-release`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_no_release(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcpv6_options_no_request_dns(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options no-request-dns`` on the interface."""
        return self.add_set(self._versioned_path("dhcpv6-options no-request-dns", "get_vif_c_dhcpv6_options_no_request_dns", interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcpv6_options_no_request_dns(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options no-request-dns`` on the interface."""
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-dns", "get_vif_c_dhcpv6_options_no_request_dns", interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcpv6_options_no_request_domain_name(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options no-request-domain-name`` on the interface."""
        return self.add_set(self._versioned_path("dhcpv6-options no-request-domain-name", "get_vif_c_dhcpv6_options_no_request_domain_name", interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcpv6_options_no_request_domain_name(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options no-request-domain-name`` on the interface."""
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-domain-name", "get_vif_c_dhcpv6_options_no_request_domain_name", interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcpv6_options_parameters_only(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options parameters-only`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_parameters_only(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcpv6_options_parameters_only(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options parameters-only`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_parameters_only(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcpv6_options_rapid_commit(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options rapid-commit`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_rapid_commit(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcpv6_options_rapid_commit(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options rapid-commit`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_rapid_commit(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcpv6_options_temporary(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options temporary`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_temporary(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcpv6_options_temporary(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options temporary`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_temporary(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcpv6_options_pd(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options pd <pd_id>`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_pd(interface, s_vlan_id, c_vlan_id, pd_id))

    def set_vif_c_dhcpv6_options_pd_length(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, length: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options pd <pd_id> length <length>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_pd_length(interface, s_vlan_id, c_vlan_id, pd_id, length))

    def delete_vif_c_dhcpv6_options_pd_length(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options pd <pd_id> length`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_pd_length_path(interface, s_vlan_id, c_vlan_id, pd_id))

    def set_vif_c_dhcpv6_options_pd_interface(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, pd_interface: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options pd <pd_id> interface <pd_interface>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_pd_interface(interface, s_vlan_id, c_vlan_id, pd_id, pd_interface))

    def delete_vif_c_dhcpv6_options_pd_interface(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, pd_interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options pd <pd_id> interface <pd_interface>`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_pd_interface(interface, s_vlan_id, c_vlan_id, pd_id, pd_interface))

    def set_vif_c_dhcpv6_options_pd_interface_address(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, pd_interface: str, address: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options pd <pd_id> interface <pd_interface> address <address>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_pd_interface_address(interface, s_vlan_id, c_vlan_id, pd_id, pd_interface, address))

    def delete_vif_c_dhcpv6_options_pd_interface_address(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, pd_interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options pd <pd_id> interface <pd_interface> address`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_pd_interface_address_path(interface, s_vlan_id, c_vlan_id, pd_id, pd_interface))

    def set_vif_c_dhcpv6_options_pd_interface_sla_id(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, pd_interface: str, sla_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options pd <pd_id> interface <pd_interface> sla-id <sla_id>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_pd_interface_sla_id(interface, s_vlan_id, c_vlan_id, pd_id, pd_interface, sla_id))

    def delete_vif_c_dhcpv6_options_pd_interface_sla_id(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, pd_interface: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> dhcpv6-options pd <pd_id> interface <pd_interface> sla-id`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_pd_interface_sla_id_path(interface, s_vlan_id, c_vlan_id, pd_id, pd_interface))

    def delete_vif_c_ip(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ip`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_ip_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_adjust_mss(self, interface: str, s_vlan_id: str, c_vlan_id: str, mss: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> ip adjust-mss <mss>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_ip_adjust_mss(interface, s_vlan_id, c_vlan_id, mss))

    def delete_vif_c_ip_adjust_mss(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ip adjust-mss`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_ip_adjust_mss_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_arp_cache_timeout(self, interface: str, s_vlan_id: str, c_vlan_id: str, timeout: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> ip arp-cache-timeout <timeout>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_ip_arp_cache_timeout(interface, s_vlan_id, c_vlan_id, timeout))

    def delete_vif_c_ip_arp_cache_timeout(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ip arp-cache-timeout`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_ip_arp_cache_timeout_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_disable_arp_filter(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> ip disable-arp-filter`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_ip_disable_arp_filter(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_disable_arp_filter(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ip disable-arp-filter`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_ip_disable_arp_filter(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_disable_forwarding(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> ip disable-forwarding`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_ip_disable_forwarding(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_disable_forwarding(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ip disable-forwarding`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_ip_disable_forwarding(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_enable_arp_accept(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> ip enable-arp-accept`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_ip_enable_arp_accept(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_enable_arp_accept(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ip enable-arp-accept`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_ip_enable_arp_accept(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_enable_arp_announce(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> ip enable-arp-announce`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_ip_enable_arp_announce(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_enable_arp_announce(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ip enable-arp-announce`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_ip_enable_arp_announce(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_enable_arp_ignore(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> ip enable-arp-ignore`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_ip_enable_arp_ignore(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_enable_arp_ignore(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ip enable-arp-ignore`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_ip_enable_arp_ignore(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_enable_directed_broadcast(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> ip enable-directed-broadcast`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_ip_enable_directed_broadcast(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_enable_directed_broadcast(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ip enable-directed-broadcast`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_ip_enable_directed_broadcast(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_enable_proxy_arp(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> ip enable-proxy-arp`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_ip_enable_proxy_arp(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_enable_proxy_arp(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ip enable-proxy-arp`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_ip_enable_proxy_arp(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_proxy_arp_pvlan(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> ip proxy-arp-pvlan`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_ip_proxy_arp_pvlan(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_proxy_arp_pvlan(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ip proxy-arp-pvlan`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_ip_proxy_arp_pvlan(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_source_validation(self, interface: str, s_vlan_id: str, c_vlan_id: str, mode: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> ip source-validation <mode>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_ip_source_validation(interface, s_vlan_id, c_vlan_id, mode))

    def delete_vif_c_ip_source_validation(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ip source-validation`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_ip_source_validation_path(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ipv6(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ipv6`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_ipv6_path(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ipv6_address(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ipv6 address`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_ipv6_address_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_accept_dad(self, interface: str, s_vlan_id: str, c_vlan_id: str, count: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> ipv6 accept-dad <count>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_ipv6_accept_dad(interface, s_vlan_id, c_vlan_id, count))

    def delete_vif_c_ipv6_accept_dad(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ipv6 accept-dad`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_ipv6_accept_dad_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_address_autoconf(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> ipv6 address autoconf`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_ipv6_address_autoconf(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ipv6_address_autoconf(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ipv6 address autoconf`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_ipv6_address_autoconf(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_address_eui64(self, interface: str, s_vlan_id: str, c_vlan_id: str, prefix: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> ipv6 address eui64 <prefix>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_ipv6_address_eui64(interface, s_vlan_id, c_vlan_id, prefix))

    def delete_vif_c_ipv6_address_eui64(self, interface: str, s_vlan_id: str, c_vlan_id: str, prefix: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ipv6 address eui64 <prefix>`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_ipv6_address_eui64(interface, s_vlan_id, c_vlan_id, prefix))

    def set_vif_c_ipv6_address_interface_identifier(self, interface: str, s_vlan_id: str, c_vlan_id: str, identifier: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> ipv6 address interface-identifier <identifier>`` on the interface."""
        return self.add_set(self._versioned_path("ipv6 address interface-identifier", "get_vif_c_ipv6_address_interface_identifier", interface, s_vlan_id, c_vlan_id, identifier))

    def delete_vif_c_ipv6_address_interface_identifier(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ipv6 address interface-identifier`` on the interface."""
        return self.add_delete(self._versioned_path("ipv6 address interface-identifier", "get_vif_c_ipv6_address_interface_identifier_path", interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_address_no_default_link_local(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> ipv6 address no-default-link-local`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_ipv6_address_no_default_link_local(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ipv6_address_no_default_link_local(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ipv6 address no-default-link-local`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_ipv6_address_no_default_link_local(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_adjust_mss(self, interface: str, s_vlan_id: str, c_vlan_id: str, mss: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> ipv6 adjust-mss <mss>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_ipv6_adjust_mss(interface, s_vlan_id, c_vlan_id, mss))

    def delete_vif_c_ipv6_adjust_mss(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ipv6 adjust-mss`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_ipv6_adjust_mss_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_base_reachable_time(self, interface: str, s_vlan_id: str, c_vlan_id: str, seconds: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> ipv6 base-reachable-time <seconds>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_ipv6_base_reachable_time(interface, s_vlan_id, c_vlan_id, seconds))

    def delete_vif_c_ipv6_base_reachable_time(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ipv6 base-reachable-time`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_ipv6_base_reachable_time_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_disable_forwarding(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> ipv6 disable-forwarding`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_ipv6_disable_forwarding(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ipv6_disable_forwarding(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ipv6 disable-forwarding`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_ipv6_disable_forwarding(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_dup_addr_detect_transmits(self, interface: str, s_vlan_id: str, c_vlan_id: str, count: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> ipv6 dup-addr-detect-transmits <count>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_ipv6_dup_addr_detect_transmits(interface, s_vlan_id, c_vlan_id, count))

    def delete_vif_c_ipv6_dup_addr_detect_transmits(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ipv6 dup-addr-detect-transmits`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_ipv6_dup_addr_detect_transmits_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_source_validation(self, interface: str, s_vlan_id: str, c_vlan_id: str, mode: str) -> "WirelessInterfaceBatchBuilder":
        """Set ``vif-s <s_vlan_id> vif-c <c_vlan_id> ipv6 source-validation <mode>`` on the interface."""
        return self.add_set(self._mapper().get_vif_c_ipv6_source_validation(interface, s_vlan_id, c_vlan_id, mode))

    def delete_vif_c_ipv6_source_validation(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "WirelessInterfaceBatchBuilder":
        """Delete ``vif-s <s_vlan_id> vif-c <c_vlan_id> ipv6 source-validation`` on the interface."""
        return self.add_delete(self._mapper().get_vif_c_ipv6_source_validation_path(interface, s_vlan_id, c_vlan_id))
