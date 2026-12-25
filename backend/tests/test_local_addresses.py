"""The router's own addresses from the ``interfaces`` tree (shared reader)."""

import pytest

from vyos_mappers.local_addresses import local_addresses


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
