"""VRF OSPFv3 ops run the global OSPFv3 builder; there is no VRF OSPFv3 mapper.

``vrf name <vrf> protocols ospfv3`` is the global OSPFv3 tree on both labs,
with the same leaves on 1.4 and 1.5. The copied VRF mapper is gone: every op
it served is a global builder op that queues the path the copy built, and the
paths it built that no lab has are not ops any more.
"""

import importlib.util

import pytest

from vyos_builders.ospfv3.ospfv3_batch_builder import Ospfv3BatchBuilder
from vyos_builders.vrf.vrf_batch_builder import VrfBatchBuilder
from vyos_builders.vrf.vrf_protocol import DEFAULT_VRF_ONLY, NOT_IN_VRF_TREE, vrf_protocol_capabilities
from vyos_mappers import CommandMapperRegistry
from tests.kept_separator_detail import kept_separator_detail

PREFIX = ["vrf", "name", "T-V", "protocols", "ospfv3"]
VERSIONS = ["1.4.3", "2026.09.23-0027-rolling"]

#: (suffix, set value, delete value, path the removed VRF getter built under
#: the VRF OSPFv3 node). The set op queues that path. The delete op queues it
#: too, without the leaf value when the delete does not take it.
MOVED = [
    ("router_id", "192.0.2.1", None, ["parameters", "router-id", "192.0.2.1"]),
    ("area", "0", "0", ["area", "0"]),
    ("area_type_stub", "0", "0", ["area", "0", "area-type", "stub"]),
    ("area_type_nssa", "0", "0", ["area", "0", "area-type", "nssa"]),
    ("area_range", "0,2001:db8::/64", "0,2001:db8::/64", ["area", "0", "range", "2001:db8::/64"]),
    ("area_range_advertise", "0,2001:db8::/64", "0,2001:db8::/64",
     ["area", "0", "range", "2001:db8::/64", "advertise"]),
    ("area_range_not_advertise", "0,2001:db8::/64", "0,2001:db8::/64",
     ["area", "0", "range", "2001:db8::/64", "not-advertise"]),
    ("area_export_list", "0,ACL6", "0", ["area", "0", "export-list", "ACL6"]),
    ("area_import_list", "0,ACL6", "0", ["area", "0", "import-list", "ACL6"]),
    ("area_type_stub_no_summary", "0", "0", ["area", "0", "area-type", "stub", "no-summary"]),
    ("area_type_nssa_no_summary", "0", "0", ["area", "0", "area-type", "nssa", "no-summary"]),
    ("area_type_nssa_default_information_originate", "0", "0",
     ["area", "0", "area-type", "nssa", "default-information-originate"]),
    ("auto_cost_reference_bandwidth", "100", None, ["auto-cost", "reference-bandwidth", "100"]),
    ("default_information_originate", None, None, ["default-information", "originate"]),
    ("default_information_originate_always", None, None, ["default-information", "originate", "always"]),
    ("default_information_originate_metric", "10", None, ["default-information", "originate", "metric", "10"]),
    ("default_information_originate_metric_type", "2", None,
     ["default-information", "originate", "metric-type", "2"]),
    ("default_information_originate_route_map", "RM", None,
     ["default-information", "originate", "route-map", "RM"]),
    ("distance_global", "110", None, ["distance", "global", "110"]),
    ("distance_ospfv3_external", "110", None, ["distance", "ospfv3", "external", "110"]),
    ("distance_ospfv3_inter_area", "110", None, ["distance", "ospfv3", "inter-area", "110"]),
    ("distance_ospfv3_intra_area", "110", None, ["distance", "ospfv3", "intra-area", "110"]),
    ("graceful_restart", None, None, ["graceful-restart"]),
    ("graceful_restart_grace_period", "120", None, ["graceful-restart", "grace-period", "120"]),
    ("graceful_restart_helper_enable", None, None, ["graceful-restart", "helper", "enable"]),
    # A multi leaf: the delete names the router ID it removes.
    ("graceful_restart_helper_enable_router_id", "192.0.2.1", "192.0.2.1",
     ["graceful-restart", "helper", "enable", "router-id", "192.0.2.1"]),
    ("graceful_restart_helper_planned_only", None, None, ["graceful-restart", "helper", "planned-only"]),
    ("graceful_restart_helper_supported_grace_time", "100", None,
     ["graceful-restart", "helper", "supported-grace-time", "100"]),
    ("graceful_restart_helper_lsa_check_disable", None, None, ["graceful-restart", "helper", "lsa-check-disable"]),
    ("interface", "eth0", "eth0", ["interface", "eth0"]),
    ("interface_area", "eth0,0", "eth0", ["interface", "eth0", "area", "0"]),
    ("interface_bfd", "eth0", "eth0", ["interface", "eth0", "bfd"]),
    ("interface_bfd_profile", "eth0,BFD", "eth0", ["interface", "eth0", "bfd", "profile", "BFD"]),
    ("interface_cost", "eth0,10", "eth0", ["interface", "eth0", "cost", "10"]),
    ("interface_dead_interval", "eth0,40", "eth0", ["interface", "eth0", "dead-interval", "40"]),
    ("interface_hello_interval", "eth0,10", "eth0", ["interface", "eth0", "hello-interval", "10"]),
    ("interface_ifmtu", "eth0,1500", "eth0", ["interface", "eth0", "ifmtu", "1500"]),
    ("interface_instance_id", "eth0,1", "eth0", ["interface", "eth0", "instance-id", "1"]),
    ("interface_mtu_ignore", "eth0", "eth0", ["interface", "eth0", "mtu-ignore"]),
    ("interface_network", "eth0,broadcast", "eth0", ["interface", "eth0", "network", "broadcast"]),
    ("interface_passive", "eth0", "eth0", ["interface", "eth0", "passive"]),
    ("interface_priority", "eth0,1", "eth0", ["interface", "eth0", "priority", "1"]),
    ("interface_retransmit_interval", "eth0,5", "eth0", ["interface", "eth0", "retransmit-interval", "5"]),
    ("interface_transmit_delay", "eth0,1", "eth0", ["interface", "eth0", "transmit-delay", "1"]),
    ("log_adjacency_changes", None, None, ["log-adjacency-changes"]),
    ("log_adjacency_changes_detail", None, None, ["log-adjacency-changes", "detail"]),
    ("redistribute", "bgp", "bgp", ["redistribute", "bgp"]),
    ("redistribute_route_map", "bgp,RM", "bgp", ["redistribute", "bgp", "route-map", "RM"]),
    ("redistribute_metric", "bgp,10", "bgp", ["redistribute", "bgp", "metric", "10"]),
    ("redistribute_metric_type", "bgp,2", "bgp", ["redistribute", "bgp", "metric-type", "2"]),
]

#: Suffixes of removed getters whose path neither lab has (#1669 and the
#: siblings the path walk found), and of the ``area_area_type_*`` second names
#: of the ``area_type_*`` leaves. ``parameters_router_id`` was a second name
#: of the global ``router_id`` op.
REMOVED_SUFFIXES = [
    "parameters_router_id",
    "area_type_stub_default_cost",
    "area_type_nssa_default_cost",
    "area_area_type_stub_default_cost",
    "area_area_type_nssa_default_cost",
    "area_range_cost",
    "timers_throttle_spf_delay",
    "timers_throttle_spf_initial_holdtime",
    "timers_throttle_spf_max_holdtime",
    "area_area_type_stub",
    "area_area_type_stub_no_summary",
    "area_area_type_nssa",
    "area_area_type_nssa_no_summary",
    "area_area_type_nssa_default_information_originate",
]


def _run(version: str, op: str, value):
    builder = VrfBatchBuilder(version)
    args = ("T-V",) if value is None else ("T-V", value)
    getattr(builder, op)(*args)
    return [(o["op"], o["path"]) for o in builder.get_operations()]


@pytest.mark.parametrize("version", VERSIONS)
def test_vrf_builder_has_no_ospfv3_mapper(version):
    assert "vrf_ospfv3" not in CommandMapperRegistry._features
    assert importlib.util.find_spec("vyos_mappers.vrf.vrf_ospfv3") is None
    assert "vrf_ospfv3" not in VrfBatchBuilder(version).mappers


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("suffix, set_value, delete_value, path", MOVED, ids=[row[0] for row in MOVED])
def test_removed_getter_path_is_what_the_global_builder_queues(version, suffix, set_value, delete_value, path):
    """The device receives the path the removed VRF getter built."""
    assert hasattr(Ospfv3BatchBuilder, f"set_{suffix}") and hasattr(Ospfv3BatchBuilder, f"delete_{suffix}")
    assert _run(version, f"set_vrf_ospfv3_{suffix}", set_value) == [("set", PREFIX + path)]
    delete_path = path if delete_value == set_value else path[:-1]
    assert _run(version, f"delete_vrf_ospfv3_{suffix}", delete_value) == [("delete", PREFIX + delete_path)]


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("area", ["x", "1.2.3", "4294967296"])
@pytest.mark.parametrize("op", ["delete_vrf_ospfv3_area_type_stub", "delete_vrf_ospfv3_area_type_nssa"])
def test_area_type_delete_checks_the_area_id(version, op, area):
    """The global builder checks the area ID the removed fallback getter passed through."""
    builder = VrfBatchBuilder(version)
    with pytest.raises(ValueError, match="^area_id must be 0-4294967295 or an IPv4 address$"):
        getattr(builder, op)("T-V", area)
    assert builder.get_operations() == []


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("verb", ["set", "delete"])
@pytest.mark.parametrize("suffix", REMOVED_SUFFIXES)
def test_removed_path_is_not_an_op(version, verb, suffix):
    builder = VrfBatchBuilder(version)
    with pytest.raises(AttributeError):
        getattr(builder, f"{verb}_vrf_ospfv3_{suffix}")
    # Nor under the doubled prefix the old getter names also answered to.
    with pytest.raises(AttributeError):
        getattr(builder, f"{verb}_vrf_ospfv3_ospfv3_{suffix}")


@pytest.mark.parametrize("op", [
    "delete_vrf_ospfv3_auto_cost_reference_bandwidth",
    "delete_vrf_ospfv3_distance_global",
    "delete_vrf_ospfv3_graceful_restart_grace_period",
])
def test_delete_of_a_single_value_leaf_takes_no_value(op):
    """The global delete names the leaf; the copied getter also took its value."""
    builder = VrfBatchBuilder("1.5")
    with pytest.raises(ValueError, match=f"^Operation {op} takes no value$"):
        getattr(builder, op)("T-V", "100")
    assert builder.get_operations() == []


@pytest.mark.parametrize("version", VERSIONS + ["1.4", "1.5"])
def test_vrf_capabilities_are_the_global_ones(version):
    """The VRF OSPFv3 tab reads the global builder's capabilities.

    Every leaf of the global builder committed below a VRF on both labs, so
    no flag is turned off there.
    """
    vrf = VrfBatchBuilder(version).get_capabilities()["ospfv3"]
    assert "ospfv3" not in DEFAULT_VRF_ONLY and "ospfv3" not in NOT_IN_VRF_TREE
    assert vrf == Ospfv3BatchBuilder(version).get_capabilities()
    assert vrf == vrf_protocol_capabilities("ospfv3", version)


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("verb", ["set", "delete"])
@pytest.mark.parametrize("name", ["eth 0", "eth'0", 'eth"0', "eth0\x07"])
def test_interface_name_is_checked_below_a_vrf(version, verb, name):
    """The VRF op runs the global builder, so the global mapper checks the name."""
    builder = VrfBatchBuilder(version)
    with pytest.raises(ValueError, match="^interface must be an interface name$"):
        getattr(builder, f"{verb}_vrf_ospfv3_interface")("T-V", name)
    assert builder.get_operations() == []


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("verb", ["set", "delete"])
def test_extra_part_on_an_interface_op_names_the_value_count(version, verb):
    builder = VrfBatchBuilder(version)
    op = f"{verb}_vrf_ospfv3_interface"
    with pytest.raises(ValueError) as error:
        getattr(builder, op)("T-V", "eth0,eth1")
    assert str(error.value) == kept_separator_detail(op, 1, "interface must be an interface name")
    assert builder.get_operations() == []


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("verb", ["set", "delete"])
def test_existing_interface_outside_the_template_regex_passes_below_a_vrf(version, verb):
    builder = VrfBatchBuilder(version)
    getattr(builder, f"{verb}_vrf_ospfv3_interface")("T-V", "pim6reg")
    assert builder.get_operations() == [{"op": verb, "path": PREFIX + ["interface", "pim6reg"]}]
