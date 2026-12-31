"""L2TPv3 IPv6 interface-identifier capabilities read the mapper allowlist.

``interfaces l2tpv3 <name> ipv6 address interface-identifier`` has no node.def
on 1.4 (100.64.64.4) and has one on 1.5 (100.64.64.5). The path methods live on
the 1.5 subclass. Capabilities and builder ops read that set.
"""

from pathlib import Path

import pytest
from fastapi import HTTPException

from routers.interfaces.interface_batch import BatchOperation, BatchRequest, run_interface_batch
from vyos_builders.interfaces.l2tpv3 import L2TPv3InterfaceBuilderMixin
from vyos_mappers.interfaces.l2tpv3 import L2TPv3InterfaceMapper
from vyos_mappers.interfaces.l2tpv3_versions import get_l2tpv3_mapper
from vyos_mappers.interfaces.l2tpv3_versions.v1_5 import L2TPv3Mapper_v1_5

REPO = Path(__file__).resolve().parents[2]
MODAL = REPO / "frontend/src/components/interfaces/L2TPv3Modal.tsx"

IFACE = "l2tpeth0"
IID = "::1"

V15_CASES = [
    (
        "set_ipv6_address_interface_identifier",
        (IFACE, IID),
        "set",
        ["interfaces", "l2tpv3", IFACE, "ipv6", "address", "interface-identifier", IID],
    ),
    (
        "delete_ipv6_address_interface_identifier",
        (IFACE,),
        "delete",
        ["interfaces", "l2tpv3", IFACE, "ipv6", "address", "interface-identifier"],
    ),
]


def _ops(builder):
    return [(item["op"], item["path"]) for item in builder.get_operations()]


def test_v14_mapper_has_no_interface_identifier_path():
    mapper = get_l2tpv3_mapper("1.4")
    assert type(mapper) is L2TPv3InterfaceMapper
    assert mapper.versioned_nodes() == frozenset()
    assert not hasattr(mapper, "get_ipv6_address_interface_identifier")
    assert not hasattr(mapper, "get_ipv6_address_interface_identifier_path")


def test_v15_mapper_emits_interface_identifier_path():
    mapper = get_l2tpv3_mapper("1.5")
    assert isinstance(mapper, L2TPv3Mapper_v1_5)
    assert mapper.versioned_nodes() == frozenset({"ipv6_address_interface_identifier"})
    assert mapper.get_ipv6_address_interface_identifier(IFACE, IID) == [
        "interfaces", "l2tpv3", IFACE, "ipv6", "address", "interface-identifier", IID,
    ]


@pytest.mark.parametrize("method, args, op, expected_path", V15_CASES)
def test_v15_builder_ops_emit(method, args, op, expected_path):
    builder = L2TPv3InterfaceBuilderMixin(version="1.5")
    getattr(builder, method)(*args)
    assert _ops(builder) == [(op, expected_path)]


@pytest.mark.parametrize("method, args, op, expected_path", V15_CASES)
def test_v14_builder_ops_rejected(method, args, op, expected_path):
    builder = L2TPv3InterfaceBuilderMixin(version="1.4")
    with pytest.raises(ValueError, match="not supported on this device"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def test_shared_address_still_emits_on_1_4():
    builder = L2TPv3InterfaceBuilderMixin(version="1.4")
    builder.set_interface_address(IFACE, "192.0.2.1/32")
    assert _ops(builder) == [
        ("set", ["interfaces", "l2tpv3", IFACE, "address", "192.0.2.1/32"]),
    ]


def test_v14_capabilities_hide_interface_identifier():
    caps = L2TPv3InterfaceBuilderMixin(version="1.4").get_capabilities()
    assert caps["features"]["ipv6_address_interface_identifier"]["supported"] is False
    assert caps["features"]["address"]["supported"] is True


def test_v15_capabilities_advertise_interface_identifier():
    caps = L2TPv3InterfaceBuilderMixin(version="1.5").get_capabilities()
    assert caps["features"]["ipv6_address_interface_identifier"]["supported"] is True


def test_interface_identifier_capability_reads_the_mapper(monkeypatch):
    """A handwritten version check in get_capabilities() would ignore this."""
    monkeypatch.setattr(
        L2TPv3InterfaceMapper,
        "versioned_nodes",
        lambda self: frozenset(),
    )
    caps = L2TPv3InterfaceBuilderMixin(version="1.5").get_capabilities()
    assert caps["features"]["ipv6_address_interface_identifier"]["supported"] is False
    builder = L2TPv3InterfaceBuilderMixin(version="1.5")
    with pytest.raises(ValueError, match="not supported on this device"):
        builder.set_ipv6_address_interface_identifier(IFACE, IID)
    assert builder.get_operations() == []


def test_parse_reads_interface_identifier():
    """The shared parse reads the leaf; on 1.4 it is absent and stays None."""
    raw = {"interfaces": {"l2tpv3": {IFACE: {"ipv6": {"address": {"interface-identifier": IID}}}}}}
    parsed = get_l2tpv3_mapper("1.5").parse_config(raw)
    assert parsed["interfaces"][0]["ipv6_address_interface_identifier"] == IID
    parsed = get_l2tpv3_mapper("1.4").parse_config({"interfaces": {"l2tpv3": {IFACE: {}}}})
    assert parsed["interfaces"][0]["ipv6_address_interface_identifier"] is None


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


def test_batch_writes_interface_identifier_on_1_5():
    service = _FakeService()
    builder = L2TPv3InterfaceBuilderMixin(version="1.5")
    req = BatchRequest(
        interface=IFACE,
        operations=[BatchOperation(op="set_ipv6_address_interface_identifier", value=IID)],
    )
    result = run_interface_batch(service, builder, req)
    assert result.success is True
    assert service.executed is builder
    assert _ops(builder) == [
        ("set", ["interfaces", "l2tpv3", IFACE, "ipv6", "address", "interface-identifier", IID]),
    ]


def test_batch_rejects_interface_identifier_on_1_4_without_commit():
    service = _FakeService()
    builder = L2TPv3InterfaceBuilderMixin(version="1.4")
    req = BatchRequest(
        interface=IFACE,
        operations=[BatchOperation(op="set_ipv6_address_interface_identifier", value=IID)],
    )
    with pytest.raises(HTTPException) as ei:
        run_interface_batch(service, builder, req)
    assert ei.value.status_code == 400
    assert "not supported on this device" in ei.value.detail
    assert service.executed is None
    assert builder.get_operations() == []


def test_modal_gates_interface_identifier_on_capability():
    text = MODAL.read_text()
    assert 'l2tpv3Supports(capabilities, "ipv6_address_interface_identifier")' in text
    assert "identifierSupported && (" in text
    # The save ops drop the leaf from the form when the device lacks it.
    save_ops = (REPO / "frontend/src/lib/api/l2tpv3-save-ops.ts").read_text()
    assert 'l2tpv3Supports(caps, "ipv6_address_interface_identifier")' in save_ops
    for source in (text, save_ops):
        assert "version_info" not in source
        assert "is_1_5" not in source


@pytest.mark.parametrize("version", ["1.4.3", "2026.09.23-0027-rolling"])
def test_ranges_match_the_lab_validators(version):
    assert get_l2tpv3_mapper(version).ranges() == {
        "mtu": {"min": 68, "max": 16000},
        "tunnel_id": {"min": 1, "max": 429496729},
        "peer_tunnel_id": {"min": 1, "max": 429496729},
        "session_id": {"min": 1, "max": 429496729},
        "peer_session_id": {"min": 1, "max": 429496729},
        "destination_port": {"min": 1, "max": 65535},
        "source_port": {"min": 1, "max": 65535},
        "adjust_mss": {"min": 536, "max": 65534},
        "arp_cache_timeout": {"min": 1, "max": 86400},
        "base_reachable_time": {"min": 1, "max": 86400},
        "dup_addr_detect_transmits": {"min": 0, "max": 2147483647},
    }


@pytest.mark.parametrize("version", ["1.4.3", "2026.09.23-0027-rolling"])
def test_capabilities_serve_the_mapper_ranges(monkeypatch, version):
    monkeypatch.setattr(L2TPv3InterfaceMapper, "ranges", lambda self: {"mtu": {"min": 7, "max": 9}})
    monkeypatch.setattr(L2TPv3InterfaceMapper, "adjust_mss_keywords", lambda self: ["kw"])
    caps = L2TPv3InterfaceBuilderMixin(version=version).get_capabilities()
    assert caps["ranges"] == {"mtu": {"min": 7, "max": 9}}
    assert caps["values"]["adjust_mss_keywords"] == ["kw"]
