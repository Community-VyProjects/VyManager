"""Golden paths and version gates for LLDP.

Every sample was committed on both labs (1.4.3 and 2026.09 rolling), except
the version-only rows, which were committed on the lab that has the leaf.
``interface disable`` is 1.4-only and ``interface mode`` is 1.5-only; the
other version raises ``ValueError`` from the mapper allowlist.
"""

import inspect
from typing import cast

import pytest

from routers.lldp.lldp import LLDPConfig
from vyos_builders.lldp import LLDPBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.lldp import LLDPMapper, lldp_versions
from vyos_mappers.lldp.lldp_versions import LLDPMapperV1_4, LLDPMapperV1_5

BASE = ["service", "lldp"]
IFACE = BASE + ["interface", "eth0"]
COORD = IFACE + ["location", "coordinate-based"]


COMMON_CASES = [
    ("set_lldp", (), "set", BASE),
    ("delete_lldp", (), "delete", BASE),
    ("set_management_address", ("192.0.2.1",), "set", BASE + ["management-address", "192.0.2.1"]),
    ("delete_management_address", ("2001:db8::7",), "delete", BASE + ["management-address", "2001:db8::7"]),
    ("delete_all_management_addresses", (), "delete", BASE + ["management-address"]),
    ("set_snmp", (), "set", BASE + ["snmp"]),
    ("delete_snmp", (), "delete", BASE + ["snmp"]),
    ("set_legacy_protocol", ("cdp",), "set", BASE + ["legacy-protocols", "cdp"]),
    ("delete_legacy_protocol", ("sonmp",), "delete", BASE + ["legacy-protocols", "sonmp"]),
    ("delete_all_legacy_protocols", (), "delete", BASE + ["legacy-protocols"]),
    ("set_interface", ("all",), "set", BASE + ["interface", "all"]),
    ("delete_interface", ("eth0",), "delete", IFACE),
    ("set_interface_location_coordinate_altitude", ("eth0", "10"), "set", COORD + ["altitude", "10"]),
    ("delete_interface_location_coordinate_altitude", ("eth0",), "delete", COORD + ["altitude"]),
    ("set_interface_location_coordinate_datum", ("eth0", "NAD83"), "set", COORD + ["datum", "NAD83"]),
    ("delete_interface_location_coordinate_datum", ("eth0",), "delete", COORD + ["datum"]),
    ("set_interface_location_coordinate_latitude", ("eth0", "37.524449N"), "set", COORD + ["latitude", "37.524449N"]),
    ("delete_interface_location_coordinate_latitude", ("eth0",), "delete", COORD + ["latitude"]),
    ("set_interface_location_coordinate_longitude", ("eth0", "122.267255W"), "set", COORD + ["longitude", "122.267255W"]),
    ("delete_interface_location_coordinate_longitude", ("eth0",), "delete", COORD + ["longitude"]),
    ("delete_interface_location_coordinate_based", ("eth0",), "delete", COORD),
    ("set_interface_location_elin", ("eth0", "1234567890"), "set", IFACE + ["location", "elin", "1234567890"]),
    ("delete_interface_location_elin", ("eth0",), "delete", IFACE + ["location", "elin"]),
    ("delete_interface_location", ("eth0",), "delete", IFACE + ["location"]),
]

V14_CASES = [
    ("set_interface_disable", ("eth0",), "set", IFACE + ["disable"]),
    ("delete_interface_disable", ("eth0",), "delete", IFACE + ["disable"]),
]

V15_CASES = [
    ("set_interface_mode", ("eth0", "rx"), "set", IFACE + ["mode", "rx"]),
    ("delete_interface_mode", ("eth0",), "delete", IFACE + ["mode"]),
]

ROLLING = "2026.09.23-0027-rolling"


def _ops(builder):
    return [(item["op"], item["path"]) for item in builder.get_operations()]


@pytest.mark.parametrize("version", ["1.4", "1.5", ROLLING])
@pytest.mark.parametrize("method, args, op, expected_path", COMMON_CASES)
def test_lldp_common_paths(version, method, args, op, expected_path):
    builder = LLDPBatchBuilder(version=version)
    getattr(builder, method)(*args)
    assert _ops(builder) == [(op, expected_path)]


@pytest.mark.parametrize("method, args, op, expected_path", V14_CASES)
def test_lldp_v1_4_paths(method, args, op, expected_path):
    builder = LLDPBatchBuilder(version="1.4")
    getattr(builder, method)(*args)
    assert _ops(builder) == [(op, expected_path)]


@pytest.mark.parametrize("version", ["1.5", ROLLING])
@pytest.mark.parametrize("method, args, op, expected_path", V15_CASES)
def test_lldp_v1_5_paths(version, method, args, op, expected_path):
    builder = LLDPBatchBuilder(version=version)
    getattr(builder, method)(*args)
    assert _ops(builder) == [(op, expected_path)]


@pytest.mark.parametrize("method, args, op, expected_path", V15_CASES)
def test_lldp_mode_rejected_on_1_4(method, args, op, expected_path):
    builder = LLDPBatchBuilder(version="1.4")
    with pytest.raises(ValueError, match="^lldp interface mode is not supported on this device$"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


@pytest.mark.parametrize("version", ["1.5", ROLLING])
@pytest.mark.parametrize("method, args, op, expected_path", V14_CASES)
def test_lldp_disable_rejected_on_1_5(version, method, args, op, expected_path):
    builder = LLDPBatchBuilder(version=version)
    with pytest.raises(ValueError, match="^lldp interface disable is not supported on this device$"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def test_every_builder_op_has_a_golden_row():
    ops = {
        name
        for name, _ in inspect.getmembers(LLDPBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    assert ops == {case[0] for case in COMMON_CASES + V14_CASES + V15_CASES}


@pytest.mark.parametrize(
    "version, expected",
    [("1.4", LLDPMapperV1_4), ("1.4.3", LLDPMapperV1_4), ("1.5", LLDPMapperV1_5), (ROLLING, LLDPMapperV1_5)],
)
def test_registry_returns_the_version_subclass(version, expected):
    mapper = CommandMapperRegistry.get_mapper("lldp", version)
    assert type(mapper) is expected
    assert isinstance(mapper, LLDPMapper)


def test_version_only_methods_stay_on_their_subclass():
    assert not hasattr(LLDPMapper, "get_interface_disable")
    assert not hasattr(LLDPMapper, "get_interface_mode")
    assert not hasattr(LLDPMapperV1_4, "get_interface_mode")
    assert not hasattr(LLDPMapperV1_5, "get_interface_disable")
    assert "MergedMapper" not in inspect.getsource(lldp_versions)


def test_capabilities_follow_the_mapper():
    v14 = LLDPBatchBuilder(version="1.4").get_capabilities()
    v15 = LLDPBatchBuilder(version=ROLLING).get_capabilities()
    assert "version_info" not in v14
    assert v14["features"] == {"interface_mode": False, "interface_disable": True}
    assert v15["features"] == {"interface_mode": True, "interface_disable": False}
    assert v14["values"]["modes"] == []
    assert v15["values"]["modes"] == ["rx-tx", "rx", "tx", "disable"]
    for caps in (v14, v15):
        assert caps["values"]["datums"] == ["WGS84", "NAD83", "MLLW"]
        assert caps["values"]["legacy_protocols"] == ["cdp", "edp", "fdp", "sonmp"]
    assert v14["defaults"] == {"datum": "WGS84", "altitude": "0"}
    assert v15["defaults"] == {"datum": "WGS84", "altitude": "0", "mode": "rx-tx"}


def test_capabilities_read_the_allowlist_not_the_version(monkeypatch):
    """A 1.4 string with a 1.5 mapper reports the 1.5 leaves."""
    monkeypatch.setattr(
        CommandMapperRegistry, "get_mapper", lambda _feature, version: LLDPMapperV1_5(version)
    )
    caps = LLDPBatchBuilder(version="1.4").get_capabilities()
    assert caps["features"] == {"interface_mode": True, "interface_disable": False}


def test_parse_feeds_the_router_model():
    tree = {
        "service": {
            "lldp": {
                "management-address": ["192.0.2.1", "2001:db8::7"],
                "snmp": {},
                "legacy-protocols": {"cdp": {}, "sonmp": {}},
                "interface": {
                    "eth1": {"disable": {}},
                    "eth0": {
                        "mode": "rx",
                        "location": {
                            "coordinate-based": {
                                "altitude": "10",
                                "datum": "NAD83",
                                "latitude": "37.524449N",
                                "longitude": "122.267255W",
                            },
                            "elin": "1234567890",
                        },
                    },
                    "all": {"location": {}},
                },
            }
        }
    }
    mapper = cast(LLDPMapper, CommandMapperRegistry.get_mapper("lldp", ROLLING))
    parsed = LLDPConfig(**mapper.parse_config(tree)).model_dump()
    assert parsed == {
        "configured": True,
        "management_addresses": ["192.0.2.1", "2001:db8::7"],
        "snmp_enabled": True,
        "legacy_protocols": {"cdp": True, "edp": False, "fdp": False, "sonmp": True},
        "interfaces": [
            {
                "name": "all",
                "mode": None,
                "disable": False,
                "location": {"coordinate_based": None, "elin": None},
            },
            {
                "name": "eth0",
                "mode": "rx",
                "disable": False,
                "location": {
                    "coordinate_based": {
                        "altitude": "10",
                        "datum": "NAD83",
                        "latitude": "37.524449N",
                        "longitude": "122.267255W",
                    },
                    "elin": "1234567890",
                },
            },
            {"name": "eth1", "mode": None, "disable": True, "location": None},
        ],
    }


def test_parse_bare_service_is_configured():
    mapper = cast(LLDPMapper, CommandMapperRegistry.get_mapper("lldp", "1.4"))
    parsed = LLDPConfig(**mapper.parse_config({"service": {"lldp": {}}})).model_dump()
    assert parsed["configured"] is True
    assert parsed["interfaces"] == []
    assert parsed["legacy_protocols"] == {"cdp": False, "edp": False, "fdp": False, "sonmp": False}


def test_parse_absent_service_has_the_same_shape():
    mapper = cast(LLDPMapper, CommandMapperRegistry.get_mapper("lldp", "1.4"))
    parsed = LLDPConfig(**mapper.parse_config({})).model_dump()
    assert parsed == {
        "configured": False,
        "management_addresses": [],
        "snmp_enabled": False,
        "legacy_protocols": {"cdp": False, "edp": False, "fdp": False, "sonmp": False},
        "interfaces": [],
    }


def test_parse_single_management_address_string():
    mapper = cast(LLDPMapper, CommandMapperRegistry.get_mapper("lldp", "1.4"))
    parsed = mapper.parse_config({"service": {"lldp": {"management-address": "192.0.2.1"}}})
    assert parsed["management_addresses"] == ["192.0.2.1"]
