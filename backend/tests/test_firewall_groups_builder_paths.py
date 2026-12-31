"""Golden (method, args, op, expected_path) cases for FirewallGroupsBatchBuilder.

Paths checked with validateTmplPath on 1.4 (100.64.64.50) and 1.5 (100.64.64.5).
Generated for issue #711; edit the tables directly if the mapper changes.
"""

import pytest

from vyos_builders.firewall.groups_batch_builder import FirewallGroupsBatchBuilder


COMMON_CASES = [
    ('delete_address_group', ('G1',), 'delete', ['firewall', 'group', 'address-group', 'G1']),
    ('delete_address_group_address', ('G1', '203.0.113.10'), 'delete', ['firewall', 'group', 'address-group', 'G1', 'address', '203.0.113.10']),
    ('delete_address_group_description', ('G1',), 'delete', ['firewall', 'group', 'address-group', 'G1', 'description']),
    ('delete_address_group_include', ('G1', 'G2'), 'delete', ['firewall', 'group', 'address-group', 'G1', 'include', 'G2']),
    ('delete_interface_group', ('G1',), 'delete', ['firewall', 'group', 'interface-group', 'G1']),
    ('delete_interface_group_description', ('G1',), 'delete', ['firewall', 'group', 'interface-group', 'G1', 'description']),
    ('delete_interface_group_include', ('G1', 'G2'), 'delete', ['firewall', 'group', 'interface-group', 'G1', 'include', 'G2']),
    ('delete_interface_group_interface', ('G1', 'eth1'), 'delete', ['firewall', 'group', 'interface-group', 'G1', 'interface', 'eth1']),
    ('delete_ipv6_address_group', ('G1',), 'delete', ['firewall', 'group', 'ipv6-address-group', 'G1']),
    ('delete_ipv6_address_group_address', ('G1', '2001:db8::10'), 'delete', ['firewall', 'group', 'ipv6-address-group', 'G1', 'address', '2001:db8::10']),
    ('delete_ipv6_address_group_description', ('G1',), 'delete', ['firewall', 'group', 'ipv6-address-group', 'G1', 'description']),
    ('delete_ipv6_address_group_include', ('G1', 'G2'), 'delete', ['firewall', 'group', 'ipv6-address-group', 'G1', 'include', 'G2']),
    ('delete_ipv6_network_group', ('G1',), 'delete', ['firewall', 'group', 'ipv6-network-group', 'G1']),
    ('delete_ipv6_network_group_description', ('G1',), 'delete', ['firewall', 'group', 'ipv6-network-group', 'G1', 'description']),
    ('delete_ipv6_network_group_include', ('G1', 'G2'), 'delete', ['firewall', 'group', 'ipv6-network-group', 'G1', 'include', 'G2']),
    ('delete_ipv6_network_group_network', ('G1', '2001:db8:1::/48'), 'delete', ['firewall', 'group', 'ipv6-network-group', 'G1', 'network', '2001:db8:1::/48']),
    ('delete_mac_group', ('G1',), 'delete', ['firewall', 'group', 'mac-group', 'G1']),
    ('delete_mac_group_description', ('G1',), 'delete', ['firewall', 'group', 'mac-group', 'G1', 'description']),
    ('delete_mac_group_include', ('G1', 'G2'), 'delete', ['firewall', 'group', 'mac-group', 'G1', 'include', 'G2']),
    ('delete_mac_group_mac', ('G1', '00:11:22:33:44:55'), 'delete', ['firewall', 'group', 'mac-group', 'G1', 'mac-address', '00:11:22:33:44:55']),
    ('delete_network_group', ('G1',), 'delete', ['firewall', 'group', 'network-group', 'G1']),
    ('delete_network_group_description', ('G1',), 'delete', ['firewall', 'group', 'network-group', 'G1', 'description']),
    ('delete_network_group_include', ('G1', 'G2'), 'delete', ['firewall', 'group', 'network-group', 'G1', 'include', 'G2']),
    ('delete_network_group_network', ('G1', '203.0.113.0/24'), 'delete', ['firewall', 'group', 'network-group', 'G1', 'network', '203.0.113.0/24']),
    ('delete_port_group', ('G1',), 'delete', ['firewall', 'group', 'port-group', 'G1']),
    ('delete_port_group_description', ('G1',), 'delete', ['firewall', 'group', 'port-group', 'G1', 'description']),
    ('delete_port_group_include', ('G1', 'G2'), 'delete', ['firewall', 'group', 'port-group', 'G1', 'include', 'G2']),
    ('delete_port_group_port', ('G1', '443'), 'delete', ['firewall', 'group', 'port-group', 'G1', 'port', '443']),
    ('set_address_group', ('G1',), 'set', ['firewall', 'group', 'address-group', 'G1']),
    ('set_address_group_address', ('G1', '203.0.113.10'), 'set', ['firewall', 'group', 'address-group', 'G1', 'address', '203.0.113.10']),
    ('set_address_group_description', ('G1', 'd'), 'set', ['firewall', 'group', 'address-group', 'G1', 'description', 'd']),
    ('set_address_group_include', ('G1', 'G2'), 'set', ['firewall', 'group', 'address-group', 'G1', 'include', 'G2']),
    ('set_interface_group', ('G1',), 'set', ['firewall', 'group', 'interface-group', 'G1']),
    ('set_interface_group_description', ('G1', 'd'), 'set', ['firewall', 'group', 'interface-group', 'G1', 'description', 'd']),
    ('set_interface_group_include', ('G1', 'G2'), 'set', ['firewall', 'group', 'interface-group', 'G1', 'include', 'G2']),
    ('set_interface_group_interface', ('G1', 'eth1'), 'set', ['firewall', 'group', 'interface-group', 'G1', 'interface', 'eth1']),
    ('set_ipv6_address_group', ('G1',), 'set', ['firewall', 'group', 'ipv6-address-group', 'G1']),
    ('set_ipv6_address_group_address', ('G1', '2001:db8::10'), 'set', ['firewall', 'group', 'ipv6-address-group', 'G1', 'address', '2001:db8::10']),
    ('set_ipv6_address_group_description', ('G1', 'd'), 'set', ['firewall', 'group', 'ipv6-address-group', 'G1', 'description', 'd']),
    ('set_ipv6_address_group_include', ('G1', 'G2'), 'set', ['firewall', 'group', 'ipv6-address-group', 'G1', 'include', 'G2']),
    ('set_ipv6_network_group', ('G1',), 'set', ['firewall', 'group', 'ipv6-network-group', 'G1']),
    ('set_ipv6_network_group_description', ('G1', 'd'), 'set', ['firewall', 'group', 'ipv6-network-group', 'G1', 'description', 'd']),
    ('set_ipv6_network_group_include', ('G1', 'G2'), 'set', ['firewall', 'group', 'ipv6-network-group', 'G1', 'include', 'G2']),
    ('set_ipv6_network_group_network', ('G1', '2001:db8:1::/48'), 'set', ['firewall', 'group', 'ipv6-network-group', 'G1', 'network', '2001:db8:1::/48']),
    ('set_mac_group', ('G1',), 'set', ['firewall', 'group', 'mac-group', 'G1']),
    ('set_mac_group_description', ('G1', 'd'), 'set', ['firewall', 'group', 'mac-group', 'G1', 'description', 'd']),
    ('set_mac_group_include', ('G1', 'G2'), 'set', ['firewall', 'group', 'mac-group', 'G1', 'include', 'G2']),
    ('set_mac_group_mac', ('G1', '00:11:22:33:44:55'), 'set', ['firewall', 'group', 'mac-group', 'G1', 'mac-address', '00:11:22:33:44:55']),
    ('set_network_group', ('G1',), 'set', ['firewall', 'group', 'network-group', 'G1']),
    ('set_network_group_description', ('G1', 'd'), 'set', ['firewall', 'group', 'network-group', 'G1', 'description', 'd']),
    ('set_network_group_include', ('G1', 'G2'), 'set', ['firewall', 'group', 'network-group', 'G1', 'include', 'G2']),
    ('set_network_group_network', ('G1', '203.0.113.0/24'), 'set', ['firewall', 'group', 'network-group', 'G1', 'network', '203.0.113.0/24']),
    ('set_port_group', ('G1',), 'set', ['firewall', 'group', 'port-group', 'G1']),
    ('set_port_group_description', ('G1', 'd'), 'set', ['firewall', 'group', 'port-group', 'G1', 'description', 'd']),
    ('set_port_group_include', ('G1', 'G2'), 'set', ['firewall', 'group', 'port-group', 'G1', 'include', 'G2']),
    ('set_port_group_port', ('G1', '443'), 'set', ['firewall', 'group', 'port-group', 'G1', 'port', '443']),
    ('delete_domain_group', ('G1',), 'delete', ['firewall', 'group', 'domain-group', 'G1']),
    ('delete_domain_group_address', ('G1', 'example.com'), 'delete', ['firewall', 'group', 'domain-group', 'G1', 'address', 'example.com']),
    ('delete_domain_group_description', ('G1',), 'delete', ['firewall', 'group', 'domain-group', 'G1', 'description']),
    ('set_domain_group', ('G1',), 'set', ['firewall', 'group', 'domain-group', 'G1']),
    ('set_domain_group_address', ('G1', 'example.com'), 'set', ['firewall', 'group', 'domain-group', 'G1', 'address', 'example.com']),
    ('set_domain_group_description', ('G1', 'd'), 'set', ['firewall', 'group', 'domain-group', 'G1', 'description', 'd']),
    ('delete_dynamic_address_group', ('G1',), 'delete', ['firewall', 'group', 'dynamic-group', 'address-group', 'G1']),
    ('delete_dynamic_address_group_description', ('G1',), 'delete', ['firewall', 'group', 'dynamic-group', 'address-group', 'G1', 'description']),
    ('set_dynamic_address_group', ('G1',), 'set', ['firewall', 'group', 'dynamic-group', 'address-group', 'G1']),
    ('set_dynamic_address_group_description', ('G1', 'd'), 'set', ['firewall', 'group', 'dynamic-group', 'address-group', 'G1', 'description', 'd']),
    ('delete_dynamic_ipv6_address_group', ('G1',), 'delete', ['firewall', 'group', 'dynamic-group', 'ipv6-address-group', 'G1']),
    ('delete_dynamic_ipv6_address_group_description', ('G1',), 'delete', ['firewall', 'group', 'dynamic-group', 'ipv6-address-group', 'G1', 'description']),
    ('set_dynamic_ipv6_address_group', ('G1',), 'set', ['firewall', 'group', 'dynamic-group', 'ipv6-address-group', 'G1']),
    ('set_dynamic_ipv6_address_group_description', ('G1', 'd'), 'set', ['firewall', 'group', 'dynamic-group', 'ipv6-address-group', 'G1', 'description', 'd']),
]

V15_ONLY_CASES = [
    ('delete_remote_group', ('G1',), 'delete', ['firewall', 'group', 'remote-group', 'G1']),
    ('delete_remote_group_description', ('G1',), 'delete', ['firewall', 'group', 'remote-group', 'G1', 'description']),
    ('delete_remote_group_url', ('G1',), 'delete', ['firewall', 'group', 'remote-group', 'G1', 'url']),
    ('delete_remote_group_interval', ('G1',), 'delete', ['firewall', 'group', 'remote-group', 'G1', 'interval']),
    ('set_remote_group_interval', ('G1', '4h'), 'set', ['firewall', 'group', 'remote-group', 'G1', 'interval', '4h']),
    ('set_remote_group', ('G1',), 'set', ['firewall', 'group', 'remote-group', 'G1']),
    ('set_remote_group_description', ('G1', 'd'), 'set', ['firewall', 'group', 'remote-group', 'G1', 'description', 'd']),
    ('set_remote_group_url', ('G1', 'https://example.com/list.txt'), 'set', ['firewall', 'group', 'remote-group', 'G1', 'url', 'https://example.com/list.txt']),
]


def _run(version, method, args, op, expected_path):
    builder = FirewallGroupsBatchBuilder(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]


@pytest.mark.parametrize("method, args, op, expected_path", COMMON_CASES)
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_groups_common_paths(method, args, op, expected_path, version):
    _run(version, method, args, op, expected_path)


@pytest.mark.parametrize("method, args, op, expected_path", V15_ONLY_CASES)
def test_groups_v1_5_only_paths(method, args, op, expected_path):
    _run("1.5", method, args, op, expected_path)


@pytest.mark.parametrize("method, args", [(c[0], c[1]) for c in V15_ONLY_CASES])
def test_remote_group_rejected_on_1_4(method, args):
    builder = FirewallGroupsBatchBuilder(version="1.4")
    with pytest.raises(ValueError, match="not supported"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []



def test_every_builder_op_has_a_golden_row():
    import inspect

    builder = FirewallGroupsBatchBuilder(version="1.5")
    ops = {
        name for name, _ in inspect.getmembers(builder, callable)
        if name.startswith(("set_", "delete_", "create_"))
    }
    rows = {case[0] for case in COMMON_CASES + V15_ONLY_CASES}
    assert ops == rows


def _set(version, op, *args):
    getattr(FirewallGroupsBatchBuilder(version=version), op)(*args)


# What the lab validators took (set and commit) on 1.4 and 1.5.
@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("op, value", [
    ("set_address_group_address", "0.0.0.0"),
    ("set_address_group_address", "10.0.0.5-10.0.0.5"),
    ("set_ipv6_address_group_address", "2001:DB8::1-2001:DB8::9"),
    ("set_ipv6_address_group_address", "::"),
    ("set_network_group_network", "0.0.0.0/0"),
    ("set_network_group_network", "10.0.0.1/32"),
    ("set_ipv6_network_group_network", "::/0"),
    ("set_port_group_port", "65535"),
    ("set_port_group_port", "5-5"),
    ("set_port_group_port", "ftp-data"),
    ("set_interface_group_interface", "eth0.10"),
    ("set_mac_group_mac", "AA:BB:CC:DD:EE:FF"),
    ("set_domain_group_address", "example.com."),
    ("set_address_group_description", "\u00e9" * 127),
])
def test_values_the_lab_takes(version, op, value):
    _set(version, op, "G1", value)


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("op, value", [
    ("set_address_group_address", "10.0.0.0/24"),
    ("set_address_group_address", "010.0.0.1"),
    ("set_address_group_address", "10.0.0.9-10.0.0.1"),
    ("set_address_group_address", "10.0.0.1-10.0.0.2-10.0.0.3"),
    ("set_address_group_address", "10.0.0.1 - 10.0.0.2"),
    ("set_address_group_address", "10.0.0.1-"),
    ("set_address_group_address", "2001:db8::1"),
    ("set_ipv6_address_group_address", "10.0.0.1"),
    ("set_ipv6_address_group_address", "::ffff:10.0.0.1"),
    ("set_ipv6_address_group_address", "fe80::1%eth0"),
    ("set_ipv6_address_group_address", "2001:db8::9-2001:db8::1"),
    ("set_network_group_network", "10.0.0.1"),
    ("set_network_group_network", "10.0.0.1/24"),
    ("set_network_group_network", "10.0.0.0/08"),
    ("set_ipv6_network_group_network", "2001:db8::1"),
    ("set_ipv6_network_group_network", "2001:db8::1/32"),
    ("set_port_group_port", "0"),
    ("set_port_group_port", "65536"),
    ("set_port_group_port", "2-1"),
    ("set_port_group_port", "80,443"),
    ("set_port_group_port", "!80"),
    ("set_interface_group_interface", "eth0 eth1"),
    ("set_interface_group_interface", "!eth0"),
    ("set_mac_group_mac", "00-11-22-33-44-55"),
    ("set_mac_group_mac", "!00:11:22:33:44:55"),
    ("set_domain_group_address", "*.example.com"),
    ("set_domain_group_address", "a_b.example.com"),
    ("set_address_group_description", "\u00e9" * 128),
    ("set_address_group_description", "two\nlines"),
    ("set_address_group_description", 'say "hi"'),
    ("set_address_group_include", "bad name"),
])
def test_values_the_lab_refuses(version, op, value):
    with pytest.raises(ValueError):
        _set(version, op, "G1", value)


@pytest.mark.parametrize("value", ["60", "2419200", "60s", "4h", "1d12h", "4w"])
def test_remote_interval_the_lab_takes(value):
    _set("1.5", "set_remote_group_interval", "G1", value)


@pytest.mark.parametrize("value", ["59", "2419201", "59s", "5w", "0s", "4H", "h", "1h30", "1 h"])
def test_remote_interval_the_lab_refuses(value):
    with pytest.raises(ValueError, match="interval"):
        _set("1.5", "set_remote_group_interval", "G1", value)


@pytest.mark.parametrize("value", ["04h", "1d02h", "03600", "00001d012h", "060", "060s"])
def test_remote_interval_writes_no_padded_count(value):
    """Each is inside the bounds as a number; a count is a written number, a plain decimal (#2310)."""
    with pytest.raises(ValueError) as error:
        _set("1.5", "set_remote_group_interval", "G1", value)
    assert str(error.value) == (
        "interval must be from 60 to 2419200 seconds, as a number or with the units s, m, h, d and w (4h, 1d12h)"
    )


@pytest.mark.parametrize("value", ["ftp://a.example/x", "a.example/x", "http:///x", "https://user@/x", "https://:8080/x", "http://a.example/x y", "", "https://u:***@a.example/x", "https://***@a.example"])
def test_remote_url_the_lab_refuses(value):
    with pytest.raises(ValueError, match="url"):
        _set("1.5", "set_remote_group_url", "G1", value)


@pytest.mark.parametrize("value", ["HTTP://192.0.2.1/x", "https://u:p@a.example/x?q=1&b=2", "https://a.example/***@x"])
def test_remote_url_the_lab_takes(value):
    _set("1.5", "set_remote_group_url", "G1", value)


NAME_CASES = [
    ("set_address_group", ["G", "-G", "_G", "9G", "G.a"], [".G", "G a", "G/a", "G+a", "G\u00e9", ""]),
    ("set_dynamic_address_group", ["-G", "9G"], [".G", "G a"]),
    ("set_dynamic_ipv6_address_group", ["G", "9G", "G-a", "G.a"], ["-G", "_G", "G+a"]),
    ("set_domain_group", ["G", "_G", "G9", "G.a", "G-a"], ["9G", "-G", "G+a", "G a"]),
]


@pytest.mark.parametrize("op, good, bad", NAME_CASES)
def test_group_names_follow_what_the_lab_commits(op, good, bad):
    for name in good:
        _set("1.4", op, name)
    for name in bad:
        with pytest.raises(ValueError, match="is not a valid"):
            _set("1.4", op, name)


def test_an_interface_pattern_is_a_1_4_member_only():
    _set("1.4", "set_interface_group_interface", "G1", "eth*")
    with pytest.raises(ValueError, match="eth"):
        _set("1.5", "set_interface_group_interface", "G1", "eth*")


@pytest.mark.parametrize("group", [
    "address_group", "ipv6_address_group", "network_group", "ipv6_network_group",
    "port_group", "interface_group", "mac_group",
])
def test_a_group_cannot_include_itself(group):
    with pytest.raises(ValueError, match="cannot include itself"):
        _set("1.4", f"set_{group}_include", "G1", "G1")


@pytest.mark.parametrize("op, value, text", [
    ("set_address_group_address", "10.0.0.256", "address must be an IPv4 address or range"),
    ("set_network_group_network", "10.0.0.1/24", "network must be an IPv4 prefix with no host bits set"),
    ("set_port_group_port", "80,443", "port must be a port from 1 to 65535, a port range or a service name"),
])
def test_a_refusal_names_the_forms_the_leaf_takes(op, value, text):
    with pytest.raises(ValueError) as refused:
        _set("1.5", op, "G1", value)
    assert str(refused.value) == text


def test_a_delete_takes_a_stored_value_as_it_is():
    """A stored value the set refuses can still be deleted. 1.4 commits no name with a space."""
    builder = FirewallGroupsBatchBuilder(version="1.4")
    builder.delete_interface_group_interface("G1", "!eth0")
    assert builder.get_operations()[0]["path"][-1] == "!eth0"
