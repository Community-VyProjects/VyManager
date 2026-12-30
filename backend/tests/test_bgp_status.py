"""Neighbor names in the live BGP summary.

VyOS rewrites the keys of an op result, so the peer ``2001:db8::1`` arrives as
``2001_db8_1``. ``SUMMARY`` is the 1.5 lab's answer for the neighbors and
listen ranges in ``CONFIG``, cut down to the fields the parser reads; the 1.4
lab answered the same keys with its own interface name. ``NAMES`` is what FRR
itself printed for each key.
"""

import asyncio
import json
from pathlib import Path
from typing import cast

import pytest

from bgp_status import build_bgp_status
from dashboard_broadcaster import DeviceDataBroadcaster
from gql_show import op_result_key
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.bgp import BgpMapper

# The neighbors, peer group and listen ranges as they were typed on the labs.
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
    """A configured neighbor that never came up, as the lab reports it."""
    counters = {"msg_rcvd": 0, "msg_sent": 0, "pfx_rcd": 0, "pfx_snt": 0}
    return {"remote_as": 65001, "state": state, "peer_uptime": "never", **counters, "id_type": id_type, **more}


def _dynamic(id_type):
    """A dynamic neighbor that is up, as the lab reports it."""
    up = {"remote_as": 65091, "peer_uptime": "00:00:53", "msg_rcvd": 3, "msg_sent": 3, "dynamic_peer": True}
    return _peer(id_type, "Established", **up)


DYNAMIC_V4 = _dynamic("ipv4")
DYNAMIC_V6 = _dynamic("ipv6")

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
        # A key of four numbers also reads as a dotted tail; the range still decides.
        ("192_0_2_1", ["192:0:2::/64"], "192:0:2::1"),
        ("192_0_2_1", ["192::/16"], "192:0:2:1"),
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


# A second probe on both labs: how FRR prints neighbors with zero groups.
ZERO_GROUP_NEIGHBORS = ["::c000:201", "::ffff:c000:201", "::2", "::1:2", "2001:db8:0:1::", "0:0:1::", "1:0:0:2:0:0:0:3"]


@pytest.mark.parametrize(
    "keys, names",
    [
        (  # 1.4 lab
            ["2", "0_1_0_2", "192_0_2_1", "ffff_c000_201", "0_0_1", "1_0_0_2_3", "2001_db8_0_1"],
            ["0:0:1::", "1:0:0:2::3", "2001:db8:0:1::", "::0.1.0.2", "::192.0.2.1", "::2", "::ffff:c000:201"],
        ),
        (  # 1.5 lab: the IPv4-mapped neighbor is dotted
            ["2", "0_1_0_2", "192_0_2_1", "ffff_192_0_2_1", "0_0_1", "1_0_0_2_3", "2001_db8_0_1"],
            ["0:0:1::", "1:0:0:2::3", "2001:db8:0:1::", "::0.1.0.2", "::192.0.2.1", "::2", "::ffff:192.0.2.1"],
        ),
    ],
)
def test_neighbors_with_zero_groups_are_named_as_each_lab_names_them(keys, names):
    assert _names(ZERO_GROUP_NEIGHBORS, [], {key: _peer("ipv6") for key in keys}) == names


def test_an_interface_neighbor_with_capitals_is_found_by_its_key():
    # A container network interface; both labs key ``pod-MyNet`` as ``pod_my_net``.
    assert _names(["pod-MyNet"], [], {"pod_my_net": _peer("interface")}) == ["pod-MyNet"]


def test_a_dynamic_peer_is_not_a_configured_neighbor():
    ranges = ["2001:db8::/64", "2001:db8:91::/64"]
    # Both ranges hold an address the key fits; one of the two is a configured neighbor.
    assert _names(["2001:db8::91:2"], ranges, {"2001_db8_91_2": DYNAMIC_V6}) == ["2001:db8:91::2"]
    assert _names(["2001:db8:91::2"], ranges, {"2001_db8_91_2": DYNAMIC_V6}) == ["2001:db8::91:2"]
    assert _names([], ranges, {"2001_db8_91_2": DYNAMIC_V6}) == ["2001:db8:91:2"]


@pytest.mark.parametrize(
    "key, ranges, name",
    [
        ("192_0_2_1", ["::/96"], "::192.0.2.1"),
        ("ffff_192_0_2_1", ["::ffff:0:0/96"], "::ffff:192.0.2.1"),
        ("ffff_c000_201", ["::ffff:0:0/96"], "::ffff:c000:201"),
        ("2", ["::/96"], "::2"),
    ],
)
def test_a_dynamic_peer_that_starts_with_zero_groups_is_named_as_frr_prints_it(key, ranges, name):
    assert _names([], ranges, {key: DYNAMIC_V6}) == [name]


# One neighbor per address family on both labs: FRR's family name and the key it arrives under.
LAB_FAMILIES = [
    ("ipv4Unicast", "ipv4_unicast", "ipv4-unicast"),
    ("ipv4Multicast", "ipv4_multicast", "ipv4-multicast"),
    ("ipv4Vpn", "ipv4_vpn", "ipv4-vpn"),
    ("ipv4LabeledUnicast", "ipv4_labeled_unicast", "ipv4-labeled-unicast"),
    ("ipv4Flowspec", "ipv4_flowspec", "ipv4-flowspec"),
    ("ipv6Unicast", "ipv6_unicast", "ipv6-unicast"),
    ("ipv6Multicast", "ipv6_multicast", "ipv6-multicast"),
    ("ipv6Vpn", "ipv6_vpn", "ipv6-vpn"),
    ("ipv6LabeledUnicast", "ipv6_labeled_unicast", "ipv6-labeled-unicast"),
    ("ipv6Flowspec", "ipv6_flowspec", "ipv6-flowspec"),
    ("l2VpnEvpn", "l2_vpn_evpn", "l2vpn-evpn"),
]

FRONTEND = Path(__file__).resolve().parents[2] / "frontend"


@pytest.mark.parametrize("frr_name, key, name_key", LAB_FAMILIES)
def test_each_lab_family_is_sent_by_key_and_named_by_the_screen(frr_name, key, name_key):
    """The status carries no display text: the card names a family from ``bgp.content.afiNames`` (#1194)."""
    assert op_result_key(frr_name) == key
    payload = build_bgp_status(_answer({key: {"peers": {}}}))
    assert payload is not None
    assert [family["afi"] for family in payload["address_families"]] == [key]
    assert "label" not in payload["address_families"][0]
    # What ``statusAfiNameKey`` in frontend/src/components/bgp/afi-name.ts does with the key.
    assert key.replace("l2_vpn", "l2vpn").replace("_", "-") == name_key
    for locale in ("en", "zh-CN"):
        names = json.loads((FRONTEND / "messages" / locale / "bgp.json").read_text(encoding="utf-8"))["content"]["afiNames"]
        assert names[name_key].strip()


def test_the_card_names_a_family_from_the_catalog():
    card = (FRONTEND / "src/components/dashboard/BgpStatusCard.tsx").read_text()
    assert "nameKey ? tb(`content.afiNames.${nameKey}`) : formatUnknownAfi(family.afi)" in card
    assert "family.label" not in card


def test_a_dynamic_ipv4_peer_needs_no_range():
    assert _names([], [], {"192_0_2_130": DYNAMIC_V4}) == ["192.0.2.130"]
    # Its key also reads as IPv6 groups; an IPv6 range does not make it one.
    assert _names([], ["192:0:2:130::/64"], {"192_0_2_130": DYNAMIC_V4}) == ["192.0.2.130"]
    assert _names([], ["192:0:2:130::/64"], {"192_0_2_130": DYNAMIC_V6}) == ["192:0:2:130::"]


def test_a_listen_range_names_dynamic_peers_only():
    # A neighbor missing from the configuration that was read is not in a range.
    assert _names([], ["2001:db8:91::/64"], {"2001_db8_91_2": _peer("ipv6")}) == ["2001:db8:91:2"]
