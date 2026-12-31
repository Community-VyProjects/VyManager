"""Golden (method, args, op, expected_path) cases for WwanInterfaceBatchBuilder.

Every set/delete op of the builder has one row. COMMON_CASES run on 1.4 and
1.5; V15_ONLY_CASES are the leaves only the 1.5 lab has (dhcpv6
no-request-dns / no-request-domain-name, ipv6 address interface-identifier)
and raise ValueError on 1.4. Paths were walked against both labs' node.def
lists (1.4.3 and rolling); sample values are ones the lab validators accept.
"""

import inspect
import re
from pathlib import Path

import pytest

from vyos_builders.interfaces.pseudo_ethernet import PseudoEthernetInterfaceBuilderMixin
from vyos_builders.interfaces.wwan import WwanInterfaceBatchBuilder

ROLLING = "2026.09.23-0027-rolling"
BUILDER = Path(__file__).resolve().parents[1] / "vyos_builders/interfaces/wwan.py"
BASE = ["interfaces", "wwan", "wwan0"]


def _run(version, method, args, op, expected_path):
    builder = WwanInterfaceBatchBuilder(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]


def _ops(cls):
    """Every set_/delete_/create_ op of a builder with its parameter names."""
    return {
        name: [p for p in inspect.signature(fn).parameters if p != "self"]
        for name, fn in inspect.getmembers(cls, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }


COMMON_CASES = [
    ('delete_apn', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'apn']),
    ('delete_authentication', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'authentication']),
    ('delete_authentication_password', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'authentication', 'password']),
    ('delete_authentication_username', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'authentication', 'username']),
    ('delete_connect_on_demand', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'connect-on-demand']),
    ('delete_dhcp_options', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'dhcp-options']),
    ('delete_dhcp_options_client_id', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'dhcp-options', 'client-id']),
    ('delete_dhcp_options_default_route_distance', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'dhcp-options', 'default-route-distance']),
    ('delete_dhcp_options_host_name', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'dhcp-options', 'host-name']),
    ('delete_dhcp_options_mtu', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'dhcp-options', 'mtu']),
    ('delete_dhcp_options_no_default_route', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'dhcp-options', 'no-default-route']),
    ('delete_dhcp_options_reject', ('wwan0', '192.0.2.1'), 'delete', ['interfaces', 'wwan', 'wwan0', 'dhcp-options', 'reject', '192.0.2.1']),
    ('delete_dhcp_options_user_class', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'dhcp-options', 'user-class']),
    ('delete_dhcp_options_vendor_class_id', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'dhcp-options', 'vendor-class-id']),
    ('delete_dhcpv6_options', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options']),
    ('delete_dhcpv6_options_duid', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'duid']),
    ('delete_dhcpv6_options_no_release', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'no-release']),
    ('delete_dhcpv6_options_parameters_only', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'parameters-only']),
    ('delete_dhcpv6_options_pd', ('wwan0', '0'), 'delete', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'pd', '0']),
    ('delete_dhcpv6_options_pd_interface', ('wwan0', '0', 'eth1'), 'delete', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'pd', '0', 'interface', 'eth1']),
    ('delete_dhcpv6_options_pd_interface_address', ('wwan0', '0', 'eth1'), 'delete', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'pd', '0', 'interface', 'eth1', 'address']),
    ('delete_dhcpv6_options_pd_interface_sla_id', ('wwan0', '0', 'eth1'), 'delete', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'pd', '0', 'interface', 'eth1', 'sla-id']),
    ('delete_dhcpv6_options_pd_length', ('wwan0', '0'), 'delete', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'pd', '0', 'length']),
    ('delete_dhcpv6_options_rapid_commit', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'rapid-commit']),
    ('delete_dhcpv6_options_temporary', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'temporary']),
    ('delete_disable_link_detect', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'disable-link-detect']),
    ('delete_interface', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0']),
    ('delete_interface_address', ('wwan0', '192.0.2.1/24'), 'delete', ['interfaces', 'wwan', 'wwan0', 'address', '192.0.2.1/24']),
    ('delete_interface_description', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'description']),
    ('delete_interface_disable', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'disable']),
    ('delete_interface_mtu', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'mtu']),
    ('delete_interface_vrf', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'vrf']),
    ('delete_ip', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'ip']),
    ('delete_ip_adjust_mss', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'ip', 'adjust-mss']),
    ('delete_ip_arp_cache_timeout', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'ip', 'arp-cache-timeout']),
    ('delete_ip_disable_arp_filter', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'ip', 'disable-arp-filter']),
    ('delete_ip_disable_forwarding', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'ip', 'disable-forwarding']),
    ('delete_ip_enable_arp_accept', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'ip', 'enable-arp-accept']),
    ('delete_ip_enable_arp_announce', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'ip', 'enable-arp-announce']),
    ('delete_ip_enable_arp_ignore', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'ip', 'enable-arp-ignore']),
    ('delete_ip_enable_directed_broadcast', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'ip', 'enable-directed-broadcast']),
    ('delete_ip_enable_proxy_arp', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'ip', 'enable-proxy-arp']),
    ('delete_ip_proxy_arp_pvlan', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'ip', 'proxy-arp-pvlan']),
    ('delete_ip_source_validation', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'ip', 'source-validation']),
    ('delete_ipv6', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'ipv6']),
    ('delete_ipv6_accept_dad', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'ipv6', 'accept-dad']),
    ('delete_ipv6_address', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'ipv6', 'address']),
    ('delete_ipv6_address_autoconf', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'ipv6', 'address', 'autoconf']),
    ('delete_ipv6_address_eui64', ('wwan0', '2001:db8:1::/64'), 'delete', ['interfaces', 'wwan', 'wwan0', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('delete_ipv6_address_no_default_link_local', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'ipv6', 'address', 'no-default-link-local']),
    ('delete_ipv6_adjust_mss', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'ipv6', 'adjust-mss']),
    ('delete_ipv6_base_reachable_time', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'ipv6', 'base-reachable-time']),
    ('delete_ipv6_disable_forwarding', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'ipv6', 'disable-forwarding']),
    ('delete_ipv6_dup_addr_detect_transmits', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'ipv6', 'dup-addr-detect-transmits']),
    ('delete_ipv6_source_validation', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'ipv6', 'source-validation']),
    ('delete_mirror', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'mirror']),
    ('delete_mirror_egress', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'mirror', 'egress']),
    ('delete_mirror_ingress', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'mirror', 'ingress']),
    ('delete_redirect', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'redirect']),
    ('set_apn', ('wwan0', 'internet'), 'set', ['interfaces', 'wwan', 'wwan0', 'apn', 'internet']),
    ('set_authentication_password', ('wwan0', 'secret1'), 'set', ['interfaces', 'wwan', 'wwan0', 'authentication', 'password', 'secret1']),
    ('set_authentication_username', ('wwan0', 'user1'), 'set', ['interfaces', 'wwan', 'wwan0', 'authentication', 'username', 'user1']),
    ('set_connect_on_demand', ('wwan0',), 'set', ['interfaces', 'wwan', 'wwan0', 'connect-on-demand']),
    ('set_dhcp_options_client_id', ('wwan0', 'client1'), 'set', ['interfaces', 'wwan', 'wwan0', 'dhcp-options', 'client-id', 'client1']),
    ('set_dhcp_options_default_route_distance', ('wwan0', '10'), 'set', ['interfaces', 'wwan', 'wwan0', 'dhcp-options', 'default-route-distance', '10']),
    ('set_dhcp_options_host_name', ('wwan0', 'host1'), 'set', ['interfaces', 'wwan', 'wwan0', 'dhcp-options', 'host-name', 'host1']),
    ('set_dhcp_options_mtu', ('wwan0',), 'set', ['interfaces', 'wwan', 'wwan0', 'dhcp-options', 'mtu']),
    ('set_dhcp_options_no_default_route', ('wwan0',), 'set', ['interfaces', 'wwan', 'wwan0', 'dhcp-options', 'no-default-route']),
    ('set_dhcp_options_reject', ('wwan0', '192.0.2.1'), 'set', ['interfaces', 'wwan', 'wwan0', 'dhcp-options', 'reject', '192.0.2.1']),
    ('set_dhcp_options_user_class', ('wwan0', 'class1'), 'set', ['interfaces', 'wwan', 'wwan0', 'dhcp-options', 'user-class', 'class1']),
    ('set_dhcp_options_vendor_class_id', ('wwan0', 'vendor1'), 'set', ['interfaces', 'wwan', 'wwan0', 'dhcp-options', 'vendor-class-id', 'vendor1']),
    ('set_dhcpv6_options_duid', ('wwan0', '00:01:00:01'), 'set', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'duid', '00:01:00:01']),
    ('set_dhcpv6_options_no_release', ('wwan0',), 'set', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'no-release']),
    ('set_dhcpv6_options_parameters_only', ('wwan0',), 'set', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'parameters-only']),
    ('set_dhcpv6_options_pd', ('wwan0', '0'), 'set', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'pd', '0']),
    ('set_dhcpv6_options_pd_interface', ('wwan0', '0', 'eth1'), 'set', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'pd', '0', 'interface', 'eth1']),
    ('set_dhcpv6_options_pd_interface_address', ('wwan0', '0', 'eth1', '192.0.2.1/24'), 'set', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'pd', '0', 'interface', 'eth1', 'address', '192.0.2.1/24']),
    ('set_dhcpv6_options_pd_interface_sla_id', ('wwan0', '0', 'eth1', '2'), 'set', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'pd', '0', 'interface', 'eth1', 'sla-id', '2']),
    ('set_dhcpv6_options_pd_length', ('wwan0', '0', '56'), 'set', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'pd', '0', 'length', '56']),
    ('set_dhcpv6_options_rapid_commit', ('wwan0',), 'set', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'rapid-commit']),
    ('set_dhcpv6_options_temporary', ('wwan0',), 'set', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'temporary']),
    ('set_disable_link_detect', ('wwan0',), 'set', ['interfaces', 'wwan', 'wwan0', 'disable-link-detect']),
    ('set_interface_address', ('wwan0', '192.0.2.1/24'), 'set', ['interfaces', 'wwan', 'wwan0', 'address', '192.0.2.1/24']),
    ('set_interface_description', ('wwan0', 'uplink'), 'set', ['interfaces', 'wwan', 'wwan0', 'description', 'uplink']),
    ('set_interface_disable', ('wwan0',), 'set', ['interfaces', 'wwan', 'wwan0', 'disable']),
    ('set_interface_mtu', ('wwan0', '1430'), 'set', ['interfaces', 'wwan', 'wwan0', 'mtu', '1430']),
    ('set_interface_vrf', ('wwan0', 'red'), 'set', ['interfaces', 'wwan', 'wwan0', 'vrf', 'red']),
    ('set_ip_adjust_mss', ('wwan0', '1400'), 'set', ['interfaces', 'wwan', 'wwan0', 'ip', 'adjust-mss', '1400']),
    ('set_ip_arp_cache_timeout', ('wwan0', '300'), 'set', ['interfaces', 'wwan', 'wwan0', 'ip', 'arp-cache-timeout', '300']),
    ('set_ip_disable_arp_filter', ('wwan0',), 'set', ['interfaces', 'wwan', 'wwan0', 'ip', 'disable-arp-filter']),
    ('set_ip_disable_forwarding', ('wwan0',), 'set', ['interfaces', 'wwan', 'wwan0', 'ip', 'disable-forwarding']),
    ('set_ip_enable_arp_accept', ('wwan0',), 'set', ['interfaces', 'wwan', 'wwan0', 'ip', 'enable-arp-accept']),
    ('set_ip_enable_arp_announce', ('wwan0',), 'set', ['interfaces', 'wwan', 'wwan0', 'ip', 'enable-arp-announce']),
    ('set_ip_enable_arp_ignore', ('wwan0',), 'set', ['interfaces', 'wwan', 'wwan0', 'ip', 'enable-arp-ignore']),
    ('set_ip_enable_directed_broadcast', ('wwan0',), 'set', ['interfaces', 'wwan', 'wwan0', 'ip', 'enable-directed-broadcast']),
    ('set_ip_enable_proxy_arp', ('wwan0',), 'set', ['interfaces', 'wwan', 'wwan0', 'ip', 'enable-proxy-arp']),
    ('set_ip_proxy_arp_pvlan', ('wwan0',), 'set', ['interfaces', 'wwan', 'wwan0', 'ip', 'proxy-arp-pvlan']),
    ('set_ip_source_validation', ('wwan0', 'strict'), 'set', ['interfaces', 'wwan', 'wwan0', 'ip', 'source-validation', 'strict']),
    ('set_ipv6_accept_dad', ('wwan0', '2'), 'set', ['interfaces', 'wwan', 'wwan0', 'ipv6', 'accept-dad', '2']),
    ('set_ipv6_address_autoconf', ('wwan0',), 'set', ['interfaces', 'wwan', 'wwan0', 'ipv6', 'address', 'autoconf']),
    ('set_ipv6_address_eui64', ('wwan0', '2001:db8:1::/64'), 'set', ['interfaces', 'wwan', 'wwan0', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('set_ipv6_address_no_default_link_local', ('wwan0',), 'set', ['interfaces', 'wwan', 'wwan0', 'ipv6', 'address', 'no-default-link-local']),
    ('set_ipv6_adjust_mss', ('wwan0', 'clamp-mss-to-pmtu'), 'set', ['interfaces', 'wwan', 'wwan0', 'ipv6', 'adjust-mss', 'clamp-mss-to-pmtu']),
    ('set_ipv6_base_reachable_time', ('wwan0', '30'), 'set', ['interfaces', 'wwan', 'wwan0', 'ipv6', 'base-reachable-time', '30']),
    ('set_ipv6_disable_forwarding', ('wwan0',), 'set', ['interfaces', 'wwan', 'wwan0', 'ipv6', 'disable-forwarding']),
    ('set_ipv6_dup_addr_detect_transmits', ('wwan0', '1'), 'set', ['interfaces', 'wwan', 'wwan0', 'ipv6', 'dup-addr-detect-transmits', '1']),
    ('set_ipv6_source_validation', ('wwan0', 'loose'), 'set', ['interfaces', 'wwan', 'wwan0', 'ipv6', 'source-validation', 'loose']),
    ('set_mirror_egress', ('wwan0', 'eth2'), 'set', ['interfaces', 'wwan', 'wwan0', 'mirror', 'egress', 'eth2']),
    ('set_mirror_ingress', ('wwan0', 'eth1'), 'set', ['interfaces', 'wwan', 'wwan0', 'mirror', 'ingress', 'eth1']),
    ('set_redirect', ('wwan0', 'eth3'), 'set', ['interfaces', 'wwan', 'wwan0', 'redirect', 'eth3']),
]

V15_ONLY_CASES = [
    ('delete_dhcpv6_options_no_request_dns', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'no-request-dns']),
    ('delete_dhcpv6_options_no_request_domain_name', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'no-request-domain-name']),
    ('delete_ipv6_address_interface_identifier', ('wwan0',), 'delete', ['interfaces', 'wwan', 'wwan0', 'ipv6', 'address', 'interface-identifier']),
    ('set_dhcpv6_options_no_request_dns', ('wwan0',), 'set', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'no-request-dns']),
    ('set_dhcpv6_options_no_request_domain_name', ('wwan0',), 'set', ['interfaces', 'wwan', 'wwan0', 'dhcpv6-options', 'no-request-domain-name']),
    ('set_ipv6_address_interface_identifier', ('wwan0', '::1'), 'set', ['interfaces', 'wwan', 'wwan0', 'ipv6', 'address', 'interface-identifier', '::1']),
]


@pytest.mark.parametrize("method, args, op, expected_path", COMMON_CASES, ids=[row[0] for row in COMMON_CASES])
@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_wwan_common_paths(method, args, op, expected_path, version):
    _run(version, method, args, op, expected_path)


@pytest.mark.parametrize("method, args, op, expected_path", V15_ONLY_CASES, ids=[row[0] for row in V15_ONLY_CASES])
def test_wwan_v1_5_only_paths(method, args, op, expected_path):
    _run(ROLLING, method, args, op, expected_path)


@pytest.mark.parametrize("method, args, op, expected_path", V15_ONLY_CASES, ids=[row[0] for row in V15_ONLY_CASES])
@pytest.mark.parametrize("version", ["1.4", "1.4.3"])
def test_wwan_v1_5_only_ops_raise_on_1_4(method, args, op, expected_path, version):
    builder = WwanInterfaceBatchBuilder(version=version)
    with pytest.raises(ValueError, match=r"wwan .+ is not supported on this device"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def test_every_op_has_exactly_one_golden_row():
    rows = [row[0] for row in COMMON_CASES + V15_ONLY_CASES]
    assert len(rows) == len(set(rows))
    assert set(rows) == set(_ops(WwanInterfaceBatchBuilder))


def test_the_1_5_only_ops_are_the_three_lab_leaves():
    assert {row[0] for row in V15_ONLY_CASES} == {
        "set_dhcpv6_options_no_request_dns", "delete_dhcpv6_options_no_request_dns",
        "set_dhcpv6_options_no_request_domain_name", "delete_dhcpv6_options_no_request_domain_name",
        "set_ipv6_address_interface_identifier", "delete_ipv6_address_interface_identifier",
    }


def test_every_row_is_under_the_wwan_tag_node():
    for method, args, _op, path in COMMON_CASES + V15_ONLY_CASES:
        assert args[0] == "wwan0" and path[:3] == BASE, method


# ==================== Op names: the pseudo-ethernet (ethernet save-op) names ====================

# The only ops pseudo-ethernet does not have: wwan's own lab leaves.
OWN_OPS = {
    "set_apn", "delete_apn",
    "set_authentication_username", "delete_authentication_username",
    "set_authentication_password", "delete_authentication_password",
    "delete_authentication",
    "set_connect_on_demand", "delete_connect_on_demand",
}
# Pseudo-ethernet interface-level ops with no wwan counterpart: a bare
# interface node (the lab refuses a wwan interface without apn), ``mac`` (not
# in the wwan tree) and pseudo-ethernet's own leaves. Every vif, vif-s and
# vif-c op is absent too: wwan has no VLAN levels.
PSEUDO_ETHERNET_ONLY = {
    "set_interface",
    "set_interface_mac", "delete_interface_mac",
    "set_source_interface", "delete_source_interface",
    "set_mode", "delete_mode",
    "set_anycast_gateway", "delete_anycast_gateway",
}


def _is_vlan_op(name):
    return name.startswith(("set_vif", "delete_vif"))


def test_shared_leaves_use_the_pseudo_ethernet_op_names_and_signatures():
    """The screen drives the type through the ethernet save-ops pseudo-ethernet uses."""
    own = _ops(WwanInterfaceBatchBuilder)
    pseudo = _ops(PseudoEthernetInterfaceBuilderMixin)
    assert set(own) - set(pseudo) == OWN_OPS
    absent = {name for name in pseudo if name not in own}
    assert {name for name in absent if not _is_vlan_op(name)} == PSEUDO_ETHERNET_ONLY
    assert {name for name in pseudo if _is_vlan_op(name)} <= absent
    assert not [name for name in own if _is_vlan_op(name)]
    for name in set(own) & set(pseudo):
        assert own[name] == pseudo[name], name
    # The historical interface_ prefix on the five interface-level leaves.
    for leaf in ("address", "description", "mtu", "vrf", "disable"):
        assert f"set_interface_{leaf}" in own and f"set_{leaf}" not in own
        assert f"delete_interface_{leaf}" in own and f"delete_{leaf}" not in own
    assert "delete_interface" in own and "set_interface" not in own


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_shared_ops_emit_the_pseudo_ethernet_path_under_wwan(version):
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
    assert checked == len(cases) - len(OWN_OPS)


@pytest.mark.parametrize("name", [
    # A bare interface node: the device answers "No APN configured".
    "set_interface",
    # Beta's names, replaced by the ethernet op names.
    "set_description", "delete_description", "set_address", "delete_address", "set_mtu", "delete_mtu",
    "set_vrf", "delete_vrf", "set_disable", "delete_disable",
    "set_auth_username", "delete_auth_username", "set_auth_password", "delete_auth_password",
    "set_dhcp_client_id", "delete_dhcp_client_id", "set_dhcp_default_route_distance", "set_dhcp_host_name",
    "set_dhcp_mtu", "delete_dhcp_mtu", "set_dhcp_no_default_route", "set_dhcp_reject", "delete_dhcp_reject",
    "set_dhcp_user_class", "set_dhcp_vendor_class_id",
    "set_dhcpv6_duid", "set_dhcpv6_no_release", "set_dhcpv6_parameters_only", "set_dhcpv6_rapid_commit",
    "set_dhcpv6_temporary", "set_dhcpv6_no_request_dns", "set_dhcpv6_no_request_domain_name",
    "set_dhcpv6_pd_instance", "delete_dhcpv6_pd_instance",
    # Node deletes of a multi: leaf or a tag node that pseudo-ethernet does not have.
    "delete_address_all", "delete_dhcp_reject_all", "delete_dhcpv6_pd_all", "delete_ipv6_address_eui64_all",
    # Leaves the wwan tree does not have on either lab.
    "set_interface_mac", "delete_interface_mac", "set_source_interface", "set_mode", "set_anycast_gateway",
    "set_vif", "set_vif_s", "set_vif_c", "set_vif_address",
])
def test_beta_names_and_foreign_leaves_are_not_ops(name):
    assert not hasattr(WwanInterfaceBatchBuilder, name)


def test_multi_leaves_are_deleted_one_value_at_a_time():
    own = _ops(WwanInterfaceBatchBuilder)
    assert own["delete_interface_address"] == ["interface", "address"]
    assert own["delete_dhcp_options_reject"] == ["interface", "address"]
    assert own["delete_ipv6_address_eui64"] == ["interface", "prefix"]


def test_dhcp_options_mtu_is_a_valueless_flag():
    """Lab (both versions): ``set ... dhcp-options mtu 1400`` is not valid."""
    own = _ops(WwanInterfaceBatchBuilder)
    assert own["set_dhcp_options_mtu"] == ["interface"]
    assert own["delete_dhcp_options_mtu"] == ["interface"]
    assert own["set_dhcp_options_no_default_route"] == ["interface"]
    builder = WwanInterfaceBatchBuilder(version="1.4.3")
    with pytest.raises(TypeError):
        getattr(builder, "set_dhcp_options_mtu")("wwan0", "1400")


@pytest.mark.parametrize("method,leaf", [
    ("set_ip_adjust_mss", ["ip", "adjust-mss"]),
    ("set_ipv6_adjust_mss", ["ipv6", "adjust-mss"]),
])
def test_adjust_mss_keyword_is_the_value_of_the_one_leaf(method, leaf):
    """``adjust-mss`` is one value leaf: the keyword rides the value op."""
    builder = WwanInterfaceBatchBuilder(version="1.4.3")
    getattr(builder, method)("wwan0", "clamp-mss-to-pmtu")
    assert [(item["op"], item["path"]) for item in builder.get_operations()] == [
        ("set", BASE + leaf + ["clamp-mss-to-pmtu"]),
    ]
    assert not [name for name in _ops(WwanInterfaceBatchBuilder) if "clamp" in name]


# ==================== Own leaves ====================


def test_authentication_is_both_leaves_set_together_and_one_section_delete():
    """Lab: one of username / password alone fails; ``delete authentication`` commits."""
    builder = WwanInterfaceBatchBuilder(version="1.4.3")
    builder.set_authentication_username("wwan0", "user1").set_authentication_password("wwan0", "a:b c")
    builder.delete_authentication("wwan0")
    assert [(item["op"], item["path"]) for item in builder.get_operations()] == [
        ("set", BASE + ["authentication", "username", "user1"]),
        ("set", BASE + ["authentication", "password", "a:b c"]),
        ("delete", BASE + ["authentication"]),
    ]


def test_bare_prefix_delegation_is_one_op():
    """Lab: a bare ``dhcpv6-options pd <id>`` commits."""
    builder = WwanInterfaceBatchBuilder(version=ROLLING)
    builder.set_dhcpv6_options_pd("wwan0", "0")
    assert builder.get_operations() == [{"op": "set", "path": BASE + ["dhcpv6-options", "pd", "0"]}]


@pytest.mark.parametrize("method,leaf", [
    ("delete_dhcp_options", ["dhcp-options"]),
    ("delete_dhcpv6_options", ["dhcpv6-options"]),
    ("delete_ip", ["ip"]),
    ("delete_ipv6", ["ipv6"]),
    ("delete_ipv6_address", ["ipv6", "address"]),
    ("delete_mirror", ["mirror"]),
    ("delete_authentication", ["authentication"]),
])
def test_every_container_has_a_section_delete(method, leaf):
    """Deleting the last leaf leaves a bare container; the screen removes it with these."""
    builder = WwanInterfaceBatchBuilder(version="1.4.3")
    getattr(builder, method)("wwan0")
    assert builder.get_operations() == [{"op": "delete", "path": BASE + leaf}]


# ==================== Shape ====================


def test_every_op_has_a_one_line_docstring():
    for name in _ops(WwanInterfaceBatchBuilder):
        doc = inspect.getdoc(getattr(WwanInterfaceBatchBuilder, name))
        assert doc and doc.splitlines()[0].strip(), name
        assert len(doc.splitlines()) == 1, name


def test_builder_has_no_version_string_checks():
    source = BUILDER.read_text()
    for needle in ("version_info", "is_1_5", "is_v15", '"1.5"', '"1.4"', '"latest"', "in self.version",
                   "self.mappers[self.interface_mapper_key]."):
        assert needle not in source, needle
    assert source.count("self.mappers[self.interface_mapper_key]") == 1  # inside the cast in _mapper()
    code = re.sub(r'""".*?"""', "", source, flags=re.S)
    assert not re.search(r"1\.5|1\.4", code)
