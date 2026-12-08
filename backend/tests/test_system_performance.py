"""System option performance mapper: profile lists per version, factory, parse."""

import inspect
from pathlib import Path

import pytest

from vyos_mappers import CommandMapperRegistry
from vyos_mappers.system import performance_versions
from vyos_mappers.system.performance import SystemPerformanceMapper
from vyos_mappers.system.performance_versions import SystemPerformanceMapperV1_5, get_system_performance_mapper

ROLLING = "2026.09.23-0027-rolling"

# Lab `allowed:` lines of system option performance.
V1_4_PROFILES = ["throughput", "latency"]
V1_5_PROFILES = ["network-throughput", "network-latency", "power-save", "virtual-host", "virtual-guest"]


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
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_parse_performance_shapes(version, performance_node, expected):
    mapper = get_system_performance_mapper(version)

    assert mapper.parse_performance({"performance": performance_node}) == expected


def test_parse_performance_without_the_leaf():
    assert SystemPerformanceMapper("1.4").parse_performance({}) == []


@pytest.mark.parametrize(
    "version, multi", [("1.4", False), ("1.4.3", False), ("1.5", True), (ROLLING, True)]
)
def test_the_leaf_is_single_on_1_4_and_multi_on_1_5(version, multi):
    """Lab: ``option performance`` has ``multi:`` on 1.5 only."""
    assert get_system_performance_mapper(version).performance_is_multi() is multi


@pytest.mark.parametrize(
    "version, expected_class, profiles",
    [
        ("1.4", SystemPerformanceMapper, V1_4_PROFILES),
        ("1.4.3", SystemPerformanceMapper, V1_4_PROFILES),
        ("1.5", SystemPerformanceMapperV1_5, V1_5_PROFILES),
        (ROLLING, SystemPerformanceMapperV1_5, V1_5_PROFILES),
    ],
)
def test_factory_class_and_profiles_per_version(version, expected_class, profiles):
    mapper = CommandMapperRegistry.get_mapper("system_performance", version)
    assert type(mapper) is expected_class
    assert type(get_system_performance_mapper(version)) is expected_class
    assert isinstance(mapper, SystemPerformanceMapper)
    assert mapper.get_valid_performance_values() == profiles
    options = mapper.get_valid_performance_options()
    assert [option[0] for option in options] == profiles
    assert all(len(option) == 3 and all(option) for option in options)


@pytest.mark.parametrize("version", ["1.4", ROLLING])
def test_paths_are_the_same_on_both_versions(version):
    mapper = get_system_performance_mapper(version)
    assert mapper.get_performance_set_path("latency") == ["system", "option", "performance", "latency"]
    assert mapper.get_performance_delete_path() == ["system", "option", "performance"]
    assert mapper.get_delete_performance_profile_path("latency") == ["system", "option", "performance", "latency"]


def test_only_the_1_5_subclass_file_exists():
    package = Path(inspect.getfile(performance_versions)).parent
    assert sorted(path.name for path in package.glob("*.py")) == ["__init__.py", "v1_5.py"]
    assert Path(inspect.getfile(SystemPerformanceMapperV1_5)).name == "v1_5.py"
    assert Path(inspect.getfile(SystemPerformanceMapper)).name == "performance.py"


def test_the_subclass_only_overrides_the_profile_list_and_the_multi_flag():
    assert [name for name in vars(SystemPerformanceMapperV1_5) if not name.startswith("_")] == [
        "get_valid_performance_options",
        "performance_is_multi",
    ]
    assert "__init__" not in vars(SystemPerformanceMapper)
    assert "__init__" not in vars(SystemPerformanceMapperV1_5)
