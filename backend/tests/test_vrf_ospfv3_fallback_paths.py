"""VRF OSPFv3 ops run the global OSPFv3 builder; the VRF mapper only holds fallbacks.

``vrf name <vrf> protocols ospfv3`` is the global OSPFv3 tree on both labs,
with the same leaves on 1.4 and 1.5. The copied VRF mapper is gone: every op
it duplicated is served by the global builder with the path the copy built,
and the paths it built that no lab has are not ops any more.
"""

import inspect

import pytest

from vyos_builders.ospfv3.ospfv3_batch_builder import Ospfv3BatchBuilder
from vyos_builders.vrf.vrf_batch_builder import VrfBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.base import BaseFeatureMapper
from vyos_mappers.vrf.vrf_ospfv3 import VrfOspfv3Mapper

PREFIX = ["vrf", "name", "T-V", "protocols", "ospfv3"]
VERSIONS = ["1.4.3", "2026.09.23-0027-rolling"]

#: (op, value, verb, path under the VRF OSPFv3 node): one row per op the VRF
#: mapper serves because the global builder has no method of that name.
FALLBACK_OPS = [
    ("delete_vrf_ospfv3_area_type_stub", "0", "delete", ["area", "0", "area-type", "stub"]),
    ("delete_vrf_ospfv3_area_type_nssa", "0", "delete", ["area", "0", "area-type", "nssa"]),
    ("set_vrf_ospfv3_parameters_router_id", "192.0.2.1", "set", ["parameters", "router-id", "192.0.2.1"]),
    ("delete_vrf_ospfv3_parameters_router_id", None, "delete", ["parameters", "router-id"]),
]

#: Getters that repeat a path the global builder owns for both verbs, kept
#: because the VRF OSPFv3 schema sends the leaf under this op name
#: (``vrf_ospfv3_parameters_router_id``; the global op is ``router_id``).
SCREEN_NAMED = {"get_ospfv3_parameters_router_id"}

#: (suffix, set value, delete value, path the removed ``get_ospfv3_<suffix>``
#: built under the VRF OSPFv3 node). The set op queues that path. The delete
#: op queues it too, without the leaf value when the delete does not take it.
MOVED = [
    ("area", "0", "0", ["area", "0"]),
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

#: Set half of the two area types: the global builder sets them, the VRF
#: mapper deletes them (FALLBACK_OPS).
MOVED_SET_ONLY = [
    ("area_type_stub", "0", ["area", "0", "area-type", "stub"]),
    ("area_type_nssa", "0", ["area", "0", "area-type", "nssa"]),
]

#: Suffixes of removed getters whose path neither lab has (#1669 and the
#: siblings the path walk found), and of the ``area_area_type_*`` second names
#: of the ``area_type_*`` leaves.
REMOVED_SUFFIXES = [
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
def test_registry_returns_the_base_mapper(version):
    assert CommandMapperRegistry._features["vrf_ospfv3"] is VrfOspfv3Mapper
    mapper = CommandMapperRegistry.get_mapper("vrf_ospfv3", version)
    assert isinstance(mapper, BaseFeatureMapper)
    assert type(mapper) is VrfOspfv3Mapper
    assert mapper.version == version


def test_mapper_has_no_init_or_version_check():
    assert "__init__" not in vars(VrfOspfv3Mapper)
    source = inspect.getsource(VrfOspfv3Mapper)
    assert "self.version" not in source
    assert '"1.4"' not in source and '"1.5"' not in source


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("op, value, verb, path", FALLBACK_OPS, ids=[row[0] for row in FALLBACK_OPS])
def test_fallback_op_builds_its_path(version, op, value, verb, path):
    assert _run(version, op, value) == [(verb, PREFIX + path)]


def test_every_mapper_path_has_a_fallback_row():
    covered = {tuple(path) for _op, _value, _verb, path in FALLBACK_OPS}
    mapper = VrfOspfv3Mapper("1.5")
    for name, method in inspect.getmembers(mapper, inspect.ismethod):
        if not name.startswith("get_"):
            continue
        params = list(inspect.signature(method).parameters)[1:]
        samples = {"area": "0", "value": "192.0.2.1"}
        path = method("T-V", *[samples[p] for p in params])
        assert tuple(path[len(PREFIX):]) in covered, name


def _global_paths(version: str):
    """CLI paths (under ``protocols ospfv3``) each global builder op queues,
    keyed by verb. A leaf value is the first sample the op's value check takes."""
    samples = {"area_id": "0", "prefix": "2001:db8::/64", "iface": "eth0", "protocol": "bgp"}
    values = ("192.0.2.1", "100", "2", "broadcast")
    paths = {"set": set(), "delete": set()}
    for name, _ in inspect.getmembers(Ospfv3BatchBuilder, inspect.isfunction):
        verb = name.split("_", 1)[0]
        if verb not in paths:
            continue
        params = list(inspect.signature(getattr(Ospfv3BatchBuilder, name)).parameters)[1:]
        queued = []
        for value in values:
            builder = Ospfv3BatchBuilder(version)
            try:
                getattr(builder, name)(*[samples.get(p, value) for p in params])
            except ValueError:
                continue
            queued = builder.get_operations()
            break
        assert queued, name
        for op in queued:
            paths[op["op"]].add(tuple(op["path"][2:]))
    return paths


@pytest.mark.parametrize("version", VERSIONS)
def test_mapper_holds_only_paths_the_global_builder_lacks(version):
    """VRF dispatch tries the global builder first, so a VRF OSPFv3 path the
    global builder queues for both verbs is a second owner. Compares the CLI
    paths, so a getter under another name than the global op is caught too."""
    glob = _global_paths(version)
    mapper = VrfOspfv3Mapper(version)
    duplicates = set()
    for name, method in inspect.getmembers(mapper, inspect.ismethod):
        if not name.startswith("get_"):
            continue
        params = list(inspect.signature(method).parameters)[1:]
        samples = {"area": "0", "value": "192.0.2.1"}
        path = tuple(method("T-V", *[samples[p] for p in params])[len(PREFIX):])
        delete_owned = path in glob["delete"] or (params[-1:] == ["value"] and path[:-1] in glob["delete"])
        # A ``_delete`` getter serves only the delete verb.
        set_owned = name.endswith("_delete") or path in glob["set"]
        if set_owned and delete_owned:
            duplicates.add(name)
    assert duplicates == SCREEN_NAMED


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("suffix, set_value, delete_value, path", MOVED, ids=[row[0] for row in MOVED])
def test_removed_getter_path_is_what_the_global_builder_queues(version, suffix, set_value, delete_value, path):
    """The device receives the path the removed VRF getter built."""
    assert hasattr(Ospfv3BatchBuilder, f"set_{suffix}") and hasattr(Ospfv3BatchBuilder, f"delete_{suffix}")
    assert not hasattr(VrfOspfv3Mapper, f"get_ospfv3_{suffix}")
    assert _run(version, f"set_vrf_ospfv3_{suffix}", set_value) == [("set", PREFIX + path)]
    delete_path = path if delete_value == set_value else path[:-1]
    assert _run(version, f"delete_vrf_ospfv3_{suffix}", delete_value) == [("delete", PREFIX + delete_path)]


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("suffix, value, path", MOVED_SET_ONLY, ids=[row[0] for row in MOVED_SET_ONLY])
def test_area_type_set_runs_the_global_builder(version, suffix, value, path):
    assert hasattr(Ospfv3BatchBuilder, f"set_{suffix}") and not hasattr(Ospfv3BatchBuilder, f"delete_{suffix}")
    assert not hasattr(VrfOspfv3Mapper, f"get_ospfv3_{suffix}")
    assert _run(version, f"set_vrf_ospfv3_{suffix}", value) == [("set", PREFIX + path)]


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
    with pytest.raises(ValueError, match=f"^Operation {op} has the wrong number of comma-separated values$"):
        getattr(builder, op)("T-V", "100")
    assert builder.get_operations() == []
