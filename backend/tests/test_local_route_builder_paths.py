"""Golden (method, args, op, expected_path) cases for LocalRouteBatchBuilder.

Every path checked with validateTmplPath on 1.4 (100.64.64.50) and 1.5
(100.64.64.5), and every set value accepted by configure-mode set on both
(then discarded). ``set vrf`` exists only on 1.5; its paths and 1.4
rejection are pinned in test_local_route_vrf_version_gate.py, and the
coverage check counts that table instead of restating it.
"""

import re

import pytest

from tests.dispatchable_ops import dispatchable_ops
from tests.test_local_route_vrf_version_gate import BUILDER_CASES as VRF_CASES
from vyos_builders.local_route.local_route_batch_builder import LocalRouteBatchBuilder
from vyos_mappers.ip_protocols import IP_PROTOCOLS


def _run(version, method, args, op, expected_path):
    builder = LocalRouteBatchBuilder(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]


COMMON_CASES = [
    (
        "set_local_route_rule_fwmark",
        (10, "1"),
        "set",
        ["policy", "local-route", "rule", "10", "fwmark", "1"],
    ),
    (
        "delete_local_route_rule_fwmark",
        (10,),
        "delete",
        ["policy", "local-route", "rule", "10", "fwmark"],
    ),
    (
        "set_local_route_rule_protocol",
        (10, "tcp"),
        "set",
        ["policy", "local-route", "rule", "10", "protocol", "tcp"],
    ),
    (
        "delete_local_route_rule_protocol",
        (10,),
        "delete",
        ["policy", "local-route", "rule", "10", "protocol"],
    ),
    (
        "set_local_route_rule_source_port",
        (10, "80"),
        "set",
        ["policy", "local-route", "rule", "10", "source", "port", "80"],
    ),
    (
        "delete_local_route_rule_source_port",
        (10,),
        "delete",
        ["policy", "local-route", "rule", "10", "source", "port"],
    ),
    (
        "set_local_route_rule_destination_port",
        (10, "80"),
        "set",
        ["policy", "local-route", "rule", "10", "destination", "port", "80"],
    ),
    (
        "delete_local_route_rule_destination_port",
        (10,),
        "delete",
        ["policy", "local-route", "rule", "10", "destination", "port"],
    ),
    (
        "delete_local_route_rule_source",
        (10,),
        "delete",
        ["policy", "local-route", "rule", "10", "source", "address"],
    ),
    (
        "delete_local_route_rule_destination",
        (10,),
        "delete",
        ["policy", "local-route", "rule", "10", "destination", "address"],
    ),
    (
        "set_local_route6_rule_fwmark",
        (10, "1"),
        "set",
        ["policy", "local-route6", "rule", "10", "fwmark", "1"],
    ),
    (
        "delete_local_route6_rule_fwmark",
        (10,),
        "delete",
        ["policy", "local-route6", "rule", "10", "fwmark"],
    ),
    (
        "set_local_route6_rule_protocol",
        (10, "tcp"),
        "set",
        ["policy", "local-route6", "rule", "10", "protocol", "tcp"],
    ),
    (
        "delete_local_route6_rule_protocol",
        (10,),
        "delete",
        ["policy", "local-route6", "rule", "10", "protocol"],
    ),
    (
        "set_local_route6_rule_source_port",
        (10, "80"),
        "set",
        ["policy", "local-route6", "rule", "10", "source", "port", "80"],
    ),
    (
        "delete_local_route6_rule_source_port",
        (10,),
        "delete",
        ["policy", "local-route6", "rule", "10", "source", "port"],
    ),
    (
        "set_local_route6_rule_destination_port",
        (10, "80"),
        "set",
        ["policy", "local-route6", "rule", "10", "destination", "port", "80"],
    ),
    (
        "delete_local_route6_rule_destination_port",
        (10,),
        "delete",
        ["policy", "local-route6", "rule", "10", "destination", "port"],
    ),
    (
        "delete_local_route6_rule_source",
        (10,),
        "delete",
        ["policy", "local-route6", "rule", "10", "source", "address"],
    ),
    (
        "delete_local_route6_rule_destination",
        (10,),
        "delete",
        ["policy", "local-route6", "rule", "10", "destination", "address"],
    ),
    ('delete_local_route6_rule', (10,), 'delete', ['policy', 'local-route6', 'rule', '10']),
    ('delete_local_route6_rule_inbound_interface', (10,), 'delete', ['policy', 'local-route6', 'rule', '10', 'inbound-interface']),
    ('delete_local_route6_rule_set_table', (10,), 'delete', ['policy', 'local-route6', 'rule', '10', 'set', 'table']),
    ('delete_local_route_rule', (10,), 'delete', ['policy', 'local-route', 'rule', '10']),
    ('delete_local_route_rule_inbound_interface', (10,), 'delete', ['policy', 'local-route', 'rule', '10', 'inbound-interface']),
    ('delete_local_route_rule_set_table', (10,), 'delete', ['policy', 'local-route', 'rule', '10', 'set', 'table']),
    ('set_local_route6_rule', (10,), 'set', ['policy', 'local-route6', 'rule', '10']),
    ('set_local_route6_rule_destination', (10, '2001:db8::8'), 'set', ['policy', 'local-route6', 'rule', '10', 'destination', 'address', '2001:db8::8']),
    ('set_local_route6_rule_inbound_interface', (10, 'eth1'), 'set', ['policy', 'local-route6', 'rule', '10', 'inbound-interface', 'eth1']),
    ('set_local_route6_rule_set_table', (10, '100'), 'set', ['policy', 'local-route6', 'rule', '10', 'set', 'table', '100']),
    ('set_local_route6_rule_source', (10, '2001:db8::9'), 'set', ['policy', 'local-route6', 'rule', '10', 'source', 'address', '2001:db8::9']),
    ('set_local_route_rule', (10,), 'set', ['policy', 'local-route', 'rule', '10']),
    ('set_local_route_rule_destination', (10, '192.0.2.8'), 'set', ['policy', 'local-route', 'rule', '10', 'destination', 'address', '192.0.2.8']),
    ('set_local_route_rule_inbound_interface', (10, 'eth1'), 'set', ['policy', 'local-route', 'rule', '10', 'inbound-interface', 'eth1']),
    ('set_local_route_rule_set_table', (10, '100'), 'set', ['policy', 'local-route', 'rule', '10', 'set', 'table', '100']),
    ('set_local_route_rule_source', (10, '192.0.2.9'), 'set', ['policy', 'local-route', 'rule', '10', 'source', 'address', '192.0.2.9']),
    ('delete_local_route_rule_source_address', (10, '192.0.2.0/28'), 'delete', ['policy', 'local-route', 'rule', '10', 'source', 'address', '192.0.2.0/28']),
    ('delete_local_route_rule_source_node', (10,), 'delete', ['policy', 'local-route', 'rule', '10', 'source']),
    ('delete_local_route_rule_destination_address', (10, '192.0.2.0/28'), 'delete', ['policy', 'local-route', 'rule', '10', 'destination', 'address', '192.0.2.0/28']),
    ('delete_local_route_rule_destination_node', (10,), 'delete', ['policy', 'local-route', 'rule', '10', 'destination']),
    ('delete_local_route6_rule_source_address', (10, '2001:db8::/32'), 'delete', ['policy', 'local-route6', 'rule', '10', 'source', 'address', '2001:db8::/32']),
    ('delete_local_route6_rule_source_node', (10,), 'delete', ['policy', 'local-route6', 'rule', '10', 'source']),
    ('delete_local_route6_rule_destination_address', (10, '2001:db8::/32'), 'delete', ['policy', 'local-route6', 'rule', '10', 'destination', 'address', '2001:db8::/32']),
    ('delete_local_route6_rule_destination_node', (10,), 'delete', ['policy', 'local-route6', 'rule', '10', 'destination']),
]


@pytest.mark.parametrize("method, args, op, expected_path", COMMON_CASES)
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_local_route_match_paths(method, args, op, expected_path, version):
    _run(version, method, args, op, expected_path)


def test_every_local_route_op_has_a_golden_case():
    names = [case[0] for case in COMMON_CASES + VRF_CASES]
    assert len(names) == len(set(names))
    assert set(names) == dispatchable_ops(LocalRouteBatchBuilder(version="1.5"))


NOT_A_PROTOCOL = "is not a protocol name or a number from 1 to 255"
# One sentence for a table: it names the number range and the name.
NOT_A_TABLE = "table must be a number from 1 to 200, or main"
ADDRESS4 = "must be an IPv4 address, or an IPv4 prefix with no host bits set"
ADDRESS6 = "must be an IPv6 address, or an IPv6 prefix with no host bits set"

# op suffix, value, error. Refused by configure-mode set on both labs, unless noted.
REFUSED_BOTH_FAMILIES = [
    ("source_port", "0", "source port must be a number from 1 to 65535"),
    ("destination_port", "65536", "destination port must be a number from 1 to 65535"),
    ("fwmark", "0", "fwmark must be a number from 1 to 2147483647"),
    ("fwmark", "2147483648", "fwmark must be a number from 1 to 2147483647"),
    ("fwmark", "0x10", "fwmark must be a number from 1 to 2147483647"),
    ("fwmark", "\u0661", "fwmark must be a number from 1 to 2147483647"),
    # A leading zero passes set, but ``ip rule`` reads octal: fwmark 010 matches mark 8.
    ("fwmark", "010", "fwmark must be a number from 1 to 2147483647"),
    ("source_port", "010", "source port must be a number from 1 to 65535"),
    ("set_table", "010", NOT_A_TABLE),
    ("protocol", "06", f"protocol 06 {NOT_A_PROTOCOL}"),
    # Protocol 0 commits, and the rule then matches every protocol.
    ("protocol", "0", f"protocol 0 {NOT_A_PROTOCOL}"),
    ("protocol", "ip", f"protocol ip {NOT_A_PROTOCOL}"),
    ("protocol", "hopopt", f"protocol hopopt {NOT_A_PROTOCOL}"),
    ("protocol", "256", f"protocol 256 {NOT_A_PROTOCOL}"),
    ("protocol", "\u0666", f"protocol \u0666 {NOT_A_PROTOCOL}"),
    ("protocol", "", f"protocol  {NOT_A_PROTOCOL}"),
    ("protocol", "ethernet", f"protocol ethernet {NOT_A_PROTOCOL}"),
    # These commit, but ``ip rule`` refuses them and no rule is installed.
    ("protocol", "all", f"protocol all {NOT_A_PROTOCOL}"),
    ("protocol", "tcp_udp", f"protocol tcp_udp {NOT_A_PROTOCOL}"),
    ("protocol", "icmpv6", f"protocol icmpv6 {NOT_A_PROTOCOL}"),
    ("protocol", "!tcp", f"protocol !tcp {NOT_A_PROTOCOL}"),
    # ``set table`` has no validator; the val_help is 1-200 and main.
    ("set_table", "0", NOT_A_TABLE),
    ("set_table", "201", NOT_A_TABLE),
    ("set_table", "\u0666", NOT_A_TABLE),
    ("set_table", "foo", NOT_A_TABLE),
    ("set_table", "Main", NOT_A_TABLE),
    # A name with a space passes set; the commit fails.
    ("inbound_interface", "a b", "inbound-interface must not be empty or contain whitespace or control characters"),
    ("inbound_interface", "eth'0", "inbound-interface must not contain a quote character"),
]
REFUSED = [
    (f"set_local_route{family}_rule_{suffix}", value, error)
    for family in ("", "6")
    for suffix, value, error in REFUSED_BOTH_FAMILIES
] + [
    (f"set_local_route_rule_{side}", value, f"{side} {ADDRESS4}")
    for side in ("source", "destination")
    # The IPv4 leaf's ip-prefix validator lets an IPv6 prefix pass set.
    for value in ("10.0.0.1/8", "010.0.0.1", "10.0.0.0/08", "10.0.0.0/33", "256.0.0.1", "2001:db8::1", "2001:db8::/32", "10.0.0.0/")
] + [
    (f"set_local_route6_rule_{side}", value, f"{side} {ADDRESS6}")
    for side in ("source", "destination")
    for value in ("2001:db8::1/32", "fe80::1%eth0", "::ffff:1.2.3.4", "::ffff:1.2.3.0/120", "10.0.0.1", "10.0.0.0/8", ":::")
]


@pytest.mark.parametrize("method, value, error", REFUSED)
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_refused_value_queues_nothing(method, value, error, version):
    builder = LocalRouteBatchBuilder(version=version)
    with pytest.raises(ValueError, match=f"^{re.escape(error)}$"):
        getattr(builder, method)(10, value)
    assert builder.get_operations() == []


ACCEPTED = [
    *[("protocol", value) for value in ("1", "6", "255")],
    *[("protocol", value) for value in IP_PROTOCOLS if value not in ("ip", "hopopt")],
    *[("set_table", value) for value in ("main", "1", "200")],
    *[("fwmark", value) for value in ("1", "2147483647")],
    *[("source_port", value) for value in ("1", "65535")],
    *[("source", value) for value in ("10.0.0.1", "10.0.0.0/8", "0.0.0.0/0")],
]


@pytest.mark.parametrize("suffix, value", ACCEPTED)
def test_accepted_value_is_sent_as_given(suffix, value):
    builder = LocalRouteBatchBuilder(version="1.5")
    getattr(builder, f"set_local_route_rule_{suffix}")(10, value)
    assert builder.get_operations()[0]["path"][-1] == value


@pytest.mark.parametrize("value", ["2001:db8::1", "2001:DB8::/32", "::/0"])
def test_accepted_ipv6_address_is_sent_as_given(value):
    builder = LocalRouteBatchBuilder(version="1.5")
    builder.set_local_route6_rule_destination(10, value)
    assert builder.get_operations()[0]["path"][-1] == value
