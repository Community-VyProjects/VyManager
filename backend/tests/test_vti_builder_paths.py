"""Golden (method, args, op, expected_path) cases for VtiInterfaceBuilderMixin.

Sample values are ones the lab validators accept on 1.4 (100.64.64.4) and
1.5 (100.64.64.5): `eui64` takes only a /64 prefix, `mtu` is 68-16000.
"""

import inspect

import pytest

from vyos_builders.interfaces.vti import VtiInterfaceBuilderMixin
from vyos_mappers.interfaces.vti import VtiInterfaceMapper
from vyos_mappers.interfaces.vti_versions import get_vti_mapper


def _run(version, method, args, op, expected_path):
    builder = VtiInterfaceBuilderMixin(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]

COMMON_CASES = [
    ('delete_interface', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0']),
    ('delete_interface_address', ('vti0', '192.0.2.1/32'), 'delete', ['interfaces', 'vti', 'vti0', 'address', '192.0.2.1/32']),
    ('delete_interface_addresses', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'address']),
    ('delete_interface_description', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'description']),
    ('delete_interface_disable', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'disable']),
    ('delete_interface_mtu', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'mtu']),
    ('delete_interface_vrf', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'vrf']),
    ('delete_ip_adjust_mss', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'ip', 'adjust-mss']),
    ('delete_ip_arp_cache_timeout', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'ip', 'arp-cache-timeout']),
    ('delete_ip_disable_arp_filter', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'ip', 'disable-arp-filter']),
    ('delete_ip_disable_forwarding', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'ip', 'disable-forwarding']),
    ('delete_ip_enable_arp_accept', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'ip', 'enable-arp-accept']),
    ('delete_ip_enable_arp_announce', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'ip', 'enable-arp-announce']),
    ('delete_ip_enable_arp_ignore', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'ip', 'enable-arp-ignore']),
    ('delete_ip_enable_directed_broadcast', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'ip', 'enable-directed-broadcast']),
    ('delete_ip_enable_proxy_arp', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'ip', 'enable-proxy-arp']),
    ('delete_ip_proxy_arp_pvlan', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'ip', 'proxy-arp-pvlan']),
    ('delete_ip_source_validation', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'ip', 'source-validation']),
    ('delete_ipv6_accept_dad', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'ipv6', 'accept-dad']),
    ('delete_ipv6_address_autoconf', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'ipv6', 'address', 'autoconf']),
    ('delete_ipv6_address_eui64', ('vti0', '2001:db8:1::/64'), 'delete', ['interfaces', 'vti', 'vti0', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('delete_ipv6_address_eui64_all', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'ipv6', 'address', 'eui64']),
    ('delete_ipv6_address_no_default_link_local', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'ipv6', 'address', 'no-default-link-local']),
    ('delete_ipv6_adjust_mss', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'ipv6', 'adjust-mss']),
    ('delete_ipv6_base_reachable_time', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'ipv6', 'base-reachable-time']),
    ('delete_ipv6_disable_forwarding', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'ipv6', 'disable-forwarding']),
    ('delete_ipv6_dup_addr_detect_transmits', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'ipv6', 'dup-addr-detect-transmits']),
    ('delete_ipv6_source_validation', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'ipv6', 'source-validation']),
    ('delete_mirror', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'mirror']),
    ('delete_mirror_egress', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'mirror', 'egress']),
    ('delete_mirror_ingress', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'mirror', 'ingress']),
    ('delete_redirect', ('vti0',), 'delete', ['interfaces', 'vti', 'vti0', 'redirect']),
    ('set_interface', ('vti0',), 'set', ['interfaces', 'vti', 'vti0']),
    ('set_interface_address', ('vti0', '192.0.2.1/32'), 'set', ['interfaces', 'vti', 'vti0', 'address', '192.0.2.1/32']),
    ('set_interface_description', ('vti0', 'lab'), 'set', ['interfaces', 'vti', 'vti0', 'description', 'lab']),
    ('set_interface_disable', ('vti0',), 'set', ['interfaces', 'vti', 'vti0', 'disable']),
    ('set_interface_mtu', ('vti0', '1436'), 'set', ['interfaces', 'vti', 'vti0', 'mtu', '1436']),
    ('set_interface_vrf', ('vti0', 'TVRF'), 'set', ['interfaces', 'vti', 'vti0', 'vrf', 'TVRF']),
    ('set_ip_adjust_mss', ('vti0', 'clamp-mss-to-pmtu'), 'set', ['interfaces', 'vti', 'vti0', 'ip', 'adjust-mss', 'clamp-mss-to-pmtu']),
    ('set_ip_arp_cache_timeout', ('vti0', '60'), 'set', ['interfaces', 'vti', 'vti0', 'ip', 'arp-cache-timeout', '60']),
    ('set_ip_disable_arp_filter', ('vti0',), 'set', ['interfaces', 'vti', 'vti0', 'ip', 'disable-arp-filter']),
    ('set_ip_disable_forwarding', ('vti0',), 'set', ['interfaces', 'vti', 'vti0', 'ip', 'disable-forwarding']),
    ('set_ip_enable_arp_accept', ('vti0',), 'set', ['interfaces', 'vti', 'vti0', 'ip', 'enable-arp-accept']),
    ('set_ip_enable_arp_announce', ('vti0',), 'set', ['interfaces', 'vti', 'vti0', 'ip', 'enable-arp-announce']),
    ('set_ip_enable_arp_ignore', ('vti0',), 'set', ['interfaces', 'vti', 'vti0', 'ip', 'enable-arp-ignore']),
    ('set_ip_enable_directed_broadcast', ('vti0',), 'set', ['interfaces', 'vti', 'vti0', 'ip', 'enable-directed-broadcast']),
    ('set_ip_enable_proxy_arp', ('vti0',), 'set', ['interfaces', 'vti', 'vti0', 'ip', 'enable-proxy-arp']),
    ('set_ip_proxy_arp_pvlan', ('vti0',), 'set', ['interfaces', 'vti', 'vti0', 'ip', 'proxy-arp-pvlan']),
    ('set_ip_source_validation', ('vti0', 'strict'), 'set', ['interfaces', 'vti', 'vti0', 'ip', 'source-validation', 'strict']),
    ('set_ipv6_accept_dad', ('vti0', '2'), 'set', ['interfaces', 'vti', 'vti0', 'ipv6', 'accept-dad', '2']),
    ('set_ipv6_address_autoconf', ('vti0',), 'set', ['interfaces', 'vti', 'vti0', 'ipv6', 'address', 'autoconf']),
    ('set_ipv6_address_eui64', ('vti0', '2001:db8:1::/64'), 'set', ['interfaces', 'vti', 'vti0', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('set_ipv6_address_no_default_link_local', ('vti0',), 'set', ['interfaces', 'vti', 'vti0', 'ipv6', 'address', 'no-default-link-local']),
    ('set_ipv6_adjust_mss', ('vti0', '1400'), 'set', ['interfaces', 'vti', 'vti0', 'ipv6', 'adjust-mss', '1400']),
    ('set_ipv6_base_reachable_time', ('vti0', '30'), 'set', ['interfaces', 'vti', 'vti0', 'ipv6', 'base-reachable-time', '30']),
    ('set_ipv6_disable_forwarding', ('vti0',), 'set', ['interfaces', 'vti', 'vti0', 'ipv6', 'disable-forwarding']),
    ('set_ipv6_dup_addr_detect_transmits', ('vti0', '2'), 'set', ['interfaces', 'vti', 'vti0', 'ipv6', 'dup-addr-detect-transmits', '2']),
    ('set_ipv6_source_validation', ('vti0', 'loose'), 'set', ['interfaces', 'vti', 'vti0', 'ipv6', 'source-validation', 'loose']),
    ('set_mirror_egress', ('vti0', 'dum0'), 'set', ['interfaces', 'vti', 'vti0', 'mirror', 'egress', 'dum0']),
    ('set_mirror_ingress', ('vti0', 'dum0'), 'set', ['interfaces', 'vti', 'vti0', 'mirror', 'ingress', 'dum0']),
    ('set_redirect', ('vti0', 'ifb0'), 'set', ['interfaces', 'vti', 'vti0', 'redirect', 'ifb0']),
]


@pytest.mark.parametrize("method, args, op, expected_path", COMMON_CASES)
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_vti_common_paths(method, args, op, expected_path, version):
    _run(version, method, args, op, expected_path)


def test_every_builder_op_has_a_golden_row():
    ops = {
        name for name, _ in inspect.getmembers(VtiInterfaceBuilderMixin, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    assert ops == {row[0] for row in COMMON_CASES}


@pytest.mark.parametrize("version", ["1.4.3", "2026.09.23-0027-rolling"])
def test_ranges_match_the_lab_validators(version):
    assert get_vti_mapper(version).ranges() == {
        "mtu": {"min": 68, "max": 16000},
        "adjust_mss": {"min": 536, "max": 65534},
        "arp_cache_timeout": {"min": 1, "max": 86400},
        "base_reachable_time": {"min": 1, "max": 86400},
        "dup_addr_detect_transmits": {"min": 0, "max": 2147483647},
    }


@pytest.mark.parametrize("version", ["1.4.3", "2026.09.23-0027-rolling"])
def test_capabilities_serve_the_mapper_ranges(monkeypatch, version):
    monkeypatch.setattr(VtiInterfaceMapper, "ranges", lambda self: {"mtu": {"min": 7, "max": 9}})
    monkeypatch.setattr(VtiInterfaceMapper, "adjust_mss_keywords", lambda self: ["kw"])
    caps = VtiInterfaceBuilderMixin(version=version).get_capabilities()
    assert caps["ranges"] == {"mtu": {"min": 7, "max": 9}}
    assert caps["values"]["adjust_mss_keywords"] == ["kw"]
