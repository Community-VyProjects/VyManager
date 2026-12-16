"""WWAN capabilities read the mapper allowlist, not the version string.

Lab node.def lists (1.4.3 and rolling): only 1.5 has ``dhcpv6-options
no-request-dns`` / ``no-request-domain-name`` and ``ipv6 address
interface-identifier``; ``address`` is validated with ``ip-host`` on 1.4 and
``interface-address`` on 1.5; ``authentication password`` takes 128 ASCII
characters on 1.4 and 512 on 1.5. The 1.5 path methods live on the subclass;
1.4 gets the shared class.
"""

import inspect
import re
from pathlib import Path

import pytest

from vyos_builders.interfaces.pppoe import PppoeInterfaceBuilderMixin
from vyos_builders.interfaces.pseudo_ethernet import PseudoEthernetInterfaceBuilderMixin
from vyos_builders.interfaces.virtual_ethernet import VirtualEthernetInterfaceBuilderMixin
from vyos_builders.interfaces.wwan import WwanInterfaceBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.pseudo_ethernet import PseudoEthernetInterfaceMapper
from vyos_mappers.interfaces.pseudo_ethernet_versions.v1_5 import PseudoEthernetMapper_v1_5
from vyos_mappers.interfaces.wwan import WWAN_NAME_PATTERN, WwanInterfaceMapper
from vyos_mappers.interfaces.wwan_versions import get_wwan_mapper
from vyos_mappers.interfaces.wwan_versions.v1_5 import WwanMapper_v1_5

MAPPERS_DIR = Path(__file__).resolve().parents[1] / "vyos_mappers/interfaces"
VERSIONS_DIR = MAPPERS_DIR / "wwan_versions"
BUILDER = Path(__file__).resolve().parents[1] / "vyos_builders/interfaces/wwan.py"
ROLLING = "2026.09.23-0027-rolling"

V15_NODES = frozenset({
    "dhcpv6-options no-request-dns",
    "dhcpv6-options no-request-domain-name",
    "ipv6 address interface-identifier",
})

# capability key -> mapper node
FEATURE_NODES = {
    "dhcpv6_no_request_dns": "dhcpv6-options no-request-dns",
    "dhcpv6_no_request_domain_name": "dhcpv6-options no-request-domain-name",
    "ipv6_interface_identifier": "ipv6 address interface-identifier",
}
# The one flag that is a mapper bool, not a node (``address`` validator: ip-host on 1.4, interface-address on 1.5).
BOOL_FEATURE = "address_ipv6_network"

LAB_VALUES = {
    "source_validation": ["strict", "loose", "disable"],
    "accept_dad": ["0", "1", "2"],
    "address_keywords": ["dhcp", "dhcpv6"],
    "adjust_mss_keywords": ["clamp-mss-to-pmtu"],
}
LAB_RANGES = {
    # 68-1500 on both labs (ethernet's is 68-16000).
    "mtu": {"min": 68, "max": 1500},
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


def _flags(caps):
    return {key: value["supported"] for key, value in caps["features"].items()}


@pytest.mark.parametrize("version", ["1.4", "1.4.3", "1.4.4 sagitta"])
def test_v14_mapper_is_the_shared_class(version):
    mapper = get_wwan_mapper(version)
    assert type(mapper) is WwanInterfaceMapper
    assert mapper.versioned_interface_nodes() == frozenset()
    assert mapper.address_allows_ipv6_network() is False
    assert mapper.limits() == {"authentication_username": 128, "authentication_password": 128}


@pytest.mark.parametrize("version", ["1.5", ROLLING, "latest", ""])
def test_v15_mapper_has_every_versioned_node(version):
    mapper = get_wwan_mapper(version)
    assert isinstance(mapper, WwanMapper_v1_5)
    assert mapper.versioned_interface_nodes() == V15_NODES
    assert mapper.address_allows_ipv6_network() is True
    assert mapper.limits() == {"authentication_username": 128, "authentication_password": 512}


def test_registry_sends_a_rolling_version_to_the_subclass():
    assert isinstance(CommandMapperRegistry.get_mapper("interface_wwan", ROLLING), WwanMapper_v1_5)
    assert type(CommandMapperRegistry.get_mapper("interface_wwan", "1.4.3")) is WwanInterfaceMapper


def test_no_v14_version_file():
    assert (VERSIONS_DIR / "__init__.py").is_file()
    assert (VERSIONS_DIR / "v1_5.py").is_file()
    assert not (VERSIONS_DIR / "v1_4.py").exists()


def test_versioned_methods_live_only_on_the_subclass():
    for methods in WwanInterfaceMapper._VERSIONED_NODES.values():
        for method in methods:
            assert method not in vars(WwanInterfaceMapper), method
            assert method in vars(WwanMapper_v1_5), method
    subclass = {name for name in vars(WwanMapper_v1_5) if name.startswith("get_")}
    listed = {m for methods in WwanInterfaceMapper._VERSIONED_NODES.values() for m in methods}
    assert subclass == listed
    assert set(WwanInterfaceMapper._VERSIONED_NODES) == V15_NODES


def test_versioned_node_keys_are_the_pseudo_ethernet_keys():
    """Same node keys, and the same interface-level methods under each."""
    pseudo = PseudoEthernetInterfaceMapper._VERSIONED_NODES
    for node, methods in WwanInterfaceMapper._VERSIONED_NODES.items():
        assert node in pseudo
        assert set(methods) == {m for m in pseudo[node] if not m.startswith("get_vif")}


def test_shared_class_has_no_raising_stub_no_init_and_no_parse_methods():
    """1.4 simply lacks the 1.5 path methods; nothing raises NotImplementedError."""
    for source in ((MAPPERS_DIR / "wwan.py").read_text(), (VERSIONS_DIR / "v1_5.py").read_text()):
        assert "NotImplementedError" not in source
        assert "Only supported on" not in source
        assert not re.search(r"self\.version\b", source)
        assert "parse_single_interface" not in source
        assert "parse_interfaces_of_type" not in source
    assert "__init__" not in vars(WwanInterfaceMapper)
    assert "__init__" not in vars(WwanMapper_v1_5)
    assert WwanInterfaceMapper.interface_type == "wwan"
    assert not [name for name in vars(WwanInterfaceMapper) if name.startswith(("_parse", "parse_")) and name != "parse_config"]
    assert not [name for name in vars(WwanMapper_v1_5) if name.startswith(("_parse", "parse_"))]


def test_name_pattern_is_the_lab_tag_regex():
    assert WWAN_NAME_PATTERN == r"wwan[0-9]+"
    assert (MAPPERS_DIR / "wwan.py").read_text().count('r"wwan[0-9]+"') == 1
    assert re.fullmatch(WWAN_NAME_PATTERN, "wwan0")
    assert not re.fullmatch(WWAN_NAME_PATTERN, "wwanX")


def test_shared_leaves_use_the_pseudo_ethernet_path_method_names():
    def getters(cls):
        return {
            name: list(inspect.signature(fn).parameters)
            for name, fn in inspect.getmembers(cls, inspect.isfunction)
            if name.startswith("get_")
        }

    own_only = {
        "get_apn", "get_apn_path",
        "get_authentication_path",
        "get_authentication_username", "get_authentication_username_path",
        "get_authentication_password", "get_authentication_password_path",
        "get_connect_on_demand",
    }
    for own_cls, pseudo_cls in (
        (WwanInterfaceMapper, PseudoEthernetInterfaceMapper),
        (WwanMapper_v1_5, PseudoEthernetMapper_v1_5),
    ):
        own, pseudo = getters(own_cls), getters(pseudo_cls)
        assert set(own) - set(pseudo) == own_only
        for name in set(own) & set(pseudo):
            assert own[name] == pseudo[name], name
            args = ["wwan0"] + ["7"] * (len(own[name]) - 2)
            assert getattr(own_cls("1.5"), name)(*args)[2:] == getattr(pseudo_cls("1.5"), name)(*args)[2:]
        # Pseudo-ethernet's interface-level path methods wwan lacks: mac and its own leaves.
        assert {name for name in pseudo if not name.startswith("get_vif")} - set(own) == {
            "get_mac", "get_mac_path", "get_source_interface", "get_source_interface_path",
            "get_mode", "get_mode_path",
        } | ({"get_anycast_gateway"} if own_cls is WwanMapper_v1_5 else set())
        assert not [name for name in own if name.startswith("get_vif")]


@pytest.mark.parametrize("version,supported", [("1.4.3", False), ("1.5", True), (ROLLING, True)])
def test_capabilities_follow_the_allowlist(version, supported):
    caps = WwanInterfaceBatchBuilder(version=version).get_capabilities()
    assert set(caps) == {"version", "features", "values", "ranges", "defaults", "limits"}
    assert caps["version"] == version
    assert _flags(caps) == {**{key: supported for key in FEATURE_NODES}, BOOL_FEATURE: supported}
    assert "version_info" not in caps
    assert "version_number" not in caps


def test_shared_capability_keys_are_the_sibling_keys():
    pseudo = PseudoEthernetInterfaceBuilderMixin(version=ROLLING).get_capabilities()
    veth = VirtualEthernetInterfaceBuilderMixin(version=ROLLING).get_capabilities()
    pppoe = PppoeInterfaceBuilderMixin(version=ROLLING).get_capabilities()
    own = WwanInterfaceBatchBuilder(version=ROLLING).get_capabilities()
    # Every flag is a key pseudo-ethernet or virtual-ethernet already serves.
    assert set(own["features"]) - set(pseudo["features"]) == {BOOL_FEATURE}
    assert BOOL_FEATURE in veth["features"]
    assert set(pseudo["features"]) - set(own["features"]) == {"anycast_gateway"}
    assert set(pseudo["values"]) - set(own["values"]) == {"mode", "vif_s_protocol"}
    assert set(own["values"]) - set(pseudo["values"]) == set()
    for key in own["values"]:
        assert own["values"][key] == pseudo["values"][key], key
    # Same range keys; no VLAN id, and the MTU bound is wwan's own.
    assert set(pseudo["ranges"]) - set(own["ranges"]) == {"vlan_id"}
    assert set(own["ranges"]) - set(pseudo["ranges"]) == set()
    for key in own["ranges"]:
        if key != "mtu":
            assert own["ranges"][key] == pseudo["ranges"][key], key
    # Defaults and limits under the keys pppoe serves for the same leaves.
    assert set(own["defaults"]) <= set(pppoe["defaults"])
    assert set(own["limits"]) == set(pppoe["limits"])
    assert own["limits"] == pppoe["limits"]


@pytest.mark.parametrize("key,node", FEATURE_NODES.items())
def test_each_flag_reads_its_own_node(monkeypatch, key, node):
    """A handwritten version check in get_capabilities() would ignore this."""
    monkeypatch.setattr(WwanInterfaceMapper, "versioned_interface_nodes", lambda self: V15_NODES - {node})
    flags = _flags(WwanInterfaceBatchBuilder(version=ROLLING).get_capabilities())
    assert flags[key] is False
    assert all(value for other, value in flags.items() if other != key)


def test_a_14_string_with_every_node_reports_them_supported(monkeypatch):
    """The flags come from the mapper even when the version string says 1.4."""
    monkeypatch.setattr(WwanInterfaceMapper, "versioned_interface_nodes", lambda self: V15_NODES)
    monkeypatch.setattr(WwanInterfaceMapper, "address_allows_ipv6_network", lambda self: True)
    flags = _flags(WwanInterfaceBatchBuilder(version="1.4.3").get_capabilities())
    assert all(flags.values()) and set(flags) == set(FEATURE_NODES) | {BOOL_FEATURE}


@pytest.mark.parametrize("version", [ROLLING, "1.5", "latest"])
def test_a_1_5_string_without_nodes_reports_them_unsupported(monkeypatch, version):
    """Beta read ``"1.5" in version or "latest" in version``; the flags now follow the mapper."""
    monkeypatch.setattr(WwanMapper_v1_5, "versioned_interface_nodes", lambda self: frozenset())
    monkeypatch.setattr(WwanMapper_v1_5, "address_allows_ipv6_network", lambda self: False)
    flags = _flags(WwanInterfaceBatchBuilder(version=version).get_capabilities())
    assert not any(flags.values())


def test_address_ipv6_network_is_the_mapper_bool(monkeypatch):
    monkeypatch.setattr(WwanMapper_v1_5, "address_allows_ipv6_network", lambda self: False)
    flags = _flags(WwanInterfaceBatchBuilder(version=ROLLING).get_capabilities())
    assert flags[BOOL_FEATURE] is False
    assert all(flags[key] for key in FEATURE_NODES)


def test_removing_a_path_method_turns_the_node_off(monkeypatch):
    monkeypatch.delattr(WwanMapper_v1_5, "get_ipv6_address_interface_identifier_path")
    mapper = WwanMapper_v1_5(ROLLING)
    assert "ipv6 address interface-identifier" not in mapper.versioned_interface_nodes()
    builder = WwanInterfaceBatchBuilder(version=ROLLING)
    assert builder.get_capabilities()["features"]["ipv6_interface_identifier"]["supported"] is False
    with pytest.raises(ValueError, match="wwan ipv6 address interface-identifier is not supported on this device"):
        builder.set_ipv6_address_interface_identifier("wwan0", "::1:2")
    with pytest.raises(ValueError, match="not supported on this device"):
        builder.delete_ipv6_address_interface_identifier("wwan0")
    assert builder.get_operations() == []
    builder.set_dhcpv6_options_no_request_dns("wwan0")
    assert len(builder.get_operations()) == 1


def test_values_ranges_defaults_and_limits_come_from_the_mapper(monkeypatch):
    monkeypatch.setattr(WwanInterfaceMapper, "source_validation_values", lambda self: ["strict"])
    monkeypatch.setattr(WwanInterfaceMapper, "accept_dad_values", lambda self: ["0"])
    monkeypatch.setattr(WwanInterfaceMapper, "address_keywords", lambda self: ["dhcp"])
    monkeypatch.setattr(WwanInterfaceMapper, "adjust_mss_keywords", lambda self: ["x"])
    monkeypatch.setattr(WwanInterfaceMapper, "ranges", lambda self: {"mtu": {"min": 1, "max": 2}})
    monkeypatch.setattr(WwanInterfaceMapper, "default_values", lambda self: {"mtu": "9"})
    monkeypatch.setattr(WwanInterfaceMapper, "limits", lambda self: {"authentication_username": 3})
    caps = WwanInterfaceBatchBuilder(version="1.4.3").get_capabilities()
    assert caps["values"] == {
        "source_validation": ["strict"],
        "accept_dad": ["0"],
        "address_keywords": ["dhcp"],
        "adjust_mss_keywords": ["x"],
    }
    assert caps["ranges"] == {"mtu": {"min": 1, "max": 2}}
    assert caps["defaults"] == {"mtu": "9"}
    assert caps["limits"] == {"authentication_username": 3}


def test_the_1_5_password_limit_is_the_subclass_override(monkeypatch):
    monkeypatch.setattr(WwanMapper_v1_5, "limits", lambda self: {"authentication_password": 7})
    assert WwanInterfaceBatchBuilder(version=ROLLING).get_capabilities()["limits"] == {"authentication_password": 7}
    assert WwanInterfaceBatchBuilder(version="1.4.3").get_capabilities()["limits"]["authentication_password"] == 128


@pytest.mark.parametrize("version,password", [("1.4.3", 128), (ROLLING, 512)])
def test_lab_value_lists_ranges_defaults_and_limits(version, password):
    caps = WwanInterfaceBatchBuilder(version=version).get_capabilities()
    assert caps["values"] == LAB_VALUES
    assert caps["ranges"] == LAB_RANGES
    assert caps["defaults"] == {"mtu": "1430", "dhcpv6_pd_length": "64"}
    assert caps["limits"] == {"authentication_username": 128, "authentication_password": password}


def test_no_value_list_for_a_leaf_the_tree_lacks():
    for name in ("mode_values", "vif_s_protocol_values"):
        assert not hasattr(WwanInterfaceMapper, name), name
    assert "vlan_id" not in WwanInterfaceMapper("1.4.3").ranges()
