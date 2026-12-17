"""Bridge capabilities read the mapper allowlist, not the version string.

Lab node.def lists (1.4.3 and rolling): only 1.5 has ``dhcpv6-options
no-request-dns`` / ``no-request-domain-name`` and ``ipv6 address
interface-identifier`` on the interface and under every vif, and ``member
interface <name> bpdu-guard`` / ``root-guard`` / ``disable-learning``. 1.4
validates ``address`` as ``ip-host``, 1.5 as ``interface-address``. The 1.5
path methods live on the subclass; 1.4 gets the shared class.
"""

import inspect
from pathlib import Path

import pytest

from vyos_builders.interfaces.bonding import BondingInterfaceBuilderMixin
from vyos_builders.interfaces.bridge import BridgeInterfaceBuilderMixin
from vyos_builders.interfaces.ethernet import EthernetInterfaceBuilderMixin
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.bridge import BridgeInterfaceMapper
from vyos_mappers.interfaces.bridge_versions import get_bridge_mapper
from vyos_mappers.interfaces.bridge_versions.v1_5 import BridgeMapper_v1_5
from vyos_mappers.interfaces.ethernet import EthernetInterfaceMapper
from vyos_mappers.interfaces.ethernet_versions.v1_5 import EthernetMapper_v1_5

MAPPERS_DIR = Path(__file__).resolve().parents[1] / "vyos_mappers/interfaces"
VERSIONS_DIR = MAPPERS_DIR / "bridge_versions"
ROLLING = "2026.09.23-0027-rolling"

V15_NODES = frozenset({
    "dhcpv6-options no-request-dns",
    "dhcpv6-options no-request-domain-name",
    "ipv6 address interface-identifier",
    "member interface bpdu-guard",
    "member interface root-guard",
    "member interface disable-learning",
})

# capability key -> mapper node
FEATURE_NODES = {
    "dhcpv6_no_request_dns": "dhcpv6-options no-request-dns",
    "dhcpv6_no_request_domain_name": "dhcpv6-options no-request-domain-name",
    "ipv6_interface_identifier": "ipv6 address interface-identifier",
    "member_bpdu_guard": "member interface bpdu-guard",
    "member_root_guard": "member interface root-guard",
    "member_disable_learning": "member interface disable-learning",
}
BOOL_FEATURE = "address_ipv6_network"

OWN_GETTERS = {
    "get_aging", "get_aging_path", "get_forwarding_delay", "get_forwarding_delay_path",
    "get_hello_time", "get_hello_time_path", "get_max_age", "get_max_age_path",
    "get_priority", "get_priority_path", "get_protocol", "get_protocol_path",
    "get_stp", "get_enable_vlan", "get_igmp_path", "get_igmp_querier", "get_igmp_snooping",
    "get_member_path", "get_member_interface", "get_member_interface_allowed_vlan",
    "get_member_interface_cost", "get_member_interface_cost_path",
    "get_member_interface_priority", "get_member_interface_priority_path",
    "get_member_interface_native_vlan", "get_member_interface_native_vlan_path",
    "get_member_interface_isolated",
}
V15_OWN_GETTERS = {
    "get_member_interface_bpdu_guard", "get_member_interface_root_guard",
    "get_member_interface_disable_learning",
}


@pytest.mark.parametrize("version", ["1.4", "1.4.3", "1.4.4 sagitta"])
def test_v14_mapper_is_the_shared_class(version):
    mapper = get_bridge_mapper(version)
    assert type(mapper) is BridgeInterfaceMapper
    assert mapper.versioned_interface_nodes() == frozenset()
    assert mapper.address_allows_ipv6_network() is False


@pytest.mark.parametrize("version", ["1.5", ROLLING, "latest", ""])
def test_v15_mapper_has_every_versioned_node(version):
    mapper = get_bridge_mapper(version)
    assert isinstance(mapper, BridgeMapper_v1_5)
    assert mapper.versioned_interface_nodes() == V15_NODES
    assert mapper.address_allows_ipv6_network() is True


def test_registry_sends_a_rolling_version_to_the_subclass():
    assert isinstance(CommandMapperRegistry.get_mapper("interface_bridge", ROLLING), BridgeMapper_v1_5)
    assert type(CommandMapperRegistry.get_mapper("interface_bridge", "1.4.3")) is BridgeInterfaceMapper


def test_no_v14_version_file():
    assert (VERSIONS_DIR / "__init__.py").is_file()
    assert (VERSIONS_DIR / "v1_5.py").is_file()
    assert not (VERSIONS_DIR / "v1_4.py").exists()


def test_versioned_methods_live_only_on_the_subclass():
    for methods in BridgeInterfaceMapper._VERSIONED_NODES.values():
        for method in methods:
            assert method not in vars(BridgeInterfaceMapper), method
            assert method in vars(BridgeMapper_v1_5), method
    subclass = {name for name in vars(BridgeMapper_v1_5) if name.startswith("get_")}
    listed = {m for methods in BridgeInterfaceMapper._VERSIONED_NODES.values() for m in methods}
    assert subclass == listed


def test_shared_class_has_no_raising_stub_no_init_and_no_parse_helpers():
    """1.4 simply lacks the 1.5 path methods; nothing raises NotImplementedError."""
    for source in ((MAPPERS_DIR / "bridge.py").read_text(), (VERSIONS_DIR / "v1_5.py").read_text()):
        assert "NotImplementedError" not in source
        assert "def _parse" not in source
    assert not [name for name in vars(BridgeInterfaceMapper) if name.startswith("_parse")]
    assert not [name for name in vars(BridgeMapper_v1_5) if name.startswith("_parse")]
    assert "__init__" not in vars(BridgeInterfaceMapper)
    assert "__init__" not in vars(BridgeMapper_v1_5)
    assert BridgeInterfaceMapper.interface_type == "bridge"
    for gone in ("parse_single_interface", "parse_interfaces_of_type"):
        assert not hasattr(BridgeInterfaceMapper, gone)
    # One parse on the shared class: the subclass does not override it.
    assert "parse_config" in vars(BridgeInterfaceMapper)
    assert "parse_config" not in vars(BridgeMapper_v1_5)


def test_bridge_has_no_vif_s_vif_c_eapol_or_evpn_paths():
    names = [name for name in dir(BridgeMapper_v1_5) if name.startswith("get_")]
    assert not [name for name in names if name.startswith(("get_vif_s", "get_vif_c", "get_eapol", "get_evpn"))]
    assert not hasattr(BridgeMapper_v1_5, "vif_s_protocol_values")


def test_shared_leaves_use_the_ethernet_path_method_names():
    def getters(cls):
        return {
            name: list(inspect.signature(fn).parameters)
            for name, fn in inspect.getmembers(cls, inspect.isfunction)
            if name.startswith("get_")
        }

    not_on_bridge = ("get_duplex", "get_speed", "get_hw_id", "get_disable_flow_control", "get_offload",
                     "get_ring_buffer", "get_switchdev", "get_interrupt_coalescing", "get_eapol", "get_evpn",
                     "get_vif_s", "get_vif_c")
    for own_cls, ethernet_cls, own_only in (
        (BridgeInterfaceMapper, EthernetInterfaceMapper, OWN_GETTERS),
        (BridgeMapper_v1_5, EthernetMapper_v1_5, OWN_GETTERS | V15_OWN_GETTERS),
    ):
        own, ethernet = getters(own_cls), getters(ethernet_cls)
        assert set(own) - set(ethernet) == own_only
        missing = set(ethernet) - set(own)
        assert all(name.startswith(not_on_bridge) for name in missing), sorted(missing)
        for name in set(own) & set(ethernet):
            assert own[name] == ethernet[name], name
            args = ["br0"] + ["7"] * (len(own[name]) - 2)
            assert getattr(own_cls("1.5"), name)(*args)[2:] == getattr(ethernet_cls("1.5"), name)(*args)[2:]


@pytest.mark.parametrize("version,supported", [("1.4.3", False), ("1.5", True), (ROLLING, True)])
def test_capabilities_follow_the_allowlist(version, supported):
    caps = BridgeInterfaceBuilderMixin(version=version).get_capabilities()
    assert set(caps) == {"version", "features", "values", "ranges", "defaults"}
    assert caps["version"] == version
    assert {key: value["supported"] for key, value in caps["features"].items()} == {
        **{key: supported for key in FEATURE_NODES},
        BOOL_FEATURE: supported,
    }
    assert "version_info" not in caps
    assert "version_number" not in caps
    assert "instance_name" not in caps


def test_shared_feature_keys_are_the_bonding_and_ethernet_keys():
    ethernet = EthernetInterfaceBuilderMixin(version=ROLLING).get_capabilities()
    bonding = BondingInterfaceBuilderMixin(version=ROLLING).get_capabilities()
    own = BridgeInterfaceBuilderMixin(version=ROLLING).get_capabilities()
    for key in ("dhcpv6_no_request_dns", "dhcpv6_no_request_domain_name", "ipv6_interface_identifier"):
        assert key in ethernet["features"], key
    assert set(own["features"]) - set(bonding["features"]) == {
        "member_bpdu_guard", "member_root_guard", "member_disable_learning",
    }
    assert set(bonding["features"]) - set(own["features"]) == {"eapol"}
    assert set(own["values"]) - set(ethernet["values"]) == {"protocol"}
    for key in set(own["values"]) & set(ethernet["values"]):
        assert own["values"][key] == ethernet["values"][key], key
    # A bridge vif needs enable-vlan, which refuses vif 1; vif 0 fails at apply.
    assert own["ranges"]["vlan_id"] == {"min": 2, "max": 4094}
    for key, bounds in own["ranges"].items():
        if key in bonding["ranges"] and key != "vlan_id":
            assert bonding["ranges"][key] == bounds, key
    assert own["defaults"]["mtu"] == bonding["defaults"]["mtu"]


@pytest.mark.parametrize("key,node", FEATURE_NODES.items())
def test_each_flag_reads_its_own_node(monkeypatch, key, node):
    """A handwritten version check in get_capabilities() would ignore this."""
    monkeypatch.setattr(BridgeInterfaceMapper, "versioned_interface_nodes", lambda self: V15_NODES - {node})
    caps = BridgeInterfaceBuilderMixin(version=ROLLING).get_capabilities()
    assert caps["features"][key]["supported"] is False
    assert all(value["supported"] for other, value in caps["features"].items() if other != key)


def test_a_14_string_with_every_node_reports_them_supported(monkeypatch):
    """The flags come from the mapper even when the version string says 1.4."""
    monkeypatch.setattr(BridgeInterfaceMapper, "versioned_interface_nodes", lambda self: V15_NODES)
    monkeypatch.setattr(BridgeInterfaceMapper, "address_allows_ipv6_network", lambda self: True)
    caps = BridgeInterfaceBuilderMixin(version="1.4.3").get_capabilities()
    assert all(value["supported"] for value in caps["features"].values())


def test_address_ipv6_network_is_the_mapper_bool(monkeypatch):
    monkeypatch.setattr(BridgeMapper_v1_5, "address_allows_ipv6_network", lambda self: False)
    caps = BridgeInterfaceBuilderMixin(version=ROLLING).get_capabilities()
    assert caps["features"][BOOL_FEATURE]["supported"] is False
    assert caps["features"]["member_bpdu_guard"]["supported"] is True


def test_removing_a_path_method_turns_the_node_off(monkeypatch):
    monkeypatch.delattr(BridgeMapper_v1_5, "get_vif_ipv6_address_interface_identifier_path")
    mapper = BridgeMapper_v1_5(ROLLING)
    assert "ipv6 address interface-identifier" not in mapper.versioned_interface_nodes()
    builder = BridgeInterfaceBuilderMixin(version=ROLLING)
    with pytest.raises(ValueError, match="not supported on this device"):
        builder.set_ipv6_address_interface_identifier("br0", "::1:2")
    assert builder.get_operations() == []


@pytest.mark.parametrize("flag", ["bpdu_guard", "root_guard", "disable_learning"])
def test_each_member_flag_is_gated_by_its_own_node(monkeypatch, flag):
    monkeypatch.delattr(BridgeMapper_v1_5, f"get_member_interface_{flag}")
    builder = BridgeInterfaceBuilderMixin(version=ROLLING)
    assert builder.get_capabilities()["features"][f"member_{flag}"]["supported"] is False
    node = f"member interface {flag.replace('_', '-')}"
    with pytest.raises(ValueError, match=f"bridge {node} is not supported on this device"):
        getattr(builder, f"set_member_interface_{flag}")("br0", "eth1")
    others = {"bpdu_guard", "root_guard", "disable_learning"} - {flag}
    for other in others:
        getattr(builder, f"set_member_interface_{other}")("br0", "eth1")
    assert len(builder.get_operations()) == len(others)


def test_value_lists_ranges_and_defaults_come_from_the_mapper(monkeypatch):
    monkeypatch.setattr(BridgeInterfaceMapper, "protocol_values", lambda self: ["802.1q"])
    monkeypatch.setattr(BridgeInterfaceMapper, "source_validation_values", lambda self: ["loose"])
    monkeypatch.setattr(BridgeInterfaceMapper, "default_values", lambda self: {"aging": "301"})
    monkeypatch.setattr(BridgeInterfaceMapper, "ranges", lambda self: {"mtu": {"min": 1, "max": 2}})
    caps = BridgeInterfaceBuilderMixin(version="1.4.3").get_capabilities()
    assert caps["values"]["protocol"] == ["802.1q"]
    assert caps["values"]["source_validation"] == ["loose"]
    assert caps["defaults"] == {"aging": "301"}
    assert caps["ranges"] == {"mtu": {"min": 1, "max": 2}}


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_lab_value_lists_ranges_and_defaults(version):
    caps = BridgeInterfaceBuilderMixin(version=version).get_capabilities()
    assert caps["values"] == {
        # allowed: "802.1ad 802.1q"; beta's 802.1d / 802.1w are not lab values.
        "protocol": ["802.1ad", "802.1q"],
        "source_validation": ["strict", "loose", "disable"],
        "accept_dad": ["0", "1", "2"],
        "address_keywords": ["dhcp", "dhcpv6"],
        "adjust_mss_keywords": ["clamp-mss-to-pmtu"],
    }
    assert caps["defaults"] == {
        "mtu": "1500", "aging": "300", "forwarding_delay": "14", "hello_time": "2", "max_age": "20",
        "priority": "32768", "protocol": "802.1q", "member_cost": "100", "member_priority": "32",
    }
    ranges = caps["ranges"]
    assert ranges["mtu"] == {"min": 68, "max": 16000}
    assert ranges["vlan_id"] == {"min": 2, "max": 4094}
    # aging: 0 (no learning) or 10-1000000.
    assert ranges["aging"] == {"min": 10, "max": 1000000}
    assert ranges["aging_disabled"] == {"min": 0, "max": 0}
    assert ranges["forwarding_delay"] == {"min": 0, "max": 200}
    assert ranges["hello_time"] == {"min": 1, "max": 10}
    assert ranges["max_age"] == {"min": 1, "max": 40}
    assert ranges["priority"] == {"min": 0, "max": 65535}
    assert ranges["member_cost"] == {"min": 1, "max": 65535}
    # Validator range 1-63 (val_help says 0-63); both labs refuse 0 at set.
    assert ranges["member_priority"] == {"min": 1, "max": 63}
    assert ranges["member_vlan"] == {"min": 1, "max": 4094}
    # Bond-only and ethernet-only bounds are not served.
    assert not [key for key in ranges if key.startswith(
        ("ring_buffer", "coalesce", "min_links", "mii_mon", "arp_monitor", "evpn"))]
