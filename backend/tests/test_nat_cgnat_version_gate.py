"""CGNAT version gating.

``nat cgnat`` only exists from VyOS 1.5. Its path methods live on the 1.5
subclass, the shared mapper's allowlist reports the node only where every one
of them exists, the builder calls ``require_node`` before reading a path, and
capabilities read the allowlist instead of the version string.
"""

import inspect
from pathlib import Path

import pytest

from vyos_builders.nat import NATBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.nat.nat import CGNAT_NODE, FQDN_NODE, NATMapper
from vyos_mappers.nat.nat_versions import get_nat_mapper
from vyos_mappers.nat.nat_versions.v1_5 import NATMapper_v1_5

VERSIONS_DIR = Path(__file__).resolve().parents[1] / "vyos_mappers" / "nat" / "nat_versions"

CGNAT_METHODS = list(NATMapper._VERSIONED_NODES[CGNAT_NODE])
CGNAT_OPS = sorted(
    name
    for name, _ in inspect.getmembers(NATBatchBuilder, predicate=inspect.isfunction)
    if name.startswith(("set_cgnat", "delete_cgnat"))
)


def _dummy_args(method):
    """10 for rule numbers and seq, a pool or range string otherwise."""
    params = inspect.signature(method).parameters
    return [10 if p in ("rule_number", "seq") else "x" for p in params]


def test_every_cgnat_path_method_is_listed():
    on_subclass = {
        name
        for name, _ in inspect.getmembers(NATMapper_v1_5, predicate=inspect.isfunction)
        if name.startswith("get_cgnat")
    }
    assert on_subclass == set(CGNAT_METHODS)
    assert len(CGNAT_METHODS) == 19


@pytest.mark.parametrize("name", CGNAT_METHODS)
def test_shared_mapper_has_no_cgnat_path(name):
    """1.4 does not gain the 1.5 command: the method is only on the subclass."""
    assert not hasattr(NATMapper, name)
    assert not hasattr(get_nat_mapper("1.4"), name)


@pytest.mark.parametrize("name", CGNAT_METHODS)
def test_v15_mapper_emits_every_cgnat_path(name):
    method = getattr(get_nat_mapper("1.5"), name)
    path = method(*_dummy_args(method))
    assert path[:2] == ["nat", "cgnat"]


@pytest.mark.parametrize(
    "version, expected",
    [
        ("1.4", frozenset()),
        ("1.4.3", frozenset()),
        ("1.5", frozenset({CGNAT_NODE, FQDN_NODE})),
        ("2026.09.23-0027-rolling", frozenset({CGNAT_NODE, FQDN_NODE})),
    ],
)
def test_allowlist_by_version(version, expected):
    mapper = CommandMapperRegistry.get_mapper("nat", version)
    assert isinstance(mapper, NATMapper)
    assert mapper.versioned_nodes() == expected


def test_factory_returns_the_shared_class_on_1_4():
    assert type(get_nat_mapper("1.4")) is NATMapper
    assert type(get_nat_mapper("1.5")) is NATMapper_v1_5


def test_no_empty_1_4_version_file():
    assert sorted(p.name for p in VERSIONS_DIR.glob("*.py")) == ["__init__.py", "v1_5.py"]


def test_mappers_define_no_init_override():
    assert "__init__" not in vars(NATMapper)
    assert "__init__" not in vars(NATMapper_v1_5)


@pytest.mark.parametrize("op", CGNAT_OPS)
def test_v14_builder_rejects_every_cgnat_op_with_nothing_queued(op):
    builder = NATBatchBuilder(version="1.4")
    method = getattr(builder, op)
    with pytest.raises(ValueError, match="nat cgnat is not supported on this device"):
        method(*_dummy_args(method))
    assert builder.get_operations() == []


@pytest.mark.parametrize("op", CGNAT_OPS)
def test_v15_builder_emits_every_cgnat_op(op):
    builder = NATBatchBuilder(version="1.5")
    method = getattr(builder, op)
    method(*_dummy_args(method))
    [operation] = builder.get_operations()
    assert operation["path"][:2] == ["nat", "cgnat"]


def test_v14_capabilities_hide_cgnat():
    caps = NATBatchBuilder(version="1.4").get_capabilities()
    assert caps["nat_types"]["cgnat"]["supported"] is False
    assert caps["operations"]["cgnat"] == []


def test_v15_capabilities_advertise_cgnat():
    caps = NATBatchBuilder(version="1.5").get_capabilities()
    assert caps["nat_types"]["cgnat"]["supported"] is True
    assert sorted(caps["operations"]["cgnat"]) == CGNAT_OPS


def test_capabilities_report_cgnat_once_and_no_version_flags():
    caps = NATBatchBuilder(version="1.5").get_capabilities()
    assert "cgnat" not in caps["features"]
    assert "version_info" not in caps


def test_cgnat_capability_reads_the_mapper(monkeypatch):
    """A handwritten version check in get_capabilities() would ignore this."""
    monkeypatch.setattr(NATMapper_v1_5, "versioned_nodes", lambda self: frozenset())
    caps = NATBatchBuilder(version="1.5").get_capabilities()
    assert caps["nat_types"]["cgnat"]["supported"] is False
    assert caps["operations"]["cgnat"] == []


def test_cgnat_ops_read_the_mapper(monkeypatch):
    monkeypatch.setattr(NATMapper_v1_5, "versioned_nodes", lambda self: frozenset())
    builder = NATBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match="not supported on this device"):
        builder.set_cgnat_rule(10)
    assert builder.get_operations() == []
