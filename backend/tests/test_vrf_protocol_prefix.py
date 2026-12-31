"""VRF protocol ops reuse the global protocol builder with a VRF path prefix."""

import pytest

from vyos_builders.bgp.bgp_batch_builder import BgpBatchBuilder
from vyos_builders.dhcp_server.dhcp_server_batch_builder import DHCPServerBatchBuilder
from vyos_builders.ospf.ospf_batch_builder import OspfBatchBuilder
from vyos_builders.vrf.vrf_batch_builder import VrfBatchBuilder
from vyos_builders.vrf.vrf_protocol import ArityError, parse_vrf_protocol_op

from tests.kept_separator_detail import kept_separator_detail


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
    for path in root.glob("*.ts"):
        # Every op name is sent as set_ and (clearing the field or entity) delete_.
        ops.update(re.findall(r"vrf_(?:ospf|ospfv3)[a-z0-9_]*", path.read_text()))
    builder = VrfBatchBuilder("1.5")
    missing = []
    names = [verb + op for op in sorted(ops) for verb in ("set_", "delete_")]
    for name in names:
        try:
            getattr(builder, name)
        except AttributeError:
            missing.append(name)
    assert missing == []


def test_valued_leaf_deletes_use_parent_node():
    """A valued leaf's delete takes the entity, not the leaf value."""
    cases = [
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
    ]
    for method, entity, path in cases:
        vrf = VrfBatchBuilder("1.5")
        getattr(vrf, method)("blue", entity)
        assert vrf.get_operations() == [{"op": "delete", "path": path}], method


@pytest.mark.parametrize("name", [
    "set_vrf_bgp_system_as_delete",
    "set_vrf_bgp_timers_keepalive_delete",
    "delete_vrf_bgp_system_as_delete",
    "set_vrf_ospf_area_delete",
])
def test_delete_getter_names_are_not_ops(name):
    """A ``_delete`` path is never an op name, and a set never takes one (#1876)."""
    with pytest.raises(AttributeError) as err:
        getattr(VrfBatchBuilder("2026.09.23-0027-rolling"), name)
    assert not isinstance(err.value, ArityError)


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
    # BGP has no VRF mapper either: its valueless ops refuse a value too,
    # the address family the old VRF BGP screen sent included.
    ("set_vrf_bgp_af_l2vpn_evpn_advertise_default_gw", "takes no value"),
    ("set_vrf_bgp_parameters_log_neighbor_changes", "takes no value"),
    ("delete_vrf_bgp_parameters_bestpath", "takes no value"),
    # OSPF and OSPFv3 have no VRF mapper; the global builder refuses the value.
    ("delete_vrf_ospfv3_distance_ospfv3", "takes no value"),
    ("delete_vrf_ospf_distance_ospf", "takes no value"),
    ("delete_vrf_ospf_graceful_restart", "takes no value"),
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
    ("delete_vrf_dhcpv6_global_parameters", "takes no value"),
])
def test_value_on_a_valueless_op_is_not_dropped(name, message):
    """Dropping it would delete or set the whole node instead of the leaf asked for."""
    vrf = VrfBatchBuilder("1.5")
    with pytest.raises(ArityError, match=f"^Operation {name} {message}$"):
        getattr(vrf, name)("blue", "extra")
    assert vrf.get_operations() == []


def test_a_delete_that_runs_the_global_set_names_the_value_count_too(monkeypatch):
    """The placeholder it passes for the set's last value is not one of the parts."""
    def refuse(_self, name, algorithm):
        assert algorithm == "_"
        raise ValueError(f"tsig-key {name} is refused")

    monkeypatch.setattr(DHCPServerBatchBuilder, "set_ddns_tsig_key_algorithm", refuse)
    op = "delete_vrf_dhcp_ddns_tsig_key_algorithm"
    with pytest.raises(ArityError) as extra:
        getattr(VrfBatchBuilder("1.5"), op)("blue", "K1,x")
    assert str(extra.value) == kept_separator_detail(op, 1, "tsig-key K1,x is refused")
    with pytest.raises(ValueError, match="^tsig-key K1 is refused$") as plain:
        getattr(VrfBatchBuilder("1.5"), op)("blue", "K1")
    assert not isinstance(plain.value, ArityError)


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
