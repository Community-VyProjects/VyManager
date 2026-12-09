"""Golden (method, args, op, expected_path) cases for FirewallZonesBatchBuilder.

Every path committed on the 1.4 (100.64.64.4) and 1.5 (100.64.64.5) labs.
1.4 lists interfaces and VRFs in the zone's `interface` leaf; 1.5 uses
`member interface` / `member vrf` and adds `default-firewall`.
"""

import inspect

import pytest

from vyos_builders.firewall.zones_batch_builder import FirewallZonesBatchBuilder


Z = ["firewall", "zone", "LAN"]

COMMON_CASES = [
    ("set_zone", ("LAN",), "set", Z),
    ("delete_zone", ("LAN",), "delete", Z),
    ("set_zone_description", ("LAN", "d"), "set", Z + ["description", "d"]),
    ("delete_zone_description", ("LAN",), "delete", Z + ["description"]),
    ("set_zone_default_action", ("LAN", "reject"), "set", Z + ["default-action", "reject"]),
    ("delete_zone_default_action", ("LAN",), "delete", Z + ["default-action"]),
    ("set_zone_default_log", ("LAN",), "set", Z + ["default-log"]),
    ("delete_zone_default_log", ("LAN",), "delete", Z + ["default-log"]),
    ("set_zone_local_zone", ("LAN",), "set", Z + ["local-zone"]),
    ("delete_zone_local_zone", ("LAN",), "delete", Z + ["local-zone"]),
    ("set_zone_from", ("LAN", "WAN"), "set", Z + ["from", "WAN"]),
    ("delete_zone_from", ("LAN", "WAN"), "delete", Z + ["from", "WAN"]),
    ("set_zone_from_firewall_name", ("LAN", "WAN", "RS1"), "set",
     Z + ["from", "WAN", "firewall", "name", "RS1"]),
    ("delete_zone_from_firewall_name", ("LAN", "WAN"), "delete",
     Z + ["from", "WAN", "firewall", "name"]),
    ("set_zone_from_firewall_ipv6_name", ("LAN", "WAN", "RS1"), "set",
     Z + ["from", "WAN", "firewall", "ipv6-name", "RS1"]),
    ("delete_zone_from_firewall_ipv6_name", ("LAN", "WAN"), "delete",
     Z + ["from", "WAN", "firewall", "ipv6-name"]),
    ("delete_zone_intra_zone_filtering", ("LAN",), "delete", Z + ["intra-zone-filtering"]),
    ("set_zone_intra_zone_action", ("LAN", "accept"), "set",
     Z + ["intra-zone-filtering", "action", "accept"]),
    ("delete_zone_intra_zone_action", ("LAN",), "delete", Z + ["intra-zone-filtering", "action"]),
    ("set_zone_intra_zone_firewall_name", ("LAN", "RS1"), "set",
     Z + ["intra-zone-filtering", "firewall", "name", "RS1"]),
    ("delete_zone_intra_zone_firewall_name", ("LAN",), "delete",
     Z + ["intra-zone-filtering", "firewall", "name"]),
    ("set_zone_intra_zone_firewall_ipv6_name", ("LAN", "RS1"), "set",
     Z + ["intra-zone-filtering", "firewall", "ipv6-name", "RS1"]),
    ("delete_zone_intra_zone_firewall_ipv6_name", ("LAN",), "delete",
     Z + ["intra-zone-filtering", "firewall", "ipv6-name"]),
]

V15_ONLY_CASES = [
    ("set_zone_interface", ("LAN", "eth1"), "set", Z + ["member", "interface", "eth1"]),
    ("delete_zone_interface", ("LAN", "eth1"), "delete", Z + ["member", "interface", "eth1"]),
    ("set_zone_vrf", ("LAN", "VRFA"), "set", Z + ["member", "vrf", "VRFA"]),
    ("delete_zone_vrf", ("LAN", "VRFA"), "delete", Z + ["member", "vrf", "VRFA"]),
    ("delete_zone_default_firewall", ("LAN",), "delete", Z + ["default-firewall"]),
    ("set_zone_default_firewall_name", ("LAN", "RS1"), "set",
     Z + ["default-firewall", "name", "RS1"]),
    ("delete_zone_default_firewall_name", ("LAN",), "delete", Z + ["default-firewall", "name"]),
    ("set_zone_default_firewall_ipv6_name", ("LAN", "RS1"), "set",
     Z + ["default-firewall", "ipv6-name", "RS1"]),
    ("delete_zone_default_firewall_ipv6_name", ("LAN",), "delete",
     Z + ["default-firewall", "ipv6-name"]),
]

V14_ONLY_CASES = [
    ("set_zone_interface", ("LAN", "eth1"), "set", Z + ["interface", "eth1"]),
    ("delete_zone_interface", ("LAN", "eth1"), "delete", Z + ["interface", "eth1"]),
    ("set_zone_vrf", ("LAN", "VRFA"), "set", Z + ["interface", "VRFA"]),
    ("delete_zone_vrf", ("LAN", "VRFA"), "delete", Z + ["interface", "VRFA"]),
]

DEFAULT_FIREWALL_OPS = [
    ("delete_zone_default_firewall", ("LAN",)),
    ("set_zone_default_firewall_name", ("LAN", "RS1")),
    ("delete_zone_default_firewall_name", ("LAN",)),
    ("set_zone_default_firewall_ipv6_name", ("LAN", "RS1")),
    ("delete_zone_default_firewall_ipv6_name", ("LAN",)),
]


def _run(version, method, args, op, expected_path):
    builder = FirewallZonesBatchBuilder(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]


@pytest.mark.parametrize("method, args, op, expected_path", COMMON_CASES)
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_zones_common_paths(method, args, op, expected_path, version):
    _run(version, method, args, op, expected_path)


@pytest.mark.parametrize("method, args, op, expected_path", V15_ONLY_CASES)
@pytest.mark.parametrize("version", ["1.5", "2025.11-rolling"])
def test_zones_v1_5_paths(method, args, op, expected_path, version):
    _run(version, method, args, op, expected_path)


@pytest.mark.parametrize("method, args, op, expected_path", V14_ONLY_CASES)
def test_zones_v1_4_paths(method, args, op, expected_path):
    _run("1.4", method, args, op, expected_path)


@pytest.mark.parametrize("method, args", DEFAULT_FIREWALL_OPS)
def test_default_firewall_ops_raise_on_1_4(method, args):
    builder = FirewallZonesBatchBuilder(version="1.4")
    with pytest.raises(ValueError, match="default-firewall is not supported"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def test_every_builder_op_has_a_golden_row():
    ops = {
        name
        for name, _ in inspect.getmembers(FirewallZonesBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    rows = {row[0] for row in COMMON_CASES + V15_ONLY_CASES + V14_ONLY_CASES}
    assert ops == rows
