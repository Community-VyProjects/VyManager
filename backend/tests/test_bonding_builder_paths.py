"""Golden (method, args, op, expected_path) cases for BondingInterfaceBuilderMixin.

Every set/delete op of the builder has one row. COMMON_CASES run on 1.4 and
1.5; V15_ONLY_CASES are the leaves only the 1.5 lab has (the whole eapol tree,
dhcpv6 no-request-*, ipv6 interface-identifier) and raise ValueError on 1.4.
Paths were walked against both labs' node.def lists (1.4.3 and rolling);
sample values pass the lab validators.
"""

import inspect
import re
from pathlib import Path

import pytest

from vyos_builders.interfaces.bonding import BondingInterfaceBuilderMixin
from vyos_builders.interfaces.ethernet import EthernetInterfaceBuilderMixin

ROLLING = "2026.09.23-0027-rolling"
BUILDER = Path(__file__).resolve().parents[1] / "vyos_builders/interfaces/bonding.py"


def _run(version, method, args, op, expected_path):
    builder = BondingInterfaceBuilderMixin(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]


COMMON_CASES = [
    ('delete_arp_monitor', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'arp-monitor']),
    ('delete_arp_monitor_interval', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'arp-monitor', 'interval']),
    ('delete_arp_monitor_target', ('bond0', '192.0.2.1'), 'delete', ['interfaces', 'bonding', 'bond0', 'arp-monitor', 'target', '192.0.2.1']),
    ('delete_dhcp_options', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'dhcp-options']),
    ('delete_dhcp_options_client_id', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'dhcp-options', 'client-id']),
    ('delete_dhcp_options_default_route_distance', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'dhcp-options', 'default-route-distance']),
    ('delete_dhcp_options_host_name', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'dhcp-options', 'host-name']),
    ('delete_dhcp_options_mtu', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'dhcp-options', 'mtu']),
    ('delete_dhcp_options_no_default_route', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'dhcp-options', 'no-default-route']),
    ('delete_dhcp_options_reject', ('bond0', '192.0.2.1'), 'delete', ['interfaces', 'bonding', 'bond0', 'dhcp-options', 'reject', '192.0.2.1']),
    ('delete_dhcp_options_user_class', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'dhcp-options', 'user-class']),
    ('delete_dhcp_options_vendor_class_id', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'dhcp-options', 'vendor-class-id']),
    ('delete_dhcpv6_options', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options']),
    ('delete_dhcpv6_options_duid', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options', 'duid']),
    ('delete_dhcpv6_options_no_release', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options', 'no-release']),
    ('delete_dhcpv6_options_parameters_only', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options', 'parameters-only']),
    ('delete_dhcpv6_options_pd', ('bond0', '1'), 'delete', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options', 'pd', '1']),
    ('delete_dhcpv6_options_pd_interface', ('bond0', '1', 'eth2'), 'delete', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2']),
    ('delete_dhcpv6_options_pd_interface_address', ('bond0', '1', 'eth2'), 'delete', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2', 'address']),
    ('delete_dhcpv6_options_pd_interface_sla_id', ('bond0', '1', 'eth2'), 'delete', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2', 'sla-id']),
    ('delete_dhcpv6_options_pd_length', ('bond0', '1'), 'delete', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options', 'pd', '1', 'length']),
    ('delete_dhcpv6_options_rapid_commit', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options', 'rapid-commit']),
    ('delete_dhcpv6_options_temporary', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options', 'temporary']),
    ('delete_disable_link_detect', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'disable-link-detect']),
    ('delete_evpn', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'evpn']),
    ('delete_evpn_es_df_pref', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'evpn', 'es-df-pref']),
    ('delete_evpn_es_id', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'evpn', 'es-id']),
    ('delete_evpn_es_sys_mac', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'evpn', 'es-sys-mac']),
    ('delete_evpn_uplink', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'evpn', 'uplink']),
    ('delete_hash_policy', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'hash-policy']),
    ('delete_interface', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0']),
    ('delete_interface_address', ('bond0', '192.0.2.1/24'), 'delete', ['interfaces', 'bonding', 'bond0', 'address', '192.0.2.1/24']),
    ('delete_interface_description', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'description']),
    ('delete_interface_disable', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'disable']),
    ('delete_interface_mac', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'mac']),
    ('delete_interface_mtu', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'mtu']),
    ('delete_interface_vrf', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'vrf']),
    ('delete_ip', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'ip']),
    ('delete_ip_adjust_mss', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'ip', 'adjust-mss']),
    ('delete_ip_arp_cache_timeout', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'ip', 'arp-cache-timeout']),
    ('delete_ip_disable_arp_filter', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'ip', 'disable-arp-filter']),
    ('delete_ip_disable_forwarding', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'ip', 'disable-forwarding']),
    ('delete_ip_enable_arp_accept', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'ip', 'enable-arp-accept']),
    ('delete_ip_enable_arp_announce', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'ip', 'enable-arp-announce']),
    ('delete_ip_enable_arp_ignore', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'ip', 'enable-arp-ignore']),
    ('delete_ip_enable_directed_broadcast', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'ip', 'enable-directed-broadcast']),
    ('delete_ip_enable_proxy_arp', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'ip', 'enable-proxy-arp']),
    ('delete_ip_proxy_arp_pvlan', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'ip', 'proxy-arp-pvlan']),
    ('delete_ip_source_validation', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'ip', 'source-validation']),
    ('delete_ipv6', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'ipv6']),
    ('delete_ipv6_accept_dad', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'ipv6', 'accept-dad']),
    ('delete_ipv6_address', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'ipv6', 'address']),
    ('delete_ipv6_address_autoconf', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'ipv6', 'address', 'autoconf']),
    ('delete_ipv6_address_eui64', ('bond0', '2001:db8:1::/64'), 'delete', ['interfaces', 'bonding', 'bond0', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('delete_ipv6_address_no_default_link_local', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'ipv6', 'address', 'no-default-link-local']),
    ('delete_ipv6_adjust_mss', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'ipv6', 'adjust-mss']),
    ('delete_ipv6_base_reachable_time', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'ipv6', 'base-reachable-time']),
    ('delete_ipv6_disable_forwarding', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'ipv6', 'disable-forwarding']),
    ('delete_ipv6_dup_addr_detect_transmits', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'ipv6', 'dup-addr-detect-transmits']),
    ('delete_ipv6_source_validation', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'ipv6', 'source-validation']),
    ('delete_lacp_rate', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'lacp-rate']),
    ('delete_member', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'member']),
    ('delete_member_interface', ('bond0', 'eth1'), 'delete', ['interfaces', 'bonding', 'bond0', 'member', 'interface', 'eth1']),
    ('delete_mii_mon_interval', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'mii-mon-interval']),
    ('delete_min_links', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'min-links']),
    ('delete_mirror', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'mirror']),
    ('delete_mirror_egress', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'mirror', 'egress']),
    ('delete_mirror_ingress', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'mirror', 'ingress']),
    ('delete_mode', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'mode']),
    ('delete_primary', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'primary']),
    ('delete_redirect', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'redirect']),
    ('delete_system_mac', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'system-mac']),
    ('delete_vif', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100']),
    ('delete_vif_address', ('bond0', '100', '192.0.2.1/24'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'address', '192.0.2.1/24']),
    ('delete_vif_c', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30']),
    ('delete_vif_c_address', ('bond0', '200', '30', '192.0.2.1/24'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'address', '192.0.2.1/24']),
    ('delete_vif_c_description', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'description']),
    ('delete_vif_c_dhcp_options', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options']),
    ('delete_vif_c_dhcp_options_client_id', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'client-id']),
    ('delete_vif_c_dhcp_options_default_route_distance', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'default-route-distance']),
    ('delete_vif_c_dhcp_options_host_name', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'host-name']),
    ('delete_vif_c_dhcp_options_mtu', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'mtu']),
    ('delete_vif_c_dhcp_options_no_default_route', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'no-default-route']),
    ('delete_vif_c_dhcp_options_reject', ('bond0', '200', '30', '192.0.2.1'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'reject', '192.0.2.1']),
    ('delete_vif_c_dhcp_options_user_class', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'user-class']),
    ('delete_vif_c_dhcp_options_vendor_class_id', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'vendor-class-id']),
    ('delete_vif_c_dhcpv6_options', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options']),
    ('delete_vif_c_dhcpv6_options_duid', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'duid']),
    ('delete_vif_c_dhcpv6_options_no_release', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-release']),
    ('delete_vif_c_dhcpv6_options_parameters_only', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'parameters-only']),
    ('delete_vif_c_dhcpv6_options_pd', ('bond0', '200', '30', '1'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '1']),
    ('delete_vif_c_dhcpv6_options_pd_interface', ('bond0', '200', '30', '1', 'eth2'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2']),
    ('delete_vif_c_dhcpv6_options_pd_interface_address', ('bond0', '200', '30', '1', 'eth2'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2', 'address']),
    ('delete_vif_c_dhcpv6_options_pd_interface_sla_id', ('bond0', '200', '30', '1', 'eth2'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2', 'sla-id']),
    ('delete_vif_c_dhcpv6_options_pd_length', ('bond0', '200', '30', '1'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '1', 'length']),
    ('delete_vif_c_dhcpv6_options_rapid_commit', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'rapid-commit']),
    ('delete_vif_c_dhcpv6_options_temporary', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'temporary']),
    ('delete_vif_c_disable', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'disable']),
    ('delete_vif_c_disable_link_detect', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'disable-link-detect']),
    ('delete_vif_c_ip', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ip']),
    ('delete_vif_c_ip_adjust_mss', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ip', 'adjust-mss']),
    ('delete_vif_c_ip_arp_cache_timeout', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ip', 'arp-cache-timeout']),
    ('delete_vif_c_ip_disable_arp_filter', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ip', 'disable-arp-filter']),
    ('delete_vif_c_ip_disable_forwarding', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ip', 'disable-forwarding']),
    ('delete_vif_c_ip_enable_arp_accept', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-accept']),
    ('delete_vif_c_ip_enable_arp_announce', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-announce']),
    ('delete_vif_c_ip_enable_arp_ignore', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-ignore']),
    ('delete_vif_c_ip_enable_directed_broadcast', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-directed-broadcast']),
    ('delete_vif_c_ip_enable_proxy_arp', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-proxy-arp']),
    ('delete_vif_c_ip_proxy_arp_pvlan', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ip', 'proxy-arp-pvlan']),
    ('delete_vif_c_ip_source_validation', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ip', 'source-validation']),
    ('delete_vif_c_ipv6', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ipv6']),
    ('delete_vif_c_ipv6_accept_dad', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'accept-dad']),
    ('delete_vif_c_ipv6_address', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address']),
    ('delete_vif_c_ipv6_address_autoconf', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'autoconf']),
    ('delete_vif_c_ipv6_address_eui64', ('bond0', '200', '30', '2001:db8:1::/64'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('delete_vif_c_ipv6_address_no_default_link_local', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'no-default-link-local']),
    ('delete_vif_c_ipv6_adjust_mss', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'adjust-mss']),
    ('delete_vif_c_ipv6_base_reachable_time', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'base-reachable-time']),
    ('delete_vif_c_ipv6_disable_forwarding', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'disable-forwarding']),
    ('delete_vif_c_ipv6_dup_addr_detect_transmits', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'dup-addr-detect-transmits']),
    ('delete_vif_c_ipv6_source_validation', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'source-validation']),
    ('delete_vif_c_mac', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'mac']),
    ('delete_vif_c_mirror', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'mirror']),
    ('delete_vif_c_mirror_egress', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'mirror', 'egress']),
    ('delete_vif_c_mirror_ingress', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'mirror', 'ingress']),
    ('delete_vif_c_mtu', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'mtu']),
    ('delete_vif_c_redirect', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'redirect']),
    ('delete_vif_c_vrf', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'vrf']),
    ('delete_vif_description', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'description']),
    ('delete_vif_dhcp_options', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcp-options']),
    ('delete_vif_dhcp_options_client_id', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcp-options', 'client-id']),
    ('delete_vif_dhcp_options_default_route_distance', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcp-options', 'default-route-distance']),
    ('delete_vif_dhcp_options_host_name', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcp-options', 'host-name']),
    ('delete_vif_dhcp_options_mtu', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcp-options', 'mtu']),
    ('delete_vif_dhcp_options_no_default_route', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcp-options', 'no-default-route']),
    ('delete_vif_dhcp_options_reject', ('bond0', '100', '192.0.2.1'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcp-options', 'reject', '192.0.2.1']),
    ('delete_vif_dhcp_options_user_class', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcp-options', 'user-class']),
    ('delete_vif_dhcp_options_vendor_class_id', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcp-options', 'vendor-class-id']),
    ('delete_vif_dhcpv6_options', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options']),
    ('delete_vif_dhcpv6_options_duid', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options', 'duid']),
    ('delete_vif_dhcpv6_options_no_release', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options', 'no-release']),
    ('delete_vif_dhcpv6_options_parameters_only', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options', 'parameters-only']),
    ('delete_vif_dhcpv6_options_pd', ('bond0', '100', '1'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options', 'pd', '1']),
    ('delete_vif_dhcpv6_options_pd_interface', ('bond0', '100', '1', 'eth2'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2']),
    ('delete_vif_dhcpv6_options_pd_interface_address', ('bond0', '100', '1', 'eth2'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2', 'address']),
    ('delete_vif_dhcpv6_options_pd_interface_sla_id', ('bond0', '100', '1', 'eth2'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2', 'sla-id']),
    ('delete_vif_dhcpv6_options_pd_length', ('bond0', '100', '1'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options', 'pd', '1', 'length']),
    ('delete_vif_dhcpv6_options_rapid_commit', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options', 'rapid-commit']),
    ('delete_vif_dhcpv6_options_temporary', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options', 'temporary']),
    ('delete_vif_disable', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'disable']),
    ('delete_vif_disable_link_detect', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'disable-link-detect']),
    ('delete_vif_egress_qos', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'egress-qos']),
    ('delete_vif_ingress_qos', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ingress-qos']),
    ('delete_vif_ip', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ip']),
    ('delete_vif_ip_adjust_mss', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ip', 'adjust-mss']),
    ('delete_vif_ip_arp_cache_timeout', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ip', 'arp-cache-timeout']),
    ('delete_vif_ip_disable_arp_filter', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ip', 'disable-arp-filter']),
    ('delete_vif_ip_disable_forwarding', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ip', 'disable-forwarding']),
    ('delete_vif_ip_enable_arp_accept', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ip', 'enable-arp-accept']),
    ('delete_vif_ip_enable_arp_announce', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ip', 'enable-arp-announce']),
    ('delete_vif_ip_enable_arp_ignore', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ip', 'enable-arp-ignore']),
    ('delete_vif_ip_enable_directed_broadcast', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ip', 'enable-directed-broadcast']),
    ('delete_vif_ip_enable_proxy_arp', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ip', 'enable-proxy-arp']),
    ('delete_vif_ip_proxy_arp_pvlan', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ip', 'proxy-arp-pvlan']),
    ('delete_vif_ip_source_validation', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ip', 'source-validation']),
    ('delete_vif_ipv6', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ipv6']),
    ('delete_vif_ipv6_accept_dad', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ipv6', 'accept-dad']),
    ('delete_vif_ipv6_address', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ipv6', 'address']),
    ('delete_vif_ipv6_address_autoconf', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ipv6', 'address', 'autoconf']),
    ('delete_vif_ipv6_address_eui64', ('bond0', '100', '2001:db8:1::/64'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('delete_vif_ipv6_address_no_default_link_local', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ipv6', 'address', 'no-default-link-local']),
    ('delete_vif_ipv6_adjust_mss', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ipv6', 'adjust-mss']),
    ('delete_vif_ipv6_base_reachable_time', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ipv6', 'base-reachable-time']),
    ('delete_vif_ipv6_disable_forwarding', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ipv6', 'disable-forwarding']),
    ('delete_vif_ipv6_dup_addr_detect_transmits', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ipv6', 'dup-addr-detect-transmits']),
    ('delete_vif_ipv6_source_validation', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ipv6', 'source-validation']),
    ('delete_vif_mac', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'mac']),
    ('delete_vif_mirror', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'mirror']),
    ('delete_vif_mirror_egress', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'mirror', 'egress']),
    ('delete_vif_mirror_ingress', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'mirror', 'ingress']),
    ('delete_vif_mtu', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'mtu']),
    ('delete_vif_redirect', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'redirect']),
    ('delete_vif_s', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200']),
    ('delete_vif_s_address', ('bond0', '200', '192.0.2.1/24'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'address', '192.0.2.1/24']),
    ('delete_vif_s_description', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'description']),
    ('delete_vif_s_dhcp_options', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcp-options']),
    ('delete_vif_s_dhcp_options_client_id', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcp-options', 'client-id']),
    ('delete_vif_s_dhcp_options_default_route_distance', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcp-options', 'default-route-distance']),
    ('delete_vif_s_dhcp_options_host_name', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcp-options', 'host-name']),
    ('delete_vif_s_dhcp_options_mtu', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcp-options', 'mtu']),
    ('delete_vif_s_dhcp_options_no_default_route', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcp-options', 'no-default-route']),
    ('delete_vif_s_dhcp_options_reject', ('bond0', '200', '192.0.2.1'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcp-options', 'reject', '192.0.2.1']),
    ('delete_vif_s_dhcp_options_user_class', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcp-options', 'user-class']),
    ('delete_vif_s_dhcp_options_vendor_class_id', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcp-options', 'vendor-class-id']),
    ('delete_vif_s_dhcpv6_options', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options']),
    ('delete_vif_s_dhcpv6_options_duid', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options', 'duid']),
    ('delete_vif_s_dhcpv6_options_no_release', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options', 'no-release']),
    ('delete_vif_s_dhcpv6_options_parameters_only', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options', 'parameters-only']),
    ('delete_vif_s_dhcpv6_options_pd', ('bond0', '200', '1'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options', 'pd', '1']),
    ('delete_vif_s_dhcpv6_options_pd_interface', ('bond0', '200', '1', 'eth2'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2']),
    ('delete_vif_s_dhcpv6_options_pd_interface_address', ('bond0', '200', '1', 'eth2'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2', 'address']),
    ('delete_vif_s_dhcpv6_options_pd_interface_sla_id', ('bond0', '200', '1', 'eth2'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2', 'sla-id']),
    ('delete_vif_s_dhcpv6_options_pd_length', ('bond0', '200', '1'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options', 'pd', '1', 'length']),
    ('delete_vif_s_dhcpv6_options_rapid_commit', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options', 'rapid-commit']),
    ('delete_vif_s_dhcpv6_options_temporary', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options', 'temporary']),
    ('delete_vif_s_disable', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'disable']),
    ('delete_vif_s_disable_link_detect', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'disable-link-detect']),
    ('delete_vif_s_ip', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ip']),
    ('delete_vif_s_ip_adjust_mss', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ip', 'adjust-mss']),
    ('delete_vif_s_ip_arp_cache_timeout', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ip', 'arp-cache-timeout']),
    ('delete_vif_s_ip_disable_arp_filter', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ip', 'disable-arp-filter']),
    ('delete_vif_s_ip_disable_forwarding', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ip', 'disable-forwarding']),
    ('delete_vif_s_ip_enable_arp_accept', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ip', 'enable-arp-accept']),
    ('delete_vif_s_ip_enable_arp_announce', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ip', 'enable-arp-announce']),
    ('delete_vif_s_ip_enable_arp_ignore', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ip', 'enable-arp-ignore']),
    ('delete_vif_s_ip_enable_directed_broadcast', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ip', 'enable-directed-broadcast']),
    ('delete_vif_s_ip_enable_proxy_arp', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ip', 'enable-proxy-arp']),
    ('delete_vif_s_ip_proxy_arp_pvlan', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ip', 'proxy-arp-pvlan']),
    ('delete_vif_s_ip_source_validation', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ip', 'source-validation']),
    ('delete_vif_s_ipv6', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ipv6']),
    ('delete_vif_s_ipv6_accept_dad', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ipv6', 'accept-dad']),
    ('delete_vif_s_ipv6_address', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ipv6', 'address']),
    ('delete_vif_s_ipv6_address_autoconf', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ipv6', 'address', 'autoconf']),
    ('delete_vif_s_ipv6_address_eui64', ('bond0', '200', '2001:db8:1::/64'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('delete_vif_s_ipv6_address_no_default_link_local', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ipv6', 'address', 'no-default-link-local']),
    ('delete_vif_s_ipv6_adjust_mss', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ipv6', 'adjust-mss']),
    ('delete_vif_s_ipv6_base_reachable_time', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ipv6', 'base-reachable-time']),
    ('delete_vif_s_ipv6_disable_forwarding', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ipv6', 'disable-forwarding']),
    ('delete_vif_s_ipv6_dup_addr_detect_transmits', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ipv6', 'dup-addr-detect-transmits']),
    ('delete_vif_s_ipv6_source_validation', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ipv6', 'source-validation']),
    ('delete_vif_s_mac', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'mac']),
    ('delete_vif_s_mirror', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'mirror']),
    ('delete_vif_s_mirror_egress', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'mirror', 'egress']),
    ('delete_vif_s_mirror_ingress', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'mirror', 'ingress']),
    ('delete_vif_s_mtu', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'mtu']),
    ('delete_vif_s_protocol', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'protocol']),
    ('delete_vif_s_redirect', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'redirect']),
    ('delete_vif_s_vrf', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vrf']),
    ('delete_vif_vrf', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'vrf']),
    ('set_arp_monitor_interval', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'arp-monitor', 'interval', '100']),
    ('set_arp_monitor_target', ('bond0', '192.0.2.1'), 'set', ['interfaces', 'bonding', 'bond0', 'arp-monitor', 'target', '192.0.2.1']),
    ('set_dhcp_options_client_id', ('bond0', 'client1'), 'set', ['interfaces', 'bonding', 'bond0', 'dhcp-options', 'client-id', 'client1']),
    ('set_dhcp_options_default_route_distance', ('bond0', '210'), 'set', ['interfaces', 'bonding', 'bond0', 'dhcp-options', 'default-route-distance', '210']),
    ('set_dhcp_options_host_name', ('bond0', 'host1'), 'set', ['interfaces', 'bonding', 'bond0', 'dhcp-options', 'host-name', 'host1']),
    ('set_dhcp_options_mtu', ('bond0',), 'set', ['interfaces', 'bonding', 'bond0', 'dhcp-options', 'mtu']),
    ('set_dhcp_options_no_default_route', ('bond0',), 'set', ['interfaces', 'bonding', 'bond0', 'dhcp-options', 'no-default-route']),
    ('set_dhcp_options_reject', ('bond0', '192.0.2.1'), 'set', ['interfaces', 'bonding', 'bond0', 'dhcp-options', 'reject', '192.0.2.1']),
    ('set_dhcp_options_user_class', ('bond0', 'class1'), 'set', ['interfaces', 'bonding', 'bond0', 'dhcp-options', 'user-class', 'class1']),
    ('set_dhcp_options_vendor_class_id', ('bond0', 'vendor1'), 'set', ['interfaces', 'bonding', 'bond0', 'dhcp-options', 'vendor-class-id', 'vendor1']),
    ('set_dhcpv6_options_duid', ('bond0', '00:01:00:01'), 'set', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options', 'duid', '00:01:00:01']),
    ('set_dhcpv6_options_no_release', ('bond0',), 'set', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options', 'no-release']),
    ('set_dhcpv6_options_parameters_only', ('bond0',), 'set', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options', 'parameters-only']),
    ('set_dhcpv6_options_pd_interface', ('bond0', '1', 'eth2'), 'set', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2']),
    ('set_dhcpv6_options_pd_interface_address', ('bond0', '1', 'eth2', '1'), 'set', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2', 'address', '1']),
    ('set_dhcpv6_options_pd_interface_sla_id', ('bond0', '1', 'eth2', '1'), 'set', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2', 'sla-id', '1']),
    ('set_dhcpv6_options_pd_length', ('bond0', '1', '64'), 'set', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options', 'pd', '1', 'length', '64']),
    ('set_dhcpv6_options_rapid_commit', ('bond0',), 'set', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options', 'rapid-commit']),
    ('set_dhcpv6_options_temporary', ('bond0',), 'set', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options', 'temporary']),
    ('set_disable_link_detect', ('bond0',), 'set', ['interfaces', 'bonding', 'bond0', 'disable-link-detect']),
    ('set_evpn_es_df_pref', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'evpn', 'es-df-pref', '100']),
    ('set_evpn_es_id', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'evpn', 'es-id', '100']),
    ('set_evpn_es_sys_mac', ('bond0', '00:50:56:00:00:03'), 'set', ['interfaces', 'bonding', 'bond0', 'evpn', 'es-sys-mac', '00:50:56:00:00:03']),
    ('set_evpn_uplink', ('bond0',), 'set', ['interfaces', 'bonding', 'bond0', 'evpn', 'uplink']),
    ('set_hash_policy', ('bond0', 'layer3+4'), 'set', ['interfaces', 'bonding', 'bond0', 'hash-policy', 'layer3+4']),
    ('set_interface', ('bond0',), 'set', ['interfaces', 'bonding', 'bond0']),
    ('set_interface_address', ('bond0', '192.0.2.1/24'), 'set', ['interfaces', 'bonding', 'bond0', 'address', '192.0.2.1/24']),
    ('set_interface_description', ('bond0', 'uplink'), 'set', ['interfaces', 'bonding', 'bond0', 'description', 'uplink']),
    ('set_interface_disable', ('bond0',), 'set', ['interfaces', 'bonding', 'bond0', 'disable']),
    ('set_interface_mac', ('bond0', '00:50:56:00:00:03'), 'set', ['interfaces', 'bonding', 'bond0', 'mac', '00:50:56:00:00:03']),
    ('set_interface_mtu', ('bond0', '1500'), 'set', ['interfaces', 'bonding', 'bond0', 'mtu', '1500']),
    ('set_interface_vrf', ('bond0', 'blue'), 'set', ['interfaces', 'bonding', 'bond0', 'vrf', 'blue']),
    ('set_ip_adjust_mss', ('bond0', '1400'), 'set', ['interfaces', 'bonding', 'bond0', 'ip', 'adjust-mss', '1400']),
    ('set_ip_arp_cache_timeout', ('bond0', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'ip', 'arp-cache-timeout', '30']),
    ('set_ip_disable_arp_filter', ('bond0',), 'set', ['interfaces', 'bonding', 'bond0', 'ip', 'disable-arp-filter']),
    ('set_ip_disable_forwarding', ('bond0',), 'set', ['interfaces', 'bonding', 'bond0', 'ip', 'disable-forwarding']),
    ('set_ip_enable_arp_accept', ('bond0',), 'set', ['interfaces', 'bonding', 'bond0', 'ip', 'enable-arp-accept']),
    ('set_ip_enable_arp_announce', ('bond0',), 'set', ['interfaces', 'bonding', 'bond0', 'ip', 'enable-arp-announce']),
    ('set_ip_enable_arp_ignore', ('bond0',), 'set', ['interfaces', 'bonding', 'bond0', 'ip', 'enable-arp-ignore']),
    ('set_ip_enable_directed_broadcast', ('bond0',), 'set', ['interfaces', 'bonding', 'bond0', 'ip', 'enable-directed-broadcast']),
    ('set_ip_enable_proxy_arp', ('bond0',), 'set', ['interfaces', 'bonding', 'bond0', 'ip', 'enable-proxy-arp']),
    ('set_ip_proxy_arp_pvlan', ('bond0',), 'set', ['interfaces', 'bonding', 'bond0', 'ip', 'proxy-arp-pvlan']),
    ('set_ip_source_validation', ('bond0', 'strict'), 'set', ['interfaces', 'bonding', 'bond0', 'ip', 'source-validation', 'strict']),
    ('set_ipv6_accept_dad', ('bond0', '1'), 'set', ['interfaces', 'bonding', 'bond0', 'ipv6', 'accept-dad', '1']),
    ('set_ipv6_address_autoconf', ('bond0',), 'set', ['interfaces', 'bonding', 'bond0', 'ipv6', 'address', 'autoconf']),
    ('set_ipv6_address_eui64', ('bond0', '2001:db8:1::/64'), 'set', ['interfaces', 'bonding', 'bond0', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('set_ipv6_address_no_default_link_local', ('bond0',), 'set', ['interfaces', 'bonding', 'bond0', 'ipv6', 'address', 'no-default-link-local']),
    ('set_ipv6_adjust_mss', ('bond0', '1400'), 'set', ['interfaces', 'bonding', 'bond0', 'ipv6', 'adjust-mss', '1400']),
    ('set_ipv6_base_reachable_time', ('bond0', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'ipv6', 'base-reachable-time', '30']),
    ('set_ipv6_disable_forwarding', ('bond0',), 'set', ['interfaces', 'bonding', 'bond0', 'ipv6', 'disable-forwarding']),
    ('set_ipv6_dup_addr_detect_transmits', ('bond0', '1'), 'set', ['interfaces', 'bonding', 'bond0', 'ipv6', 'dup-addr-detect-transmits', '1']),
    ('set_ipv6_source_validation', ('bond0', 'strict'), 'set', ['interfaces', 'bonding', 'bond0', 'ipv6', 'source-validation', 'strict']),
    ('set_lacp_rate', ('bond0', 'fast'), 'set', ['interfaces', 'bonding', 'bond0', 'lacp-rate', 'fast']),
    ('set_member_interface', ('bond0', 'eth1'), 'set', ['interfaces', 'bonding', 'bond0', 'member', 'interface', 'eth1']),
    ('set_mii_mon_interval', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'mii-mon-interval', '100']),
    ('set_min_links', ('bond0', '2'), 'set', ['interfaces', 'bonding', 'bond0', 'min-links', '2']),
    ('set_mirror_egress', ('bond0', 'eth2'), 'set', ['interfaces', 'bonding', 'bond0', 'mirror', 'egress', 'eth2']),
    ('set_mirror_ingress', ('bond0', 'eth2'), 'set', ['interfaces', 'bonding', 'bond0', 'mirror', 'ingress', 'eth2']),
    ('set_mode', ('bond0', 'active-backup'), 'set', ['interfaces', 'bonding', 'bond0', 'mode', 'active-backup']),
    ('set_primary', ('bond0', 'eth1'), 'set', ['interfaces', 'bonding', 'bond0', 'primary', 'eth1']),
    ('set_redirect', ('bond0', 'eth2'), 'set', ['interfaces', 'bonding', 'bond0', 'redirect', 'eth2']),
    ('set_system_mac', ('bond0', '00:50:56:00:00:01'), 'set', ['interfaces', 'bonding', 'bond0', 'system-mac', '00:50:56:00:00:01']),
    ('set_vif', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100']),
    ('set_vif_address', ('bond0', '100', '192.0.2.1/24'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'address', '192.0.2.1/24']),
    ('set_vif_c', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30']),
    ('set_vif_c_address', ('bond0', '200', '30', '192.0.2.1/24'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'address', '192.0.2.1/24']),
    ('set_vif_c_description', ('bond0', '200', '30', 'uplink'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'description', 'uplink']),
    ('set_vif_c_dhcp_options_client_id', ('bond0', '200', '30', 'client1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'client-id', 'client1']),
    ('set_vif_c_dhcp_options_default_route_distance', ('bond0', '200', '30', '210'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'default-route-distance', '210']),
    ('set_vif_c_dhcp_options_host_name', ('bond0', '200', '30', 'host1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'host-name', 'host1']),
    ('set_vif_c_dhcp_options_mtu', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'mtu']),
    ('set_vif_c_dhcp_options_no_default_route', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'no-default-route']),
    ('set_vif_c_dhcp_options_reject', ('bond0', '200', '30', '192.0.2.1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'reject', '192.0.2.1']),
    ('set_vif_c_dhcp_options_user_class', ('bond0', '200', '30', 'class1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'user-class', 'class1']),
    ('set_vif_c_dhcp_options_vendor_class_id', ('bond0', '200', '30', 'vendor1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'vendor-class-id', 'vendor1']),
    ('set_vif_c_dhcpv6_options_duid', ('bond0', '200', '30', '00:01:00:01'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'duid', '00:01:00:01']),
    ('set_vif_c_dhcpv6_options_no_release', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-release']),
    ('set_vif_c_dhcpv6_options_parameters_only', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'parameters-only']),
    ('set_vif_c_dhcpv6_options_pd_interface', ('bond0', '200', '30', '1', 'eth2'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2']),
    ('set_vif_c_dhcpv6_options_pd_interface_address', ('bond0', '200', '30', '1', 'eth2', '1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2', 'address', '1']),
    ('set_vif_c_dhcpv6_options_pd_interface_sla_id', ('bond0', '200', '30', '1', 'eth2', '1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2', 'sla-id', '1']),
    ('set_vif_c_dhcpv6_options_pd_length', ('bond0', '200', '30', '1', '64'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '1', 'length', '64']),
    ('set_vif_c_dhcpv6_options_rapid_commit', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'rapid-commit']),
    ('set_vif_c_dhcpv6_options_temporary', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'temporary']),
    ('set_vif_c_disable', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'disable']),
    ('set_vif_c_disable_link_detect', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'disable-link-detect']),
    ('set_vif_c_ip_adjust_mss', ('bond0', '200', '30', '1400'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ip', 'adjust-mss', '1400']),
    ('set_vif_c_ip_arp_cache_timeout', ('bond0', '200', '30', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ip', 'arp-cache-timeout', '30']),
    ('set_vif_c_ip_disable_arp_filter', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ip', 'disable-arp-filter']),
    ('set_vif_c_ip_disable_forwarding', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ip', 'disable-forwarding']),
    ('set_vif_c_ip_enable_arp_accept', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-accept']),
    ('set_vif_c_ip_enable_arp_announce', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-announce']),
    ('set_vif_c_ip_enable_arp_ignore', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-ignore']),
    ('set_vif_c_ip_enable_directed_broadcast', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-directed-broadcast']),
    ('set_vif_c_ip_enable_proxy_arp', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-proxy-arp']),
    ('set_vif_c_ip_proxy_arp_pvlan', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ip', 'proxy-arp-pvlan']),
    ('set_vif_c_ip_source_validation', ('bond0', '200', '30', 'strict'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ip', 'source-validation', 'strict']),
    ('set_vif_c_ipv6_accept_dad', ('bond0', '200', '30', '1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'accept-dad', '1']),
    ('set_vif_c_ipv6_address_autoconf', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'autoconf']),
    ('set_vif_c_ipv6_address_eui64', ('bond0', '200', '30', '2001:db8:1::/64'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('set_vif_c_ipv6_address_no_default_link_local', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'no-default-link-local']),
    ('set_vif_c_ipv6_adjust_mss', ('bond0', '200', '30', '1400'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'adjust-mss', '1400']),
    ('set_vif_c_ipv6_base_reachable_time', ('bond0', '200', '30', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'base-reachable-time', '30']),
    ('set_vif_c_ipv6_disable_forwarding', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'disable-forwarding']),
    ('set_vif_c_ipv6_dup_addr_detect_transmits', ('bond0', '200', '30', '1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'dup-addr-detect-transmits', '1']),
    ('set_vif_c_ipv6_source_validation', ('bond0', '200', '30', 'strict'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'source-validation', 'strict']),
    ('set_vif_c_mac', ('bond0', '200', '30', '00:50:56:00:00:03'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'mac', '00:50:56:00:00:03']),
    ('set_vif_c_mirror_egress', ('bond0', '200', '30', 'eth2'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'mirror', 'egress', 'eth2']),
    ('set_vif_c_mirror_ingress', ('bond0', '200', '30', 'eth2'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'mirror', 'ingress', 'eth2']),
    ('set_vif_c_mtu', ('bond0', '200', '30', '1500'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'mtu', '1500']),
    ('set_vif_c_redirect', ('bond0', '200', '30', 'eth2'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'redirect', 'eth2']),
    ('set_vif_c_vrf', ('bond0', '200', '30', 'blue'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'vrf', 'blue']),
    ('set_vif_description', ('bond0', '100', 'uplink'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'description', 'uplink']),
    ('set_vif_dhcp_options_client_id', ('bond0', '100', 'client1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcp-options', 'client-id', 'client1']),
    ('set_vif_dhcp_options_default_route_distance', ('bond0', '100', '210'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcp-options', 'default-route-distance', '210']),
    ('set_vif_dhcp_options_host_name', ('bond0', '100', 'host1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcp-options', 'host-name', 'host1']),
    ('set_vif_dhcp_options_mtu', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcp-options', 'mtu']),
    ('set_vif_dhcp_options_no_default_route', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcp-options', 'no-default-route']),
    ('set_vif_dhcp_options_reject', ('bond0', '100', '192.0.2.1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcp-options', 'reject', '192.0.2.1']),
    ('set_vif_dhcp_options_user_class', ('bond0', '100', 'class1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcp-options', 'user-class', 'class1']),
    ('set_vif_dhcp_options_vendor_class_id', ('bond0', '100', 'vendor1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcp-options', 'vendor-class-id', 'vendor1']),
    ('set_vif_dhcpv6_options_duid', ('bond0', '100', '00:01:00:01'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options', 'duid', '00:01:00:01']),
    ('set_vif_dhcpv6_options_no_release', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options', 'no-release']),
    ('set_vif_dhcpv6_options_parameters_only', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options', 'parameters-only']),
    ('set_vif_dhcpv6_options_pd_interface', ('bond0', '100', '1', 'eth2'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2']),
    ('set_vif_dhcpv6_options_pd_interface_address', ('bond0', '100', '1', 'eth2', '1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2', 'address', '1']),
    ('set_vif_dhcpv6_options_pd_interface_sla_id', ('bond0', '100', '1', 'eth2', '1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2', 'sla-id', '1']),
    ('set_vif_dhcpv6_options_pd_length', ('bond0', '100', '1', '64'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options', 'pd', '1', 'length', '64']),
    ('set_vif_dhcpv6_options_rapid_commit', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options', 'rapid-commit']),
    ('set_vif_dhcpv6_options_temporary', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options', 'temporary']),
    ('set_vif_disable', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'disable']),
    ('set_vif_disable_link_detect', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'disable-link-detect']),
    ('set_vif_egress_qos', ('bond0', '100', '0:1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'egress-qos', '0:1']),
    ('set_vif_ingress_qos', ('bond0', '100', '0:1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ingress-qos', '0:1']),
    ('set_vif_ip_adjust_mss', ('bond0', '100', '1400'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ip', 'adjust-mss', '1400']),
    ('set_vif_ip_arp_cache_timeout', ('bond0', '100', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ip', 'arp-cache-timeout', '30']),
    ('set_vif_ip_disable_arp_filter', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ip', 'disable-arp-filter']),
    ('set_vif_ip_disable_forwarding', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ip', 'disable-forwarding']),
    ('set_vif_ip_enable_arp_accept', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ip', 'enable-arp-accept']),
    ('set_vif_ip_enable_arp_announce', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ip', 'enable-arp-announce']),
    ('set_vif_ip_enable_arp_ignore', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ip', 'enable-arp-ignore']),
    ('set_vif_ip_enable_directed_broadcast', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ip', 'enable-directed-broadcast']),
    ('set_vif_ip_enable_proxy_arp', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ip', 'enable-proxy-arp']),
    ('set_vif_ip_proxy_arp_pvlan', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ip', 'proxy-arp-pvlan']),
    ('set_vif_ip_source_validation', ('bond0', '100', 'strict'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ip', 'source-validation', 'strict']),
    ('set_vif_ipv6_accept_dad', ('bond0', '100', '1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ipv6', 'accept-dad', '1']),
    ('set_vif_ipv6_address_autoconf', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ipv6', 'address', 'autoconf']),
    ('set_vif_ipv6_address_eui64', ('bond0', '100', '2001:db8:1::/64'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('set_vif_ipv6_address_no_default_link_local', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ipv6', 'address', 'no-default-link-local']),
    ('set_vif_ipv6_adjust_mss', ('bond0', '100', '1400'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ipv6', 'adjust-mss', '1400']),
    ('set_vif_ipv6_base_reachable_time', ('bond0', '100', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ipv6', 'base-reachable-time', '30']),
    ('set_vif_ipv6_disable_forwarding', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ipv6', 'disable-forwarding']),
    ('set_vif_ipv6_dup_addr_detect_transmits', ('bond0', '100', '1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ipv6', 'dup-addr-detect-transmits', '1']),
    ('set_vif_ipv6_source_validation', ('bond0', '100', 'strict'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ipv6', 'source-validation', 'strict']),
    ('set_vif_mac', ('bond0', '100', '00:50:56:00:00:03'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'mac', '00:50:56:00:00:03']),
    ('set_vif_mirror_egress', ('bond0', '100', 'eth2'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'mirror', 'egress', 'eth2']),
    ('set_vif_mirror_ingress', ('bond0', '100', 'eth2'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'mirror', 'ingress', 'eth2']),
    ('set_vif_mtu', ('bond0', '100', '1500'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'mtu', '1500']),
    ('set_vif_redirect', ('bond0', '100', 'eth2'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'redirect', 'eth2']),
    ('set_vif_s', ('bond0', '200'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200']),
    ('set_vif_s_address', ('bond0', '200', '192.0.2.1/24'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'address', '192.0.2.1/24']),
    ('set_vif_s_description', ('bond0', '200', 'uplink'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'description', 'uplink']),
    ('set_vif_s_dhcp_options_client_id', ('bond0', '200', 'client1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcp-options', 'client-id', 'client1']),
    ('set_vif_s_dhcp_options_default_route_distance', ('bond0', '200', '210'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcp-options', 'default-route-distance', '210']),
    ('set_vif_s_dhcp_options_host_name', ('bond0', '200', 'host1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcp-options', 'host-name', 'host1']),
    ('set_vif_s_dhcp_options_mtu', ('bond0', '200'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcp-options', 'mtu']),
    ('set_vif_s_dhcp_options_no_default_route', ('bond0', '200'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcp-options', 'no-default-route']),
    ('set_vif_s_dhcp_options_reject', ('bond0', '200', '192.0.2.1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcp-options', 'reject', '192.0.2.1']),
    ('set_vif_s_dhcp_options_user_class', ('bond0', '200', 'class1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcp-options', 'user-class', 'class1']),
    ('set_vif_s_dhcp_options_vendor_class_id', ('bond0', '200', 'vendor1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcp-options', 'vendor-class-id', 'vendor1']),
    ('set_vif_s_dhcpv6_options_duid', ('bond0', '200', '00:01:00:01'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options', 'duid', '00:01:00:01']),
    ('set_vif_s_dhcpv6_options_no_release', ('bond0', '200'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options', 'no-release']),
    ('set_vif_s_dhcpv6_options_parameters_only', ('bond0', '200'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options', 'parameters-only']),
    ('set_vif_s_dhcpv6_options_pd_interface', ('bond0', '200', '1', 'eth2'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2']),
    ('set_vif_s_dhcpv6_options_pd_interface_address', ('bond0', '200', '1', 'eth2', '1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2', 'address', '1']),
    ('set_vif_s_dhcpv6_options_pd_interface_sla_id', ('bond0', '200', '1', 'eth2', '1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options', 'pd', '1', 'interface', 'eth2', 'sla-id', '1']),
    ('set_vif_s_dhcpv6_options_pd_length', ('bond0', '200', '1', '64'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options', 'pd', '1', 'length', '64']),
    ('set_vif_s_dhcpv6_options_rapid_commit', ('bond0', '200'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options', 'rapid-commit']),
    ('set_vif_s_dhcpv6_options_temporary', ('bond0', '200'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options', 'temporary']),
    ('set_vif_s_disable', ('bond0', '200'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'disable']),
    ('set_vif_s_disable_link_detect', ('bond0', '200'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'disable-link-detect']),
    ('set_vif_s_ip_adjust_mss', ('bond0', '200', '1400'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ip', 'adjust-mss', '1400']),
    ('set_vif_s_ip_arp_cache_timeout', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ip', 'arp-cache-timeout', '30']),
    ('set_vif_s_ip_disable_arp_filter', ('bond0', '200'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ip', 'disable-arp-filter']),
    ('set_vif_s_ip_disable_forwarding', ('bond0', '200'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ip', 'disable-forwarding']),
    ('set_vif_s_ip_enable_arp_accept', ('bond0', '200'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ip', 'enable-arp-accept']),
    ('set_vif_s_ip_enable_arp_announce', ('bond0', '200'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ip', 'enable-arp-announce']),
    ('set_vif_s_ip_enable_arp_ignore', ('bond0', '200'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ip', 'enable-arp-ignore']),
    ('set_vif_s_ip_enable_directed_broadcast', ('bond0', '200'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ip', 'enable-directed-broadcast']),
    ('set_vif_s_ip_enable_proxy_arp', ('bond0', '200'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ip', 'enable-proxy-arp']),
    ('set_vif_s_ip_proxy_arp_pvlan', ('bond0', '200'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ip', 'proxy-arp-pvlan']),
    ('set_vif_s_ip_source_validation', ('bond0', '200', 'strict'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ip', 'source-validation', 'strict']),
    ('set_vif_s_ipv6_accept_dad', ('bond0', '200', '1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ipv6', 'accept-dad', '1']),
    ('set_vif_s_ipv6_address_autoconf', ('bond0', '200'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ipv6', 'address', 'autoconf']),
    ('set_vif_s_ipv6_address_eui64', ('bond0', '200', '2001:db8:1::/64'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('set_vif_s_ipv6_address_no_default_link_local', ('bond0', '200'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ipv6', 'address', 'no-default-link-local']),
    ('set_vif_s_ipv6_adjust_mss', ('bond0', '200', '1400'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ipv6', 'adjust-mss', '1400']),
    ('set_vif_s_ipv6_base_reachable_time', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ipv6', 'base-reachable-time', '30']),
    ('set_vif_s_ipv6_disable_forwarding', ('bond0', '200'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ipv6', 'disable-forwarding']),
    ('set_vif_s_ipv6_dup_addr_detect_transmits', ('bond0', '200', '1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ipv6', 'dup-addr-detect-transmits', '1']),
    ('set_vif_s_ipv6_source_validation', ('bond0', '200', 'strict'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ipv6', 'source-validation', 'strict']),
    ('set_vif_s_mac', ('bond0', '200', '00:50:56:00:00:03'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'mac', '00:50:56:00:00:03']),
    ('set_vif_s_mirror_egress', ('bond0', '200', 'eth2'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'mirror', 'egress', 'eth2']),
    ('set_vif_s_mirror_ingress', ('bond0', '200', 'eth2'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'mirror', 'ingress', 'eth2']),
    ('set_vif_s_mtu', ('bond0', '200', '1500'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'mtu', '1500']),
    ('set_vif_s_protocol', ('bond0', '200', '802.1q'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'protocol', '802.1q']),
    ('set_vif_s_redirect', ('bond0', '200', 'eth2'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'redirect', 'eth2']),
    ('set_vif_s_vrf', ('bond0', '200', 'blue'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vrf', 'blue']),
    ('set_vif_vrf', ('bond0', '100', 'blue'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'vrf', 'blue']),
]

V15_ONLY_CASES = [
    ('delete_dhcpv6_options_no_request_dns', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options', 'no-request-dns']),
    ('delete_dhcpv6_options_no_request_domain_name', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options', 'no-request-domain-name']),
    ('delete_eapol', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'eapol']),
    ('delete_eapol_ca_certificate', ('bond0', 'CA1'), 'delete', ['interfaces', 'bonding', 'bond0', 'eapol', 'ca-certificate', 'CA1']),
    ('delete_eapol_certificate', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'eapol', 'certificate']),
    ('delete_eapol_passphrase', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'eapol', 'passphrase']),
    ('delete_ipv6_address_interface_identifier', ('bond0',), 'delete', ['interfaces', 'bonding', 'bond0', 'ipv6', 'address', 'interface-identifier']),
    ('delete_vif_c_dhcpv6_options_no_request_dns', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-request-dns']),
    ('delete_vif_c_dhcpv6_options_no_request_domain_name', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-request-domain-name']),
    ('delete_vif_c_ipv6_address_interface_identifier', ('bond0', '200', '30'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'interface-identifier']),
    ('delete_vif_dhcpv6_options_no_request_dns', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options', 'no-request-dns']),
    ('delete_vif_dhcpv6_options_no_request_domain_name', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options', 'no-request-domain-name']),
    ('delete_vif_ipv6_address_interface_identifier', ('bond0', '100'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ipv6', 'address', 'interface-identifier']),
    ('delete_vif_s_dhcpv6_options_no_request_dns', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options', 'no-request-dns']),
    ('delete_vif_s_dhcpv6_options_no_request_domain_name', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options', 'no-request-domain-name']),
    ('delete_vif_s_ipv6_address_interface_identifier', ('bond0', '200'), 'delete', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ipv6', 'address', 'interface-identifier']),
    ('set_dhcpv6_options_no_request_dns', ('bond0',), 'set', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options', 'no-request-dns']),
    ('set_dhcpv6_options_no_request_domain_name', ('bond0',), 'set', ['interfaces', 'bonding', 'bond0', 'dhcpv6-options', 'no-request-domain-name']),
    ('set_eapol_ca_certificate', ('bond0', 'CA1'), 'set', ['interfaces', 'bonding', 'bond0', 'eapol', 'ca-certificate', 'CA1']),
    ('set_eapol_certificate', ('bond0', 'CERT1'), 'set', ['interfaces', 'bonding', 'bond0', 'eapol', 'certificate', 'CERT1']),
    ('set_eapol_passphrase', ('bond0', 'secret'), 'set', ['interfaces', 'bonding', 'bond0', 'eapol', 'passphrase', 'secret']),
    ('set_ipv6_address_interface_identifier', ('bond0', '::1'), 'set', ['interfaces', 'bonding', 'bond0', 'ipv6', 'address', 'interface-identifier', '::1']),
    ('set_vif_c_dhcpv6_options_no_request_dns', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-request-dns']),
    ('set_vif_c_dhcpv6_options_no_request_domain_name', ('bond0', '200', '30'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-request-domain-name']),
    ('set_vif_c_ipv6_address_interface_identifier', ('bond0', '200', '30', '::1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'interface-identifier', '::1']),
    ('set_vif_dhcpv6_options_no_request_dns', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options', 'no-request-dns']),
    ('set_vif_dhcpv6_options_no_request_domain_name', ('bond0', '100'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'dhcpv6-options', 'no-request-domain-name']),
    ('set_vif_ipv6_address_interface_identifier', ('bond0', '100', '::1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif', '100', 'ipv6', 'address', 'interface-identifier', '::1']),
    ('set_vif_s_dhcpv6_options_no_request_dns', ('bond0', '200'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options', 'no-request-dns']),
    ('set_vif_s_dhcpv6_options_no_request_domain_name', ('bond0', '200'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'dhcpv6-options', 'no-request-domain-name']),
    ('set_vif_s_ipv6_address_interface_identifier', ('bond0', '200', '::1'), 'set', ['interfaces', 'bonding', 'bond0', 'vif-s', '200', 'ipv6', 'address', 'interface-identifier', '::1']),
]



@pytest.mark.parametrize("version", ["1.4.3", "1.5", ROLLING])
@pytest.mark.parametrize("method,args,op,expected_path", COMMON_CASES, ids=[c[0] for c in COMMON_CASES])
def test_common_paths(version, method, args, op, expected_path):
    _run(version, method, args, op, expected_path)


@pytest.mark.parametrize("version", ["1.5", ROLLING])
@pytest.mark.parametrize("method,args,op,expected_path", V15_ONLY_CASES, ids=[c[0] for c in V15_ONLY_CASES])
def test_v15_only_paths(version, method, args, op, expected_path):
    _run(version, method, args, op, expected_path)


@pytest.mark.parametrize("method,args,op,expected_path", V15_ONLY_CASES, ids=[c[0] for c in V15_ONLY_CASES])
def test_v15_only_ops_raise_on_14(method, args, op, expected_path):
    builder = BondingInterfaceBuilderMixin(version="1.4.3")
    with pytest.raises(ValueError, match="not supported on this device"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def test_every_eapol_op_is_v15_only():
    eapol = {name for name in _ops(BondingInterfaceBuilderMixin) if "eapol" in name}
    assert eapol == {
        "delete_eapol", "set_eapol_ca_certificate", "delete_eapol_ca_certificate",
        "set_eapol_certificate", "delete_eapol_certificate",
        "set_eapol_passphrase", "delete_eapol_passphrase",
    }
    assert eapol <= {c[0] for c in V15_ONLY_CASES}


def _ops(cls):
    return {
        name: [p for p in inspect.signature(fn).parameters if p != "self"]
        for name, fn in inspect.getmembers(cls, inspect.isfunction)
        if re.match(r"(set|delete|create)_", name)
    }


def test_every_builder_op_has_a_golden_row():
    rows = [c[0] for c in COMMON_CASES + V15_ONLY_CASES]
    assert len(rows) == len(set(rows))
    assert set(_ops(BondingInterfaceBuilderMixin)) == set(rows)


OWN_OPS = {
    "set_mode", "delete_mode",
    "set_hash_policy", "delete_hash_policy",
    "set_lacp_rate", "delete_lacp_rate",
    "set_min_links", "delete_min_links",
    "set_mii_mon_interval", "delete_mii_mon_interval",
    "set_primary", "delete_primary",
    "set_system_mac", "delete_system_mac",
    "set_member_interface", "delete_member_interface", "delete_member",
    "set_arp_monitor_interval", "delete_arp_monitor_interval",
    "set_arp_monitor_target", "delete_arp_monitor_target", "delete_arp_monitor",
    "set_evpn_es_df_pref", "delete_evpn_es_df_pref",
    "set_evpn_es_id", "delete_evpn_es_id",
    "set_evpn_es_sys_mac", "delete_evpn_es_sys_mac",
}
# Ethernet hardware leaves the bonding tree does not have on either lab.
ETHERNET_ONLY = re.compile(
    r"(set|delete)_(interface_(duplex|speed|hw_id)|disable_flow_control|offload|ring_buffer|"
    r"switchdev|interrupt_coalescing)"
)


def test_shared_leaves_use_the_ethernet_op_names_and_signatures():
    """The screen drives bonds through the ethernet save-ops and the shared VLAN dialogs."""
    own = _ops(BondingInterfaceBuilderMixin)
    ethernet = _ops(EthernetInterfaceBuilderMixin)
    assert set(own) - set(ethernet) == OWN_OPS
    assert {name for name in ethernet if name not in own} == {
        name for name in ethernet if ETHERNET_ONLY.match(name)
    }
    for name in set(own) & set(ethernet):
        assert own[name] == ethernet[name], name


def test_beta_names_are_gone():
    own = set(dir(BondingInterfaceBuilderMixin))
    for name in ("add_member_interface", "delete_all_members", "add_arp_monitor_target",
                 "delete_all_dhcp_options", "delete_all_dhcpv6_options", "disable", "enable",
                 "set_interface_redirect", "set_interface_disable_link_detect"):
        assert name not in own, name


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_shared_ops_emit_the_ethernet_path_under_bonding(version):
    ethernet_ops = _ops(EthernetInterfaceBuilderMixin)
    rows = COMMON_CASES + (V15_ONLY_CASES if version == ROLLING else [])
    for method, args, op, expected_path in rows:
        if method not in ethernet_ops:
            continue
        builder = EthernetInterfaceBuilderMixin(version=version)
        getattr(builder, method)(*args)
        (item,) = builder.get_operations()
        assert item["op"] == op
        assert item["path"] == ["interfaces", "ethernet"] + expected_path[2:], method


@pytest.mark.parametrize("method,args,leaf", [
    ("set_ip_adjust_mss", ("bond0",), ["ip", "adjust-mss"]),
    ("set_ipv6_adjust_mss", ("bond0",), ["ipv6", "adjust-mss"]),
    ("set_vif_ip_adjust_mss", ("bond0", "100"), ["vif", "100", "ip", "adjust-mss"]),
    ("set_vif_s_ipv6_adjust_mss", ("bond0", "200"), ["vif-s", "200", "ipv6", "adjust-mss"]),
    ("set_vif_c_ip_adjust_mss", ("bond0", "200", "30"), ["vif-s", "200", "vif-c", "30", "ip", "adjust-mss"]),
])
def test_adjust_mss_keyword_is_the_value_of_the_one_leaf(method, args, leaf):
    """``adjust-mss`` is one value leaf: the keyword rides the value op."""
    builder = BondingInterfaceBuilderMixin(version="1.4.3")
    getattr(builder, method)(*args, "clamp-mss-to-pmtu")
    assert [(item["op"], item["path"]) for item in builder.get_operations()] == [
        ("set", ["interfaces", "bonding", "bond0"] + leaf + ["clamp-mss-to-pmtu"]),
    ]
    assert not [name for name in _ops(BondingInterfaceBuilderMixin) if "clamp" in name]


@pytest.mark.parametrize("prefix,ids", [("", ()), ("vif_", ("100",)), ("vif_s_", ("200",)), ("vif_c_", ("200", "30"))])
def test_prefix_delegation_needs_an_interface_at_every_level(prefix, ids):
    """Both labs reject a PD with no interface: there is no bare-PD set op (as ethernet)."""
    own = _ops(BondingInterfaceBuilderMixin)
    assert f"set_{prefix}dhcpv6_options_pd" not in own
    assert own[f"set_{prefix}dhcpv6_options_pd_interface"][-2:] == ["pd_id", "pd_interface"]


@pytest.mark.parametrize("op", [
    "delete_dhcp_options", "delete_dhcpv6_options", "delete_ip", "delete_ipv6", "delete_ipv6_address",
    "delete_mirror", "delete_eapol", "delete_evpn", "delete_arp_monitor", "delete_member",
])
def test_every_bare_container_has_a_section_delete(op):
    """Deleting the last leaf under these leaves a bare container on both labs."""
    assert op in _ops(BondingInterfaceBuilderMixin)


def test_builder_has_no_version_string_checks():
    source = BUILDER.read_text()
    for needle in ("version_info", "is_1_5", "is_v15", '"1.5"', '"1.4"', "in self.version"):
        assert needle not in source, needle
