"""System option performance on SystemMapper: profiles and multi flag per version, paths, parse.

The leaf once had its own mapper, registry entry and version package; they
are gone, and these tests keep it that way.
"""

import inspect
from pathlib import Path

import pytest

from vyos_builders.system import SystemBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.system import config_parse
from vyos_mappers.system.system_versions import SystemMapperV1_4, SystemMapperV1_5, get_system_mapper

ROLLING = "2026.09.23-0027-rolling"

# Lab `allowed:` lines of system option performance.
V1_4_PROFILES = ["throughput", "latency"]
V1_5_PROFILES = ["network-throughput", "network-latency", "power-save", "virtual-host", "virtual-guest"]

# vyos_mappers/system (system_versions' parent).
SYSTEM_PACKAGE = Path(inspect.getfile(SystemMapperV1_4)).parents[1]


@pytest.mark.parametrize(
    ("performance_node", "expected"),
    [
        ({"network-throughput": {}}, ["network-throughput"]),
        ("network-throughput", ["network-throughput"]),
        (["network-throughput"], ["network-throughput"]),
        (["network-latency", "power-save"], ["network-latency", "power-save"]),
        ([], []),
        ({}, []),
        (None, []),
    ],
)
def test_parse_performance_shapes(performance_node, expected):
    assert config_parse.parse_performance_option({"performance": performance_node}) == expected


@pytest.mark.parametrize("version", ["1.4", ROLLING])
def test_get_config_returns_every_profile(version):
    tree = {"system": {"option": {"performance": ["network-latency", "power-save"]}}}
    assert get_system_mapper(version).parse_config(tree)["performance"] == ["network-latency", "power-save"]
    assert get_system_mapper(version).parse_config({"system": {}})["performance"] == []


@pytest.mark.parametrize(
    "version, expected_class, profiles, multi",
    [
        ("1.4", SystemMapperV1_4, V1_4_PROFILES, False),
        ("1.4.3", SystemMapperV1_4, V1_4_PROFILES, False),
        ("1.5", SystemMapperV1_5, V1_5_PROFILES, True),
        (ROLLING, SystemMapperV1_5, V1_5_PROFILES, True),
    ],
)
def test_profiles_and_multi_flag_per_version(version, expected_class, profiles, multi):
    """Lab: 1.4 takes one of two profiles; 1.5 five others and the leaf is ``multi:``."""
    mapper = get_system_mapper(version)
    assert type(mapper) is expected_class
    assert list(mapper.performance_profiles()) == profiles
    assert mapper.performance_is_multi() is multi


def test_the_shared_class_carries_the_1_4_list_and_1_5_overrides_it():
    assert "performance_profiles" not in vars(SystemMapperV1_4)
    assert "performance_is_multi" not in vars(SystemMapperV1_4)
    assert {"performance_profiles", "performance_is_multi"} <= set(vars(SystemMapperV1_5))


@pytest.mark.parametrize("version", ["1.4", ROLLING])
def test_paths_are_the_same_on_both_versions(version):
    mapper = get_system_mapper(version)
    assert mapper.get_performance_path("latency") == ["system", "option", "performance", "latency"]
    assert mapper.get_delete_performance_path() == ["system", "option", "performance"]


@pytest.mark.parametrize(
    "version, profiles, multi", [("1.4", V1_4_PROFILES, False), (ROLLING, V1_5_PROFILES, True)]
)
def test_capabilities_carry_the_profiles_and_the_multi_flag(version, profiles, multi):
    caps = SystemBatchBuilder(version=version).get_capabilities()
    assert caps["values"]["performance_profiles"] == profiles
    assert caps["performance_multi"] is multi
    assert "performance_options" not in caps


def test_the_separate_performance_mapper_is_gone():
    assert not (SYSTEM_PACKAGE / "performance.py").exists()
    assert not (SYSTEM_PACKAGE / "performance_versions").exists()
    assert "system_performance" not in CommandMapperRegistry._features
