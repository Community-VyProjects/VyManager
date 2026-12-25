"""Peer-group AF leaves, AF leaf deletes, interface neighbor read, network
backdoor delete and the interface remote-as auto gate (issue #1507)."""

import re

import pytest

from routers.bgp.bgp import BgpConfig
from vyos_builders.bgp.bgp_batch_builder import BgpBatchBuilder
from vyos_builders.vrf.vrf_batch_builder import VrfBatchBuilder
from vyos_mappers.bgp.bgp_versions import get_bgp_mapper

VERSIONS = ["1.4", "1.5"]
PG = ["protocols", "bgp", "peer-group", "PG", "address-family"]
NB = ["protocols", "bgp", "neighbor", "192.0.2.1", "address-family"]


def _neighbor_af_ops():
    return sorted(
        name for name in dir(BgpBatchBuilder)
        if re.match(r"^(set|delete)_neighbor_af_", name)
    )


def test_every_neighbor_af_op_has_a_peer_group_twin():
    """A peer-group takes the same AF leaves as a neighbor."""
    missing = [
        name for name in _neighbor_af_ops()
        if not hasattr(BgpBatchBuilder, name.replace("_neighbor_af_", "_peer_group_af_"))
    ]
    assert missing == []


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("name", _neighbor_af_ops())
def test_peer_group_af_op_is_the_neighbor_path_under_the_peer_group(version, name):
    afi = "ipv6-unicast"
    arity = BgpBatchBuilder.__dict__[name].__code__.co_argcount - 1
    # "10" is inside the range of every numeric AF leaf and a valid list name.
    neighbor_args = ["192.0.2.1", afi, "10"][:arity]
    group_args = ["PG", afi, "10"][:arity]
    expected = getattr(BgpBatchBuilder(version), name)(*neighbor_args).get_operations()
    twin = name.replace("_neighbor_af_", "_peer_group_af_")
    built = getattr(BgpBatchBuilder(version), twin)(*group_args).get_operations()
    assert [(op["op"], op["path"][len(NB):]) for op in expected] == [
        (op["op"], op["path"][len(PG):]) for op in built
    ]
    assert all(op["path"][: len(PG)] == PG for op in built)


@pytest.mark.parametrize("kind, owner, base", [
    ("neighbor", "192.0.2.1", NB), ("peer_group", "PG", PG),
])
def test_conditionally_advertise_and_orf_leaf_deletes(kind, owner, base):
    builder = BgpBatchBuilder("1.5")
    getattr(builder, f"delete_{kind}_af_conditionally_advertise_exist_map")(owner, "ipv4-unicast")
    getattr(builder, f"delete_{kind}_af_conditionally_advertise_non_exist_map")(owner, "ipv4-unicast")
    getattr(builder, f"delete_{kind}_af_capability_orf_prefix_list_send")(owner, "ipv4-unicast")
    getattr(builder, f"delete_{kind}_af_capability_orf_prefix_list_receive")(owner, "ipv4-unicast")
    af = base + ["ipv4-unicast"]
    assert [(op["op"], op["path"]) for op in builder.get_operations()] == [
        ("delete", af + ["conditionally-advertise", "exist-map"]),
        ("delete", af + ["conditionally-advertise", "non-exist-map"]),
        ("delete", af + ["capability", "orf", "prefix-list", "send"]),
        ("delete", af + ["capability", "orf", "prefix-list", "receive"]),
    ]


def test_af_leaf_checks_hold_for_the_peer_group():
    # nexthop-local is an IPv6 leaf; capability is not on ipv6-vpn.
    with pytest.raises(ValueError, match="nexthop-local is not supported for peer-group address-family ipv4-unicast"):
        BgpBatchBuilder("1.5").set_peer_group_af_nexthop_local_unchanged("PG", "ipv4-unicast")
    with pytest.raises(ValueError, match="capability is not supported for peer-group address-family ipv6-vpn"):
        BgpBatchBuilder("1.5").set_peer_group_af_capability_orf_prefix_list_send("PG", "ipv6-vpn")


@pytest.mark.parametrize("version", VERSIONS)
def test_network_backdoor_delete(version):
    ops = BgpBatchBuilder(version).delete_af_network_backdoor("ipv4-unicast", "192.0.2.0/24").get_operations()
    assert ops == [{
        "op": "delete",
        "path": ["protocols", "bgp", "address-family", "ipv4-unicast", "network", "192.0.2.0/24", "backdoor"],
    }]
    vrf = VrfBatchBuilder(version)
    vrf.delete_vrf_bgp_af_network_backdoor("T-V", "ipv4-unicast,192.0.2.0/24")
    assert vrf.get_operations() == [{"op": "delete", "path": ["vrf", "name", "T-V"] + ops[0]["path"]}]
    with pytest.raises(ValueError):
        BgpBatchBuilder(version).delete_af_network_backdoor("ipv6-unicast", "2001:db8::/32")


@pytest.mark.parametrize("method", [
    "set_neighbor_remote_as", "set_peer_group_remote_as",
    "set_neighbor_interface_remote_as", "set_neighbor_interface_v6only_remote_as",
])
def test_remote_as_auto_is_gated_on_the_mapper(method):
    with pytest.raises(ValueError, match="remote-as auto is not supported on this device"):
        getattr(BgpBatchBuilder("1.4"), method)("eth1", "auto")
    for value in ("external", "internal", "65010"):
        getattr(BgpBatchBuilder("1.4"), method)("eth1", value)
    ops = getattr(BgpBatchBuilder("1.5"), method)("eth1", "auto").get_operations()
    assert ops[0]["path"][-1] == "auto"


@pytest.mark.parametrize("version, supported", [("1.4", False), ("1.5", True), ("2026.09.23-rolling", True)])
def test_remote_as_auto_capability(version, supported):
    assert BgpBatchBuilder(version).get_capabilities()["features"]["remote_as_auto"] == {"supported": supported}
    vrf = VrfBatchBuilder(version).get_capabilities()["bgp"]
    assert vrf["features"]["remote_as_auto"] == {"supported": supported}


def _tree():
    af = {
        "capability": {"orf": {"prefix-list": {"send": {}, "receive": {}}}},
        "conditionally-advertise": {"advertise-map": "ADV", "non-exist-map": "NOEX"},
        "nexthop-local": {"unchanged": {}},
        "prefix-list": {"import": "PL-IN"},
        "maximum-prefix-out": "50",
    }
    return {"protocols": {"bgp": {
        "neighbor": {
            "eth1": {"interface": {"remote-as": "external", "v6only": {"peer-group": "PG"}}},
            "eth2": {"interface": {"peer-group": "PG"}},
            "eth3": {"interface": {"v6only": {}}},
            "192.0.2.1": {"remote-as": "65002", "address-family": {"ipv6-unicast": af}},
        },
        "peer-group": {"PG": {"address-family": {"ipv6-unicast": af}}},
    }}}


@pytest.mark.parametrize("version", VERSIONS)
def test_parse_interface_neighbor_and_new_af_leaves(version):
    parsed = get_bgp_mapper(version).parse_config(_tree())
    model = BgpConfig(**parsed)
    by_address = {n.address: n for n in model.neighbors}
    eth1, eth2, eth3 = (by_address[name].interface for name in ("eth1", "eth2", "eth3"))
    assert eth1 is not None and eth2 is not None and eth3 is not None
    assert eth1.model_dump() == {
        "remote_as": "external", "peer_group": None, "source_interface": None,
        "v6only": True, "v6only_remote_as": None, "v6only_peer_group": "PG",
    }
    assert eth2.model_dump() == {
        "remote_as": None, "peer_group": "PG", "source_interface": None,
        "v6only": False, "v6only_remote_as": None, "v6only_peer_group": None,
    }
    assert eth3.v6only is True
    assert by_address["192.0.2.1"].interface is None
    for af in (by_address["192.0.2.1"].address_families["ipv6-unicast"],
               model.peer_groups[0].address_families["ipv6-unicast"]):
        assert af.capability_orf_prefix_list_send is True
        assert af.capability_orf_prefix_list_receive is True
        assert af.conditionally_advertise_advertise_map == "ADV"
        assert af.conditionally_advertise_exist_map is None
        assert af.conditionally_advertise_non_exist_map == "NOEX"
        assert af.nexthop_local_unchanged is True
        assert af.prefix_list_import == "PL-IN"
        assert af.maximum_prefix_out == 50


def test_af_leaves_default_off():
    parsed = get_bgp_mapper("1.5").parse_config({"protocols": {"bgp": {
        "peer-group": {"PG": {"address-family": {"ipv4-unicast": {}}}},
    }}})
    af = BgpConfig(**parsed).peer_groups[0].address_families["ipv4-unicast"]
    assert (af.capability_orf_prefix_list_send, af.capability_orf_prefix_list_receive,
            af.nexthop_local_unchanged) == (False, False, False)
    assert af.conditionally_advertise_advertise_map is None


@pytest.mark.parametrize("version", VERSIONS)
def test_interface_leaf_deletes(version):
    builder = BgpBatchBuilder(version)
    for leaf in ("remote_as", "peer_group", "v6only", "v6only_remote_as", "v6only_peer_group"):
        getattr(builder, f"delete_neighbor_interface_{leaf}")("eth1")
    base = ["protocols", "bgp", "neighbor", "eth1", "interface"]
    assert [(op["op"], op["path"]) for op in builder.get_operations()] == [
        ("delete", base + ["remote-as"]),
        ("delete", base + ["peer-group"]),
        ("delete", base + ["v6only"]),
        ("delete", base + ["v6only", "remote-as"]),
        ("delete", base + ["v6only", "peer-group"]),
    ]


def _vrf_tree():
    return {
        "protocols": {"bgp": {"system-as": "65000"}},
        "vrf": {"name": {
            "T-W": {"table": "101", "protocols": {"bgp": {"system-as": "65000"}}},
            "T-V": {"table": "100", "protocols": {"bgp": {}}},
            "T-X": {"table": "102", "protocols": {"ospf": {}}},
            "T-Y": {"table": "103"},
        }},
    }


@pytest.mark.parametrize("version", VERSIONS)
def test_dependent_vrfs_lists_vrfs_with_their_own_bgp(version):
    model = BgpConfig(**get_bgp_mapper(version).parse_config(_vrf_tree()))
    # A bare `protocols bgp` node counts: the router still refuses the delete.
    assert model.dependent_vrfs == ["T-V", "T-W"]


@pytest.mark.parametrize("tree", [{}, {"protocols": {"bgp": {}}}, {"vrf": {"name": {}}}, {"vrf": {"name": {"A": None}}}])
def test_dependent_vrfs_empty_without_vrf_bgp(tree):
    assert BgpConfig(**get_bgp_mapper("1.5").parse_config(tree)).dependent_vrfs == []


def test_vrf_bgp_read_has_no_dependent_vrfs():
    from vyos_mappers.vrf.config_parse import parse_bgp_summary
    summary = parse_bgp_summary(
        _vrf_tree()["vrf"]["name"]["T-W"]["protocols"], get_bgp_mapper("1.5"),
        {"srv6": {"locator": {"LOC2": {}, "LOC1": {}}}},
        {"dummy": {"dum0": {"address": ["192.0.2.9/32", "2001:db8::9/128"]}}},
    )
    assert summary["config"]["dependent_vrfs"] == []
    # The pick lists below a VRF are the router's (global trees).
    assert summary["config"]["srv6_locator_names"] == ["LOC1", "LOC2"]
    assert summary["config"]["local_addresses"] == ["192.0.2.9", "2001:db8::9"]


@pytest.mark.parametrize("getter", [
    "get_neighbor_remote_as", "get_peer_group_remote_as",
    "get_neighbor_interface_remote_as", "get_neighbor_interface_v6only_remote_as",
])
def test_remote_as_auto_per_getter(getter):
    with pytest.raises(ValueError, match="remote-as auto is not supported on this device"):
        getattr(get_bgp_mapper("1.4"), getter)("X", "auto")
    assert getattr(get_bgp_mapper("1.5"), getter)("X", "auto")[-1] == "auto"


def test_remote_as_auto_gate_reads_the_mapper(monkeypatch):
    from vyos_mappers.bgp.bgp_versions.v1_5 import BgpMapperV1_5
    monkeypatch.delattr(BgpMapperV1_5, "get_neighbor_remote_as_auto")
    with pytest.raises(ValueError, match="remote-as auto"):
        get_bgp_mapper("1.5").get_peer_group_remote_as("PG", "auto")
    assert BgpBatchBuilder("1.5").get_capabilities()["features"]["remote_as_auto"] == {"supported": False}
