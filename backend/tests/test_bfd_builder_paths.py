"""Golden (method, args, expected_path) cases for BfdBatchBuilder.

Paths checked with validateTmplPath on 1.4 (100.64.64.4) and 1.5 (100.64.64.5).
"""

import ast
import inspect
from pathlib import Path

import pytest

from tests.interface_name_ops import VERSIONS, check_interface_argument, interface_ops, interface_rows
from tests.value_check_rows import BAD_BFD_PROFILE_NAMES, BFD_PROFILE_REFUSAL, argument_rows, check_refused_argument, named
from vyos_builders.bfd.bfd_batch_builder import BfdBatchBuilder
from vyos_mappers.bfd import BfdMapper

PEER = "192.0.2.1"
PROFILE = "CORE"

CASES = [
    ("set_peer", (PEER,), "set", ["protocols", "bfd", "peer", PEER]),
    ("delete_peer", (PEER,), "delete", ["protocols", "bfd", "peer", PEER]),
    (
        "set_peer_echo_mode",
        (PEER,),
        "set",
        ["protocols", "bfd", "peer", PEER, "echo-mode"],
    ),
    (
        "delete_peer_echo_mode",
        (PEER,),
        "delete",
        ["protocols", "bfd", "peer", PEER, "echo-mode"],
    ),
    (
        "set_peer_interval_echo_interval",
        (PEER, "50"),
        "set",
        ["protocols", "bfd", "peer", PEER, "interval", "echo-interval", "50"],
    ),
    (
        "delete_peer_interval_echo_interval",
        (PEER,),
        "delete",
        ["protocols", "bfd", "peer", PEER, "interval", "echo-interval"],
    ),
    (
        "set_peer_interval_multiplier",
        (PEER, "3"),
        "set",
        ["protocols", "bfd", "peer", PEER, "interval", "multiplier", "3"],
    ),
    (
        "delete_peer_interval_multiplier",
        (PEER,),
        "delete",
        ["protocols", "bfd", "peer", PEER, "interval", "multiplier"],
    ),
    (
        "set_peer_interval_receive",
        (PEER, "300"),
        "set",
        ["protocols", "bfd", "peer", PEER, "interval", "receive", "300"],
    ),
    (
        "delete_peer_interval_receive",
        (PEER,),
        "delete",
        ["protocols", "bfd", "peer", PEER, "interval", "receive"],
    ),
    (
        "set_peer_interval_transmit",
        (PEER, "300"),
        "set",
        ["protocols", "bfd", "peer", PEER, "interval", "transmit", "300"],
    ),
    (
        "delete_peer_interval_transmit",
        (PEER,),
        "delete",
        ["protocols", "bfd", "peer", PEER, "interval", "transmit"],
    ),
    (
        "set_peer_minimum_ttl",
        (PEER, "2"),
        "set",
        ["protocols", "bfd", "peer", PEER, "minimum-ttl", "2"],
    ),
    (
        "delete_peer_minimum_ttl",
        (PEER,),
        "delete",
        ["protocols", "bfd", "peer", PEER, "minimum-ttl"],
    ),
    (
        "set_peer_multihop",
        (PEER,),
        "set",
        ["protocols", "bfd", "peer", PEER, "multihop"],
    ),
    (
        "delete_peer_multihop",
        (PEER,),
        "delete",
        ["protocols", "bfd", "peer", PEER, "multihop"],
    ),
    (
        "set_peer_passive",
        (PEER,),
        "set",
        ["protocols", "bfd", "peer", PEER, "passive"],
    ),
    (
        "delete_peer_passive",
        (PEER,),
        "delete",
        ["protocols", "bfd", "peer", PEER, "passive"],
    ),
    (
        "set_peer_profile",
        (PEER, PROFILE),
        "set",
        ["protocols", "bfd", "peer", PEER, "profile", PROFILE],
    ),
    (
        "delete_peer_profile",
        (PEER,),
        "delete",
        ["protocols", "bfd", "peer", PEER, "profile"],
    ),
    (
        "set_peer_shutdown",
        (PEER,),
        "set",
        ["protocols", "bfd", "peer", PEER, "shutdown"],
    ),
    (
        "delete_peer_shutdown",
        (PEER,),
        "delete",
        ["protocols", "bfd", "peer", PEER, "shutdown"],
    ),
    (
        "set_peer_source_address",
        (PEER, "192.0.2.8"),
        "set",
        ["protocols", "bfd", "peer", PEER, "source", "address", "192.0.2.8"],
    ),
    (
        "delete_peer_source_address",
        (PEER,),
        "delete",
        ["protocols", "bfd", "peer", PEER, "source", "address"],
    ),
    (
        "set_peer_source_interface",
        (PEER, "eth0"),
        "set",
        ["protocols", "bfd", "peer", PEER, "source", "interface", "eth0"],
    ),
    (
        "delete_peer_source_interface",
        (PEER,),
        "delete",
        ["protocols", "bfd", "peer", PEER, "source", "interface"],
    ),
    (
        "set_peer_vrf",
        (PEER, "mgmt"),
        "set",
        ["protocols", "bfd", "peer", PEER, "vrf", "mgmt"],
    ),
    (
        "delete_peer_vrf",
        (PEER,),
        "delete",
        ["protocols", "bfd", "peer", PEER, "vrf"],
    ),
    ("set_profile", (PROFILE,), "set", ["protocols", "bfd", "profile", PROFILE]),
    (
        "delete_profile",
        (PROFILE,),
        "delete",
        ["protocols", "bfd", "profile", PROFILE],
    ),
    (
        "set_profile_echo_mode",
        (PROFILE,),
        "set",
        ["protocols", "bfd", "profile", PROFILE, "echo-mode"],
    ),
    (
        "delete_profile_echo_mode",
        (PROFILE,),
        "delete",
        ["protocols", "bfd", "profile", PROFILE, "echo-mode"],
    ),
    (
        "set_profile_interval_echo_interval",
        (PROFILE, "50"),
        "set",
        ["protocols", "bfd", "profile", PROFILE, "interval", "echo-interval", "50"],
    ),
    (
        "delete_profile_interval_echo_interval",
        (PROFILE,),
        "delete",
        ["protocols", "bfd", "profile", PROFILE, "interval", "echo-interval"],
    ),
    (
        "set_profile_interval_multiplier",
        (PROFILE, "3"),
        "set",
        ["protocols", "bfd", "profile", PROFILE, "interval", "multiplier", "3"],
    ),
    (
        "delete_profile_interval_multiplier",
        (PROFILE,),
        "delete",
        ["protocols", "bfd", "profile", PROFILE, "interval", "multiplier"],
    ),
    (
        "set_profile_interval_receive",
        (PROFILE, "300"),
        "set",
        ["protocols", "bfd", "profile", PROFILE, "interval", "receive", "300"],
    ),
    (
        "delete_profile_interval_receive",
        (PROFILE,),
        "delete",
        ["protocols", "bfd", "profile", PROFILE, "interval", "receive"],
    ),
    (
        "set_profile_interval_transmit",
        (PROFILE, "300"),
        "set",
        ["protocols", "bfd", "profile", PROFILE, "interval", "transmit", "300"],
    ),
    (
        "delete_profile_interval_transmit",
        (PROFILE,),
        "delete",
        ["protocols", "bfd", "profile", PROFILE, "interval", "transmit"],
    ),
    (
        "set_profile_minimum_ttl",
        (PROFILE, "2"),
        "set",
        ["protocols", "bfd", "profile", PROFILE, "minimum-ttl", "2"],
    ),
    (
        "delete_profile_minimum_ttl",
        (PROFILE,),
        "delete",
        ["protocols", "bfd", "profile", PROFILE, "minimum-ttl"],
    ),
    (
        "set_profile_passive",
        (PROFILE,),
        "set",
        ["protocols", "bfd", "profile", PROFILE, "passive"],
    ),
    (
        "delete_profile_passive",
        (PROFILE,),
        "delete",
        ["protocols", "bfd", "profile", PROFILE, "passive"],
    ),
    (
        "set_profile_shutdown",
        (PROFILE,),
        "set",
        ["protocols", "bfd", "profile", PROFILE, "shutdown"],
    ),
    (
        "delete_profile_shutdown",
        (PROFILE,),
        "delete",
        ["protocols", "bfd", "profile", PROFILE, "shutdown"],
    ),
]


@pytest.mark.parametrize("method, args, op, expected_path", CASES)
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_bfd_builder_paths(method, args, op, expected_path, version):
    builder = BfdBatchBuilder(version=version)
    getattr(builder, method)(*args)
    ops = builder.get_operations()
    assert [(item["op"], item["path"]) for item in ops] == [(op, expected_path)]


def test_every_builder_op_has_a_golden_row():
    builder = BfdBatchBuilder(version="1.5")
    ops = {
        name
        for name, _ in inspect.getmembers(builder, inspect.ismethod)
        if name.startswith(("set_", "delete_", "create_"))
    }
    assert ops == {case[0] for case in CASES}


@pytest.mark.parametrize("version", ["1.4.3", "1.5", "2026.09.23-0027-rolling"])
def test_capabilities_have_no_version_branch(version):
    """protocols bfd is the same on both labs: no version_info, every flag on."""
    caps = BfdBatchBuilder(version=version).get_capabilities()
    assert "version_info" not in caps
    assert caps["version"] == version
    assert all(feature["supported"] is True for feature in caps["features"].values())


def test_bfd_batch_execute_runs_off_the_event_loop():
    """execute_batch blocks. It must go through run_in_threadpool, like NTP."""
    router = Path(__file__).resolve().parents[1] / "routers" / "bfd" / "bfd.py"
    tree = ast.parse(router.read_text())
    handler = next(
        node
        for node in ast.walk(tree)
        if isinstance(node, ast.AsyncFunctionDef) and node.name == "bfd_batch_configure"
    )
    direct = [
        node
        for node in ast.walk(handler)
        if isinstance(node, ast.Call) and getattr(node.func, "attr", None) == "execute_batch"
    ]
    assert not direct, "execute_batch must not run on the event loop"
    offloaded = []
    for node in ast.walk(handler):
        if not isinstance(node, ast.Await):
            continue
        call = node.value
        if not isinstance(call, ast.Call):
            continue
        func = call.func
        if not (isinstance(func, ast.Name) and func.id == "run_in_threadpool"):
            continue
        if (
            call.args
            and isinstance(call.args[0], ast.Attribute)
            and call.args[0].attr == "execute_batch"
        ):
            offloaded.append(node)
    assert len(offloaded) == 1, "execute_batch must go through run_in_threadpool"


INTERFACE_ROWS = interface_rows(BfdBatchBuilder, CASES)


@pytest.mark.parametrize(
    "version, method, args, index", INTERFACE_ROWS, ids=[f"{row[0]}-{row[1]}-{row[3]}" for row in INTERFACE_ROWS]
)
def test_interface_name_is_checked_on_every_op(version, method, args, index):
    check_interface_argument(BfdBatchBuilder, version, method, args, index)


def test_every_interface_op_is_in_the_interface_rows():
    assert {row[1] for row in INTERFACE_ROWS} == interface_ops(BfdBatchBuilder) == {"set_peer_source_interface"}


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("leaf", ["profile", "source_address", "source_interface"])
def test_a_peer_value_leaf_delete_names_no_value(version, leaf):
    builder = BfdBatchBuilder(version=version)
    getattr(builder, f"delete_peer_{leaf}")(PEER)
    assert builder.get_operations() == [
        {"op": "delete", "path": ["protocols", "bfd", "peer", PEER, *leaf.split("_")]}
    ]


# Every leaf that holds one value: its set op takes the owner and the value.
VALUE_LEAVES = sorted(
    name.removeprefix("set_")
    for name, func in inspect.getmembers(BfdBatchBuilder, inspect.isfunction)
    if name.startswith("set_") and len(inspect.signature(func).parameters) == 3
)


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("leaf", VALUE_LEAVES)
def test_a_value_leaf_delete_reads_the_value_less_mapper_path(monkeypatch, version, leaf):
    """The delete never builds the set path with a dummy value, so the set path can check its value."""
    builder = BfdBatchBuilder(version=version)

    def no_dummy_value(*args):
        raise AssertionError(f"delete_{leaf} built the set path with {args}")

    monkeypatch.setattr(builder.m, f"get_{leaf}", no_dummy_value)
    getattr(builder, f"delete_{leaf}")("core")
    assert builder.get_operations() == [{"op": "delete", "path": getattr(builder.m, f"get_{leaf}_delete")("core")}]


def test_every_value_leaf_is_in_the_value_leaf_rows():
    assert len(VALUE_LEAVES) == 14
    assert {"peer_vrf", "peer_minimum_ttl", "peer_interval_receive", "profile_interval_echo_interval"} <= set(VALUE_LEAVES)


PROFILE_ROWS = argument_rows(BfdBatchBuilder, CASES, named("profile"), VERSIONS)


@pytest.mark.parametrize(
    "version, method, args, index", PROFILE_ROWS, ids=[f"{row[0]}-{row[1]}" for row in PROFILE_ROWS]
)
def test_profile_name_is_checked_on_every_op(version, method, args, index):
    check_refused_argument(
        lambda: BfdBatchBuilder(version=version), method, args, index, BAD_BFD_PROFILE_NAMES, "^profile" + BFD_PROFILE_REFUSAL
    )


def test_every_profile_op_is_in_the_profile_rows():
    named = {
        name
        for name, func in inspect.getmembers(BfdBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_")) and "profile" in inspect.signature(func).parameters
    }
    assert {row[1] for row in PROFILE_ROWS} == named
    assert {"set_profile", "delete_profile", "delete_profile_minimum_ttl", "set_peer_profile"} <= named


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("name", ["a", "core-1_A", "a" * 32])
def test_a_lab_profile_name_reaches_the_path(version, name):
    builder = BfdBatchBuilder(version=version)
    builder.set_profile(name).set_peer_profile(PEER, name).delete_profile_passive(name)
    assert [operation["path"] for operation in builder.get_operations()] == [
        ["protocols", "bfd", "profile", name],
        ["protocols", "bfd", "peer", PEER, "profile", name],
        ["protocols", "bfd", "profile", name, "passive"],
    ]


def test_ranges_match_the_lab_validators():
    for version in ("1.4", "2026.09.23-0027-rolling"):
        assert BfdBatchBuilder(version).get_capabilities()["ranges"] == {
            "transmit": {"min": 10, "max": 60000},
            "receive": {"min": 10, "max": 60000},
            "echo_interval": {"min": 10, "max": 60000},
            "multiplier": {"min": 2, "max": 255},
            "minimum_ttl": {"min": 1, "max": 254},
        }


def test_capabilities_serve_the_mapper_ranges(monkeypatch):
    monkeypatch.setattr(BfdMapper, "ranges", lambda self: {"x": {"min": 7, "max": 9}})
    for version in ("1.4", "2026.09.23-0027-rolling"):
        assert BfdBatchBuilder(version).get_capabilities()["ranges"] == {"x": {"min": 7, "max": 9}}
