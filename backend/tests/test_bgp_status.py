"""Neighbor names in the live BGP summary.

VyOS rewrites the keys of an op result, so the peer ``2001:db8::1`` arrives as
``2001_db8_1``. The summary below is what both labs answered (the fields the
card reads) for the configuration in ``CONFIG``, with the 1.5 lab's interface
name; ``NAMES`` is what FRR itself printed for each key.
"""

import asyncio
from typing import cast

import pytest

from bgp_status import build_bgp_status
from dashboard_broadcaster import DeviceDataBroadcaster
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.bgp import BgpMapper

# ``protocols bgp`` as it was typed on the labs.
CONFIG = {
    "protocols": {
        "bgp": {
            "system-as": "65000",
            "neighbor": {
                "2001:db8::1": {"remote-as": "65001"},
                "2001:0DB8:0000::0002": {"remote-as": "65001"},
                "2001:db8:0:0:1:0:0:1": {"remote-as": "65001"},
                "192.0.2.1": {"remote-as": "65001"},
                "eth3.91": {"interface": {"remote-as": "external"}},
            },
            "peer-group": {"T-DYN": {"remote-as": "65091"}},
            "listen": {
                "range": {
                    "2001:db8:91::/64": {"peer-group": "T-DYN"},
                    "192.0.2.128/30": {"peer-group": "T-DYN"},
                }
            },
        }
    }
}


def _peer(id_type, state="Active", **more):
    return {"remote_as": 65001, "state": state, "peer_uptime": "never", "id_type": id_type, **more}


DYNAMIC_V4 = _peer("ipv4", "Established", dynamic_peer=True, remote_as=65091)
DYNAMIC_V6 = _peer("ipv6", "Established", dynamic_peer=True, remote_as=65091)

SUMMARY = {
    "ipv4_unicast": {
        "router_id": "192.0.2.200", "as": 65000, "vrf_name": "default", "rib_count": 0,
        "peers": {"192_0_2_130": DYNAMIC_V4, "2001_db8_91_2": DYNAMIC_V6, "192_0_2_1": _peer("ipv4")},
    },
    "ipv6_unicast": {
        "router_id": "192.0.2.200", "as": 65000, "vrf_name": "default", "rib_count": 0,
        "peers": {
            "192_0_2_130": DYNAMIC_V4,
            "2001_db8_91_2": DYNAMIC_V6,
            "eth3_91": _peer("interface", "Idle", remote_as=0),
            "192_0_2_1": _peer("ipv4"),
            "2001_db8_1": _peer("ipv6"),
            "2001_db8_2": _peer("ipv6"),
            "2001_db8_1_0_0_1": _peer("ipv6"),
        },
    },
}

# ``vtysh -c 'show bgp summary json'`` on the same routers.
NAMES = {
    "ipv4_unicast": ["192.0.2.1", "192.0.2.130", "2001:db8:91::2"],
    "ipv6_unicast": [
        "192.0.2.1", "192.0.2.130", "2001:db8:91::2", "2001:db8::1", "2001:db8::1:0:0:1", "2001:db8::2", "eth3.91",
    ],
}


class _Service:
    retired = False

    def __init__(self, config):
        self._config = config

    def get_full_config(self, refresh=False):
        return self._config

    def get_version(self):
        return "1.5"


def _answer(summary):
    return {"Bgp": {"success": True, "data": {"result": summary}}}


def _by_family(payload):
    return {
        family["afi"]: sorted(peer["neighbor"] for peer in family["peers"]) for family in payload["address_families"]
    }


def _names(neighbors, listen_ranges, peers):
    summary_peers = {"neighbors": neighbors, "listen_ranges": listen_ranges}
    payload = build_bgp_status(_answer({"ipv6_unicast": {"peers": peers}}), summary_peers)
    assert payload is not None
    return _by_family(payload)["ipv6_unicast"]


def test_every_lab_peer_is_named_as_frr_names_it():
    """Through the broadcaster's own config read and BGP push."""

    async def scenario():
        broadcaster = DeviceDataBroadcaster("instance", service=_Service(CONFIG))
        pushed = []
        broadcaster._push_to_all = lambda event: pushed.append(event)
        await broadcaster._refresh_config_state()
        broadcaster._broadcast_bgp(_answer(SUMMARY))
        return pushed

    [event] = asyncio.run(scenario())
    assert event["type"] == "bgp-status"
    assert _by_family(event["data"]) == NAMES


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_the_names_come_from_the_default_vrf_of_the_registered_mapper(version):
    mapper = cast(BgpMapper, CommandMapperRegistry.get_mapper("bgp", version))
    in_a_vrf = {"vrf": {"name": {"RED": CONFIG}}}
    assert mapper.summary_peers(CONFIG) == {
        "neighbors": ["2001:db8::1", "2001:0DB8:0000::0002", "2001:db8:0:0:1:0:0:1", "192.0.2.1", "eth3.91"],
        "listen_ranges": ["2001:db8:91::/64", "192.0.2.128/30"],
    }
    for config in ({}, {"protocols": {}}, {"protocols": {"bgp": {}}}, {"protocols": {"bgp": {"listen": {}}}}, in_a_vrf):
        assert mapper.summary_peers(config) == {"neighbors": [], "listen_ranges": []}


def test_before_the_config_is_read_only_the_key_names_a_peer():
    payload = build_bgp_status(_answer(SUMMARY))
    assert payload is not None
    # IPv4 keys give the address back; the place of an IPv6 ``::`` is not in the key.
    assert _by_family(payload) == {
        "ipv4_unicast": ["192.0.2.1", "192.0.2.130", "2001:db8:91:2"],
        "ipv6_unicast": [
            "192.0.2.1", "192.0.2.130", "2001:db8:1", "2001:db8:1:0:0:1", "2001:db8:2", "2001:db8:91:2", "eth3_91",
        ],
    }


def test_a_key_names_the_neighbor_of_its_own_kind():
    # The IPv4 neighbor 1.2.3.4 and the IPv6 neighbor 1:2::3:4 share a key.
    neighbors = ["1.2.3.4", "1:2::3:4"]
    assert _names(neighbors, [], {"1_2_3_4": _peer("ipv6")}) == ["1:2::3:4"]
    assert _names(neighbors, [], {"1_2_3_4": _peer("ipv4")}) == ["1.2.3.4"]
    # An interface is not looked up as an address.
    assert _names(["eth1.100"], [], {"eth1_100": _peer("interface")}) == ["eth1.100"]
    assert _names(["eth1.100"], [], {"eth1_100": _peer("ipv6")}) == ["eth1:100"]


def test_two_neighbors_with_one_key_are_not_guessed():
    neighbors = ["2001:db8::1", "2001::db8:1", "2001:db8::2"]
    assert _names(neighbors, [], {"2001_db8_1": _peer("ipv6"), "2001_db8_2": _peer("ipv6")}) == [
        "2001:db8:1", "2001:db8::2",
    ]
    # The same neighbor typed twice is one name.
    assert _names(["2001:db8::1", "2001:DB8:0::1"], [], {"2001_db8_1": _peer("ipv6")}) == ["2001:db8::1"]


def test_a_dynamic_peer_is_not_named_after_a_configured_neighbor():
    # The configured 2001:db8::91:2 is not in this family; the peer is 2001:db8:91::2.
    assert _names(["2001:db8::91:2"], ["2001:db8:91::/64"], {"2001_db8_91_2": DYNAMIC_V6}) == ["2001:db8:91::2"]
    assert _names(["2001:db8::91:2"], ["2001:db8:91::/64"], {"2001_db8_91_2": _peer("ipv6")}) == ["2001:db8::91:2"]


@pytest.mark.parametrize(
    "key, ranges, name",
    [
        # One listen range holds one of the addresses the key fits.
        ("2001_db8_91_2", ["2001:db8:91::/64"], "2001:db8:91::2"),
        ("2001_db8_91_2", ["2001:db8::/64"], "2001:db8::91:2"),
        ("2001_db8_91_2", ["2001:db8:91:2::/64"], "2001:db8:91:2::"),
        ("1", ["::/127"], "::1"),
        ("1", ["1::/16"], "1::"),
        # A range typed with host bits or in the long form still counts.
        ("2001_db8_91_2", ["2001:0DB8:91:0::5/64"], "2001:db8:91::2"),
        # Eight groups are the whole address.
        ("2001_db8_1_2_3_4_5_6", [], "2001:db8:1:2:3:4:5:6"),
        ("2001_db8_0_2_3_4_5_6", [], "2001:db8:0:2:3:4:5:6"),
        # FRR compresses the first longest run of zero groups: 2001:db8:1::1:0:0 is not printed as this key.
        ("2001_db8_1_0_0_1", ["2001:db8::/32"], "2001:db8::1:0:0:1"),
        ("2001_db8_1_0_0_1", ["::/3"], "::2001:db8:1:0:0:1"),
        # No range, two ranges or no fitting range: the place of the ``::`` stays unknown.
        ("2001_db8_91_2", [], "2001:db8:91:2"),
        ("2001_db8_91_2", ["2001:db8:91::/64", "2001:db8::/64"], "2001:db8:91:2"),
        ("2001_db8_91_2", ["::/0"], "2001:db8:91:2"),
        ("2001_db8_91_2", ["2001:db9::/32", "192.0.2.0/24", "junk"], "2001:db8:91:2"),
        # Seven groups have no compressed form, and a key that is no address stays as it is.
        ("2001_db8_1_2_3_4_5", ["::/0"], "2001:db8:1:2:3:4:5"),
        ("fe80_zz", ["::/0"], "fe80:zz"),
    ],
)
def test_a_dynamic_ipv6_peer_is_the_address_in_a_listen_range(key, ranges, name):
    assert _names([], ranges, {key: DYNAMIC_V6}) == [name]


def test_a_dynamic_ipv4_peer_needs_no_range():
    assert _names([], [], {"192_0_2_130": DYNAMIC_V4}) == ["192.0.2.130"]
    # Its key also reads as IPv6 groups; an IPv6 range does not make it one.
    assert _names([], ["192:0:2:130::/64"], {"192_0_2_130": DYNAMIC_V4}) == ["192.0.2.130"]
    assert _names([], ["192:0:2:130::/64"], {"192_0_2_130": DYNAMIC_V6}) == ["192:0:2:130::"]


def test_a_listen_range_names_dynamic_peers_only():
    # A neighbor missing from the configuration that was read is not in a range.
    assert _names([], ["2001:db8:91::/64"], {"2001_db8_91_2": _peer("ipv6")}) == ["2001:db8:91:2"]
