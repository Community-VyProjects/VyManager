"""Virtual-ethernet capabilities read the mapper allowlist, not the version string.

Lab node.def lists (1.4.3 and rolling): only 1.5 has ``netns`` (on the
interface), ``dhcpv6-options no-request-dns`` / ``no-request-domain-name`` (on
the interface and under every vif, vif-s and vif-c) and ``ipv6 address
interface-identifier`` (under every vif, vif-s and vif-c; the interface has no
``ipv6``). The 1.5 path methods live on the subclass; 1.4 gets the shared
class.
"""

import inspect
import re
from pathlib import Path

import pytest

from vyos_builders.interfaces.pseudo_ethernet import PseudoEthernetInterfaceBuilderMixin
from vyos_builders.interfaces.virtual_ethernet import VirtualEthernetInterfaceBuilderMixin
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.pseudo_ethernet import PseudoEthernetInterfaceMapper
from vyos_mappers.interfaces.pseudo_ethernet_versions.v1_5 import PseudoEthernetMapper_v1_5
from vyos_mappers.interfaces.virtual_ethernet import VirtualEthernetInterfaceMapper
from vyos_mappers.interfaces.virtual_ethernet_versions import get_virtual_ethernet_mapper
from vyos_mappers.interfaces.virtual_ethernet_versions.v1_5 import VirtualEthernetMapper_v1_5

MAPPERS_DIR = Path(__file__).resolve().parents[1] / "vyos_mappers/interfaces"
VERSIONS_DIR = MAPPERS_DIR / "virtual_ethernet_versions"
BUILDER = Path(__file__).resolve().parents[1] / "vyos_builders/interfaces/virtual_ethernet.py"
ROLLING = "2026.09.23-0027-rolling"

V15_NODES = frozenset({
    "netns",
    "dhcpv6-options no-request-dns",
    "dhcpv6-options no-request-domain-name",
    "ipv6 address interface-identifier",
})

# capability key -> mapper node
FEATURE_NODES = {
    "netns": "netns",
    "dhcpv6_no_request_dns": "dhcpv6-options no-request-dns",
    "dhcpv6_no_request_domain_name": "dhcpv6-options no-request-domain-name",
    "ipv6_interface_identifier": "ipv6 address interface-identifier",
}
# The one flag that is a mapper bool, not a node (``address`` validator: ip-host on 1.4, interface-address on 1.5).
BOOL_FEATURE = "address_ipv6_network"


def _flags(caps):
    return {key: value["supported"] for key, value in caps["features"].items()}


@pytest.mark.parametrize("version", ["1.4", "1.4.3", "1.4.4 sagitta"])
def test_v14_mapper_is_the_shared_class(version):
    mapper = get_virtual_ethernet_mapper(version)
    assert type(mapper) is VirtualEthernetInterfaceMapper
    assert mapper.versioned_interface_nodes() == frozenset()
    assert mapper.address_allows_ipv6_network() is False


@pytest.mark.parametrize("version", ["1.5", ROLLING, "latest", ""])
def test_v15_mapper_has_every_versioned_node(version):
    mapper = get_virtual_ethernet_mapper(version)
    assert isinstance(mapper, VirtualEthernetMapper_v1_5)
    assert mapper.versioned_interface_nodes() == V15_NODES
    assert mapper.address_allows_ipv6_network() is True


def test_registry_sends_a_rolling_version_to_the_subclass():
    assert isinstance(
        CommandMapperRegistry.get_mapper("interface_virtual_ethernet", ROLLING), VirtualEthernetMapper_v1_5
    )
    assert type(
        CommandMapperRegistry.get_mapper("interface_virtual_ethernet", "1.4.3")
    ) is VirtualEthernetInterfaceMapper


def test_no_v14_version_file():
    assert (VERSIONS_DIR / "__init__.py").is_file()
    assert (VERSIONS_DIR / "v1_5.py").is_file()
    assert not (VERSIONS_DIR / "v1_4.py").exists()


def test_versioned_methods_live_only_on_the_subclass():
    for methods in VirtualEthernetInterfaceMapper._VERSIONED_NODES.values():
        for method in methods:
            assert method not in vars(VirtualEthernetInterfaceMapper), method
            assert method in vars(VirtualEthernetMapper_v1_5), method
    subclass = {name for name in vars(VirtualEthernetMapper_v1_5) if name.startswith("get_")}
    listed = {m for methods in VirtualEthernetInterfaceMapper._VERSIONED_NODES.values() for m in methods}
    assert subclass == listed
    assert set(VirtualEthernetInterfaceMapper._VERSIONED_NODES) == V15_NODES


def test_the_interface_has_no_ipv6_so_no_interface_identifier_there():
    """Lab: ``[ipv6] is not valid`` on the interface; the leaf is on the three VLAN levels."""
    methods = VirtualEthernetInterfaceMapper._VERSIONED_NODES["ipv6 address interface-identifier"]
    assert sorted(methods) == sorted(
        f"get_{level}_ipv6_address_interface_identifier{suffix}"
        for level in ("vif", "vif_s", "vif_c") for suffix in ("", "_path")
    )
    assert not hasattr(VirtualEthernetMapper_v1_5, "get_ipv6_address_interface_identifier")
    for name in ("get_mac", "get_redirect", "get_mirror_path", "get_ip_path", "get_ipv6_path",
                 "get_disable_link_detect", "get_ip_adjust_mss", "get_ipv6_address_autoconf"):
        assert not hasattr(VirtualEthernetMapper_v1_5, name), name
        assert hasattr(VirtualEthernetMapper_v1_5, name.replace("get_", "get_vif_")), name


def test_shared_class_has_no_raising_stub_and_no_init():
    """1.4 simply lacks the 1.5 path methods; nothing raises NotImplementedError."""
    for source in ((MAPPERS_DIR / "virtual_ethernet.py").read_text(), (VERSIONS_DIR / "v1_5.py").read_text()):
        assert "NotImplementedError" not in source
        assert "Only supported on" not in source
        assert not re.search(r"self\.version\b", source)
    assert "__init__" not in vars(VirtualEthernetInterfaceMapper)
    assert "__init__" not in vars(VirtualEthernetMapper_v1_5)
    assert VirtualEthernetInterfaceMapper.interface_type == "virtual-ethernet"
    assert not [name for name in vars(VirtualEthernetInterfaceMapper) if name.startswith("_parse")]


def test_shared_leaves_use_the_pseudo_ethernet_path_method_names():
    def getters(cls):
        return {
            name: list(inspect.signature(fn).parameters)
            for name, fn in inspect.getmembers(cls, inspect.isfunction)
            if name.startswith("get_")
        }

    for own_cls, pseudo_cls, own_only in (
        (VirtualEthernetInterfaceMapper, PseudoEthernetInterfaceMapper, {"get_peer_name", "get_peer_name_path"}),
        (VirtualEthernetMapper_v1_5, PseudoEthernetMapper_v1_5,
         {"get_peer_name", "get_peer_name_path", "get_netns", "get_netns_path"}),
    ):
        own, pseudo = getters(own_cls), getters(pseudo_cls)
        assert set(own) - set(pseudo) == own_only
        for name in set(own) & set(pseudo):
            assert own[name] == pseudo[name], name
            args = ["veth0"] + ["7"] * (len(own[name]) - 2)
            assert getattr(own_cls("1.5"), name)(*args)[2:] == getattr(pseudo_cls("1.5"), name)(*args)[2:]
        # Every VLAN-level path method pseudo-ethernet has is here too.
        assert {name for name in pseudo if name.startswith("get_vif")} <= set(own)


@pytest.mark.parametrize("version,supported", [("1.4.3", False), ("1.5", True), (ROLLING, True)])
def test_capabilities_follow_the_allowlist(version, supported):
    caps = VirtualEthernetInterfaceBuilderMixin(version=version).get_capabilities()
    assert set(caps) == {"version", "features", "values", "ranges"}
    assert caps["version"] == version
    assert _flags(caps) == {**{key: supported for key in FEATURE_NODES}, BOOL_FEATURE: supported}
    assert "version_info" not in caps
    assert "version_number" not in caps
    assert "defaults" not in caps


def test_shared_capability_keys_are_the_pseudo_ethernet_keys():
    pseudo = PseudoEthernetInterfaceBuilderMixin(version=ROLLING).get_capabilities()
    own = VirtualEthernetInterfaceBuilderMixin(version=ROLLING).get_capabilities()
    assert set(own["features"]) - set(pseudo["features"]) == {"netns", BOOL_FEATURE}
    assert set(pseudo["features"]) - set(own["features"]) == {"anycast_gateway"}
    assert set(pseudo["values"]) - set(own["values"]) == {"mode"}
    assert set(own["values"]) - set(pseudo["values"]) == set()
    for key in own["values"]:
        assert own["values"][key] == pseudo["values"][key], key
    assert own["ranges"] == pseudo["ranges"]


@pytest.mark.parametrize("key,node", FEATURE_NODES.items())
def test_each_flag_reads_its_own_node(monkeypatch, key, node):
    """A handwritten version check in get_capabilities() would ignore this."""
    monkeypatch.setattr(
        VirtualEthernetInterfaceMapper,
        "versioned_interface_nodes",
        lambda self: V15_NODES - {node},
    )
    flags = _flags(VirtualEthernetInterfaceBuilderMixin(version=ROLLING).get_capabilities())
    assert flags[key] is False
    assert all(value for other, value in flags.items() if other != key)


def test_a_14_string_with_every_node_reports_them_supported(monkeypatch):
    """The flags come from the mapper even when the version string says 1.4."""
    monkeypatch.setattr(
        VirtualEthernetInterfaceMapper, "versioned_interface_nodes", lambda self: V15_NODES
    )
    monkeypatch.setattr(VirtualEthernetInterfaceMapper, "address_allows_ipv6_network", lambda self: True)
    flags = _flags(VirtualEthernetInterfaceBuilderMixin(version="1.4.3").get_capabilities())
    assert all(flags.values()) and set(flags) == set(FEATURE_NODES) | {BOOL_FEATURE}


def test_a_rolling_string_without_nodes_reports_them_unsupported(monkeypatch):
    monkeypatch.setattr(
        VirtualEthernetMapper_v1_5, "versioned_interface_nodes", lambda self: frozenset()
    )
    monkeypatch.setattr(VirtualEthernetMapper_v1_5, "address_allows_ipv6_network", lambda self: False)
    flags = _flags(VirtualEthernetInterfaceBuilderMixin(version=ROLLING).get_capabilities())
    assert not any(flags.values())


def test_address_ipv6_network_is_the_mapper_bool(monkeypatch):
    monkeypatch.setattr(VirtualEthernetMapper_v1_5, "address_allows_ipv6_network", lambda self: False)
    flags = _flags(VirtualEthernetInterfaceBuilderMixin(version=ROLLING).get_capabilities())
    assert flags[BOOL_FEATURE] is False
    assert all(flags[key] for key in FEATURE_NODES)


def test_removing_a_path_method_turns_the_node_off(monkeypatch):
    monkeypatch.delattr(VirtualEthernetMapper_v1_5, "get_vif_c_ipv6_address_interface_identifier_path")
    mapper = VirtualEthernetMapper_v1_5(ROLLING)
    assert "ipv6 address interface-identifier" not in mapper.versioned_interface_nodes()
    builder = VirtualEthernetInterfaceBuilderMixin(version=ROLLING)
    with pytest.raises(ValueError, match="not supported on this device"):
        builder.set_vif_ipv6_address_interface_identifier("veth0", "100", "::1:2")
    assert builder.get_operations() == []


def test_netns_is_gated_by_its_own_node(monkeypatch):
    monkeypatch.delattr(VirtualEthernetMapper_v1_5, "get_netns_path")
    builder = VirtualEthernetInterfaceBuilderMixin(version=ROLLING)
    assert builder.get_capabilities()["features"]["netns"]["supported"] is False
    with pytest.raises(ValueError, match="virtual-ethernet netns is not supported on this device"):
        builder.set_netns("veth0", "ns1")
    with pytest.raises(ValueError, match="virtual-ethernet netns is not supported on this device"):
        builder.delete_netns("veth0")
    builder.set_vif_dhcpv6_options_no_request_dns("veth0", "100")
    assert len(builder.get_operations()) == 1


def test_value_lists_and_ranges_come_from_the_mapper(monkeypatch):
    monkeypatch.setattr(VirtualEthernetInterfaceMapper, "source_validation_values", lambda self: ["strict"])
    monkeypatch.setattr(VirtualEthernetInterfaceMapper, "accept_dad_values", lambda self: ["0"])
    monkeypatch.setattr(VirtualEthernetInterfaceMapper, "address_keywords", lambda self: ["dhcp"])
    monkeypatch.setattr(VirtualEthernetInterfaceMapper, "adjust_mss_keywords", lambda self: ["x"])
    monkeypatch.setattr(VirtualEthernetInterfaceMapper, "vif_s_protocol_values", lambda self: ["802.1q"])
    monkeypatch.setattr(VirtualEthernetInterfaceMapper, "ranges", lambda self: {"mtu": {"min": 1, "max": 2}})
    caps = VirtualEthernetInterfaceBuilderMixin(version="1.4.3").get_capabilities()
    assert caps["values"] == {
        "source_validation": ["strict"],
        "accept_dad": ["0"],
        "address_keywords": ["dhcp"],
        "adjust_mss_keywords": ["x"],
        "vif_s_protocol": ["802.1q"],
    }
    assert caps["ranges"] == {"mtu": {"min": 1, "max": 2}}


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_lab_value_lists_and_ranges(version):
    caps = VirtualEthernetInterfaceBuilderMixin(version=version).get_capabilities()
    assert caps["values"] == {
        "source_validation": ["strict", "loose", "disable"],
        "accept_dad": ["0", "1", "2"],
        "address_keywords": ["dhcp", "dhcpv6"],
        "adjust_mss_keywords": ["clamp-mss-to-pmtu"],
        "vif_s_protocol": ["802.1ad", "802.1q"],
    }
    assert caps["ranges"] == {
        "mtu": {"min": 68, "max": 16000},
        "vlan_id": {"min": 0, "max": 4094},
        "description_bytes": {"min": 0, "max": 255},
        "adjust_mss": {"min": 536, "max": 65535},
        "arp_cache_timeout": {"min": 1, "max": 86400},
        "base_reachable_time": {"min": 1, "max": 86400},
        "dup_addr_detect_transmits": {"min": 0, "max": 4294967295},
        "dhcp_default_route_distance": {"min": 1, "max": 255},
        "pd_id": {"min": 0, "max": 4294967295},
        "pd_length": {"min": 32, "max": 64},
        "pd_interface_address": {"min": 0, "max": 4294967295},
        "pd_sla_id": {"min": 0, "max": 65535},
    }


def test_no_default_values_method_nothing_reads():
    """No virtual-ethernet leaf has a default the screen needs (pseudo-ethernet's serves only ``mode``)."""
    assert not hasattr(VirtualEthernetInterfaceMapper, "default_values")
    assert not hasattr(VirtualEthernetInterfaceMapper, "mode_values")
    assert "defaults" not in BUILDER.read_text()
