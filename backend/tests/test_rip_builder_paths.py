"""RIP builder ops, mapper paths, and version wiring.

Paths follow ``protocols rip`` on the labs (VyOS 1.4 100.64.64.4, 1.5
100.64.64.5). The two trees match except ``redistribute nhrp``, which only
1.5 has, so that source is on the 1.5 subclass allowlist and the factory
returns the shared class on 1.4. The subclass also holds the smaller timer
bound of 1.5.
"""

import inspect
from pathlib import Path

import pytest

from tests.interface_name_ops import check_interface_argument, interface_ops, interface_rows
from tests.value_check_rows import (
    BAD_ROUTE_MAP_NAMES,
    ROUTE_MAP_REFUSAL,
    argument_rows,
    check_padded_leaf_is_refused,
    check_refused_argument,
    check_stored_number_reaches_the_path,
    check_trimmed_value_reaches_the_path,
    number_refusal,
    padded_argument_rows,
)
from vyos_builders.rip.rip_batch_builder import RipBatchBuilder
from vyos_mappers.rip.rip import RipMapper
from vyos_mappers.rip.rip_versions import get_rip_mapper
from vyos_mappers.rip.rip_versions.v1_5 import RipMapperV1_5

BASE = ["protocols", "rip"]
IF = BASE + ["interface", "eth0"]
VERSIONS_DIR = Path(__file__).resolve().parents[1] / "vyos_mappers" / "rip" / "rip_versions"

# (method, args, op, path) — leaves both labs have.
COMMON_CASES = [
    ("set_default_distance", ("100",), "set", BASE + ["default-distance", "100"]),
    ("delete_default_distance", (), "delete", BASE + ["default-distance"]),
    ("set_default_information_originate", (), "set", BASE + ["default-information", "originate"]),
    ("delete_default_information_originate", (), "delete", BASE + ["default-information", "originate"]),
    ("set_default_metric", ("3",), "set", BASE + ["default-metric", "3"]),
    ("delete_default_metric", (), "delete", BASE + ["default-metric"]),
    ("set_route_map", ("RM",), "set", BASE + ["route-map", "RM"]),
    ("delete_route_map", (), "delete", BASE + ["route-map"]),
    ("set_version", ("2",), "set", BASE + ["version", "2"]),
    ("delete_version", (), "delete", BASE + ["version"]),
    ("set_network", ("10.0.0.0/8",), "set", BASE + ["network", "10.0.0.0/8"]),
    ("delete_network", ("10.0.0.0/8",), "delete", BASE + ["network", "10.0.0.0/8"]),
    ("set_neighbor", ("192.0.2.1",), "set", BASE + ["neighbor", "192.0.2.1"]),
    ("delete_neighbor", ("192.0.2.1",), "delete", BASE + ["neighbor", "192.0.2.1"]),
    ("set_route", ("10.1.0.0/16",), "set", BASE + ["route", "10.1.0.0/16"]),
    ("delete_route", ("10.1.0.0/16",), "delete", BASE + ["route", "10.1.0.0/16"]),
    ("set_passive_interface", ("default",), "set", BASE + ["passive-interface", "default"]),
    ("delete_passive_interface", ("eth1",), "delete", BASE + ["passive-interface", "eth1"]),
    ("set_distribute_list_access_list_in", ("10",), "set", BASE + ["distribute-list", "access-list", "in", "10"]),
    ("delete_distribute_list_access_list_in", (), "delete", BASE + ["distribute-list", "access-list", "in"]),
    ("set_distribute_list_access_list_out", ("20",), "set", BASE + ["distribute-list", "access-list", "out", "20"]),
    ("delete_distribute_list_access_list_out", (), "delete", BASE + ["distribute-list", "access-list", "out"]),
    ("set_distribute_list_prefix_list_in", ("PL",), "set", BASE + ["distribute-list", "prefix-list", "in", "PL"]),
    ("delete_distribute_list_prefix_list_in", (), "delete", BASE + ["distribute-list", "prefix-list", "in"]),
    ("set_distribute_list_prefix_list_out", ("PL",), "set", BASE + ["distribute-list", "prefix-list", "out", "PL"]),
    ("delete_distribute_list_prefix_list_out", (), "delete", BASE + ["distribute-list", "prefix-list", "out"]),
    ("set_distribute_list_interface_access_list_in", ("eth0", "10"), "set",
     BASE + ["distribute-list", "interface", "eth0", "access-list", "in", "10"]),
    ("delete_distribute_list_interface_access_list_in", ("eth0",), "delete",
     BASE + ["distribute-list", "interface", "eth0", "access-list", "in"]),
    ("set_distribute_list_interface_access_list_out", ("eth0", "20"), "set",
     BASE + ["distribute-list", "interface", "eth0", "access-list", "out", "20"]),
    ("delete_distribute_list_interface_access_list_out", ("eth0",), "delete",
     BASE + ["distribute-list", "interface", "eth0", "access-list", "out"]),
    ("set_distribute_list_interface_prefix_list_in", ("eth0", "PL"), "set",
     BASE + ["distribute-list", "interface", "eth0", "prefix-list", "in", "PL"]),
    ("delete_distribute_list_interface_prefix_list_in", ("eth0",), "delete",
     BASE + ["distribute-list", "interface", "eth0", "prefix-list", "in"]),
    ("set_distribute_list_interface_prefix_list_out", ("eth0", "PL"), "set",
     BASE + ["distribute-list", "interface", "eth0", "prefix-list", "out", "PL"]),
    ("delete_distribute_list_interface_prefix_list_out", ("eth0",), "delete",
     BASE + ["distribute-list", "interface", "eth0", "prefix-list", "out"]),
    ("delete_distribute_list_interface", ("eth0",), "delete", BASE + ["distribute-list", "interface", "eth0"]),
    ("set_interface", ("eth0",), "set", IF),
    ("delete_interface", ("eth0",), "delete", IF),
    ("set_interface_authentication_md5_key", ("eth0", "1", "K,1"), "set",
     IF + ["authentication", "md5", "1", "password", "K,1"]),
    ("delete_interface_authentication_md5", ("eth0", "1"), "delete", IF + ["authentication", "md5", "1"]),
    ("set_interface_authentication_plaintext", ("eth0", "P1"), "set",
     IF + ["authentication", "plaintext-password", "P1"]),
    ("delete_interface_authentication_plaintext", ("eth0",), "delete",
     IF + ["authentication", "plaintext-password"]),
    ("delete_interface_authentication", ("eth0",), "delete", IF + ["authentication"]),
    ("set_interface_receive_version", ("eth0", "2"), "set", IF + ["receive", "version", "2"]),
    ("delete_interface_receive_version", ("eth0",), "delete", IF + ["receive", "version"]),
    ("set_interface_send_version", ("eth0", "1"), "set", IF + ["send", "version", "1"]),
    ("delete_interface_send_version", ("eth0",), "delete", IF + ["send", "version"]),
    ("set_interface_split_horizon_disable", ("eth0",), "set", IF + ["split-horizon", "disable"]),
    ("set_interface_split_horizon_poison_reverse", ("eth0",), "set", IF + ["split-horizon", "poison-reverse"]),
    ("delete_interface_split_horizon", ("eth0",), "delete", IF + ["split-horizon"]),
    ("set_network_distance", ("10.2.0.0/16",), "set", BASE + ["network-distance", "10.2.0.0/16"]),
    ("set_network_distance_value", ("10.2.0.0/16", "50"), "set",
     BASE + ["network-distance", "10.2.0.0/16", "distance", "50"]),
    ("set_network_distance_access_list", ("10.2.0.0/16", "10"), "set",
     BASE + ["network-distance", "10.2.0.0/16", "access-list", "10"]),
    ("delete_network_distance_access_list", ("10.2.0.0/16",), "delete",
     BASE + ["network-distance", "10.2.0.0/16", "access-list"]),
    ("delete_network_distance", ("10.2.0.0/16",), "delete", BASE + ["network-distance", "10.2.0.0/16"]),
    ("set_redistribute", ("connected",), "set", BASE + ["redistribute", "connected"]),
    ("set_redistribute_metric", ("ospf", "3"), "set", BASE + ["redistribute", "ospf", "metric", "3"]),
    ("delete_redistribute_metric", ("ospf",), "delete", BASE + ["redistribute", "ospf", "metric"]),
    ("set_redistribute_route_map", ("bgp", "RM"), "set", BASE + ["redistribute", "bgp", "route-map", "RM"]),
    ("delete_redistribute_route_map", ("bgp",), "delete", BASE + ["redistribute", "bgp", "route-map"]),
    ("delete_redistribute", ("static",), "delete", BASE + ["redistribute", "static"]),
    ("set_timers_update", ("30",), "set", BASE + ["timers", "update", "30"]),
    ("delete_timers_update", (), "delete", BASE + ["timers", "update"]),
    ("set_timers_timeout", ("180",), "set", BASE + ["timers", "timeout", "180"]),
    ("delete_timers_timeout", (), "delete", BASE + ["timers", "timeout"]),
    ("set_timers_garbage_collection", ("120",), "set", BASE + ["timers", "garbage-collection", "120"]),
    ("delete_timers_garbage_collection", (), "delete", BASE + ["timers", "garbage-collection"]),
    ("delete_timers", (), "delete", BASE + ["timers"]),
    ("delete_rip", (), "delete", BASE),
]

# ``redistribute nhrp`` exists only on the 1.5 lab.
V15_ONLY_CASES = [
    ("set_redistribute", ("nhrp",), "set", BASE + ["redistribute", "nhrp"]),
    ("set_redistribute_metric", ("nhrp", "5"), "set", BASE + ["redistribute", "nhrp", "metric", "5"]),
    ("delete_redistribute_metric", ("nhrp",), "delete", BASE + ["redistribute", "nhrp", "metric"]),
    ("set_redistribute_route_map", ("nhrp", "RM"), "set", BASE + ["redistribute", "nhrp", "route-map", "RM"]),
    ("delete_redistribute_route_map", ("nhrp",), "delete", BASE + ["redistribute", "nhrp", "route-map"]),
    ("delete_redistribute", ("nhrp",), "delete", BASE + ["redistribute", "nhrp"]),
]

LAB_REDISTRIBUTE_1_4 = ["babel", "bgp", "connected", "isis", "kernel", "ospf", "static"]


def _ops(version, method, args):
    builder = RipBatchBuilder(version)
    getattr(builder, method)(*args)
    return builder.get_operations()


@pytest.mark.parametrize("version", ["1.4", "1.5", "2026.09.23-0027-rolling"])
@pytest.mark.parametrize(
    "method, args, op, path", COMMON_CASES, ids=[f"{row[0]}:{','.join(row[1])}" for row in COMMON_CASES]
)
def test_common_paths(version, method, args, op, path):
    assert _ops(version, method, args) == [{"op": op, "path": path}]


@pytest.mark.parametrize(
    "method, args, op, path", V15_ONLY_CASES, ids=[f"{row[0]}:{','.join(row[1])}" for row in V15_ONLY_CASES]
)
def test_v1_5_only_paths(method, args, op, path):
    assert _ops("1.5", method, args) == [{"op": op, "path": path}]


@pytest.mark.parametrize(
    "method, args", [(row[0], row[1]) for row in V15_ONLY_CASES], ids=[row[0] for row in V15_ONLY_CASES]
)
def test_v1_5_only_paths_raise_on_1_4(method, args):
    with pytest.raises(ValueError, match="redistribute nhrp is not supported on this device"):
        _ops("1.4.3", method, args)


def test_every_builder_op_has_a_golden_row():
    ops = {
        name
        for name, _ in inspect.getmembers(RipBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    covered = {row[0] for row in COMMON_CASES + V15_ONLY_CASES}
    assert ops - covered == set()
    assert covered - ops == set()


def test_every_builder_op_takes_at_most_three_values():
    """The batch router comma-splits a value onto the builder parameters."""
    for name, func in inspect.getmembers(RipBatchBuilder, inspect.isfunction):
        if name.startswith(("set_", "delete_")):
            assert len(inspect.signature(func).parameters) - 1 <= 3, name


def test_factory_returns_shared_on_1_4_and_subclass_otherwise():
    assert type(get_rip_mapper("1.4")) is RipMapper
    assert type(get_rip_mapper("1.4.3")) is RipMapper
    assert type(get_rip_mapper("1.5")) is RipMapperV1_5
    assert type(get_rip_mapper("2026.09.23-0027-rolling")) is RipMapperV1_5
    assert type(get_rip_mapper("latest")) is RipMapperV1_5


def test_versions_package_is_a_subclass_factory():
    names = sorted(p.name for p in VERSIONS_DIR.glob("*.py"))
    assert names == ["__init__.py", "v1_5.py"]
    factory = (VERSIONS_DIR / "__init__.py").read_text()
    assert "__getattr__" not in factory
    assert "MergedMapper" not in factory


def test_mapper_classes_have_no_init_override():
    assert "__init__" not in RipMapper.__dict__
    assert "__init__" not in RipMapperV1_5.__dict__


def test_redistribute_allowlist_matches_the_labs():
    assert RipMapper("1.5").redistribute_protocol_list() == LAB_REDISTRIBUTE_1_4
    assert RipMapperV1_5("1.4").redistribute_protocol_list() == sorted(LAB_REDISTRIBUTE_1_4 + ["nhrp"])


def test_redistribute_allowlist_is_one_sorted_accessor():
    """One sorted list under one name; the older accessors are gone."""
    for version in ("1.4", "1.5"):
        protocols = get_rip_mapper(version).redistribute_protocol_list()
        assert protocols == sorted(protocols)
    # The subclass inherits the shared class, so one check covers both.
    for name in ("redistribute_protocols", "_require_redistribute"):
        assert not hasattr(RipMapperV1_5, name), name
    assert not hasattr(RipBatchBuilder, "_mapper")


REDISTRIBUTE_GETTERS = [
    ("get_redistribute", ()),
    ("get_redistribute_metric", ("3",)),
    ("get_redistribute_metric_delete", ()),
    ("get_redistribute_route_map", ("RM",)),
    ("get_redistribute_route_map_delete", ()),
    ("get_redistribute_delete", ()),
]


def test_every_redistribute_getter_is_listed():
    names = {name for name in dir(RipMapperV1_5) if name.startswith("get_redistribute")}
    assert names == {name for name, _ in REDISTRIBUTE_GETTERS}


@pytest.mark.parametrize("getter, args", REDISTRIBUTE_GETTERS, ids=[row[0] for row in REDISTRIBUTE_GETTERS])
def test_redistribute_getters_check_the_mapper_list(monkeypatch, getter, args):
    monkeypatch.setattr(RipMapper, "redistribute_protocol_list", lambda self: ["static"])
    mapper = RipMapper("1.4")
    assert getattr(mapper, getter)("static", *args)[:4] == BASE + ["redistribute", "static"]
    with pytest.raises(ValueError, match="redistribute connected is not supported on this device"):
        getattr(mapper, getter)("connected", *args)


@pytest.mark.parametrize("version, expected", [
    ("1.4.3", LAB_REDISTRIBUTE_1_4),
    ("1.5", sorted(LAB_REDISTRIBUTE_1_4 + ["nhrp"])),
])
def test_capabilities_read_the_mapper_allowlist(version, expected):
    caps = RipBatchBuilder(version).get_capabilities()
    assert caps["features"]["redistribute"]["protocols"] == expected
    assert "version_info" not in caps


def test_capabilities_follow_the_mapper_not_the_version(monkeypatch):
    monkeypatch.setattr(RipMapper, "redistribute_protocol_list", lambda self: ["bgp", "nhrp"])
    caps = RipBatchBuilder("1.4").get_capabilities()
    assert caps["features"]["redistribute"]["protocols"] == ["bgp", "nhrp"]


def test_unknown_redistribute_source_is_rejected_on_both_versions():
    for version in ("1.4", "1.5"):
        with pytest.raises(ValueError, match="redistribute rip is not supported on this device"):
            _ops(version, "set_redistribute", ("rip",))


INTERFACE_ROWS = interface_rows(RipBatchBuilder, COMMON_CASES) + interface_rows(RipBatchBuilder, V15_ONLY_CASES, versions=("1.5",))


@pytest.mark.parametrize(
    "version, method, args, index", INTERFACE_ROWS, ids=[f"{row[0]}-{row[1]}-{row[3]}" for row in INTERFACE_ROWS]
)
def test_interface_name_is_checked_on_every_op(version, method, args, index):
    check_interface_argument(RipBatchBuilder, version, method, args, index)


def test_every_interface_op_is_in_the_interface_rows():
    assert {row[1] for row in INTERFACE_ROWS} == interface_ops(RipBatchBuilder)


# The timers template takes up to 2147483647 on both labs, but on 1.5 the commit of more than 32767 fails.
TIMER_MAX = {"1.4": 2147483647, "1.5": 32767, "2026.09.23-0027-rolling": 32767}


@pytest.mark.parametrize("version", TIMER_MAX)
def test_ranges_are_what_the_labs_commit(version):
    assert RipBatchBuilder(version).get_capabilities()["ranges"] == {
        "distance": {"min": 1, "max": 255},
        "metric": {"min": 1, "max": 16},
        "timer": {"min": 5, "max": TIMER_MAX[version]},
        "md5_key_id": {"min": 1, "max": 255},
        "access_list": {"min": 0, "max": 4294967295},
    }


VERSIONS = ("1.4", "1.5")
ALL_CASES = COMMON_CASES + V15_ONLY_CASES


def _is_timer(method, _parameter):
    return method.startswith("set_timers_")


def _is_metric(method, parameter):
    return parameter == "value" and method.endswith("_metric")


def _is_distance(method, parameter):
    return parameter == "value" and "distance" in method


def _is_version(method, parameter):
    return parameter == "value" and method.endswith("_version")


def _is_route_map(method, parameter):
    return parameter == "value" and method.endswith("route_map")


def _is(name):
    return lambda _method, parameter: parameter == name


def _is_prefix(_method, parameter):
    return parameter in ("network", "prefix")


NOT_NUMBERS = ("", "abc", "5x", "1e1", "2.5", "-1", "+5", "\u0665")
BAD_PREFIXES = (
    "", "10.0.0.0", "10.0.0.1/8", "10.0.0.0/33", "10.0.0.0/08", "010.0.0.0/8", "2001:db8::/32", "10.0.0.0/8 x",
)
BAD_ADDRESSES = ("", "192.0.2", "192.0.2.256", "192.0.2.01", "192.0.2.1/32", "2001:db8::1", "host")
BAD_LIST_NAMES = ("", "PL.1", "PL+1", "P L", "PL,1", "PL\u00e9")
# 17 bytes, 18 bytes in nine characters, whitespace inside and outside, control characters, quotes, half a surrogate pair.
BAD_PASSWORDS = ("", "x" * 17, "\u00e9" * 9, "a b", " a", "a ", "a\tb", "a\n", "a\x01b", "a'b", 'a"b', "a\ud800")
PASSWORD_REFUSAL = (
    "^password must (be at most 16 bytes|not contain a quote character"
    "|not be empty or contain whitespace or control characters)$"
)

# (what the argument is, values the lab refuses, refusal text). The timer bound differs per version: its own test.
VALUE_CHECKS = [
    (_is_metric, (*NOT_NUMBERS, "0", "17"), number_refusal("metric", 1, 16)),
    (_is_distance, (*NOT_NUMBERS, "0", "256"), number_refusal("distance", 1, 255)),
    (_is("key_id"), (*NOT_NUMBERS, "0", "256"), number_refusal("md5_key_id", 1, 255)),
    (_is("acl"), (*NOT_NUMBERS, "4294967296"), number_refusal("access-list", 0, 4294967295)),
    (_is_version, ("", "0", "3", "02", "1-2", "v2"), "^version must be one of: 1, 2$"),
    (_is_prefix, BAD_PREFIXES, "^prefix must be an IPv4 prefix with no host bits set$"),
    (_is("address"), BAD_ADDRESSES, "^neighbor must be an IPv4 address$"),
    # A name is trimmed before its check, so an outer line break is not a refusal.
    (_is_route_map, [name for name in BAD_ROUTE_MAP_NAMES if name == name.strip()], "^route_map name" + ROUTE_MAP_REFUSAL),
    (_is("prefix_list"), BAD_LIST_NAMES, "^prefix-list name may only contain letters, digits, hyphen and underscore$"),
    (_is("password"), BAD_PASSWORDS, PASSWORD_REFUSAL),
]
VALUE_ROWS = [
    (*row, bad, refusal)
    for selects, bad, refusal in VALUE_CHECKS
    for row in (
        argument_rows(RipBatchBuilder, COMMON_CASES, selects, VERSIONS)
        + argument_rows(RipBatchBuilder, V15_ONLY_CASES, selects, ("1.5",))
    )
]


@pytest.mark.parametrize(
    "version, method, args, index, bad, refusal", VALUE_ROWS,
    ids=[f"{row[0]}-{row[1]}:{','.join(row[2])}-{row[3]}" for row in VALUE_ROWS],
)
def test_a_value_the_lab_refuses_is_not_queued(version, method, args, index, bad, refusal):
    check_refused_argument(lambda: RipBatchBuilder(version), method, args, index, bad, refusal)


def test_every_value_a_builder_op_takes_has_a_check():
    """Each argument is in one of the checks above, or its own list: an interface, a redistribute source, a timer."""
    checked = {(row[1], row[3]) for row in VALUE_ROWS + INTERFACE_ROWS}
    own = argument_rows(RipBatchBuilder, ALL_CASES, _is("protocol"), ("1.5",))
    own += argument_rows(RipBatchBuilder, ALL_CASES, _is_timer, ("1.5",))
    every = argument_rows(RipBatchBuilder, ALL_CASES, lambda _method, _parameter: True, ("1.5",))
    assert {(row[1], row[3]) for row in every} == checked | {(row[1], row[3]) for row in own}


@pytest.mark.parametrize("version", TIMER_MAX)
@pytest.mark.parametrize("method", ["set_timers_update", "set_timers_timeout", "set_timers_garbage_collection"])
def test_a_timer_stops_at_what_the_version_commits(version, method):
    top = TIMER_MAX[version]
    for good in ("5", str(top)):
        assert _ops(version, method, (good,))[0]["path"][-1] == good
    check_refused_argument(
        lambda: RipBatchBuilder(version), method, ("30",), 0, (*NOT_NUMBERS, "4", str(top + 1)),
        number_refusal("timer", 5, top),
    )


@pytest.mark.parametrize("method, args, plain, refusal", [
    ("set_default_metric", ("03",), "3", number_refusal("metric", 1, 16)),
    ("set_redistribute_metric", ("ospf", "03"), "3", number_refusal("metric", 1, 16)),
    ("set_default_distance", ("0100",), "100", number_refusal("distance", 1, 255)),
    ("set_network_distance_value", ("10.2.0.0/16", "050"), "50", number_refusal("distance", 1, 255)),
    ("set_timers_update", ("030",), "30", number_refusal("timer", 5, 32767)),
])
def test_a_padded_leaf_is_refused(method, args, plain, refusal):
    check_padded_leaf_is_refused(lambda: RipBatchBuilder("1.5"), method, args, plain, refusal)


STORED_ROWS = padded_argument_rows(
    RipBatchBuilder, COMMON_CASES, lambda _method, parameter: parameter in ("key_id", "acl"), VERSIONS)


@pytest.mark.parametrize(
    "version, method, args, stored", STORED_ROWS, ids=[f"{row[0]}-{row[1]}" for row in STORED_ROWS])
def test_a_key_id_and_an_access_list_keep_their_stored_spelling(version, method, args, stored):
    check_stored_number_reaches_the_path(RipBatchBuilder(version), method, args, stored)


@pytest.mark.parametrize("method, args, path", [
    ("set_default_metric", (" 5 ",), ["default-metric", "5"]),
    ("set_version", (" 2 ",), ["version", "2"]),
    ("set_network", (" 10.0.0.0/8 ",), ["network", "10.0.0.0/8"]),
    ("set_neighbor", (" 192.0.2.1 ",), ["neighbor", "192.0.2.1"]),
    ("set_route_map", (" RM ",), ["route-map", "RM"]),
    ("set_interface_authentication_md5_key", ("eth0", " 1 ", "K1"),
     ["interface", "eth0", "authentication", "md5", "1", "password", "K1"]),
    ("set_distribute_list_access_list_in", (" 10 ",), ["distribute-list", "access-list", "in", "10"]),
    ("set_distribute_list_prefix_list_in", (" PL ",), ["distribute-list", "prefix-list", "in", "PL"]),
])
def test_surrounding_whitespace_is_trimmed(method, args, path):
    check_trimmed_value_reaches_the_path(RipBatchBuilder("1.5"), method, args, BASE + path)


@pytest.mark.parametrize("password", ["x" * 16, "\u00e9" * 8, "a,b*#$1"])
def test_a_password_of_16_bytes_is_queued_as_typed(password):
    for version in VERSIONS:
        assert _ops(version, "set_interface_authentication_md5_key", ("eth0", "1", password))[0]["path"][-1] == password
        assert _ops(version, "set_interface_authentication_plaintext", ("eth0", password))[0]["path"][-1] == password


def test_the_builder_checks_the_ranges_its_mapper_serves(monkeypatch):
    served = {key: {"min": 7, "max": 9} for key in ("distance", "metric", "timer", "md5_key_id", "access_list")}
    monkeypatch.setattr(RipMapper, "ranges", lambda self: served)
    for method, lead in (
        ("set_default_distance", ()), ("set_default_metric", ()), ("set_timers_update", ()),
        ("delete_interface_authentication_md5", ("eth0",)), ("set_distribute_list_access_list_in", ()),
    ):
        assert _ops("1.4", method, (*lead, "9"))[0]["path"][-1] == "9"
        with pytest.raises(ValueError, match="from 7 to 9$"):
            _ops("1.4", method, (*lead, "10"))


def test_capabilities_serve_the_mapper_ranges(monkeypatch):
    for version, mapper in (("1.4", RipMapper), ("2026.09.23-0027-rolling", RipMapperV1_5)):
        monkeypatch.setattr(mapper, "ranges", lambda self: {"x": {"min": 7, "max": 9}})
        assert RipBatchBuilder(version).get_capabilities()["ranges"] == {"x": {"min": 7, "max": 9}}
