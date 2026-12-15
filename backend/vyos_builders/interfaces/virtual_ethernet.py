"""
Virtual-Ethernet (veth pair) Interface Batch Builder

One op per lab leaf of ``interfaces virtual-ethernet <vethN>`` and of every
``vif``, ``vif-s`` and ``vif-s <s> vif-c`` below it, plus the section deletes
the screen uses when it empties a container. Every leaf pseudo-ethernet and
ethernet also have at that level uses their op name and signature. Ops for
leaves only some versions have go through ``_versioned_path``, which raises
``ValueError`` when the device lacks the node (the batch router turns that
into a 400).

A veth pair commits only when both ends are set in one commit, each naming
the other, and is removed only when both ends are deleted in one commit. The
batch route carries one ``interface``, so ``set_peer_interface`` and
``delete_peer_interface`` write the other end. There is no bare
``set_interface``: the device refuses an interface without ``peer-name``.
"""

import re
from typing import Any, Dict, List, cast

from vyos_builders.base import BatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.virtual_ethernet import (
    VIRTUAL_ETHERNET_NAME_PATTERN,
    VirtualEthernetInterfaceMapper,
)


class VirtualEthernetInterfaceBuilderMixin(BatchBuilder):
    """Batch builder for virtual-ethernet interface operations."""

    _INTERNAL_BUILDER_METHODS = frozenset({
        "add_set", "add_delete", "add_multiple_sets", "clear",
        "get_operations", "operation_count", "is_empty", "get_capabilities",
    })

    def __init__(self, version: str):
        super().__init__(version)
        self.interface_mapper_key = "interface_virtual_ethernet"
        self.mappers = {
            self.interface_mapper_key: CommandMapperRegistry.get_mapper(self.interface_mapper_key, version)
        }

    # ========================================================================
    # Core
    # ========================================================================

    def add_multiple_sets(self, paths: List[List[str]]) -> "VirtualEthernetInterfaceBuilderMixin":
        for path in paths:
            self.add_set(path)
        return self

    def clear(self) -> None:
        self._operations = []

    def operation_count(self) -> int:
        return len(self._operations)

    def _mapper(self) -> VirtualEthernetInterfaceMapper:
        return cast(VirtualEthernetInterfaceMapper, self.mappers[self.interface_mapper_key])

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
                "netns": {
                    "supported": "netns" in nodes,
                    "description": "Network namespace of the interface",
                },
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
                    "description": "IPv6 SLAAC interface identifier on a vif, vif-s or vif-c",
                },
            },
            "values": {
                "source_validation": mapper.source_validation_values(),
                "accept_dad": mapper.accept_dad_values(),
                "address_keywords": mapper.address_keywords(),
                "adjust_mss_keywords": mapper.adjust_mss_keywords(),
                "vif_s_protocol": mapper.vif_s_protocol_values(),
            },
            "ranges": mapper.ranges(),
        }

    # ========================================================================
    # Interface
    # ========================================================================

    def delete_interface(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete the interface."""
        return self.add_delete(self._mapper().get_interface(interface))

    def set_interface_address(self, interface: str, address: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``address <address>`` on the interface."""
        return self.add_set(self._mapper().get_address(interface, address))

    def delete_interface_address(self, interface: str, address: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``address <address>`` on the interface."""
        return self.add_delete(self._mapper().get_address(interface, address))

    def set_interface_description(self, interface: str, description: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``description <description>`` on the interface."""
        return self.add_set(self._mapper().get_description(interface, description))

    def delete_interface_description(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``description`` on the interface."""
        return self.add_delete(self._mapper().get_description_path(interface))

    def set_interface_mtu(self, interface: str, mtu: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``mtu <mtu>`` on the interface."""
        return self.add_set(self._mapper().get_mtu(interface, mtu))

    def delete_interface_mtu(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``mtu`` on the interface."""
        return self.add_delete(self._mapper().get_mtu_path(interface))

    def set_interface_vrf(self, interface: str, vrf: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``vrf <vrf>`` on the interface."""
        return self.add_set(self._mapper().get_vrf(interface, vrf))

    def delete_interface_vrf(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``vrf`` on the interface."""
        return self.add_delete(self._mapper().get_vrf_path(interface))

    def set_interface_disable(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``disable`` on the interface."""
        return self.add_set(self._mapper().get_disable(interface))

    def delete_interface_disable(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``disable`` on the interface."""
        return self.add_delete(self._mapper().get_disable(interface))

    def delete_dhcp_options(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_path(interface))

    def set_dhcp_options_client_id(self, interface: str, client_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options client-id <client_id>`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_client_id(interface, client_id))

    def delete_dhcp_options_client_id(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options client-id`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_client_id_path(interface))

    def set_dhcp_options_default_route_distance(self, interface: str, distance: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options default-route-distance <distance>`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_default_route_distance(interface, distance))

    def delete_dhcp_options_default_route_distance(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options default-route-distance`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_default_route_distance_path(interface))

    def set_dhcp_options_host_name(self, interface: str, host_name: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options host-name <host_name>`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_host_name(interface, host_name))

    def delete_dhcp_options_host_name(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options host-name`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_host_name_path(interface))

    def set_dhcp_options_mtu(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options mtu`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_mtu(interface))

    def delete_dhcp_options_mtu(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options mtu`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_mtu(interface))

    def set_dhcp_options_no_default_route(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options no-default-route`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_no_default_route(interface))

    def delete_dhcp_options_no_default_route(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options no-default-route`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_no_default_route(interface))

    def set_dhcp_options_reject(self, interface: str, address: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options reject <address>`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_reject(interface, address))

    def delete_dhcp_options_reject(self, interface: str, address: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options reject <address>`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_reject(interface, address))

    def set_dhcp_options_user_class(self, interface: str, user_class: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options user-class <user_class>`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_user_class(interface, user_class))

    def delete_dhcp_options_user_class(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options user-class`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_user_class_path(interface))

    def set_dhcp_options_vendor_class_id(self, interface: str, vendor_class_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options vendor-class-id <vendor_class_id>`` on the interface."""
        return self.add_set(self._mapper().get_dhcp_options_vendor_class_id(interface, vendor_class_id))

    def delete_dhcp_options_vendor_class_id(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options vendor-class-id`` on the interface."""
        return self.add_delete(self._mapper().get_dhcp_options_vendor_class_id_path(interface))

    def delete_dhcpv6_options(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_path(interface))

    def set_dhcpv6_options_duid(self, interface: str, duid: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options duid <duid>`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_duid(interface, duid))

    def delete_dhcpv6_options_duid(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options duid`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_duid_path(interface))

    def set_dhcpv6_options_no_release(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options no-release`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_no_release(interface))

    def delete_dhcpv6_options_no_release(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options no-release`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_no_release(interface))

    def set_dhcpv6_options_no_request_dns(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options no-request-dns`` on the interface."""
        return self.add_set(self._versioned_path("dhcpv6-options no-request-dns", "get_dhcpv6_options_no_request_dns", interface))

    def delete_dhcpv6_options_no_request_dns(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options no-request-dns`` on the interface."""
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-dns", "get_dhcpv6_options_no_request_dns", interface))

    def set_dhcpv6_options_no_request_domain_name(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options no-request-domain-name`` on the interface."""
        return self.add_set(self._versioned_path("dhcpv6-options no-request-domain-name", "get_dhcpv6_options_no_request_domain_name", interface))

    def delete_dhcpv6_options_no_request_domain_name(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options no-request-domain-name`` on the interface."""
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-domain-name", "get_dhcpv6_options_no_request_domain_name", interface))

    def set_dhcpv6_options_parameters_only(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options parameters-only`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_parameters_only(interface))

    def delete_dhcpv6_options_parameters_only(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options parameters-only`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_parameters_only(interface))

    def set_dhcpv6_options_rapid_commit(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options rapid-commit`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_rapid_commit(interface))

    def delete_dhcpv6_options_rapid_commit(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options rapid-commit`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_rapid_commit(interface))

    def set_dhcpv6_options_temporary(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options temporary`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_temporary(interface))

    def delete_dhcpv6_options_temporary(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options temporary`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_temporary(interface))

    def set_dhcpv6_options_pd(self, interface: str, pd_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options pd <pd_id>`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_pd(interface, pd_id))

    def delete_dhcpv6_options_pd(self, interface: str, pd_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options pd <pd_id>`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_pd(interface, pd_id))

    def set_dhcpv6_options_pd_length(self, interface: str, pd_id: str, length: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options pd <pd_id> length <length>`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_pd_length(interface, pd_id, length))

    def delete_dhcpv6_options_pd_length(self, interface: str, pd_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options pd <pd_id> length`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_pd_length_path(interface, pd_id))

    def set_dhcpv6_options_pd_interface(self, interface: str, pd_id: str, pd_interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options pd <pd_id> interface <pd_interface>`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_pd_interface(interface, pd_id, pd_interface))

    def delete_dhcpv6_options_pd_interface(self, interface: str, pd_id: str, pd_interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options pd <pd_id> interface <pd_interface>`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_pd_interface(interface, pd_id, pd_interface))

    def set_dhcpv6_options_pd_interface_address(self, interface: str, pd_id: str, pd_interface: str, address: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options pd <pd_id> interface <pd_interface> address <address>`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_pd_interface_address(interface, pd_id, pd_interface, address))

    def delete_dhcpv6_options_pd_interface_address(self, interface: str, pd_id: str, pd_interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options pd <pd_id> interface <pd_interface> address`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_pd_interface_address_path(interface, pd_id, pd_interface))

    def set_dhcpv6_options_pd_interface_sla_id(self, interface: str, pd_id: str, pd_interface: str, sla_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options pd <pd_id> interface <pd_interface> sla-id <sla_id>`` on the interface."""
        return self.add_set(self._mapper().get_dhcpv6_options_pd_interface_sla_id(interface, pd_id, pd_interface, sla_id))

    def delete_dhcpv6_options_pd_interface_sla_id(self, interface: str, pd_id: str, pd_interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options pd <pd_id> interface <pd_interface> sla-id`` on the interface."""
        return self.add_delete(self._mapper().get_dhcpv6_options_pd_interface_sla_id_path(interface, pd_id, pd_interface))

    def _checked_peer(self, interface: str, peer: str) -> str:
        """The peer end's name; ValueError unless it is another vethN.

        ``peer`` becomes a tag name on the two ops that write the other end of
        the pair, and the batch route checks only ``interface``.
        """
        if not re.fullmatch(VIRTUAL_ETHERNET_NAME_PATTERN, peer):
            raise ValueError("virtual-ethernet peer-name must be a vethN interface name")
        if peer == interface:
            raise ValueError("virtual-ethernet peer-name cannot be the interface itself")
        return peer

    def set_peer_name(self, interface: str, peer: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``peer-name <peer>`` on the interface."""
        return self.add_set(self._mapper().get_peer_name(interface, self._checked_peer(interface, peer)))

    def delete_peer_name(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``peer-name`` on the interface."""
        return self.add_delete(self._mapper().get_peer_name_path(interface))

    def set_peer_interface(self, interface: str, peer: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``peer-name <interface>`` on the peer end (a pair commits only with both ends naming each other)."""
        return self.add_set(self._mapper().get_peer_name(self._checked_peer(interface, peer), interface))

    def delete_peer_interface(self, interface: str, peer: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete the peer end (one end of a pair cannot be deleted alone)."""
        return self.add_delete(self._mapper().get_interface(self._checked_peer(interface, peer)))

    def set_netns(self, interface: str, netns: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``netns <netns>`` on the interface."""
        return self.add_set(self._versioned_path("netns", "get_netns", interface, netns))

    def delete_netns(self, interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``netns`` on the interface."""
        return self.add_delete(self._versioned_path("netns", "get_netns_path", interface))

    # ========================================================================
    # VIF (802.1q VLAN)
    # ========================================================================

    def set_vif(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Create a vif."""
        return self.add_set(self._mapper().get_vif(interface, vlan_id))

    def delete_vif(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete a vif."""
        return self.add_delete(self._mapper().get_vif(interface, vlan_id))

    def set_vif_address(self, interface: str, vlan_id: str, address: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``address <address>`` on a vif."""
        return self.add_set(self._mapper().get_vif_address(interface, vlan_id, address))

    def delete_vif_address(self, interface: str, vlan_id: str, address: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``address <address>`` on a vif."""
        return self.add_delete(self._mapper().get_vif_address(interface, vlan_id, address))

    def set_vif_description(self, interface: str, vlan_id: str, description: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``description <description>`` on a vif."""
        return self.add_set(self._mapper().get_vif_description(interface, vlan_id, description))

    def delete_vif_description(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``description`` on a vif."""
        return self.add_delete(self._mapper().get_vif_description_path(interface, vlan_id))

    def set_vif_mtu(self, interface: str, vlan_id: str, mtu: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``mtu <mtu>`` on a vif."""
        return self.add_set(self._mapper().get_vif_mtu(interface, vlan_id, mtu))

    def delete_vif_mtu(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``mtu`` on a vif."""
        return self.add_delete(self._mapper().get_vif_mtu_path(interface, vlan_id))

    def set_vif_mac(self, interface: str, vlan_id: str, mac: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``mac <mac>`` on a vif."""
        return self.add_set(self._mapper().get_vif_mac(interface, vlan_id, mac))

    def delete_vif_mac(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``mac`` on a vif."""
        return self.add_delete(self._mapper().get_vif_mac_path(interface, vlan_id))

    def set_vif_vrf(self, interface: str, vlan_id: str, vrf: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``vrf <vrf>`` on a vif."""
        return self.add_set(self._mapper().get_vif_vrf(interface, vlan_id, vrf))

    def delete_vif_vrf(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``vrf`` on a vif."""
        return self.add_delete(self._mapper().get_vif_vrf_path(interface, vlan_id))

    def set_vif_disable(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``disable`` on a vif."""
        return self.add_set(self._mapper().get_vif_disable(interface, vlan_id))

    def delete_vif_disable(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``disable`` on a vif."""
        return self.add_delete(self._mapper().get_vif_disable(interface, vlan_id))

    def set_vif_disable_link_detect(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``disable-link-detect`` on a vif."""
        return self.add_set(self._mapper().get_vif_disable_link_detect(interface, vlan_id))

    def delete_vif_disable_link_detect(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``disable-link-detect`` on a vif."""
        return self.add_delete(self._mapper().get_vif_disable_link_detect(interface, vlan_id))

    def set_vif_redirect(self, interface: str, vlan_id: str, target: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``redirect <target>`` on a vif."""
        return self.add_set(self._mapper().get_vif_redirect(interface, vlan_id, target))

    def delete_vif_redirect(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``redirect`` on a vif."""
        return self.add_delete(self._mapper().get_vif_redirect_path(interface, vlan_id))

    def delete_vif_mirror(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``mirror`` on a vif."""
        return self.add_delete(self._mapper().get_vif_mirror_path(interface, vlan_id))

    def set_vif_mirror_ingress(self, interface: str, vlan_id: str, target: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``mirror ingress <target>`` on a vif."""
        return self.add_set(self._mapper().get_vif_mirror_ingress(interface, vlan_id, target))

    def delete_vif_mirror_ingress(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``mirror ingress`` on a vif."""
        return self.add_delete(self._mapper().get_vif_mirror_ingress_path(interface, vlan_id))

    def set_vif_mirror_egress(self, interface: str, vlan_id: str, target: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``mirror egress <target>`` on a vif."""
        return self.add_set(self._mapper().get_vif_mirror_egress(interface, vlan_id, target))

    def delete_vif_mirror_egress(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``mirror egress`` on a vif."""
        return self.add_delete(self._mapper().get_vif_mirror_egress_path(interface, vlan_id))

    def delete_vif_dhcp_options(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options`` on a vif."""
        return self.add_delete(self._mapper().get_vif_dhcp_options_path(interface, vlan_id))

    def set_vif_dhcp_options_client_id(self, interface: str, vlan_id: str, client_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options client-id <client_id>`` on a vif."""
        return self.add_set(self._mapper().get_vif_dhcp_options_client_id(interface, vlan_id, client_id))

    def delete_vif_dhcp_options_client_id(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options client-id`` on a vif."""
        return self.add_delete(self._mapper().get_vif_dhcp_options_client_id_path(interface, vlan_id))

    def set_vif_dhcp_options_default_route_distance(self, interface: str, vlan_id: str, distance: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options default-route-distance <distance>`` on a vif."""
        return self.add_set(self._mapper().get_vif_dhcp_options_default_route_distance(interface, vlan_id, distance))

    def delete_vif_dhcp_options_default_route_distance(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options default-route-distance`` on a vif."""
        return self.add_delete(self._mapper().get_vif_dhcp_options_default_route_distance_path(interface, vlan_id))

    def set_vif_dhcp_options_host_name(self, interface: str, vlan_id: str, host_name: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options host-name <host_name>`` on a vif."""
        return self.add_set(self._mapper().get_vif_dhcp_options_host_name(interface, vlan_id, host_name))

    def delete_vif_dhcp_options_host_name(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options host-name`` on a vif."""
        return self.add_delete(self._mapper().get_vif_dhcp_options_host_name_path(interface, vlan_id))

    def set_vif_dhcp_options_mtu(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options mtu`` on a vif."""
        return self.add_set(self._mapper().get_vif_dhcp_options_mtu(interface, vlan_id))

    def delete_vif_dhcp_options_mtu(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options mtu`` on a vif."""
        return self.add_delete(self._mapper().get_vif_dhcp_options_mtu(interface, vlan_id))

    def set_vif_dhcp_options_no_default_route(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options no-default-route`` on a vif."""
        return self.add_set(self._mapper().get_vif_dhcp_options_no_default_route(interface, vlan_id))

    def delete_vif_dhcp_options_no_default_route(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options no-default-route`` on a vif."""
        return self.add_delete(self._mapper().get_vif_dhcp_options_no_default_route(interface, vlan_id))

    def set_vif_dhcp_options_reject(self, interface: str, vlan_id: str, address: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options reject <address>`` on a vif."""
        return self.add_set(self._mapper().get_vif_dhcp_options_reject(interface, vlan_id, address))

    def delete_vif_dhcp_options_reject(self, interface: str, vlan_id: str, address: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options reject <address>`` on a vif."""
        return self.add_delete(self._mapper().get_vif_dhcp_options_reject(interface, vlan_id, address))

    def set_vif_dhcp_options_user_class(self, interface: str, vlan_id: str, user_class: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options user-class <user_class>`` on a vif."""
        return self.add_set(self._mapper().get_vif_dhcp_options_user_class(interface, vlan_id, user_class))

    def delete_vif_dhcp_options_user_class(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options user-class`` on a vif."""
        return self.add_delete(self._mapper().get_vif_dhcp_options_user_class_path(interface, vlan_id))

    def set_vif_dhcp_options_vendor_class_id(self, interface: str, vlan_id: str, vendor_class_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options vendor-class-id <vendor_class_id>`` on a vif."""
        return self.add_set(self._mapper().get_vif_dhcp_options_vendor_class_id(interface, vlan_id, vendor_class_id))

    def delete_vif_dhcp_options_vendor_class_id(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options vendor-class-id`` on a vif."""
        return self.add_delete(self._mapper().get_vif_dhcp_options_vendor_class_id_path(interface, vlan_id))

    def delete_vif_dhcpv6_options(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options`` on a vif."""
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_path(interface, vlan_id))

    def set_vif_dhcpv6_options_duid(self, interface: str, vlan_id: str, duid: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options duid <duid>`` on a vif."""
        return self.add_set(self._mapper().get_vif_dhcpv6_options_duid(interface, vlan_id, duid))

    def delete_vif_dhcpv6_options_duid(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options duid`` on a vif."""
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_duid_path(interface, vlan_id))

    def set_vif_dhcpv6_options_no_release(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options no-release`` on a vif."""
        return self.add_set(self._mapper().get_vif_dhcpv6_options_no_release(interface, vlan_id))

    def delete_vif_dhcpv6_options_no_release(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options no-release`` on a vif."""
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_no_release(interface, vlan_id))

    def set_vif_dhcpv6_options_no_request_dns(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options no-request-dns`` on a vif."""
        return self.add_set(self._versioned_path("dhcpv6-options no-request-dns", "get_vif_dhcpv6_options_no_request_dns", interface, vlan_id))

    def delete_vif_dhcpv6_options_no_request_dns(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options no-request-dns`` on a vif."""
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-dns", "get_vif_dhcpv6_options_no_request_dns", interface, vlan_id))

    def set_vif_dhcpv6_options_no_request_domain_name(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options no-request-domain-name`` on a vif."""
        return self.add_set(self._versioned_path("dhcpv6-options no-request-domain-name", "get_vif_dhcpv6_options_no_request_domain_name", interface, vlan_id))

    def delete_vif_dhcpv6_options_no_request_domain_name(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options no-request-domain-name`` on a vif."""
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-domain-name", "get_vif_dhcpv6_options_no_request_domain_name", interface, vlan_id))

    def set_vif_dhcpv6_options_parameters_only(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options parameters-only`` on a vif."""
        return self.add_set(self._mapper().get_vif_dhcpv6_options_parameters_only(interface, vlan_id))

    def delete_vif_dhcpv6_options_parameters_only(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options parameters-only`` on a vif."""
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_parameters_only(interface, vlan_id))

    def set_vif_dhcpv6_options_rapid_commit(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options rapid-commit`` on a vif."""
        return self.add_set(self._mapper().get_vif_dhcpv6_options_rapid_commit(interface, vlan_id))

    def delete_vif_dhcpv6_options_rapid_commit(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options rapid-commit`` on a vif."""
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_rapid_commit(interface, vlan_id))

    def set_vif_dhcpv6_options_temporary(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options temporary`` on a vif."""
        return self.add_set(self._mapper().get_vif_dhcpv6_options_temporary(interface, vlan_id))

    def delete_vif_dhcpv6_options_temporary(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options temporary`` on a vif."""
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_temporary(interface, vlan_id))

    def set_vif_dhcpv6_options_pd(self, interface: str, vlan_id: str, pd_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options pd <pd_id>`` on a vif."""
        return self.add_set(self._mapper().get_vif_dhcpv6_options_pd(interface, vlan_id, pd_id))

    def delete_vif_dhcpv6_options_pd(self, interface: str, vlan_id: str, pd_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options pd <pd_id>`` on a vif."""
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_pd(interface, vlan_id, pd_id))

    def set_vif_dhcpv6_options_pd_length(self, interface: str, vlan_id: str, pd_id: str, length: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options pd <pd_id> length <length>`` on a vif."""
        return self.add_set(self._mapper().get_vif_dhcpv6_options_pd_length(interface, vlan_id, pd_id, length))

    def delete_vif_dhcpv6_options_pd_length(self, interface: str, vlan_id: str, pd_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options pd <pd_id> length`` on a vif."""
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_pd_length_path(interface, vlan_id, pd_id))

    def set_vif_dhcpv6_options_pd_interface(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options pd <pd_id> interface <pd_interface>`` on a vif."""
        return self.add_set(self._mapper().get_vif_dhcpv6_options_pd_interface(interface, vlan_id, pd_id, pd_interface))

    def delete_vif_dhcpv6_options_pd_interface(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options pd <pd_id> interface <pd_interface>`` on a vif."""
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_pd_interface(interface, vlan_id, pd_id, pd_interface))

    def set_vif_dhcpv6_options_pd_interface_address(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str, address: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options pd <pd_id> interface <pd_interface> address <address>`` on a vif."""
        return self.add_set(self._mapper().get_vif_dhcpv6_options_pd_interface_address(interface, vlan_id, pd_id, pd_interface, address))

    def delete_vif_dhcpv6_options_pd_interface_address(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options pd <pd_id> interface <pd_interface> address`` on a vif."""
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_pd_interface_address_path(interface, vlan_id, pd_id, pd_interface))

    def set_vif_dhcpv6_options_pd_interface_sla_id(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str, sla_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options pd <pd_id> interface <pd_interface> sla-id <sla_id>`` on a vif."""
        return self.add_set(self._mapper().get_vif_dhcpv6_options_pd_interface_sla_id(interface, vlan_id, pd_id, pd_interface, sla_id))

    def delete_vif_dhcpv6_options_pd_interface_sla_id(self, interface: str, vlan_id: str, pd_id: str, pd_interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options pd <pd_id> interface <pd_interface> sla-id`` on a vif."""
        return self.add_delete(self._mapper().get_vif_dhcpv6_options_pd_interface_sla_id_path(interface, vlan_id, pd_id, pd_interface))

    def delete_vif_ip(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ip_path(interface, vlan_id))

    def set_vif_ip_adjust_mss(self, interface: str, vlan_id: str, mss: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip adjust-mss <mss>`` on a vif."""
        return self.add_set(self._mapper().get_vif_ip_adjust_mss(interface, vlan_id, mss))

    def delete_vif_ip_adjust_mss(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip adjust-mss`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ip_adjust_mss_path(interface, vlan_id))

    def set_vif_ip_arp_cache_timeout(self, interface: str, vlan_id: str, timeout: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip arp-cache-timeout <timeout>`` on a vif."""
        return self.add_set(self._mapper().get_vif_ip_arp_cache_timeout(interface, vlan_id, timeout))

    def delete_vif_ip_arp_cache_timeout(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip arp-cache-timeout`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ip_arp_cache_timeout_path(interface, vlan_id))

    def set_vif_ip_disable_arp_filter(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip disable-arp-filter`` on a vif."""
        return self.add_set(self._mapper().get_vif_ip_disable_arp_filter(interface, vlan_id))

    def delete_vif_ip_disable_arp_filter(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip disable-arp-filter`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ip_disable_arp_filter(interface, vlan_id))

    def set_vif_ip_disable_forwarding(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip disable-forwarding`` on a vif."""
        return self.add_set(self._mapper().get_vif_ip_disable_forwarding(interface, vlan_id))

    def delete_vif_ip_disable_forwarding(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip disable-forwarding`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ip_disable_forwarding(interface, vlan_id))

    def set_vif_ip_enable_arp_accept(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip enable-arp-accept`` on a vif."""
        return self.add_set(self._mapper().get_vif_ip_enable_arp_accept(interface, vlan_id))

    def delete_vif_ip_enable_arp_accept(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip enable-arp-accept`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ip_enable_arp_accept(interface, vlan_id))

    def set_vif_ip_enable_arp_announce(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip enable-arp-announce`` on a vif."""
        return self.add_set(self._mapper().get_vif_ip_enable_arp_announce(interface, vlan_id))

    def delete_vif_ip_enable_arp_announce(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip enable-arp-announce`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ip_enable_arp_announce(interface, vlan_id))

    def set_vif_ip_enable_arp_ignore(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip enable-arp-ignore`` on a vif."""
        return self.add_set(self._mapper().get_vif_ip_enable_arp_ignore(interface, vlan_id))

    def delete_vif_ip_enable_arp_ignore(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip enable-arp-ignore`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ip_enable_arp_ignore(interface, vlan_id))

    def set_vif_ip_enable_directed_broadcast(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip enable-directed-broadcast`` on a vif."""
        return self.add_set(self._mapper().get_vif_ip_enable_directed_broadcast(interface, vlan_id))

    def delete_vif_ip_enable_directed_broadcast(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip enable-directed-broadcast`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ip_enable_directed_broadcast(interface, vlan_id))

    def set_vif_ip_enable_proxy_arp(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip enable-proxy-arp`` on a vif."""
        return self.add_set(self._mapper().get_vif_ip_enable_proxy_arp(interface, vlan_id))

    def delete_vif_ip_enable_proxy_arp(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip enable-proxy-arp`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ip_enable_proxy_arp(interface, vlan_id))

    def set_vif_ip_proxy_arp_pvlan(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip proxy-arp-pvlan`` on a vif."""
        return self.add_set(self._mapper().get_vif_ip_proxy_arp_pvlan(interface, vlan_id))

    def delete_vif_ip_proxy_arp_pvlan(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip proxy-arp-pvlan`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ip_proxy_arp_pvlan(interface, vlan_id))

    def set_vif_ip_source_validation(self, interface: str, vlan_id: str, mode: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip source-validation <mode>`` on a vif."""
        return self.add_set(self._mapper().get_vif_ip_source_validation(interface, vlan_id, mode))

    def delete_vif_ip_source_validation(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip source-validation`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ip_source_validation_path(interface, vlan_id))

    def delete_vif_ipv6(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ipv6_path(interface, vlan_id))

    def delete_vif_ipv6_address(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 address`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ipv6_address_path(interface, vlan_id))

    def set_vif_ipv6_accept_dad(self, interface: str, vlan_id: str, count: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 accept-dad <count>`` on a vif."""
        return self.add_set(self._mapper().get_vif_ipv6_accept_dad(interface, vlan_id, count))

    def delete_vif_ipv6_accept_dad(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 accept-dad`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ipv6_accept_dad_path(interface, vlan_id))

    def set_vif_ipv6_address_autoconf(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 address autoconf`` on a vif."""
        return self.add_set(self._mapper().get_vif_ipv6_address_autoconf(interface, vlan_id))

    def delete_vif_ipv6_address_autoconf(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 address autoconf`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ipv6_address_autoconf(interface, vlan_id))

    def set_vif_ipv6_address_eui64(self, interface: str, vlan_id: str, prefix: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 address eui64 <prefix>`` on a vif."""
        return self.add_set(self._mapper().get_vif_ipv6_address_eui64(interface, vlan_id, prefix))

    def delete_vif_ipv6_address_eui64(self, interface: str, vlan_id: str, prefix: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 address eui64 <prefix>`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ipv6_address_eui64(interface, vlan_id, prefix))

    def set_vif_ipv6_address_interface_identifier(self, interface: str, vlan_id: str, identifier: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 address interface-identifier <identifier>`` on a vif."""
        return self.add_set(self._versioned_path("ipv6 address interface-identifier", "get_vif_ipv6_address_interface_identifier", interface, vlan_id, identifier))

    def delete_vif_ipv6_address_interface_identifier(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 address interface-identifier`` on a vif."""
        return self.add_delete(self._versioned_path("ipv6 address interface-identifier", "get_vif_ipv6_address_interface_identifier_path", interface, vlan_id))

    def set_vif_ipv6_address_no_default_link_local(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 address no-default-link-local`` on a vif."""
        return self.add_set(self._mapper().get_vif_ipv6_address_no_default_link_local(interface, vlan_id))

    def delete_vif_ipv6_address_no_default_link_local(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 address no-default-link-local`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ipv6_address_no_default_link_local(interface, vlan_id))

    def set_vif_ipv6_adjust_mss(self, interface: str, vlan_id: str, mss: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 adjust-mss <mss>`` on a vif."""
        return self.add_set(self._mapper().get_vif_ipv6_adjust_mss(interface, vlan_id, mss))

    def delete_vif_ipv6_adjust_mss(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 adjust-mss`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ipv6_adjust_mss_path(interface, vlan_id))

    def set_vif_ipv6_base_reachable_time(self, interface: str, vlan_id: str, seconds: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 base-reachable-time <seconds>`` on a vif."""
        return self.add_set(self._mapper().get_vif_ipv6_base_reachable_time(interface, vlan_id, seconds))

    def delete_vif_ipv6_base_reachable_time(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 base-reachable-time`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ipv6_base_reachable_time_path(interface, vlan_id))

    def set_vif_ipv6_disable_forwarding(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 disable-forwarding`` on a vif."""
        return self.add_set(self._mapper().get_vif_ipv6_disable_forwarding(interface, vlan_id))

    def delete_vif_ipv6_disable_forwarding(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 disable-forwarding`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ipv6_disable_forwarding(interface, vlan_id))

    def set_vif_ipv6_dup_addr_detect_transmits(self, interface: str, vlan_id: str, count: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 dup-addr-detect-transmits <count>`` on a vif."""
        return self.add_set(self._mapper().get_vif_ipv6_dup_addr_detect_transmits(interface, vlan_id, count))

    def delete_vif_ipv6_dup_addr_detect_transmits(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 dup-addr-detect-transmits`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ipv6_dup_addr_detect_transmits_path(interface, vlan_id))

    def set_vif_ipv6_source_validation(self, interface: str, vlan_id: str, mode: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 source-validation <mode>`` on a vif."""
        return self.add_set(self._mapper().get_vif_ipv6_source_validation(interface, vlan_id, mode))

    def delete_vif_ipv6_source_validation(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 source-validation`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ipv6_source_validation_path(interface, vlan_id))

    def set_vif_egress_qos(self, interface: str, vlan_id: str, mapping: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``egress-qos <mapping>`` on a vif."""
        return self.add_set(self._mapper().get_vif_egress_qos(interface, vlan_id, mapping))

    def delete_vif_egress_qos(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``egress-qos`` on a vif."""
        return self.add_delete(self._mapper().get_vif_egress_qos_path(interface, vlan_id))

    def set_vif_ingress_qos(self, interface: str, vlan_id: str, mapping: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ingress-qos <mapping>`` on a vif."""
        return self.add_set(self._mapper().get_vif_ingress_qos(interface, vlan_id, mapping))

    def delete_vif_ingress_qos(self, interface: str, vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ingress-qos`` on a vif."""
        return self.add_delete(self._mapper().get_vif_ingress_qos_path(interface, vlan_id))

    # ========================================================================
    # VIF-S (QinQ service VLAN)
    # ========================================================================

    def set_vif_s(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Create a vif-s."""
        return self.add_set(self._mapper().get_vif_s(interface, s_vlan_id))

    def delete_vif_s(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete a vif-s."""
        return self.add_delete(self._mapper().get_vif_s(interface, s_vlan_id))

    def set_vif_s_address(self, interface: str, s_vlan_id: str, address: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``address <address>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_address(interface, s_vlan_id, address))

    def delete_vif_s_address(self, interface: str, s_vlan_id: str, address: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``address <address>`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_address(interface, s_vlan_id, address))

    def set_vif_s_description(self, interface: str, s_vlan_id: str, description: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``description <description>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_description(interface, s_vlan_id, description))

    def delete_vif_s_description(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``description`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_description_path(interface, s_vlan_id))

    def set_vif_s_mtu(self, interface: str, s_vlan_id: str, mtu: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``mtu <mtu>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_mtu(interface, s_vlan_id, mtu))

    def delete_vif_s_mtu(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``mtu`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_mtu_path(interface, s_vlan_id))

    def set_vif_s_mac(self, interface: str, s_vlan_id: str, mac: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``mac <mac>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_mac(interface, s_vlan_id, mac))

    def delete_vif_s_mac(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``mac`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_mac_path(interface, s_vlan_id))

    def set_vif_s_vrf(self, interface: str, s_vlan_id: str, vrf: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``vrf <vrf>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_vrf(interface, s_vlan_id, vrf))

    def delete_vif_s_vrf(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``vrf`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_vrf_path(interface, s_vlan_id))

    def set_vif_s_disable(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``disable`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_disable(interface, s_vlan_id))

    def delete_vif_s_disable(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``disable`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_disable(interface, s_vlan_id))

    def set_vif_s_disable_link_detect(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``disable-link-detect`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_disable_link_detect(interface, s_vlan_id))

    def delete_vif_s_disable_link_detect(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``disable-link-detect`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_disable_link_detect(interface, s_vlan_id))

    def set_vif_s_redirect(self, interface: str, s_vlan_id: str, target: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``redirect <target>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_redirect(interface, s_vlan_id, target))

    def delete_vif_s_redirect(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``redirect`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_redirect_path(interface, s_vlan_id))

    def delete_vif_s_mirror(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``mirror`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_mirror_path(interface, s_vlan_id))

    def set_vif_s_mirror_ingress(self, interface: str, s_vlan_id: str, target: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``mirror ingress <target>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_mirror_ingress(interface, s_vlan_id, target))

    def delete_vif_s_mirror_ingress(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``mirror ingress`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_mirror_ingress_path(interface, s_vlan_id))

    def set_vif_s_mirror_egress(self, interface: str, s_vlan_id: str, target: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``mirror egress <target>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_mirror_egress(interface, s_vlan_id, target))

    def delete_vif_s_mirror_egress(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``mirror egress`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_mirror_egress_path(interface, s_vlan_id))

    def delete_vif_s_dhcp_options(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_path(interface, s_vlan_id))

    def set_vif_s_dhcp_options_client_id(self, interface: str, s_vlan_id: str, client_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options client-id <client_id>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_dhcp_options_client_id(interface, s_vlan_id, client_id))

    def delete_vif_s_dhcp_options_client_id(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options client-id`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_client_id_path(interface, s_vlan_id))

    def set_vif_s_dhcp_options_default_route_distance(self, interface: str, s_vlan_id: str, distance: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options default-route-distance <distance>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_dhcp_options_default_route_distance(interface, s_vlan_id, distance))

    def delete_vif_s_dhcp_options_default_route_distance(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options default-route-distance`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_default_route_distance_path(interface, s_vlan_id))

    def set_vif_s_dhcp_options_host_name(self, interface: str, s_vlan_id: str, host_name: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options host-name <host_name>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_dhcp_options_host_name(interface, s_vlan_id, host_name))

    def delete_vif_s_dhcp_options_host_name(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options host-name`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_host_name_path(interface, s_vlan_id))

    def set_vif_s_dhcp_options_mtu(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options mtu`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_dhcp_options_mtu(interface, s_vlan_id))

    def delete_vif_s_dhcp_options_mtu(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options mtu`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_mtu(interface, s_vlan_id))

    def set_vif_s_dhcp_options_no_default_route(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options no-default-route`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_dhcp_options_no_default_route(interface, s_vlan_id))

    def delete_vif_s_dhcp_options_no_default_route(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options no-default-route`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_no_default_route(interface, s_vlan_id))

    def set_vif_s_dhcp_options_reject(self, interface: str, s_vlan_id: str, address: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options reject <address>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_dhcp_options_reject(interface, s_vlan_id, address))

    def delete_vif_s_dhcp_options_reject(self, interface: str, s_vlan_id: str, address: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options reject <address>`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_reject(interface, s_vlan_id, address))

    def set_vif_s_dhcp_options_user_class(self, interface: str, s_vlan_id: str, user_class: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options user-class <user_class>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_dhcp_options_user_class(interface, s_vlan_id, user_class))

    def delete_vif_s_dhcp_options_user_class(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options user-class`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_user_class_path(interface, s_vlan_id))

    def set_vif_s_dhcp_options_vendor_class_id(self, interface: str, s_vlan_id: str, vendor_class_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options vendor-class-id <vendor_class_id>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_dhcp_options_vendor_class_id(interface, s_vlan_id, vendor_class_id))

    def delete_vif_s_dhcp_options_vendor_class_id(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options vendor-class-id`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_dhcp_options_vendor_class_id_path(interface, s_vlan_id))

    def delete_vif_s_dhcpv6_options(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_path(interface, s_vlan_id))

    def set_vif_s_dhcpv6_options_duid(self, interface: str, s_vlan_id: str, duid: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options duid <duid>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_duid(interface, s_vlan_id, duid))

    def delete_vif_s_dhcpv6_options_duid(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options duid`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_duid_path(interface, s_vlan_id))

    def set_vif_s_dhcpv6_options_no_release(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options no-release`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_no_release(interface, s_vlan_id))

    def delete_vif_s_dhcpv6_options_no_release(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options no-release`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_no_release(interface, s_vlan_id))

    def set_vif_s_dhcpv6_options_no_request_dns(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options no-request-dns`` on a vif-s."""
        return self.add_set(self._versioned_path("dhcpv6-options no-request-dns", "get_vif_s_dhcpv6_options_no_request_dns", interface, s_vlan_id))

    def delete_vif_s_dhcpv6_options_no_request_dns(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options no-request-dns`` on a vif-s."""
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-dns", "get_vif_s_dhcpv6_options_no_request_dns", interface, s_vlan_id))

    def set_vif_s_dhcpv6_options_no_request_domain_name(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options no-request-domain-name`` on a vif-s."""
        return self.add_set(self._versioned_path("dhcpv6-options no-request-domain-name", "get_vif_s_dhcpv6_options_no_request_domain_name", interface, s_vlan_id))

    def delete_vif_s_dhcpv6_options_no_request_domain_name(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options no-request-domain-name`` on a vif-s."""
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-domain-name", "get_vif_s_dhcpv6_options_no_request_domain_name", interface, s_vlan_id))

    def set_vif_s_dhcpv6_options_parameters_only(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options parameters-only`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_parameters_only(interface, s_vlan_id))

    def delete_vif_s_dhcpv6_options_parameters_only(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options parameters-only`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_parameters_only(interface, s_vlan_id))

    def set_vif_s_dhcpv6_options_rapid_commit(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options rapid-commit`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_rapid_commit(interface, s_vlan_id))

    def delete_vif_s_dhcpv6_options_rapid_commit(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options rapid-commit`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_rapid_commit(interface, s_vlan_id))

    def set_vif_s_dhcpv6_options_temporary(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options temporary`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_temporary(interface, s_vlan_id))

    def delete_vif_s_dhcpv6_options_temporary(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options temporary`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_temporary(interface, s_vlan_id))

    def set_vif_s_dhcpv6_options_pd(self, interface: str, s_vlan_id: str, pd_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options pd <pd_id>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_pd(interface, s_vlan_id, pd_id))

    def delete_vif_s_dhcpv6_options_pd(self, interface: str, s_vlan_id: str, pd_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options pd <pd_id>`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_pd(interface, s_vlan_id, pd_id))

    def set_vif_s_dhcpv6_options_pd_length(self, interface: str, s_vlan_id: str, pd_id: str, length: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options pd <pd_id> length <length>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_pd_length(interface, s_vlan_id, pd_id, length))

    def delete_vif_s_dhcpv6_options_pd_length(self, interface: str, s_vlan_id: str, pd_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options pd <pd_id> length`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_pd_length_path(interface, s_vlan_id, pd_id))

    def set_vif_s_dhcpv6_options_pd_interface(self, interface: str, s_vlan_id: str, pd_id: str, pd_interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options pd <pd_id> interface <pd_interface>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_pd_interface(interface, s_vlan_id, pd_id, pd_interface))

    def delete_vif_s_dhcpv6_options_pd_interface(self, interface: str, s_vlan_id: str, pd_id: str, pd_interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options pd <pd_id> interface <pd_interface>`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_pd_interface(interface, s_vlan_id, pd_id, pd_interface))

    def set_vif_s_dhcpv6_options_pd_interface_address(self, interface: str, s_vlan_id: str, pd_id: str, pd_interface: str, address: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options pd <pd_id> interface <pd_interface> address <address>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_pd_interface_address(interface, s_vlan_id, pd_id, pd_interface, address))

    def delete_vif_s_dhcpv6_options_pd_interface_address(self, interface: str, s_vlan_id: str, pd_id: str, pd_interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options pd <pd_id> interface <pd_interface> address`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_pd_interface_address_path(interface, s_vlan_id, pd_id, pd_interface))

    def set_vif_s_dhcpv6_options_pd_interface_sla_id(self, interface: str, s_vlan_id: str, pd_id: str, pd_interface: str, sla_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options pd <pd_id> interface <pd_interface> sla-id <sla_id>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_dhcpv6_options_pd_interface_sla_id(interface, s_vlan_id, pd_id, pd_interface, sla_id))

    def delete_vif_s_dhcpv6_options_pd_interface_sla_id(self, interface: str, s_vlan_id: str, pd_id: str, pd_interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options pd <pd_id> interface <pd_interface> sla-id`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_dhcpv6_options_pd_interface_sla_id_path(interface, s_vlan_id, pd_id, pd_interface))

    def delete_vif_s_ip(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_ip_path(interface, s_vlan_id))

    def set_vif_s_ip_adjust_mss(self, interface: str, s_vlan_id: str, mss: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip adjust-mss <mss>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_ip_adjust_mss(interface, s_vlan_id, mss))

    def delete_vif_s_ip_adjust_mss(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip adjust-mss`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_ip_adjust_mss_path(interface, s_vlan_id))

    def set_vif_s_ip_arp_cache_timeout(self, interface: str, s_vlan_id: str, timeout: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip arp-cache-timeout <timeout>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_ip_arp_cache_timeout(interface, s_vlan_id, timeout))

    def delete_vif_s_ip_arp_cache_timeout(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip arp-cache-timeout`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_ip_arp_cache_timeout_path(interface, s_vlan_id))

    def set_vif_s_ip_disable_arp_filter(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip disable-arp-filter`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_ip_disable_arp_filter(interface, s_vlan_id))

    def delete_vif_s_ip_disable_arp_filter(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip disable-arp-filter`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_ip_disable_arp_filter(interface, s_vlan_id))

    def set_vif_s_ip_disable_forwarding(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip disable-forwarding`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_ip_disable_forwarding(interface, s_vlan_id))

    def delete_vif_s_ip_disable_forwarding(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip disable-forwarding`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_ip_disable_forwarding(interface, s_vlan_id))

    def set_vif_s_ip_enable_arp_accept(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip enable-arp-accept`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_ip_enable_arp_accept(interface, s_vlan_id))

    def delete_vif_s_ip_enable_arp_accept(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip enable-arp-accept`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_ip_enable_arp_accept(interface, s_vlan_id))

    def set_vif_s_ip_enable_arp_announce(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip enable-arp-announce`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_ip_enable_arp_announce(interface, s_vlan_id))

    def delete_vif_s_ip_enable_arp_announce(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip enable-arp-announce`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_ip_enable_arp_announce(interface, s_vlan_id))

    def set_vif_s_ip_enable_arp_ignore(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip enable-arp-ignore`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_ip_enable_arp_ignore(interface, s_vlan_id))

    def delete_vif_s_ip_enable_arp_ignore(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip enable-arp-ignore`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_ip_enable_arp_ignore(interface, s_vlan_id))

    def set_vif_s_ip_enable_directed_broadcast(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip enable-directed-broadcast`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_ip_enable_directed_broadcast(interface, s_vlan_id))

    def delete_vif_s_ip_enable_directed_broadcast(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip enable-directed-broadcast`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_ip_enable_directed_broadcast(interface, s_vlan_id))

    def set_vif_s_ip_enable_proxy_arp(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip enable-proxy-arp`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_ip_enable_proxy_arp(interface, s_vlan_id))

    def delete_vif_s_ip_enable_proxy_arp(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip enable-proxy-arp`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_ip_enable_proxy_arp(interface, s_vlan_id))

    def set_vif_s_ip_proxy_arp_pvlan(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip proxy-arp-pvlan`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_ip_proxy_arp_pvlan(interface, s_vlan_id))

    def delete_vif_s_ip_proxy_arp_pvlan(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip proxy-arp-pvlan`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_ip_proxy_arp_pvlan(interface, s_vlan_id))

    def set_vif_s_ip_source_validation(self, interface: str, s_vlan_id: str, mode: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip source-validation <mode>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_ip_source_validation(interface, s_vlan_id, mode))

    def delete_vif_s_ip_source_validation(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip source-validation`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_ip_source_validation_path(interface, s_vlan_id))

    def delete_vif_s_ipv6(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_ipv6_path(interface, s_vlan_id))

    def delete_vif_s_ipv6_address(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 address`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_ipv6_address_path(interface, s_vlan_id))

    def set_vif_s_ipv6_accept_dad(self, interface: str, s_vlan_id: str, count: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 accept-dad <count>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_ipv6_accept_dad(interface, s_vlan_id, count))

    def delete_vif_s_ipv6_accept_dad(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 accept-dad`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_ipv6_accept_dad_path(interface, s_vlan_id))

    def set_vif_s_ipv6_address_autoconf(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 address autoconf`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_ipv6_address_autoconf(interface, s_vlan_id))

    def delete_vif_s_ipv6_address_autoconf(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 address autoconf`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_ipv6_address_autoconf(interface, s_vlan_id))

    def set_vif_s_ipv6_address_eui64(self, interface: str, s_vlan_id: str, prefix: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 address eui64 <prefix>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_ipv6_address_eui64(interface, s_vlan_id, prefix))

    def delete_vif_s_ipv6_address_eui64(self, interface: str, s_vlan_id: str, prefix: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 address eui64 <prefix>`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_ipv6_address_eui64(interface, s_vlan_id, prefix))

    def set_vif_s_ipv6_address_interface_identifier(self, interface: str, s_vlan_id: str, identifier: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 address interface-identifier <identifier>`` on a vif-s."""
        return self.add_set(self._versioned_path("ipv6 address interface-identifier", "get_vif_s_ipv6_address_interface_identifier", interface, s_vlan_id, identifier))

    def delete_vif_s_ipv6_address_interface_identifier(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 address interface-identifier`` on a vif-s."""
        return self.add_delete(self._versioned_path("ipv6 address interface-identifier", "get_vif_s_ipv6_address_interface_identifier_path", interface, s_vlan_id))

    def set_vif_s_ipv6_address_no_default_link_local(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 address no-default-link-local`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_ipv6_address_no_default_link_local(interface, s_vlan_id))

    def delete_vif_s_ipv6_address_no_default_link_local(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 address no-default-link-local`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_ipv6_address_no_default_link_local(interface, s_vlan_id))

    def set_vif_s_ipv6_adjust_mss(self, interface: str, s_vlan_id: str, mss: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 adjust-mss <mss>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_ipv6_adjust_mss(interface, s_vlan_id, mss))

    def delete_vif_s_ipv6_adjust_mss(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 adjust-mss`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_ipv6_adjust_mss_path(interface, s_vlan_id))

    def set_vif_s_ipv6_base_reachable_time(self, interface: str, s_vlan_id: str, seconds: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 base-reachable-time <seconds>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_ipv6_base_reachable_time(interface, s_vlan_id, seconds))

    def delete_vif_s_ipv6_base_reachable_time(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 base-reachable-time`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_ipv6_base_reachable_time_path(interface, s_vlan_id))

    def set_vif_s_ipv6_disable_forwarding(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 disable-forwarding`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_ipv6_disable_forwarding(interface, s_vlan_id))

    def delete_vif_s_ipv6_disable_forwarding(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 disable-forwarding`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_ipv6_disable_forwarding(interface, s_vlan_id))

    def set_vif_s_ipv6_dup_addr_detect_transmits(self, interface: str, s_vlan_id: str, count: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 dup-addr-detect-transmits <count>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_ipv6_dup_addr_detect_transmits(interface, s_vlan_id, count))

    def delete_vif_s_ipv6_dup_addr_detect_transmits(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 dup-addr-detect-transmits`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_ipv6_dup_addr_detect_transmits_path(interface, s_vlan_id))

    def set_vif_s_ipv6_source_validation(self, interface: str, s_vlan_id: str, mode: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 source-validation <mode>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_ipv6_source_validation(interface, s_vlan_id, mode))

    def delete_vif_s_ipv6_source_validation(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 source-validation`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_ipv6_source_validation_path(interface, s_vlan_id))

    def set_vif_s_protocol(self, interface: str, s_vlan_id: str, protocol: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``protocol <protocol>`` on a vif-s."""
        return self.add_set(self._mapper().get_vif_s_protocol(interface, s_vlan_id, protocol))

    def delete_vif_s_protocol(self, interface: str, s_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``protocol`` on a vif-s."""
        return self.add_delete(self._mapper().get_vif_s_protocol_path(interface, s_vlan_id))

    # ========================================================================
    # VIF-C (QinQ customer VLAN)
    # ========================================================================

    def set_vif_c(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Create a vif-c."""
        return self.add_set(self._mapper().get_vif_c(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete a vif-c."""
        return self.add_delete(self._mapper().get_vif_c(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_address(self, interface: str, s_vlan_id: str, c_vlan_id: str, address: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``address <address>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_address(interface, s_vlan_id, c_vlan_id, address))

    def delete_vif_c_address(self, interface: str, s_vlan_id: str, c_vlan_id: str, address: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``address <address>`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_address(interface, s_vlan_id, c_vlan_id, address))

    def set_vif_c_description(self, interface: str, s_vlan_id: str, c_vlan_id: str, description: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``description <description>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_description(interface, s_vlan_id, c_vlan_id, description))

    def delete_vif_c_description(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``description`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_description_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_mtu(self, interface: str, s_vlan_id: str, c_vlan_id: str, mtu: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``mtu <mtu>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_mtu(interface, s_vlan_id, c_vlan_id, mtu))

    def delete_vif_c_mtu(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``mtu`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_mtu_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_mac(self, interface: str, s_vlan_id: str, c_vlan_id: str, mac: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``mac <mac>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_mac(interface, s_vlan_id, c_vlan_id, mac))

    def delete_vif_c_mac(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``mac`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_mac_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_vrf(self, interface: str, s_vlan_id: str, c_vlan_id: str, vrf: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``vrf <vrf>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_vrf(interface, s_vlan_id, c_vlan_id, vrf))

    def delete_vif_c_vrf(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``vrf`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_vrf_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_disable(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``disable`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_disable(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_disable(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``disable`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_disable(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_disable_link_detect(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``disable-link-detect`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_disable_link_detect(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_disable_link_detect(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``disable-link-detect`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_disable_link_detect(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_redirect(self, interface: str, s_vlan_id: str, c_vlan_id: str, target: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``redirect <target>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_redirect(interface, s_vlan_id, c_vlan_id, target))

    def delete_vif_c_redirect(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``redirect`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_redirect_path(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_mirror(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``mirror`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_mirror_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_mirror_ingress(self, interface: str, s_vlan_id: str, c_vlan_id: str, target: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``mirror ingress <target>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_mirror_ingress(interface, s_vlan_id, c_vlan_id, target))

    def delete_vif_c_mirror_ingress(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``mirror ingress`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_mirror_ingress_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_mirror_egress(self, interface: str, s_vlan_id: str, c_vlan_id: str, target: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``mirror egress <target>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_mirror_egress(interface, s_vlan_id, c_vlan_id, target))

    def delete_vif_c_mirror_egress(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``mirror egress`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_mirror_egress_path(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcp_options(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcp_options_client_id(self, interface: str, s_vlan_id: str, c_vlan_id: str, client_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options client-id <client_id>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_dhcp_options_client_id(interface, s_vlan_id, c_vlan_id, client_id))

    def delete_vif_c_dhcp_options_client_id(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options client-id`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_client_id_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcp_options_default_route_distance(self, interface: str, s_vlan_id: str, c_vlan_id: str, distance: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options default-route-distance <distance>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_dhcp_options_default_route_distance(interface, s_vlan_id, c_vlan_id, distance))

    def delete_vif_c_dhcp_options_default_route_distance(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options default-route-distance`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_default_route_distance_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcp_options_host_name(self, interface: str, s_vlan_id: str, c_vlan_id: str, host_name: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options host-name <host_name>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_dhcp_options_host_name(interface, s_vlan_id, c_vlan_id, host_name))

    def delete_vif_c_dhcp_options_host_name(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options host-name`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_host_name_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcp_options_mtu(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options mtu`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_dhcp_options_mtu(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcp_options_mtu(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options mtu`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_mtu(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcp_options_no_default_route(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options no-default-route`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_dhcp_options_no_default_route(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcp_options_no_default_route(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options no-default-route`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_no_default_route(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcp_options_reject(self, interface: str, s_vlan_id: str, c_vlan_id: str, address: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options reject <address>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_dhcp_options_reject(interface, s_vlan_id, c_vlan_id, address))

    def delete_vif_c_dhcp_options_reject(self, interface: str, s_vlan_id: str, c_vlan_id: str, address: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options reject <address>`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_reject(interface, s_vlan_id, c_vlan_id, address))

    def set_vif_c_dhcp_options_user_class(self, interface: str, s_vlan_id: str, c_vlan_id: str, user_class: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options user-class <user_class>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_dhcp_options_user_class(interface, s_vlan_id, c_vlan_id, user_class))

    def delete_vif_c_dhcp_options_user_class(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options user-class`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_user_class_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcp_options_vendor_class_id(self, interface: str, s_vlan_id: str, c_vlan_id: str, vendor_class_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcp-options vendor-class-id <vendor_class_id>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_dhcp_options_vendor_class_id(interface, s_vlan_id, c_vlan_id, vendor_class_id))

    def delete_vif_c_dhcp_options_vendor_class_id(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcp-options vendor-class-id`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_dhcp_options_vendor_class_id_path(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcpv6_options(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcpv6_options_duid(self, interface: str, s_vlan_id: str, c_vlan_id: str, duid: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options duid <duid>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_duid(interface, s_vlan_id, c_vlan_id, duid))

    def delete_vif_c_dhcpv6_options_duid(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options duid`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_duid_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcpv6_options_no_release(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options no-release`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_no_release(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcpv6_options_no_release(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options no-release`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_no_release(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcpv6_options_no_request_dns(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options no-request-dns`` on a vif-c."""
        return self.add_set(self._versioned_path("dhcpv6-options no-request-dns", "get_vif_c_dhcpv6_options_no_request_dns", interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcpv6_options_no_request_dns(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options no-request-dns`` on a vif-c."""
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-dns", "get_vif_c_dhcpv6_options_no_request_dns", interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcpv6_options_no_request_domain_name(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options no-request-domain-name`` on a vif-c."""
        return self.add_set(self._versioned_path("dhcpv6-options no-request-domain-name", "get_vif_c_dhcpv6_options_no_request_domain_name", interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcpv6_options_no_request_domain_name(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options no-request-domain-name`` on a vif-c."""
        return self.add_delete(self._versioned_path("dhcpv6-options no-request-domain-name", "get_vif_c_dhcpv6_options_no_request_domain_name", interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcpv6_options_parameters_only(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options parameters-only`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_parameters_only(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcpv6_options_parameters_only(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options parameters-only`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_parameters_only(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcpv6_options_rapid_commit(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options rapid-commit`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_rapid_commit(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcpv6_options_rapid_commit(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options rapid-commit`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_rapid_commit(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcpv6_options_temporary(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options temporary`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_temporary(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_dhcpv6_options_temporary(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options temporary`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_temporary(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_dhcpv6_options_pd(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options pd <pd_id>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_pd(interface, s_vlan_id, c_vlan_id, pd_id))

    def delete_vif_c_dhcpv6_options_pd(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options pd <pd_id>`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_pd(interface, s_vlan_id, c_vlan_id, pd_id))

    def set_vif_c_dhcpv6_options_pd_length(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, length: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options pd <pd_id> length <length>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_pd_length(interface, s_vlan_id, c_vlan_id, pd_id, length))

    def delete_vif_c_dhcpv6_options_pd_length(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options pd <pd_id> length`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_pd_length_path(interface, s_vlan_id, c_vlan_id, pd_id))

    def set_vif_c_dhcpv6_options_pd_interface(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, pd_interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options pd <pd_id> interface <pd_interface>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_pd_interface(interface, s_vlan_id, c_vlan_id, pd_id, pd_interface))

    def delete_vif_c_dhcpv6_options_pd_interface(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, pd_interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options pd <pd_id> interface <pd_interface>`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_pd_interface(interface, s_vlan_id, c_vlan_id, pd_id, pd_interface))

    def set_vif_c_dhcpv6_options_pd_interface_address(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, pd_interface: str, address: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options pd <pd_id> interface <pd_interface> address <address>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_pd_interface_address(interface, s_vlan_id, c_vlan_id, pd_id, pd_interface, address))

    def delete_vif_c_dhcpv6_options_pd_interface_address(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, pd_interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options pd <pd_id> interface <pd_interface> address`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_pd_interface_address_path(interface, s_vlan_id, c_vlan_id, pd_id, pd_interface))

    def set_vif_c_dhcpv6_options_pd_interface_sla_id(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, pd_interface: str, sla_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``dhcpv6-options pd <pd_id> interface <pd_interface> sla-id <sla_id>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_dhcpv6_options_pd_interface_sla_id(interface, s_vlan_id, c_vlan_id, pd_id, pd_interface, sla_id))

    def delete_vif_c_dhcpv6_options_pd_interface_sla_id(self, interface: str, s_vlan_id: str, c_vlan_id: str, pd_id: str, pd_interface: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``dhcpv6-options pd <pd_id> interface <pd_interface> sla-id`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_dhcpv6_options_pd_interface_sla_id_path(interface, s_vlan_id, c_vlan_id, pd_id, pd_interface))

    def delete_vif_c_ip(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_ip_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_adjust_mss(self, interface: str, s_vlan_id: str, c_vlan_id: str, mss: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip adjust-mss <mss>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_ip_adjust_mss(interface, s_vlan_id, c_vlan_id, mss))

    def delete_vif_c_ip_adjust_mss(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip adjust-mss`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_ip_adjust_mss_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_arp_cache_timeout(self, interface: str, s_vlan_id: str, c_vlan_id: str, timeout: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip arp-cache-timeout <timeout>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_ip_arp_cache_timeout(interface, s_vlan_id, c_vlan_id, timeout))

    def delete_vif_c_ip_arp_cache_timeout(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip arp-cache-timeout`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_ip_arp_cache_timeout_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_disable_arp_filter(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip disable-arp-filter`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_ip_disable_arp_filter(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_disable_arp_filter(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip disable-arp-filter`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_ip_disable_arp_filter(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_disable_forwarding(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip disable-forwarding`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_ip_disable_forwarding(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_disable_forwarding(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip disable-forwarding`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_ip_disable_forwarding(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_enable_arp_accept(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip enable-arp-accept`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_ip_enable_arp_accept(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_enable_arp_accept(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip enable-arp-accept`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_ip_enable_arp_accept(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_enable_arp_announce(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip enable-arp-announce`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_ip_enable_arp_announce(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_enable_arp_announce(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip enable-arp-announce`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_ip_enable_arp_announce(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_enable_arp_ignore(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip enable-arp-ignore`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_ip_enable_arp_ignore(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_enable_arp_ignore(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip enable-arp-ignore`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_ip_enable_arp_ignore(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_enable_directed_broadcast(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip enable-directed-broadcast`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_ip_enable_directed_broadcast(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_enable_directed_broadcast(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip enable-directed-broadcast`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_ip_enable_directed_broadcast(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_enable_proxy_arp(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip enable-proxy-arp`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_ip_enable_proxy_arp(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_enable_proxy_arp(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip enable-proxy-arp`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_ip_enable_proxy_arp(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_proxy_arp_pvlan(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip proxy-arp-pvlan`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_ip_proxy_arp_pvlan(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ip_proxy_arp_pvlan(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip proxy-arp-pvlan`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_ip_proxy_arp_pvlan(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ip_source_validation(self, interface: str, s_vlan_id: str, c_vlan_id: str, mode: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ip source-validation <mode>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_ip_source_validation(interface, s_vlan_id, c_vlan_id, mode))

    def delete_vif_c_ip_source_validation(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ip source-validation`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_ip_source_validation_path(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ipv6(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_ipv6_path(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ipv6_address(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 address`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_ipv6_address_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_accept_dad(self, interface: str, s_vlan_id: str, c_vlan_id: str, count: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 accept-dad <count>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_ipv6_accept_dad(interface, s_vlan_id, c_vlan_id, count))

    def delete_vif_c_ipv6_accept_dad(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 accept-dad`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_ipv6_accept_dad_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_address_autoconf(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 address autoconf`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_ipv6_address_autoconf(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ipv6_address_autoconf(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 address autoconf`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_ipv6_address_autoconf(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_address_eui64(self, interface: str, s_vlan_id: str, c_vlan_id: str, prefix: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 address eui64 <prefix>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_ipv6_address_eui64(interface, s_vlan_id, c_vlan_id, prefix))

    def delete_vif_c_ipv6_address_eui64(self, interface: str, s_vlan_id: str, c_vlan_id: str, prefix: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 address eui64 <prefix>`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_ipv6_address_eui64(interface, s_vlan_id, c_vlan_id, prefix))

    def set_vif_c_ipv6_address_interface_identifier(self, interface: str, s_vlan_id: str, c_vlan_id: str, identifier: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 address interface-identifier <identifier>`` on a vif-c."""
        return self.add_set(self._versioned_path("ipv6 address interface-identifier", "get_vif_c_ipv6_address_interface_identifier", interface, s_vlan_id, c_vlan_id, identifier))

    def delete_vif_c_ipv6_address_interface_identifier(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 address interface-identifier`` on a vif-c."""
        return self.add_delete(self._versioned_path("ipv6 address interface-identifier", "get_vif_c_ipv6_address_interface_identifier_path", interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_address_no_default_link_local(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 address no-default-link-local`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_ipv6_address_no_default_link_local(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ipv6_address_no_default_link_local(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 address no-default-link-local`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_ipv6_address_no_default_link_local(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_adjust_mss(self, interface: str, s_vlan_id: str, c_vlan_id: str, mss: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 adjust-mss <mss>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_ipv6_adjust_mss(interface, s_vlan_id, c_vlan_id, mss))

    def delete_vif_c_ipv6_adjust_mss(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 adjust-mss`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_ipv6_adjust_mss_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_base_reachable_time(self, interface: str, s_vlan_id: str, c_vlan_id: str, seconds: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 base-reachable-time <seconds>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_ipv6_base_reachable_time(interface, s_vlan_id, c_vlan_id, seconds))

    def delete_vif_c_ipv6_base_reachable_time(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 base-reachable-time`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_ipv6_base_reachable_time_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_disable_forwarding(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 disable-forwarding`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_ipv6_disable_forwarding(interface, s_vlan_id, c_vlan_id))

    def delete_vif_c_ipv6_disable_forwarding(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 disable-forwarding`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_ipv6_disable_forwarding(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_dup_addr_detect_transmits(self, interface: str, s_vlan_id: str, c_vlan_id: str, count: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 dup-addr-detect-transmits <count>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_ipv6_dup_addr_detect_transmits(interface, s_vlan_id, c_vlan_id, count))

    def delete_vif_c_ipv6_dup_addr_detect_transmits(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 dup-addr-detect-transmits`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_ipv6_dup_addr_detect_transmits_path(interface, s_vlan_id, c_vlan_id))

    def set_vif_c_ipv6_source_validation(self, interface: str, s_vlan_id: str, c_vlan_id: str, mode: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Set ``ipv6 source-validation <mode>`` on a vif-c."""
        return self.add_set(self._mapper().get_vif_c_ipv6_source_validation(interface, s_vlan_id, c_vlan_id, mode))

    def delete_vif_c_ipv6_source_validation(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> "VirtualEthernetInterfaceBuilderMixin":
        """Delete ``ipv6 source-validation`` on a vif-c."""
        return self.add_delete(self._mapper().get_vif_c_ipv6_source_validation_path(interface, s_vlan_id, c_vlan_id))
