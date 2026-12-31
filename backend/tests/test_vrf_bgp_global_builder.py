"""VRF BGP runs the global BGP builder and read model; no VRF BGP mapper.

``vrf name <vrf> protocols bgp`` is the global ``protocols bgp`` tree on both
labs (the same node.def list and type/multi/allowed lines), except that the
1.5 VRF tree has no ``parameters input-queue-limit`` / ``output-queue-limit``.
Every VRF BGP op is the global builder's op of the same name behind
``vrf_bgp_``, so the global mapper and its 1.5 subclass own every path, the
version-only nodes and the allowlists.
"""

import inspect
from pathlib import Path
from typing import cast

import pytest

from routers.bgp.bgp import BgpConfig
from routers.vrf.vrf import VrfConfig
from tests.test_bgp_builder_paths import CASES, MORE_CASES, ONLY_15
from vyos_builders.bgp.bgp_batch_builder import BgpBatchBuilder
from vyos_builders.vrf.vrf_batch_builder import VrfBatchBuilder
from vyos_builders.vrf.vrf_protocol import ArityError, vrf_protocol_capabilities
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.bgp.bgp import BgpMapper
from vyos_mappers.bgp.bgp_versions import get_bgp_mapper
from vyos_mappers.bgp.bgp_versions.v1_5 import BgpMapperV1_5
from vyos_mappers.vrf.vrf import VrfMapper

VRF = "T-V"
PREFIX = ["vrf", "name", VRF]
VERSIONS = ["1.4", "1.5", "2026.09.23-0027-rolling"]

#: Lab values for the parameters the global mapper checks against a list.
SAMPLES = {
    "afi": "ipv4-unicast",
    "protocol": "connected",
    "policy": "pre-policy",
    "role": "customer",
    "neighbor": "192.0.2.1",
    "name": "T-PG",
    "prefix": "198.18.0.0/16",
}
#: Leaves the 1.5 VRF tree lacks: sets and deletes are refused below a VRF.
NOT_IN_VRF_TREE = [
    "set_parameters_input_queue_limit",
    "delete_parameters_input_queue_limit",
    "set_parameters_output_queue_limit",
    "delete_parameters_output_queue_limit",
]
#: Sets FRR refuses below a VRF on both labs; the delete stays shared.
DEFAULT_VRF_ONLY = ["set_af_l2vpn_evpn_advertise_all_vni"]
#: Flowspec local-install: FRR takes it in the default VRF only, on both labs.
LOCAL_INSTALL = [
    ("set_af_local_install_interface", ["ipv4-flowspec", "dum91"]),
    ("delete_af_local_install_interface", ["ipv6-flowspec", "dum91"]),
    ("delete_af_local_install", ["ipv4-flowspec"]),
]
#: Set 1.5 refuses below a VRF only (1.4 commits it; the delete stays shared).
ADVERTISE_PIP_SET = "set_af_l2vpn_evpn_advertise_pip"
#: Sets 1.4 refuses below a VRF only (the global leaf commits; 1.5 takes both).
REDISTRIBUTE_TABLE_SETS = [
    "set_af_redistribute_table",
    "set_af_redistribute_table_metric",
    "set_af_redistribute_table_route_map",
]


#: Lab-valid args per op from the global golden rows, so each op builds its
#: path below the VRF instead of only matching the global rejection.
GOLDEN_ARGS = {name: list(args) for name, args, _op, _path in reversed(CASES + MORE_CASES + ONLY_15)}


def _ops():
    """(name, sample args) of every set/delete op the global builder has."""
    rows = []
    for name, method in inspect.getmembers(BgpBatchBuilder, inspect.isfunction):
        if name.split("_", 1)[0] not in ("set", "delete"):
            continue
        params = [p for p in inspect.signature(method).parameters if p != "self"]
        rows.append((name, GOLDEN_ARGS.get(name) or [SAMPLES.get(p, f"A{i}") for i, p in enumerate(params)]))
    return rows


OPS = _ops()
_REFUSED = NOT_IN_VRF_TREE + DEFAULT_VRF_ONLY + [name for name, _ in LOCAL_INSTALL]
SHARED_OPS = [(name, args) for name, args in OPS if name not in _REFUSED]


def _vrf_name(name: str) -> str:
    verb, suffix = name.split("_", 1)
    # ``delete_bgp`` removes the protocol: the VRF op has no suffix.
    return f"{verb}_vrf_bgp" if suffix == "bgp" else f"{verb}_vrf_bgp_{suffix}"


def _run_vrf(version: str, name: str, args):
    builder = VrfBatchBuilder(version)
    method = getattr(builder, _vrf_name(name))
    method(VRF, ",".join(args)) if args else method(VRF)
    return builder.get_operations()


def test_the_global_builder_has_ops():
    # The parametrized cases below are not vacuous.
    assert len(OPS) > 400
    assert len(SHARED_OPS) == len(OPS) - len(NOT_IN_VRF_TREE) - len(DEFAULT_VRF_ONLY) - len(LOCAL_INSTALL)
    assert {
        "set_system_as", "delete_bgp", "set_af_rd_vpn_export", "delete_af_rd_vpn_export",
        "set_af_distance_external", "set_peer_group_port",
    } <= {name for name, _ in OPS}


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("name, args", SHARED_OPS, ids=[name for name, _ in SHARED_OPS])
def test_every_other_global_op_runs_under_the_vrf(version, name, args):
    """Same paths with ``vrf name <vrf>`` in front; the same rejection otherwise."""
    if version == "1.4" and name in REDISTRIBUTE_TABLE_SETS:
        pytest.skip("refused below a VRF on 1.4: test_redistribute_table_is_refused_below_a_vrf_on_1_4")
    if version != "1.4" and name == ADVERTISE_PIP_SET:
        pytest.skip("refused below a VRF after 1.4: test_advertise_pip_below_a_vrf_follows_the_version")
    reference = BgpBatchBuilder(version)
    try:
        getattr(reference, name)(*args)
    except ValueError as global_error:
        with pytest.raises(ValueError) as vrf_error:
            _run_vrf(version, name, args)
        assert str(vrf_error.value) == str(global_error)
        assert not isinstance(vrf_error.value, ArityError)
        return
    assert _run_vrf(version, name, args) == [
        {"op": op["op"], "path": PREFIX + op["path"]} for op in reference.get_operations()
    ]


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("name", NOT_IN_VRF_TREE)
def test_queue_limits_are_refused_below_a_vrf(version, name):
    args = ["100"] if name.startswith("set_") else []
    with pytest.raises(ValueError, match=r"^bgp (input|output)-queue-limit is not supported in a VRF$") as error:
        _run_vrf(version, name, args)
    assert not isinstance(error.value, ArityError)


@pytest.mark.parametrize("version", VERSIONS)
def test_advertise_all_vni_set_is_refused_below_a_vrf(version):
    with pytest.raises(ValueError, match=r"^bgp l2vpn-evpn-advertise-all-vni is not supported in a VRF$") as error:
        _run_vrf(version, "set_af_l2vpn_evpn_advertise_all_vni", [])
    assert not isinstance(error.value, ArityError)


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("name, args", LOCAL_INSTALL, ids=[name for name, _ in LOCAL_INSTALL])
def test_flowspec_local_install_is_refused_below_a_vrf(version, name, args):
    """Lab: "Only Unicast/Multicast/EVPN SAFIs supported in non-core instances"."""
    with pytest.raises(ValueError, match=r"^bgp flowspec-local-install is not supported in a VRF$") as error:
        _run_vrf(version, name, args)
    assert not isinstance(error.value, ArityError)
    getattr(BgpBatchBuilder(version), name)(*args)


@pytest.mark.parametrize("version", VERSIONS)
def test_vrf_capabilities_do_not_offer_flowspec_local_install(version):
    global_caps = BgpBatchBuilder(version).get_capabilities()
    vrf_caps = vrf_protocol_capabilities("bgp", version)
    assert global_caps["features"]["flowspec_local_install"] == {"supported": True}
    assert vrf_caps["features"]["flowspec_local_install"] == {"supported": False}
    for afi in ("ipv4-flowspec", "ipv6-flowspec"):
        assert "local-install" in global_caps["address_family_leaves"]["global"][afi]
        assert "local-install" not in vrf_caps["address_family_leaves"]["global"][afi]
    # Nothing else is dropped from the lists.
    for afi, leaves in global_caps["address_family_leaves"]["global"].items():
        assert vrf_caps["address_family_leaves"]["global"][afi] == [x for x in leaves if x != "local-install"]
    for kind in ("neighbor", "peer_group"):
        assert vrf_caps["address_family_leaves"][kind] == global_caps["address_family_leaves"][kind]


@pytest.mark.parametrize("version", VERSIONS)
def test_vrf_family_picker_does_not_offer_the_flowspec_families(version):
    """local-install is their only leaf, so below a VRF they hold nothing to edit."""
    global_caps = BgpBatchBuilder(version).get_capabilities()
    vrf_caps = vrf_protocol_capabilities("bgp", version)
    flowspec = ["ipv4-flowspec", "ipv6-flowspec"]
    assert [afi for afi in global_caps["address_family_types"]["global"] if afi in flowspec] == flowspec
    assert vrf_caps["address_family_types"]["global"] == [
        afi for afi in global_caps["address_family_types"]["global"] if afi not in flowspec
    ]
    assert "ipv4-unicast" in vrf_caps["address_family_types"]["global"]
    assert "l2vpn-evpn" in vrf_caps["address_family_types"]["global"]
    # The peer family lists stay as the lab has them, and the global builder's own list is not touched.
    for kind in ("neighbor", "peer_group"):
        assert vrf_caps["address_family_types"][kind] == global_caps["address_family_types"][kind]
    assert "ipv4-flowspec" in vrf_caps["address_family_types"]["neighbor"]
    assert BgpBatchBuilder(version).get_capabilities() == global_caps
    assert vrf_caps["address_family_leaves"]["global"]["ipv4-flowspec"] == []
    # A stored flowspec family can still be removed below a VRF.
    assert _run_vrf(version, "delete_af", ["ipv4-flowspec"]) == [
        {"op": "delete", "path": PREFIX + ["protocols", "bgp", "address-family", "ipv4-flowspec"]},
    ]


@pytest.mark.parametrize("version", VERSIONS)
def test_advertise_pip_below_a_vrf_follows_the_version(version):
    """1.5 breaks FRR on the commit below a VRF; 1.4 commits it; global commits on both."""
    path = ["protocols", "bgp", "address-family", "l2vpn-evpn", "advertise-pip"]
    global_caps = BgpBatchBuilder(version).get_capabilities()
    vrf_caps = vrf_protocol_capabilities("bgp", version)
    assert global_caps["features"]["l2vpn_evpn_advertise_pip"] == {"supported": True}
    assert BgpBatchBuilder(version).set_af_l2vpn_evpn_advertise_pip("192.0.2.91").get_operations() == [
        {"op": "set", "path": path + ["192.0.2.91"]},
    ]
    if version == "1.4":
        assert vrf_caps["features"]["l2vpn_evpn_advertise_pip"] == {"supported": True}
        assert _run_vrf(version, ADVERTISE_PIP_SET, ["192.0.2.91"]) == [
            {"op": "set", "path": PREFIX + path + ["192.0.2.91"]},
        ]
    else:
        assert vrf_caps["features"]["l2vpn_evpn_advertise_pip"] == {"supported": False}
        with pytest.raises(
            ValueError, match=r"^bgp l2vpn-evpn-advertise-pip is not supported in a VRF on this device$",
        ) as error:
            _run_vrf(version, ADVERTISE_PIP_SET, ["192.0.2.91"])
        assert not isinstance(error.value, ArityError)
    # The delete stays on every version.
    assert _run_vrf(version, "delete_af_l2vpn_evpn_advertise_pip", []) == [{"op": "delete", "path": PREFIX + path}]


def test_advertise_pip_vrf_gate_reads_the_mapper_not_the_version(monkeypatch):
    from vyos_mappers.bgp.bgp import BgpMapper
    from vyos_mappers.bgp.bgp_versions.v1_5 import BgpMapperV1_5
    monkeypatch.setattr(BgpMapper, "vrf_l2vpn_evpn_advertise_pip", lambda self: False)
    monkeypatch.setattr(BgpMapperV1_5, "vrf_l2vpn_evpn_advertise_pip", lambda self: True)
    assert _run_vrf("1.5", ADVERTISE_PIP_SET, ["192.0.2.91"])
    assert vrf_protocol_capabilities("bgp", "1.5")["features"]["l2vpn_evpn_advertise_pip"] == {"supported": True}
    with pytest.raises(ValueError, match="advertise-pip is not supported in a VRF on this device"):
        _run_vrf("1.4", ADVERTISE_PIP_SET, ["192.0.2.91"])
    assert vrf_protocol_capabilities("bgp", "1.4")["features"]["l2vpn_evpn_advertise_pip"] == {"supported": False}


@pytest.mark.parametrize("version", VERSIONS)
def test_container_deletes_resolve_below_a_vrf(version):
    for name, path in [
        ("delete_listen", ["listen"]), ("delete_sid", ["sid"]),
        ("delete_parameters_conditional_advertisement", ["parameters", "conditional-advertisement"]),
    ]:
        assert _run_vrf(version, name, []) == [{"op": "delete", "path": PREFIX + ["protocols", "bgp"] + path}]


#: Ops of issue #1919 whose leaf commits below a VRF on both labs.
NEW_OPS = [
    ("delete_af_l2vpn_evpn_advertise_pip", [], "address-family l2vpn-evpn advertise-pip"),
    ("set_af_l2vpn_evpn_advertise_ipv6_unicast_route_map", ["T-RM"],
     "address-family l2vpn-evpn advertise ipv6 unicast route-map T-RM"),
    ("set_af_l2vpn_evpn_default_originate_ipv4", [], "address-family l2vpn-evpn default-originate ipv4"),
    ("set_af_l2vpn_evpn_route_target_both", ["65010:1"], "address-family l2vpn-evpn route-target both 65010:1"),
    ("set_af_l2vpn_evpn_flooding_head_end_replication", [], "address-family l2vpn-evpn flooding head-end-replication"),
    ("set_af_l2vpn_evpn_mac_vrf_soo", ["65010:1"], "address-family l2vpn-evpn mac-vrf soo 65010:1"),
    ("set_af_l2vpn_evpn_ead_es_frag_evi_limit", ["1000"], "address-family l2vpn-evpn ead-es-frag evi-limit 1000"),
    ("set_af_l2vpn_evpn_vni", ["100"], "address-family l2vpn-evpn vni 100"),
    ("set_af_l2vpn_evpn_vni_advertise_svi_ip", ["100"], "address-family l2vpn-evpn vni 100 advertise-svi-ip"),
    ("delete_af_l2vpn_evpn_vni_route_target_import", ["100", "65010:1"],
     "address-family l2vpn-evpn vni 100 route-target import 65010:1"),
    ("delete_af_l2vpn_evpn", [], "address-family l2vpn-evpn"),
    ("set_af_network_path_limit", ["ipv6-unicast", "2001:db8::/48", "5"],
     "address-family ipv6-unicast network 2001:db8::/48 path-limit 5"),
    ("set_peer_group_path_attribute_discard", ["T-PG", "10"], "peer-group T-PG path-attribute discard 10"),
    ("delete_peer_group_path_attribute_treat_as_withdraw", ["T-PG"], "peer-group T-PG path-attribute treat-as-withdraw"),
    ("set_neighbor_local_as_no_prepend", ["192.0.2.1", "65010"], "neighbor 192.0.2.1 local-as 65010 no-prepend"),
    ("delete_peer_group_local_as_no_prepend_replace_as", ["T-PG", "65010"],
     "peer-group T-PG local-as 65010 no-prepend replace-as"),
    ("set_neighbor_interface_source_interface", ["192.0.2.1", "dum92"],
     "neighbor 192.0.2.1 interface source-interface dum92"),
    ("set_neighbor_local_role_strict", ["192.0.2.1", "rs-server"], "neighbor 192.0.2.1 local-role rs-server strict"),
    ("set_bmp_target_monitor", ["T1", "ipv6-unicast", "post-policy"], "bmp target T1 monitor ipv6-unicast post-policy"),
]


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("name, args, path", NEW_OPS, ids=[row[0] for row in NEW_OPS])
def test_new_ops_resolve_below_a_vrf(version, name, args, path):
    (operation,) = _run_vrf(version, name, args)
    assert operation == {"op": name.split("_", 1)[0], "path": PREFIX + ["protocols", "bgp"] + path.split(" ")}


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("name, args, message", [
    ("set_af_l2vpn_evpn_vni", ["16777216"], "vni must be a number from 1 to 16777215"),
    ("set_af_l2vpn_evpn_ead_es_frag_evi_limit", ["0"], "ead-es-frag evi-limit must be a number from 1 to 1000"),
    ("set_af_network_path_limit", ["ipv6-unicast", "2001:db8::/48", "256"],
     "network path-limit must be a number from 0 to 255"),
    ("set_neighbor_local_role", ["192.0.2.1", "transit"], "local-role transit is not supported on this device"),
    ("set_bmp_target_monitor", ["T1", "ipv4-vpn", "pre-policy"],
     "BMP monitor address-family ipv4-vpn is not supported on this device"),
    ("set_peer_group_path_attribute_discard", ["T-PG", "256"], "path-attribute discard must be a number from 1 to 255"),
    ("set_neighbor_interface_source_interface", ["dum91", "dum92"],
     "interface source-interface needs a neighbor that is an IP address"),
    ("set_srv6_locator", ["LOC 1"], "srv6 locator must not be empty or contain whitespace or control characters"),
    ("set_af_l2vpn_evpn_vni", ["0100"], "vni must be a number from 1 to 16777215"),
])
def test_value_checks_answer_below_a_vrf(version, name, args, message):
    """The mapper's ValueError (a 400 in the VRF batch route), not an arity error."""
    with pytest.raises(ValueError) as error:
        _run_vrf(version, name, args)
    assert str(error.value) == message
    assert not isinstance(error.value, ArityError)


def test_queue_limits_still_build_on_the_1_5_global_tree():
    builder = BgpBatchBuilder("1.5")
    builder.set_parameters_input_queue_limit("100").delete_parameters_output_queue_limit()
    assert [op["path"][-2:] for op in builder.get_operations()] == [
        ["input-queue-limit", "100"], ["parameters", "output-queue-limit"],
    ]


def test_delete_bgp_is_the_vrf_protocol_root():
    assert _run_vrf("1.5", "delete_bgp", []) == [{"op": "delete", "path": PREFIX + ["protocols", "bgp"]}]
    assert BgpBatchBuilder("1.5").delete_bgp().get_operations() == [
        {"op": "delete", "path": ["protocols", "bgp"]},
    ]


def test_gate_reads_the_global_mapper_not_the_version(monkeypatch):
    """The 1.5 subclass without its path methods and allowlists rejects on a
    1.5 string; the shared class given them allows on a 1.4 string."""
    moved = {
        name: member for name, member in vars(BgpMapperV1_5).items()
        if callable(member) and name.startswith("get_")
    }
    assert len(moved) > 10
    for name in moved:
        monkeypatch.delattr(BgpMapperV1_5, name)
    monkeypatch.delattr(BgpMapperV1_5, "redistribute_ipv4_protocols")
    with pytest.raises(ValueError, match="peer-group solo is not supported on this device"):
        _run_vrf("1.5", "set_peer_group_solo", ["T-PG"])
    with pytest.raises(ValueError, match="redistribute nhrp is not supported on this device"):
        _run_vrf("1.5", "set_af_redistribute", ["ipv4-unicast", "nhrp"])
    capabilities = VrfBatchBuilder("1.5").get_capabilities()["bgp"]
    assert capabilities["features"]["peer_group_solo"]["supported"] is False
    assert "nhrp" not in capabilities["features"]["redistribute"]["protocols"]["ipv4-unicast"]

    for name, member in moved.items():
        monkeypatch.setattr(BgpMapper, name, member, raising=False)
    monkeypatch.setattr(
        BgpMapper, "redistribute_ipv4_protocols",
        lambda self: frozenset(BgpMapper._REDIST_IPV4) | {"nhrp"},
    )
    assert _run_vrf("1.4", "set_peer_group_solo", ["T-PG"]) == [
        {"op": "set", "path": PREFIX + ["protocols", "bgp", "peer-group", "T-PG", "solo"]},
    ]
    assert _run_vrf("1.4", "set_af_redistribute", ["ipv4-unicast", "nhrp"])[0]["path"][-1] == "nhrp"
    capabilities = VrfBatchBuilder("1.4").get_capabilities()["bgp"]
    assert capabilities["features"]["peer_group_solo"]["supported"] is True
    assert "nhrp" in capabilities["features"]["redistribute"]["protocols"]["ipv4-unicast"]


@pytest.mark.parametrize("name, value", [
    ("set_vrf_bgp_system_as", None),
    ("set_vrf_bgp_neighbor_remote_as", "192.0.2.1"),
    ("set_vrf_bgp_af_rd_vpn_export", "ipv4-unicast"),
    ("set_vrf_bgp_af_distance_prefix", "ipv4-unicast,198.18.0.0/16"),
    ("set_vrf_bgp_af_distance_prefix", "ipv4-unicast,,100"),
    # A value on an op that takes none would widen it: the whole node goes.
    ("set_vrf_bgp_parameters_log_neighbor_changes", "x"),
    ("set_vrf_bgp_af_l2vpn_evpn_advertise_default_gw", "l2vpn-evpn"),
    ("delete_vrf_bgp_parameters_bestpath", "med"),
    ("delete_vrf_bgp_listen_limit", "10"),
    ("delete_vrf_bgp", "system-as"),
    ("set_vrf_bgp", "system-as"),
])
def test_wrong_arity_is_an_arity_error_that_names_the_op(name, value):
    builder = VrfBatchBuilder("1.5")
    with pytest.raises(ArityError, match=f"^Operation {name} "):
        getattr(builder, name)(VRF, value) if value else getattr(builder, name)(VRF)
    assert builder.get_operations() == []


@pytest.mark.parametrize("name", [
    # Op names of the removed VRF BGP mapper with no global builder op.
    "delete_vrf_bgp_neighbor_timers_keepalive",
    "delete_vrf_bgp_af_route_map_vpn_both",
    "set_vrf_bgp_af",
    "set_vrf_bgp_system_as_delete",
])
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_ops_the_global_builder_lacks_do_not_exist(version, name):
    with pytest.raises(AttributeError):
        getattr(VrfBatchBuilder(version), name)


def test_there_is_no_vrf_bgp_mapper():
    assert "vrf_bgp" not in CommandMapperRegistry.get_all_mappers("1.5")
    assert "vrf_bgp" not in VrfBatchBuilder("1.5").mappers
    package = Path(__file__).resolve().parents[1] / "vyos_mappers" / "vrf"
    for source in ("vrf_bgp.py", "vrf_bgp_versions/__init__.py", "vrf_bgp_versions/v1_5.py"):
        assert not (package / source).exists(), source


@pytest.mark.parametrize("version", VERSIONS)
def test_capabilities_carry_the_global_bgp_capabilities(version):
    capabilities = VrfBatchBuilder(version).get_capabilities()
    expected = BgpBatchBuilder(version).get_capabilities()
    # The differences below a VRF.
    for flag in ("input_queue_limit", "output_queue_limit", "l2vpn_evpn_advertise_all_vni", "flowspec_local_install"):
        expected["features"][flag]["supported"] = False
    expected["features"]["l2vpn_evpn_advertise_pip"]["supported"] = version == "1.4"
    for afi in ("ipv4-flowspec", "ipv6-flowspec"):
        expected["address_family_leaves"]["global"][afi].remove("local-install")
        expected["address_family_types"]["global"].remove(afi)
    # The VRF list comes from the mapper split: empty on 1.4, the global list after.
    expected["redistribute_table_afis"] = sorted(get_bgp_mapper(version).vrf_redistribute_table_afis())
    assert expected["redistribute_table_afis"] == ([] if version == "1.4" else ["ipv4-unicast", "ipv6-unicast"])
    assert capabilities["bgp"] == expected
    # One flag per leaf: the VRF tab reads the BGP section, not a second copy.
    assert not [key for key in capabilities["features"] if key.startswith(("bgp_", "l2vpn_"))]
    assert capabilities["features"]["bgp"]["supported"] is True


# ---------------------------------------------------------------------------
# Read model
# ---------------------------------------------------------------------------

BGP_TREE = {
    "system-as": "65010",
    "parameters": {"router-id": "192.0.2.10"},
    "neighbor": {
        "192.0.2.1": {"remote-as": "65020", "password": "T-NEIGHBOR-SECRET"},
    },
    "peer-group": {"T-PG": {"remote-as": "65030", "password": "T-PG-SECRET", "port": "1791"}},
    "address-family": {
        "ipv4-unicast": {
            "network": {"203.0.113.0/24": {"backdoor": {}}},
            "rd": {"vpn": {"export": "65010:1"}},
            "route-target": {"vpn": {"both": "65010:1"}},
            "import": {"vrf": ["T-W"]},
            "distance": {"external": "20"},
        },
    },
}


def _full_config(vrf_protocols):
    return {
        # The global BGP tree is not the VRF's.
        "protocols": {"bgp": {"system-as": "65000", "neighbor": {"192.0.2.9": {"remote-as": "65009"}}}},
        "vrf": {"name": {VRF: {"table": "1099", "protocols": vrf_protocols}}},
    }


def _vrf_bgp(version: str, vrf_protocols):
    mapper = cast(VrfMapper, CommandMapperRegistry.get_mapper("vrf", version))
    parsed = mapper.parse_config(_full_config(vrf_protocols))
    # Through the router model, so parse and response agree on every leaf.
    return VrfConfig(**parsed).model_dump()["instances"][0]["bgp"]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_config_is_the_global_read_model_of_the_vrf_tree(version):
    bgp = _vrf_bgp(version, {"bgp": BGP_TREE})
    global_mapper = cast(BgpMapper, CommandMapperRegistry.get_mapper("bgp", version))
    expected = global_mapper.parse_config({"protocols": {"bgp": BGP_TREE}})
    assert bgp["configured"] is True
    assert bgp["config"] == BgpConfig(**expected).model_dump()
    config = bgp["config"]
    assert config["configured"] is True
    assert config["system_as"] == "65010"
    assert [n["address"] for n in config["neighbors"]] == ["192.0.2.1"]
    assert config["peer_groups"][0]["port"] == 1791
    af = config["address_families"][0]
    assert af["networks"][0]["backdoor"] is True
    assert af["vpn"]["rd_vpn_export"] == "65010:1"
    assert af["vpn"]["import_vrfs"] == ["T-W"]
    assert af["distance_external"] == 20


def test_config_and_raw_config_mask_every_password():
    bgp = _vrf_bgp("1.5", {"bgp": BGP_TREE})
    text = repr(bgp)
    for secret in ("T-NEIGHBOR-SECRET", "T-PG-SECRET"):
        assert secret not in text, secret
    assert bgp["config"]["neighbors"][0]["password"] == "***"
    assert bgp["config"]["peer_groups"][0]["password"] == "***"
    assert bgp["raw_config"]["neighbor"]["192.0.2.1"]["password"] == "***"


@pytest.mark.parametrize("vrf_protocols", [{}, {"ospf": {}}, None], ids=["empty", "other-protocol", "none"])
def test_unconfigured_vrf_returns_the_same_shape(vrf_protocols):
    bgp = _vrf_bgp("1.5", vrf_protocols)
    assert bgp["configured"] is False
    assert bgp["raw_config"] is None
    config = bgp["config"]
    assert config["configured"] is False
    assert config["neighbors"] == []
    assert config["system_as"] is None
    assert set(config) == set(_vrf_bgp("1.5", {"bgp": BGP_TREE})["config"])


@pytest.mark.parametrize("bare", [{}, None], ids=["empty-dict", "none"])
def test_bare_node_is_configured(bare):
    # ``protocols bgp {}`` still exists on the device and can be deleted.
    bgp = _vrf_bgp("1.5", {"bgp": bare})
    assert bgp["configured"] is True
    assert bgp["raw_config"] == {}
    assert bgp["config"]["configured"] is True
    assert bgp["config"]["neighbors"] == []


V14_STRINGS = ["1.4", "1.4.3", "1.4-rolling-202308240020", "VyOS 1.4.0"]
AFTER_1_4 = ["1.5", "2026.09.23-0027-rolling"]


def _table_args(name, afi="ipv4-unicast"):
    return [afi, "10"] + ([] if name == "set_af_redistribute_table" else ["T-RM" if name.endswith("route_map") else "5"])


@pytest.mark.parametrize("version", V14_STRINGS)
@pytest.mark.parametrize("name", REDISTRIBUTE_TABLE_SETS)
def test_redistribute_table_is_refused_below_a_vrf_on_1_4(version, name):
    getattr(BgpBatchBuilder(version), name)(*_table_args(name))  # the global leaf is fine on 1.4
    with pytest.raises(
        ValueError, match=r"^VRF bgp redistribute table address-family ipv4-unicast is not supported on this device$",
    ) as error:
        _run_vrf(version, name, _table_args(name))
    assert not isinstance(error.value, ArityError)
    assert vrf_protocol_capabilities("bgp", version)["redistribute_table_afis"] == []


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("name", REDISTRIBUTE_TABLE_SETS)
def test_redistribute_table_without_a_value_is_an_arity_error(version, name):
    """The VRF AFI gate does not run on a missing AFI; the arity check answers."""
    with pytest.raises(ArityError):
        _run_vrf(version, name, [])
    builder = VrfBatchBuilder(version)
    with pytest.raises(ArityError):
        getattr(builder, _vrf_name(name))(VRF, None)


@pytest.mark.parametrize("version", AFTER_1_4)
@pytest.mark.parametrize("name", REDISTRIBUTE_TABLE_SETS)
def test_redistribute_table_runs_below_a_vrf_after_1_4(version, name):
    for afi in ("ipv4-unicast", "ipv6-unicast"):
        assert _run_vrf(version, name, _table_args(name, afi))


@pytest.mark.parametrize("version", V14_STRINGS)
def test_redistribute_table_delete_stays_below_a_vrf_on_1_4(version):
    assert _run_vrf(version, "delete_af_redistribute_table", ["ipv4-unicast", "10"]) == [
        {"op": "delete", "path": PREFIX + ["protocols", "bgp", "address-family", "ipv4-unicast",
                                           "redistribute", "table", "10"]},
    ]


def test_vrf_capabilities_drop_redistribute_table_on_1_4_only():
    assert BgpBatchBuilder("1.4").get_capabilities()["redistribute_table_afis"] == ["ipv4-unicast"]
    assert vrf_protocol_capabilities("bgp", "1.4")["redistribute_table_afis"] == []
    assert vrf_protocol_capabilities("bgp", "1.5")["redistribute_table_afis"] == ["ipv4-unicast", "ipv6-unicast"]


def test_vrf_redistribute_table_gate_reads_the_mapper_not_the_version(monkeypatch):
    """Swapping the mapper allowlists flips both the gate and the capability,
    so no version-string check decides it."""
    monkeypatch.setattr(BgpMapper, "vrf_redistribute_table_afis", lambda self: frozenset({"ipv4-unicast"}))
    monkeypatch.setattr(BgpMapperV1_5, "vrf_redistribute_table_afis", lambda self: frozenset())
    assert _run_vrf("1.4", "set_af_redistribute_table", ["ipv4-unicast", "10"])
    assert vrf_protocol_capabilities("bgp", "1.4")["redistribute_table_afis"] == ["ipv4-unicast"]
    with pytest.raises(ValueError, match="VRF bgp redistribute table address-family ipv4-unicast is not supported"):
        _run_vrf("1.5", "set_af_redistribute_table", ["ipv4-unicast", "10"])
    assert vrf_protocol_capabilities("bgp", "1.5")["redistribute_table_afis"] == []
