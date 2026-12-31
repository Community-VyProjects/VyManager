"""Golden paths for every NHRP builder op, per version.

Paths follow the lab templates (VyOS 1.4.3 and a 1.5 rolling build). Both labs
have the pass phrase, hold time and static map under different names, so those
ops have a row per version. A version-only op has rows only for its version;
the other version raises ``ValueError`` from the mapper allowlist.
"""

import inspect
import re

import pytest

from tests.value_check_rows import check_padded_leaf_is_refused, number_refusal
from vyos_builders.nhrp import NhrpBatchBuilder
from vyos_mappers.nhrp.nhrp import (
    DYNAMIC_MAP_NODE,
    MAP_CISCO_NODE,
    MAP_REGISTER_NODE,
    MTU_NODE,
    NETWORK_ID_NODE,
    NHS_NODE,
    NON_CACHING_NODE,
    REGISTRATION_NO_UNIQUE_NODE,
    SHORTCUT_DESTINATION_NODE,
    SHORTCUT_TARGET_NODE,
)

ROOT = ["protocols", "nhrp"]
TUN = ROOT + ["tunnel", "tun0"]
MAP14 = TUN + ["map", "10.0.0.1"]
MAP15 = TUN + ["map", "tunnel-ip", "10.0.0.1"]
DMAP = TUN + ["dynamic-map", "10.1.0.0/24"]
TARGET = TUN + ["shortcut-target", "10.2.0.0/24"]
NHS = TUN + ["nhs", "tunnel-ip", "10.0.0.3"]

ROLLING = "2026.09.23-0027-rolling"

# Same path on both labs.
COMMON_CASES = [
    ("delete_nhrp", (), "delete", ROOT),
    ("set_tunnel", ("tun0",), "set", TUN),
    ("delete_tunnel", ("tun0",), "delete", TUN),
    ("delete_all_maps", ("tun0",), "delete", TUN + ["map"]),
    ("set_multicast", ("tun0", "dynamic"), "set", TUN + ["multicast", "dynamic"]),
    ("delete_multicast", ("tun0", "dynamic"), "delete", TUN + ["multicast", "dynamic"]),
    ("delete_all_multicast", ("tun0",), "delete", TUN + ["multicast"]),
    ("set_redirect", ("tun0",), "set", TUN + ["redirect"]),
    ("delete_redirect", ("tun0",), "delete", TUN + ["redirect"]),
    ("set_shortcut", ("tun0",), "set", TUN + ["shortcut"]),
    ("delete_shortcut", ("tun0",), "delete", TUN + ["shortcut"]),
]

# Ops both labs have, under the 1.4 names.
V14_NAMED_CASES = [
    ("set_authentication", ("tun0", "s3cr,t"), "set", TUN + ["cisco-authentication", "s3cr,t"]),
    ("delete_authentication", ("tun0",), "delete", TUN + ["cisco-authentication"]),
    ("set_holding_time", ("tun0", "600"), "set", TUN + ["holding-time", "600"]),
    ("delete_holding_time", ("tun0",), "delete", TUN + ["holding-time"]),
    ("set_map", ("tun0", "10.0.0.1"), "set", MAP14),
    ("delete_map", ("tun0", "10.0.0.1"), "delete", MAP14),
    ("set_map_nbma", ("tun0", "10.0.0.1", "192.0.2.1"), "set", MAP14 + ["nbma-address", "192.0.2.1"]),
    ("delete_map_nbma", ("tun0", "10.0.0.1"), "delete", MAP14 + ["nbma-address"]),
    ("set_multicast", ("tun0", "nhs"), "set", TUN + ["multicast", "nhs"]),
]

# The same ops under the 1.5 names.
V15_NAMED_CASES = [
    ("set_authentication", ("tun0", "s3cr,t"), "set", TUN + ["authentication", "s3cr,t"]),
    ("delete_authentication", ("tun0",), "delete", TUN + ["authentication"]),
    ("set_holding_time", ("tun0", "600"), "set", TUN + ["holdtime", "600"]),
    ("delete_holding_time", ("tun0",), "delete", TUN + ["holdtime"]),
    ("set_map", ("tun0", "10.0.0.1"), "set", MAP15),
    ("delete_map", ("tun0", "10.0.0.1"), "delete", MAP15),
    ("set_map_nbma", ("tun0", "10.0.0.1", "192.0.2.1"), "set", MAP15 + ["nbma", "192.0.2.1"]),
    ("set_map_nbma", ("tun0", "10.0.0.1", "local"), "set", MAP15 + ["nbma", "local"]),
    ("delete_map_nbma", ("tun0", "10.0.0.1"), "delete", MAP15 + ["nbma"]),
    ("set_multicast", ("tun0", "192.0.2.9"), "set", TUN + ["multicast", "192.0.2.9"]),
    ("delete_multicast", ("tun0", "192.0.2.9"), "delete", TUN + ["multicast", "192.0.2.9"]),
]

# 1.4-only nodes: (node, method, args, op, path).
V14_ONLY_CASES = [
    (MAP_CISCO_NODE, "set_map_cisco", ("tun0", "10.0.0.1"), "set", MAP14 + ["cisco"]),
    (MAP_CISCO_NODE, "delete_map_cisco", ("tun0", "10.0.0.1"), "delete", MAP14 + ["cisco"]),
    (MAP_REGISTER_NODE, "set_map_register", ("tun0", "10.0.0.1"), "set", MAP14 + ["register"]),
    (MAP_REGISTER_NODE, "delete_map_register", ("tun0", "10.0.0.1"), "delete", MAP14 + ["register"]),
    (DYNAMIC_MAP_NODE, "set_dynamic_map", ("tun0", "10.1.0.0/24"), "set", DMAP),
    (DYNAMIC_MAP_NODE, "delete_dynamic_map", ("tun0", "10.1.0.0/24"), "delete", DMAP),
    (
        DYNAMIC_MAP_NODE, "set_dynamic_map_nbma_domain", ("tun0", "10.1.0.0/24", "hub.example.com"),
        "set", DMAP + ["nbma-domain-name", "hub.example.com"],
    ),
    (
        DYNAMIC_MAP_NODE, "delete_dynamic_map_nbma_domain", ("tun0", "10.1.0.0/24"),
        "delete", DMAP + ["nbma-domain-name"],
    ),
    (NON_CACHING_NODE, "set_non_caching", ("tun0",), "set", TUN + ["non-caching"]),
    (NON_CACHING_NODE, "delete_non_caching", ("tun0",), "delete", TUN + ["non-caching"]),
    (SHORTCUT_DESTINATION_NODE, "set_shortcut_destination", ("tun0",), "set", TUN + ["shortcut-destination"]),
    (SHORTCUT_DESTINATION_NODE, "delete_shortcut_destination", ("tun0",), "delete", TUN + ["shortcut-destination"]),
    (SHORTCUT_TARGET_NODE, "set_shortcut_target", ("tun0", "10.2.0.0/24"), "set", TARGET),
    (SHORTCUT_TARGET_NODE, "delete_shortcut_target", ("tun0", "10.2.0.0/24"), "delete", TARGET),
    (
        SHORTCUT_TARGET_NODE, "set_shortcut_target_holding_time", ("tun0", "10.2.0.0/24", "300"),
        "set", TARGET + ["holding-time", "300"],
    ),
    (
        SHORTCUT_TARGET_NODE, "delete_shortcut_target_holding_time", ("tun0", "10.2.0.0/24"),
        "delete", TARGET + ["holding-time"],
    ),
]

# 1.5-only nodes: (node, method, args, op, path).
V15_ONLY_CASES = [
    (NHS_NODE, "set_nhs", ("tun0", "10.0.0.3"), "set", NHS),
    (NHS_NODE, "set_nhs", ("tun0", "dynamic"), "set", TUN + ["nhs", "tunnel-ip", "dynamic"]),
    (NHS_NODE, "delete_nhs", ("tun0", "10.0.0.3"), "delete", NHS),
    (NHS_NODE, "set_nhs_nbma", ("tun0", "10.0.0.3", "192.0.2.3"), "set", NHS + ["nbma", "192.0.2.3"]),
    (NHS_NODE, "delete_nhs_nbma", ("tun0", "10.0.0.3", "192.0.2.3"), "delete", NHS + ["nbma", "192.0.2.3"]),
    (NHS_NODE, "delete_nhs_all_nbma", ("tun0", "10.0.0.3"), "delete", NHS + ["nbma"]),
    (NHS_NODE, "delete_all_nhs", ("tun0",), "delete", TUN + ["nhs"]),
    (MTU_NODE, "set_mtu", ("tun0", "1400"), "set", TUN + ["mtu", "1400"]),
    (MTU_NODE, "delete_mtu", ("tun0",), "delete", TUN + ["mtu"]),
    (NETWORK_ID_NODE, "set_network_id", ("tun0", "1"), "set", TUN + ["network-id", "1"]),
    (NETWORK_ID_NODE, "delete_network_id", ("tun0",), "delete", TUN + ["network-id"]),
    (
        REGISTRATION_NO_UNIQUE_NODE, "set_registration_no_unique", ("tun0",),
        "set", TUN + ["registration-no-unique"],
    ),
    (
        REGISTRATION_NO_UNIQUE_NODE, "delete_registration_no_unique", ("tun0",),
        "delete", TUN + ["registration-no-unique"],
    ),
]


def _ops(builder):
    return [(item["op"], item["path"]) for item in builder.get_operations()]


def _run(version, method, args):
    builder = NhrpBatchBuilder(version=version)
    getattr(builder, method)(*args)
    return _ops(builder)


@pytest.mark.parametrize("version", ["1.4", "1.4.3", "1.5", ROLLING])
@pytest.mark.parametrize("method, args, op, expected_path", COMMON_CASES)
def test_common_paths(version, method, args, op, expected_path):
    assert _run(version, method, args) == [(op, expected_path)]


@pytest.mark.parametrize("version", ["1.4", "1.4.3"])
@pytest.mark.parametrize("method, args, op, expected_path", V14_NAMED_CASES)
def test_v1_4_names(version, method, args, op, expected_path):
    assert _run(version, method, args) == [(op, expected_path)]


@pytest.mark.parametrize("version", ["1.5", ROLLING])
@pytest.mark.parametrize("method, args, op, expected_path", V15_NAMED_CASES)
def test_v1_5_names(version, method, args, op, expected_path):
    assert _run(version, method, args) == [(op, expected_path)]


@pytest.mark.parametrize("version", ["1.4", "1.4.3"])
@pytest.mark.parametrize("node, method, args, op, expected_path", V14_ONLY_CASES)
def test_v1_4_only_paths(version, node, method, args, op, expected_path):
    assert _run(version, method, args) == [(op, expected_path)]


@pytest.mark.parametrize("version", ["1.5", ROLLING])
@pytest.mark.parametrize("node, method, args, op, expected_path", V15_ONLY_CASES)
def test_v1_5_only_paths(version, node, method, args, op, expected_path):
    assert _run(version, method, args) == [(op, expected_path)]


@pytest.mark.parametrize("version", ["1.5", ROLLING])
@pytest.mark.parametrize("node, method, args, op, expected_path", V14_ONLY_CASES)
def test_v1_4_only_op_raises_on_1_5(version, node, method, args, op, expected_path):
    builder = NhrpBatchBuilder(version=version)
    with pytest.raises(ValueError, match=f"^nhrp {node} is not supported on this device$"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


@pytest.mark.parametrize("version", ["1.4", "1.4.3"])
@pytest.mark.parametrize("node, method, args, op, expected_path", V15_ONLY_CASES)
def test_v1_5_only_op_raises_on_1_4(version, node, method, args, op, expected_path):
    builder = NhrpBatchBuilder(version=version)
    with pytest.raises(ValueError, match=f"^nhrp {node} is not supported on this device$"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def test_every_builder_op_has_a_golden_row_per_version():
    ops = {
        name
        for name, _ in inspect.getmembers(NhrpBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    common = {case[0] for case in COMMON_CASES}
    v14 = common | {case[0] for case in V14_NAMED_CASES} | {case[1] for case in V14_ONLY_CASES}
    v15 = common | {case[0] for case in V15_NAMED_CASES} | {case[1] for case in V15_ONLY_CASES}
    assert v14 | v15 == ops
    # An op missing from one version's rows is gated there, never unlisted.
    assert ops - v14 == {case[1] for case in V15_ONLY_CASES}
    assert ops - v15 == {case[1] for case in V14_ONLY_CASES}


# ---------------------------------------------------------------------------
# Value checks (lab validators)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("tunnel", ["tun", "eth0", "tun0 ", "tun0\n", "xtun0", "tun0/1", "tun-1"])
@pytest.mark.parametrize("method, extra", [
    ("set_tunnel", ()),
    ("delete_tunnel", ()),
    ("set_redirect", ()),
    ("delete_authentication", ()),
    ("delete_map", ("10.0.0.1",)),
    ("delete_all_maps", ()),
    ("delete_all_multicast", ()),
])
def test_tunnel_name_follows_the_lab_regex(version, tunnel, method, extra):
    builder = NhrpBatchBuilder(version=version)
    with pytest.raises(ValueError, match="^Invalid tunnel name$"):
        getattr(builder, method)(tunnel, *extra)
    assert builder.get_operations() == []


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("secret", [
    "ninechars", "has space", "tab\tx", "new\nline", "a\rb", "a\fb", "a\vb", "",
    "äääää", "ääääääää", "\U0001F600" * 3, "\U0001F600" * 8, "1234567ä",
])
def test_pass_phrase_is_one_to_eight_bytes_without_ascii_whitespace(version, secret):
    """The lab validator counts UTF-8 bytes; both labs reject each of these at set."""
    builder = NhrpBatchBuilder(version=version)
    with pytest.raises(ValueError) as error:
        builder.set_authentication("tun0", secret)
    assert str(error.value) == "Pass phrase must be 1-8 bytes (8 ASCII characters) without whitespace"
    assert builder.get_operations() == []


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("secret", [
    "a", "12345678", "p@ss,w0r", "ääää", "\U0001F600" * 2, "a\u00a0b", "a\u3000b", "\u00a0", "***abcde",
])
def test_pass_phrase_accepted(version, secret):
    """1-8 UTF-8 bytes; a non-ASCII space is not in the lab's whitespace class."""
    assert _run(version, "set_authentication", ("tun0", secret))[0][1][-1] == secret


@pytest.mark.parametrize("value, message", [
    ("0", "Holding time must be a number from 1 to 65000"),
    ("65001", "Holding time must be a number from 1 to 65000"),
    ("ten", "Holding time must be a number from 1 to 65000"),
    ("-1", "Holding time must be a number from 1 to 65000"),
    ("٣", "Holding time must be a number from 1 to 65000"),
])
def test_1_5_hold_time_range(value, message):
    builder = NhrpBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match=f"^{message}$"):
        builder.set_holding_time("tun0", value)
    assert _run("1.5", "set_holding_time", ("tun0", "1")) == [("set", TUN + ["holdtime", "1"])]
    assert _run("1.5", "set_holding_time", ("tun0", "65000")) == [("set", TUN + ["holdtime", "65000"])]


def test_1_4_hold_time_has_no_lab_validator():
    assert _run("1.4", "set_holding_time", ("tun0", "70000")) == [("set", TUN + ["holding-time", "70000"])]


@pytest.mark.parametrize("value, message", [
    ("67", "MTU must be a number from 68 to 16000"),
    ("16001", "MTU must be a number from 68 to 16000"),
    ("big", "MTU must be a number from 68 to 16000"),
])
def test_mtu_range(value, message):
    with pytest.raises(ValueError, match=f"^{message}$"):
        NhrpBatchBuilder(version="1.5").set_mtu("tun0", value)
    assert _run("1.5", "set_mtu", ("tun0", "68")) == [("set", TUN + ["mtu", "68"])]
    assert _run("1.5", "set_mtu", ("tun0", "16000")) == [("set", TUN + ["mtu", "16000"])]


@pytest.mark.parametrize("value, message", [
    ("0", "Network ID must be a number from 1 to 4294967295"),
    ("4294967296", "Network ID must be a number from 1 to 4294967295"),
    ("abc", "Network ID must be a number from 1 to 4294967295"),
    ("-1", "Network ID must be a number from 1 to 4294967295"),
    ("1.5", "Network ID must be a number from 1 to 4294967295"),
    ("٣", "Network ID must be a number from 1 to 4294967295"),
])
def test_network_id_range(value, message):
    """The 1.5 commit rejects these; the template has no validator."""
    builder = NhrpBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match=f"^{message}$"):
        builder.set_network_id("tun0", value)
    assert builder.get_operations() == []


@pytest.mark.parametrize("value", ["1", "7", "4294967295"])
def test_network_id_accepted(value):
    assert _run("1.5", "set_network_id", ("tun0", value)) == [("set", TUN + ["network-id", value])]


@pytest.mark.parametrize("value", ["dynamic", "192.0.2.9", "2001:db8::9"])
def test_1_5_multicast_takes_dynamic_and_both_families(value):
    assert _run("1.5", "set_multicast", ("tun0", value)) == [("set", TUN + ["multicast", value])]


def test_1_5_multicast_is_multi():
    builder = NhrpBatchBuilder(version="1.5")
    builder.set_multicast("tun0", "dynamic").set_multicast("tun0", "192.0.2.9")
    assert _ops(builder) == [
        ("set", TUN + ["multicast", "dynamic"]),
        ("set", TUN + ["multicast", "192.0.2.9"]),
    ]


MULTICAST_1_5 = "multicast must be an IPv4 or IPv6 address or one of: dynamic"


@pytest.mark.parametrize("version, value", [
    ("1.4", "192.0.2.9"),
    ("1.4", "static"),
    ("1.4", ""),
    ("1.5", "nhs"),
    ("1.5", ""),
    ("1.5", "Dynamic"),
    ("1.5", "192.0.2.0/24"),
    ("1.5", "hub.example.com"),
    ("1.5", "fe80::1%eth0"),
    ("1.5", "::ffff:192.0.2.1"),
])
def test_multicast_value_follows_the_lab(version, value):
    builder = NhrpBatchBuilder(version=version)
    # 1.4 takes two keywords; 1.5 takes ``dynamic`` or an address, and one sentence names both forms
    # whatever the shape of the refused value.
    if version == "1.5":
        detail = MULTICAST_1_5
    else:
        detail = f"multicast {value} is not supported on this device"
    with pytest.raises(ValueError) as refusal:
        builder.set_multicast("tun0", value)
    assert str(refusal.value) == detail
    assert version != "1.5" or refusal.value.__suppress_context__
    assert builder.get_operations() == []


@pytest.mark.parametrize("version", ["1.5", ROLLING])
@pytest.mark.parametrize("value, set_rejects", [
    ("fe80::1%eth0", True),
    ("not-an-address", True),
    ("::ffff:192.0.2.1", True),
    ("2001:db8::1", False),
])
def test_multicast_delete_does_not_check_the_value(version, value, set_rejects):
    """The multi-value leaf's delete names a stored value, so it is sent unchecked."""
    assert _run(version, "delete_multicast", ("tun0", value)) == [
        ("delete", TUN + ["multicast", value]),
    ]
    builder = NhrpBatchBuilder(version=version)
    if set_rejects:
        with pytest.raises(ValueError, match=f"^{re.escape(MULTICAST_1_5)}$"):
            builder.set_multicast("tun0", value)
    else:
        builder.set_multicast("tun0", value)


@pytest.mark.parametrize("method, args, message", [
    ("set_map", ("tun0", "10.0.0.0/24"), "Map tunnel IP must be an IPv4 address"),
    ("set_map", ("tun0", "local"), "Map tunnel IP must be an IPv4 address"),
    ("set_map", ("tun0", "2001:db8::1"), "Map tunnel IP must be an IPv4 address"),
    ("set_map_nbma", ("tun0", "host", "192.0.2.1"), "Map tunnel IP must be an IPv4 address"),
    ("set_map_nbma", ("tun0", "2001:db8::1", "192.0.2.1"), "Map tunnel IP must be an IPv4 address"),
    ("set_map_nbma", ("tun0", "10.0.0.1", "dynamic"), "Map NBMA address must be an IPv4 address"),
    ("set_map_nbma", ("tun0", "10.0.0.1", "hub.example.com"), "Map NBMA address must be an IPv4 address"),
    ("set_map_nbma", ("tun0", "10.0.0.1", "2001:db8::2"), "Map NBMA address must be an IPv4 address"),
    ("set_nhs", ("tun0", "local"), "NHS tunnel IP must be an IPv4 address"),
    ("set_nhs", ("tun0", "2001:db8::3"), "NHS tunnel IP must be an IPv4 address"),
    ("set_nhs_nbma", ("tun0", "nope", "192.0.2.3"), "NHS tunnel IP must be an IPv4 address"),
    ("set_nhs_nbma", ("tun0", "2001:db8::3", "192.0.2.3"), "NHS tunnel IP must be an IPv4 address"),
    ("set_nhs_nbma", ("tun0", "dynamic", "dynamic"), "NHS NBMA address must be an IPv4 or IPv6 address"),
    ("set_nhs_nbma", ("tun0", "10.0.0.3", "192.0.2.0/24"), "NHS NBMA address must be an IPv4 or IPv6 address"),
])
def test_1_5_addresses_follow_the_lab_commit(method, args, message):
    builder = NhrpBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match=f"^{message}$"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def test_1_5_nhs_nbma_takes_both_families():
    """The only 1.5 address leaf beside multicast that commits IPv6."""
    assert _run("1.5", "set_nhs_nbma", ("tun0", "dynamic", "2001:db8::3")) == [
        ("set", TUN + ["nhs", "tunnel-ip", "dynamic", "nbma", "2001:db8::3"]),
    ]
    assert _run("1.5", "set_nhs_nbma", ("tun0", "10.0.0.3", "192.0.2.3")) == [
        ("set", NHS + ["nbma", "192.0.2.3"]),
    ]


def test_1_5_deletes_take_an_ipv6_entry_the_set_would_reject():
    assert _run("1.5", "delete_map", ("tun0", "2001:db8::1")) == [
        ("delete", TUN + ["map", "tunnel-ip", "2001:db8::1"]),
    ]
    assert _run("1.5", "delete_nhs", ("tun0", "2001:db8::3")) == [
        ("delete", TUN + ["nhs", "tunnel-ip", "2001:db8::3"]),
    ]


def test_1_4_map_tunnel_ip_takes_a_prefix_length():
    """The 1.4 lab commits `map 10.99.0.4` and `map 10.99.0.2/24`."""
    for tunnel_ip in ("10.99.0.4", "10.99.0.2/24"):
        assert _run("1.4", "set_map_nbma", ("tun0", tunnel_ip, "192.0.2.1")) == [
            ("set", TUN + ["map", tunnel_ip, "nbma-address", "192.0.2.1"]),
        ]


def test_1_4_shortcut_target_hold_time_is_unchecked():
    assert _run("1.4", "set_shortcut_target_holding_time", ("tun0", "10.2.0.0/24", "abc")) == [
        ("set", TARGET + ["holding-time", "abc"]),
    ]
    assert _run("1.4", "set_holding_time", ("tun0", "abc")) == [("set", TUN + ["holding-time", "abc"])]


def test_1_5_deletes_take_a_name_the_set_would_reject():
    assert _run("1.5", "delete_map", ("tun0", "stale")) == [("delete", TUN + ["map", "tunnel-ip", "stale"])]
    assert _run("1.5", "delete_map_nbma", ("tun0", "stale")) == [
        ("delete", TUN + ["map", "tunnel-ip", "stale", "nbma"]),
    ]
    assert _run("1.5", "delete_nhs", ("tun0", "stale")) == [("delete", TUN + ["nhs", "tunnel-ip", "stale"])]
    assert _run("1.5", "delete_nhs_nbma", ("tun0", "stale", "old")) == [
        ("delete", TUN + ["nhs", "tunnel-ip", "stale", "nbma", "old"]),
    ]
    assert _run("1.5", "delete_nhs_all_nbma", ("tun0", "stale")) == [
        ("delete", TUN + ["nhs", "tunnel-ip", "stale", "nbma"]),
    ]


def test_1_4_map_values_have_no_lab_validator():
    assert _run("1.4", "set_map_nbma", ("tun0", "10.0.0.1", "hub.example.com")) == [
        ("set", MAP14 + ["nbma-address", "hub.example.com"]),
    ]


def test_delete_paths_are_new_lists():
    """No module-level list is handed out by reference."""
    first = NhrpBatchBuilder(version="1.5")
    first.delete_nhrp()
    first.get_operations()[0]["path"].append("tunnel")
    second = NhrpBatchBuilder(version="1.5")
    second.delete_nhrp()
    assert _ops(second) == [("delete", ROOT)]


@pytest.mark.parametrize("value", ["::ffff:192.0.2.1", "64:ff9b::192.0.2.1", "fe80::1%eth0"])
def test_1_5_nhs_nbma_refuses_what_the_lab_ip_address_validator_refuses(value):
    builder = NhrpBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match="^NHS NBMA address must be an IPv4 or IPv6 address$"):
        builder.set_nhs_nbma("tun0", "dynamic", value)
    assert builder.get_operations() == []


@pytest.mark.parametrize("method, args, plain, refusal", [
    ("set_holding_time", ("tun0", "0600"), "600", number_refusal("Holding time", 1, 65000)),
    ("set_mtu", ("tun0", "01400"), "1400", number_refusal("MTU", 68, 16000)),
    ("set_network_id", ("tun0", "007"), "7", number_refusal("Network ID", 1, 4294967295)),
])
def test_a_padded_leaf_is_refused(method, args, plain, refusal):
    check_padded_leaf_is_refused(lambda: NhrpBatchBuilder(version="1.5"), method, args, plain, refusal)
