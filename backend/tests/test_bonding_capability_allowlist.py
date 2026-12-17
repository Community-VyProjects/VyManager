"""Bonding capabilities read the mapper allowlist, not the version string.

Lab node.def lists (1.4.3 and rolling): only 1.5 has the whole ``eapol`` tree
(on the interface), and ``dhcpv6-options no-request-dns`` /
``no-request-domain-name`` and ``ipv6 address interface-identifier`` on the
interface and under every vif, vif-s and vif-c. 1.4 validates ``address`` as
``ip-host``, 1.5 as ``interface-address``. The 1.5 path methods live on the
subclass; 1.4 gets the shared class.
"""

import inspect
from pathlib import Path

import pytest

from vyos_builders.interfaces.bonding import BondingInterfaceBuilderMixin
from vyos_builders.interfaces.ethernet import EthernetInterfaceBuilderMixin
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.bonding import BondingInterfaceMapper
from vyos_mappers.interfaces.bonding_versions import get_bonding_mapper
from vyos_mappers.interfaces.bonding_versions.v1_5 import BondingMapper_v1_5
from vyos_mappers.interfaces.ethernet import EthernetInterfaceMapper
from vyos_mappers.interfaces.ethernet_versions.v1_5 import EthernetMapper_v1_5

MAPPERS_DIR = Path(__file__).resolve().parents[1] / "vyos_mappers/interfaces"
VERSIONS_DIR = MAPPERS_DIR / "bonding_versions"
ROLLING = "2026.09.23-0027-rolling"

V15_NODES = frozenset({
    "eapol",
    "dhcpv6-options no-request-dns",
    "dhcpv6-options no-request-domain-name",
    "ipv6 address interface-identifier",
})

# capability key -> mapper node
FEATURE_NODES = {
    "eapol": "eapol",
    "dhcpv6_no_request_dns": "dhcpv6-options no-request-dns",
    "dhcpv6_no_request_domain_name": "dhcpv6-options no-request-domain-name",
    "ipv6_interface_identifier": "ipv6 address interface-identifier",
}
BOOL_FEATURE = "address_ipv6_network"

OWN_GETTERS = {
    "get_mode", "get_mode_path", "get_hash_policy", "get_hash_policy_path",
    "get_lacp_rate", "get_lacp_rate_path", "get_min_links", "get_min_links_path",
    "get_mii_mon_interval", "get_mii_mon_interval_path", "get_primary", "get_primary_path",
    "get_system_mac", "get_system_mac_path", "get_member_path", "get_member_interface",
    "get_arp_monitor_path", "get_arp_monitor_interval", "get_arp_monitor_interval_path",
    "get_arp_monitor_target", "get_evpn_es_df_pref", "get_evpn_es_df_pref_path",
    "get_evpn_es_id", "get_evpn_es_id_path", "get_evpn_es_sys_mac", "get_evpn_es_sys_mac_path",
}


@pytest.mark.parametrize("version", ["1.4", "1.4.3", "1.4.4 sagitta"])
def test_v14_mapper_is_the_shared_class(version):
    mapper = get_bonding_mapper(version)
    assert type(mapper) is BondingInterfaceMapper
    assert mapper.versioned_interface_nodes() == frozenset()
    assert mapper.address_allows_ipv6_network() is False


@pytest.mark.parametrize("version", ["1.5", ROLLING, "latest", ""])
def test_v15_mapper_has_every_versioned_node(version):
    mapper = get_bonding_mapper(version)
    assert isinstance(mapper, BondingMapper_v1_5)
    assert mapper.versioned_interface_nodes() == V15_NODES
    assert mapper.address_allows_ipv6_network() is True


def test_registry_sends_a_rolling_version_to_the_subclass():
    assert isinstance(CommandMapperRegistry.get_mapper("interface_bonding", ROLLING), BondingMapper_v1_5)
    assert type(CommandMapperRegistry.get_mapper("interface_bonding", "1.4.3")) is BondingInterfaceMapper


def test_no_v14_version_file():
    assert (VERSIONS_DIR / "__init__.py").is_file()
    assert (VERSIONS_DIR / "v1_5.py").is_file()
    assert not (VERSIONS_DIR / "v1_4.py").exists()


def test_versioned_methods_live_only_on_the_subclass():
    for methods in BondingInterfaceMapper._VERSIONED_NODES.values():
        for method in methods:
            assert method not in vars(BondingInterfaceMapper), method
            assert method in vars(BondingMapper_v1_5), method
    subclass = {name for name in vars(BondingMapper_v1_5) if name.startswith("get_")}
    listed = {m for methods in BondingInterfaceMapper._VERSIONED_NODES.values() for m in methods}
    assert subclass == listed


def test_eapol_is_a_versioned_node_on_the_subclass_only():
    eapol = set(BondingInterfaceMapper._VERSIONED_NODES["eapol"])
    assert eapol == {name for name in vars(BondingMapper_v1_5) if name.startswith("get_eapol")}
    assert not [name for name in dir(BondingInterfaceMapper) if "eapol" in name]


def test_shared_class_has_no_raising_stub_and_no_init():
    """1.4 simply lacks the 1.5 path methods; nothing raises NotImplementedError."""
    for source in ((MAPPERS_DIR / "bonding.py").read_text(), (VERSIONS_DIR / "v1_5.py").read_text()):
        assert "NotImplementedError" not in source
    assert "__init__" not in vars(BondingInterfaceMapper)
    assert "__init__" not in vars(BondingMapper_v1_5)
    assert BondingInterfaceMapper.interface_type == "bonding"
    assert not [name for name in vars(BondingInterfaceMapper) if name.startswith("_parse")]
    for gone in ("parse_single_interface", "parse_interfaces_of_type"):
        assert not hasattr(BondingInterfaceMapper, gone)


def test_shared_leaves_use_the_ethernet_path_method_names():
    def getters(cls):
        return {
            name: list(inspect.signature(fn).parameters)
            for name, fn in inspect.getmembers(cls, inspect.isfunction)
            if name.startswith("get_")
        }

    hardware = ("get_duplex", "get_speed", "get_hw_id", "get_disable_flow_control", "get_offload",
                "get_ring_buffer", "get_switchdev", "get_interrupt_coalescing")
    for own_cls, ethernet_cls in (
        (BondingInterfaceMapper, EthernetInterfaceMapper),
        (BondingMapper_v1_5, EthernetMapper_v1_5),
    ):
        own, ethernet = getters(own_cls), getters(ethernet_cls)
        assert set(own) - set(ethernet) == OWN_GETTERS
        missing = set(ethernet) - set(own)
        # 1.4 bonding has no eapol; ethernet has it on both labs.
        allowed_missing = hardware + (("get_eapol",) if own_cls is BondingInterfaceMapper else ())
        assert all(name.startswith(allowed_missing) for name in missing), sorted(missing)
        for name in set(own) & set(ethernet):
            assert own[name] == ethernet[name], name
            args = ["bond0"] + ["7"] * (len(own[name]) - 2)
            assert getattr(own_cls("1.5"), name)(*args)[2:] == getattr(ethernet_cls("1.5"), name)(*args)[2:]


@pytest.mark.parametrize("version,supported", [("1.4.3", False), ("1.5", True), (ROLLING, True)])
def test_capabilities_follow_the_allowlist(version, supported):
    caps = BondingInterfaceBuilderMixin(version=version).get_capabilities()
    assert set(caps) == {"version", "features", "values", "ranges", "defaults"}
    assert caps["version"] == version
    assert {key: value["supported"] for key, value in caps["features"].items()} == {
        **{key: supported for key in FEATURE_NODES},
        BOOL_FEATURE: supported,
    }
    assert "version_info" not in caps
    assert "version_number" not in caps
    assert "instance_name" not in caps


def test_shared_feature_keys_are_the_ethernet_keys():
    ethernet = EthernetInterfaceBuilderMixin(version=ROLLING).get_capabilities()
    own = BondingInterfaceBuilderMixin(version=ROLLING).get_capabilities()
    for key in ("dhcpv6_no_request_dns", "dhcpv6_no_request_domain_name", "ipv6_interface_identifier"):
        assert key in ethernet["features"], key
    assert set(own["values"]) - set(ethernet["values"]) == {"mode", "hash_policy", "lacp_rate"}
    for key in set(own["values"]) & set(ethernet["values"]):
        assert own["values"][key] == ethernet["values"][key], key
    for key, bounds in own["ranges"].items():
        if key in ethernet["ranges"]:
            assert ethernet["ranges"][key] == bounds, key


@pytest.mark.parametrize("key,node", FEATURE_NODES.items())
def test_each_flag_reads_its_own_node(monkeypatch, key, node):
    """A handwritten version check in get_capabilities() would ignore this."""
    monkeypatch.setattr(BondingInterfaceMapper, "versioned_interface_nodes", lambda self: V15_NODES - {node})
    caps = BondingInterfaceBuilderMixin(version=ROLLING).get_capabilities()
    assert caps["features"][key]["supported"] is False
    assert all(value["supported"] for other, value in caps["features"].items() if other != key)


def test_a_14_string_with_every_node_reports_them_supported(monkeypatch):
    """The flags come from the mapper even when the version string says 1.4."""
    monkeypatch.setattr(BondingInterfaceMapper, "versioned_interface_nodes", lambda self: V15_NODES)
    monkeypatch.setattr(BondingInterfaceMapper, "address_allows_ipv6_network", lambda self: True)
    caps = BondingInterfaceBuilderMixin(version="1.4.3").get_capabilities()
    assert all(value["supported"] for value in caps["features"].values())


def test_address_ipv6_network_is_the_mapper_bool(monkeypatch):
    monkeypatch.setattr(BondingMapper_v1_5, "address_allows_ipv6_network", lambda self: False)
    caps = BondingInterfaceBuilderMixin(version=ROLLING).get_capabilities()
    assert caps["features"][BOOL_FEATURE]["supported"] is False
    assert caps["features"]["eapol"]["supported"] is True


def test_removing_a_path_method_turns_the_node_off(monkeypatch):
    monkeypatch.delattr(BondingMapper_v1_5, "get_vif_c_ipv6_address_interface_identifier_path")
    mapper = BondingMapper_v1_5(ROLLING)
    assert "ipv6 address interface-identifier" not in mapper.versioned_interface_nodes()
    builder = BondingInterfaceBuilderMixin(version=ROLLING)
    with pytest.raises(ValueError, match="not supported on this device"):
        builder.set_ipv6_address_interface_identifier("bond0", "::1:2")
    assert builder.get_operations() == []


def test_eapol_is_gated_by_its_own_node(monkeypatch):
    monkeypatch.delattr(BondingMapper_v1_5, "get_eapol_passphrase_path")
    builder = BondingInterfaceBuilderMixin(version=ROLLING)
    assert builder.get_capabilities()["features"]["eapol"]["supported"] is False
    for op, args in (("set_eapol_certificate", ("bond0", "CERT1")), ("delete_eapol", ("bond0",))):
        with pytest.raises(ValueError, match="bonding eapol is not supported on this device"):
            getattr(builder, op)(*args)
    builder.set_vif_dhcpv6_options_no_request_dns("bond0", "100")
    assert len(builder.get_operations()) == 1


def test_value_lists_ranges_and_defaults_come_from_the_mapper(monkeypatch):
    monkeypatch.setattr(BondingInterfaceMapper, "mode_values", lambda self: ["xor-hash"])
    monkeypatch.setattr(BondingInterfaceMapper, "hash_policy_values", lambda self: ["layer2"])
    monkeypatch.setattr(BondingInterfaceMapper, "lacp_rate_values", lambda self: ["fast"])
    monkeypatch.setattr(BondingInterfaceMapper, "default_values", lambda self: {"mode": "xor-hash"})
    monkeypatch.setattr(BondingInterfaceMapper, "ranges", lambda self: {"mtu": {"min": 1, "max": 2}})
    caps = BondingInterfaceBuilderMixin(version="1.4.3").get_capabilities()
    assert caps["values"]["mode"] == ["xor-hash"]
    assert caps["values"]["hash_policy"] == ["layer2"]
    assert caps["values"]["lacp_rate"] == ["fast"]
    assert caps["defaults"] == {"mode": "xor-hash"}
    assert caps["ranges"] == {"mtu": {"min": 1, "max": 2}}


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_lab_value_lists_ranges_and_defaults(version):
    caps = BondingInterfaceBuilderMixin(version=version).get_capabilities()
    assert caps["values"] == {
        "mode": [
            "802.3ad", "active-backup", "broadcast", "round-robin",
            "transmit-load-balance", "adaptive-load-balance", "xor-hash",
        ],
        "hash_policy": ["layer2", "layer2+3", "layer3+4", "encap2+3", "encap3+4"],
        "lacp_rate": ["slow", "fast"],
        "source_validation": ["strict", "loose", "disable"],
        "accept_dad": ["0", "1", "2"],
        "address_keywords": ["dhcp", "dhcpv6"],
        "adjust_mss_keywords": ["clamp-mss-to-pmtu"],
        "vif_s_protocol": ["802.1ad", "802.1q"],
    }
    assert caps["defaults"] == {"mtu": "1500", "mode": "802.3ad", "hash_policy": "layer2", "lacp_rate": "slow"}
    ranges = caps["ranges"]
    assert ranges["mtu"] == {"min": 68, "max": 16000}
    assert ranges["vlan_id"] == {"min": 0, "max": 4094}
    assert ranges["min_links"] == {"min": 0, "max": 16}
    # mii-mon-interval: 0 (off) or 50-1000; 49 is rejected at set on both labs.
    assert ranges["mii_mon_interval"] == {"min": 50, "max": 1000}
    assert ranges["mii_mon_interval_disabled"] == {"min": 0, "max": 0}
    assert ranges["arp_monitor_interval"] == {"min": 0, "max": 4294967295}
    assert ranges["arp_monitor_targets"] == {"min": 0, "max": 16}
    assert ranges["evpn_es_df_pref"] == {"min": 1, "max": 65535}
    assert ranges["evpn_es_id"] == {"min": 1, "max": 65535}
    # Ethernet-only bounds (ring-buffer, interrupt-coalescing) are not served.
    assert not [key for key in ranges if key.startswith(("ring_buffer", "coalesce"))]
