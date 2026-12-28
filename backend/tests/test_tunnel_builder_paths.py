"""Golden (method, args, op, expected_path) cases for TunnelInterfaceBuilderMixin.

Sample values are ones the lab validators accept on 1.4 (100.64.64.4) and
1.5 (100.64.64.5): `eui64` takes only a /64 prefix, `mtu` is 68-16000,
`6rd-prefix` is an IPv6 prefix and `6rd-relay-prefix` an IPv4 prefix.
"""

import inspect

import pytest

from vyos_builders.interfaces.tunnel import TunnelInterfaceBuilderMixin
from vyos_mappers.interfaces.tunnel import TunnelInterfaceMapper
from vyos_mappers.interfaces.tunnel_versions import get_tunnel_mapper


def _run(version, method, args, op, expected_path):
    builder = TunnelInterfaceBuilderMixin(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]


COMMON_CASES = [
    ('delete_6rd_prefix', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', '6rd-prefix']),
    ('delete_6rd_relay_prefix', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', '6rd-relay-prefix']),
    ('delete_disable_link_detect', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'disable-link-detect']),
    ('delete_enable_multicast', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'enable-multicast']),
    ('delete_encapsulation', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'encapsulation']),
    ('delete_interface', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0']),
    ('delete_interface_address', ('tun0', '192.0.2.1/32'), 'delete', ['interfaces', 'tunnel', 'tun0', 'address', '192.0.2.1/32']),
    ('delete_interface_addresses', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'address']),
    ('delete_interface_description', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'description']),
    ('delete_interface_disable', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'disable']),
    ('delete_interface_mtu', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'mtu']),
    ('delete_interface_vrf', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'vrf']),
    ('delete_ip_adjust_mss', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'ip', 'adjust-mss']),
    ('delete_ip_arp_cache_timeout', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'ip', 'arp-cache-timeout']),
    ('delete_ip_disable_arp_filter', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'ip', 'disable-arp-filter']),
    ('delete_ip_disable_forwarding', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'ip', 'disable-forwarding']),
    ('delete_ip_enable_arp_accept', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'ip', 'enable-arp-accept']),
    ('delete_ip_enable_arp_announce', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'ip', 'enable-arp-announce']),
    ('delete_ip_enable_arp_ignore', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'ip', 'enable-arp-ignore']),
    ('delete_ip_enable_directed_broadcast', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'ip', 'enable-directed-broadcast']),
    ('delete_ip_enable_proxy_arp', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'ip', 'enable-proxy-arp']),
    ('delete_ip_proxy_arp_pvlan', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'ip', 'proxy-arp-pvlan']),
    ('delete_ip_source_validation', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'ip', 'source-validation']),
    ('delete_ipv6_accept_dad', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'ipv6', 'accept-dad']),
    ('delete_ipv6_address_autoconf', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'ipv6', 'address', 'autoconf']),
    ('delete_ipv6_address_eui64', ('tun0', '2001:db8:1::/64'), 'delete', ['interfaces', 'tunnel', 'tun0', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('delete_ipv6_address_eui64_all', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'ipv6', 'address', 'eui64']),
    ('delete_ipv6_address_no_default_link_local', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'ipv6', 'address', 'no-default-link-local']),
    ('delete_ipv6_adjust_mss', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'ipv6', 'adjust-mss']),
    ('delete_ipv6_base_reachable_time', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'ipv6', 'base-reachable-time']),
    ('delete_ipv6_disable_forwarding', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'ipv6', 'disable-forwarding']),
    ('delete_ipv6_dup_addr_detect_transmits', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'ipv6', 'dup-addr-detect-transmits']),
    ('delete_ipv6_source_validation', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'ipv6', 'source-validation']),
    ('delete_mirror', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'mirror']),
    ('delete_mirror_egress', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'mirror', 'egress']),
    ('delete_mirror_ingress', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'mirror', 'ingress']),
    ('delete_parameters_erspan_direction', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'parameters', 'erspan', 'direction']),
    ('delete_parameters_erspan_hw_id', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'parameters', 'erspan', 'hw-id']),
    ('delete_parameters_erspan_index', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'parameters', 'erspan', 'index']),
    ('delete_parameters_erspan_version', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'parameters', 'erspan', 'version']),
    ('delete_parameters_ip_ignore_df', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'parameters', 'ip', 'ignore-df']),
    ('delete_parameters_ip_key', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'parameters', 'ip', 'key']),
    ('delete_parameters_ip_no_pmtu_discovery', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'parameters', 'ip', 'no-pmtu-discovery']),
    ('delete_parameters_ip_tos', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'parameters', 'ip', 'tos']),
    ('delete_parameters_ip_ttl', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'parameters', 'ip', 'ttl']),
    ('delete_parameters_ipv6_encaplimit', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'parameters', 'ipv6', 'encaplimit']),
    ('delete_parameters_ipv6_flowlabel', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'parameters', 'ipv6', 'flowlabel']),
    ('delete_parameters_ipv6_hoplimit', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'parameters', 'ipv6', 'hoplimit']),
    ('delete_parameters_ipv6_tclass', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'parameters', 'ipv6', 'tclass']),
    ('delete_redirect', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'redirect']),
    ('delete_remote', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'remote']),
    ('delete_source_address', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'source-address']),
    ('delete_source_interface', ('tun0',), 'delete', ['interfaces', 'tunnel', 'tun0', 'source-interface']),
    ('set_6rd_prefix', ('tun0', '2001:db8::/32'), 'set', ['interfaces', 'tunnel', 'tun0', '6rd-prefix', '2001:db8::/32']),
    ('set_6rd_relay_prefix', ('tun0', '192.0.2.0/24'), 'set', ['interfaces', 'tunnel', 'tun0', '6rd-relay-prefix', '192.0.2.0/24']),
    ('set_disable_link_detect', ('tun0',), 'set', ['interfaces', 'tunnel', 'tun0', 'disable-link-detect']),
    ('set_enable_multicast', ('tun0',), 'set', ['interfaces', 'tunnel', 'tun0', 'enable-multicast']),
    ('set_encapsulation', ('tun0', 'gre'), 'set', ['interfaces', 'tunnel', 'tun0', 'encapsulation', 'gre']),
    ('set_interface_address', ('tun0', '192.0.2.1/32'), 'set', ['interfaces', 'tunnel', 'tun0', 'address', '192.0.2.1/32']),
    ('set_interface_description', ('tun0', 'lab'), 'set', ['interfaces', 'tunnel', 'tun0', 'description', 'lab']),
    ('set_interface_disable', ('tun0',), 'set', ['interfaces', 'tunnel', 'tun0', 'disable']),
    ('set_interface_mtu', ('tun0', '1400'), 'set', ['interfaces', 'tunnel', 'tun0', 'mtu', '1400']),
    ('set_interface_vrf', ('tun0', 'TVRF'), 'set', ['interfaces', 'tunnel', 'tun0', 'vrf', 'TVRF']),
    ('set_ip_adjust_mss', ('tun0', '1400'), 'set', ['interfaces', 'tunnel', 'tun0', 'ip', 'adjust-mss', '1400']),
    ('set_ip_arp_cache_timeout', ('tun0', '60'), 'set', ['interfaces', 'tunnel', 'tun0', 'ip', 'arp-cache-timeout', '60']),
    ('set_ip_disable_arp_filter', ('tun0',), 'set', ['interfaces', 'tunnel', 'tun0', 'ip', 'disable-arp-filter']),
    ('set_ip_disable_forwarding', ('tun0',), 'set', ['interfaces', 'tunnel', 'tun0', 'ip', 'disable-forwarding']),
    ('set_ip_enable_arp_accept', ('tun0',), 'set', ['interfaces', 'tunnel', 'tun0', 'ip', 'enable-arp-accept']),
    ('set_ip_enable_arp_announce', ('tun0',), 'set', ['interfaces', 'tunnel', 'tun0', 'ip', 'enable-arp-announce']),
    ('set_ip_enable_arp_ignore', ('tun0',), 'set', ['interfaces', 'tunnel', 'tun0', 'ip', 'enable-arp-ignore']),
    ('set_ip_enable_directed_broadcast', ('tun0',), 'set', ['interfaces', 'tunnel', 'tun0', 'ip', 'enable-directed-broadcast']),
    ('set_ip_enable_proxy_arp', ('tun0',), 'set', ['interfaces', 'tunnel', 'tun0', 'ip', 'enable-proxy-arp']),
    ('set_ip_proxy_arp_pvlan', ('tun0',), 'set', ['interfaces', 'tunnel', 'tun0', 'ip', 'proxy-arp-pvlan']),
    ('set_ip_source_validation', ('tun0', 'strict'), 'set', ['interfaces', 'tunnel', 'tun0', 'ip', 'source-validation', 'strict']),
    ('set_ipv6_accept_dad', ('tun0', '2'), 'set', ['interfaces', 'tunnel', 'tun0', 'ipv6', 'accept-dad', '2']),
    ('set_ipv6_address_autoconf', ('tun0',), 'set', ['interfaces', 'tunnel', 'tun0', 'ipv6', 'address', 'autoconf']),
    ('set_ipv6_address_eui64', ('tun0', '2001:db8:1::/64'), 'set', ['interfaces', 'tunnel', 'tun0', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('set_ipv6_address_no_default_link_local', ('tun0',), 'set', ['interfaces', 'tunnel', 'tun0', 'ipv6', 'address', 'no-default-link-local']),
    ('set_ipv6_adjust_mss', ('tun0', '1400'), 'set', ['interfaces', 'tunnel', 'tun0', 'ipv6', 'adjust-mss', '1400']),
    ('set_ipv6_base_reachable_time', ('tun0', '30'), 'set', ['interfaces', 'tunnel', 'tun0', 'ipv6', 'base-reachable-time', '30']),
    ('set_ipv6_disable_forwarding', ('tun0',), 'set', ['interfaces', 'tunnel', 'tun0', 'ipv6', 'disable-forwarding']),
    ('set_ipv6_dup_addr_detect_transmits', ('tun0', '2'), 'set', ['interfaces', 'tunnel', 'tun0', 'ipv6', 'dup-addr-detect-transmits', '2']),
    ('set_ipv6_source_validation', ('tun0', 'strict'), 'set', ['interfaces', 'tunnel', 'tun0', 'ipv6', 'source-validation', 'strict']),
    ('set_mirror_egress', ('tun0', 'dum0'), 'set', ['interfaces', 'tunnel', 'tun0', 'mirror', 'egress', 'dum0']),
    ('set_mirror_ingress', ('tun0', 'dum0'), 'set', ['interfaces', 'tunnel', 'tun0', 'mirror', 'ingress', 'dum0']),
    ('set_parameters_erspan_direction', ('tun0', 'egress'), 'set', ['interfaces', 'tunnel', 'tun0', 'parameters', 'erspan', 'direction', 'egress']),
    ('set_parameters_erspan_hw_id', ('tun0', '5'), 'set', ['interfaces', 'tunnel', 'tun0', 'parameters', 'erspan', 'hw-id', '5']),
    ('set_parameters_erspan_index', ('tun0', '3'), 'set', ['interfaces', 'tunnel', 'tun0', 'parameters', 'erspan', 'index', '3']),
    ('set_parameters_erspan_version', ('tun0', '2'), 'set', ['interfaces', 'tunnel', 'tun0', 'parameters', 'erspan', 'version', '2']),
    ('set_parameters_ip_ignore_df', ('tun0',), 'set', ['interfaces', 'tunnel', 'tun0', 'parameters', 'ip', 'ignore-df']),
    ('set_parameters_ip_key', ('tun0', '10'), 'set', ['interfaces', 'tunnel', 'tun0', 'parameters', 'ip', 'key', '10']),
    ('set_parameters_ip_no_pmtu_discovery', ('tun0',), 'set', ['interfaces', 'tunnel', 'tun0', 'parameters', 'ip', 'no-pmtu-discovery']),
    ('set_parameters_ip_tos', ('tun0', '16'), 'set', ['interfaces', 'tunnel', 'tun0', 'parameters', 'ip', 'tos', '16']),
    ('set_parameters_ip_ttl', ('tun0', '0'), 'set', ['interfaces', 'tunnel', 'tun0', 'parameters', 'ip', 'ttl', '0']),
    ('set_parameters_ipv6_encaplimit', ('tun0', '64'), 'set', ['interfaces', 'tunnel', 'tun0', 'parameters', 'ipv6', 'encaplimit', '64']),
    ('set_parameters_ipv6_flowlabel', ('tun0', '0x1'), 'set', ['interfaces', 'tunnel', 'tun0', 'parameters', 'ipv6', 'flowlabel', '0x1']),
    ('set_parameters_ipv6_hoplimit', ('tun0', '64'), 'set', ['interfaces', 'tunnel', 'tun0', 'parameters', 'ipv6', 'hoplimit', '64']),
    ('set_parameters_ipv6_tclass', ('tun0', '0x10'), 'set', ['interfaces', 'tunnel', 'tun0', 'parameters', 'ipv6', 'tclass', '0x10']),
    ('set_redirect', ('tun0', 'dum0'), 'set', ['interfaces', 'tunnel', 'tun0', 'redirect', 'dum0']),
    ('set_remote', ('tun0', '203.0.113.1'), 'set', ['interfaces', 'tunnel', 'tun0', 'remote', '203.0.113.1']),
    ('set_source_address', ('tun0', '192.0.2.1'), 'set', ['interfaces', 'tunnel', 'tun0', 'source-address', '192.0.2.1']),
    ('set_source_interface', ('tun0', 'eth0'), 'set', ['interfaces', 'tunnel', 'tun0', 'source-interface', 'eth0']),
]


@pytest.mark.parametrize("method, args, op, expected_path", COMMON_CASES)
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_tunnel_common_paths(method, args, op, expected_path, version):
    _run(version, method, args, op, expected_path)


def test_every_builder_op_has_a_golden_row():
    ops = {
        name for name, _ in inspect.getmembers(TunnelInterfaceBuilderMixin, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    assert ops == {row[0] for row in COMMON_CASES}


def test_every_op_takes_the_interface_and_at_most_one_value():
    """The batch route binds `interface` and passes `value` whole (no colon split)."""
    for name, method in inspect.getmembers(TunnelInterfaceBuilderMixin, inspect.isfunction):
        if name.startswith(("set_", "delete_")):
            params = [p for p in inspect.signature(method).parameters if p != "self"]
            assert params[0] == "interface" and len(params) in (1, 2), name


@pytest.mark.parametrize("version", ["1.4.3", "2026.09.23-0027-rolling"])
def test_ranges_match_the_lab_validators(version):
    assert get_tunnel_mapper(version).ranges() == {
        "mtu": {"min": 68, "max": 16000},
        "parameters_ip_tos": {"min": 0, "max": 99},
        "parameters_ip_ttl": {"min": 0, "max": 255},
        "parameters_ip_key": {"min": 0, "max": 4294967295},
        "parameters_ipv6_encaplimit": {"min": 0, "max": 255},
        "parameters_ipv6_hoplimit": {"min": 0, "max": 255},
        "parameters_erspan_index": {"min": 0, "max": 63},
        "parameters_erspan_hw_id": {"min": 0, "max": 63},
        "adjust_mss": {"min": 536, "max": 65534},
        "arp_cache_timeout": {"min": 1, "max": 86400},
        "base_reachable_time": {"min": 1, "max": 86400},
        "dup_addr_detect_transmits": {"min": 0, "max": 2147483647},
    }


@pytest.mark.parametrize("version", ["1.4.3", "2026.09.23-0027-rolling"])
def test_capabilities_serve_the_mapper_ranges(monkeypatch, version):
    monkeypatch.setattr(TunnelInterfaceMapper, "ranges", lambda self: {"mtu": {"min": 7, "max": 9}})
    monkeypatch.setattr(TunnelInterfaceMapper, "adjust_mss_keywords", lambda self: ["kw"])
    caps = TunnelInterfaceBuilderMixin(version=version).get_capabilities()
    assert caps["ranges"] == {"mtu": {"min": 7, "max": 9}}
    assert caps["values"]["adjust_mss_keywords"] == ["kw"]
