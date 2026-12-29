"""The router's own addresses from the ``interfaces`` tree (shared reader)."""

import ast
from pathlib import Path

import pytest

from vyos_mappers.interface_nodes import interface_nodes
from vyos_mappers.local_addresses import local_addresses
from vyos_mappers.vrf.config_parse import parse_vrf_members, vrf_member_paths

BACKEND = Path(__file__).resolve().parents[1]
# The packages that own the leaves of one interface type, VLAN levels included.
INTERFACE_PACKAGES = ("vyos_mappers/interfaces/", "vyos_builders/interfaces/", "routers/interfaces/")


def test_one_walker_names_every_interface_and_vlan_level():
    interfaces = {
        "ethernet": {
            "eth0": {
                "vrf": "RED",
                "vif": {"10": {"vrf": "BLUE"}, "11": None},
                "vif-s": {"100": {"vif-c": {"7": {"vrf": "RED"}}}},
            },
            "eth1": "x",
        },
        "dummy": {"dum0": {"vrf": ["odd"]}},
        "loopback": None,
    }
    assert [(name, path) for name, path, _node in interface_nodes(interfaces)] == [
        ("eth0", ("interfaces", "ethernet", "eth0")),
        ("eth0.10", ("interfaces", "ethernet", "eth0", "vif", "10")),
        ("eth0.11", ("interfaces", "ethernet", "eth0", "vif", "11")),
        ("eth0.100", ("interfaces", "ethernet", "eth0", "vif-s", "100")),
        ("eth0.100.7", ("interfaces", "ethernet", "eth0", "vif-s", "100", "vif-c", "7")),
        ("eth1", ("interfaces", "ethernet", "eth1")),
        ("dum0", ("interfaces", "dummy", "dum0")),
    ]
    assert list(interface_nodes(None)) == [] and list(interface_nodes("x")) == []
    # The VRF member read and the address read go through it.
    assert parse_vrf_members(interfaces) == {"RED": ["eth0", "eth0.100.7"], "BLUE": ["eth0.10"]}
    assert vrf_member_paths(interfaces, "RED") == [
        ("interfaces", "ethernet", "eth0", "vrf"),
        ("interfaces", "ethernet", "eth0", "vif-s", "100", "vif-c", "7", "vrf"),
    ]


def test_the_walker_tells_the_type_and_the_vlan_level_and_reads_an_odd_node_as_empty():
    interfaces = {
        "bonding": {"bond0": {"vif": {"5": "x"}, "vif-s": {"100": {"vif-c": {"7": None}}}}},
        "ethernet": {"eth1": None},
    }
    assert [(found.name, found.kind, found.vlan_tag, found.node) for found in interface_nodes(interfaces)] == [
        ("bond0", "bonding", None, interfaces["bonding"]["bond0"]),
        ("bond0.5", "bonding", "vif", {}),
        ("bond0.100", "bonding", "vif-s", {"vif-c": {"7": None}}),
        ("bond0.100.7", "bonding", "vif-c", {}),
        ("eth1", "ethernet", None, {}),
    ]


def test_nothing_else_walks_the_vlan_levels():
    """A reader of every interface goes through the walker; only an interface type's own package names the levels."""
    holders = set()
    for path in BACKEND.rglob("*.py"):
        rel = path.relative_to(BACKEND).as_posix()
        if rel.startswith(("tests/", *INTERFACE_PACKAGES)):
            continue
        tree = ast.parse(path.read_text())
        if any(isinstance(node, ast.Constant) and node.value in ("vif-s", "vif-c") for node in ast.walk(tree)):
            holders.add(rel)
    assert holders == {"vyos_mappers/interface_nodes.py"}


def test_every_interface_type_and_vlan_level_is_read():
    interfaces = {
        "ethernet": {"eth0": {
            "address": ["192.0.2.2/24", "192.0.2.10/24"],
            "vif": {"10": {"address": "198.51.100.1/24"}},
            "vif-s": {"100": {"address": "203.0.113.1/24", "vif-c": {"7": {"address": "2001:db8:7::1/64"}}}},
        }},
        "bonding": {"bond0": {"address": "2001:db8::2/64", "vif": {"5": {"address": ["2001:db8::1/64"]}}}},
        "loopback": {"lo": {"address": "10.255.0.1/32"}},
    }
    assert local_addresses(interfaces) == [
        "10.255.0.1", "192.0.2.2", "192.0.2.10", "198.51.100.1", "203.0.113.1",
        "2001:db8::1", "2001:db8::2", "2001:db8:7::1",
    ]


def test_dhcp_keywords_and_broken_values_are_left_out():
    interfaces = {"ethernet": {
        "eth0": {"address": ["dhcp", "dhcpv6", "192.0.2.1/24", "192.0.2.1/24"]},
        "eth1": {"address": "192.0.2.300/24"},
        "eth2": {"address": {"unexpected": {}}},
        "eth3": {"address": ["x/24", None, 5]},
        "eth4": None,
    }}
    assert local_addresses(interfaces) == ["192.0.2.1"]


@pytest.mark.parametrize("interfaces", [None, {}, "x", [], {"ethernet": None}, {"ethernet": "x"}, {"ethernet": {"eth0": "x"}}])
def test_a_missing_or_odd_tree_gives_no_addresses(interfaces):
    assert local_addresses(interfaces) == []
