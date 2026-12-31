"""VRF OSPF ops run the global OSPF builder; there is no VRF OSPF mapper.

``vrf name <vrf> protocols ospf`` is the global OSPF tree on both labs (1.5
adds redistribute nhrp, retransmit-window and authentication null under the
same nodes). The copied VRF mapper is gone: the global OSPF mapper and its 1.5
subclass own every leaf, so the VRF capabilities and op gates read it and a
version string alone cannot turn a 1.5 leaf on. The leaves ospfd takes only in
the default VRF are refused below a VRF (``DEFAULT_VRF_ONLY``).
"""

import importlib.util
import inspect

import pytest

from vyos_builders.ospf.ospf_batch_builder import OspfBatchBuilder
from vyos_builders.vrf.vrf_batch_builder import VrfBatchBuilder
from vyos_builders.vrf.vrf_protocol import DEFAULT_VRF_ONLY, vrf_protocol_capabilities
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.ospf.ospf import OspfMapper
from vyos_mappers.ospf.ospf_versions.v1_5 import OspfMapperV1_5
from tests.kept_separator_detail import kept_separator_detail

PREFIX = ["vrf", "name", "T-V", "protocols", "ospf"]
VERSIONS = ["1.4", "1.4.3", "1.5", "2026.09.23-0027-rolling"]

NHRP_OPS = [
    ("set_vrf_ospf_redistribute", "nhrp", "set", PREFIX + ["redistribute", "nhrp"]),
    ("delete_vrf_ospf_redistribute", "nhrp", "delete", PREFIX + ["redistribute", "nhrp"]),
    ("set_vrf_ospf_redistribute_metric", "nhrp,10", "set", PREFIX + ["redistribute", "nhrp", "metric", "10"]),
    ("delete_vrf_ospf_redistribute_metric", "nhrp", "delete", PREFIX + ["redistribute", "nhrp", "metric"]),
]

#: (op, value, verb, path, versioned node) for the 1.5-only leaves.
V15_OPS = [
    ("set_vrf_ospf_interface_authentication_null", "eth0", "set",
     PREFIX + ["interface", "eth0", "authentication", "null"], "interface authentication null"),
    ("delete_vrf_ospf_area_virtual_link_authentication_null", "0,192.0.2.1", "delete",
     PREFIX + ["area", "0", "virtual-link", "192.0.2.1", "authentication", "null"],
     "virtual-link authentication null"),
    ("set_vrf_ospf_interface_retransmit_window", "eth0,50", "set",
     PREFIX + ["interface", "eth0", "retransmit-window", "50"], "interface retransmit-window"),
    ("delete_vrf_ospf_interface_retransmit_window", "eth0", "delete",
     PREFIX + ["interface", "eth0", "retransmit-window"], "interface retransmit-window"),
    ("set_vrf_ospf_area_virtual_link_retransmit_window", "0,192.0.2.1,50", "set",
     PREFIX + ["area", "0", "virtual-link", "192.0.2.1", "retransmit-window", "50"],
     "virtual-link retransmit-window"),
    ("delete_vrf_ospf_area_virtual_link_retransmit_window", "0,192.0.2.1", "delete",
     PREFIX + ["area", "0", "virtual-link", "192.0.2.1", "retransmit-window"],
     "virtual-link retransmit-window"),
]

#: Ops only the removed VRF mapper answered. The global screen sets an area
#: type per type, and the lab rejects each of the others alone: a bare md5
#: key-id, an md5-key delete under its key-id, and a single segment-routing
#: block label delete.
REMOVED_OPS = [
    "set_vrf_ospf_area_type",
    "set_vrf_ospf_area_virtual_link_authentication_md5_key_id",
    "delete_vrf_ospf_interface_authentication_md5_key_id_md5_key",
    "delete_vrf_ospf_area_virtual_link_authentication_md5_key_id_md5_key",
    "delete_vrf_ospf_segment_routing_global_block_low",
    "delete_vrf_ospf_segment_routing_global_block_high",
    "delete_vrf_ospf_segment_routing_local_block_low",
    "delete_vrf_ospf_segment_routing_local_block_high",
]


def _run(version: str, op: str, value=None):
    builder = VrfBatchBuilder(version)
    args = ("T-V",) if value is None else ("T-V", value)
    getattr(builder, op)(*args)
    return [(o["op"], o["path"]) for o in builder.get_operations()]


def _value(name: str):
    """A packed value for every parameter of the global op, or None."""
    count = len(inspect.signature(getattr(OspfBatchBuilder("1.5"), name)).parameters)
    return ",".join(["1"] * count) if count else None


def _ospf_capabilities(version: str):
    return VrfBatchBuilder(version).get_capabilities()["ospf"]


@pytest.mark.parametrize("version", VERSIONS)
def test_vrf_builder_has_no_ospf_mapper(version):
    assert "vrf_ospf" not in CommandMapperRegistry._features
    assert importlib.util.find_spec("vyos_mappers.vrf.vrf_ospf") is None
    assert "vrf_ospf" not in VrfBatchBuilder(version).mappers


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("op", REMOVED_OPS)
def test_fallback_only_op_is_not_an_op(version, op):
    with pytest.raises(AttributeError):
        getattr(VrfBatchBuilder(version), op)


@pytest.mark.parametrize("version", VERSIONS)
def test_area_type_runs_the_global_per_type_ops(version):
    assert _run(version, "set_vrf_ospf_area_type_nssa", "0") == [
        ("set", PREFIX + ["area", "0", "area-type", "nssa"]),
    ]
    assert _run(version, "delete_vrf_ospf_area_type", "0") == [("delete", PREFIX + ["area", "0", "area-type"])]


@pytest.mark.parametrize("version", VERSIONS)
def test_vrf_capabilities_are_the_global_ones_except_the_default_vrf_only_flags(version):
    vrf = _ospf_capabilities(version)
    glob = OspfBatchBuilder(version).get_capabilities()
    off = set(DEFAULT_VRF_ONLY["ospf"])
    assert off <= set(glob["features"])
    for flag, feature in glob["features"].items():
        expected = {**feature, "supported": False} if flag in off else feature
        assert vrf["features"][flag] == expected, flag
    assert set(vrf) == set(glob)
    assert vrf == vrf_protocol_capabilities("ospf", version)


@pytest.mark.parametrize("version", VERSIONS)
def test_old_vrf_ospf_flags_are_gone(version):
    features = VrfBatchBuilder(version).get_capabilities()["features"]
    assert "ospf_retransmit_window" not in features
    assert "ospf_redistribute_nhrp" not in features


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize(
    "flag, suffix",
    [(flag, suffix) for flag, suffixes in DEFAULT_VRF_ONLY["ospf"].items() for suffix in suffixes],
)
def test_default_vrf_only_sets_are_refused_and_deletes_build(version, flag, suffix):
    builder = VrfBatchBuilder(version)
    with pytest.raises(ValueError, match=f"^ospf {flag.replace('_', '-')} is not supported in a VRF$"):
        getattr(builder, f"set_vrf_ospf_{suffix}")("T-V", _value(f"set_{suffix}"))
    assert builder.get_operations() == []
    delete = f"delete_{suffix}"
    if hasattr(OspfBatchBuilder, delete):
        ops = _run(version, f"delete_vrf_ospf_{suffix}", _value(delete))
        assert ops and all(op == "delete" and path[:5] == PREFIX for op, path in ops)


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("flag", ["ldp_sync", "opaque_lsa", "mpls_te", "segment_routing"])
def test_default_vrf_only_flag_is_on_globally_and_off_below_a_vrf(version, flag):
    """Both labs fail the commit of these leaves below a VRF (router and
    interface ldp-sync, opaque-lsa and capability opaque, mpls-te,
    segment-routing); the global tree takes them."""
    assert OspfBatchBuilder(version).get_capabilities()["features"][flag]["supported"] is True
    assert _ospf_capabilities(version)["features"][flag]["supported"] is False
    assert flag in DEFAULT_VRF_ONLY["ospf"]


@pytest.mark.parametrize("version, expected", [
    ("1.4", False), ("1.4.3", False), ("1.5", True), ("2026.09.23-0027-rolling", True),
])
def test_nhrp_and_15_leaves_follow_the_global_capabilities(version, expected):
    features = _ospf_capabilities(version)["features"]
    assert ("nhrp" in features["redistribute"]["protocols"]) is expected
    assert features["interfaces"]["retransmit_window"] is expected
    assert features["virtual_links"]["retransmit_window"] is expected
    assert ("null" in features["interfaces"]["authentication_modes"]) is expected


@pytest.mark.parametrize("op, value, verb, path", NHRP_OPS, ids=[row[0] for row in NHRP_OPS])
def test_nhrp_ops_run_the_global_builder_on_1_5(op, value, verb, path):
    assert _run("1.5", op, value) == [(verb, path)]


@pytest.mark.parametrize("op, value, verb, path", NHRP_OPS, ids=[row[0] for row in NHRP_OPS])
def test_nhrp_ops_are_rejected_on_1_4(op, value, verb, path):
    with pytest.raises(ValueError, match="redistribute nhrp is not supported"):
        _run("1.4", op, value)


def test_nhrp_gate_reads_the_mapper_not_the_version(monkeypatch):
    """The 1.5 subclass without nhrp hides and rejects it on a 1.5 string; the
    shared class given nhrp allows it on a 1.4 string."""
    monkeypatch.setattr(OspfMapperV1_5, "redistribute_protocol_list", OspfMapper.redistribute_protocol_list)
    assert "nhrp" not in _ospf_capabilities("1.5")["features"]["redistribute"]["protocols"]
    for op, value, _verb, _path in NHRP_OPS:
        with pytest.raises(ValueError, match="redistribute nhrp is not supported"):
            _run("1.5", op, value)

    monkeypatch.setattr(OspfMapper, "_REDIST", OspfMapper._REDIST + ("nhrp",))
    assert "nhrp" in _ospf_capabilities("1.4")["features"]["redistribute"]["protocols"]
    for op, value, verb, path in NHRP_OPS:
        assert _run("1.4", op, value) == [(verb, path)]


@pytest.mark.parametrize("op, value, verb, path, node", V15_OPS, ids=[row[0] for row in V15_OPS])
def test_15_leaves_run_the_global_builder_on_1_5(op, value, verb, path, node):
    assert _run("1.5", op, value) == [(verb, path)]


@pytest.mark.parametrize("op, value, verb, path, node", V15_OPS, ids=[row[0] for row in V15_OPS])
def test_15_leaves_are_rejected_on_1_4(op, value, verb, path, node):
    with pytest.raises(ValueError, match=f"{node} is not supported"):
        _run("1.4", op, value)


def test_15_leaf_gate_reads_the_mapper_not_the_version(monkeypatch):
    """Removing the 1.5 path methods hides and rejects the leaves on a 1.5
    string; adding them to the shared class allows them on a 1.4 string."""
    window = ("get_interface_retransmit_window", "get_area_virtual_link_retransmit_window")
    for name in window:
        monkeypatch.delattr(OspfMapperV1_5, name)
    features = _ospf_capabilities("1.5")["features"]
    assert features["interfaces"]["retransmit_window"] is False
    assert features["virtual_links"]["retransmit_window"] is False
    with pytest.raises(ValueError, match="interface retransmit-window is not supported"):
        _run("1.5", "set_vrf_ospf_interface_retransmit_window", "eth0,50")

    monkeypatch.setattr(
        OspfMapper, "get_interface_retransmit_window",
        lambda self, iface, value: self._interface(iface) + ["retransmit-window", value], raising=False,
    )
    assert _ospf_capabilities("1.4")["features"]["interfaces"]["retransmit_window"] is False
    monkeypatch.setattr(
        OspfMapper, "get_interface_retransmit_window_delete",
        lambda self, iface: self._interface(iface) + ["retransmit-window"], raising=False,
    )
    monkeypatch.setattr(OspfMapper, "ranges", lambda self: {"retransmit_window": {"min": 50, "max": 60}})
    assert _ospf_capabilities("1.4")["features"]["interfaces"]["retransmit_window"] is True
    assert _run("1.4", "set_vrf_ospf_interface_retransmit_window", "eth0,50") == [
        ("set", PREFIX + ["interface", "eth0", "retransmit-window", "50"]),
    ]


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("verb", ["set", "delete"])
@pytest.mark.parametrize("name", ["eth 0", "eth'0", 'eth"0', "eth0\x07"])
def test_interface_name_is_checked_below_a_vrf(version, verb, name):
    """The VRF op runs the global builder, so the global mapper checks the name."""
    builder = VrfBatchBuilder(version)
    with pytest.raises(ValueError, match="^interface must be an interface name$"):
        getattr(builder, f"{verb}_vrf_ospf_interface")("T-V", name)
    assert builder.get_operations() == []


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("verb", ["set", "delete"])
def test_extra_part_on_an_interface_op_names_the_value_count(version, verb):
    builder = VrfBatchBuilder(version)
    op = f"{verb}_vrf_ospf_interface"
    with pytest.raises(ValueError) as error:
        getattr(builder, op)("T-V", "eth0,eth1")
    assert str(error.value) == kept_separator_detail(op, 1, "interface must be an interface name")
    assert builder.get_operations() == []


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("verb", ["set", "delete"])
def test_existing_interface_outside_the_template_regex_passes_below_a_vrf(version, verb):
    builder = VrfBatchBuilder(version)
    getattr(builder, f"{verb}_vrf_ospf_interface")("T-V", "pim6reg")
    assert builder.get_operations() == [{"op": verb, "path": PREFIX + ["interface", "pim6reg"]}]
