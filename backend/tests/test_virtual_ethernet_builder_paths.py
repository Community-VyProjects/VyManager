"""Golden (method, args, op, expected_path) cases for VirtualEthernetInterfaceBuilderMixin.

Every set/delete op of the builder has one row. COMMON_CASES run on 1.4 and
1.5; V15_ONLY_CASES are the leaves only the 1.5 lab has (netns, dhcpv6
no-request-*, ipv6 interface-identifier on the VLAN levels) and raise
ValueError on 1.4. Paths were walked against both labs' node.def lists (1.4.3
and rolling).
"""

import inspect
import re
from pathlib import Path

import pytest

from vyos_builders.interfaces.pseudo_ethernet import PseudoEthernetInterfaceBuilderMixin
from vyos_builders.interfaces.virtual_ethernet import VirtualEthernetInterfaceBuilderMixin
from vyos_mappers.interfaces.virtual_ethernet import VIRTUAL_ETHERNET_NAME_PATTERN

ROLLING = "2026.09.23-0027-rolling"
BUILDER = Path(__file__).resolve().parents[1] / "vyos_builders/interfaces/virtual_ethernet.py"
BASE = ["interfaces", "virtual-ethernet"]


def _run(version, method, args, op, expected_path):
    builder = VirtualEthernetInterfaceBuilderMixin(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]


COMMON_CASES = [
    ('delete_dhcp_options', ('veth0',), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcp-options']),
    ('delete_dhcp_options_client_id', ('veth0',), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcp-options', 'client-id']),
    ('delete_dhcp_options_default_route_distance', ('veth0',), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcp-options', 'default-route-distance']),
    ('delete_dhcp_options_host_name', ('veth0',), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcp-options', 'host-name']),
    ('delete_dhcp_options_mtu', ('veth0',), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcp-options', 'mtu']),
    ('delete_dhcp_options_no_default_route', ('veth0',), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcp-options', 'no-default-route']),
    ('delete_dhcp_options_reject', ('veth0', '192.0.2.1'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcp-options', 'reject', '192.0.2.1']),
    ('delete_dhcp_options_user_class', ('veth0',), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcp-options', 'user-class']),
    ('delete_dhcp_options_vendor_class_id', ('veth0',), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcp-options', 'vendor-class-id']),
    ('delete_dhcpv6_options', ('veth0',), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options']),
    ('delete_dhcpv6_options_duid', ('veth0',), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'duid']),
    ('delete_dhcpv6_options_no_release', ('veth0',), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'no-release']),
    ('delete_dhcpv6_options_parameters_only', ('veth0',), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'parameters-only']),
    ('delete_dhcpv6_options_pd', ('veth0', '0'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'pd', '0']),
    ('delete_dhcpv6_options_pd_interface', ('veth0', '0', 'dum0'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('delete_dhcpv6_options_pd_interface_address', ('veth0', '0', 'dum0'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address']),
    ('delete_dhcpv6_options_pd_interface_sla_id', ('veth0', '0', 'dum0'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id']),
    ('delete_dhcpv6_options_pd_length', ('veth0', '0'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'pd', '0', 'length']),
    ('delete_dhcpv6_options_rapid_commit', ('veth0',), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'rapid-commit']),
    ('delete_dhcpv6_options_temporary', ('veth0',), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'temporary']),
    ('delete_interface', ('veth0',), 'delete', ['interfaces', 'virtual-ethernet', 'veth0']),
    ('delete_interface_address', ('veth0', '192.0.2.1/24'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'address', '192.0.2.1/24']),
    ('delete_interface_description', ('veth0',), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'description']),
    ('delete_interface_disable', ('veth0',), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'disable']),
    ('delete_interface_mtu', ('veth0',), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'mtu']),
    ('delete_interface_vrf', ('veth0',), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vrf']),
    ('delete_peer_interface', ('veth0', 'veth1'), 'delete', ['interfaces', 'virtual-ethernet', 'veth1']),
    ('delete_peer_name', ('veth0',), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'peer-name']),
    ('delete_vif', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100']),
    ('delete_vif_address', ('veth0', '100', '192.0.2.1/24'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'address', '192.0.2.1/24']),
    ('delete_vif_c', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30']),
    ('delete_vif_c_address', ('veth0', '200', '30', '192.0.2.1/24'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'address', '192.0.2.1/24']),
    ('delete_vif_c_description', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'description']),
    ('delete_vif_c_dhcp_options', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options']),
    ('delete_vif_c_dhcp_options_client_id', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'client-id']),
    ('delete_vif_c_dhcp_options_default_route_distance', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'default-route-distance']),
    ('delete_vif_c_dhcp_options_host_name', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'host-name']),
    ('delete_vif_c_dhcp_options_mtu', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'mtu']),
    ('delete_vif_c_dhcp_options_no_default_route', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'no-default-route']),
    ('delete_vif_c_dhcp_options_reject', ('veth0', '200', '30', '192.0.2.1'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'reject', '192.0.2.1']),
    ('delete_vif_c_dhcp_options_user_class', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'user-class']),
    ('delete_vif_c_dhcp_options_vendor_class_id', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'vendor-class-id']),
    ('delete_vif_c_dhcpv6_options', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options']),
    ('delete_vif_c_dhcpv6_options_duid', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'duid']),
    ('delete_vif_c_dhcpv6_options_no_release', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-release']),
    ('delete_vif_c_dhcpv6_options_parameters_only', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'parameters-only']),
    ('delete_vif_c_dhcpv6_options_pd', ('veth0', '200', '30', '0'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0']),
    ('delete_vif_c_dhcpv6_options_pd_interface', ('veth0', '200', '30', '0', 'dum0'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('delete_vif_c_dhcpv6_options_pd_interface_address', ('veth0', '200', '30', '0', 'dum0'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address']),
    ('delete_vif_c_dhcpv6_options_pd_interface_sla_id', ('veth0', '200', '30', '0', 'dum0'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id']),
    ('delete_vif_c_dhcpv6_options_pd_length', ('veth0', '200', '30', '0'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'length']),
    ('delete_vif_c_dhcpv6_options_rapid_commit', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'rapid-commit']),
    ('delete_vif_c_dhcpv6_options_temporary', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'temporary']),
    ('delete_vif_c_disable', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'disable']),
    ('delete_vif_c_disable_link_detect', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'disable-link-detect']),
    ('delete_vif_c_ip', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ip']),
    ('delete_vif_c_ip_adjust_mss', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'adjust-mss']),
    ('delete_vif_c_ip_arp_cache_timeout', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'arp-cache-timeout']),
    ('delete_vif_c_ip_disable_arp_filter', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'disable-arp-filter']),
    ('delete_vif_c_ip_disable_forwarding', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'disable-forwarding']),
    ('delete_vif_c_ip_enable_arp_accept', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-accept']),
    ('delete_vif_c_ip_enable_arp_announce', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-announce']),
    ('delete_vif_c_ip_enable_arp_ignore', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-ignore']),
    ('delete_vif_c_ip_enable_directed_broadcast', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-directed-broadcast']),
    ('delete_vif_c_ip_enable_proxy_arp', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-proxy-arp']),
    ('delete_vif_c_ip_proxy_arp_pvlan', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'proxy-arp-pvlan']),
    ('delete_vif_c_ip_source_validation', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'source-validation']),
    ('delete_vif_c_ipv6', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ipv6']),
    ('delete_vif_c_ipv6_accept_dad', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'accept-dad']),
    ('delete_vif_c_ipv6_address', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address']),
    ('delete_vif_c_ipv6_address_autoconf', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'autoconf']),
    ('delete_vif_c_ipv6_address_eui64', ('veth0', '200', '30', '2001:db8:1::/64'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('delete_vif_c_ipv6_address_no_default_link_local', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'no-default-link-local']),
    ('delete_vif_c_ipv6_adjust_mss', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'adjust-mss']),
    ('delete_vif_c_ipv6_base_reachable_time', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'base-reachable-time']),
    ('delete_vif_c_ipv6_disable_forwarding', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'disable-forwarding']),
    ('delete_vif_c_ipv6_dup_addr_detect_transmits', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'dup-addr-detect-transmits']),
    ('delete_vif_c_ipv6_source_validation', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'source-validation']),
    ('delete_vif_c_mac', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'mac']),
    ('delete_vif_c_mirror', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'mirror']),
    ('delete_vif_c_mirror_egress', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'mirror', 'egress']),
    ('delete_vif_c_mirror_ingress', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'mirror', 'ingress']),
    ('delete_vif_c_mtu', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'mtu']),
    ('delete_vif_c_redirect', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'redirect']),
    ('delete_vif_c_vrf', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'vrf']),
    ('delete_vif_description', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'description']),
    ('delete_vif_dhcp_options', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcp-options']),
    ('delete_vif_dhcp_options_client_id', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcp-options', 'client-id']),
    ('delete_vif_dhcp_options_default_route_distance', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcp-options', 'default-route-distance']),
    ('delete_vif_dhcp_options_host_name', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcp-options', 'host-name']),
    ('delete_vif_dhcp_options_mtu', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcp-options', 'mtu']),
    ('delete_vif_dhcp_options_no_default_route', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcp-options', 'no-default-route']),
    ('delete_vif_dhcp_options_reject', ('veth0', '100', '192.0.2.1'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcp-options', 'reject', '192.0.2.1']),
    ('delete_vif_dhcp_options_user_class', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcp-options', 'user-class']),
    ('delete_vif_dhcp_options_vendor_class_id', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcp-options', 'vendor-class-id']),
    ('delete_vif_dhcpv6_options', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options']),
    ('delete_vif_dhcpv6_options_duid', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'duid']),
    ('delete_vif_dhcpv6_options_no_release', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'no-release']),
    ('delete_vif_dhcpv6_options_parameters_only', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'parameters-only']),
    ('delete_vif_dhcpv6_options_pd', ('veth0', '100', '0'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'pd', '0']),
    ('delete_vif_dhcpv6_options_pd_interface', ('veth0', '100', '0', 'dum0'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('delete_vif_dhcpv6_options_pd_interface_address', ('veth0', '100', '0', 'dum0'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address']),
    ('delete_vif_dhcpv6_options_pd_interface_sla_id', ('veth0', '100', '0', 'dum0'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id']),
    ('delete_vif_dhcpv6_options_pd_length', ('veth0', '100', '0'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'length']),
    ('delete_vif_dhcpv6_options_rapid_commit', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'rapid-commit']),
    ('delete_vif_dhcpv6_options_temporary', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'temporary']),
    ('delete_vif_disable', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'disable']),
    ('delete_vif_disable_link_detect', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'disable-link-detect']),
    ('delete_vif_egress_qos', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'egress-qos']),
    ('delete_vif_ingress_qos', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ingress-qos']),
    ('delete_vif_ip', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ip']),
    ('delete_vif_ip_adjust_mss', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ip', 'adjust-mss']),
    ('delete_vif_ip_arp_cache_timeout', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ip', 'arp-cache-timeout']),
    ('delete_vif_ip_disable_arp_filter', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ip', 'disable-arp-filter']),
    ('delete_vif_ip_disable_forwarding', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ip', 'disable-forwarding']),
    ('delete_vif_ip_enable_arp_accept', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ip', 'enable-arp-accept']),
    ('delete_vif_ip_enable_arp_announce', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ip', 'enable-arp-announce']),
    ('delete_vif_ip_enable_arp_ignore', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ip', 'enable-arp-ignore']),
    ('delete_vif_ip_enable_directed_broadcast', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ip', 'enable-directed-broadcast']),
    ('delete_vif_ip_enable_proxy_arp', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ip', 'enable-proxy-arp']),
    ('delete_vif_ip_proxy_arp_pvlan', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ip', 'proxy-arp-pvlan']),
    ('delete_vif_ip_source_validation', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ip', 'source-validation']),
    ('delete_vif_ipv6', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ipv6']),
    ('delete_vif_ipv6_accept_dad', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ipv6', 'accept-dad']),
    ('delete_vif_ipv6_address', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ipv6', 'address']),
    ('delete_vif_ipv6_address_autoconf', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ipv6', 'address', 'autoconf']),
    ('delete_vif_ipv6_address_eui64', ('veth0', '100', '2001:db8:1::/64'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('delete_vif_ipv6_address_no_default_link_local', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ipv6', 'address', 'no-default-link-local']),
    ('delete_vif_ipv6_adjust_mss', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ipv6', 'adjust-mss']),
    ('delete_vif_ipv6_base_reachable_time', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ipv6', 'base-reachable-time']),
    ('delete_vif_ipv6_disable_forwarding', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ipv6', 'disable-forwarding']),
    ('delete_vif_ipv6_dup_addr_detect_transmits', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ipv6', 'dup-addr-detect-transmits']),
    ('delete_vif_ipv6_source_validation', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ipv6', 'source-validation']),
    ('delete_vif_mac', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'mac']),
    ('delete_vif_mirror', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'mirror']),
    ('delete_vif_mirror_egress', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'mirror', 'egress']),
    ('delete_vif_mirror_ingress', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'mirror', 'ingress']),
    ('delete_vif_mtu', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'mtu']),
    ('delete_vif_redirect', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'redirect']),
    ('delete_vif_s', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200']),
    ('delete_vif_s_address', ('veth0', '200', '192.0.2.1/24'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'address', '192.0.2.1/24']),
    ('delete_vif_s_description', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'description']),
    ('delete_vif_s_dhcp_options', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcp-options']),
    ('delete_vif_s_dhcp_options_client_id', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcp-options', 'client-id']),
    ('delete_vif_s_dhcp_options_default_route_distance', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcp-options', 'default-route-distance']),
    ('delete_vif_s_dhcp_options_host_name', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcp-options', 'host-name']),
    ('delete_vif_s_dhcp_options_mtu', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcp-options', 'mtu']),
    ('delete_vif_s_dhcp_options_no_default_route', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcp-options', 'no-default-route']),
    ('delete_vif_s_dhcp_options_reject', ('veth0', '200', '192.0.2.1'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcp-options', 'reject', '192.0.2.1']),
    ('delete_vif_s_dhcp_options_user_class', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcp-options', 'user-class']),
    ('delete_vif_s_dhcp_options_vendor_class_id', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcp-options', 'vendor-class-id']),
    ('delete_vif_s_dhcpv6_options', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options']),
    ('delete_vif_s_dhcpv6_options_duid', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'duid']),
    ('delete_vif_s_dhcpv6_options_no_release', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'no-release']),
    ('delete_vif_s_dhcpv6_options_parameters_only', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'parameters-only']),
    ('delete_vif_s_dhcpv6_options_pd', ('veth0', '200', '0'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0']),
    ('delete_vif_s_dhcpv6_options_pd_interface', ('veth0', '200', '0', 'dum0'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('delete_vif_s_dhcpv6_options_pd_interface_address', ('veth0', '200', '0', 'dum0'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address']),
    ('delete_vif_s_dhcpv6_options_pd_interface_sla_id', ('veth0', '200', '0', 'dum0'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id']),
    ('delete_vif_s_dhcpv6_options_pd_length', ('veth0', '200', '0'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'length']),
    ('delete_vif_s_dhcpv6_options_rapid_commit', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'rapid-commit']),
    ('delete_vif_s_dhcpv6_options_temporary', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'temporary']),
    ('delete_vif_s_disable', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'disable']),
    ('delete_vif_s_disable_link_detect', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'disable-link-detect']),
    ('delete_vif_s_ip', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ip']),
    ('delete_vif_s_ip_adjust_mss', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ip', 'adjust-mss']),
    ('delete_vif_s_ip_arp_cache_timeout', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ip', 'arp-cache-timeout']),
    ('delete_vif_s_ip_disable_arp_filter', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ip', 'disable-arp-filter']),
    ('delete_vif_s_ip_disable_forwarding', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ip', 'disable-forwarding']),
    ('delete_vif_s_ip_enable_arp_accept', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ip', 'enable-arp-accept']),
    ('delete_vif_s_ip_enable_arp_announce', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ip', 'enable-arp-announce']),
    ('delete_vif_s_ip_enable_arp_ignore', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ip', 'enable-arp-ignore']),
    ('delete_vif_s_ip_enable_directed_broadcast', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ip', 'enable-directed-broadcast']),
    ('delete_vif_s_ip_enable_proxy_arp', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ip', 'enable-proxy-arp']),
    ('delete_vif_s_ip_proxy_arp_pvlan', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ip', 'proxy-arp-pvlan']),
    ('delete_vif_s_ip_source_validation', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ip', 'source-validation']),
    ('delete_vif_s_ipv6', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ipv6']),
    ('delete_vif_s_ipv6_accept_dad', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ipv6', 'accept-dad']),
    ('delete_vif_s_ipv6_address', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ipv6', 'address']),
    ('delete_vif_s_ipv6_address_autoconf', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ipv6', 'address', 'autoconf']),
    ('delete_vif_s_ipv6_address_eui64', ('veth0', '200', '2001:db8:1::/64'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('delete_vif_s_ipv6_address_no_default_link_local', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ipv6', 'address', 'no-default-link-local']),
    ('delete_vif_s_ipv6_adjust_mss', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ipv6', 'adjust-mss']),
    ('delete_vif_s_ipv6_base_reachable_time', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ipv6', 'base-reachable-time']),
    ('delete_vif_s_ipv6_disable_forwarding', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ipv6', 'disable-forwarding']),
    ('delete_vif_s_ipv6_dup_addr_detect_transmits', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ipv6', 'dup-addr-detect-transmits']),
    ('delete_vif_s_ipv6_source_validation', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ipv6', 'source-validation']),
    ('delete_vif_s_mac', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'mac']),
    ('delete_vif_s_mirror', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'mirror']),
    ('delete_vif_s_mirror_egress', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'mirror', 'egress']),
    ('delete_vif_s_mirror_ingress', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'mirror', 'ingress']),
    ('delete_vif_s_mtu', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'mtu']),
    ('delete_vif_s_protocol', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'protocol']),
    ('delete_vif_s_redirect', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'redirect']),
    ('delete_vif_s_vrf', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vrf']),
    ('delete_vif_vrf', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'vrf']),
    ('set_dhcp_options_client_id', ('veth0', 'client1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcp-options', 'client-id', 'client1']),
    ('set_dhcp_options_default_route_distance', ('veth0', '10'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcp-options', 'default-route-distance', '10']),
    ('set_dhcp_options_host_name', ('veth0', 'host1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcp-options', 'host-name', 'host1']),
    ('set_dhcp_options_mtu', ('veth0',), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcp-options', 'mtu']),
    ('set_dhcp_options_no_default_route', ('veth0',), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcp-options', 'no-default-route']),
    ('set_dhcp_options_reject', ('veth0', '192.0.2.1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcp-options', 'reject', '192.0.2.1']),
    ('set_dhcp_options_user_class', ('veth0', 'class1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcp-options', 'user-class', 'class1']),
    ('set_dhcp_options_vendor_class_id', ('veth0', 'vendor1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcp-options', 'vendor-class-id', 'vendor1']),
    ('set_dhcpv6_options_duid', ('veth0', '00:01'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'duid', '00:01']),
    ('set_dhcpv6_options_no_release', ('veth0',), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'no-release']),
    ('set_dhcpv6_options_parameters_only', ('veth0',), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'parameters-only']),
    ('set_dhcpv6_options_pd', ('veth0', '0'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'pd', '0']),
    ('set_dhcpv6_options_pd_interface', ('veth0', '0', 'dum0'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('set_dhcpv6_options_pd_interface_address', ('veth0', '0', 'dum0', '1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address', '1']),
    ('set_dhcpv6_options_pd_interface_sla_id', ('veth0', '0', 'dum0', '2'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id', '2']),
    ('set_dhcpv6_options_pd_length', ('veth0', '0', '56'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'pd', '0', 'length', '56']),
    ('set_dhcpv6_options_rapid_commit', ('veth0',), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'rapid-commit']),
    ('set_dhcpv6_options_temporary', ('veth0',), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'temporary']),
    ('set_interface_address', ('veth0', '192.0.2.1/24'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'address', '192.0.2.1/24']),
    ('set_interface_description', ('veth0', 'uplink'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'description', 'uplink']),
    ('set_interface_disable', ('veth0',), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'disable']),
    ('set_interface_mtu', ('veth0', '1500'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'mtu', '1500']),
    ('set_interface_vrf', ('veth0', 'red'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vrf', 'red']),
    ('set_peer_interface', ('veth0', 'veth1'), 'set', ['interfaces', 'virtual-ethernet', 'veth1', 'peer-name', 'veth0']),
    ('set_peer_name', ('veth0', 'veth1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'peer-name', 'veth1']),
    ('set_vif', ('veth0', '100'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100']),
    ('set_vif_address', ('veth0', '100', '192.0.2.1/24'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'address', '192.0.2.1/24']),
    ('set_vif_c', ('veth0', '200', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30']),
    ('set_vif_c_address', ('veth0', '200', '30', '192.0.2.1/24'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'address', '192.0.2.1/24']),
    ('set_vif_c_description', ('veth0', '200', '30', 'uplink'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'description', 'uplink']),
    ('set_vif_c_dhcp_options_client_id', ('veth0', '200', '30', 'client1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'client-id', 'client1']),
    ('set_vif_c_dhcp_options_default_route_distance', ('veth0', '200', '30', '10'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'default-route-distance', '10']),
    ('set_vif_c_dhcp_options_host_name', ('veth0', '200', '30', 'host1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'host-name', 'host1']),
    ('set_vif_c_dhcp_options_mtu', ('veth0', '200', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'mtu']),
    ('set_vif_c_dhcp_options_no_default_route', ('veth0', '200', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'no-default-route']),
    ('set_vif_c_dhcp_options_reject', ('veth0', '200', '30', '192.0.2.1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'reject', '192.0.2.1']),
    ('set_vif_c_dhcp_options_user_class', ('veth0', '200', '30', 'class1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'user-class', 'class1']),
    ('set_vif_c_dhcp_options_vendor_class_id', ('veth0', '200', '30', 'vendor1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'vendor-class-id', 'vendor1']),
    ('set_vif_c_dhcpv6_options_duid', ('veth0', '200', '30', '00:01'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'duid', '00:01']),
    ('set_vif_c_dhcpv6_options_no_release', ('veth0', '200', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-release']),
    ('set_vif_c_dhcpv6_options_parameters_only', ('veth0', '200', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'parameters-only']),
    ('set_vif_c_dhcpv6_options_pd', ('veth0', '200', '30', '0'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0']),
    ('set_vif_c_dhcpv6_options_pd_interface', ('veth0', '200', '30', '0', 'dum0'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('set_vif_c_dhcpv6_options_pd_interface_address', ('veth0', '200', '30', '0', 'dum0', '1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address', '1']),
    ('set_vif_c_dhcpv6_options_pd_interface_sla_id', ('veth0', '200', '30', '0', 'dum0', '2'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id', '2']),
    ('set_vif_c_dhcpv6_options_pd_length', ('veth0', '200', '30', '0', '56'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'length', '56']),
    ('set_vif_c_dhcpv6_options_rapid_commit', ('veth0', '200', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'rapid-commit']),
    ('set_vif_c_dhcpv6_options_temporary', ('veth0', '200', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'temporary']),
    ('set_vif_c_disable', ('veth0', '200', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'disable']),
    ('set_vif_c_disable_link_detect', ('veth0', '200', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'disable-link-detect']),
    ('set_vif_c_ip_adjust_mss', ('veth0', '200', '30', '1400'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'adjust-mss', '1400']),
    ('set_vif_c_ip_arp_cache_timeout', ('veth0', '200', '30', '300'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'arp-cache-timeout', '300']),
    ('set_vif_c_ip_disable_arp_filter', ('veth0', '200', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'disable-arp-filter']),
    ('set_vif_c_ip_disable_forwarding', ('veth0', '200', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'disable-forwarding']),
    ('set_vif_c_ip_enable_arp_accept', ('veth0', '200', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-accept']),
    ('set_vif_c_ip_enable_arp_announce', ('veth0', '200', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-announce']),
    ('set_vif_c_ip_enable_arp_ignore', ('veth0', '200', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-ignore']),
    ('set_vif_c_ip_enable_directed_broadcast', ('veth0', '200', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-directed-broadcast']),
    ('set_vif_c_ip_enable_proxy_arp', ('veth0', '200', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-proxy-arp']),
    ('set_vif_c_ip_proxy_arp_pvlan', ('veth0', '200', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'proxy-arp-pvlan']),
    ('set_vif_c_ip_source_validation', ('veth0', '200', '30', 'strict'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'source-validation', 'strict']),
    ('set_vif_c_ipv6_accept_dad', ('veth0', '200', '30', '1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'accept-dad', '1']),
    ('set_vif_c_ipv6_address_autoconf', ('veth0', '200', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'autoconf']),
    ('set_vif_c_ipv6_address_eui64', ('veth0', '200', '30', '2001:db8:1::/64'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('set_vif_c_ipv6_address_no_default_link_local', ('veth0', '200', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'no-default-link-local']),
    ('set_vif_c_ipv6_adjust_mss', ('veth0', '200', '30', '1400'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'adjust-mss', '1400']),
    ('set_vif_c_ipv6_base_reachable_time', ('veth0', '200', '30', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'base-reachable-time', '30']),
    ('set_vif_c_ipv6_disable_forwarding', ('veth0', '200', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'disable-forwarding']),
    ('set_vif_c_ipv6_dup_addr_detect_transmits', ('veth0', '200', '30', '1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'dup-addr-detect-transmits', '1']),
    ('set_vif_c_ipv6_source_validation', ('veth0', '200', '30', 'strict'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'source-validation', 'strict']),
    ('set_vif_c_mac', ('veth0', '200', '30', '00:53:00:00:00:01'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'mac', '00:53:00:00:00:01']),
    ('set_vif_c_mirror_egress', ('veth0', '200', '30', 'eth2'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'mirror', 'egress', 'eth2']),
    ('set_vif_c_mirror_ingress', ('veth0', '200', '30', 'eth2'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'mirror', 'ingress', 'eth2']),
    ('set_vif_c_mtu', ('veth0', '200', '30', '1500'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'mtu', '1500']),
    ('set_vif_c_redirect', ('veth0', '200', '30', 'eth2'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'redirect', 'eth2']),
    ('set_vif_c_vrf', ('veth0', '200', '30', 'red'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'vrf', 'red']),
    ('set_vif_description', ('veth0', '100', 'uplink'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'description', 'uplink']),
    ('set_vif_dhcp_options_client_id', ('veth0', '100', 'client1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcp-options', 'client-id', 'client1']),
    ('set_vif_dhcp_options_default_route_distance', ('veth0', '100', '10'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcp-options', 'default-route-distance', '10']),
    ('set_vif_dhcp_options_host_name', ('veth0', '100', 'host1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcp-options', 'host-name', 'host1']),
    ('set_vif_dhcp_options_mtu', ('veth0', '100'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcp-options', 'mtu']),
    ('set_vif_dhcp_options_no_default_route', ('veth0', '100'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcp-options', 'no-default-route']),
    ('set_vif_dhcp_options_reject', ('veth0', '100', '192.0.2.1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcp-options', 'reject', '192.0.2.1']),
    ('set_vif_dhcp_options_user_class', ('veth0', '100', 'class1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcp-options', 'user-class', 'class1']),
    ('set_vif_dhcp_options_vendor_class_id', ('veth0', '100', 'vendor1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcp-options', 'vendor-class-id', 'vendor1']),
    ('set_vif_dhcpv6_options_duid', ('veth0', '100', '00:01'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'duid', '00:01']),
    ('set_vif_dhcpv6_options_no_release', ('veth0', '100'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'no-release']),
    ('set_vif_dhcpv6_options_parameters_only', ('veth0', '100'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'parameters-only']),
    ('set_vif_dhcpv6_options_pd', ('veth0', '100', '0'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'pd', '0']),
    ('set_vif_dhcpv6_options_pd_interface', ('veth0', '100', '0', 'dum0'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('set_vif_dhcpv6_options_pd_interface_address', ('veth0', '100', '0', 'dum0', '1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address', '1']),
    ('set_vif_dhcpv6_options_pd_interface_sla_id', ('veth0', '100', '0', 'dum0', '2'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id', '2']),
    ('set_vif_dhcpv6_options_pd_length', ('veth0', '100', '0', '56'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'length', '56']),
    ('set_vif_dhcpv6_options_rapid_commit', ('veth0', '100'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'rapid-commit']),
    ('set_vif_dhcpv6_options_temporary', ('veth0', '100'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'temporary']),
    ('set_vif_disable', ('veth0', '100'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'disable']),
    ('set_vif_disable_link_detect', ('veth0', '100'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'disable-link-detect']),
    ('set_vif_egress_qos', ('veth0', '100', '0:1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'egress-qos', '0:1']),
    ('set_vif_ingress_qos', ('veth0', '100', '0:1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ingress-qos', '0:1']),
    ('set_vif_ip_adjust_mss', ('veth0', '100', '1400'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ip', 'adjust-mss', '1400']),
    ('set_vif_ip_arp_cache_timeout', ('veth0', '100', '300'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ip', 'arp-cache-timeout', '300']),
    ('set_vif_ip_disable_arp_filter', ('veth0', '100'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ip', 'disable-arp-filter']),
    ('set_vif_ip_disable_forwarding', ('veth0', '100'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ip', 'disable-forwarding']),
    ('set_vif_ip_enable_arp_accept', ('veth0', '100'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ip', 'enable-arp-accept']),
    ('set_vif_ip_enable_arp_announce', ('veth0', '100'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ip', 'enable-arp-announce']),
    ('set_vif_ip_enable_arp_ignore', ('veth0', '100'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ip', 'enable-arp-ignore']),
    ('set_vif_ip_enable_directed_broadcast', ('veth0', '100'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ip', 'enable-directed-broadcast']),
    ('set_vif_ip_enable_proxy_arp', ('veth0', '100'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ip', 'enable-proxy-arp']),
    ('set_vif_ip_proxy_arp_pvlan', ('veth0', '100'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ip', 'proxy-arp-pvlan']),
    ('set_vif_ip_source_validation', ('veth0', '100', 'strict'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ip', 'source-validation', 'strict']),
    ('set_vif_ipv6_accept_dad', ('veth0', '100', '1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ipv6', 'accept-dad', '1']),
    ('set_vif_ipv6_address_autoconf', ('veth0', '100'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ipv6', 'address', 'autoconf']),
    ('set_vif_ipv6_address_eui64', ('veth0', '100', '2001:db8:1::/64'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('set_vif_ipv6_address_no_default_link_local', ('veth0', '100'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ipv6', 'address', 'no-default-link-local']),
    ('set_vif_ipv6_adjust_mss', ('veth0', '100', '1400'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ipv6', 'adjust-mss', '1400']),
    ('set_vif_ipv6_base_reachable_time', ('veth0', '100', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ipv6', 'base-reachable-time', '30']),
    ('set_vif_ipv6_disable_forwarding', ('veth0', '100'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ipv6', 'disable-forwarding']),
    ('set_vif_ipv6_dup_addr_detect_transmits', ('veth0', '100', '1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ipv6', 'dup-addr-detect-transmits', '1']),
    ('set_vif_ipv6_source_validation', ('veth0', '100', 'strict'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ipv6', 'source-validation', 'strict']),
    ('set_vif_mac', ('veth0', '100', '00:53:00:00:00:01'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'mac', '00:53:00:00:00:01']),
    ('set_vif_mirror_egress', ('veth0', '100', 'eth2'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'mirror', 'egress', 'eth2']),
    ('set_vif_mirror_ingress', ('veth0', '100', 'eth2'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'mirror', 'ingress', 'eth2']),
    ('set_vif_mtu', ('veth0', '100', '1500'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'mtu', '1500']),
    ('set_vif_redirect', ('veth0', '100', 'eth2'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'redirect', 'eth2']),
    ('set_vif_s', ('veth0', '200'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200']),
    ('set_vif_s_address', ('veth0', '200', '192.0.2.1/24'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'address', '192.0.2.1/24']),
    ('set_vif_s_description', ('veth0', '200', 'uplink'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'description', 'uplink']),
    ('set_vif_s_dhcp_options_client_id', ('veth0', '200', 'client1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcp-options', 'client-id', 'client1']),
    ('set_vif_s_dhcp_options_default_route_distance', ('veth0', '200', '10'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcp-options', 'default-route-distance', '10']),
    ('set_vif_s_dhcp_options_host_name', ('veth0', '200', 'host1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcp-options', 'host-name', 'host1']),
    ('set_vif_s_dhcp_options_mtu', ('veth0', '200'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcp-options', 'mtu']),
    ('set_vif_s_dhcp_options_no_default_route', ('veth0', '200'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcp-options', 'no-default-route']),
    ('set_vif_s_dhcp_options_reject', ('veth0', '200', '192.0.2.1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcp-options', 'reject', '192.0.2.1']),
    ('set_vif_s_dhcp_options_user_class', ('veth0', '200', 'class1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcp-options', 'user-class', 'class1']),
    ('set_vif_s_dhcp_options_vendor_class_id', ('veth0', '200', 'vendor1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcp-options', 'vendor-class-id', 'vendor1']),
    ('set_vif_s_dhcpv6_options_duid', ('veth0', '200', '00:01'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'duid', '00:01']),
    ('set_vif_s_dhcpv6_options_no_release', ('veth0', '200'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'no-release']),
    ('set_vif_s_dhcpv6_options_parameters_only', ('veth0', '200'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'parameters-only']),
    ('set_vif_s_dhcpv6_options_pd', ('veth0', '200', '0'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0']),
    ('set_vif_s_dhcpv6_options_pd_interface', ('veth0', '200', '0', 'dum0'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('set_vif_s_dhcpv6_options_pd_interface_address', ('veth0', '200', '0', 'dum0', '1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address', '1']),
    ('set_vif_s_dhcpv6_options_pd_interface_sla_id', ('veth0', '200', '0', 'dum0', '2'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id', '2']),
    ('set_vif_s_dhcpv6_options_pd_length', ('veth0', '200', '0', '56'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'length', '56']),
    ('set_vif_s_dhcpv6_options_rapid_commit', ('veth0', '200'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'rapid-commit']),
    ('set_vif_s_dhcpv6_options_temporary', ('veth0', '200'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'temporary']),
    ('set_vif_s_disable', ('veth0', '200'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'disable']),
    ('set_vif_s_disable_link_detect', ('veth0', '200'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'disable-link-detect']),
    ('set_vif_s_ip_adjust_mss', ('veth0', '200', '1400'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ip', 'adjust-mss', '1400']),
    ('set_vif_s_ip_arp_cache_timeout', ('veth0', '200', '300'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ip', 'arp-cache-timeout', '300']),
    ('set_vif_s_ip_disable_arp_filter', ('veth0', '200'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ip', 'disable-arp-filter']),
    ('set_vif_s_ip_disable_forwarding', ('veth0', '200'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ip', 'disable-forwarding']),
    ('set_vif_s_ip_enable_arp_accept', ('veth0', '200'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ip', 'enable-arp-accept']),
    ('set_vif_s_ip_enable_arp_announce', ('veth0', '200'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ip', 'enable-arp-announce']),
    ('set_vif_s_ip_enable_arp_ignore', ('veth0', '200'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ip', 'enable-arp-ignore']),
    ('set_vif_s_ip_enable_directed_broadcast', ('veth0', '200'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ip', 'enable-directed-broadcast']),
    ('set_vif_s_ip_enable_proxy_arp', ('veth0', '200'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ip', 'enable-proxy-arp']),
    ('set_vif_s_ip_proxy_arp_pvlan', ('veth0', '200'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ip', 'proxy-arp-pvlan']),
    ('set_vif_s_ip_source_validation', ('veth0', '200', 'strict'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ip', 'source-validation', 'strict']),
    ('set_vif_s_ipv6_accept_dad', ('veth0', '200', '1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ipv6', 'accept-dad', '1']),
    ('set_vif_s_ipv6_address_autoconf', ('veth0', '200'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ipv6', 'address', 'autoconf']),
    ('set_vif_s_ipv6_address_eui64', ('veth0', '200', '2001:db8:1::/64'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('set_vif_s_ipv6_address_no_default_link_local', ('veth0', '200'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ipv6', 'address', 'no-default-link-local']),
    ('set_vif_s_ipv6_adjust_mss', ('veth0', '200', '1400'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ipv6', 'adjust-mss', '1400']),
    ('set_vif_s_ipv6_base_reachable_time', ('veth0', '200', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ipv6', 'base-reachable-time', '30']),
    ('set_vif_s_ipv6_disable_forwarding', ('veth0', '200'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ipv6', 'disable-forwarding']),
    ('set_vif_s_ipv6_dup_addr_detect_transmits', ('veth0', '200', '1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ipv6', 'dup-addr-detect-transmits', '1']),
    ('set_vif_s_ipv6_source_validation', ('veth0', '200', 'strict'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ipv6', 'source-validation', 'strict']),
    ('set_vif_s_mac', ('veth0', '200', '00:53:00:00:00:01'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'mac', '00:53:00:00:00:01']),
    ('set_vif_s_mirror_egress', ('veth0', '200', 'eth2'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'mirror', 'egress', 'eth2']),
    ('set_vif_s_mirror_ingress', ('veth0', '200', 'eth2'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'mirror', 'ingress', 'eth2']),
    ('set_vif_s_mtu', ('veth0', '200', '1500'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'mtu', '1500']),
    ('set_vif_s_protocol', ('veth0', '200', '802.1q'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'protocol', '802.1q']),
    ('set_vif_s_redirect', ('veth0', '200', 'eth2'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'redirect', 'eth2']),
    ('set_vif_s_vrf', ('veth0', '200', 'red'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vrf', 'red']),
    ('set_vif_vrf', ('veth0', '100', 'red'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'vrf', 'red']),
]

V15_ONLY_CASES = [
    ('delete_dhcpv6_options_no_request_dns', ('veth0',), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'no-request-dns']),
    ('delete_dhcpv6_options_no_request_domain_name', ('veth0',), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'no-request-domain-name']),
    ('delete_netns', ('veth0',), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'netns']),
    ('delete_vif_c_dhcpv6_options_no_request_dns', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-request-dns']),
    ('delete_vif_c_dhcpv6_options_no_request_domain_name', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-request-domain-name']),
    ('delete_vif_c_ipv6_address_interface_identifier', ('veth0', '200', '30'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'interface-identifier']),
    ('delete_vif_dhcpv6_options_no_request_dns', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'no-request-dns']),
    ('delete_vif_dhcpv6_options_no_request_domain_name', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'no-request-domain-name']),
    ('delete_vif_ipv6_address_interface_identifier', ('veth0', '100'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ipv6', 'address', 'interface-identifier']),
    ('delete_vif_s_dhcpv6_options_no_request_dns', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'no-request-dns']),
    ('delete_vif_s_dhcpv6_options_no_request_domain_name', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'no-request-domain-name']),
    ('delete_vif_s_ipv6_address_interface_identifier', ('veth0', '200'), 'delete', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ipv6', 'address', 'interface-identifier']),
    ('set_dhcpv6_options_no_request_dns', ('veth0',), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'no-request-dns']),
    ('set_dhcpv6_options_no_request_domain_name', ('veth0',), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'dhcpv6-options', 'no-request-domain-name']),
    ('set_netns', ('veth0', 'ns1'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'netns', 'ns1']),
    ('set_vif_c_dhcpv6_options_no_request_dns', ('veth0', '200', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-request-dns']),
    ('set_vif_c_dhcpv6_options_no_request_domain_name', ('veth0', '200', '30'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-request-domain-name']),
    ('set_vif_c_ipv6_address_interface_identifier', ('veth0', '200', '30', '::1:2'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'interface-identifier', '::1:2']),
    ('set_vif_dhcpv6_options_no_request_dns', ('veth0', '100'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'no-request-dns']),
    ('set_vif_dhcpv6_options_no_request_domain_name', ('veth0', '100'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'dhcpv6-options', 'no-request-domain-name']),
    ('set_vif_ipv6_address_interface_identifier', ('veth0', '100', '::1:2'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif', '100', 'ipv6', 'address', 'interface-identifier', '::1:2']),
    ('set_vif_s_dhcpv6_options_no_request_dns', ('veth0', '200'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'no-request-dns']),
    ('set_vif_s_dhcpv6_options_no_request_domain_name', ('veth0', '200'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'dhcpv6-options', 'no-request-domain-name']),
    ('set_vif_s_ipv6_address_interface_identifier', ('veth0', '200', '::1:2'), 'set', ['interfaces', 'virtual-ethernet', 'veth0', 'vif-s', '200', 'ipv6', 'address', 'interface-identifier', '::1:2']),
]


@pytest.mark.parametrize("version", ["1.4", "1.5", ROLLING])
@pytest.mark.parametrize("method,args,op,expected_path", COMMON_CASES, ids=[c[0] for c in COMMON_CASES])
def test_common_paths(version, method, args, op, expected_path):
    _run(version, method, args, op, expected_path)


@pytest.mark.parametrize("version", ["1.5", ROLLING])
@pytest.mark.parametrize("method,args,op,expected_path", V15_ONLY_CASES, ids=[c[0] for c in V15_ONLY_CASES])
def test_v15_only_paths(version, method, args, op, expected_path):
    _run(version, method, args, op, expected_path)


@pytest.mark.parametrize("method,args,op,expected_path", V15_ONLY_CASES, ids=[c[0] for c in V15_ONLY_CASES])
def test_v15_only_ops_raise_on_14(method, args, op, expected_path):
    builder = VirtualEthernetInterfaceBuilderMixin(version="1.4.3")
    with pytest.raises(ValueError, match="not supported on this device"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def _ops(cls):
    return {
        name: [p for p in inspect.signature(fn).parameters if p != "self"]
        for name, fn in inspect.getmembers(cls, inspect.isfunction)
        if re.match(r"(set|delete|create)_", name)
    }


def test_every_builder_op_has_a_golden_row():
    rows = [c[0] for c in COMMON_CASES + V15_ONLY_CASES]
    assert len(rows) == len(set(rows))
    assert set(_ops(VirtualEthernetInterfaceBuilderMixin)) == set(rows)


def test_v15_only_rows_are_exactly_the_versioned_leaves():
    assert {c[0] for c in V15_ONLY_CASES} == {
        f"{verb}_{name}"
        for verb in ("set", "delete")
        for name in (
            ["netns"]
            + [f"{level}dhcpv6_options_no_request_{what}" for level in ("", "vif_", "vif_s_", "vif_c_")
               for what in ("dns", "domain_name")]
            + [f"{level}ipv6_address_interface_identifier" for level in ("vif_", "vif_s_", "vif_c_")]
        )
    }


OWN_OPS = {
    "set_peer_name", "delete_peer_name",
    "set_peer_interface", "delete_peer_interface",
    "set_netns", "delete_netns",
    # A bare `dhcpv6-options pd <id>` commits on a virtual-ethernet vif, vif-s and vif-c
    # (on pseudo-ethernet only on the interface itself).
    "set_vif_dhcpv6_options_pd", "set_vif_s_dhcpv6_options_pd", "set_vif_c_dhcpv6_options_pd",
}
# Pseudo-ethernet ops with no virtual-ethernet counterpart: a bare interface
# node (the lab refuses one without peer-name), pseudo-ethernet's own leaves,
# and the interface-level leaves the virtual-ethernet lab tree does not have.
PSEUDO_ETHERNET_ONLY = re.compile(
    r"set_interface"
    r"|(set|delete)_(source_interface|mode|anycast_gateway)"
    r"|(set|delete)_(interface_mac|disable_link_detect|redirect|mirror(_ingress|_egress)?|ip(_.+)?|ipv6(_.+)?)"
)


def test_shared_leaves_use_the_pseudo_ethernet_op_names_and_signatures():
    """The screen drives the type through the ethernet save-ops pseudo-ethernet uses."""
    own = _ops(VirtualEthernetInterfaceBuilderMixin)
    pseudo = _ops(PseudoEthernetInterfaceBuilderMixin)
    assert set(own) - set(pseudo) == OWN_OPS
    absent = {name for name in pseudo if name not in own}
    assert absent == {name for name in pseudo if PSEUDO_ETHERNET_ONLY.fullmatch(name)}
    assert not [name for name in absent if name.startswith(("set_vif", "delete_vif"))]
    for name in set(own) & set(pseudo):
        assert own[name] == pseudo[name], name
    # The historical interface_ prefix on the five interface-level leaves.
    for leaf in ("address", "description", "mtu", "vrf", "disable"):
        assert f"set_interface_{leaf}" in own and f"set_{leaf}" not in own
    assert "delete_interface" in own and "set_interface" not in own


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_shared_ops_emit_the_pseudo_ethernet_path_under_virtual_ethernet(version):
    pseudo_ops = _ops(PseudoEthernetInterfaceBuilderMixin)
    cases = COMMON_CASES + (V15_ONLY_CASES if version == ROLLING else [])
    checked = 0
    for method, args, op, expected_path in cases:
        if method not in pseudo_ops:
            continue
        builder = PseudoEthernetInterfaceBuilderMixin(version=version)
        getattr(builder, method)(*args)
        (item,) = builder.get_operations()
        assert item["op"] == op
        assert item["path"] == ["interfaces", "pseudo-ethernet"] + expected_path[2:], method
        checked += 1
    assert checked == len(cases) - len([c for c in cases if c[0] in OWN_OPS])


@pytest.mark.parametrize("method,args,leaf", [
    ("set_vif_ip_adjust_mss", ("veth0", "100"), ["vif", "100", "ip", "adjust-mss"]),
    ("set_vif_ipv6_adjust_mss", ("veth0", "100"), ["vif", "100", "ipv6", "adjust-mss"]),
    ("set_vif_s_ipv6_adjust_mss", ("veth0", "200"), ["vif-s", "200", "ipv6", "adjust-mss"]),
    ("set_vif_c_ip_adjust_mss", ("veth0", "200", "30"), ["vif-s", "200", "vif-c", "30", "ip", "adjust-mss"]),
])
def test_adjust_mss_keyword_is_the_value_of_the_one_leaf(method, args, leaf):
    """``adjust-mss`` is one value leaf: the keyword rides the value op."""
    builder = VirtualEthernetInterfaceBuilderMixin(version="1.4.3")
    getattr(builder, method)(*args, "clamp-mss-to-pmtu")
    assert [(item["op"], item["path"]) for item in builder.get_operations()] == [
        ("set", BASE + ["veth0"] + leaf + ["clamp-mss-to-pmtu"]),
    ]
    assert not [name for name in _ops(VirtualEthernetInterfaceBuilderMixin) if "clamp" in name]


# ==================== The pair ====================


def test_a_pair_is_both_ends_naming_each_other_in_one_batch():
    builder = VirtualEthernetInterfaceBuilderMixin(version="1.4.3")
    builder.set_peer_name("veth0", "veth1").set_peer_interface("veth0", "veth1")
    assert [(item["op"], item["path"]) for item in builder.get_operations()] == [
        ("set", BASE + ["veth0", "peer-name", "veth1"]),
        ("set", BASE + ["veth1", "peer-name", "veth0"]),
    ]


def test_deleting_a_pair_is_both_ends_in_one_batch():
    builder = VirtualEthernetInterfaceBuilderMixin(version=ROLLING)
    builder.delete_interface("veth0").delete_peer_interface("veth0", "veth1")
    assert [(item["op"], item["path"]) for item in builder.get_operations()] == [
        ("delete", BASE + ["veth0"]),
        ("delete", BASE + ["veth1"]),
    ]


def test_re_pairing_is_one_batch():
    """Lab: ``set A peer-name C`` + ``set C peer-name A`` + ``delete B`` commits."""
    builder = VirtualEthernetInterfaceBuilderMixin(version=ROLLING)
    builder.set_peer_name("veth0", "veth2").set_peer_interface("veth0", "veth2").delete_peer_interface("veth0", "veth1")
    assert [(item["op"], item["path"]) for item in builder.get_operations()] == [
        ("set", BASE + ["veth0", "peer-name", "veth2"]),
        ("set", BASE + ["veth2", "peer-name", "veth0"]),
        ("delete", BASE + ["veth1"]),
    ]


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
@pytest.mark.parametrize("op", ["set_peer_name", "set_peer_interface", "delete_peer_interface"])
@pytest.mark.parametrize("peer", [
    "eth0", "veth1a", "veth1\n", "veth", "vethX", "", " veth1", "veth1 ", "VETH1", "veth1.100", "veth1;x",
    "veth1 peer-name veth0", "peth1",
])
def test_peer_ops_reject_a_name_the_lab_regex_refuses(version, op, peer):
    builder = VirtualEthernetInterfaceBuilderMixin(version=version)
    with pytest.raises(ValueError, match="peer-name must be a vethN interface name"):
        getattr(builder, op)("veth0", peer)
    assert builder.get_operations() == []


@pytest.mark.parametrize("op", ["set_peer_name", "set_peer_interface", "delete_peer_interface"])
def test_peer_ops_reject_the_interface_itself(op):
    builder = VirtualEthernetInterfaceBuilderMixin(version=ROLLING)
    with pytest.raises(ValueError, match="peer-name cannot be the interface itself"):
        getattr(builder, op)("veth0", "veth0")
    assert builder.get_operations() == []


@pytest.mark.parametrize("peer", ["veth1", "veth00", "veth4094"])
def test_peer_ops_accept_every_lab_name_form(peer):
    builder = VirtualEthernetInterfaceBuilderMixin(version="1.4.3")
    builder.set_peer_name("veth0", peer).set_peer_interface("veth0", peer).delete_peer_interface("veth0", peer)
    assert len(builder.get_operations()) == 3


def test_peer_check_uses_the_one_name_pattern(monkeypatch):
    """The builder reads the mapper module's constant, not a second copy."""
    assert VIRTUAL_ETHERNET_NAME_PATTERN == r"veth[0-9]+"
    source = BUILDER.read_text()
    assert "veth[" not in source
    assert "re.fullmatch(VIRTUAL_ETHERNET_NAME_PATTERN, peer)" in source
    monkeypatch.setattr("vyos_builders.interfaces.virtual_ethernet.VIRTUAL_ETHERNET_NAME_PATTERN", r"vx[0-9]+")
    builder = VirtualEthernetInterfaceBuilderMixin(version=ROLLING)
    builder.set_peer_interface("veth0", "vx1")
    with pytest.raises(ValueError):
        builder.set_peer_interface("veth0", "veth1")


def test_there_is_no_bare_interface_set_and_no_interface_level_ethernet_leaf():
    """Lab: a virtual-ethernet without peer-name fails; mac, ip, ipv6, redirect, mirror are not valid there."""
    own = _ops(VirtualEthernetInterfaceBuilderMixin)
    for name in ("set_interface", "set_interface_mac", "set_ip_adjust_mss", "set_ipv6_address_autoconf",
                 "set_redirect", "set_mirror_ingress", "set_disable_link_detect",
                 "set_ipv6_address_interface_identifier", "delete_ip", "delete_ipv6", "delete_mirror"):
        assert name not in own, name


def test_every_op_has_a_one_line_docstring():
    for name in _ops(VirtualEthernetInterfaceBuilderMixin):
        doc = inspect.getdoc(getattr(VirtualEthernetInterfaceBuilderMixin, name))
        assert doc and doc.splitlines()[0].strip(), name


def test_builder_has_no_version_string_checks():
    source = BUILDER.read_text()
    for needle in ("version_info", "is_1_5", "is_v15", '"1.5"', '"1.4"', "in self.version", "self.mappers[self.interface_mapper_key]."):
        assert needle not in source, needle
    assert source.count("self.mappers[self.interface_mapper_key]") == 1  # inside the cast in _mapper()
