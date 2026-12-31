"""VRF IS-IS runs the global IS-IS builder and read model; no VRF IS-IS mapper.

``vrf name <vrf> protocols isis`` is the global ``protocols isis`` tree on
both labs (the same node.def list and the same type/allowed lines on 1.4 and
on 1.5). Every VRF IS-IS op is the global builder's op of the same name behind
``vrf_isis_``, so the global mapper and its 1.5 subclass own every path, the
version-only nodes and the redistribute allowlist.
"""

import inspect
from pathlib import Path
from typing import cast

import pytest

from routers.isis.isis import IsisConfig
from routers.vrf.vrf import VrfConfig
from vyos_builders.isis.isis_batch_builder import IsisBatchBuilder
from vyos_builders.vrf.vrf_batch_builder import VrfBatchBuilder
from vyos_builders.vrf.vrf_protocol import ArityError
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.isis.isis import IsisMapper
from vyos_mappers.isis.isis_versions.v1_5 import IsisMapperV1_5
from vyos_mappers.vrf.vrf import VrfMapper
from tests.kept_separator_detail import kept_separator_detail

VRF = "T-V"
PREFIX = ["vrf", "name", VRF]
VERSIONS = ["1.4", "1.5", "2026.09.23-0027-rolling"]

#: Lab values for the parameters the global mapper checks against a list.
SAMPLES = {
    "protocol": "bgp",
    "level": "level-1",
    "circuit_type": "level-1-2",
    "style": "wide",
    "topology": "ipv6-unicast",
    "priority": "critical",
    "tb_type": "downstream",
    "msd_type": "max-end-d",
}
#: Version-only nodes (``IsisMapper._VERSIONED_NODES``) by op-name fragment.
GATED = ("interface_lfa", "interface_ti_lfa", "interface_remote_lfa", "sr_srv6", "te_export")
#: FRR on both labs: "LDP-Sync only runs on Default VRF". The deletes and the
#: interface ldp-sync leaves commit below a VRF.
DEFAULT_VRF_ONLY = ["set_ldp_sync", "set_ldp_sync_holddown"]
#: Neither lab commits it, in the global tree or below a VRF.
REFUSED_EVERYWHERE = ["set_attached_bit"]


def _ops():
    """(name, sample args) of every set/delete op the global builder has."""
    rows = []
    for name, method in inspect.getmembers(IsisBatchBuilder, inspect.isfunction):
        if name.split("_", 1)[0] not in ("set", "delete"):
            continue
        params = [p for p in inspect.signature(method).parameters if p != "self"]
        rows.append((name, [SAMPLES.get(p, f"A{i}") for i, p in enumerate(params)]))
    return rows


OPS = _ops()


def _vrf_name(name: str) -> str:
    verb, suffix = name.split("_", 1)
    # ``delete_isis`` removes the protocol: the VRF op has no suffix.
    return f"{verb}_vrf_isis" if suffix == "isis" else f"{verb}_vrf_isis_{suffix}"


def _run_vrf(version: str, name: str, args):
    builder = VrfBatchBuilder(version)
    method = getattr(builder, _vrf_name(name))
    method(VRF, ",".join(args)) if args else method(VRF)
    return builder.get_operations()


def test_the_global_builder_has_ops():
    # The parametrized cases below are not vacuous.
    assert len(OPS) > 200
    assert len(SHARED_OPS) == len(OPS) - len(DEFAULT_VRF_ONLY)
    assert {"set_net", "delete_isis", "set_redistribute_ipv4", "delete_sr_srv6"} <= {name for name, _ in OPS}


SHARED_OPS = [(name, args) for name, args in OPS if name not in DEFAULT_VRF_ONLY]


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("name, args", SHARED_OPS, ids=[name for name, _ in SHARED_OPS])
def test_every_other_global_op_runs_under_the_vrf(version, name, args):
    """Same paths with ``vrf name <vrf>`` in front; the same rejection otherwise."""
    reference = IsisBatchBuilder(version)
    try:
        getattr(reference, name)(*args)
    except ValueError as global_error:
        # Only a 1.5-only leaf, or domain-password md5, is rejected on 1.4 alone.
        if name not in REFUSED_EVERYWHERE:
            assert "1.4" in version, name
            assert any(part in name for part in GATED) or name == "set_domain_password_md5", name
        with pytest.raises(ValueError) as vrf_error:
            _run_vrf(version, name, args)
        assert str(vrf_error.value) == str(global_error)
        assert not isinstance(vrf_error.value, ArityError)
        return
    assert _run_vrf(version, name, args) == [
        {"op": op["op"], "path": PREFIX + op["path"]} for op in reference.get_operations()
    ]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_gated_ops_follow_the_labs(version):
    gated = [name for name, _ in OPS if any(part in name for part in GATED)]
    assert len(gated) > 40
    rejected = []
    for name, args in OPS:
        try:
            _run_vrf(version, name, args)
        except ValueError:
            rejected.append(name)
    expected = gated + ["set_domain_password_md5"] if version == "1.4" else []
    assert sorted(rejected) == sorted(expected + DEFAULT_VRF_ONLY + REFUSED_EVERYWHERE)


@pytest.mark.parametrize("version", VERSIONS)
def test_router_level_ldp_sync_is_refused_below_a_vrf(version):
    for name, args in (("set_ldp_sync", []), ("set_ldp_sync_holddown", ["10"])):
        with pytest.raises(ValueError, match="^isis ldp-sync is not supported in a VRF$") as error:
            _run_vrf(version, name, args)
        assert not isinstance(error.value, ArityError)
        # The global tree takes it.
        getattr(IsisBatchBuilder(version), name)(*args)
    base = PREFIX + ["protocols", "isis"]
    assert _run_vrf(version, "delete_ldp_sync", []) == [{"op": "delete", "path": base + ["ldp-sync"]}]
    assert _run_vrf(version, "delete_ldp_sync_holddown", []) == [
        {"op": "delete", "path": base + ["ldp-sync", "holddown"]},
    ]
    assert _run_vrf(version, "set_interface_ldp_sync_holddown", ["eth1", "10"]) == [
        {"op": "set", "path": base + ["interface", "eth1", "ldp-sync", "holddown", "10"]},
    ]
    assert _run_vrf(version, "set_interface_ldp_sync_disable", ["eth1"]) == [
        {"op": "set", "path": base + ["interface", "eth1", "ldp-sync", "disable"]},
    ]


def test_gate_reads_the_global_mapper_not_the_version(monkeypatch):
    """The 1.5 subclass without its path methods and allowlist rejects on a
    1.5 string; the shared class given them allows on a 1.4 string."""
    # Path methods and their private helper; the value-list overrides stay.
    moved = {
        name: member for name, member in vars(IsisMapperV1_5).items()
        if callable(member) and name.startswith(("get_", "_fast_reroute"))
    }
    assert len(moved) > 20
    for name in moved:
        monkeypatch.delattr(IsisMapperV1_5, name)
    monkeypatch.delattr(IsisMapperV1_5, "redistribute_ipv4_protocols")
    with pytest.raises(ValueError, match="traffic-engineering export is not supported on this device"):
        _run_vrf("1.5", "set_te_export", [])
    with pytest.raises(ValueError, match="redistribute nhrp is not supported on this device"):
        _run_vrf("1.5", "set_redistribute_ipv4", ["nhrp", "level-1"])
    capabilities = VrfBatchBuilder("1.5").get_capabilities()["isis"]
    assert capabilities["features"]["te_export"]["supported"] is False
    assert "nhrp" not in capabilities["features"]["redistribute"]["protocols"]["ipv4"]

    for name, member in moved.items():
        monkeypatch.setattr(IsisMapper, name, member, raising=False)
    monkeypatch.setattr(IsisMapper, "_REDIST_IPV4", IsisMapper._REDIST_IPV4 | {"nhrp"})
    assert _run_vrf("1.4", "set_te_export", []) == [
        {"op": "set", "path": PREFIX + ["protocols", "isis", "traffic-engineering", "export"]},
    ]
    assert _run_vrf("1.4", "set_redistribute_ipv4", ["nhrp", "level-1"]) == [
        {"op": "set", "path": PREFIX + ["protocols", "isis", "redistribute", "ipv4", "nhrp", "level-1"]},
    ]
    capabilities = VrfBatchBuilder("1.4").get_capabilities()["isis"]
    assert capabilities["features"]["te_export"]["supported"] is True
    assert "nhrp" in capabilities["features"]["redistribute"]["protocols"]["ipv4"]


@pytest.mark.parametrize("name, value", [
    ("set_vrf_isis_net", None),
    ("set_vrf_isis_redistribute_ipv4", "bgp"),
    ("set_vrf_isis_redistribute_ipv4_metric", "bgp,level-1"),
    ("set_vrf_isis_redistribute_ipv4_metric", "bgp,,10"),
    ("delete_vrf_isis_redistribute_ipv4", "bgp"),
    ("delete_vrf_isis_frr_lfa_tiebreaker_index_all_levels", "downstream"),
    # A value on an op that takes none would widen it: the whole node goes.
    ("set_vrf_isis_te_export", "extra"),
    ("set_vrf_isis_overload_bit", "x"),
    ("delete_vrf_isis_spf_delay_ietf", "init-delay"),
    ("delete_vrf_isis_default_info_ipv4_family", "level-1"),
    ("delete_vrf_isis_area_password", "md5"),
    ("delete_vrf_isis_frr_lfa_load_sharing_disable", "level-1"),
    ("delete_vrf_isis_sr_srv6", "eth1"),
    ("delete_vrf_isis", "net"),
    ("set_vrf_isis", "net"),
])
def test_wrong_arity_is_an_arity_error_that_names_the_op(name, value):
    builder = VrfBatchBuilder("1.5")
    with pytest.raises(ArityError, match=f"^Operation {name} "):
        getattr(builder, name)(VRF, value) if value else getattr(builder, name)(VRF)
    assert builder.get_operations() == []


@pytest.mark.parametrize("name", [
    # Op names of the removed VRF IS-IS mapper.
    "set_vrf_isis_redistribute_level",
    "delete_vrf_isis_redistribute",
    "set_vrf_isis_fr_lfa_local_tiebreaker",
    "set_vrf_isis_segment_routing_srv6_locator",
    "set_vrf_isis_interface_fr_ti_lfa_level",
    "set_vrf_isis_traffic_engineering_export",
    "set_vrf_isis_area_password_plaintext_password",
])
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_ops_the_global_builder_lacks_do_not_exist(version, name):
    with pytest.raises(AttributeError):
        getattr(VrfBatchBuilder(version), name)


def test_there_is_no_vrf_isis_mapper():
    assert "vrf_isis" not in CommandMapperRegistry.get_all_mappers("1.5")
    assert "vrf_isis" not in VrfBatchBuilder("1.5").mappers
    package = Path(__file__).resolve().parents[1] / "vyos_mappers" / "vrf"
    for source in ("vrf_isis.py", "vrf_isis_versions/__init__.py", "vrf_isis_versions/v1_5.py"):
        assert not (package / source).exists(), source


@pytest.mark.parametrize("version", VERSIONS)
def test_capabilities_carry_the_global_isis_capabilities(version):
    capabilities = VrfBatchBuilder(version).get_capabilities()
    expected = IsisBatchBuilder(version).get_capabilities()
    # The one difference below a VRF.
    assert expected["features"]["ldp_sync"]["supported"] is True
    expected["features"]["ldp_sync"]["supported"] = False
    assert capabilities["isis"] == expected
    # One flag per leaf: the VRF tab reads the IS-IS section, not a second copy.
    assert not [key for key in capabilities["features"] if key.startswith("isis_")]
    assert capabilities["features"]["isis"]["supported"] is True


# ---------------------------------------------------------------------------
# Read model
# ---------------------------------------------------------------------------

ISIS_TREE = {
    "net": "49.0001.1921.6800.1001.00",
    "level": "level-2",
    "area-password": {"md5": "T-AREA"},
    "domain-password": {"plaintext-password": "T-DOMAIN"},
    "lsp-refresh-interval": "900",
    "spf-delay-ietf": {
        "init-delay": "50", "short-delay": "200", "long-delay": "5000",
        "holddown": "10000", "time-to-learn": "500",
    },
    "interface": {
        "eth1": {"metric": "20", "password": {"plaintext-password": "T-IFACE"}, "passive": {}},
        "eth2": {"password": {"md5": "T-IFACE-MD5"}, "network": {"point-to-point": {}}},
    },
    "redistribute": {
        "ipv4": {"bgp": {"level-2": {"metric": "10", "route-map": "T-RM"}}},
        "ipv6": {"ospf6": {"level-2": {}}},
    },
    "default-information": {"originate": {"ipv4": {"level-2": {"always": {}}}}},
    "segment-routing": {
        "global-block": {"low-label-value": "16000", "high-label-value": "23999"},
        "prefix": {"192.0.2.1/32": {"index": {"value": "1", "no-php-flag": {}}}},
        "srv6": {"locator": "T-LOC", "interface": "eth1", "node-msd": {"max-end-d": "5"}},
    },
    "traffic-engineering": {"enable": {}, "address": "192.0.2.1", "export": {}},
    "fast-reroute": {"lfa": {"local": {"load-sharing": {"disable": {"level-1": {}}}}}},
}


def _full_config(vrf_protocols):
    return {
        "protocols": {
            # The global IS-IS tree is not the VRF's.
            "isis": {"net": "49.0002.0000.0000.0001.00", "interface": {"eth9": {}}},
            "segment-routing": {"srv6": {"locator": {"T-LOC": {}, "T-LOC2": {}}}},
        },
        "vrf": {"name": {VRF: {"table": "1050", "protocols": vrf_protocols}}},
    }


def _vrf_isis(version: str, vrf_protocols):
    mapper = cast(VrfMapper, CommandMapperRegistry.get_mapper("vrf", version))
    parsed = mapper.parse_config(_full_config(vrf_protocols))
    # Through the router model, so parse and response agree on every leaf.
    return VrfConfig(**parsed).model_dump()["instances"][0]["isis"]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_config_is_the_global_read_model_of_the_vrf_tree(version):
    isis = _vrf_isis(version, {"isis": ISIS_TREE})
    global_mapper = cast(IsisMapper, CommandMapperRegistry.get_mapper("isis", version))
    expected = global_mapper.parse_config({
        "protocols": {"isis": ISIS_TREE, "segment-routing": {"srv6": {"locator": {"T-LOC": {}, "T-LOC2": {}}}}},
    })
    assert isis["configured"] is True
    assert isis["config"] == IsisConfig(**expected).model_dump()
    config = isis["config"]
    assert config["enabled"] is True
    assert config["global_config"]["net"] == "49.0001.1921.6800.1001.00"
    assert [iface["name"] for iface in config["interfaces"]] == ["eth1", "eth2"]
    assert config["interfaces"][1]["point_to_point"] is True
    assert config["redistribute_ipv4"] == [
        {"protocol": "bgp", "level": "level-2", "metric": 10, "route_map": "T-RM"},
    ]
    assert config["segment_routing"]["srv6_locator"] == "T-LOC"
    assert config["fast_reroute"]["lfa_load_sharing_disable_level1"] is True
    # The locator pick list is the global segment-routing tree.
    assert config["srv6_locator_names"] == ["T-LOC", "T-LOC2"]


def test_config_and_raw_config_mask_every_password():
    isis = _vrf_isis("1.5", {"isis": ISIS_TREE})
    text = repr(isis)
    for secret in ("T-AREA", "T-DOMAIN", "T-IFACE", "T-IFACE-MD5"):
        assert secret not in text, secret
    config = isis["config"]
    assert config["global_config"]["area_password_md5"] == "***"
    assert config["global_config"]["domain_password_plaintext"] == "***"
    assert config["interfaces"][0]["password_plaintext"] == "***"
    assert config["interfaces"][1]["password_md5"] == "***"
    assert isis["raw_config"]["area-password"] == {"md5": "***"}
    assert isis["raw_config"]["interface"]["eth2"]["password"] == {"md5": "***"}


@pytest.mark.parametrize("vrf_protocols", [{}, {"ospf": {}}, None], ids=["empty", "other-protocol", "none"])
def test_unconfigured_vrf_returns_the_same_shape(vrf_protocols):
    isis = _vrf_isis("1.5", vrf_protocols)
    assert isis["configured"] is False
    assert isis["raw_config"] is None
    config = isis["config"]
    assert config["enabled"] is False
    assert config["interfaces"] == []
    assert config["global_config"]["net"] is None
    assert config["srv6_locator_names"] == ["T-LOC", "T-LOC2"]
    assert set(config) == set(_vrf_isis("1.5", {"isis": ISIS_TREE})["config"])


@pytest.mark.parametrize("bare", [{}, None], ids=["empty-dict", "none"])
def test_bare_node_is_configured(bare):
    # ``protocols isis {}`` still exists on the device and can be deleted.
    isis = _vrf_isis("1.5", {"isis": bare})
    assert isis["configured"] is True
    assert isis["raw_config"] == {}
    assert isis["config"]["enabled"] is True
    assert isis["config"]["interfaces"] == []


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("verb", ["set", "delete"])
@pytest.mark.parametrize("name", ["eth 0", "eth'0", 'eth"0', "eth0\x07"])
def test_interface_name_is_checked_below_a_vrf(version, verb, name):
    """The VRF op runs the global builder, so the global mapper checks the name."""
    builder = VrfBatchBuilder(version)
    with pytest.raises(ValueError, match="^interface must be an interface name$"):
        getattr(builder, f"{verb}_vrf_isis_interface")(VRF, name)
    assert builder.get_operations() == []


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("verb", ["set", "delete"])
def test_extra_part_on_an_interface_op_names_the_value_count(version, verb):
    builder = VrfBatchBuilder(version)
    op = f"{verb}_vrf_isis_interface"
    with pytest.raises(ValueError) as error:
        getattr(builder, op)(VRF, "eth0,eth1")
    assert str(error.value) == kept_separator_detail(op, 1, "interface must be an interface name")
    assert builder.get_operations() == []


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("verb", ["set", "delete"])
def test_existing_interface_outside_the_template_regex_passes_below_a_vrf(version, verb):
    builder = VrfBatchBuilder(version)
    getattr(builder, f"{verb}_vrf_isis_interface")(VRF, "pim6reg")
    assert builder.get_operations() == [{"op": verb, "path": PREFIX + ["protocols", "isis"] + ["interface", "pim6reg"]}]


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("op, value, refusal", [
    ("set_vrf_isis_interface_bfd_profile", "eth0,core.1", "^bfd profile must be 1-32 letters, digits, hyphens or underscores$"),
    ("set_vrf_isis_redistribute_ipv4_route_map", "bgp,level-1,RM 1", "^route-map must start with a letter, digit, hyphen or underscore"),
    ("set_vrf_isis_default_info_ipv6_route_map", "level-2,.RM", "^route-map must start with a letter, digit, hyphen or underscore"),
])
def test_profile_and_route_map_names_are_checked_below_a_vrf(version, op, value, refusal):
    """The VRF op runs the global builder, so the global mapper checks the name."""
    builder = VrfBatchBuilder(version)
    with pytest.raises(ValueError, match=refusal):
        getattr(builder, op)(VRF, value)
    assert builder.get_operations() == []
