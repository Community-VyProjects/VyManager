"""Wireless capabilities read the mapper allowlist, not the version string.

Lab node.def lists (1.4.3 and rolling): only 1.4 has the per-interface
``country-code``; only 1.5 has ``bssid``, ``security wpa username``,
``dhcpv6-options no-request-dns`` / ``no-request-domain-name`` and ``ipv6
address interface-identifier`` (the last three on every vif, vif-s and vif-c
too); ``address`` is validated with ``ip-host`` on
1.4 and ``interface-address`` on 1.5; the passphrase is 8 to 63 characters on
both and 1 to 256 beside a 1.5 username. Each version's path methods live on
its own subclass.
"""

import inspect
import re
from pathlib import Path

import pytest

from vyos_builders.interfaces.wireless import WirelessInterfaceBatchBuilder
from vyos_builders.interfaces.wwan import WwanInterfaceBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.ethernet import EthernetInterfaceMapper
from vyos_mappers.interfaces.ethernet_versions.v1_5 import EthernetMapper_v1_5
from vyos_mappers.interfaces.wireless import WIRELESS_NAME_PATTERN, WirelessInterfaceMapper
from vyos_mappers.interfaces.wireless_versions import get_wireless_mapper
from vyos_mappers.interfaces.wireless_versions.v1_4 import WirelessMapper_v1_4
from vyos_mappers.interfaces.wireless_versions.v1_5 import WirelessMapper_v1_5
from vyos_mappers.interfaces.wwan import WwanInterfaceMapper
from vyos_mappers.interfaces.wwan_versions.v1_5 import WwanMapper_v1_5

MAPPERS_DIR = Path(__file__).resolve().parents[1] / "vyos_mappers/interfaces"
VERSIONS_DIR = MAPPERS_DIR / "wireless_versions"
ROLLING = "2026.09.23-0027-rolling"

V14_NODES = frozenset({"country-code"})
V15_NODES = frozenset({
    "bssid",
    "security wpa username",
    "dhcpv6-options no-request-dns",
    "dhcpv6-options no-request-domain-name",
    "ipv6 address interface-identifier",
})

# capability key -> mapper node
FEATURE_NODES = {
    "country_code": "country-code",
    "bssid": "bssid",
    "wpa_username": "security wpa username",
    "dhcpv6_no_request_dns": "dhcpv6-options no-request-dns",
    "dhcpv6_no_request_domain_name": "dhcpv6-options no-request-domain-name",
    "ipv6_interface_identifier": "ipv6 address interface-identifier",
}
# The one flag that is a mapper bool, not a node (``address`` validator: ip-host on 1.4, interface-address on 1.5).
BOOL_FEATURE = "address_ipv6_network"

# Lab ``allowed:`` lines (identical on 1.4 and 1.5 except country_code, which only 1.4 has).
LAB_VALUES = {
    "source_validation": ["strict", "loose", "disable"],
    "accept_dad": ["0", "1", "2"],
    "address_keywords": ["dhcp", "dhcpv6"],
    "adjust_mss_keywords": ["clamp-mss-to-pmtu"],
    "vif_s_protocol": ["802.1ad", "802.1q"],
    "type": ["access-point", "station", "monitor"],
    "mode": ["a", "b", "g", "n", "ac", "ax"],
    "mgmt_frame_protection": ["disabled", "optional", "required"],
    "wpa_mode": ["wpa", "wpa2", "wpa+wpa2", "wpa3"],
    "wpa_cipher": ["GCMP-256", "GCMP", "CCMP-256", "CCMP", "TKIP"],
    "wpa_group_mgmt_cipher": ["AES-128-CMAC", "BIP-CMAC-256", "BIP-GMAC-128", "BIP-GMAC-256"],
    "station_address_mode": ["accept", "deny"],
    "ht_channel_set_width": ["ht20", "ht40+", "ht40-"],
    "ht_max_amsdu": ["3839", "7935"],
    "ht_short_gi": ["20", "40"],
    "ht_smps": ["static", "dynamic"],
    "vht_beamform": [
        "single-user-beamformer", "single-user-beamformee", "multi-user-beamformer", "multi-user-beamformee",
    ],
    "vht_channel_set_width": ["0", "1", "2", "3"],
    "vht_link_adaptation": ["unsolicited", "both"],
    "vht_max_mpdu": ["7991", "11454"],
    "vht_short_gi": ["80", "160"],
    "he_beamform": ["multi-user-beamformer", "single-user-beamformee", "single-user-beamformer"],
    "he_channel_set_width": ["81", "83", "84", "131", "132", "133", "134", "135"],
    "he_coding_scheme": ["0", "1", "2", "3"],
}
LAB_RANGES = {
    # The bounds of the VLANs: the interface has no mtu.
    "mtu": {"min": 68, "max": 16000},
    "vlan_id": {"min": 0, "max": 4094},
    "description_bytes": {"min": 0, "max": 255},
    "adjust_mss": {"min": 536, "max": 65534},
    "arp_cache_timeout": {"min": 1, "max": 86400},
    "base_reachable_time": {"min": 1, "max": 86400},
    "dup_addr_detect_transmits": {"min": 0, "max": 2147483647},
    "dhcp_default_route_distance": {"min": 1, "max": 255},
    "pd_id": {"min": 0, "max": 4294967295},
    "pd_length": {"min": 32, "max": 64},
    "pd_interface_address": {"min": 0, "max": 4294967295},
    "pd_sla_id": {"min": 0, "max": 65535},
    "channel": {"min": 0, "max": 233},
    "max_stations": {"min": 1, "max": 2007},
    "reduce_transmit_power": {"min": 0, "max": 255},
    "wpa_passphrase": {"min": 8, "max": 63},
    "radius_port": {"min": 1, "max": 65535},
    "vht_antenna_count": {"min": 1, "max": 8},
    "vht_center_channel_freq": {"min": 34, "max": 177},
    "vht_max_mpdu_exp": {"min": 0, "max": 7},
    "he_bss_color": {"min": 1, "max": 63},
    "he_center_channel_freq": {"min": 1, "max": 233},
}
LAB_DEFAULTS = {
    "type": "monitor",
    "mode": "g",
    "channel": "0",
    "physical_device": "phy0",
    "mgmt_frame_protection": "disabled",
    "wpa_mode": "wpa+wpa2",
    "station_address_mode": "accept",
    "radius_port": "1812",
    "dhcpv6_pd_length": "64",
}
LAB_PATTERNS = {
    "ht_stbc_rx": r"[1-3]+",
    "vht_stbc_rx": r"[1-4]+",
    "wep_key": r"([a-fA-F0-9]{10}|[a-fA-F0-9]{26}|[a-fA-F0-9]{32})",
}


def _flags(caps):
    return {key: value["supported"] for key, value in caps["features"].items()}


def _expected_flags(v15):
    return {**{key: v15 for key in FEATURE_NODES}, "country_code": not v15, BOOL_FEATURE: v15}


@pytest.mark.parametrize("version", ["1.4", "1.4.3", "1.4.4 sagitta"])
def test_v14_mapper_has_only_the_1_4_node(version):
    mapper = get_wireless_mapper(version)
    assert type(mapper) is WirelessMapper_v1_4
    assert mapper.versioned_nodes() == V14_NODES
    assert mapper.address_allows_ipv6_network() is False
    assert mapper.limits() == {"ssid": 32, "radius_key": 128}
    assert "wpa_enterprise_passphrase" not in mapper.ranges()


@pytest.mark.parametrize("version", ["1.5", ROLLING, "latest", ""])
def test_v15_mapper_has_only_the_1_5_nodes(version):
    mapper = get_wireless_mapper(version)
    assert type(mapper) is WirelessMapper_v1_5
    assert mapper.versioned_nodes() == V15_NODES
    assert mapper.address_allows_ipv6_network() is True
    assert mapper.limits() == {"ssid": 32, "radius_key": 128, "wpa_username": 128}
    assert mapper.ranges()["wpa_enterprise_passphrase"] == {"min": 1, "max": 256}


def test_shared_class_has_no_versioned_node():
    assert WirelessInterfaceMapper("1.4.3").versioned_nodes() == frozenset()
    assert set(WirelessInterfaceMapper._VERSIONED_NODES) == V14_NODES | V15_NODES


def test_registry_sends_each_version_to_its_subclass():
    assert type(CommandMapperRegistry.get_mapper("interface_wireless", ROLLING)) is WirelessMapper_v1_5
    assert type(CommandMapperRegistry.get_mapper("interface_wireless", "1.4.3")) is WirelessMapper_v1_4


def test_versioned_methods_live_only_on_their_subclass():
    for node, methods in WirelessInterfaceMapper._VERSIONED_NODES.items():
        owner, other = (
            (WirelessMapper_v1_4, WirelessMapper_v1_5) if node in V14_NODES else (WirelessMapper_v1_5, WirelessMapper_v1_4)
        )
        for method in methods:
            assert method not in vars(WirelessInterfaceMapper), method
            assert method in vars(owner), method
            assert not hasattr(other, method), method
    for cls, nodes in ((WirelessMapper_v1_4, V14_NODES), (WirelessMapper_v1_5, V15_NODES)):
        subclass = {name for name in vars(cls) if name.startswith("get_")}
        listed = {m for node in nodes for m in WirelessInterfaceMapper._VERSIONED_NODES[node]}
        assert subclass == listed


def test_shared_versioned_node_keys_are_the_wwan_keys():
    """Same node keys, and the same interface path methods under each, for the leaves wwan also has."""
    wwan = WwanInterfaceMapper._VERSIONED_NODES
    own = WirelessInterfaceMapper._VERSIONED_NODES
    assert set(wwan) <= set(own)
    for node, methods in wwan.items():
        assert tuple(m for m in own[node] if not m.startswith("get_vif")) == methods, node


def test_vlan_versioned_methods_are_the_ethernet_ones():
    ethernet = EthernetInterfaceMapper._VERSIONED_NODES
    vlan = {
        node: tuple(m for m in methods if m.startswith("get_vif"))
        for node, methods in WirelessInterfaceMapper._VERSIONED_NODES.items()
    }
    assert {node for node, methods in vlan.items() if methods} == V15_NODES & set(ethernet)
    for node in V15_NODES & set(ethernet):
        assert vlan[node] == tuple(m for m in ethernet[node] if m.startswith("get_vif")), node


def test_classes_have_no_raising_stub_no_init_and_no_parse_methods():
    """A version simply lacks the other version's path methods; nothing raises NotImplementedError."""
    sources = [(MAPPERS_DIR / "wireless.py").read_text()] + [
        (VERSIONS_DIR / name).read_text() for name in ("v1_4.py", "v1_5.py")
    ]
    for source in sources:
        assert "NotImplementedError" not in source
        assert "Only supported on" not in source
        assert not re.search(r"self\.version\b", source)
        assert "parse_single_interface" not in source
        assert "parse_interfaces_of_type" not in source
    for cls in (WirelessInterfaceMapper, WirelessMapper_v1_4, WirelessMapper_v1_5):
        assert "__init__" not in vars(cls)
    assert WirelessInterfaceMapper.interface_type == "wireless"
    assert not [
        name for name in vars(WirelessInterfaceMapper)
        if name.startswith(("_parse", "parse_")) and name != "parse_config"
    ]
    for cls in (WirelessMapper_v1_4, WirelessMapper_v1_5):
        assert not [name for name in vars(cls) if name.startswith(("_parse", "parse_"))]


def test_name_pattern_is_the_lab_tag_regex():
    assert WIRELESS_NAME_PATTERN == r"wlan[0-9]+"
    assert (MAPPERS_DIR / "wireless.py").read_text().count('r"wlan[0-9]+"') == 1
    assert re.fullmatch(WIRELESS_NAME_PATTERN, "wlan0")
    assert not re.fullmatch(WIRELESS_NAME_PATTERN, "wlanX")


def _getters(cls):
    return {
        name: list(inspect.signature(fn).parameters)
        for name, fn in inspect.getmembers(cls, inspect.isfunction)
        if name.startswith("get_")
    }


def test_shared_leaves_use_the_wwan_path_method_names():
    # WWAN path methods wireless lacks: mtu and wwan's own leaves.
    wwan_only = {
        "get_mtu", "get_mtu_path",
        "get_apn", "get_apn_path",
        "get_authentication_path",
        "get_authentication_username", "get_authentication_username_path",
        "get_authentication_password", "get_authentication_password_path",
        "get_connect_on_demand",
    }
    for own_cls, wwan_cls in ((WirelessMapper_v1_4, WwanInterfaceMapper), (WirelessMapper_v1_5, WwanMapper_v1_5)):
        own, wwan = _getters(own_cls), _getters(wwan_cls)
        assert set(wwan) - set(own) == wwan_only
        for name in set(own) & set(wwan):
            assert own[name] == wwan[name], name
            args = ["wlan0"] + ["7"] * (len(own[name]) - 2)
            assert getattr(own_cls("1.5"), name)(*args)[2:] == getattr(wwan_cls("1.5"), name)(*args)[2:]
        assert "get_mtu" not in own and "get_mtu_path" not in own


def test_vlan_leaves_use_the_ethernet_path_methods():
    for own_cls, ethernet_cls in ((WirelessMapper_v1_4, EthernetInterfaceMapper), (WirelessMapper_v1_5, EthernetMapper_v1_5)):
        own = {name: params for name, params in _getters(own_cls).items() if name.startswith("get_vif")}
        ethernet = {name: params for name, params in _getters(ethernet_cls).items() if name.startswith("get_vif")}
        assert own and own == ethernet
        for name, params in own.items():
            args = ["wlan0"] + ["7"] * (len(params) - 2)
            assert getattr(own_cls("1.5"), name)(*args)[2:] == getattr(ethernet_cls("1.5"), name)(*args)[2:], name


@pytest.mark.parametrize("version,v15", [("1.4.3", False), ("1.5", True), (ROLLING, True)])
def test_capabilities_follow_the_allowlist(version, v15):
    caps = WirelessInterfaceBatchBuilder(version=version).get_capabilities()
    assert set(caps) == {"version", "features", "values", "patterns", "ranges", "defaults", "limits"}
    assert caps["version"] == version
    assert _flags(caps) == _expected_flags(v15)
    assert "version_info" not in caps
    assert "version_number" not in caps


def test_shared_capability_keys_are_the_wwan_keys():
    wwan = WwanInterfaceBatchBuilder(version=ROLLING).get_capabilities()
    own = WirelessInterfaceBatchBuilder(version=ROLLING).get_capabilities()
    assert set(wwan["features"]) <= set(own["features"])
    assert set(wwan["values"]) <= set(own["values"])
    for key in wwan["values"]:
        assert own["values"][key] == wwan["values"][key], key
    # Same range keys for the shared leaves; the MTU bound is the VLANs' one (the interface has no mtu).
    assert set(wwan["ranges"]) <= set(own["ranges"])
    for key in set(wwan["ranges"]) - {"mtu"}:
        assert own["ranges"][key] == wwan["ranges"][key], key
    assert "mtu" not in own["defaults"]
    assert own["defaults"]["dhcpv6_pd_length"] == wwan["defaults"]["dhcpv6_pd_length"]


@pytest.mark.parametrize("key,node", [(k, n) for k, n in FEATURE_NODES.items() if n in V15_NODES])
def test_each_flag_reads_its_own_node(monkeypatch, key, node):
    """A handwritten version check in get_capabilities() would ignore this."""
    monkeypatch.setattr(WirelessInterfaceMapper, "versioned_nodes", lambda self: V15_NODES - {node})
    flags = _flags(WirelessInterfaceBatchBuilder(version=ROLLING).get_capabilities())
    assert flags[key] is False
    assert all(value for other, value in flags.items() if other not in (key, "country_code"))
    assert flags["country_code"] is False


def test_a_14_string_with_every_node_reports_them_supported(monkeypatch):
    """The flags come from the mapper even when the version string says 1.4."""
    monkeypatch.setattr(WirelessInterfaceMapper, "versioned_nodes", lambda self: V14_NODES | V15_NODES)
    monkeypatch.setattr(WirelessInterfaceMapper, "address_allows_ipv6_network", lambda self: True)
    flags = _flags(WirelessInterfaceBatchBuilder(version="1.4.3").get_capabilities())
    assert all(flags.values()) and set(flags) == set(FEATURE_NODES) | {BOOL_FEATURE}


@pytest.mark.parametrize("version", [ROLLING, "1.5", "latest", "1.4.3"])
def test_a_version_string_without_nodes_reports_them_unsupported(monkeypatch, version):
    """Beta read ``"1.5" in version or "latest" in version``; the flags now follow the mapper."""
    monkeypatch.setattr(WirelessInterfaceMapper, "versioned_nodes", lambda self: frozenset())
    monkeypatch.setattr(WirelessMapper_v1_5, "address_allows_ipv6_network", lambda self: False)
    flags = _flags(WirelessInterfaceBatchBuilder(version=version).get_capabilities())
    assert not any(flags.values())


def test_address_ipv6_network_is_the_mapper_bool(monkeypatch):
    monkeypatch.setattr(WirelessMapper_v1_5, "address_allows_ipv6_network", lambda self: False)
    flags = _flags(WirelessInterfaceBatchBuilder(version=ROLLING).get_capabilities())
    assert flags[BOOL_FEATURE] is False
    assert all(flags[key] for key, node in FEATURE_NODES.items() if node in V15_NODES)


def test_removing_a_path_method_turns_the_node_off(monkeypatch):
    monkeypatch.delattr(WirelessMapper_v1_5, "get_security_wpa_username_path")
    mapper = WirelessMapper_v1_5(ROLLING)
    assert "security wpa username" not in mapper.versioned_nodes()
    builder = WirelessInterfaceBatchBuilder(version=ROLLING)
    assert builder.get_capabilities()["features"]["wpa_username"]["supported"] is False
    with pytest.raises(ValueError, match="wireless security wpa username is not supported on this device"):
        builder.set_security_wpa_username("wlan0", "user1")
    with pytest.raises(ValueError, match="not supported on this device"):
        builder.delete_security_wpa_username("wlan0")
    assert builder.get_operations() == []
    builder.set_bssid("wlan0", "00:11:22:33:44:77")
    assert len(builder.get_operations()) == 1


def test_removing_the_1_4_path_method_turns_country_code_off(monkeypatch):
    monkeypatch.delattr(WirelessMapper_v1_4, "get_country_code")
    builder = WirelessInterfaceBatchBuilder(version="1.4.3")
    assert builder.get_capabilities()["features"]["country_code"]["supported"] is False
    with pytest.raises(ValueError, match="wireless country-code is not supported on this device"):
        builder.set_country_code("wlan0", "de")
    with pytest.raises(ValueError, match="wireless country-code is not supported on this device"):
        builder.delete_country_code("wlan0")
    assert builder.get_operations() == []


def test_values_patterns_ranges_defaults_and_limits_come_from_the_mapper(monkeypatch):
    value_methods = {
        "source_validation": "source_validation_values", "accept_dad": "accept_dad_values",
        "address_keywords": "address_keywords", "adjust_mss_keywords": "adjust_mss_keywords",
        "vif_s_protocol": "vif_s_protocol_values",
        "type": "type_values", "mode": "mode_values", "mgmt_frame_protection": "mgmt_frame_protection_values",
        "country_code": "country_code_values", "wpa_mode": "wpa_mode_values", "wpa_cipher": "wpa_cipher_values",
        "wpa_group_mgmt_cipher": "wpa_group_mgmt_cipher_values",
        "station_address_mode": "station_address_mode_values",
        "ht_channel_set_width": "ht_channel_set_width_values", "ht_max_amsdu": "ht_max_amsdu_values",
        "ht_short_gi": "ht_short_gi_values", "ht_smps": "ht_smps_values", "vht_beamform": "vht_beamform_values",
        "vht_channel_set_width": "vht_channel_set_width_values",
        "vht_link_adaptation": "vht_link_adaptation_values", "vht_max_mpdu": "vht_max_mpdu_values",
        "vht_short_gi": "vht_short_gi_values", "he_beamform": "he_beamform_values",
        "he_channel_set_width": "he_channel_set_width_values", "he_coding_scheme": "he_coding_scheme_values",
    }
    for key, method in value_methods.items():
        monkeypatch.setattr(WirelessMapper_v1_4, method, lambda self, key=key: [f"x-{key}"], raising=False)
    monkeypatch.setattr(WirelessInterfaceMapper, "patterns", lambda self: {"p": "q"})
    monkeypatch.setattr(WirelessInterfaceMapper, "ranges", lambda self: {"channel": {"min": 1, "max": 2}})
    monkeypatch.setattr(WirelessInterfaceMapper, "default_values", lambda self: {"mode": "z"})
    monkeypatch.setattr(WirelessInterfaceMapper, "limits", lambda self: {"ssid": 3})
    caps = WirelessInterfaceBatchBuilder(version="1.4.3").get_capabilities()
    assert caps["values"] == {key: [f"x-{key}"] for key in value_methods}
    assert caps["patterns"] == {"p": "q"}
    assert caps["ranges"] == {"channel": {"min": 1, "max": 2}}
    assert caps["defaults"] == {"mode": "z"}
    assert caps["limits"] == {"ssid": 3}


@pytest.mark.parametrize("version,v15", [("1.4.3", False), (ROLLING, True)])
def test_lab_value_lists_patterns_ranges_defaults_and_limits(version, v15):
    caps = WirelessInterfaceBatchBuilder(version=version).get_capabilities()
    country_codes = caps["values"].pop("country_code")
    assert caps["values"] == LAB_VALUES
    if v15:
        assert country_codes == []
    else:
        assert len(country_codes) == 174 and len(set(country_codes)) == 174
        assert country_codes[0] == "00" and {"de", "us", "zw"} <= set(country_codes)
        assert all(re.fullmatch(r"00|[a-z]{2}", code) for code in country_codes)
    assert caps["patterns"] == LAB_PATTERNS
    assert caps["ranges"] == {
        **LAB_RANGES, **({"wpa_enterprise_passphrase": {"min": 1, "max": 256}} if v15 else {}),
    }
    assert caps["defaults"] == LAB_DEFAULTS
    assert caps["limits"] == {"ssid": 32, "radius_key": 128, **({"wpa_username": 128} if v15 else {})}


def test_group_cipher_takes_the_unicast_cipher_list():
    """Lab ``allowed:`` of ``security wpa cipher`` and ``group-cipher`` is the same line."""
    assert not hasattr(WirelessInterfaceMapper, "wpa_group_cipher_values")
    assert "wpa_group_cipher" not in WirelessInterfaceBatchBuilder(version=ROLLING).get_capabilities()["values"]


def test_vlan_values_and_ranges_are_the_ethernet_ones():
    own, ethernet = WirelessMapper_v1_5(ROLLING), EthernetMapper_v1_5(ROLLING)
    assert own.vif_s_protocol_values() == ethernet.vif_s_protocol_values()
    for key in ("mtu", "vlan_id"):
        assert own.ranges()[key] == ethernet.ranges()[key], key
    # No default: the interface has no mtu leaf.
    assert "mtu" not in own.default_values()
