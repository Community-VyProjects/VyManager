"""Pseudo-ethernet capabilities read the mapper allowlist, not the version string.

Lab node.def lists (1.4.3 and rolling): only 1.5 has ``anycast-gateway`` (on
the interface), and ``dhcpv6-options no-request-dns`` /
``no-request-domain-name`` and ``ipv6 address interface-identifier`` on the
interface and under every vif, vif-s and vif-c. The 1.5 path methods live on
the subclass; 1.4 gets the shared class.
"""

import inspect
from pathlib import Path

import pytest

from vyos_builders.interfaces.ethernet import EthernetInterfaceBuilderMixin
from vyos_builders.interfaces.pseudo_ethernet import PseudoEthernetInterfaceBuilderMixin
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.ethernet import EthernetInterfaceMapper
from vyos_mappers.interfaces.ethernet_versions.v1_5 import EthernetMapper_v1_5
from vyos_mappers.interfaces.pseudo_ethernet import PseudoEthernetInterfaceMapper
from vyos_mappers.interfaces.pseudo_ethernet_versions import get_pseudo_ethernet_mapper
from vyos_mappers.interfaces.pseudo_ethernet_versions.v1_5 import PseudoEthernetMapper_v1_5

MAPPERS_DIR = Path(__file__).resolve().parents[1] / "vyos_mappers/interfaces"
VERSIONS_DIR = MAPPERS_DIR / "pseudo_ethernet_versions"
ROLLING = "2026.09.23-0027-rolling"

V15_NODES = frozenset({
    "anycast-gateway",
    "dhcpv6-options no-request-dns",
    "dhcpv6-options no-request-domain-name",
    "ipv6 address interface-identifier",
})

# capability key -> mapper node
FEATURE_NODES = {
    "anycast_gateway": "anycast-gateway",
    "dhcpv6_no_request_dns": "dhcpv6-options no-request-dns",
    "dhcpv6_no_request_domain_name": "dhcpv6-options no-request-domain-name",
    "ipv6_interface_identifier": "ipv6 address interface-identifier",
}


@pytest.mark.parametrize("version", ["1.4", "1.4.3", "1.4.4 sagitta"])
def test_v14_mapper_is_the_shared_class(version):
    mapper = get_pseudo_ethernet_mapper(version)
    assert type(mapper) is PseudoEthernetInterfaceMapper
    assert mapper.versioned_nodes() == frozenset()


@pytest.mark.parametrize("version", ["1.5", ROLLING, "latest", ""])
def test_v15_mapper_has_every_versioned_node(version):
    mapper = get_pseudo_ethernet_mapper(version)
    assert isinstance(mapper, PseudoEthernetMapper_v1_5)
    assert mapper.versioned_nodes() == V15_NODES


def test_registry_sends_a_rolling_version_to_the_subclass():
    assert isinstance(
        CommandMapperRegistry.get_mapper("interface_pseudo_ethernet", ROLLING), PseudoEthernetMapper_v1_5
    )
    assert type(
        CommandMapperRegistry.get_mapper("interface_pseudo_ethernet", "1.4.3")
    ) is PseudoEthernetInterfaceMapper


def test_no_v14_version_file():
    assert (VERSIONS_DIR / "__init__.py").is_file()
    assert (VERSIONS_DIR / "v1_5.py").is_file()
    assert not (VERSIONS_DIR / "v1_4.py").exists()


def test_versioned_methods_live_only_on_the_subclass():
    for methods in PseudoEthernetInterfaceMapper._VERSIONED_NODES.values():
        for method in methods:
            assert method not in vars(PseudoEthernetInterfaceMapper), method
            assert method in vars(PseudoEthernetMapper_v1_5), method
    subclass = {name for name in vars(PseudoEthernetMapper_v1_5) if name.startswith("get_")}
    listed = {m for methods in PseudoEthernetInterfaceMapper._VERSIONED_NODES.values() for m in methods}
    assert subclass == listed


def test_shared_class_has_no_raising_stub_and_no_init():
    """1.4 simply lacks the 1.5 path methods; nothing raises NotImplementedError."""
    for source in ((MAPPERS_DIR / "pseudo_ethernet.py").read_text(), (VERSIONS_DIR / "v1_5.py").read_text()):
        assert "NotImplementedError" not in source
    assert "__init__" not in vars(PseudoEthernetInterfaceMapper)
    assert "__init__" not in vars(PseudoEthernetMapper_v1_5)
    assert PseudoEthernetInterfaceMapper.interface_type == "pseudo-ethernet"
    assert not [name for name in vars(PseudoEthernetInterfaceMapper) if name.startswith("_parse")]


def test_shared_leaves_use_the_ethernet_path_method_names():
    def getters(cls):
        return {
            name: list(inspect.signature(fn).parameters)
            for name, fn in inspect.getmembers(cls, inspect.isfunction)
            if name.startswith("get_")
        }

    for own_cls, ethernet_cls, own_only in (
        (PseudoEthernetInterfaceMapper, EthernetInterfaceMapper,
         {"get_source_interface", "get_source_interface_path", "get_mode", "get_mode_path"}),
        (PseudoEthernetMapper_v1_5, EthernetMapper_v1_5,
         {"get_source_interface", "get_source_interface_path", "get_mode", "get_mode_path",
          "get_anycast_gateway"}),
    ):
        own, ethernet = getters(own_cls), getters(ethernet_cls)
        assert set(own) - set(ethernet) == own_only
        for name in set(own) & set(ethernet):
            assert own[name] == ethernet[name], name
            args = ["peth0"] + ["7"] * (len(own[name]) - 2)
            assert getattr(own_cls("1.5"), name)(*args)[2:] == getattr(ethernet_cls("1.5"), name)(*args)[2:]


@pytest.mark.parametrize("version,supported", [("1.4.3", False), ("1.5", True), (ROLLING, True)])
def test_capabilities_follow_the_allowlist(version, supported):
    caps = PseudoEthernetInterfaceBuilderMixin(version=version).get_capabilities()
    assert set(caps) == {"version", "features", "values", "ranges", "defaults"}
    assert caps["version"] == version
    assert {key: value["supported"] for key, value in caps["features"].items()} == {
        key: supported for key in (*FEATURE_NODES, "address_ipv6_network")
    }
    assert "version_info" not in caps
    assert "version_number" not in caps
    assert "mode_values" not in caps


def test_shared_feature_keys_are_the_ethernet_keys():
    ethernet = EthernetInterfaceBuilderMixin(version=ROLLING).get_capabilities()
    own = PseudoEthernetInterfaceBuilderMixin(version=ROLLING).get_capabilities()
    assert set(own["features"]) - set(ethernet["features"]) == {"anycast_gateway"}
    assert set(own["values"]) - set(ethernet["values"]) == {"mode"}
    for key in set(own["values"]) & set(ethernet["values"]):
        assert own["values"][key] == ethernet["values"][key], key
    for key, bounds in own["ranges"].items():
        assert ethernet["ranges"][key] == bounds, key


@pytest.mark.parametrize("key,node", FEATURE_NODES.items())
def test_each_flag_reads_its_own_node(monkeypatch, key, node):
    """A handwritten version check in get_capabilities() would ignore this."""
    monkeypatch.setattr(
        PseudoEthernetInterfaceMapper,
        "versioned_nodes",
        lambda self: V15_NODES - {node},
    )
    caps = PseudoEthernetInterfaceBuilderMixin(version=ROLLING).get_capabilities()
    assert caps["features"][key]["supported"] is False
    assert all(value["supported"] for other, value in caps["features"].items() if other != key)


def test_a_14_string_with_every_node_reports_them_supported(monkeypatch):
    """The flags come from the mapper even when the version string says 1.4."""
    monkeypatch.setattr(
        PseudoEthernetInterfaceMapper, "versioned_nodes", lambda self: V15_NODES
    )
    caps = PseudoEthernetInterfaceBuilderMixin(version="1.4.3").get_capabilities()
    assert {key for key, value in caps["features"].items() if not value["supported"]} == {"address_ipv6_network"}


def test_removing_a_path_method_turns_the_node_off(monkeypatch):
    monkeypatch.delattr(PseudoEthernetMapper_v1_5, "get_vif_c_ipv6_address_interface_identifier_path")
    mapper = PseudoEthernetMapper_v1_5(ROLLING)
    assert "ipv6 address interface-identifier" not in mapper.versioned_nodes()
    builder = PseudoEthernetInterfaceBuilderMixin(version=ROLLING)
    with pytest.raises(ValueError, match="not supported on this device"):
        builder.set_ipv6_address_interface_identifier("peth0", "::1:2")
    assert builder.get_operations() == []


def test_anycast_gateway_is_gated_by_its_own_node(monkeypatch):
    monkeypatch.delattr(PseudoEthernetMapper_v1_5, "get_anycast_gateway")
    builder = PseudoEthernetInterfaceBuilderMixin(version=ROLLING)
    assert builder.get_capabilities()["features"]["anycast_gateway"]["supported"] is False
    for op in ("set_anycast_gateway", "delete_anycast_gateway"):
        with pytest.raises(ValueError, match="pseudo-ethernet anycast-gateway is not supported on this device"):
            getattr(builder, op)("peth0")
    builder.set_vif_dhcpv6_options_no_request_dns("peth0", "100")
    assert len(builder.get_operations()) == 1


def test_value_lists_ranges_and_defaults_come_from_the_mapper(monkeypatch):
    monkeypatch.setattr(PseudoEthernetInterfaceMapper, "mode_values", lambda self: ["private", "bridge"])
    monkeypatch.setattr(PseudoEthernetInterfaceMapper, "default_values", lambda self: {"mode": "bridge"})
    monkeypatch.setattr(PseudoEthernetInterfaceMapper, "ranges", lambda self: {"mtu": {"min": 1, "max": 2}})
    caps = PseudoEthernetInterfaceBuilderMixin(version="1.4.3").get_capabilities()
    assert caps["values"]["mode"] == ["private", "bridge"]
    assert caps["defaults"] == {"mode": "bridge"}
    assert caps["ranges"] == {"mtu": {"min": 1, "max": 2}}


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_lab_value_lists_ranges_and_defaults(version):
    caps = PseudoEthernetInterfaceBuilderMixin(version=version).get_capabilities()
    assert caps["values"] == {
        "mode": ["private", "vepa", "bridge", "passthru"],
        "source_validation": ["strict", "loose", "disable"],
        "accept_dad": ["0", "1", "2"],
        "address_keywords": ["dhcp", "dhcpv6"],
        "adjust_mss_keywords": ["clamp-mss-to-pmtu"],
        "vif_s_protocol": ["802.1ad", "802.1q"],
    }
    assert caps["defaults"] == {"mode": "private"}
    assert caps["ranges"]["mtu"] == {"min": 68, "max": 16000}
    assert caps["ranges"]["vlan_id"] == {"min": 0, "max": 4094}
    assert caps["ranges"]["adjust_mss"] == {"min": 536, "max": 65534}
    assert caps["ranges"]["pd_length"] == {"min": 32, "max": 64}
    # Ethernet-only bounds (ring-buffer, interrupt-coalescing) are not served.
    assert not [key for key in caps["ranges"] if key.startswith(("ring_buffer", "coalesce"))]


@pytest.mark.parametrize("version,allowed", [("1.4.3", False), ("1.5", True), (ROLLING, True)])
def test_address_ipv6_network_is_the_mapper_bool(monkeypatch, version, allowed):
    """Lab: address ``2001:db8:5::/64`` fails ``ip-host`` on 1.4 and passes ``interface-address`` on 1.5."""
    builder = PseudoEthernetInterfaceBuilderMixin(version=version)
    assert builder.get_capabilities()["features"]["address_ipv6_network"]["supported"] is allowed
    monkeypatch.setattr(type(get_pseudo_ethernet_mapper(version)), "address_allows_ipv6_network", lambda self: not allowed)
    assert builder.get_capabilities()["features"]["address_ipv6_network"]["supported"] is not allowed
