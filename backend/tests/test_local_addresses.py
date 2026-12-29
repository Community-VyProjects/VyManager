"""The router's own addresses from the ``interfaces`` tree (shared reader)."""

import ast
import re
from pathlib import Path

import pytest

from vyos_mappers.interface_nodes import interface_nodes
from vyos_mappers.local_addresses import local_addresses
from vyos_mappers.vrf.config_parse import parse_vrf_members, vrf_member_paths

BACKEND = Path(__file__).resolve().parents[1]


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


def test_vpp_interfaces_sit_one_level_down():
    """1.5 holds them as ``interfaces vpp <sub-type> <name>``; only bonding and loopback take a ``vif``."""
    interfaces = {
        "vpp": {
            "bonding": {"vppbond0": {"address": "192.0.2.1/24", "vif": {"10": {"address": ["198.51.100.1/24"]}}}},
            "loopback": {"vpplo1": None},
            "gre": None,
        },
        "ethernet": {"eth0": {"vif": {"5": {}}}},
    }
    assert [(found.name, found.kind, found.vlan_tag, found.path) for found in interface_nodes(interfaces)] == [
        ("vppbond0", "vpp", None, ("interfaces", "vpp", "bonding", "vppbond0")),
        ("vppbond0.10", "vpp", "vif", ("interfaces", "vpp", "bonding", "vppbond0", "vif", "10")),
        ("vpplo1", "vpp", None, ("interfaces", "vpp", "loopback", "vpplo1")),
        ("eth0", "ethernet", None, ("interfaces", "ethernet", "eth0")),
        ("eth0.5", "ethernet", "vif", ("interfaces", "ethernet", "eth0", "vif", "5")),
    ]
    assert local_addresses(interfaces) == ["192.0.2.1", "198.51.100.1"]
    assert list(interface_nodes({"vpp": "x"})) == [] and list(interface_nodes({"vpp": {"bonding": "x"}})) == []


# Every file outside the tests that names a VLAN level, and what it does with it. A reader of
# every interface's VLAN levels belongs on the walker, not in this table.
_OWN_TYPE = "the vif leaves of its own interface type"
VLAN_LEVEL_HOLDERS = {
    "vyos_mappers/interface_nodes.py": "the walker",
    "interface_show.py": "the kernel's vlan link kind is shown as type vif",
    "router_setup.py": "reads one named vif of one named port",
    "vyos_mappers/qos/qos.py": "the QoS match leaf vif",
    "vyos_mappers/qos/config_parse.py": "the QoS match leaf vif",
    "vyos_mappers/interfaces/vpp_config_parse.py": _OWN_TYPE + "; a tunnel source is not taken from a vif-c",
    **{
        f"vyos_mappers/interfaces/{name}": _OWN_TYPE
        for name in (
            "bonding.py", "bonding_config_parse.py", "bridge.py", "bridge_config_parse.py", "ethernet.py",
            "ethernet_config_parse.py", "pseudo_ethernet.py", "pseudo_ethernet_config_parse.py",
            "virtual_ethernet.py", "virtual_ethernet_config_parse.py", "vpp_versions/v1_5.py",
        )
    },
}
# "vif", "vif-s", "vif-c", and the head of a built one (f"vif-{level}").
_VLAN_LEVEL_TEXT = re.compile(r"vif(-[sc]?)?")


def _names_a_vlan_level(node: ast.AST) -> bool:
    return isinstance(node, ast.Constant) and isinstance(node.value, str) and bool(_VLAN_LEVEL_TEXT.fullmatch(node.value))


def _names_the_walkers_levels(node: ast.AST) -> bool:
    return "_VLAN_TAGS" in (getattr(node, "id", None), getattr(node, "attr", None), getattr(node, "name", None))


def test_nothing_else_walks_the_vlan_levels():
    """A file that starts naming a VLAN level has to say here what for, and the walker's levels stay its own.

    The limit: a file already in the table can still grow a walk of its own;
    its reason line is what a reviewer reads it against.
    """
    holders, borrowers = set(), set()
    for path in BACKEND.rglob("*.py"):
        relative = path.relative_to(BACKEND)
        if relative.parts[0] in ("tests", "venv", ".venv"):
            continue
        rel = relative.as_posix()
        nodes = list(ast.walk(ast.parse(path.read_text())))
        if any(_names_a_vlan_level(node) for node in nodes):
            holders.add(rel)
        if any(_names_the_walkers_levels(node) for node in nodes):
            borrowers.add(rel)
    assert holders == set(VLAN_LEVEL_HOLDERS)
    assert borrowers == {"vyos_mappers/interface_nodes.py"}


def test_the_vlan_level_scan_sees_the_likely_copies():
    def caught(source: str) -> bool:
        return any(_names_a_vlan_level(node) or _names_the_walkers_levels(node) for node in ast.walk(ast.parse(source)))

    for copy in (
        'for vlan in node.get("vif", {}): pass',
        'levels = ("vif-s", "vif-c")',
        'child = node[f"vif-{level}"]',
        "from vyos_mappers.interface_nodes import _VLAN_TAGS",
        "import vyos_mappers.interface_nodes as walker\nlevels = walker._VLAN_TAGS",
    ):
        assert caught(copy), copy
    for other in ('"""Reads the vif and vif-s levels."""', 'kind = "vifs"', 'x = node.get("vrf")'):
        assert not caught(other), other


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
