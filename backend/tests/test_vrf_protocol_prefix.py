"""VRF protocol ops reuse the global protocol builder with a VRF path prefix."""

import pytest

from vyos_builders.bgp.bgp_batch_builder import BgpBatchBuilder
from vyos_builders.ospf.ospf_batch_builder import OspfBatchBuilder
from vyos_builders.vrf.vrf_batch_builder import VrfBatchBuilder
from vyos_builders.vrf.vrf_protocol import ArityError, parse_vrf_protocol_op


def test_parse_prefers_ospfv3_over_ospf():
    assert parse_vrf_protocol_op("set_vrf_ospfv3_area") == ("set", "ospfv3", "area")
    assert parse_vrf_protocol_op("set_vrf_ospf_area") == ("set", "ospf", "area")
    assert parse_vrf_protocol_op("set_vrf_ospf") == ("set", "ospf", None)
    assert parse_vrf_protocol_op("set_vrf_description") is None


def test_ospf_area_is_global_path_with_vrf_prefix():
    global_ops = OspfBatchBuilder("1.5").set_area("0").get_operations()
    vrf = VrfBatchBuilder("1.5")
    vrf.set_vrf_ospf_area("blue", "0")
    assert vrf.get_operations() == [
        {"op": op["op"], "path": ["vrf", "name", "blue"] + op["path"]}
        for op in global_ops
    ]


def test_ospf_root_enable():
    vrf = VrfBatchBuilder("1.5")
    vrf.set_vrf_ospf("blue")
    assert vrf.get_operations() == [
        {"op": "set", "path": ["vrf", "name", "blue", "protocols", "ospf"]}
    ]


def test_bgp_neighbor_reuses_global_builder():
    global_ops = BgpBatchBuilder("1.5").set_neighbor("192.0.2.1").get_operations()
    vrf = VrfBatchBuilder("1.5")
    vrf.set_vrf_bgp_neighbor("blue", "192.0.2.1")
    assert vrf.get_operations() == [
        {"op": op["op"], "path": ["vrf", "name", "blue"] + op["path"]}
        for op in global_ops
    ]


def test_unknown_protocol_suffix_raises():
    vrf = VrfBatchBuilder("1.5")
    with pytest.raises(AttributeError):
        vrf.set_vrf_ospf_not_a_real_op("blue")


def test_private_mapper_helpers_are_not_ops():
    vrf = VrfBatchBuilder("1.5")
    with pytest.raises(AttributeError):
        getattr(vrf, "set_vrf_bgp_base")
    with pytest.raises(AttributeError):
        getattr(vrf, "set_vrf_bgp_REDIST")


def test_ui_schema_protocol_ops_resolve():
    from pathlib import Path
    import re

    root = Path(__file__).resolve().parents[2] / "frontend" / "src" / "components" / "vrf" / "schema"
    ops = set()
    del_ops = set()
    for path in root.glob("*.ts"):
        text = path.read_text()
        # A delOp is only ever sent as delete_<op>; every other op name is
        # sent as set_ and (clearing the field or entity) delete_.
        for del_prefix, op in re.findall(r"(delOp:\s*\")?(vrf_(?:bgp|ospf|ospfv3)[a-z0-9_]*)", text):
            (del_ops if del_prefix else ops).add(op)
    builder = VrfBatchBuilder("1.5")
    missing = []
    names = [verb + op for op in sorted(ops) for verb in ("set_", "delete_")]
    names += ["delete_" + op for op in sorted(del_ops - ops)]
    for name in names:
        try:
            getattr(builder, name)
        except AttributeError:
            missing.append(name)
    assert missing == []


def test_valued_leaf_deletes_use_parent_node():
    """SchemaEditor number/select clear sends vrf,entity without the leaf."""
    cases = [
        (
            "delete_vrf_ospfv3_area_type_stub_default_cost",
            "0",
            ["vrf", "name", "blue", "protocols", "ospfv3", "area", "0", "area-type", "stub", "default-cost"],
        ),
        (
            "delete_vrf_ospfv3_area_type_nssa_default_cost",
            "0",
            ["vrf", "name", "blue", "protocols", "ospfv3", "area", "0", "area-type", "nssa", "default-cost"],
        ),
        (
            "delete_vrf_ospf_area_type_stub_default_cost",
            "0",
            ["vrf", "name", "blue", "protocols", "ospf", "area", "0", "area-type", "stub", "default-cost"],
        ),
        (
            "delete_vrf_ospf_area_type_nssa_default_cost",
            "0",
            ["vrf", "name", "blue", "protocols", "ospf", "area", "0", "area-type", "nssa", "default-cost"],
        ),
        (
            "delete_vrf_ospf_area_type_nssa_translate",
            "0",
            ["vrf", "name", "blue", "protocols", "ospf", "area", "0", "area-type", "nssa", "translate"],
        ),
    ]
    for method, entity, path in cases:
        vrf = VrfBatchBuilder("1.5")
        getattr(vrf, method)("blue", entity)
        assert vrf.get_operations() == [{"op": "delete", "path": path}], method


def test_parent_node_delete_when_leaf_omitted():
    cases = [
        (
            "delete_vrf_ospf_area_range_cost",
            "0,10.0.0.0/16",
            ["vrf", "name", "blue", "protocols", "ospf", "area", "0", "range", "10.0.0.0/16", "cost"],
        ),
        (
            "delete_vrf_ospf_redistribute_metric",
            "bgp",
            ["vrf", "name", "blue", "protocols", "ospf", "redistribute", "bgp", "metric"],
        ),
        (
            "delete_vrf_ospf_neighbor_priority",
            "192.0.2.1",
            ["vrf", "name", "blue", "protocols", "ospf", "neighbor", "192.0.2.1", "priority"],
        ),
        (
            "delete_vrf_ospfv3_area_range_cost",
            "0,2001:db8::/64",
            ["vrf", "name", "blue", "protocols", "ospfv3", "area", "0", "range", "2001:db8::/64", "cost"],
        ),
        (
            "delete_vrf_bgp_neighbor_timers_keepalive",
            "192.0.2.1",
            ["vrf", "name", "blue", "protocols", "bgp", "neighbor", "192.0.2.1", "timers", "keepalive"],
        ),
    ]
    for method, entity, path in cases:
        vrf = VrfBatchBuilder("1.5")
        getattr(vrf, method)("blue", entity)
        assert vrf.get_operations() == [{"op": "delete", "path": path}], method


def test_set_op_with_only_a_delete_getter_is_not_an_arity_error():
    """No value can fit a set whose only VRF path is a delete path."""
    with pytest.raises(AttributeError) as err:
        VrfBatchBuilder("2026.09.23-0027-rolling").set_vrf_bgp_af_distance("blue", "x")
    assert not isinstance(err.value, ArityError)


def test_bgp_l2vpn_evpn_toggle_still_takes_the_address_family():
    """The VRF BGP screen sends the address family to global ops that fix it (#1507)."""
    vrf = VrfBatchBuilder("1.5")
    vrf.set_vrf_bgp_af_l2vpn_evpn_advertise_all_vni("blue", "l2vpn-evpn")
    assert vrf.get_operations() == [{"op": "set", "path": [
        "vrf", "name", "blue", "protocols", "bgp", "address-family", "l2vpn-evpn", "advertise-all-vni",
    ]}]


@pytest.mark.parametrize("name, message", [
    ("set_vrf_isis_te_export", "takes no value"),
    ("set_vrf_ospf_log_adjacency_changes", "takes no value"),
    ("set_vrf_ospfv3_log_adjacency_changes", "takes no value"),
    # The protocol roots, BGP included.
    ("set_vrf_isis", "takes no value"),
    ("delete_vrf_isis", "takes no value"),
    ("delete_vrf_ospf", "takes no value"),
    ("delete_vrf_ospfv3", "takes no value"),
    ("delete_vrf_bgp", "takes no value"),
    # A delete goes on to the VRF mapper, which has no path the value fits.
    ("delete_vrf_ospf_distance_ospf", "has the wrong number of comma-separated values"),
    ("delete_vrf_ospf_graceful_restart", "has the wrong number of comma-separated values"),
    ("delete_vrf_ospfv3_distance_ospfv3", "has the wrong number of comma-separated values"),
    # Static and service features: the root, a builder op, and a leaf path.
    ("delete_vrf_static", "takes no value"),
    ("delete_vrf_dhcp", "takes no value"),
    ("delete_vrf_dhcpv6", "takes no value"),
    ("delete_vrf_failover", "takes no value"),
    ("delete_vrf_rpki", "takes no value"),
    ("set_vrf_rpki", "takes no value"),
    ("set_vrf_dhcp_disable", "takes no value"),
    ("delete_vrf_dhcp_ha_mode", "takes no value"),
    ("delete_vrf_dhcpv6_preference", "takes no value"),
    ("delete_vrf_rpki_expire_interval", "takes no value"),
    ("delete_vrf_dhcp_dynamic_dns_update_dns_server", "takes no value"),
])
def test_value_on_a_valueless_op_is_not_dropped(name, message):
    """Dropping it would delete or set the whole node instead of the leaf asked for."""
    vrf = VrfBatchBuilder("1.5")
    with pytest.raises(ArityError, match=f"^Operation {name} {message}$"):
        getattr(vrf, name)("blue", "extra")
    assert vrf.get_operations() == []


def test_vrf_isis_lfa_tagged_nodes_round_trip():
    """The tiebreaker, priority-limit and prefix-list tags are op values."""
    lfa = ["vrf", "name", "blue", "protocols", "isis", "fast-reroute", "lfa"]
    cases = [
        ("set_vrf_isis_frr_lfa_tiebreaker_index", "downstream,1,level-2",
         lfa + ["local", "tiebreaker", "downstream", "index", "1", "level-2"]),
        ("delete_vrf_isis_frr_lfa_tiebreaker_index_all_levels", "downstream,1",
         lfa + ["local", "tiebreaker", "downstream", "index", "1"]),
        ("set_vrf_isis_frr_lfa_remote_prefix_list_all_levels", "FOO", lfa + ["remote", "prefix-list", "FOO"]),
        ("set_vrf_isis_frr_lfa_remote_prefix_list", "FOO,level-2", lfa + ["remote", "prefix-list", "FOO", "level-2"]),
        ("delete_vrf_isis_frr_lfa_remote_prefix_list_all_levels", "FOO", lfa + ["remote", "prefix-list", "FOO"]),
    ]
    for method, value, path in cases:
        vrf = VrfBatchBuilder("1.5")
        getattr(vrf, method)("blue", value)
        assert vrf.get_operations() == [{"op": method.split("_", 1)[0], "path": path}], method
    # A missing index is a node name, not the leaf value: a 400, never a
    # widened delete of every index (or a dummy `_` on the device).
    vrf = VrfBatchBuilder("1.5")
    with pytest.raises(ArityError):
        vrf.delete_vrf_isis_frr_lfa_tiebreaker_index_all_levels("blue", "downstream")
    assert vrf.get_operations() == []
