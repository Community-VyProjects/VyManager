"""Golden (method, args, op, expected_path) cases for PseudoEthernetInterfaceBuilderMixin.

Every set/delete op of the builder has one row. COMMON_CASES run on 1.4 and
1.5; V15_ONLY_CASES are the leaves only the 1.5 lab has (anycast-gateway,
dhcpv6 no-request-*, ipv6 interface-identifier) and raise ValueError on 1.4.
Paths were walked against both labs' node.def lists (1.4.3 and rolling).
"""

import inspect
import re
from pathlib import Path

import pytest

from vyos_builders.interfaces.ethernet import EthernetInterfaceBuilderMixin
from vyos_builders.interfaces.pseudo_ethernet import PseudoEthernetInterfaceBuilderMixin

ROLLING = "2026.09.23-0027-rolling"
BUILDER = Path(__file__).resolve().parents[1] / "vyos_builders/interfaces/pseudo_ethernet.py"


def _run(version, method, args, op, expected_path):
    builder = PseudoEthernetInterfaceBuilderMixin(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]


COMMON_CASES = [
    ('delete_dhcp_options', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcp-options']),
    ('delete_dhcp_options_client_id', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcp-options', 'client-id']),
    ('delete_dhcp_options_default_route_distance', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcp-options', 'default-route-distance']),
    ('delete_dhcp_options_host_name', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcp-options', 'host-name']),
    ('delete_dhcp_options_mtu', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcp-options', 'mtu']),
    ('delete_dhcp_options_no_default_route', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcp-options', 'no-default-route']),
    ('delete_dhcp_options_reject', ('peth0', '192.0.2.1'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcp-options', 'reject', '192.0.2.1']),
    ('delete_dhcp_options_user_class', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcp-options', 'user-class']),
    ('delete_dhcp_options_vendor_class_id', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcp-options', 'vendor-class-id']),
    ('delete_dhcpv6_options', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options']),
    ('delete_dhcpv6_options_duid', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'duid']),
    ('delete_dhcpv6_options_no_release', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'no-release']),
    ('delete_dhcpv6_options_parameters_only', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'parameters-only']),
    ('set_dhcpv6_options_pd', ('peth0', '0'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'pd', '0']),
    ('delete_dhcpv6_options_pd', ('peth0', '0'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'pd', '0']),
    ('delete_dhcpv6_options_pd_interface', ('peth0', '0', 'dum0'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('delete_dhcpv6_options_pd_interface_address', ('peth0', '0', 'dum0'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address']),
    ('delete_dhcpv6_options_pd_interface_sla_id', ('peth0', '0', 'dum0'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id']),
    ('delete_dhcpv6_options_pd_length', ('peth0', '0'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'pd', '0', 'length']),
    ('delete_dhcpv6_options_rapid_commit', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'rapid-commit']),
    ('delete_dhcpv6_options_temporary', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'temporary']),
    ('delete_disable_link_detect', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'disable-link-detect']),
    ('delete_interface', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0']),
    ('delete_interface_address', ('peth0', '192.0.2.1/24'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'address', '192.0.2.1/24']),
    ('delete_interface_description', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'description']),
    ('delete_interface_disable', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'disable']),
    ('delete_interface_mac', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'mac']),
    ('delete_interface_mtu', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'mtu']),
    ('delete_interface_vrf', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vrf']),
    ('delete_ip', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ip']),
    ('delete_ip_adjust_mss', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ip', 'adjust-mss']),
    ('delete_ip_arp_cache_timeout', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ip', 'arp-cache-timeout']),
    ('delete_ip_disable_arp_filter', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ip', 'disable-arp-filter']),
    ('delete_ip_disable_forwarding', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ip', 'disable-forwarding']),
    ('delete_ip_enable_arp_accept', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ip', 'enable-arp-accept']),
    ('delete_ip_enable_arp_announce', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ip', 'enable-arp-announce']),
    ('delete_ip_enable_arp_ignore', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ip', 'enable-arp-ignore']),
    ('delete_ip_enable_directed_broadcast', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ip', 'enable-directed-broadcast']),
    ('delete_ip_enable_proxy_arp', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ip', 'enable-proxy-arp']),
    ('delete_ip_proxy_arp_pvlan', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ip', 'proxy-arp-pvlan']),
    ('delete_ip_source_validation', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ip', 'source-validation']),
    ('delete_ipv6', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ipv6']),
    ('delete_ipv6_accept_dad', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ipv6', 'accept-dad']),
    ('delete_ipv6_address', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ipv6', 'address']),
    ('delete_ipv6_address_autoconf', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ipv6', 'address', 'autoconf']),
    ('delete_ipv6_address_eui64', ('peth0', '2001:db8:1::/64'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('delete_ipv6_address_no_default_link_local', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ipv6', 'address', 'no-default-link-local']),
    ('delete_ipv6_adjust_mss', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ipv6', 'adjust-mss']),
    ('delete_ipv6_base_reachable_time', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ipv6', 'base-reachable-time']),
    ('delete_ipv6_disable_forwarding', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ipv6', 'disable-forwarding']),
    ('delete_ipv6_dup_addr_detect_transmits', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ipv6', 'dup-addr-detect-transmits']),
    ('delete_ipv6_source_validation', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ipv6', 'source-validation']),
    ('delete_mirror', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'mirror']),
    ('delete_mirror_egress', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'mirror', 'egress']),
    ('delete_mirror_ingress', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'mirror', 'ingress']),
    ('delete_mode', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'mode']),
    ('delete_redirect', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'redirect']),
    ('delete_source_interface', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'source-interface']),
    ('delete_vif', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100']),
    ('delete_vif_address', ('peth0', '100', '192.0.2.1/24'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'address', '192.0.2.1/24']),
    ('delete_vif_c', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30']),
    ('delete_vif_c_address', ('peth0', '200', '30', '192.0.2.1/24'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'address', '192.0.2.1/24']),
    ('delete_vif_c_description', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'description']),
    ('delete_vif_c_dhcp_options', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options']),
    ('delete_vif_c_dhcp_options_client_id', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'client-id']),
    ('delete_vif_c_dhcp_options_default_route_distance', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'default-route-distance']),
    ('delete_vif_c_dhcp_options_host_name', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'host-name']),
    ('delete_vif_c_dhcp_options_mtu', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'mtu']),
    ('delete_vif_c_dhcp_options_no_default_route', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'no-default-route']),
    ('delete_vif_c_dhcp_options_reject', ('peth0', '200', '30', '192.0.2.1'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'reject', '192.0.2.1']),
    ('delete_vif_c_dhcp_options_user_class', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'user-class']),
    ('delete_vif_c_dhcp_options_vendor_class_id', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'vendor-class-id']),
    ('delete_vif_c_dhcpv6_options', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options']),
    ('delete_vif_c_dhcpv6_options_duid', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'duid']),
    ('delete_vif_c_dhcpv6_options_no_release', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-release']),
    ('delete_vif_c_dhcpv6_options_parameters_only', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'parameters-only']),
    ('delete_vif_c_dhcpv6_options_pd', ('peth0', '200', '30', '0'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0']),
    ('delete_vif_c_dhcpv6_options_pd_interface', ('peth0', '200', '30', '0', 'dum0'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('delete_vif_c_dhcpv6_options_pd_interface_address', ('peth0', '200', '30', '0', 'dum0'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address']),
    ('delete_vif_c_dhcpv6_options_pd_interface_sla_id', ('peth0', '200', '30', '0', 'dum0'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id']),
    ('delete_vif_c_dhcpv6_options_pd_length', ('peth0', '200', '30', '0'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'length']),
    ('delete_vif_c_dhcpv6_options_rapid_commit', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'rapid-commit']),
    ('delete_vif_c_dhcpv6_options_temporary', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'temporary']),
    ('delete_vif_c_disable', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'disable']),
    ('delete_vif_c_disable_link_detect', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'disable-link-detect']),
    ('delete_vif_c_ip', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ip']),
    ('delete_vif_c_ip_adjust_mss', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'adjust-mss']),
    ('delete_vif_c_ip_arp_cache_timeout', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'arp-cache-timeout']),
    ('delete_vif_c_ip_disable_arp_filter', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'disable-arp-filter']),
    ('delete_vif_c_ip_disable_forwarding', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'disable-forwarding']),
    ('delete_vif_c_ip_enable_arp_accept', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-accept']),
    ('delete_vif_c_ip_enable_arp_announce', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-announce']),
    ('delete_vif_c_ip_enable_arp_ignore', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-ignore']),
    ('delete_vif_c_ip_enable_directed_broadcast', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-directed-broadcast']),
    ('delete_vif_c_ip_enable_proxy_arp', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-proxy-arp']),
    ('delete_vif_c_ip_proxy_arp_pvlan', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'proxy-arp-pvlan']),
    ('delete_vif_c_ip_source_validation', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'source-validation']),
    ('delete_vif_c_ipv6', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ipv6']),
    ('delete_vif_c_ipv6_accept_dad', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'accept-dad']),
    ('delete_vif_c_ipv6_address', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address']),
    ('delete_vif_c_ipv6_address_autoconf', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'autoconf']),
    ('delete_vif_c_ipv6_address_eui64', ('peth0', '200', '30', '2001:db8:1::/64'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('delete_vif_c_ipv6_address_no_default_link_local', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'no-default-link-local']),
    ('delete_vif_c_ipv6_adjust_mss', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'adjust-mss']),
    ('delete_vif_c_ipv6_base_reachable_time', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'base-reachable-time']),
    ('delete_vif_c_ipv6_disable_forwarding', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'disable-forwarding']),
    ('delete_vif_c_ipv6_dup_addr_detect_transmits', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'dup-addr-detect-transmits']),
    ('delete_vif_c_ipv6_source_validation', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'source-validation']),
    ('delete_vif_c_mac', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'mac']),
    ('delete_vif_c_mirror', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'mirror']),
    ('delete_vif_c_mirror_egress', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'mirror', 'egress']),
    ('delete_vif_c_mirror_ingress', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'mirror', 'ingress']),
    ('delete_vif_c_mtu', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'mtu']),
    ('delete_vif_c_redirect', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'redirect']),
    ('delete_vif_c_vrf', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'vrf']),
    ('delete_vif_description', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'description']),
    ('delete_vif_dhcp_options', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcp-options']),
    ('delete_vif_dhcp_options_client_id', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcp-options', 'client-id']),
    ('delete_vif_dhcp_options_default_route_distance', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcp-options', 'default-route-distance']),
    ('delete_vif_dhcp_options_host_name', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcp-options', 'host-name']),
    ('delete_vif_dhcp_options_mtu', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcp-options', 'mtu']),
    ('delete_vif_dhcp_options_no_default_route', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcp-options', 'no-default-route']),
    ('delete_vif_dhcp_options_reject', ('peth0', '100', '192.0.2.1'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcp-options', 'reject', '192.0.2.1']),
    ('delete_vif_dhcp_options_user_class', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcp-options', 'user-class']),
    ('delete_vif_dhcp_options_vendor_class_id', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcp-options', 'vendor-class-id']),
    ('delete_vif_dhcpv6_options', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options']),
    ('delete_vif_dhcpv6_options_duid', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options', 'duid']),
    ('delete_vif_dhcpv6_options_no_release', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options', 'no-release']),
    ('delete_vif_dhcpv6_options_parameters_only', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options', 'parameters-only']),
    ('delete_vif_dhcpv6_options_pd', ('peth0', '100', '0'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options', 'pd', '0']),
    ('delete_vif_dhcpv6_options_pd_interface', ('peth0', '100', '0', 'dum0'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('delete_vif_dhcpv6_options_pd_interface_address', ('peth0', '100', '0', 'dum0'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address']),
    ('delete_vif_dhcpv6_options_pd_interface_sla_id', ('peth0', '100', '0', 'dum0'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id']),
    ('delete_vif_dhcpv6_options_pd_length', ('peth0', '100', '0'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'length']),
    ('delete_vif_dhcpv6_options_rapid_commit', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options', 'rapid-commit']),
    ('delete_vif_dhcpv6_options_temporary', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options', 'temporary']),
    ('delete_vif_disable', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'disable']),
    ('delete_vif_disable_link_detect', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'disable-link-detect']),
    ('delete_vif_egress_qos', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'egress-qos']),
    ('delete_vif_ingress_qos', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ingress-qos']),
    ('delete_vif_ip', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ip']),
    ('delete_vif_ip_adjust_mss', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ip', 'adjust-mss']),
    ('delete_vif_ip_arp_cache_timeout', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ip', 'arp-cache-timeout']),
    ('delete_vif_ip_disable_arp_filter', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ip', 'disable-arp-filter']),
    ('delete_vif_ip_disable_forwarding', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ip', 'disable-forwarding']),
    ('delete_vif_ip_enable_arp_accept', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ip', 'enable-arp-accept']),
    ('delete_vif_ip_enable_arp_announce', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ip', 'enable-arp-announce']),
    ('delete_vif_ip_enable_arp_ignore', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ip', 'enable-arp-ignore']),
    ('delete_vif_ip_enable_directed_broadcast', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ip', 'enable-directed-broadcast']),
    ('delete_vif_ip_enable_proxy_arp', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ip', 'enable-proxy-arp']),
    ('delete_vif_ip_proxy_arp_pvlan', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ip', 'proxy-arp-pvlan']),
    ('delete_vif_ip_source_validation', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ip', 'source-validation']),
    ('delete_vif_ipv6', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ipv6']),
    ('delete_vif_ipv6_accept_dad', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ipv6', 'accept-dad']),
    ('delete_vif_ipv6_address', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ipv6', 'address']),
    ('delete_vif_ipv6_address_autoconf', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ipv6', 'address', 'autoconf']),
    ('delete_vif_ipv6_address_eui64', ('peth0', '100', '2001:db8:1::/64'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('delete_vif_ipv6_address_no_default_link_local', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ipv6', 'address', 'no-default-link-local']),
    ('delete_vif_ipv6_adjust_mss', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ipv6', 'adjust-mss']),
    ('delete_vif_ipv6_base_reachable_time', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ipv6', 'base-reachable-time']),
    ('delete_vif_ipv6_disable_forwarding', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ipv6', 'disable-forwarding']),
    ('delete_vif_ipv6_dup_addr_detect_transmits', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ipv6', 'dup-addr-detect-transmits']),
    ('delete_vif_ipv6_source_validation', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ipv6', 'source-validation']),
    ('delete_vif_mac', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'mac']),
    ('delete_vif_mirror', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'mirror']),
    ('delete_vif_mirror_egress', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'mirror', 'egress']),
    ('delete_vif_mirror_ingress', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'mirror', 'ingress']),
    ('delete_vif_mtu', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'mtu']),
    ('delete_vif_redirect', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'redirect']),
    ('delete_vif_s', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200']),
    ('delete_vif_s_address', ('peth0', '200', '192.0.2.1/24'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'address', '192.0.2.1/24']),
    ('delete_vif_s_description', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'description']),
    ('delete_vif_s_dhcp_options', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcp-options']),
    ('delete_vif_s_dhcp_options_client_id', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcp-options', 'client-id']),
    ('delete_vif_s_dhcp_options_default_route_distance', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcp-options', 'default-route-distance']),
    ('delete_vif_s_dhcp_options_host_name', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcp-options', 'host-name']),
    ('delete_vif_s_dhcp_options_mtu', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcp-options', 'mtu']),
    ('delete_vif_s_dhcp_options_no_default_route', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcp-options', 'no-default-route']),
    ('delete_vif_s_dhcp_options_reject', ('peth0', '200', '192.0.2.1'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcp-options', 'reject', '192.0.2.1']),
    ('delete_vif_s_dhcp_options_user_class', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcp-options', 'user-class']),
    ('delete_vif_s_dhcp_options_vendor_class_id', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcp-options', 'vendor-class-id']),
    ('delete_vif_s_dhcpv6_options', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options']),
    ('delete_vif_s_dhcpv6_options_duid', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options', 'duid']),
    ('delete_vif_s_dhcpv6_options_no_release', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options', 'no-release']),
    ('delete_vif_s_dhcpv6_options_parameters_only', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options', 'parameters-only']),
    ('delete_vif_s_dhcpv6_options_pd', ('peth0', '200', '0'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0']),
    ('delete_vif_s_dhcpv6_options_pd_interface', ('peth0', '200', '0', 'dum0'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('delete_vif_s_dhcpv6_options_pd_interface_address', ('peth0', '200', '0', 'dum0'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address']),
    ('delete_vif_s_dhcpv6_options_pd_interface_sla_id', ('peth0', '200', '0', 'dum0'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id']),
    ('delete_vif_s_dhcpv6_options_pd_length', ('peth0', '200', '0'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'length']),
    ('delete_vif_s_dhcpv6_options_rapid_commit', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options', 'rapid-commit']),
    ('delete_vif_s_dhcpv6_options_temporary', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options', 'temporary']),
    ('delete_vif_s_disable', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'disable']),
    ('delete_vif_s_disable_link_detect', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'disable-link-detect']),
    ('delete_vif_s_ip', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ip']),
    ('delete_vif_s_ip_adjust_mss', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ip', 'adjust-mss']),
    ('delete_vif_s_ip_arp_cache_timeout', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ip', 'arp-cache-timeout']),
    ('delete_vif_s_ip_disable_arp_filter', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ip', 'disable-arp-filter']),
    ('delete_vif_s_ip_disable_forwarding', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ip', 'disable-forwarding']),
    ('delete_vif_s_ip_enable_arp_accept', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ip', 'enable-arp-accept']),
    ('delete_vif_s_ip_enable_arp_announce', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ip', 'enable-arp-announce']),
    ('delete_vif_s_ip_enable_arp_ignore', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ip', 'enable-arp-ignore']),
    ('delete_vif_s_ip_enable_directed_broadcast', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ip', 'enable-directed-broadcast']),
    ('delete_vif_s_ip_enable_proxy_arp', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ip', 'enable-proxy-arp']),
    ('delete_vif_s_ip_proxy_arp_pvlan', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ip', 'proxy-arp-pvlan']),
    ('delete_vif_s_ip_source_validation', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ip', 'source-validation']),
    ('delete_vif_s_ipv6', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ipv6']),
    ('delete_vif_s_ipv6_accept_dad', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ipv6', 'accept-dad']),
    ('delete_vif_s_ipv6_address', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ipv6', 'address']),
    ('delete_vif_s_ipv6_address_autoconf', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ipv6', 'address', 'autoconf']),
    ('delete_vif_s_ipv6_address_eui64', ('peth0', '200', '2001:db8:1::/64'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('delete_vif_s_ipv6_address_no_default_link_local', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ipv6', 'address', 'no-default-link-local']),
    ('delete_vif_s_ipv6_adjust_mss', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ipv6', 'adjust-mss']),
    ('delete_vif_s_ipv6_base_reachable_time', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ipv6', 'base-reachable-time']),
    ('delete_vif_s_ipv6_disable_forwarding', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ipv6', 'disable-forwarding']),
    ('delete_vif_s_ipv6_dup_addr_detect_transmits', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ipv6', 'dup-addr-detect-transmits']),
    ('delete_vif_s_ipv6_source_validation', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ipv6', 'source-validation']),
    ('delete_vif_s_mac', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'mac']),
    ('delete_vif_s_mirror', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'mirror']),
    ('delete_vif_s_mirror_egress', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'mirror', 'egress']),
    ('delete_vif_s_mirror_ingress', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'mirror', 'ingress']),
    ('delete_vif_s_mtu', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'mtu']),
    ('delete_vif_s_protocol', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'protocol']),
    ('delete_vif_s_redirect', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'redirect']),
    ('delete_vif_s_vrf', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vrf']),
    ('delete_vif_vrf', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'vrf']),
    ('set_dhcp_options_client_id', ('peth0', 'client1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcp-options', 'client-id', 'client1']),
    ('set_dhcp_options_default_route_distance', ('peth0', '10'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcp-options', 'default-route-distance', '10']),
    ('set_dhcp_options_host_name', ('peth0', 'host1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcp-options', 'host-name', 'host1']),
    ('set_dhcp_options_mtu', ('peth0',), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcp-options', 'mtu']),
    ('set_dhcp_options_no_default_route', ('peth0',), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcp-options', 'no-default-route']),
    ('set_dhcp_options_reject', ('peth0', '192.0.2.1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcp-options', 'reject', '192.0.2.1']),
    ('set_dhcp_options_user_class', ('peth0', 'class1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcp-options', 'user-class', 'class1']),
    ('set_dhcp_options_vendor_class_id', ('peth0', 'vendor1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcp-options', 'vendor-class-id', 'vendor1']),
    ('set_dhcpv6_options_duid', ('peth0', '00:01'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'duid', '00:01']),
    ('set_dhcpv6_options_no_release', ('peth0',), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'no-release']),
    ('set_dhcpv6_options_parameters_only', ('peth0',), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'parameters-only']),
    ('set_dhcpv6_options_pd_interface', ('peth0', '0', 'dum0'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('set_dhcpv6_options_pd_interface_address', ('peth0', '0', 'dum0', '1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address', '1']),
    ('set_dhcpv6_options_pd_interface_sla_id', ('peth0', '0', 'dum0', '2'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id', '2']),
    ('set_dhcpv6_options_pd_length', ('peth0', '0', '56'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'pd', '0', 'length', '56']),
    ('set_dhcpv6_options_rapid_commit', ('peth0',), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'rapid-commit']),
    ('set_dhcpv6_options_temporary', ('peth0',), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'temporary']),
    ('set_disable_link_detect', ('peth0',), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'disable-link-detect']),
    ('set_interface', ('peth0',), 'set', ['interfaces', 'pseudo-ethernet', 'peth0']),
    ('set_interface_address', ('peth0', '192.0.2.1/24'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'address', '192.0.2.1/24']),
    ('set_interface_description', ('peth0', 'uplink'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'description', 'uplink']),
    ('set_interface_disable', ('peth0',), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'disable']),
    ('set_interface_mac', ('peth0', '00:53:00:00:00:01'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'mac', '00:53:00:00:00:01']),
    ('set_interface_mtu', ('peth0', '1500'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'mtu', '1500']),
    ('set_interface_vrf', ('peth0', 'red'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vrf', 'red']),
    ('set_ip_adjust_mss', ('peth0', '1400'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'ip', 'adjust-mss', '1400']),
    ('set_ip_arp_cache_timeout', ('peth0', '300'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'ip', 'arp-cache-timeout', '300']),
    ('set_ip_disable_arp_filter', ('peth0',), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'ip', 'disable-arp-filter']),
    ('set_ip_disable_forwarding', ('peth0',), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'ip', 'disable-forwarding']),
    ('set_ip_enable_arp_accept', ('peth0',), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'ip', 'enable-arp-accept']),
    ('set_ip_enable_arp_announce', ('peth0',), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'ip', 'enable-arp-announce']),
    ('set_ip_enable_arp_ignore', ('peth0',), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'ip', 'enable-arp-ignore']),
    ('set_ip_enable_directed_broadcast', ('peth0',), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'ip', 'enable-directed-broadcast']),
    ('set_ip_enable_proxy_arp', ('peth0',), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'ip', 'enable-proxy-arp']),
    ('set_ip_proxy_arp_pvlan', ('peth0',), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'ip', 'proxy-arp-pvlan']),
    ('set_ip_source_validation', ('peth0', 'strict'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'ip', 'source-validation', 'strict']),
    ('set_ipv6_accept_dad', ('peth0', '1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'ipv6', 'accept-dad', '1']),
    ('set_ipv6_address_autoconf', ('peth0',), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'ipv6', 'address', 'autoconf']),
    ('set_ipv6_address_eui64', ('peth0', '2001:db8:1::/64'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('set_ipv6_address_no_default_link_local', ('peth0',), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'ipv6', 'address', 'no-default-link-local']),
    ('set_ipv6_adjust_mss', ('peth0', '1400'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'ipv6', 'adjust-mss', '1400']),
    ('set_ipv6_base_reachable_time', ('peth0', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'ipv6', 'base-reachable-time', '30']),
    ('set_ipv6_disable_forwarding', ('peth0',), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'ipv6', 'disable-forwarding']),
    ('set_ipv6_dup_addr_detect_transmits', ('peth0', '1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'ipv6', 'dup-addr-detect-transmits', '1']),
    ('set_ipv6_source_validation', ('peth0', 'strict'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'ipv6', 'source-validation', 'strict']),
    ('set_mirror_egress', ('peth0', 'eth2'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'mirror', 'egress', 'eth2']),
    ('set_mirror_ingress', ('peth0', 'eth2'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'mirror', 'ingress', 'eth2']),
    ('set_mode', ('peth0', 'bridge'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'mode', 'bridge']),
    ('set_redirect', ('peth0', 'eth2'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'redirect', 'eth2']),
    ('set_source_interface', ('peth0', 'eth1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'source-interface', 'eth1']),
    ('set_vif', ('peth0', '100'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100']),
    ('set_vif_address', ('peth0', '100', '192.0.2.1/24'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'address', '192.0.2.1/24']),
    ('set_vif_c', ('peth0', '200', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30']),
    ('set_vif_c_address', ('peth0', '200', '30', '192.0.2.1/24'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'address', '192.0.2.1/24']),
    ('set_vif_c_description', ('peth0', '200', '30', 'uplink'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'description', 'uplink']),
    ('set_vif_c_dhcp_options_client_id', ('peth0', '200', '30', 'client1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'client-id', 'client1']),
    ('set_vif_c_dhcp_options_default_route_distance', ('peth0', '200', '30', '10'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'default-route-distance', '10']),
    ('set_vif_c_dhcp_options_host_name', ('peth0', '200', '30', 'host1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'host-name', 'host1']),
    ('set_vif_c_dhcp_options_mtu', ('peth0', '200', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'mtu']),
    ('set_vif_c_dhcp_options_no_default_route', ('peth0', '200', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'no-default-route']),
    ('set_vif_c_dhcp_options_reject', ('peth0', '200', '30', '192.0.2.1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'reject', '192.0.2.1']),
    ('set_vif_c_dhcp_options_user_class', ('peth0', '200', '30', 'class1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'user-class', 'class1']),
    ('set_vif_c_dhcp_options_vendor_class_id', ('peth0', '200', '30', 'vendor1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'vendor-class-id', 'vendor1']),
    ('set_vif_c_dhcpv6_options_duid', ('peth0', '200', '30', '00:01'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'duid', '00:01']),
    ('set_vif_c_dhcpv6_options_no_release', ('peth0', '200', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-release']),
    ('set_vif_c_dhcpv6_options_parameters_only', ('peth0', '200', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'parameters-only']),
    ('set_vif_c_dhcpv6_options_pd_interface', ('peth0', '200', '30', '0', 'dum0'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('set_vif_c_dhcpv6_options_pd_interface_address', ('peth0', '200', '30', '0', 'dum0', '1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address', '1']),
    ('set_vif_c_dhcpv6_options_pd_interface_sla_id', ('peth0', '200', '30', '0', 'dum0', '2'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id', '2']),
    ('set_vif_c_dhcpv6_options_pd_length', ('peth0', '200', '30', '0', '56'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'length', '56']),
    ('set_vif_c_dhcpv6_options_rapid_commit', ('peth0', '200', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'rapid-commit']),
    ('set_vif_c_dhcpv6_options_temporary', ('peth0', '200', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'temporary']),
    ('set_vif_c_disable', ('peth0', '200', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'disable']),
    ('set_vif_c_disable_link_detect', ('peth0', '200', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'disable-link-detect']),
    ('set_vif_c_ip_adjust_mss', ('peth0', '200', '30', '1400'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'adjust-mss', '1400']),
    ('set_vif_c_ip_arp_cache_timeout', ('peth0', '200', '30', '300'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'arp-cache-timeout', '300']),
    ('set_vif_c_ip_disable_arp_filter', ('peth0', '200', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'disable-arp-filter']),
    ('set_vif_c_ip_disable_forwarding', ('peth0', '200', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'disable-forwarding']),
    ('set_vif_c_ip_enable_arp_accept', ('peth0', '200', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-accept']),
    ('set_vif_c_ip_enable_arp_announce', ('peth0', '200', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-announce']),
    ('set_vif_c_ip_enable_arp_ignore', ('peth0', '200', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-ignore']),
    ('set_vif_c_ip_enable_directed_broadcast', ('peth0', '200', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-directed-broadcast']),
    ('set_vif_c_ip_enable_proxy_arp', ('peth0', '200', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-proxy-arp']),
    ('set_vif_c_ip_proxy_arp_pvlan', ('peth0', '200', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'proxy-arp-pvlan']),
    ('set_vif_c_ip_source_validation', ('peth0', '200', '30', 'strict'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ip', 'source-validation', 'strict']),
    ('set_vif_c_ipv6_accept_dad', ('peth0', '200', '30', '1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'accept-dad', '1']),
    ('set_vif_c_ipv6_address_autoconf', ('peth0', '200', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'autoconf']),
    ('set_vif_c_ipv6_address_eui64', ('peth0', '200', '30', '2001:db8:1::/64'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('set_vif_c_ipv6_address_no_default_link_local', ('peth0', '200', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'no-default-link-local']),
    ('set_vif_c_ipv6_adjust_mss', ('peth0', '200', '30', '1400'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'adjust-mss', '1400']),
    ('set_vif_c_ipv6_base_reachable_time', ('peth0', '200', '30', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'base-reachable-time', '30']),
    ('set_vif_c_ipv6_disable_forwarding', ('peth0', '200', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'disable-forwarding']),
    ('set_vif_c_ipv6_dup_addr_detect_transmits', ('peth0', '200', '30', '1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'dup-addr-detect-transmits', '1']),
    ('set_vif_c_ipv6_source_validation', ('peth0', '200', '30', 'strict'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'source-validation', 'strict']),
    ('set_vif_c_mac', ('peth0', '200', '30', '00:53:00:00:00:01'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'mac', '00:53:00:00:00:01']),
    ('set_vif_c_mirror_egress', ('peth0', '200', '30', 'eth2'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'mirror', 'egress', 'eth2']),
    ('set_vif_c_mirror_ingress', ('peth0', '200', '30', 'eth2'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'mirror', 'ingress', 'eth2']),
    ('set_vif_c_mtu', ('peth0', '200', '30', '1500'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'mtu', '1500']),
    ('set_vif_c_redirect', ('peth0', '200', '30', 'eth2'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'redirect', 'eth2']),
    ('set_vif_c_vrf', ('peth0', '200', '30', 'red'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'vrf', 'red']),
    ('set_vif_description', ('peth0', '100', 'uplink'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'description', 'uplink']),
    ('set_vif_dhcp_options_client_id', ('peth0', '100', 'client1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcp-options', 'client-id', 'client1']),
    ('set_vif_dhcp_options_default_route_distance', ('peth0', '100', '10'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcp-options', 'default-route-distance', '10']),
    ('set_vif_dhcp_options_host_name', ('peth0', '100', 'host1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcp-options', 'host-name', 'host1']),
    ('set_vif_dhcp_options_mtu', ('peth0', '100'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcp-options', 'mtu']),
    ('set_vif_dhcp_options_no_default_route', ('peth0', '100'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcp-options', 'no-default-route']),
    ('set_vif_dhcp_options_reject', ('peth0', '100', '192.0.2.1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcp-options', 'reject', '192.0.2.1']),
    ('set_vif_dhcp_options_user_class', ('peth0', '100', 'class1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcp-options', 'user-class', 'class1']),
    ('set_vif_dhcp_options_vendor_class_id', ('peth0', '100', 'vendor1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcp-options', 'vendor-class-id', 'vendor1']),
    ('set_vif_dhcpv6_options_duid', ('peth0', '100', '00:01'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options', 'duid', '00:01']),
    ('set_vif_dhcpv6_options_no_release', ('peth0', '100'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options', 'no-release']),
    ('set_vif_dhcpv6_options_parameters_only', ('peth0', '100'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options', 'parameters-only']),
    ('set_vif_dhcpv6_options_pd_interface', ('peth0', '100', '0', 'dum0'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('set_vif_dhcpv6_options_pd_interface_address', ('peth0', '100', '0', 'dum0', '1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address', '1']),
    ('set_vif_dhcpv6_options_pd_interface_sla_id', ('peth0', '100', '0', 'dum0', '2'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id', '2']),
    ('set_vif_dhcpv6_options_pd_length', ('peth0', '100', '0', '56'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'length', '56']),
    ('set_vif_dhcpv6_options_rapid_commit', ('peth0', '100'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options', 'rapid-commit']),
    ('set_vif_dhcpv6_options_temporary', ('peth0', '100'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options', 'temporary']),
    ('set_vif_disable', ('peth0', '100'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'disable']),
    ('set_vif_disable_link_detect', ('peth0', '100'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'disable-link-detect']),
    ('set_vif_egress_qos', ('peth0', '100', '0:1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'egress-qos', '0:1']),
    ('set_vif_ingress_qos', ('peth0', '100', '0:1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ingress-qos', '0:1']),
    ('set_vif_ip_adjust_mss', ('peth0', '100', '1400'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ip', 'adjust-mss', '1400']),
    ('set_vif_ip_arp_cache_timeout', ('peth0', '100', '300'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ip', 'arp-cache-timeout', '300']),
    ('set_vif_ip_disable_arp_filter', ('peth0', '100'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ip', 'disable-arp-filter']),
    ('set_vif_ip_disable_forwarding', ('peth0', '100'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ip', 'disable-forwarding']),
    ('set_vif_ip_enable_arp_accept', ('peth0', '100'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ip', 'enable-arp-accept']),
    ('set_vif_ip_enable_arp_announce', ('peth0', '100'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ip', 'enable-arp-announce']),
    ('set_vif_ip_enable_arp_ignore', ('peth0', '100'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ip', 'enable-arp-ignore']),
    ('set_vif_ip_enable_directed_broadcast', ('peth0', '100'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ip', 'enable-directed-broadcast']),
    ('set_vif_ip_enable_proxy_arp', ('peth0', '100'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ip', 'enable-proxy-arp']),
    ('set_vif_ip_proxy_arp_pvlan', ('peth0', '100'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ip', 'proxy-arp-pvlan']),
    ('set_vif_ip_source_validation', ('peth0', '100', 'strict'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ip', 'source-validation', 'strict']),
    ('set_vif_ipv6_accept_dad', ('peth0', '100', '1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ipv6', 'accept-dad', '1']),
    ('set_vif_ipv6_address_autoconf', ('peth0', '100'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ipv6', 'address', 'autoconf']),
    ('set_vif_ipv6_address_eui64', ('peth0', '100', '2001:db8:1::/64'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('set_vif_ipv6_address_no_default_link_local', ('peth0', '100'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ipv6', 'address', 'no-default-link-local']),
    ('set_vif_ipv6_adjust_mss', ('peth0', '100', '1400'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ipv6', 'adjust-mss', '1400']),
    ('set_vif_ipv6_base_reachable_time', ('peth0', '100', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ipv6', 'base-reachable-time', '30']),
    ('set_vif_ipv6_disable_forwarding', ('peth0', '100'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ipv6', 'disable-forwarding']),
    ('set_vif_ipv6_dup_addr_detect_transmits', ('peth0', '100', '1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ipv6', 'dup-addr-detect-transmits', '1']),
    ('set_vif_ipv6_source_validation', ('peth0', '100', 'strict'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ipv6', 'source-validation', 'strict']),
    ('set_vif_mac', ('peth0', '100', '00:53:00:00:00:01'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'mac', '00:53:00:00:00:01']),
    ('set_vif_mirror_egress', ('peth0', '100', 'eth2'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'mirror', 'egress', 'eth2']),
    ('set_vif_mirror_ingress', ('peth0', '100', 'eth2'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'mirror', 'ingress', 'eth2']),
    ('set_vif_mtu', ('peth0', '100', '1500'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'mtu', '1500']),
    ('set_vif_redirect', ('peth0', '100', 'eth2'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'redirect', 'eth2']),
    ('set_vif_s', ('peth0', '200'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200']),
    ('set_vif_s_address', ('peth0', '200', '192.0.2.1/24'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'address', '192.0.2.1/24']),
    ('set_vif_s_description', ('peth0', '200', 'uplink'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'description', 'uplink']),
    ('set_vif_s_dhcp_options_client_id', ('peth0', '200', 'client1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcp-options', 'client-id', 'client1']),
    ('set_vif_s_dhcp_options_default_route_distance', ('peth0', '200', '10'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcp-options', 'default-route-distance', '10']),
    ('set_vif_s_dhcp_options_host_name', ('peth0', '200', 'host1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcp-options', 'host-name', 'host1']),
    ('set_vif_s_dhcp_options_mtu', ('peth0', '200'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcp-options', 'mtu']),
    ('set_vif_s_dhcp_options_no_default_route', ('peth0', '200'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcp-options', 'no-default-route']),
    ('set_vif_s_dhcp_options_reject', ('peth0', '200', '192.0.2.1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcp-options', 'reject', '192.0.2.1']),
    ('set_vif_s_dhcp_options_user_class', ('peth0', '200', 'class1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcp-options', 'user-class', 'class1']),
    ('set_vif_s_dhcp_options_vendor_class_id', ('peth0', '200', 'vendor1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcp-options', 'vendor-class-id', 'vendor1']),
    ('set_vif_s_dhcpv6_options_duid', ('peth0', '200', '00:01'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options', 'duid', '00:01']),
    ('set_vif_s_dhcpv6_options_no_release', ('peth0', '200'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options', 'no-release']),
    ('set_vif_s_dhcpv6_options_parameters_only', ('peth0', '200'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options', 'parameters-only']),
    ('set_vif_s_dhcpv6_options_pd_interface', ('peth0', '200', '0', 'dum0'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('set_vif_s_dhcpv6_options_pd_interface_address', ('peth0', '200', '0', 'dum0', '1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address', '1']),
    ('set_vif_s_dhcpv6_options_pd_interface_sla_id', ('peth0', '200', '0', 'dum0', '2'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id', '2']),
    ('set_vif_s_dhcpv6_options_pd_length', ('peth0', '200', '0', '56'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'length', '56']),
    ('set_vif_s_dhcpv6_options_rapid_commit', ('peth0', '200'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options', 'rapid-commit']),
    ('set_vif_s_dhcpv6_options_temporary', ('peth0', '200'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options', 'temporary']),
    ('set_vif_s_disable', ('peth0', '200'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'disable']),
    ('set_vif_s_disable_link_detect', ('peth0', '200'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'disable-link-detect']),
    ('set_vif_s_ip_adjust_mss', ('peth0', '200', '1400'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ip', 'adjust-mss', '1400']),
    ('set_vif_s_ip_arp_cache_timeout', ('peth0', '200', '300'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ip', 'arp-cache-timeout', '300']),
    ('set_vif_s_ip_disable_arp_filter', ('peth0', '200'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ip', 'disable-arp-filter']),
    ('set_vif_s_ip_disable_forwarding', ('peth0', '200'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ip', 'disable-forwarding']),
    ('set_vif_s_ip_enable_arp_accept', ('peth0', '200'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ip', 'enable-arp-accept']),
    ('set_vif_s_ip_enable_arp_announce', ('peth0', '200'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ip', 'enable-arp-announce']),
    ('set_vif_s_ip_enable_arp_ignore', ('peth0', '200'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ip', 'enable-arp-ignore']),
    ('set_vif_s_ip_enable_directed_broadcast', ('peth0', '200'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ip', 'enable-directed-broadcast']),
    ('set_vif_s_ip_enable_proxy_arp', ('peth0', '200'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ip', 'enable-proxy-arp']),
    ('set_vif_s_ip_proxy_arp_pvlan', ('peth0', '200'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ip', 'proxy-arp-pvlan']),
    ('set_vif_s_ip_source_validation', ('peth0', '200', 'strict'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ip', 'source-validation', 'strict']),
    ('set_vif_s_ipv6_accept_dad', ('peth0', '200', '1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ipv6', 'accept-dad', '1']),
    ('set_vif_s_ipv6_address_autoconf', ('peth0', '200'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ipv6', 'address', 'autoconf']),
    ('set_vif_s_ipv6_address_eui64', ('peth0', '200', '2001:db8:1::/64'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('set_vif_s_ipv6_address_no_default_link_local', ('peth0', '200'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ipv6', 'address', 'no-default-link-local']),
    ('set_vif_s_ipv6_adjust_mss', ('peth0', '200', '1400'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ipv6', 'adjust-mss', '1400']),
    ('set_vif_s_ipv6_base_reachable_time', ('peth0', '200', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ipv6', 'base-reachable-time', '30']),
    ('set_vif_s_ipv6_disable_forwarding', ('peth0', '200'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ipv6', 'disable-forwarding']),
    ('set_vif_s_ipv6_dup_addr_detect_transmits', ('peth0', '200', '1'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ipv6', 'dup-addr-detect-transmits', '1']),
    ('set_vif_s_ipv6_source_validation', ('peth0', '200', 'strict'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ipv6', 'source-validation', 'strict']),
    ('set_vif_s_mac', ('peth0', '200', '00:53:00:00:00:01'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'mac', '00:53:00:00:00:01']),
    ('set_vif_s_mirror_egress', ('peth0', '200', 'eth2'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'mirror', 'egress', 'eth2']),
    ('set_vif_s_mirror_ingress', ('peth0', '200', 'eth2'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'mirror', 'ingress', 'eth2']),
    ('set_vif_s_mtu', ('peth0', '200', '1500'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'mtu', '1500']),
    ('set_vif_s_protocol', ('peth0', '200', '802.1q'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'protocol', '802.1q']),
    ('set_vif_s_redirect', ('peth0', '200', 'eth2'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'redirect', 'eth2']),
    ('set_vif_s_vrf', ('peth0', '200', 'red'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vrf', 'red']),
    ('set_vif_vrf', ('peth0', '100', 'red'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'vrf', 'red']),
]

V15_ONLY_CASES = [
    ('delete_anycast_gateway', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'anycast-gateway']),
    ('delete_dhcpv6_options_no_request_dns', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'no-request-dns']),
    ('delete_dhcpv6_options_no_request_domain_name', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'no-request-domain-name']),
    ('delete_ipv6_address_interface_identifier', ('peth0',), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'ipv6', 'address', 'interface-identifier']),
    ('delete_vif_c_dhcpv6_options_no_request_dns', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-request-dns']),
    ('delete_vif_c_dhcpv6_options_no_request_domain_name', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-request-domain-name']),
    ('delete_vif_c_ipv6_address_interface_identifier', ('peth0', '200', '30'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'interface-identifier']),
    ('delete_vif_dhcpv6_options_no_request_dns', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options', 'no-request-dns']),
    ('delete_vif_dhcpv6_options_no_request_domain_name', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options', 'no-request-domain-name']),
    ('delete_vif_ipv6_address_interface_identifier', ('peth0', '100'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ipv6', 'address', 'interface-identifier']),
    ('delete_vif_s_dhcpv6_options_no_request_dns', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options', 'no-request-dns']),
    ('delete_vif_s_dhcpv6_options_no_request_domain_name', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options', 'no-request-domain-name']),
    ('delete_vif_s_ipv6_address_interface_identifier', ('peth0', '200'), 'delete', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ipv6', 'address', 'interface-identifier']),
    ('set_anycast_gateway', ('peth0',), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'anycast-gateway']),
    ('set_dhcpv6_options_no_request_dns', ('peth0',), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'no-request-dns']),
    ('set_dhcpv6_options_no_request_domain_name', ('peth0',), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'dhcpv6-options', 'no-request-domain-name']),
    ('set_ipv6_address_interface_identifier', ('peth0', '::1:2'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'ipv6', 'address', 'interface-identifier', '::1:2']),
    ('set_vif_c_dhcpv6_options_no_request_dns', ('peth0', '200', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-request-dns']),
    ('set_vif_c_dhcpv6_options_no_request_domain_name', ('peth0', '200', '30'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-request-domain-name']),
    ('set_vif_c_ipv6_address_interface_identifier', ('peth0', '200', '30', '::1:2'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'interface-identifier', '::1:2']),
    ('set_vif_dhcpv6_options_no_request_dns', ('peth0', '100'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options', 'no-request-dns']),
    ('set_vif_dhcpv6_options_no_request_domain_name', ('peth0', '100'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'dhcpv6-options', 'no-request-domain-name']),
    ('set_vif_ipv6_address_interface_identifier', ('peth0', '100', '::1:2'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif', '100', 'ipv6', 'address', 'interface-identifier', '::1:2']),
    ('set_vif_s_dhcpv6_options_no_request_dns', ('peth0', '200'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options', 'no-request-dns']),
    ('set_vif_s_dhcpv6_options_no_request_domain_name', ('peth0', '200'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'dhcpv6-options', 'no-request-domain-name']),
    ('set_vif_s_ipv6_address_interface_identifier', ('peth0', '200', '::1:2'), 'set', ['interfaces', 'pseudo-ethernet', 'peth0', 'vif-s', '200', 'ipv6', 'address', 'interface-identifier', '::1:2']),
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
    builder = PseudoEthernetInterfaceBuilderMixin(version="1.4.3")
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
    assert set(_ops(PseudoEthernetInterfaceBuilderMixin)) == set(rows)


OWN_OPS = {
    "set_source_interface", "delete_source_interface",
    "set_mode", "delete_mode",
    "set_anycast_gateway", "delete_anycast_gateway",
    # A bare `dhcpv6-options pd <id>` commits on a pseudo-ethernet interface (not on ethernet).
    "set_dhcpv6_options_pd",
}
# Ethernet leaves the pseudo-ethernet tree does not have on either lab.
ETHERNET_ONLY = re.compile(
    r"(set|delete)_(interface_(duplex|speed|hw_id)|disable_flow_control|offload|ring_buffer|"
    r"switchdev|interrupt_coalescing|eapol|evpn)"
)


def test_shared_leaves_use_the_ethernet_op_names_and_signatures():
    """The screen drives both types through the ethernet save-ops."""
    own = _ops(PseudoEthernetInterfaceBuilderMixin)
    ethernet = _ops(EthernetInterfaceBuilderMixin)
    assert set(own) - set(ethernet) == OWN_OPS
    assert {name for name in ethernet if name not in own} == {
        name for name in ethernet if ETHERNET_ONLY.match(name)
    }
    for name in set(own) & set(ethernet):
        assert own[name] == ethernet[name], name


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_shared_ops_emit_the_ethernet_path_under_pseudo_ethernet(version):
    ethernet_ops = _ops(EthernetInterfaceBuilderMixin)
    for method, args, op, expected_path in COMMON_CASES:
        if method not in ethernet_ops:
            continue
        builder = EthernetInterfaceBuilderMixin(version=version)
        getattr(builder, method)(*args)
        (item,) = builder.get_operations()
        assert item["op"] == op
        assert item["path"] == ["interfaces", "ethernet"] + expected_path[2:], method


@pytest.mark.parametrize("method,args,leaf", [
    ("set_ip_adjust_mss", ("peth0",), ["ip", "adjust-mss"]),
    ("set_ipv6_adjust_mss", ("peth0",), ["ipv6", "adjust-mss"]),
    ("set_vif_ip_adjust_mss", ("peth0", "100"), ["vif", "100", "ip", "adjust-mss"]),
    ("set_vif_s_ipv6_adjust_mss", ("peth0", "200"), ["vif-s", "200", "ipv6", "adjust-mss"]),
    ("set_vif_c_ip_adjust_mss", ("peth0", "200", "30"), ["vif-s", "200", "vif-c", "30", "ip", "adjust-mss"]),
])
def test_adjust_mss_keyword_is_the_value_of_the_one_leaf(method, args, leaf):
    """``adjust-mss`` is one value leaf: the keyword rides the value op."""
    builder = PseudoEthernetInterfaceBuilderMixin(version="1.4.3")
    getattr(builder, method)(*args, "clamp-mss-to-pmtu")
    assert [(item["op"], item["path"]) for item in builder.get_operations()] == [
        ("set", ["interfaces", "pseudo-ethernet", "peth0"] + leaf + ["clamp-mss-to-pmtu"]),
    ]
    assert not [name for name in _ops(PseudoEthernetInterfaceBuilderMixin) if "clamp" in name]


def test_builder_has_no_version_string_checks():
    source = BUILDER.read_text()
    for needle in ("version_info", "is_1_5", "is_v15", '"1.5"', '"1.4"', "in self.version"):
        assert needle not in source, needle
