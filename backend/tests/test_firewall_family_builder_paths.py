"""Golden paths of every firewall ipv4/ipv6 builder op."""

import inspect
import re

import pytest

from batch_dispatch import internal_builder_methods
from vyos_builders.firewall.family_batch_builder import FirewallFamilyBatchBuilder
from vyos_mappers.firewall.family import FirewallFamilyMapper

BOTH = ("1.4", "1.5")
V14 = ("1.4",)
V15 = ("1.5",)

# (op without set_rule_/delete_rule_, value, path below the rule on ipv4, versions).
# A value of None is a leaf without a value; the delete removes the leaf.
LEAVES = [
    ("action", "drop", "action", BOTH),
    ("description", "Web traffic", "description", BOTH),
    ("disable", None, "disable", BOTH),
    ("jump_target", "LAN_IN", "jump-target", BOTH),
    ("offload_target", "FT1", "offload-target", BOTH),
    ("queue", "0-3", "queue", BOTH),
    ("synproxy_tcp_mss", "1460", "synproxy tcp mss", BOTH),
    ("synproxy_tcp_window_scale", "7", "synproxy tcp window-scale", BOTH),
    ("last_used", None, "last-used", V15),
    ("log", None, "log", BOTH),
    ("log_options_group", "1", "log-options group", BOTH),
    ("log_options_queue_threshold", "10", "log-options queue-threshold", BOTH),
    ("log_options_snapshot_length", "9000", "log-options snapshot-length", BOTH),
    ("log_options_level", "info", "log-options level", BOTH),
    *(
        (f"{side}_{op}", value, f"{side} {path}", versions)
        for side in ("source", "destination")
        for op, value, path, versions in (
            ("address", "!10.0.0.0/24", "address", BOTH),
            ("address_mask", "0.0.0.255", "address-mask", BOTH),
            ("fqdn", "a.example", "fqdn", BOTH),
            ("mac_address", "!00:11:22:33:44:55", "mac-address", BOTH),
            ("mac_address_mask", "ff:ff:ff:00:00:00", "mac-address-mask", V15),
            ("port", "!80,443,8000-8080,ssh", "port", BOTH),
            ("geoip_inverse", None, "geoip inverse-match", BOTH),
            ("group_address", "!SERVERS", "group address-group", BOTH),
            ("group_dynamic_address", "SEEN", "group dynamic-address-group", BOTH),
            ("group_domain", "DOMAINS", "group domain-group", BOTH),
            ("group_mac", "MACS", "group mac-group", BOTH),
            ("group_network", "NETS", "group network-group", BOTH),
            ("group_port", "WEB", "group port-group", BOTH),
            ("group_remote", "LIST", "group remote-group", V15),
        )
    ),
    ("inbound_interface_name", "!eth*", "inbound-interface name", BOTH),
    ("inbound_interface_group", "LAN", "inbound-interface group", BOTH),
    ("outbound_interface_name", "eth0", "outbound-interface name", BOTH),
    ("outbound_interface_group", "!LAN", "outbound-interface group", BOTH),
    ("protocol", "!tcp", "protocol", BOTH),
    ("tcp_mss", "500-1460", "tcp mss", BOTH),
    ("icmp_code", "0", "icmp code", BOTH),
    ("icmp_type", "8", "icmp type", BOTH),
    ("icmp_type_name", "echo-request", "icmp type-name", BOTH),
    ("ttl_eq", "64", "ttl eq", BOTH),
    ("ttl_gt", "0", "ttl gt", BOTH),
    ("ttl_lt", "255", "ttl lt", BOTH),
    ("gre_key", "5", "gre key", V15),
    ("gre_version", "gre", "gre version", V15),
    ("gre_inner_proto", "0x0800", "gre inner-proto", V15),
    ("gre_flags_checksum", None, "gre flags checksum", V15),
    ("gre_flags_key", None, "gre flags key", V15),
    ("gre_flags_sequence", None, "gre flags sequence", V15),
    ("connection_status_nat", "source", "connection-status nat", BOTH),
    ("fragment_match_frag", None, "fragment match-frag", BOTH),
    ("fragment_match_non_frag", None, "fragment match-non-frag", BOTH),
    ("mark", "!1-5", "mark", BOTH),
    ("packet_type", "host", "packet-type", BOTH),
    ("ipsec_match_ipsec", None, "ipsec match-ipsec", V14),
    ("ipsec_match_none", None, "ipsec match-none", V14),
    ("ipsec_match_ipsec_in", None, "ipsec match-ipsec-in", V15),
    ("ipsec_match_none_in", None, "ipsec match-none-in", V15),
    ("ipsec_match_ipsec_out", None, "ipsec match-ipsec-out", V15),
    ("ipsec_match_none_out", None, "ipsec match-none-out", V15),
    ("fib_match_route_type", "!local", "fib match route-type", V15),
    ("limit_rate", "5/minute", "limit rate", BOTH),
    ("limit_burst", "5", "limit burst", BOTH),
    ("recent_count", "3", "recent count", BOTH),
    ("recent_time", "minute", "recent time", BOTH),
    ("time_startdate", "2026-01-31", "time startdate", BOTH),
    ("time_stopdate", "2026-02-28", "time stopdate", BOTH),
    ("time_starttime", "08:30", "time starttime", BOTH),
    ("time_stoptime", "17:30:15", "time stoptime", BOTH),
    ("time_weekdays", "Monday,Sunday", "time weekdays", BOTH),
    ("set_connection_mark", "0", "set connection-mark", V15),
    ("set_dscp", "10", "set dscp", V15),
    ("set_mark", "1", "set mark", V15),
    ("set_tcp_mss", "1400", "set tcp-mss", V15),
    ("set_ttl", "64", "set ttl", V15),
    ("add_address_to_group_src_group", "SEEN", "add-address-to-group source-address address-group", BOTH),
    ("add_address_to_group_src_timeout", "30m", "add-address-to-group source-address timeout", BOTH),
    ("add_address_to_group_dst_group", "SEEN", "add-address-to-group destination-address address-group", BOTH),
    ("add_address_to_group_dst_timeout", "1h", "add-address-to-group destination-address timeout", BOTH),
]

# `multi:` leaves: the delete takes the value too.
MULTI = [
    ("queue_options", "bypass", "queue-options", BOTH),
    ("source_geoip_country", "us", "source geoip country-code", BOTH),
    ("destination_geoip_country", "de", "destination geoip country-code", BOTH),
    ("source_geoip_asn", "13335", "source geoip asn", V15),
    ("destination_geoip_asn", "4294967294", "destination geoip asn", V15),
    ("connection_mark", "0", "connection-mark", BOTH),
    ("conntrack_helper", "sip", "conntrack-helper", BOTH),
    ("dscp", "1-5", "dscp", BOTH),
    ("dscp_exclude", "63", "dscp-exclude", BOTH),
    ("packet_length", "64-128", "packet-length", BOTH),
    ("packet_length_exclude", "65535", "packet-length-exclude", BOTH),
    ("fib_lookup", "source-address", "fib lookup", V15),
]

# Deletes of a whole node: a rule with an empty one does not commit on 1.5.
CONTAINERS = [
    ("synproxy", "synproxy", BOTH),
    ("log_options", "log-options", BOTH),
    ("source", "source", BOTH),
    ("source_geoip", "source geoip", BOTH),
    ("source_group", "source group", BOTH),
    ("destination", "destination", BOTH),
    ("destination_geoip", "destination geoip", BOTH),
    ("destination_group", "destination group", BOTH),
    ("inbound_interface", "inbound-interface", BOTH),
    ("outbound_interface", "outbound-interface", BOTH),
    ("tcp", "tcp", BOTH),
    ("tcp_flags", "tcp flags", BOTH),
    ("icmp", "icmp", BOTH),
    ("ttl", "ttl", BOTH),
    ("gre", "gre", V15),
    ("gre_flags", "gre flags", V15),
    ("connection_status", "connection-status", BOTH),
    ("fragment", "fragment", BOTH),
    ("ipsec", "ipsec", BOTH),
    ("fib", "fib", V15),
    ("limit", "limit", BOTH),
    ("recent", "recent", BOTH),
    ("time", "time", BOTH),
    ("set", "set", V15),
    ("add_address_to_group", "add-address-to-group", BOTH),
    ("add_address_to_group_src", "add-address-to-group source-address", BOTH),
    ("add_address_to_group_dst", "add-address-to-group destination-address", BOTH),
]

# Ops that are not a plain leaf: (method, value, path below the rule, versions).
SPECIAL = [
    ("set_rule_tcp_flags", "syn", ["tcp", "flags", "syn"], BOTH),
    ("set_rule_tcp_flags", "not ack", ["tcp", "flags", "not", "ack"], BOTH),
    *(
        (f"set_rule_gre_flags_{flag}_unset", None, ["gre", "flags", flag, "unset"], V15)
        for flag in ("checksum", "key", "sequence")
    ),
    *(
        (f"{action}_rule_state_{state}", None, ["state", state], BOTH)
        for action in ("set", "delete")
        for state in ("established", "new", "related", "invalid")
    ),
]

RULE_CASES = [
    *((f"set_rule_{op}", value, [*path.split(" "), *([] if value is None else [value])], versions)
      for op, value, path, versions in LEAVES + MULTI),
    *((f"delete_rule_{op}", None, path.split(" "), versions) for op, _, path, versions in LEAVES),
    *((f"delete_rule_{op}", value, [*path.split(" "), value], versions) for op, value, path, versions in MULTI),
    *((f"delete_rule_{op}", None, path.split(" "), versions) for op, path, versions in CONTAINERS),
    *SPECIAL,
]

# (method, args after the chain, path below the chain, versions of the forward chain).
CHAIN_CASES = [
    ("rule", (10,), ["rule", "10"]),
    ("default_action", ("drop",), ["default-action", "drop"]),
    ("description", ("Text",), ["description", "Text"]),
    ("default_log", (), ["default-log"]),
    ("default_jump_target", ("LAN_IN",), ["default-jump-target", "LAN_IN"]),
]

_V6_VALUES = {
    "!10.0.0.0/24": "!2001:db8::/32",
    "0.0.0.255": "::ffff",
}


def _for_family(family, value, path):
    if family == "ipv4":
        return value, path
    leaf = {"icmp": "icmpv6", "ttl": "hop-limit"}
    value = _V6_VALUES.get(value, value)
    return value, [leaf.get(part, _V6_VALUES.get(part, part)) for part in path]


def _run(builder, method, args):
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    builder.clear()
    return [(op["op"], op["path"]) for op in operations]


@pytest.mark.parametrize("family", ["ipv4", "ipv6"])
@pytest.mark.parametrize("version", BOTH)
@pytest.mark.parametrize("method, value, path, versions", RULE_CASES)
def test_rule_op_path(family, version, method, value, path, versions):
    value, path = _for_family(family, value, path)
    builder = FirewallFamilyBatchBuilder(version, family)
    args = [] if value is None else [value]
    if version not in versions:
        with pytest.raises(ValueError, match="on this device"):
            getattr(builder, method)("LAN", 10, *args, True)
        assert builder.is_empty()
        return
    op = method.split("_")[0]
    rule = ["firewall", family, "name", "LAN", "rule", "10"]
    assert _run(builder, method, ["LAN", 10, *args, True]) == [(op, rule + path)]


@pytest.mark.parametrize("family", ["ipv4", "ipv6"])
@pytest.mark.parametrize("version", BOTH)
def test_chain_op_paths(family, version):
    builder = FirewallFamilyBatchBuilder(version, family)
    named = ["firewall", family, "name", "LAN"]
    base = ["firewall", family, "forward", "filter"]
    assert _run(builder, "set_custom_chain", ["LAN"]) == [("set", named)]
    assert _run(builder, "delete_custom_chain", ["LAN"]) == [("delete", named)]
    for node, args, path in CHAIN_CASES:
        deleted = path if node == "rule" else path[:1]
        delete_args = args if node == "rule" else ()
        assert _run(builder, f"set_custom_chain_{node}", ["LAN", *args]) == [("set", named + path)]
        assert _run(builder, f"delete_custom_chain_{node}", ["LAN", *delete_args]) == [("delete", named + deleted)]
        if node == "default_jump_target":
            continue
        assert _run(builder, f"set_base_chain_{node}", ["forward", *args]) == [("set", base + path)]
        assert _run(builder, f"delete_base_chain_{node}", ["forward", *delete_args]) == [("delete", base + deleted)]


@pytest.mark.parametrize("family", ["ipv4", "ipv6"])
def test_v1_5_base_chain_ops(family):
    new, old = FirewallFamilyBatchBuilder("1.5", family), FirewallFamilyBatchBuilder("1.4", family)
    raw = ["firewall", family, "prerouting", "raw"]
    assert _run(new, "set_base_chain_default_jump_target", ["prerouting_raw", "LAN"]) == [
        ("set", raw + ["default-jump-target", "LAN"])
    ]
    assert _run(new, "delete_base_chain_default_jump_target", ["prerouting_raw"]) == [
        ("delete", raw + ["default-jump-target"])
    ]
    assert _run(new, "set_base_chain_rule", ["output_raw", 5]) == [
        ("set", ["firewall", family, "output", "raw", "rule", "5"])
    ]
    for op in ("set", "delete"):
        assert _run(new, f"{op}_base_chain_disable_conntrack", ["output"]) == [
            (op, ["firewall", family, "output", "filter", "disable-conntrack"])
        ]
        with pytest.raises(ValueError, match="disable-conntrack is not supported on this device$"):
            getattr(old, f"{op}_base_chain_disable_conntrack")("output")
        with pytest.raises(ValueError, match="chain forward default-jump-target is not supported on this device$"):
            getattr(new, f"{op}_base_chain_default_jump_target")("forward", *(["LAN"] if op == "set" else []))
        with pytest.raises(ValueError, match="chain prerouting_raw default-log is not supported on this device$"):
            getattr(new, f"{op}_base_chain_default_log")("prerouting_raw")
    with pytest.raises(ValueError, match="base chain .+ is not supported on this device$"):
        old.set_base_chain_rule("prerouting_raw", 5)
    assert old.is_empty() and new.is_empty()


def test_every_batch_op_has_a_golden_row():
    builder = FirewallFamilyBatchBuilder("1.5", "ipv4")
    internal = internal_builder_methods(builder)
    ops = {
        name for name, _ in inspect.getmembers(builder, callable) if not name.startswith("_") and name not in internal
    }
    chain_ops = {
        f"{op}_{kind}_chain_{node}"
        for op in ("set", "delete")
        for kind in ("base", "custom")
        for node, _, _ in CHAIN_CASES
    }
    chain_ops |= {"set_custom_chain", "delete_custom_chain"}
    chain_ops |= {"set_base_chain_disable_conntrack", "delete_base_chain_disable_conntrack"}
    assert ops == {case[0] for case in RULE_CASES} | chain_ops


@pytest.mark.parametrize("version", BOTH)
@pytest.mark.parametrize("family", ["ipv4", "ipv6"])
def test_every_rule_node_has_a_set_or_is_a_parent(version, family):
    """A lab leaf without an op cannot be reached from the screen."""
    builder = FirewallFamilyBatchBuilder(version, family)
    reached = set()
    for method, value, _, versions in RULE_CASES:
        if version not in versions or not method.startswith("set_"):
            continue
        value, _ = _for_family(family, value, [])
        (_, path), = _run(builder, method, ["LAN", 10, *([] if value is None else [value]), True])
        tail = path[6:]
        reached |= {" ".join(tail[:size]) for size in range(1, len(tail) + 1)}
    assert builder._m().rule_nodes("name") <= reached


REFUSED = [
    ("set_rule_source_address", ["10.0.0.1/24", "10.0.0.9-10.0.0.1", "010.0.0.1", "10.0.0.1,10.0.0.2", "!", "::1", "x"]),
    ("set_rule_source_address_mask", ["!0.0.0.255", "255.255.0.0/16", ""]),
    ("set_rule_source_fqdn", ["!a.example", "*.example", "a_b.example"]),
    ("set_rule_source_mac_address", ["00-11-22-33-44-55", "!"]),
    ("set_rule_source_mac_address_mask", ["!ff:ff:ff:00:00:00"]),
    ("set_rule_source_port", ["0", "90-80", "80, 443", "70000", "80,!443", "80,", ""]),
    ("set_rule_source_geoip_country", ["US", "zz", "!us"]),
    ("set_rule_source_geoip_asn", ["0", "4294967295"]),
    ("set_rule_source_group_address", ["", "!", "a b", "it's"]),
    ("set_rule_add_address_to_group_src_group", ["!SEEN", ""]),
    ("set_rule_add_address_to_group_src_timeout", ["60", "0s", "5w", "1d2h", "", "s", "05m", "100000000s", "100000000m", "5124096h", "213504d"]),
    ("set_rule_inbound_interface_name", ["", "!", "eth 0"]),
    ("set_rule_protocol", ["TCP", "!6", "256", "ethernet", "", "ipv6-icmp", "!all"]),
    ("set_rule_tcp_flags", ["", "not", "syn ack", "not not", "bogus", "not bogus", "not not syn"]),
    ("set_rule_tcp_mss", ["0", "16385", "1460-500", "!5"]),
    ("set_rule_icmp_code", ["256", "007", "-1"]),
    ("set_rule_icmp_type_name", ["nd-redirect", ""]),
    ("set_rule_gre_inner_proto", ["65536", "0xfffff", "bogus"]),
    ("set_rule_connection_mark", ["2147483648", "1-2", "!5"]),
    ("set_rule_mark", ["2147483648", "5-1", "!!1"]),
    ("set_rule_dscp", ["64", "!5", "2-1", "1-2-3"]),
    ("set_rule_packet_length", ["0", "65536", "9-5"]),
    ("set_rule_queue", ["65536", "3-0"]),
    ("set_rule_queue_options", ["fanout,bypass", ""]),
    ("set_rule_recent_count", ["0", "256"]),
    ("set_rule_recent_time", ["day"]),
    ("set_rule_limit_rate", ["0/second", "5", "5/week", "5/MINUTE", "1.5/second", "05/minute"]),
    ("set_rule_log_options_snapshot_length", ["9001"]),
    ("set_rule_synproxy_tcp_mss", ["500"]),
    ("set_rule_synproxy_tcp_window_scale", ["0", "15"]),
    ("set_rule_set_mark", ["0"]),
    ("set_rule_set_tcp_mss", ["499", "1461"]),
    ("set_rule_time_startdate", ["2026-02-30", "26-01-01", "2026-1-1"]),
    ("set_rule_time_starttime", ["25:00", "10", "10:60", "9:00"]),
    ("set_rule_time_weekdays", ["Mon", "monday", "7", "Monday, Sunday", "!Monday", "!Monday,Sunday", ""]),
    ("set_rule_fib_match_route_type", ["bogus", "!"]),
    ("set_rule_action", ["bogus", "notrack"]),
    ("set_rule_jump_target", ["a b", "-x", ""]),
    ("set_rule_description", ["a'b", 'a"b', "a\nb", "x" * 256]),
]


@pytest.mark.parametrize("method, value", [(method, value) for method, values in REFUSED for value in values])
def test_a_value_the_device_refuses_raises(method, value):
    builder = FirewallFamilyBatchBuilder("1.5", "ipv4")
    with pytest.raises(ValueError):
        getattr(builder, method)("forward", 10, value, False)
    assert builder.is_empty()


# One sentence for the flag and for the word before it: the leaf takes a flag, or ``not`` and a flag.
TCP_FLAG = "tcp flag must be one of: syn, ack, fin, rst, psh, urg, ecn, cwr, or 'not' and one of them"


@pytest.mark.parametrize(
    "value", ["", "bogus", "not", "not bogus", "not not", "syn ack", "not not syn", " syn", "NOT syn", "not  syn", "SYN"]
)
def test_a_tcp_flag_outside_the_lab_list_is_refused(value):
    builder = FirewallFamilyBatchBuilder("1.5", "ipv4")
    with pytest.raises(ValueError) as refusal:
        builder.set_rule_tcp_flags("forward", 10, value, False)
    assert str(refusal.value) == TCP_FLAG
    assert refusal.value.__suppress_context__
    assert builder.is_empty()


@pytest.mark.parametrize("make", [FirewallFamilyBatchBuilder, FirewallFamilyMapper])
def test_a_family_outside_the_lab_list_is_refused(make):
    with pytest.raises(ValueError, match="^firewall family must be one of: ipv4, ipv6$"):
        make("1.5", "ipv5")
    assert make("1.5", "ipv6").family == "ipv6"


@pytest.mark.parametrize("make", [FirewallFamilyBatchBuilder, FirewallFamilyMapper])
def test_a_family_left_out_is_refused(make):
    with pytest.raises(TypeError, match="family"):
        make("1.5")


def test_the_builder_reads_the_mapper_s_family_list(monkeypatch):
    from vyos_builders.firewall import family_batch_builder
    from vyos_mappers.firewall import family

    assert family_batch_builder.FAMILIES is family.FAMILIES == ("ipv4", "ipv6")
    monkeypatch.setattr(family_batch_builder, "FAMILIES", ("ipv4",))
    with pytest.raises(ValueError, match="^firewall family must be one of: ipv4$"):
        FirewallFamilyBatchBuilder("1.5", "ipv6")


@pytest.mark.parametrize("value, taken", [
    ("2001:db8::1/64", True),
    ("!2001:db8::1-2001:db8::9", True),
    ("2001:db8::/064", False),
    ("2001:db8::/129", False),
    ("::ffff:1.2.3.4", False),
    ("fe80::1%eth0", False),
    ("10.0.0.1", False),
])
def test_ipv6_addresses(value, taken):
    builder = FirewallFamilyBatchBuilder("1.5", "ipv6")
    if taken:
        builder.set_rule_source_address("forward", 10, value)
        assert builder.get_operations()[0]["path"][-2:] == ["address", value]
        return
    with pytest.raises(ValueError):
        builder.set_rule_source_address("forward", 10, value)


@pytest.mark.parametrize("number", [0, 1000000])
def test_a_rule_number_out_of_range_raises(number):
    builder = FirewallFamilyBatchBuilder("1.5", "ipv4")
    for call in (
        lambda: builder.set_base_chain_rule("forward", number),
        lambda: builder.set_rule_log("LAN", number, True),
        lambda: builder.restore_rule("forward", False, number, {}),
        lambda: builder.delete_base_chain_rule("forward", number),
        lambda: builder.delete_custom_chain_rule("LAN", number),
        lambda: builder.delete_rule_log("LAN", number, True),
    ):
        with pytest.raises(ValueError, match="rule number"):
            call()
    assert builder.is_empty()


@pytest.mark.parametrize("name", ["a b", "-x", "a+b", "", "x'"])
def test_a_chain_name_the_device_refuses_raises(name):
    builder = FirewallFamilyBatchBuilder("1.5", "ipv4")
    for call in (
        lambda: builder.set_custom_chain(name),
        lambda: builder.set_rule_log(name, 10, True),
        lambda: builder.set_custom_chain_default_jump_target("LAN", name),
    ):
        with pytest.raises(ValueError, match="not a valid firewall chain name"):
            call()
    assert builder.is_empty()


@pytest.mark.parametrize("chain, action, taken", [
    ("forward", "offload", True),
    ("input", "offload", False),
    ("input", "synproxy", True),
    ("output", "synproxy", False),
    ("output_raw", "notrack", True),
    ("output_raw", "jump", False),
    ("prerouting_raw", "jump", True),
    ("prerouting_raw", "synproxy", False),
])
def test_actions_follow_the_chain(chain, action, taken):
    builder = FirewallFamilyBatchBuilder("1.5", "ipv4")
    if taken:
        builder.set_rule_action(chain, 10, action)
        assert builder.get_operations()[0]["path"][-2:] == ["action", action]
        return
    with pytest.raises(ValueError, match="action must be one of"):
        builder.set_rule_action(chain, 10, action)


def test_default_actions_follow_the_chain():
    builder = FirewallFamilyBatchBuilder("1.5", "ipv4")
    builder.set_custom_chain_default_action("LAN", "return")
    with pytest.raises(ValueError, match="default-action must be one of: accept, drop"):
        builder.set_base_chain_default_action("forward", "return")


def _value_deletes():
    """Every op that deletes one value of a multi leaf."""
    return sorted(
        name for name, method in inspect.getmembers(FirewallFamilyBatchBuilder, inspect.isfunction)
        if name.startswith("delete_rule_") and "value" in inspect.signature(method).parameters
    )


def test_value_deletes_are_found():
    assert "delete_rule_dscp" in _value_deletes() and len(_value_deletes()) == 12


@pytest.mark.parametrize("op", _value_deletes())
@pytest.mark.parametrize("value", ["a b", "x'", "x\n", ""])
def test_a_deleted_value_is_one_cli_word(op, value):
    builder = FirewallFamilyBatchBuilder("1.5", "ipv4")
    with pytest.raises(ValueError, match="must not"):
        getattr(builder, op)("LAN", 10, value, True)
    assert builder.is_empty()


@pytest.mark.parametrize("op", _value_deletes())
def test_a_stored_value_the_set_check_refuses_can_be_deleted(op):
    builder = FirewallFamilyBatchBuilder("1.5", "ipv4")
    getattr(builder, op)("LAN", 10, "010", True)
    assert builder.get_operations()[0]["path"][-1] == "010"


@pytest.mark.parametrize("op, value, text", [
    ("set_rule_source_port", "90-80", "a range whose first number is not above the last"),
    ("set_rule_source_port", "70000", "a port from 1 to 65535, a port range or a service name"),
    ("set_rule_limit_rate", "0/second", "a number from 1 to 4294967295, a slash and one of: second, minute, hour, day"),
    ("set_rule_add_address_to_group_src_timeout", "213504d", "timeout in d must be a number from 1 to 213503"),
    ("set_rule_add_address_to_group_src_timeout", "5w", "timeout must be a number and one of the units s, m, h, d, such as 30m"),
    ("set_rule_add_address_to_group_src_timeout", "", "timeout must be a number and one of the units s, m, h, d, such as 30m"),
    ("set_rule_add_address_to_group_src_timeout", "30", "timeout must be a number and one of the units s, m, h, d, such as 30m"),
    # A name or a number: either refusal names both forms.
    ("set_rule_protocol", "foo", "protocol must be a number from 0 to 255, or a name with an optional '!', one of: all, "),
    ("set_rule_protocol", "300", "protocol must be a number from 0 to 255, or a name with an optional '!', one of: all, "),
    ("set_rule_protocol", "!300", "protocol must be a number from 0 to 255, or a name with an optional '!', one of: all, "),
    ("set_rule_gre_inner_proto", "foo", "gre inner-proto must be a number from 0 to 65535, 0x and one to four hex digits, or one of: ip, "),
    ("set_rule_gre_inner_proto", "99999", "gre inner-proto must be a number from 0 to 65535, 0x and one to four hex digits, or one of: ip, "),
    ("set_rule_gre_inner_proto", "0xfffff", "gre inner-proto must be a number from 0 to 65535, 0x and one to four hex digits, or one of: ip, "),
])
def test_a_refusal_says_what_the_leaf_takes(op, value, text):
    with pytest.raises(ValueError, match=re.escape(text)):
        getattr(FirewallFamilyBatchBuilder("1.5", "ipv4"), op)("LAN", 10, value, True)


@pytest.mark.parametrize("value", ["1s", "99999999s", "99999999m", "5124095h", "213503d"])
def test_the_longest_timeouts_the_labs_commit_pass(value):
    builder = FirewallFamilyBatchBuilder("1.4", "ipv4")
    builder.set_rule_add_address_to_group_src_timeout("LAN", 10, value, True)
    assert builder.get_operations()[0]["path"][-1] == value
