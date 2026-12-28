"""Ethernet capabilities read the mapper allowlist, not the version string.

Lab node.def lists (1.4.3 at 100.64.64.4, rolling at 100.64.64.5): only 1.5 has
``interrupt-coalescing``, ``switchdev``, ``offload rx``,
``dhcpv6-options no-request-dns`` / ``no-request-domain-name`` and
``ipv6 address interface-identifier`` (the last three under every vif, vif-s
and vif-c too). ``ip enable-directed-broadcast`` is on both labs (#1619). The
1.5 path methods live on the subclass; 1.4 gets the shared class (#1073).
"""

from pathlib import Path

import pytest

from vyos_builders.interfaces.ethernet import EthernetInterfaceBuilderMixin
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.ethernet import EthernetInterfaceMapper
from vyos_mappers.interfaces.ethernet_versions import get_ethernet_mapper
from vyos_mappers.interfaces.ethernet_versions.v1_5 import EthernetMapper_v1_5

VERSIONS_DIR = Path(__file__).resolve().parents[1] / "vyos_mappers/interfaces/ethernet_versions"
ROLLING = "2026.09.23-0027-rolling"

V15_NODES = frozenset({
    "interrupt-coalescing",
    "switchdev",
    "offload rx",
    "dhcpv6-options no-request-dns",
    "dhcpv6-options no-request-domain-name",
    "ipv6 address interface-identifier",
})

# capability key -> mapper node
FEATURE_NODES = {
    "interrupt_coalescing": "interrupt-coalescing",
    "switchdev": "switchdev",
    "offload_rx": "offload rx",
    "dhcpv6_no_request_dns": "dhcpv6-options no-request-dns",
    "dhcpv6_no_request_domain_name": "dhcpv6-options no-request-domain-name",
    "ipv6_interface_identifier": "ipv6 address interface-identifier",
}


@pytest.mark.parametrize("version", ["1.4", "1.4.3", "1.4.4 sagitta"])
def test_v14_mapper_is_the_shared_class(version):
    mapper = get_ethernet_mapper(version)
    assert type(mapper) is EthernetInterfaceMapper
    assert mapper.versioned_nodes() == frozenset()


@pytest.mark.parametrize("version", ["1.5", ROLLING, "latest", ""])
def test_v15_mapper_has_every_versioned_node(version):
    mapper = get_ethernet_mapper(version)
    assert isinstance(mapper, EthernetMapper_v1_5)
    assert mapper.versioned_nodes() == V15_NODES


def test_registry_sends_a_rolling_version_to_the_subclass():
    assert isinstance(CommandMapperRegistry.get_mapper("interface_ethernet", ROLLING), EthernetMapper_v1_5)
    assert type(CommandMapperRegistry.get_mapper("interface_ethernet", "1.4.3")) is EthernetInterfaceMapper


def test_no_v14_version_file():
    """The 1.4 raising stubs are gone; 1.4 is the shared class (#1073)."""
    assert (VERSIONS_DIR / "__init__.py").is_file()
    assert (VERSIONS_DIR / "v1_5.py").is_file()
    assert not (VERSIONS_DIR / "v1_4.py").exists()


def test_versioned_methods_live_only_on_the_subclass():
    for methods in EthernetInterfaceMapper._VERSIONED_NODES.values():
        for method in methods:
            assert method not in vars(EthernetInterfaceMapper), method
            assert method in vars(EthernetMapper_v1_5), method
    shared = {name for name in vars(EthernetMapper_v1_5) if name.startswith("get_")}
    listed = {m for methods in EthernetInterfaceMapper._VERSIONED_NODES.values() for m in methods}
    assert shared == listed


def test_directed_broadcast_is_shared():
    for name in (
        "get_ip_enable_directed_broadcast",
        "get_vif_ip_enable_directed_broadcast",
        "get_vif_s_ip_enable_directed_broadcast",
        "get_vif_c_ip_enable_directed_broadcast",
    ):
        assert name in vars(EthernetInterfaceMapper)
    builder = EthernetInterfaceBuilderMixin(version="1.4.3")
    builder.set_ip_enable_directed_broadcast("eth0")
    assert builder.get_operations()[0]["path"] == [
        "interfaces", "ethernet", "eth0", "ip", "enable-directed-broadcast",
    ]


@pytest.mark.parametrize("version,supported", [("1.4.3", False), ("1.5", True), (ROLLING, True)])
def test_capabilities_follow_the_allowlist(version, supported):
    caps = EthernetInterfaceBuilderMixin(version=version).get_capabilities()
    assert caps["version"] == version
    assert {key: value["supported"] for key, value in caps["features"].items()} == {
        key: supported for key in (*FEATURE_NODES, "address_ipv6_network")
    }
    assert "version_info" not in caps
    assert "version_number" not in caps


@pytest.mark.parametrize("key,node", FEATURE_NODES.items())
def test_each_flag_reads_its_own_node(monkeypatch, key, node):
    """A handwritten version check in get_capabilities() would ignore this."""
    monkeypatch.setattr(
        EthernetInterfaceMapper,
        "versioned_nodes",
        lambda self: V15_NODES - {node},
    )
    caps = EthernetInterfaceBuilderMixin(version=ROLLING).get_capabilities()
    assert caps["features"][key]["supported"] is False
    assert all(value["supported"] for other, value in caps["features"].items() if other != key)


def test_removing_a_path_method_turns_the_node_off(monkeypatch):
    monkeypatch.delattr(EthernetMapper_v1_5, "get_vif_c_ipv6_address_interface_identifier_path")
    mapper = EthernetMapper_v1_5(ROLLING)
    assert "ipv6 address interface-identifier" not in mapper.versioned_nodes()
    builder = EthernetInterfaceBuilderMixin(version=ROLLING)
    with pytest.raises(ValueError, match="not supported on this device"):
        builder.set_ipv6_address_interface_identifier("eth0", "::1:2")
    assert builder.get_operations() == []


def test_value_lists_and_ranges_come_from_the_mapper(monkeypatch):
    monkeypatch.setattr(EthernetInterfaceMapper, "speed_values", lambda self: ["auto", "10"])
    caps = EthernetInterfaceBuilderMixin(version="1.4.3").get_capabilities()
    assert caps["values"]["speed"] == ["auto", "10"]
    assert caps["values"]["duplex"] == ["auto", "half", "full"]
    assert caps["values"]["vif_s_protocol"] == ["802.1ad", "802.1q"]
    assert caps["ranges"]["mtu"] == {"min": 68, "max": 16000}
    assert caps["ranges"]["vlan_id"] == {"min": 0, "max": 4094}


@pytest.mark.parametrize("version,allowed", [("1.4.3", False), ("1.5", True), (ROLLING, True)])
def test_address_ipv6_network_is_the_mapper_bool(monkeypatch, version, allowed):
    """Lab: address ``2001:db8:5::/64`` fails ``ip-host`` on 1.4 and passes ``interface-address`` on 1.5."""
    builder = EthernetInterfaceBuilderMixin(version=version)
    assert builder.get_capabilities()["features"]["address_ipv6_network"]["supported"] is allowed
    monkeypatch.setattr(type(get_ethernet_mapper(version)), "address_allows_ipv6_network", lambda self: not allowed)
    assert builder.get_capabilities()["features"]["address_ipv6_network"]["supported"] is not allowed
