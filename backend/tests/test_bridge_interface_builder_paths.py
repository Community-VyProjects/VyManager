"""Golden (method, args, op, expected_path) cases for BridgeInterfaceBuilderMixin.

Every set/delete op of the builder has one row. COMMON_CASES run on 1.4 and
1.5; V15_ONLY_CASES are the leaves only the 1.5 lab has (dhcpv6 no-request-*
and ipv6 interface-identifier on the interface and each vif, and member
interface bpdu-guard / root-guard / disable-learning) and raise ValueError on
1.4. Paths were walked against both labs' node.def lists (1.4.3 and rolling);
sample values pass the lab validators.
"""

import inspect
import re
from pathlib import Path

import pytest

from vyos_builders.interfaces.bonding import BondingInterfaceBuilderMixin
from vyos_builders.interfaces.bridge import BridgeInterfaceBuilderMixin
from vyos_builders.interfaces.ethernet import EthernetInterfaceBuilderMixin
from vyos_builders.interfaces.virtual_ethernet import VirtualEthernetInterfaceBuilderMixin

ROLLING = "2026.09.23-0027-rolling"
BUILDER = Path(__file__).resolve().parents[1] / "vyos_builders/interfaces/bridge.py"


def _run(version, method, args, op, expected_path):
    builder = BridgeInterfaceBuilderMixin(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]


COMMON_CASES = [
    ('delete_aging', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'aging']),
    ('delete_dhcp_options', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'dhcp-options']),
    ('delete_dhcp_options_client_id', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'dhcp-options', 'client-id']),
    ('delete_dhcp_options_default_route_distance', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'dhcp-options', 'default-route-distance']),
    ('delete_dhcp_options_host_name', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'dhcp-options', 'host-name']),
    ('delete_dhcp_options_mtu', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'dhcp-options', 'mtu']),
    ('delete_dhcp_options_no_default_route', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'dhcp-options', 'no-default-route']),
    ('delete_dhcp_options_reject', ('br0', '192.0.2.1'), 'delete', ['interfaces', 'bridge', 'br0', 'dhcp-options', 'reject', '192.0.2.1']),
    ('delete_dhcp_options_user_class', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'dhcp-options', 'user-class']),
    ('delete_dhcp_options_vendor_class_id', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'dhcp-options', 'vendor-class-id']),
    ('delete_dhcpv6_options', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'dhcpv6-options']),
    ('delete_dhcpv6_options_duid', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'dhcpv6-options', 'duid']),
    ('delete_dhcpv6_options_no_release', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'dhcpv6-options', 'no-release']),
    ('delete_dhcpv6_options_parameters_only', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'dhcpv6-options', 'parameters-only']),
    ('delete_dhcpv6_options_pd', ('br0', '0'), 'delete', ['interfaces', 'bridge', 'br0', 'dhcpv6-options', 'pd', '0']),
    ('delete_dhcpv6_options_pd_interface', ('br0', '0', 'dum0'), 'delete', ['interfaces', 'bridge', 'br0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('delete_dhcpv6_options_pd_interface_address', ('br0', '0', 'dum0'), 'delete', ['interfaces', 'bridge', 'br0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address']),
    ('delete_dhcpv6_options_pd_interface_sla_id', ('br0', '0', 'dum0'), 'delete', ['interfaces', 'bridge', 'br0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id']),
    ('delete_dhcpv6_options_pd_length', ('br0', '0'), 'delete', ['interfaces', 'bridge', 'br0', 'dhcpv6-options', 'pd', '0', 'length']),
    ('delete_dhcpv6_options_rapid_commit', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'dhcpv6-options', 'rapid-commit']),
    ('delete_dhcpv6_options_temporary', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'dhcpv6-options', 'temporary']),
    ('delete_disable_link_detect', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'disable-link-detect']),
    ('delete_enable_vlan', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'enable-vlan']),
    ('delete_forwarding_delay', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'forwarding-delay']),
    ('delete_hello_time', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'hello-time']),
    ('delete_igmp', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'igmp']),
    ('delete_igmp_querier', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'igmp', 'querier']),
    ('delete_igmp_snooping', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'igmp', 'snooping']),
    ('delete_interface', ('br0',), 'delete', ['interfaces', 'bridge', 'br0']),
    ('delete_interface_address', ('br0', '192.0.2.1/24'), 'delete', ['interfaces', 'bridge', 'br0', 'address', '192.0.2.1/24']),
    ('delete_interface_description', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'description']),
    ('delete_interface_disable', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'disable']),
    ('delete_interface_mac', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'mac']),
    ('delete_interface_mtu', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'mtu']),
    ('delete_interface_vrf', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'vrf']),
    ('delete_ip', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'ip']),
    ('delete_ip_adjust_mss', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'ip', 'adjust-mss']),
    ('delete_ip_arp_cache_timeout', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'ip', 'arp-cache-timeout']),
    ('delete_ip_disable_arp_filter', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'ip', 'disable-arp-filter']),
    ('delete_ip_disable_forwarding', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'ip', 'disable-forwarding']),
    ('delete_ip_enable_arp_accept', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'ip', 'enable-arp-accept']),
    ('delete_ip_enable_arp_announce', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'ip', 'enable-arp-announce']),
    ('delete_ip_enable_arp_ignore', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'ip', 'enable-arp-ignore']),
    ('delete_ip_enable_directed_broadcast', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'ip', 'enable-directed-broadcast']),
    ('delete_ip_enable_proxy_arp', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'ip', 'enable-proxy-arp']),
    ('delete_ip_proxy_arp_pvlan', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'ip', 'proxy-arp-pvlan']),
    ('delete_ip_source_validation', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'ip', 'source-validation']),
    ('delete_ipv6', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'ipv6']),
    ('delete_ipv6_accept_dad', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'ipv6', 'accept-dad']),
    ('delete_ipv6_address', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'ipv6', 'address']),
    ('delete_ipv6_address_autoconf', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'ipv6', 'address', 'autoconf']),
    ('delete_ipv6_address_eui64', ('br0', '2001:db8::/64'), 'delete', ['interfaces', 'bridge', 'br0', 'ipv6', 'address', 'eui64', '2001:db8::/64']),
    ('delete_ipv6_address_no_default_link_local', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'ipv6', 'address', 'no-default-link-local']),
    ('delete_ipv6_adjust_mss', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'ipv6', 'adjust-mss']),
    ('delete_ipv6_base_reachable_time', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'ipv6', 'base-reachable-time']),
    ('delete_ipv6_disable_forwarding', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'ipv6', 'disable-forwarding']),
    ('delete_ipv6_dup_addr_detect_transmits', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'ipv6', 'dup-addr-detect-transmits']),
    ('delete_ipv6_source_validation', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'ipv6', 'source-validation']),
    ('delete_max_age', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'max-age']),
    ('delete_member', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'member']),
    ('delete_member_interface', ('br0', 'eth1'), 'delete', ['interfaces', 'bridge', 'br0', 'member', 'interface', 'eth1']),
    ('delete_member_interface_allowed_vlan', ('br0', 'eth1', '20-30'), 'delete', ['interfaces', 'bridge', 'br0', 'member', 'interface', 'eth1', 'allowed-vlan', '20-30']),
    ('delete_member_interface_cost', ('br0', 'eth1'), 'delete', ['interfaces', 'bridge', 'br0', 'member', 'interface', 'eth1', 'cost']),
    ('delete_member_interface_isolated', ('br0', 'eth1'), 'delete', ['interfaces', 'bridge', 'br0', 'member', 'interface', 'eth1', 'isolated']),
    ('delete_member_interface_native_vlan', ('br0', 'eth1'), 'delete', ['interfaces', 'bridge', 'br0', 'member', 'interface', 'eth1', 'native-vlan']),
    ('delete_member_interface_priority', ('br0', 'eth1'), 'delete', ['interfaces', 'bridge', 'br0', 'member', 'interface', 'eth1', 'priority']),
    ('delete_mirror', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'mirror']),
    ('delete_mirror_egress', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'mirror', 'egress']),
    ('delete_mirror_ingress', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'mirror', 'ingress']),
    ('delete_priority', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'priority']),
    ('delete_protocol', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'protocol']),
    ('delete_redirect', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'redirect']),
    ('delete_stp', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'stp']),
    ('delete_vif', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100']),
    ('delete_vif_address', ('br0', '100', '192.0.2.1/24'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'address', '192.0.2.1/24']),
    ('delete_vif_description', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'description']),
    ('delete_vif_dhcp_options', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcp-options']),
    ('delete_vif_dhcp_options_client_id', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcp-options', 'client-id']),
    ('delete_vif_dhcp_options_default_route_distance', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcp-options', 'default-route-distance']),
    ('delete_vif_dhcp_options_host_name', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcp-options', 'host-name']),
    ('delete_vif_dhcp_options_mtu', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcp-options', 'mtu']),
    ('delete_vif_dhcp_options_no_default_route', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcp-options', 'no-default-route']),
    ('delete_vif_dhcp_options_reject', ('br0', '100', '192.0.2.1'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcp-options', 'reject', '192.0.2.1']),
    ('delete_vif_dhcp_options_user_class', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcp-options', 'user-class']),
    ('delete_vif_dhcp_options_vendor_class_id', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcp-options', 'vendor-class-id']),
    ('delete_vif_dhcpv6_options', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options']),
    ('delete_vif_dhcpv6_options_duid', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'duid']),
    ('delete_vif_dhcpv6_options_no_release', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'no-release']),
    ('delete_vif_dhcpv6_options_parameters_only', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'parameters-only']),
    ('delete_vif_dhcpv6_options_pd', ('br0', '100', '0'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'pd', '0']),
    ('delete_vif_dhcpv6_options_pd_interface', ('br0', '100', '0', 'dum0'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('delete_vif_dhcpv6_options_pd_interface_address', ('br0', '100', '0', 'dum0'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address']),
    ('delete_vif_dhcpv6_options_pd_interface_sla_id', ('br0', '100', '0', 'dum0'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id']),
    ('delete_vif_dhcpv6_options_pd_length', ('br0', '100', '0'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'length']),
    ('delete_vif_dhcpv6_options_rapid_commit', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'rapid-commit']),
    ('delete_vif_dhcpv6_options_temporary', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'temporary']),
    ('delete_vif_disable', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'disable']),
    ('delete_vif_disable_link_detect', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'disable-link-detect']),
    ('delete_vif_egress_qos', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'egress-qos']),
    ('delete_vif_ingress_qos', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ingress-qos']),
    ('delete_vif_ip', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ip']),
    ('delete_vif_ip_adjust_mss', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ip', 'adjust-mss']),
    ('delete_vif_ip_arp_cache_timeout', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ip', 'arp-cache-timeout']),
    ('delete_vif_ip_disable_arp_filter', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ip', 'disable-arp-filter']),
    ('delete_vif_ip_disable_forwarding', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ip', 'disable-forwarding']),
    ('delete_vif_ip_enable_arp_accept', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ip', 'enable-arp-accept']),
    ('delete_vif_ip_enable_arp_announce', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ip', 'enable-arp-announce']),
    ('delete_vif_ip_enable_arp_ignore', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ip', 'enable-arp-ignore']),
    ('delete_vif_ip_enable_directed_broadcast', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ip', 'enable-directed-broadcast']),
    ('delete_vif_ip_enable_proxy_arp', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ip', 'enable-proxy-arp']),
    ('delete_vif_ip_proxy_arp_pvlan', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ip', 'proxy-arp-pvlan']),
    ('delete_vif_ip_source_validation', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ip', 'source-validation']),
    ('delete_vif_ipv6', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ipv6']),
    ('delete_vif_ipv6_accept_dad', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ipv6', 'accept-dad']),
    ('delete_vif_ipv6_address', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ipv6', 'address']),
    ('delete_vif_ipv6_address_autoconf', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ipv6', 'address', 'autoconf']),
    ('delete_vif_ipv6_address_eui64', ('br0', '100', '2001:db8::/64'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ipv6', 'address', 'eui64', '2001:db8::/64']),
    ('delete_vif_ipv6_address_no_default_link_local', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ipv6', 'address', 'no-default-link-local']),
    ('delete_vif_ipv6_adjust_mss', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ipv6', 'adjust-mss']),
    ('delete_vif_ipv6_base_reachable_time', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ipv6', 'base-reachable-time']),
    ('delete_vif_ipv6_disable_forwarding', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ipv6', 'disable-forwarding']),
    ('delete_vif_ipv6_dup_addr_detect_transmits', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ipv6', 'dup-addr-detect-transmits']),
    ('delete_vif_ipv6_source_validation', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ipv6', 'source-validation']),
    ('delete_vif_mac', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'mac']),
    ('delete_vif_mirror', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'mirror']),
    ('delete_vif_mirror_egress', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'mirror', 'egress']),
    ('delete_vif_mirror_ingress', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'mirror', 'ingress']),
    ('delete_vif_mtu', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'mtu']),
    ('delete_vif_redirect', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'redirect']),
    ('delete_vif_vrf', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'vrf']),
    ('set_aging', ('br0', '300'), 'set', ['interfaces', 'bridge', 'br0', 'aging', '300']),
    ('set_dhcp_options_client_id', ('br0', 'client1'), 'set', ['interfaces', 'bridge', 'br0', 'dhcp-options', 'client-id', 'client1']),
    ('set_dhcp_options_default_route_distance', ('br0', '10'), 'set', ['interfaces', 'bridge', 'br0', 'dhcp-options', 'default-route-distance', '10']),
    ('set_dhcp_options_host_name', ('br0', 'host1'), 'set', ['interfaces', 'bridge', 'br0', 'dhcp-options', 'host-name', 'host1']),
    ('set_dhcp_options_mtu', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'dhcp-options', 'mtu']),
    ('set_dhcp_options_no_default_route', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'dhcp-options', 'no-default-route']),
    ('set_dhcp_options_reject', ('br0', '192.0.2.1'), 'set', ['interfaces', 'bridge', 'br0', 'dhcp-options', 'reject', '192.0.2.1']),
    ('set_dhcp_options_user_class', ('br0', 'class1'), 'set', ['interfaces', 'bridge', 'br0', 'dhcp-options', 'user-class', 'class1']),
    ('set_dhcp_options_vendor_class_id', ('br0', 'vendor1'), 'set', ['interfaces', 'bridge', 'br0', 'dhcp-options', 'vendor-class-id', 'vendor1']),
    ('set_dhcpv6_options_duid', ('br0', '00:01'), 'set', ['interfaces', 'bridge', 'br0', 'dhcpv6-options', 'duid', '00:01']),
    ('set_dhcpv6_options_no_release', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'dhcpv6-options', 'no-release']),
    ('set_dhcpv6_options_parameters_only', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'dhcpv6-options', 'parameters-only']),
    ('set_dhcpv6_options_pd_interface', ('br0', '0', 'dum0'), 'set', ['interfaces', 'bridge', 'br0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('set_dhcpv6_options_pd_interface_address', ('br0', '0', 'dum0', '1'), 'set', ['interfaces', 'bridge', 'br0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address', '1']),
    ('set_dhcpv6_options_pd_interface_sla_id', ('br0', '0', 'dum0', '2'), 'set', ['interfaces', 'bridge', 'br0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id', '2']),
    ('set_dhcpv6_options_pd_length', ('br0', '0', '56'), 'set', ['interfaces', 'bridge', 'br0', 'dhcpv6-options', 'pd', '0', 'length', '56']),
    ('set_dhcpv6_options_rapid_commit', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'dhcpv6-options', 'rapid-commit']),
    ('set_dhcpv6_options_temporary', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'dhcpv6-options', 'temporary']),
    ('set_disable_link_detect', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'disable-link-detect']),
    ('set_enable_vlan', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'enable-vlan']),
    ('set_forwarding_delay', ('br0', '15'), 'set', ['interfaces', 'bridge', 'br0', 'forwarding-delay', '15']),
    ('set_hello_time', ('br0', '2'), 'set', ['interfaces', 'bridge', 'br0', 'hello-time', '2']),
    ('set_igmp_querier', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'igmp', 'querier']),
    ('set_igmp_snooping', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'igmp', 'snooping']),
    ('set_interface', ('br0',), 'set', ['interfaces', 'bridge', 'br0']),
    ('set_interface_address', ('br0', '192.0.2.1/24'), 'set', ['interfaces', 'bridge', 'br0', 'address', '192.0.2.1/24']),
    ('set_interface_description', ('br0', 'uplink'), 'set', ['interfaces', 'bridge', 'br0', 'description', 'uplink']),
    ('set_interface_disable', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'disable']),
    ('set_interface_mac', ('br0', '00:53:00:00:00:01'), 'set', ['interfaces', 'bridge', 'br0', 'mac', '00:53:00:00:00:01']),
    ('set_interface_mtu', ('br0', '1500'), 'set', ['interfaces', 'bridge', 'br0', 'mtu', '1500']),
    ('set_interface_vrf', ('br0', 'red'), 'set', ['interfaces', 'bridge', 'br0', 'vrf', 'red']),
    ('set_ip_adjust_mss', ('br0', '1400'), 'set', ['interfaces', 'bridge', 'br0', 'ip', 'adjust-mss', '1400']),
    ('set_ip_arp_cache_timeout', ('br0', '300'), 'set', ['interfaces', 'bridge', 'br0', 'ip', 'arp-cache-timeout', '300']),
    ('set_ip_disable_arp_filter', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'ip', 'disable-arp-filter']),
    ('set_ip_disable_forwarding', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'ip', 'disable-forwarding']),
    ('set_ip_enable_arp_accept', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'ip', 'enable-arp-accept']),
    ('set_ip_enable_arp_announce', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'ip', 'enable-arp-announce']),
    ('set_ip_enable_arp_ignore', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'ip', 'enable-arp-ignore']),
    ('set_ip_enable_directed_broadcast', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'ip', 'enable-directed-broadcast']),
    ('set_ip_enable_proxy_arp', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'ip', 'enable-proxy-arp']),
    ('set_ip_proxy_arp_pvlan', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'ip', 'proxy-arp-pvlan']),
    ('set_ip_source_validation', ('br0', 'strict'), 'set', ['interfaces', 'bridge', 'br0', 'ip', 'source-validation', 'strict']),
    ('set_ipv6_accept_dad', ('br0', '1'), 'set', ['interfaces', 'bridge', 'br0', 'ipv6', 'accept-dad', '1']),
    ('set_ipv6_address_autoconf', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'ipv6', 'address', 'autoconf']),
    ('set_ipv6_address_eui64', ('br0', '2001:db8::/64'), 'set', ['interfaces', 'bridge', 'br0', 'ipv6', 'address', 'eui64', '2001:db8::/64']),
    ('set_ipv6_address_no_default_link_local', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'ipv6', 'address', 'no-default-link-local']),
    ('set_ipv6_adjust_mss', ('br0', '1400'), 'set', ['interfaces', 'bridge', 'br0', 'ipv6', 'adjust-mss', '1400']),
    ('set_ipv6_base_reachable_time', ('br0', '30'), 'set', ['interfaces', 'bridge', 'br0', 'ipv6', 'base-reachable-time', '30']),
    ('set_ipv6_disable_forwarding', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'ipv6', 'disable-forwarding']),
    ('set_ipv6_dup_addr_detect_transmits', ('br0', '1'), 'set', ['interfaces', 'bridge', 'br0', 'ipv6', 'dup-addr-detect-transmits', '1']),
    ('set_ipv6_source_validation', ('br0', 'strict'), 'set', ['interfaces', 'bridge', 'br0', 'ipv6', 'source-validation', 'strict']),
    ('set_max_age', ('br0', '20'), 'set', ['interfaces', 'bridge', 'br0', 'max-age', '20']),
    ('set_member_interface', ('br0', 'eth1'), 'set', ['interfaces', 'bridge', 'br0', 'member', 'interface', 'eth1']),
    ('set_member_interface_allowed_vlan', ('br0', 'eth1', '20-30'), 'set', ['interfaces', 'bridge', 'br0', 'member', 'interface', 'eth1', 'allowed-vlan', '20-30']),
    ('set_member_interface_cost', ('br0', 'eth1', '200'), 'set', ['interfaces', 'bridge', 'br0', 'member', 'interface', 'eth1', 'cost', '200']),
    ('set_member_interface_isolated', ('br0', 'eth1'), 'set', ['interfaces', 'bridge', 'br0', 'member', 'interface', 'eth1', 'isolated']),
    ('set_member_interface_native_vlan', ('br0', 'eth1', '10'), 'set', ['interfaces', 'bridge', 'br0', 'member', 'interface', 'eth1', 'native-vlan', '10']),
    ('set_member_interface_priority', ('br0', 'eth1', '10'), 'set', ['interfaces', 'bridge', 'br0', 'member', 'interface', 'eth1', 'priority', '10']),
    ('set_mirror_egress', ('br0', 'eth2'), 'set', ['interfaces', 'bridge', 'br0', 'mirror', 'egress', 'eth2']),
    ('set_mirror_ingress', ('br0', 'eth2'), 'set', ['interfaces', 'bridge', 'br0', 'mirror', 'ingress', 'eth2']),
    ('set_priority', ('br0', '10'), 'set', ['interfaces', 'bridge', 'br0', 'priority', '10']),
    ('set_protocol', ('br0', '802.1q'), 'set', ['interfaces', 'bridge', 'br0', 'protocol', '802.1q']),
    ('set_redirect', ('br0', 'eth2'), 'set', ['interfaces', 'bridge', 'br0', 'redirect', 'eth2']),
    ('set_stp', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'stp']),
    ('set_vif', ('br0', '100'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100']),
    ('set_vif_address', ('br0', '100', '192.0.2.1/24'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'address', '192.0.2.1/24']),
    ('set_vif_description', ('br0', '100', 'uplink'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'description', 'uplink']),
    ('set_vif_dhcp_options_client_id', ('br0', '100', 'client1'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcp-options', 'client-id', 'client1']),
    ('set_vif_dhcp_options_default_route_distance', ('br0', '100', '10'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcp-options', 'default-route-distance', '10']),
    ('set_vif_dhcp_options_host_name', ('br0', '100', 'host1'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcp-options', 'host-name', 'host1']),
    ('set_vif_dhcp_options_mtu', ('br0', '100'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcp-options', 'mtu']),
    ('set_vif_dhcp_options_no_default_route', ('br0', '100'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcp-options', 'no-default-route']),
    ('set_vif_dhcp_options_reject', ('br0', '100', '192.0.2.1'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcp-options', 'reject', '192.0.2.1']),
    ('set_vif_dhcp_options_user_class', ('br0', '100', 'class1'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcp-options', 'user-class', 'class1']),
    ('set_vif_dhcp_options_vendor_class_id', ('br0', '100', 'vendor1'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcp-options', 'vendor-class-id', 'vendor1']),
    ('set_vif_dhcpv6_options_duid', ('br0', '100', '00:01'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'duid', '00:01']),
    ('set_vif_dhcpv6_options_no_release', ('br0', '100'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'no-release']),
    ('set_vif_dhcpv6_options_parameters_only', ('br0', '100'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'parameters-only']),
    ('set_vif_dhcpv6_options_pd', ('br0', '100', '0'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'pd', '0']),
    ('set_vif_dhcpv6_options_pd_interface', ('br0', '100', '0', 'dum0'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('set_vif_dhcpv6_options_pd_interface_address', ('br0', '100', '0', 'dum0', '1'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address', '1']),
    ('set_vif_dhcpv6_options_pd_interface_sla_id', ('br0', '100', '0', 'dum0', '2'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id', '2']),
    ('set_vif_dhcpv6_options_pd_length', ('br0', '100', '0', '56'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'length', '56']),
    ('set_vif_dhcpv6_options_rapid_commit', ('br0', '100'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'rapid-commit']),
    ('set_vif_dhcpv6_options_temporary', ('br0', '100'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'temporary']),
    ('set_vif_disable', ('br0', '100'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'disable']),
    ('set_vif_disable_link_detect', ('br0', '100'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'disable-link-detect']),
    ('set_vif_egress_qos', ('br0', '100', '0:1'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'egress-qos', '0:1']),
    ('set_vif_ingress_qos', ('br0', '100', '0:1'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ingress-qos', '0:1']),
    ('set_vif_ip_adjust_mss', ('br0', '100', '1400'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ip', 'adjust-mss', '1400']),
    ('set_vif_ip_arp_cache_timeout', ('br0', '100', '300'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ip', 'arp-cache-timeout', '300']),
    ('set_vif_ip_disable_arp_filter', ('br0', '100'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ip', 'disable-arp-filter']),
    ('set_vif_ip_disable_forwarding', ('br0', '100'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ip', 'disable-forwarding']),
    ('set_vif_ip_enable_arp_accept', ('br0', '100'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ip', 'enable-arp-accept']),
    ('set_vif_ip_enable_arp_announce', ('br0', '100'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ip', 'enable-arp-announce']),
    ('set_vif_ip_enable_arp_ignore', ('br0', '100'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ip', 'enable-arp-ignore']),
    ('set_vif_ip_enable_directed_broadcast', ('br0', '100'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ip', 'enable-directed-broadcast']),
    ('set_vif_ip_enable_proxy_arp', ('br0', '100'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ip', 'enable-proxy-arp']),
    ('set_vif_ip_proxy_arp_pvlan', ('br0', '100'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ip', 'proxy-arp-pvlan']),
    ('set_vif_ip_source_validation', ('br0', '100', 'strict'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ip', 'source-validation', 'strict']),
    ('set_vif_ipv6_accept_dad', ('br0', '100', '1'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ipv6', 'accept-dad', '1']),
    ('set_vif_ipv6_address_autoconf', ('br0', '100'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ipv6', 'address', 'autoconf']),
    ('set_vif_ipv6_address_eui64', ('br0', '100', '2001:db8::/64'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ipv6', 'address', 'eui64', '2001:db8::/64']),
    ('set_vif_ipv6_address_no_default_link_local', ('br0', '100'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ipv6', 'address', 'no-default-link-local']),
    ('set_vif_ipv6_adjust_mss', ('br0', '100', '1400'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ipv6', 'adjust-mss', '1400']),
    ('set_vif_ipv6_base_reachable_time', ('br0', '100', '30'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ipv6', 'base-reachable-time', '30']),
    ('set_vif_ipv6_disable_forwarding', ('br0', '100'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ipv6', 'disable-forwarding']),
    ('set_vif_ipv6_dup_addr_detect_transmits', ('br0', '100', '1'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ipv6', 'dup-addr-detect-transmits', '1']),
    ('set_vif_ipv6_source_validation', ('br0', '100', 'strict'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ipv6', 'source-validation', 'strict']),
    ('set_vif_mac', ('br0', '100', '00:53:00:00:00:01'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'mac', '00:53:00:00:00:01']),
    ('set_vif_mirror_egress', ('br0', '100', 'eth2'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'mirror', 'egress', 'eth2']),
    ('set_vif_mirror_ingress', ('br0', '100', 'eth2'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'mirror', 'ingress', 'eth2']),
    ('set_vif_mtu', ('br0', '100', '1500'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'mtu', '1500']),
    ('set_vif_redirect', ('br0', '100', 'eth2'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'redirect', 'eth2']),
    ('set_vif_vrf', ('br0', '100', 'red'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'vrf', 'red']),
]

V15_ONLY_CASES = [
    ('delete_dhcpv6_options_no_request_dns', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'dhcpv6-options', 'no-request-dns']),
    ('delete_dhcpv6_options_no_request_domain_name', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'dhcpv6-options', 'no-request-domain-name']),
    ('delete_ipv6_address_interface_identifier', ('br0',), 'delete', ['interfaces', 'bridge', 'br0', 'ipv6', 'address', 'interface-identifier']),
    ('delete_member_interface_bpdu_guard', ('br0', 'eth1'), 'delete', ['interfaces', 'bridge', 'br0', 'member', 'interface', 'eth1', 'bpdu-guard']),
    ('delete_member_interface_disable_learning', ('br0', 'eth1'), 'delete', ['interfaces', 'bridge', 'br0', 'member', 'interface', 'eth1', 'disable-learning']),
    ('delete_member_interface_root_guard', ('br0', 'eth1'), 'delete', ['interfaces', 'bridge', 'br0', 'member', 'interface', 'eth1', 'root-guard']),
    ('delete_vif_dhcpv6_options_no_request_dns', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'no-request-dns']),
    ('delete_vif_dhcpv6_options_no_request_domain_name', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'no-request-domain-name']),
    ('delete_vif_ipv6_address_interface_identifier', ('br0', '100'), 'delete', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ipv6', 'address', 'interface-identifier']),
    ('set_dhcpv6_options_no_request_dns', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'dhcpv6-options', 'no-request-dns']),
    ('set_dhcpv6_options_no_request_domain_name', ('br0',), 'set', ['interfaces', 'bridge', 'br0', 'dhcpv6-options', 'no-request-domain-name']),
    ('set_ipv6_address_interface_identifier', ('br0', '::1'), 'set', ['interfaces', 'bridge', 'br0', 'ipv6', 'address', 'interface-identifier', '::1']),
    ('set_member_interface_bpdu_guard', ('br0', 'eth1'), 'set', ['interfaces', 'bridge', 'br0', 'member', 'interface', 'eth1', 'bpdu-guard']),
    ('set_member_interface_disable_learning', ('br0', 'eth1'), 'set', ['interfaces', 'bridge', 'br0', 'member', 'interface', 'eth1', 'disable-learning']),
    ('set_member_interface_root_guard', ('br0', 'eth1'), 'set', ['interfaces', 'bridge', 'br0', 'member', 'interface', 'eth1', 'root-guard']),
    ('set_vif_dhcpv6_options_no_request_dns', ('br0', '100'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'no-request-dns']),
    ('set_vif_dhcpv6_options_no_request_domain_name', ('br0', '100'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'dhcpv6-options', 'no-request-domain-name']),
    ('set_vif_ipv6_address_interface_identifier', ('br0', '100', '::1'), 'set', ['interfaces', 'bridge', 'br0', 'vif', '100', 'ipv6', 'address', 'interface-identifier', '::1']),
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
    builder = BridgeInterfaceBuilderMixin(version="1.4.3")
    with pytest.raises(ValueError, match="not supported on this device"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def test_every_15_member_flag_op_is_v15_only():
    flags = {
        name for name in _ops(BridgeInterfaceBuilderMixin)
        if re.match(r"(set|delete)_member_interface_(bpdu_guard|root_guard|disable_learning)$", name)
    }
    assert flags == {
        f"{verb}_member_interface_{flag}"
        for verb in ("set", "delete") for flag in ("bpdu_guard", "root_guard", "disable_learning")
    }
    assert flags <= {c[0] for c in V15_ONLY_CASES}


def _ops(cls):
    return {
        name: [p for p in inspect.signature(fn).parameters if p != "self"]
        for name, fn in inspect.getmembers(cls, inspect.isfunction)
        if re.match(r"(set|delete|create)_", name)
    }


def test_every_builder_op_has_a_golden_row():
    rows = [c[0] for c in COMMON_CASES + V15_ONLY_CASES]
    assert len(rows) == len(set(rows))
    assert set(_ops(BridgeInterfaceBuilderMixin)) == set(rows)


# Bridge ops ethernet does not have.
OWN_OPS = {
    "set_aging", "delete_aging",
    "set_forwarding_delay", "delete_forwarding_delay",
    "set_hello_time", "delete_hello_time",
    "set_max_age", "delete_max_age",
    "set_priority", "delete_priority",
    "set_protocol", "delete_protocol",
    "set_stp", "delete_stp",
    "set_enable_vlan", "delete_enable_vlan",
    "set_igmp_querier", "delete_igmp_querier",
    "set_igmp_snooping", "delete_igmp_snooping", "delete_igmp",
    "set_member_interface", "delete_member_interface", "delete_member",
    "set_member_interface_allowed_vlan", "delete_member_interface_allowed_vlan",
    "set_member_interface_cost", "delete_member_interface_cost",
    "set_member_interface_priority", "delete_member_interface_priority",
    "set_member_interface_native_vlan", "delete_member_interface_native_vlan",
    "set_member_interface_isolated", "delete_member_interface_isolated",
    "set_member_interface_bpdu_guard", "delete_member_interface_bpdu_guard",
    "set_member_interface_root_guard", "delete_member_interface_root_guard",
    "set_member_interface_disable_learning", "delete_member_interface_disable_learning",
    # A bridge vif runs no DHCPv6 verify: a PD without an interface commits there.
    "set_vif_dhcpv6_options_pd",
}
# Ethernet leaves the bridge tree does not have on either lab: the hardware
# leaves, eapol, evpn, and the whole vif-s / vif-c levels.
ETHERNET_ONLY = re.compile(
    r"(set|delete)_(interface_(duplex|speed|hw_id)|disable_flow_control|offload|ring_buffer|"
    r"switchdev|interrupt_coalescing|eapol|evpn|vif_s(_|$)|vif_c(_|$))"
)
# Bonding leaves the bridge tree does not have on either lab.
BONDING_ONLY = re.compile(
    r"(set|delete)_(mode|hash_policy|lacp_rate|min_links|mii_mon_interval|primary|system_mac|"
    r"arp_monitor|evpn|eapol|vif_s(_|$)|vif_c(_|$))"
)


def test_shared_leaves_use_the_ethernet_op_names_and_signatures():
    """The screen drives bridge VLANs through the shared ethernet sub-interface save-ops."""
    own = _ops(BridgeInterfaceBuilderMixin)
    ethernet = _ops(EthernetInterfaceBuilderMixin)
    assert set(own) - set(ethernet) == OWN_OPS
    assert {name for name in ethernet if name not in own} == {
        name for name in ethernet if ETHERNET_ONLY.match(name)
    }
    for name in set(own) & set(ethernet):
        assert own[name] == ethernet[name], name


def test_every_op_bonding_also_has_keeps_the_bonding_signature():
    own = _ops(BridgeInterfaceBuilderMixin)
    bonding = _ops(BondingInterfaceBuilderMixin)
    shared = set(own) & set(bonding)
    assert {"set_member_interface", "delete_member_interface", "delete_member", "delete_vif_ingress_qos"} <= shared
    for name in shared:
        assert own[name] == bonding[name], name
    assert {name for name in bonding if name not in own} == {
        name for name in bonding if BONDING_ONLY.match(name)
    }


def test_beta_names_are_gone():
    own = set(dir(BridgeInterfaceBuilderMixin))
    for name in ("add_member_interface", "delete_all_members", "delete_all_member_interface_allowed_vlans",
                 "delete_all_dhcp_options", "delete_all_dhcpv6_options", "add_multiple_sets", "clear",
                 "operation_count", "disable", "enable", "set_interface_redirect", "delete_interface_redirect",
                 "set_interface_disable_link_detect", "delete_interface_disable_link_detect"):
        assert name not in own, name
    # eui64 is a multi leaf: its delete takes the prefix, as on ethernet.
    assert _ops(BridgeInterfaceBuilderMixin)["delete_ipv6_address_eui64"] == ["interface", "prefix"]


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_shared_ops_emit_the_ethernet_path_under_bridge(version):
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
    ("set_ip_adjust_mss", ("br0",), ["ip", "adjust-mss"]),
    ("set_ipv6_adjust_mss", ("br0",), ["ipv6", "adjust-mss"]),
    ("set_vif_ip_adjust_mss", ("br0", "100"), ["vif", "100", "ip", "adjust-mss"]),
    ("set_vif_ipv6_adjust_mss", ("br0", "100"), ["vif", "100", "ipv6", "adjust-mss"]),
])
def test_adjust_mss_keyword_is_the_value_of_the_one_leaf(method, args, leaf):
    """``adjust-mss`` is one value leaf: the keyword rides the value op."""
    builder = BridgeInterfaceBuilderMixin(version="1.4.3")
    getattr(builder, method)(*args, "clamp-mss-to-pmtu")
    assert [(item["op"], item["path"]) for item in builder.get_operations()] == [
        ("set", ["interfaces", "bridge", "br0"] + leaf + ["clamp-mss-to-pmtu"]),
    ]
    assert not [name for name in _ops(BridgeInterfaceBuilderMixin) if "clamp" in name]


def test_prefix_delegation_needs_an_interface_only_on_the_bridge_itself():
    """Both labs reject a PD with no interface on the bridge, and commit one on a
    bridge vif (no DHCPv6 verify there): only the vif has a bare-PD set op, with
    the virtual-ethernet signature."""
    own = _ops(BridgeInterfaceBuilderMixin)
    assert "set_dhcpv6_options_pd" not in own
    assert own["set_vif_dhcpv6_options_pd"] == _ops(VirtualEthernetInterfaceBuilderMixin)["set_vif_dhcpv6_options_pd"]
    for prefix in ("", "vif_"):
        assert own[f"set_{prefix}dhcpv6_options_pd_interface"][-2:] == ["pd_id", "pd_interface"]


@pytest.mark.parametrize("op", [
    "delete_dhcp_options", "delete_dhcpv6_options", "delete_ip", "delete_ipv6", "delete_ipv6_address",
    "delete_mirror", "delete_igmp", "delete_member",
    "delete_vif_dhcp_options", "delete_vif_dhcpv6_options", "delete_vif_ip", "delete_vif_ipv6",
    "delete_vif_ipv6_address", "delete_vif_mirror",
])
def test_every_bare_container_has_a_section_delete(op):
    """Deleting the last leaf under these leaves a bare container on both labs."""
    assert op in _ops(BridgeInterfaceBuilderMixin)


def test_member_tag_ops():
    """``member interface <name>`` is a TAG: one bare set, and its delete clears the port's children."""
    builder = BridgeInterfaceBuilderMixin(version="1.4.3")
    builder.set_member_interface("br0", "eth1")
    builder.set_member_interface_allowed_vlan("br0", "eth1", "20-30")
    builder.set_member_interface_allowed_vlan("br0", "eth1", "40")
    builder.delete_member_interface("br0", "eth1")
    base = ["interfaces", "bridge", "br0", "member", "interface", "eth1"]
    assert [(item["op"], item["path"]) for item in builder.get_operations()] == [
        ("set", base),
        ("set", base + ["allowed-vlan", "20-30"]),
        ("set", base + ["allowed-vlan", "40"]),
        ("delete", base),
    ]


def test_builder_has_no_version_string_checks():
    source = BUILDER.read_text()
    for needle in ("version_info", "is_1_5", "is_v15", '"1.5"', '"1.4"', "in self.version"):
        assert needle not in source, needle
