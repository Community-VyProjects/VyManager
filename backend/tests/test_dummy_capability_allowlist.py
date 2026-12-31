"""Dummy MAC and netns capabilities read the mapper allowlist.

validateTmplPath: ``interfaces dummy dum0 mac`` and ``netns`` are INVALID on
1.4 (100.64.64.4) and VALID on 1.5 (100.64.64.5). Path methods live on the
1.5 subclass. Capabilities and builder ops read that set.
"""

from pathlib import Path

import pytest
from fastapi import HTTPException

from routers.interfaces.interface_batch import BatchOperation, BatchRequest, run_interface_batch
from vyos_builders.interfaces.dummy import DummyInterfaceBuilderMixin
from vyos_mappers.interfaces.dummy import DummyInterfaceMapper
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.dummy_versions import get_dummy_mapper
from vyos_mappers.interfaces.dummy_versions.v1_5 import DummyMapper_v1_5

REPO = Path(__file__).resolve().parents[2]
MODAL = REPO / "frontend/src/components/interfaces/DummyModal.tsx"
VERSIONS_DIR = REPO / "backend/vyos_mappers/interfaces/dummy_versions"

# ``show version`` on the 1.5 lab reports a rolling build, not "1.5".
ROLLING = "2026.09.23-0027-rolling"

MAC = "00:11:22:33:44:55"
NETNS = "ns1"

V15_CASES = [
    ("set_mac", ( "dum0", MAC), "set", ["interfaces", "dummy", "dum0", "mac", MAC]),
    ("delete_mac", ("dum0",), "delete", ["interfaces", "dummy", "dum0", "mac"]),
    ("set_netns", ("dum0", NETNS), "set", ["interfaces", "dummy", "dum0", "netns", NETNS]),
    ("delete_netns", ("dum0",), "delete", ["interfaces", "dummy", "dum0", "netns"]),
]


def _ops(builder):
    return [(item["op"], item["path"]) for item in builder.get_operations()]


@pytest.mark.parametrize("version", ["1.4", "1.4.3"])
def test_v14_mapper_is_the_shared_class(version):
    mapper = get_dummy_mapper(version)
    assert type(mapper) is DummyInterfaceMapper
    assert mapper.versioned_nodes() == frozenset()
    assert not hasattr(mapper, "get_mac")
    assert not hasattr(mapper, "get_netns")


def test_no_v14_version_file():
    """Both labs share every 1.4 leaf, so 1.4 has no subclass file."""
    assert (VERSIONS_DIR / "__init__.py").is_file()
    assert (VERSIONS_DIR / "v1_5.py").is_file()
    assert not (VERSIONS_DIR / "v1_4.py").exists()


@pytest.mark.parametrize("version", ["1.5", ROLLING, "latest", "1.6", ""])
def test_v15_mapper_emits_mac_and_netns_paths(version):
    mapper = get_dummy_mapper(version)
    assert isinstance(mapper, DummyMapper_v1_5)
    assert mapper.versioned_nodes() == frozenset({"mac", "netns"})
    assert mapper.get_mac("dum0", MAC) == ["interfaces", "dummy", "dum0", "mac", MAC]
    assert mapper.get_mac_path("dum0") == ["interfaces", "dummy", "dum0", "mac"]
    assert mapper.get_netns("dum0", NETNS) == ["interfaces", "dummy", "dum0", "netns", NETNS]
    assert mapper.get_netns_path("dum0") == ["interfaces", "dummy", "dum0", "netns"]


def test_registry_sends_a_rolling_version_to_the_v15_mapper():
    assert isinstance(CommandMapperRegistry.get_mapper("interface_dummy", ROLLING), DummyMapper_v1_5)
    assert type(CommandMapperRegistry.get_mapper("interface_dummy", "1.4")) is DummyInterfaceMapper


def test_rolling_capabilities_advertise_mac_and_netns():
    caps = DummyInterfaceBuilderMixin(version=ROLLING).get_capabilities()
    assert caps["features"]["mac"]["supported"] is True
    assert caps["features"]["netns"]["supported"] is True
    builder = DummyInterfaceBuilderMixin(version=ROLLING)
    builder.set_mac("dum0", MAC)
    assert _ops(builder) == [("set", ["interfaces", "dummy", "dum0", "mac", MAC])]


@pytest.mark.parametrize("method, args, op, expected_path", V15_CASES)
def test_v15_builder_ops_emit(method, args, op, expected_path):
    builder = DummyInterfaceBuilderMixin(version="1.5")
    getattr(builder, method)(*args)
    assert _ops(builder) == [(op, expected_path)]


@pytest.mark.parametrize("method, args, op, expected_path", V15_CASES)
def test_v14_builder_ops_rejected(method, args, op, expected_path):
    builder = DummyInterfaceBuilderMixin(version="1.4")
    with pytest.raises(ValueError, match="not supported on this device"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def test_v14_capabilities_hide_mac_and_netns():
    caps = DummyInterfaceBuilderMixin(version="1.4").get_capabilities()
    assert caps["features"]["mac"]["supported"] is False
    assert caps["features"]["netns"]["supported"] is False
    assert caps["features"]["address"]["supported"] is True
    assert caps["features"]["address_ipv6_network"]["supported"] is False


def test_v15_capabilities_advertise_mac_and_netns():
    caps = DummyInterfaceBuilderMixin(version="1.5").get_capabilities()
    assert caps["features"]["mac"]["supported"] is True
    assert caps["features"]["netns"]["supported"] is True
    assert caps["features"]["address_ipv6_network"]["supported"] is True


@pytest.mark.parametrize("version,allowed", [("1.4", False), ("1.4.3", False), ("1.5", True), (ROLLING, True)])
def test_address_ipv6_network_reads_the_mapper(version, allowed):
    """Lab: `set interfaces dummy dum9 address 2001:db8::/64` fails `ip-host`
    on 1.4 and commits on 1.5 (`interface-address`)."""
    mapper = get_dummy_mapper(version)
    assert mapper.address_allows_ipv6_network() is allowed
    caps = DummyInterfaceBuilderMixin(version=version).get_capabilities()
    assert caps["features"]["address_ipv6_network"]["supported"] is allowed


def test_address_ipv6_network_capability_is_not_a_version_check(monkeypatch):
    monkeypatch.setattr(DummyInterfaceMapper, "address_allows_ipv6_network", lambda self: True)
    caps = DummyInterfaceBuilderMixin(version="1.4.3").get_capabilities()
    assert caps["features"]["address_ipv6_network"]["supported"] is True


def test_mac_capability_reads_the_mapper(monkeypatch):
    """A handwritten version check in get_capabilities() would ignore this."""
    monkeypatch.setattr(
        DummyInterfaceMapper,
        "versioned_nodes",
        lambda self: frozenset(),
    )
    caps = DummyInterfaceBuilderMixin(version="1.5").get_capabilities()
    assert caps["features"]["mac"]["supported"] is False
    assert caps["features"]["netns"]["supported"] is False
    builder = DummyInterfaceBuilderMixin(version="1.5")
    with pytest.raises(ValueError, match="not supported on this device"):
        builder.set_mac("dum0", MAC)
    assert builder.get_operations() == []


class _FakeResponse:
    def __init__(self):
        self.status = 200
        self.result = {"ok": True}
        self.error = None


class _FakeService:
    def __init__(self):
        self.executed = None

    def execute_batch(self, batch):
        self.executed = batch
        return _FakeResponse()


def test_batch_writes_mac_on_1_5():
    service = _FakeService()
    builder = DummyInterfaceBuilderMixin(version="1.5")
    req = BatchRequest(
        interface="dum0",
        operations=[BatchOperation(op="set_mac", value=MAC)],
    )
    result = run_interface_batch(service, builder, req)
    assert result.success is True
    assert service.executed is builder
    assert _ops(builder) == [("set", ["interfaces", "dummy", "dum0", "mac", MAC])]


def test_batch_rejects_mac_on_1_4_without_commit():
    service = _FakeService()
    builder = DummyInterfaceBuilderMixin(version="1.4")
    req = BatchRequest(
        interface="dum0",
        operations=[BatchOperation(op="set_mac", value=MAC)],
    )
    with pytest.raises(HTTPException) as ei:
        run_interface_batch(service, builder, req)
    assert ei.value.status_code == 400
    assert "not supported on this device" in ei.value.detail
    assert service.executed is None
    assert builder.get_operations() == []


def test_modal_gates_mac_and_netns_on_capability():
    text = MODAL.read_text()
    assert 'const hasMac = dummySupports(capabilities, "mac")' in text
    assert 'const hasNetns = dummySupports(capabilities, "netns")' in text
    assert "version_info" not in text
    assert "is_1_5" not in text


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_source_validation_values_come_from_the_mapper(monkeypatch, version):
    """Lab ``allowed:`` of ``ip source-validation`` on both versions."""
    builder = DummyInterfaceBuilderMixin(version=version)
    assert builder.get_capabilities()["values"] == {"source_validation": ["strict", "loose", "disable"]}
    monkeypatch.setattr(DummyInterfaceMapper, "source_validation_values", lambda self: ["loose"])
    assert builder.get_capabilities()["values"] == {"source_validation": ["loose"]}


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_ranges_match_the_lab_validators(version):
    assert get_dummy_mapper(version).ranges() == {
        "mtu": {"min": 68, "max": 16000},
    }


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_capabilities_serve_the_mapper_ranges(monkeypatch, version):
    monkeypatch.setattr(DummyInterfaceMapper, "ranges", lambda self: {"mtu": {"min": 7, "max": 9}})
    caps = DummyInterfaceBuilderMixin(version=version).get_capabilities()
    assert caps["ranges"] == {"mtu": {"min": 7, "max": 9}}
