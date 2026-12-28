"""MACsec 1.5-only leaves: capabilities and ops read the mapper allowlist.

``interfaces macsec <name> ipv6 address interface-identifier`` and
``dhcpv6-options no-request-dns`` / ``no-request-domain-name`` have no node.def
on 1.4 (100.64.64.4) and have one on 1.5 (100.64.64.5). Their path methods live
on the 1.5 subclass; capabilities and builder ops read that set.
"""

import pytest
from fastapi import HTTPException

from routers.interfaces.interface_batch import BatchOperation, BatchRequest, run_interface_batch
from vyos_builders.interfaces.macsec import MacsecInterfaceBuilderMixin
from vyos_mappers.interfaces.macsec import MacsecInterfaceMapper
from vyos_mappers.interfaces.macsec_versions import get_macsec_mapper
from vyos_mappers.interfaces.macsec_versions.v1_5 import MacsecMapper_v1_5

IFACE = "macsec0"
NODES = frozenset({
    "ipv6_address_interface_identifier",
    "dhcpv6_options_no_request_dns",
    "dhcpv6_options_no_request_domain_name",
})
V15_METHODS = [
    "get_ipv6_address_interface_identifier",
    "get_ipv6_address_interface_identifier_path",
    "get_dhcpv6_options_no_request_dns",
    "get_dhcpv6_options_no_request_domain_name",
]


ROLLING = "2026.09.23-0027-rolling"


def _ops(builder):
    return [(item["op"], item["path"]) for item in builder.get_operations()]


def test_v14_mapper_has_no_versioned_paths():
    mapper = get_macsec_mapper("1.4")
    assert type(mapper) is MacsecInterfaceMapper
    assert mapper.versioned_nodes() == frozenset()
    for method in V15_METHODS:
        assert not hasattr(mapper, method)


def test_v15_mapper_has_every_versioned_path():
    mapper = get_macsec_mapper("1.5")
    assert isinstance(mapper, MacsecMapper_v1_5)
    assert mapper.versioned_nodes() == NODES
    assert "__init__" not in vars(MacsecMapper_v1_5)


@pytest.mark.parametrize("version, supported", [
    ("1.4", False), ("1.4.3", False), ("1.5", True), (ROLLING, True),
])
def test_capabilities_follow_the_allowlist(version, supported):
    caps = MacsecInterfaceBuilderMixin(version=version).get_capabilities()
    for node in NODES:
        assert caps["features"][node]["supported"] is supported
    assert caps["features"]["address"]["supported"] is True
    assert caps["values"] == {
        "cipher": ["gcm-aes-128", "gcm-aes-256"],
        "source_validation": ["strict", "loose", "disable"],
        "ipv6_accept_dad": ["0", "1", "2"],
        "adjust_mss_keywords": ["clamp-mss-to-pmtu"],
    }


@pytest.mark.parametrize("node", sorted(NODES))
def test_capability_reads_the_mapper(monkeypatch, node):
    """A handwritten version check in get_capabilities() would ignore this."""
    monkeypatch.setattr(
        MacsecInterfaceMapper,
        "versioned_nodes",
        lambda self: NODES - {node},
    )
    caps = MacsecInterfaceBuilderMixin(version="1.5").get_capabilities()
    assert caps["features"][node]["supported"] is False
    for other in NODES - {node}:
        assert caps["features"][other]["supported"] is True


def test_ops_read_the_mapper(monkeypatch):
    monkeypatch.setattr(
        MacsecInterfaceMapper,
        "versioned_nodes",
        lambda self: frozenset(),
    )
    builder = MacsecInterfaceBuilderMixin(version="1.5")
    with pytest.raises(ValueError, match="not supported on this device"):
        builder.set_dhcpv6_options_no_request_dns(IFACE)
    assert builder.get_operations() == []


def _tree(interfaces):
    return {"interfaces": {"macsec": interfaces}}


def test_parse_reads_versioned_leaves_and_defaults_them_off():
    raw = {IFACE: {
        "ipv6": {"address": {"interface-identifier": "::1"}},
        "dhcpv6-options": {"no-request-dns": {}, "no-request-domain-name": {}},
    }}
    iface = get_macsec_mapper("1.5").parse_config(_tree(raw))["interfaces"][0]
    assert iface["ipv6"]["address_interface_identifier"] == "::1"
    assert iface["dhcpv6_options"]["no_request_dns"] is True
    assert iface["dhcpv6_options"]["no_request_domain_name"] is True
    iface = get_macsec_mapper("1.4").parse_config(_tree({IFACE: {}}))["interfaces"][0]
    assert iface["ipv6"]["address_interface_identifier"] is None
    assert iface["dhcpv6_options"] is None


def test_parse_reads_bare_sections_by_key_membership():
    """A bare node left by deleting its last child still parses as present."""
    raw = {IFACE: {
        "security": {"cipher": "gcm-aes-128", "mka": {}, "static": {}},
        "dhcp-options": {},
        "dhcpv6-options": {},
        "mirror": {},
    }}
    iface = get_macsec_mapper("1.5").parse_config(_tree(raw))["interfaces"][0]
    assert iface["security"]["mka"] == {"cak": None, "ckn": None, "priority": None}
    assert iface["security"]["static"] == {"key": None, "peers": []}
    assert iface["dhcp_options"]["reject"] == []
    assert iface["dhcpv6_options"]["pd"] == {}
    assert iface["mirror_configured"] is True
    assert (iface["mirror_ingress"], iface["mirror_egress"]) == (None, None)
    iface = get_macsec_mapper("1.5").parse_config(_tree({IFACE: {}}))["interfaces"][0]
    assert iface["mirror_configured"] is False


class _FakeService:
    def __init__(self):
        self.executed = None

    def execute_batch(self, batch):
        self.executed = batch
        return type("R", (), {"status": 200, "result": None, "error": None})()


@pytest.mark.parametrize("version", ["1.5", ROLLING])
def test_batch_writes_versioned_leaf_on_1_5(version):
    service = _FakeService()
    builder = MacsecInterfaceBuilderMixin(version=version)
    req = BatchRequest(
        interface=IFACE,
        operations=[BatchOperation(op="set_ipv6_address_interface_identifier", value="::1")],
    )
    assert run_interface_batch(service, builder, req).success is True
    assert _ops(builder) == [
        ("set", ["interfaces", "macsec", IFACE, "ipv6", "address", "interface-identifier", "::1"]),
    ]


@pytest.mark.parametrize("version", ["1.4", "1.4.3"])
def test_batch_rejects_versioned_leaf_on_1_4_without_commit(version):
    service = _FakeService()
    builder = MacsecInterfaceBuilderMixin(version=version)
    req = BatchRequest(
        interface=IFACE,
        operations=[
            BatchOperation(op="set_interface_description", value="lab"),
            BatchOperation(op="set_dhcpv6_options_no_request_dns", value=None),
        ],
    )
    with pytest.raises(HTTPException) as ei:
        run_interface_batch(service, builder, req)
    assert ei.value.status_code == 400
    assert ei.value.detail == "macsec dhcpv6_options_no_request_dns is not supported on this device"
    assert service.executed is None


@pytest.mark.parametrize("version", ["1.4.3", "2026.09.23-0027-rolling"])
def test_capabilities_serve_value_lists_and_defaults(version):
    """The accept-dad values and the node.def defaults (`mtu` 1460, MKA `priority`
    255) the screen shows come from capabilities, not from copy."""
    caps = MacsecInterfaceBuilderMixin(version=version).get_capabilities()
    assert caps["values"]["ipv6_accept_dad"] == ["0", "1", "2"]
    assert caps["defaults"] == {"mtu": "1460", "mka_priority": "255"}


@pytest.mark.parametrize("version, supported", [("1.4.3", False), ("2026.09.23-0027-rolling", True)])
def test_capabilities_serve_the_address_validator_difference(version, supported):
    """1.4 validates `address` as ip-host (`2001:db8:5::/64` is rejected); 1.5 as
    interface-address (it commits; a `/127` network commits on both labs)."""
    caps = MacsecInterfaceBuilderMixin(version=version).get_capabilities()
    assert caps["features"]["address_ipv6_network"]["supported"] is supported


def test_ranges_match_the_lab_validators():
    assert get_macsec_mapper("1.4.3").ranges() == get_macsec_mapper(ROLLING).ranges() == {
        "mtu": {"min": 68, "max": 16000},
        "replay_window": {"min": 0, "max": 4294967295},
        "mka_priority": {"min": 0, "max": 255},
        # 65535 and 2147483648 pass the validator and fail at apply.
        "adjust_mss": {"min": 536, "max": 65534},
        "arp_cache_timeout": {"min": 1, "max": 86400},
        "base_reachable_time": {"min": 1, "max": 86400},
        "dup_addr_detect_transmits": {"min": 0, "max": 2147483647},
        "dhcp_default_route_distance": {"min": 1, "max": 255},
        "pd_id": {"min": 0, "max": 4294967295},
        "pd_length": {"min": 32, "max": 64},
        "pd_interface_address": {"min": 0, "max": 4294967295},
        "pd_sla_id": {"min": 0, "max": 65535},
    }


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_capabilities_serve_the_mapper_ranges(monkeypatch, version):
    monkeypatch.setattr(MacsecInterfaceMapper, "ranges", lambda self: {"mtu": {"min": 7, "max": 9}})
    monkeypatch.setattr(MacsecInterfaceMapper, "adjust_mss_keywords", lambda self: ["x"])
    caps = MacsecInterfaceBuilderMixin(version=version).get_capabilities()
    assert caps["ranges"] == {"mtu": {"min": 7, "max": 9}}
    assert caps["values"]["adjust_mss_keywords"] == ["x"]
