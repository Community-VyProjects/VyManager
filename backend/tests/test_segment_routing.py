"""Unit tests for the Segment Routing (SRv6) builder, mapper and config parsers.

The builder and mapper are pure logic: builder operations must translate to
exact VyOS configuration paths under ``protocols segment-routing``. Fixtures
mirror the config-dict shape returned by ``get_full_config`` for the
``protocols segment-routing`` subtree. No VyOS service or router needed.
"""

from pathlib import Path

import pytest

from tests.interface_name_ops import check_interface_argument, interface_arguments, interface_ops
from vyos_mappers.segment_routing import SegmentRoutingMapper, segment_routing_versions
from vyos_mappers.segment_routing.segment_routing_versions import (
    SegmentRoutingMapperV1_5,
    get_segment_routing_mapper,
)
from vyos_builders.segment_routing import SegmentRoutingBatchBuilder


def make_builder(version="1.5"):
    return SegmentRoutingBatchBuilder(version=version)


def paths(builder):
    return [(op["op"], op["path"]) for op in builder.get_operations()]


# ============================================================================
# Builder → VyOS path translation
# ============================================================================


def test_locator_create_full():
    b = make_builder()
    b.set_locator_prefix("loc1", "2001:db8:aaaa::/48")
    b.set_locator_block_len("loc1", "40")
    b.set_locator_node_len("loc1", "24")
    b.set_locator_func_bits("loc1", "16")
    b.set_locator_behavior_usid("loc1")

    base = ["protocols", "segment-routing", "srv6", "locator", "loc1"]
    assert paths(b) == [
        ("set", base + ["prefix", "2001:db8:aaaa::/48"]),
        ("set", base + ["block-len", "40"]),
        ("set", base + ["node-len", "24"]),
        ("set", base + ["func-bits", "16"]),
        ("set", base + ["behavior-usid"]),
    ]


def test_locator_delete_operations():
    b = make_builder()
    b.delete_locator_behavior_usid("loc1")
    b.delete_locator("loc1")

    base = ["protocols", "segment-routing", "srv6", "locator", "loc1"]
    assert paths(b) == [
        ("delete", base + ["behavior-usid"]),
        ("delete", base),
    ]


def test_interface_hmac_operations():
    b = make_builder()
    b.set_interface_hmac("eth0", "drop")
    b.delete_interface_hmac("eth0")
    b.set_interface_srv6("eth1")
    b.delete_interface("eth1")

    assert paths(b) == [
        ("set", ["protocols", "segment-routing", "interface", "eth0", "srv6", "hmac", "drop"]),
        ("delete", ["protocols", "segment-routing", "interface", "eth0", "srv6", "hmac"]),
        ("set", ["protocols", "segment-routing", "interface", "eth1", "srv6"]),
        ("delete", ["protocols", "segment-routing", "interface", "eth1"]),
    ]


INTERFACE_CASES = [
    ("set_interface_srv6", ("eth0",)),
    ("set_interface_hmac", ("eth0", "drop")),
    ("delete_interface_hmac", ("eth0",)),
    ("delete_interface", ("eth0",)),
]
INTERFACE_ROWS = [
    (version, *row)
    for version in ("1.4", "1.5")
    for row in interface_arguments(SegmentRoutingBatchBuilder, INTERFACE_CASES)
]


@pytest.mark.parametrize(
    "version, method, args, index", INTERFACE_ROWS, ids=[f"{row[0]}-{row[1]}-{row[3]}" for row in INTERFACE_ROWS]
)
def test_interface_name_is_checked_on_every_op(version, method, args, index):
    check_interface_argument(SegmentRoutingBatchBuilder, version, method, args, index)


def test_every_interface_op_is_in_the_interface_rows():
    assert {row[1] for row in INTERFACE_ROWS} == interface_ops(SegmentRoutingBatchBuilder)


def test_delete_entire_segment_routing():
    b = make_builder()
    b.delete_segment_routing()
    assert paths(b) == [("delete", ["protocols", "segment-routing"])]


def test_delete_srv6_subtree():
    # Removing the last locator leaves an empty srv6 node that VyOS verify()
    # still treats as "SRv6 configured"; delete_srv6 clears the whole subtree.
    b = make_builder()
    b.delete_srv6()
    assert paths(b) == [("delete", ["protocols", "segment-routing", "srv6"])]


def test_modify_requires_recreate_flag():
    # Lab: 1.4 rejects any change to a committed segment-routing tree,
    # 1.5 commits it in place.
    assert make_builder("1.4").get_capabilities()["modify_requires_recreate"] is True
    assert make_builder("1.5").get_capabilities()["modify_requires_recreate"] is False
    assert make_builder("2026.09.23-0027-rolling").get_capabilities()["modify_requires_recreate"] is False


def test_capabilities_read_the_mapper(monkeypatch):
    # A handwritten version check in get_capabilities would ignore this.
    monkeypatch.setattr(SegmentRoutingMapper, "modify_requires_recreate", lambda self: False)
    assert make_builder("1.4").get_capabilities()["modify_requires_recreate"] is False
    monkeypatch.setattr(SegmentRoutingMapperV1_5, "modify_requires_recreate", lambda self: True)
    assert make_builder("1.5").get_capabilities()["modify_requires_recreate"] is True


def test_factory_returns_shared_class_on_1_4():
    assert type(get_segment_routing_mapper("1.4")) is SegmentRoutingMapper
    assert type(get_segment_routing_mapper("1.5")) is SegmentRoutingMapperV1_5
    assert type(get_segment_routing_mapper("2026.09.23-0027-rolling")) is SegmentRoutingMapperV1_5


def test_no_empty_version_files():
    versions = Path(segment_routing_versions.__file__).parent
    assert not (versions / "v1_4.py").exists()


def test_paths_identical_on_both_versions():
    ops = []
    for version in ("1.4", "1.5"):
        b = make_builder(version)
        b.set_locator_prefix("loc1", "2001:db8::/48")
        b.set_interface_hmac("eth0", "ignore")
        ops.append(paths(b))
    assert ops[0] == ops[1]


def test_capabilities_supported_on_both_versions():
    for version in ("1.4", "1.5"):
        caps = make_builder(version).get_capabilities()
        assert "version_info" not in caps
        assert all(f["supported"] for f in caps["features"].values())


def test_builder_starts_empty():
    b = make_builder()
    assert b.is_empty()
    b.set_locator("loc1")
    assert not b.is_empty()


# ============================================================================
# Config parsers
# ============================================================================

# ``protocols segment-routing`` subtree as returned by get_full_config
SR_CONFIG = {
    "srv6": {
        "locator": {
            "loc1": {
                "prefix": "2001:db8:aaaa::/48",
                "block-len": "40",
                "node-len": "24",
                "func-bits": "16",
                "behavior-usid": {},
            },
            "loc2": {
                "prefix": "2001:db8:bbbb::/48",
            },
        },
    },
    "interface": {
        "eth0": {"srv6": {"hmac": "drop"}},
        "eth1": {"srv6": {}},
    },
}


def _parsed(subtree, version="1.5"):
    return get_segment_routing_mapper(version).parse_config(
        {"protocols": {"segment-routing": subtree}}
    )


def test_parse_locators():
    locators = {item["name"]: item for item in _parsed(SR_CONFIG)["locators"]}
    assert set(locators) == {"loc1", "loc2"}

    loc1 = locators["loc1"]
    assert loc1["prefix"] == "2001:db8:aaaa::/48"
    assert loc1["block_len"] == 40
    assert loc1["node_len"] == 24
    assert loc1["func_bits"] == 16
    assert loc1["behavior_usid"] is True

    loc2 = locators["loc2"]
    assert loc2["prefix"] == "2001:db8:bbbb::/48"
    assert loc2["block_len"] is None
    assert loc2["behavior_usid"] is False


def test_parse_interfaces():
    interfaces = {item["name"]: item for item in _parsed(SR_CONFIG)["interfaces"]}
    assert set(interfaces) == {"eth0", "eth1"}
    assert interfaces["eth0"]["hmac"] == "drop"
    assert interfaces["eth1"]["hmac"] is None


def test_parse_empty_inputs():
    assert _parsed({})["locators"] == []
    assert _parsed({})["interfaces"] == []
    assert _parsed({"srv6": {"locator": {"bare": None}}})["locators"][0]["prefix"] is None
    assert _parsed({"interface": {"eth9": None}})["interfaces"][0]["hmac"] is None


def test_safe_int():
    parsed = _parsed({"srv6": {"locator": {"loc": {
        "block-len": "40",
        "node-len": "not-a-number",
    }}}})
    loc = parsed["locators"][0]
    assert loc["block_len"] == 40
    assert loc["node_len"] is None
    assert _parsed({"srv6": {"locator": {"loc": {}}}})["locators"][0]["block_len"] is None
