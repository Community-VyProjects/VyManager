"""Wireless router: registry config parse, builder capabilities, shared batch dispatch.

GET /config returns ``mapper.parse_config(full_config)`` through the response
models (the ethernet interface-level shape without ``mtu``, the radio,
security and capabilities leaves with every stored secret masked, and the vif,
vif-s and vif-c sub-interfaces in the ethernet shape); GET
/capabilities is the builder's; POST /batch runs builder ops through
``run_interface_batch`` (colon-split values, the lab name regex, 400 for
missing or short values, unknown ops and version-gated ops, and no commit
when any op is refused).
"""

import ast
import re
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Dict, List, cast

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from routers.interfaces.sub_interface_models import (
    DHCPOptionsConfig,
    DHCPv6OptionsConfig,
    IPConfig,
    IPv6Config,
    MirrorConfig,
    SubInterfaceConfig,
    VIFConfig,
    VIFSConfig,
)
from routers.interfaces.wireless import (
    WIRELESS_NAME_PATTERN,
    WirelessInterfaceConfig,
    WirelessInterfacesConfigResponse,
)
from vyos_builders.interfaces.wireless import WirelessInterfaceBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces import ethernet_config_parse, wireless_config_parse
from vyos_mappers.interfaces import wireless as mapper_module
from vyos_mappers.interfaces.ethernet import EthernetInterfaceMapper
from vyos_mappers.interfaces.wireless import WirelessInterfaceMapper

MODULE = "routers.interfaces.wireless"
BACKEND = Path(__file__).resolve().parents[1]
ROUTER = BACKEND / "routers/interfaces/wireless.py"
MAPPER = BACKEND / "vyos_mappers/interfaces/wireless.py"
PARSE = BACKEND / "vyos_mappers/interfaces/wireless_config_parse.py"
ROLLING = "2026.09.23-0027-rolling"
BASE = ["interfaces", "wireless", "wlan1"]
URL = "/vyos/wireless"
PASSPHRASE = "s3cret-Pa55:word"
RADIUS_KEY = "r4dius:Key one"
WEP_KEYS = ["0123456789", "0123456789abcdef0123456789"]
SECRETS = [PASSPHRASE, RADIUS_KEY, *WEP_KEYS]

SHARED_KEYS = {
    "addresses", "description", "mac", "vrf", "disable", "disable_link_detect", "redirect",
    "mirror", "dhcp_options", "dhcpv6_options", "ip", "ipv6",
}
OWN_KEYS = {
    "wireless_type", "mode", "ssid", "channel", "hw_id", "physical_device", "country_code", "bssid",
    "disable_broadcast_ssid", "expunge_failing_stations", "isolate_stations", "max_stations",
    "mgmt_frame_protection", "per_client_thread", "reduce_transmit_power", "stationary_ap",
    "enable_bf_protection", "security", "capabilities",
}
VLAN_KEYS = {"vif", "vif_s"}
# Every key a row has: the ethernet interface-level set without mtu, the own leaves and the VLANs.
ROW_KEYS = {"name", "type"} | SHARED_KEYS | OWN_KEYS | VLAN_KEYS


def _full():
    """Every leaf of the tree set (a WPA access point; WEP is on wlan3)."""
    return {
        "address": ["192.0.2.1/24", "dhcpv6"],
        "description": "office",
        "mac": "02:00:00:aa:bb:cc",
        "vrf": "red",
        "disable": {},
        "disable-link-detect": {},
        "redirect": "eth3",
        "dhcp-options": {
            "client-id": "client1", "default-route-distance": "10", "host-name": "host1", "mtu": {},
            "no-default-route": {}, "reject": "192.0.2.9", "user-class": "class1", "vendor-class-id": "vendor1",
        },
        "dhcpv6-options": {
            "duid": "00:01:00:01", "no-release": {}, "no-request-dns": {}, "no-request-domain-name": {},
            "parameters-only": {}, "rapid-commit": {}, "temporary": {},
            "pd": {"0": {"length": "56", "interface": {"eth1": {"address": "1", "sla-id": "2"}}}},
        },
        "ip": {
            "adjust-mss": "1400", "arp-cache-timeout": "300", "disable-arp-filter": {}, "disable-forwarding": {},
            "enable-arp-accept": {}, "enable-arp-announce": {}, "enable-arp-ignore": {},
            "enable-directed-broadcast": {}, "enable-proxy-arp": {}, "proxy-arp-pvlan": {},
            "source-validation": "strict",
        },
        "ipv6": {
            "accept-dad": "2",
            "address": {
                "autoconf": {}, "eui64": ["2001:db8:1::/64", "2001:db8:2::/64"], "interface-identifier": "::1",
                "no-default-link-local": {},
            },
            "adjust-mss": "clamp-mss-to-pmtu", "base-reachable-time": "30", "disable-forwarding": {},
            "dup-addr-detect-transmits": "1", "source-validation": "loose",
        },
        "type": "access-point",
        "mode": "ac",
        "ssid": "T-AP",
        "channel": "36",
        "hw-id": "02:00:00:00:00:00",
        "physical-device": "phy0",
        "country-code": "de",
        "bssid": "00:11:22:33:44:77",
        "disable-broadcast-ssid": {},
        "expunge-failing-stations": {},
        "isolate-stations": {},
        "max-stations": "10",
        "mgmt-frame-protection": "optional",
        "per-client-thread": {},
        "reduce-transmit-power": "3",
        "stationary-ap": {},
        "enable-bf-protection": {},
        "security": {
            "wpa": {
                "mode": "wpa2",
                "passphrase": PASSPHRASE,
                "username": "user1",
                "cipher": ["CCMP", "GCMP"],
                "group-cipher": "GCMP",
                "group-mgmt-cipher": "AES-128-CMAC",
                "radius": {
                    "source-address": "192.0.2.9",
                    "server": {
                        "192.0.2.1": {"key": RADIUS_KEY, "port": "1813", "accounting": {}, "disable": {}},
                        "192.0.2.2": {"key": RADIUS_KEY},
                    },
                },
            },
            "station-address": {
                "mode": "deny",
                "accept": {"mac": "00:11:22:33:44:55"},
                "deny": {"mac": ["00:11:22:33:44:66", "00:11:22:33:44:67"]},
            },
        },
        "capabilities": {
            "require-ht": {}, "require-vht": {}, "require-he": {},
            "ht": {
                "40mhz-incapable": {}, "auto-powersave": {}, "channel-set-width": ["ht20", "ht40+"],
                "delayed-block-ack": {}, "dsss-cck-40": {}, "greenfield": {}, "ldpc": {}, "lsig-protection": {},
                "max-amsdu": "7935", "short-gi": "40", "smps": "static", "stbc": {"rx": "12", "tx": {}},
            },
            "vht": {
                "antenna-count": "4", "antenna-pattern-fixed": {}, "beamform": "single-user-beamformee",
                "center-channel-freq": {"freq-1": "42", "freq-2": "58"}, "channel-set-width": "1", "ldpc": {},
                "link-adaptation": "both", "max-mpdu-exp": "7", "max-mpdu": "11454", "short-gi": ["80", "160"],
                "stbc": {"rx": "1234", "tx": {}}, "tx-powersave": {}, "vht-cf": {},
            },
            "he": {
                "antenna-pattern-fixed": {},
                "beamform": {"multi-user-beamformer": {}, "single-user-beamformee": {}},
                "bss-color": "13", "center-channel-freq": {"freq-1": "7", "freq-2": "23"},
                "channel-set-width": "131", "coding-scheme": "2",
            },
        },
    }


FULL_OWN: Dict[str, Any] = {
    "wireless_type": "access-point",
    "mode": "ac",
    "ssid": "T-AP",
    "channel": "36",
    "hw_id": "02:00:00:00:00:00",
    "physical_device": "phy0",
    "country_code": "de",
    "bssid": "00:11:22:33:44:77",
    "disable_broadcast_ssid": True,
    "expunge_failing_stations": True,
    "isolate_stations": True,
    "max_stations": "10",
    "mgmt_frame_protection": "optional",
    "per_client_thread": True,
    "reduce_transmit_power": "3",
    "stationary_ap": True,
    "enable_bf_protection": True,
    "security": {
        "wpa": {
            "configured": True,
            "mode": "wpa2",
            "passphrase": "***",
            "username": "user1",
            "cipher": ["CCMP", "GCMP"],
            "group_cipher": "GCMP",
            "group_mgmt_cipher": "AES-128-CMAC",
            "radius": {
                "configured": True,
                "source_address": "192.0.2.9",
                "servers": [
                    {"server": "192.0.2.1", "key": "***", "port": "1813", "accounting": True, "disable": True},
                    {"server": "192.0.2.2", "key": "***", "port": None, "accounting": False, "disable": False},
                ],
            },
        },
        "wep": {"keys": []},
        "station_address": {
            "mode": "deny",
            "accept_mac": ["00:11:22:33:44:55"],
            "deny_mac": ["00:11:22:33:44:66", "00:11:22:33:44:67"],
        },
    },
    "capabilities": {
        "configured": True, "require_ht": True, "require_vht": True, "require_he": True,
        "ht": {
            "configured": True, "mhz_incapable_40": True, "auto_powersave": True, "delayed_block_ack": True,
            "dsss_cck_40": True, "greenfield": True, "ldpc": True, "lsig_protection": True,
            "channel_set_width": ["ht20", "ht40+"], "max_amsdu": "7935", "short_gi": ["40"], "smps": "static",
            "stbc_rx": "12", "stbc_tx": True,
        },
        "vht": {
            "configured": True, "antenna_pattern_fixed": True, "ldpc": True, "tx_powersave": True, "vht_cf": True,
            "antenna_count": "4", "beamform": ["single-user-beamformee"], "center_channel_freq_1": "42",
            "center_channel_freq_2": "58", "channel_set_width": "1", "link_adaptation": "both",
            "max_mpdu_exp": "7", "max_mpdu": "11454", "short_gi": ["80", "160"], "stbc_rx": "1234", "stbc_tx": True,
        },
        "he": {
            "configured": True, "antenna_pattern_fixed": True,
            "beamform": ["multi-user-beamformer", "single-user-beamformee"], "bss_color": "13",
            "center_channel_freq_1": "7", "center_channel_freq_2": "23", "channel_set_width": "131",
            "coding_scheme": "2",
        },
    },
}

EMPTY_OWN: Dict[str, Any] = {
    "wireless_type": None, "mode": None, "ssid": None, "channel": None, "hw_id": None, "physical_device": None,
    "country_code": None, "bssid": None, "disable_broadcast_ssid": False, "expunge_failing_stations": False,
    "isolate_stations": False, "max_stations": None, "mgmt_frame_protection": None, "per_client_thread": False,
    "reduce_transmit_power": None, "stationary_ap": False, "enable_bf_protection": False,
    "security": {
        "wpa": {
            "configured": False, "mode": None, "passphrase": None, "username": None, "cipher": [],
            "group_cipher": None, "group_mgmt_cipher": None,
            "radius": {"configured": False, "source_address": None, "servers": []},
        },
        "wep": {"keys": []},
        "station_address": {"mode": None, "accept_mac": [], "deny_mac": []},
    },
    "capabilities": {
        "configured": False, "require_ht": False, "require_vht": False, "require_he": False,
        "ht": {
            "configured": False, "mhz_incapable_40": False, "auto_powersave": False, "delayed_block_ack": False,
            "dsss_cck_40": False, "greenfield": False, "ldpc": False, "lsig_protection": False,
            "channel_set_width": [], "max_amsdu": None, "short_gi": [], "smps": None, "stbc_rx": None,
            "stbc_tx": False,
        },
        "vht": {
            "configured": False, "antenna_pattern_fixed": False, "ldpc": False, "tx_powersave": False,
            "vht_cf": False, "antenna_count": None, "beamform": [], "center_channel_freq_1": None,
            "center_channel_freq_2": None, "channel_set_width": None, "link_adaptation": None,
            "max_mpdu_exp": None, "max_mpdu": None, "short_gi": [], "stbc_rx": None, "stbc_tx": False,
        },
        "he": {
            "configured": False, "antenna_pattern_fixed": False, "beamform": [], "bss_color": None,
            "center_channel_freq_1": None, "center_channel_freq_2": None, "channel_set_width": None,
            "coding_scheme": None,
        },
    },
}

# Bare nodes left behind by last-leaf deletes (each commits on both labs).
BARE = {
    "physical-device": "phy0",
    "mirror": {},
    "security": {"wpa": {"radius": {}}, "station-address": {"accept": {}, "deny": {}}},
    "capabilities": {"ht": {"stbc": {}}, "vht": {"center-channel-freq": {}}, "he": {"beamform": {}}},
}


def _tree():
    return {
        "interfaces": {
            "wireless": {
                "wlan1": _full(),
                "wlan2": dict(BARE),
                "wlan3": {"type": "station", "ssid": "T-STA", "security": {"wep": {"key": list(WEP_KEYS)}}},
                "wlan4": {"security": {"wep": {"key": WEP_KEYS[0]}}},
            },
            # A neighbour type the walk must not read.
            "ethernet": {"eth1": {"description": "physical"}},
        },
    }


def _mapper(version):
    return cast(WirelessInterfaceMapper, CommandMapperRegistry.get_mapper("interface_wireless", version))


@pytest.fixture
def commit():
    return {"status": 200, "error": None}


def _client(monkeypatch, commit, version, tree=None, session_error=None):
    executed, refreshes = [], []

    class Service:
        def get_version(self):
            return version

        def get_full_config(self, refresh=False):
            refreshes.append(refresh)
            return tree if tree is not None else {}

        def execute_batch(self, batch):
            if batch.is_empty():
                raise ValueError("Cannot execute empty batch")
            if commit.get("raise"):
                raise commit["raise"]
            executed.append([(item["op"], item["path"]) for item in batch.get_operations()])
            return SimpleNamespace(status=commit["status"], result=None, error=commit["error"])

    async def allow(_request, _feature):
        return None

    def session(_request):
        if session_error:
            raise session_error
        return Service()

    monkeypatch.setattr(f"{MODULE}.require_read_permission", allow)
    monkeypatch.setattr(f"{MODULE}.require_write_permission", allow)
    monkeypatch.setattr(f"{MODULE}.get_session_vyos_service", session)
    from routers.interfaces.wireless import router

    app = FastAPI()
    app.include_router(router)
    return TestClient(app), executed, refreshes


def _batch(client, *ops, interface="wlan1"):
    return client.post(f"{URL}/batch", json={
        "interface": interface,
        "operations": [{"op": op, "value": value} if value is not None else {"op": op} for op, value in ops],
    })


# ==================== GET /config ====================


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_get_config_returns_every_leaf_through_the_response_model(monkeypatch, commit, version):
    client, _, refreshes = _client(monkeypatch, commit, version, _tree())
    response = client.get(f"{URL}/config?refresh=true")
    assert response.status_code == 200
    body = response.json()
    assert body == _mapper(version).parse_config(_tree())
    assert set(body) == {"interfaces", "total"}
    assert body["total"] == 4
    assert [row["name"] for row in body["interfaces"]] == ["wlan1", "wlan2", "wlan3", "wlan4"]
    wlan1 = body["interfaces"][0]
    assert {key: wlan1[key] for key in OWN_KEYS} == FULL_OWN
    assert (wlan1["name"], wlan1["type"]) == ("wlan1", "wireless")
    assert refreshes == [True]


def test_stored_secrets_never_leave_the_backend(monkeypatch, commit):
    client, _, _ = _client(monkeypatch, commit, ROLLING, _tree())
    response = client.get(f"{URL}/config")
    for secret in SECRETS:
        assert secret not in response.text, secret
        assert secret not in repr(_mapper(ROLLING).parse_config(_tree())), secret
    wlan1, wlan2, wlan3, wlan4 = response.json()["interfaces"]
    assert wlan1["security"]["wpa"]["passphrase"] == "***"
    assert [server["key"] for server in wlan1["security"]["wpa"]["radius"]["servers"]] == ["***", "***"]
    # No stored secret: no mask.
    assert wlan2["security"]["wpa"]["passphrase"] is None
    assert wlan2["security"]["wep"] == {"keys": []}
    # One mask per stored WEP key; one value of the multi leaf comes back as a string.
    assert wlan3["security"]["wep"] == {"keys": ["***", "***"]}
    assert wlan4["security"]["wep"] == {"keys": ["***"]}


def test_a_radius_server_without_a_key_has_no_mask():
    tree = {"interfaces": {"wireless": {"wlan1": {"security": {"wpa": {"radius": {"server": {"192.0.2.1": {}}}}}}}}}
    (row,) = _mapper(ROLLING).parse_config(tree)["interfaces"]
    assert row["security"]["wpa"]["radius"]["servers"] == [
        {"server": "192.0.2.1", "key": None, "port": None, "accounting": False, "disable": False},
    ]


def test_bare_containers_are_read_by_key_membership(monkeypatch, commit):
    client, _, _ = _client(monkeypatch, commit, "1.4.3", _tree())
    wlan2 = client.get(f"{URL}/config").json()["interfaces"][1]
    # A bare `mirror {}` still exists; the screen deletes that node by this flag.
    assert wlan2["mirror"] == {"configured": True, "ingress": None, "egress": None}
    security, capabilities = wlan2["security"], wlan2["capabilities"]
    # A bare `radius` keeps `wpa` valid on the device, a bare `ht` lets VHT commit and a
    # bare `he` makes an access point need its channel width. A WPA3 access point
    # commits only with the `capabilities` node.
    assert capabilities["configured"] is True
    assert security["wpa"]["configured"] is True and security["wpa"]["radius"]["configured"] is True
    assert capabilities["ht"]["configured"] is True
    assert capabilities["vht"]["configured"] is True
    assert capabilities["he"]["configured"] is True
    expected = {key: value for key, value in EMPTY_OWN.items()}
    expected["physical_device"] = "phy0"
    expected["security"] = {
        **EMPTY_OWN["security"],
        "wpa": {
            **EMPTY_OWN["security"]["wpa"], "configured": True,
            "radius": {"configured": True, "source_address": None, "servers": []},
        },
    }
    expected["capabilities"] = {
        **EMPTY_OWN["capabilities"],
        "configured": True,
        "ht": {**EMPTY_OWN["capabilities"]["ht"], "configured": True},
        "vht": {**EMPTY_OWN["capabilities"]["vht"], "configured": True},
        "he": {**EMPTY_OWN["capabilities"]["he"], "configured": True},
    }
    assert {key: wlan2[key] for key in OWN_KEYS} == expected


def test_unset_sections_have_the_set_shape():
    (row,) = _mapper(ROLLING).parse_config({"interfaces": {"wireless": {"wlan9": {}}}})["interfaces"]
    assert {key: row[key] for key in OWN_KEYS} == EMPTY_OWN
    assert row["mirror"] == {"configured": False, "ingress": None, "egress": None}


def test_flags_are_bools_and_multi_leaves_are_lists():
    wlan1, wlan2, _wlan3, _wlan4 = _mapper("1.4.3").parse_config(_tree())["interfaces"]
    for key in ("disable", "disable_link_detect", "disable_broadcast_ssid", "expunge_failing_stations",
                "isolate_stations", "per_client_thread", "stationary_ap", "enable_bf_protection"):
        assert wlan1[key] is True and wlan2[key] is False, key
    # `reduce-transmit-power` takes a value on both labs.
    assert wlan1["reduce_transmit_power"] == "3" and wlan2["reduce_transmit_power"] is None
    # One value of a multi: leaf comes back from the device as a string.
    assert wlan1["capabilities"]["ht"]["short_gi"] == ["40"]
    assert wlan1["capabilities"]["vht"]["beamform"] == ["single-user-beamformee"]
    assert wlan1["security"]["station_address"]["accept_mac"] == ["00:11:22:33:44:55"]
    assert wlan1["security"]["wpa"]["cipher"] == ["CCMP", "GCMP"]
    assert wlan1["dhcp_options"]["reject"] == ["192.0.2.9"]


def test_row_keys_are_the_ethernet_interface_level_without_mtu():
    for row in _mapper(ROLLING).parse_config(_tree())["interfaces"]:
        assert set(row) == ROW_KEYS, row["name"]
    assert set(WirelessInterfaceConfig.model_fields) == ROW_KEYS
    assert "mtu" not in WirelessInterfaceConfig.model_fields
    assert not issubclass(WirelessInterfaceConfig, SubInterfaceConfig)
    assert set(SubInterfaceConfig.model_fields) - {"mtu"} == SHARED_KEYS
    assert set(WirelessInterfacesConfigResponse.model_fields) == {"interfaces", "total"}
    # A stray leaf of another level under the interface is not read into the row.
    stray = {"interfaces": {"wireless": {"wlan1": {"mtu": "1400"}}}}
    (row,) = _mapper(ROLLING).parse_config(stray)["interfaces"]
    assert set(row) == ROW_KEYS


def test_shared_sections_use_the_shared_response_models():
    fields = WirelessInterfaceConfig.model_fields
    for key, model in (
        ("mirror", MirrorConfig), ("dhcp_options", DHCPOptionsConfig), ("dhcpv6_options", DHCPv6OptionsConfig),
        ("ip", IPConfig), ("ipv6", IPv6Config),
    ):
        assert fields[key].annotation is model, key


def test_parse_shape_is_the_ethernet_shape_for_shared_leaves():
    """Field-for-field: the screen reuses the ethernet form types."""
    ethernet_mapper = cast(EthernetInterfaceMapper, CommandMapperRegistry.get_mapper("interface_ethernet", ROLLING))
    for name in ("wlan1", "wlan2", "wlan3"):
        config = _tree()["interfaces"]["wireless"][name]
        (own,) = _mapper(ROLLING).parse_config({"interfaces": {"wireless": {name: config}}})["interfaces"]
        (ethernet,) = ethernet_mapper.parse_config({"interfaces": {"ethernet": {name: config}}})["interfaces"]
        for key in SHARED_KEYS:
            assert own[key] == ethernet[key], (name, key)


def _vlan(extra=None):
    """Every leaf a vif, vif-s and vif-c share, in device JSON shape."""
    tree = {key: value for key, value in _full().items() if key in {
        "address", "description", "mac", "vrf", "disable", "disable-link-detect", "redirect", "mirror",
        "dhcp-options", "dhcpv6-options", "ip", "ipv6",
    }}
    return {**tree, "mtu": "1400", **(extra or {})}


def _vlan_tree():
    return {
        "type": "access-point",
        "vif": {"100": _vlan({"egress-qos": "0:1", "ingress-qos": "2:3"}), "10": {}},
        "vif-s": {
            "200": _vlan({"protocol": "802.1q", "vif-c": {"30": _vlan(), "31": {}}}),
            "20": {},
        },
    }


def test_vlans_have_the_ethernet_shape(monkeypatch, commit):
    tree = {"interfaces": {"wireless": {"wlan1": _vlan_tree(), "wlan2": {}}}}
    client, _, _ = _client(monkeypatch, commit, ROLLING, tree)
    wlan1, wlan2 = client.get(f"{URL}/config").json()["interfaces"]
    ethernet_mapper = cast(EthernetInterfaceMapper, CommandMapperRegistry.get_mapper("interface_ethernet", ROLLING))
    (ethernet,) = ethernet_mapper.parse_config({"interfaces": {"ethernet": {"eth1": _vlan_tree()}}})["interfaces"]
    # The response models drop nothing the walk returns.
    assert wlan1["vif"] == ethernet["vif"] and wlan1["vif_s"] == ethernet["vif_s"]
    vif, bare_vif = wlan1["vif"]
    assert (vif["vlan_id"], vif["mtu"], vif["egress_qos"], vif["ingress_qos"]) == ("100", "1400", "0:1", "2:3")
    assert (bare_vif["vlan_id"], bare_vif["mtu"], bare_vif["addresses"]) == ("10", None, [])
    vif_s, bare_vif_s = wlan1["vif_s"]
    assert (vif_s["vlan_id"], vif_s["protocol"]) == ("200", "802.1q")
    assert [(c["vlan_id"], c["mtu"]) for c in vif_s["vif_c"]] == [("30", "1400"), ("31", None)]
    assert (bare_vif_s["vlan_id"], bare_vif_s["protocol"], bare_vif_s["vif_c"]) == ("20", None, [])
    assert wlan2["vif"] == [] and wlan2["vif_s"] == []
    fields = WirelessInterfaceConfig.model_fields
    assert fields["vif"].annotation == List[VIFConfig] and fields["vif_s"].annotation == List[VIFSConfig]


def test_parse_imports_the_ethernet_walk_helpers():
    source = PARSE.read_text()
    for helper in ("config_list", "config_section", "config_value", "parse_dhcp_options", "parse_dhcpv6_options",
                   "parse_ip", "parse_ipv6", "parse_mirror", "parse_vif", "parse_vif_s"):
        assert getattr(wireless_config_parse, helper) is getattr(ethernet_config_parse, helper), helper
    assert "by_vrf" not in source and "by_type" not in source and "by_wireless_type" not in source


@pytest.mark.parametrize(
    "full_config",
    [{}, {"interfaces": {}}, {"interfaces": {"wireless": {}}}, {"interfaces": {"wireless": "x"}}],
)
def test_parse_config_without_interfaces(full_config):
    assert _mapper("1.4.3").parse_config(full_config) == {"interfaces": [], "total": 0}


def test_get_config_goes_through_the_registry_mapper(monkeypatch, commit):
    """A hand walk in the handler would not see this parse."""
    marker = {"interfaces": [{"name": "wlan9", "type": "wireless"}], "total": 1}
    monkeypatch.setattr(WirelessInterfaceMapper, "parse_config", lambda self, full_config: marker)
    client, _, _ = _client(monkeypatch, commit, ROLLING, _tree())
    body = client.get(f"{URL}/config").json()
    assert body["total"] == 1 and [row["name"] for row in body["interfaces"]] == ["wlan9"]


def test_get_config_parse_failure_is_500(monkeypatch, commit):
    def boom(self, full_config):
        raise RuntimeError("boom")

    monkeypatch.setattr(WirelessInterfaceMapper, "parse_config", boom)
    client, _, _ = _client(monkeypatch, commit, ROLLING, _tree())
    response = client.get(f"{URL}/config")
    assert response.status_code == 500
    assert response.json() == {"detail": "Internal server error"}


# ==================== GET /capabilities ====================


@pytest.mark.parametrize("version,v15", [("1.4.3", False), (ROLLING, True)])
def test_capabilities_route_is_the_builder(monkeypatch, commit, version, v15):
    client, _, _ = _client(monkeypatch, commit, version)
    response = client.get(f"{URL}/capabilities")
    assert response.status_code == 200
    body = response.json()
    assert body == WirelessInterfaceBatchBuilder(version).get_capabilities()
    assert {key: value["supported"] for key, value in body["features"].items()} == {
        "address_ipv6_network": v15,
        "country_code": not v15,
        "bssid": v15,
        "wpa_username": v15,
        "dhcpv6_no_request_dns": v15,
        "dhcpv6_no_request_domain_name": v15,
        "ipv6_interface_identifier": v15,
    }
    assert "version_info" not in body


# ==================== POST /batch ====================


def test_batch_splits_values_onto_builder_paths(monkeypatch, commit):
    client, executed, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(
        client,
        ("set_interface_physical_device", "phy0"),
        ("set_interface_type", "access-point"),
        ("set_interface_ssid", "office: guests"),
        ("set_interface_mac", "02:00:00:aa:bb:cc"),
        ("set_country_code", "de"),
        ("set_reduce_transmit_power", "3"),
        ("set_isolate_stations", None),
        ("set_interface_description", "uplink: primary"),
        ("set_interface_address", "2001:db8::1/64"),
        ("delete_interface_address", "dhcp"),
        ("set_mirror_ingress", "eth1"),
        ("delete_mirror", None),
        ("set_dhcpv6_options_pd_interface_sla_id", "0:eth1:2"),
        ("set_security_wpa_passphrase", "a:b:c d"),
        ("set_security_wpa_cipher", "CCMP"),
        ("delete_security_wpa_cipher", "TKIP"),
        ("delete_security_wpa_cipher_all", None),
        ("set_security_wpa_radius_server", "192.0.2.1"),
        ("set_security_wpa_radius_server_key", "192.0.2.1:k:e:y"),
        ("set_security_wpa_radius_server_port", "192.0.2.1:1813"),
        ("delete_security_wpa_radius_server_port", "192.0.2.1"),
        ("set_security_wpa_radius_server_accounting", "192.0.2.1"),
        ("delete_security_wpa_radius_server", "192.0.2.1"),
        ("delete_security_wpa_radius", None),
        ("delete_security_wep_key_all", None),
        ("set_security_wep_key", "0123456789"),
        ("set_security_station_accept_mac", "00:11:22:33:44:55"),
        ("delete_security_station_deny_mac", "00:11:22:33:44:66"),
        ("delete_security_station_accept", None),
        ("set_capabilities", None),
        ("set_cap_ht", None),
        ("set_cap_ht_channel_set_width", "ht40+"),
        ("set_cap_ht_stbc_rx", "12"),
        ("delete_cap_ht_stbc", None),
        ("set_cap_vht_center_channel_freq_1", "42"),
        ("set_cap_he_beamform", "multi-user-beamformer"),
        ("delete_cap_he_beamform", "single-user-beamformee"),
        ("delete_cap_he_beamform_all", None),
        ("delete_cap_he", None),
        ("delete_capabilities", None),
        ("delete_security", None),
        ("set_vif", "100"),
        ("set_vif_address", "100:2001:db8::1/64"),
        ("set_vif_egress_qos", "100:0:1 1:6"),
        ("set_vif_s_protocol", "200:802.1q"),
        ("set_vif_c_mtu", "200:30:1400"),
        ("set_vif_c_mac", "200:30:02:00:00:aa:bb:dd"),
        ("set_vif_c_dhcpv6_options_pd_interface_address", "200:30:0:eth1:1"),
        ("delete_vif_c_mirror", "200:30"),
        ("delete_vif_s_ipv6_address", "200"),
        ("delete_vif_c", "200:30"),
    )
    assert response.status_code == 200
    assert response.json() == {"success": True, "data": None, "error": None}
    wpa = BASE + ["security", "wpa"]
    server = wpa + ["radius", "server", "192.0.2.1"]
    station = BASE + ["security", "station-address"]
    caps = BASE + ["capabilities"]
    vif_c = BASE + ["vif-s", "200", "vif-c", "30"]
    assert executed == [[
        ("set", BASE + ["physical-device", "phy0"]),
        ("set", BASE + ["type", "access-point"]),
        ("set", BASE + ["ssid", "office: guests"]),
        ("set", BASE + ["mac", "02:00:00:aa:bb:cc"]),
        ("set", BASE + ["country-code", "de"]),
        ("set", BASE + ["reduce-transmit-power", "3"]),
        ("set", BASE + ["isolate-stations"]),
        ("set", BASE + ["description", "uplink: primary"]),
        ("set", BASE + ["address", "2001:db8::1/64"]),
        ("delete", BASE + ["address", "dhcp"]),
        ("set", BASE + ["mirror", "ingress", "eth1"]),
        ("delete", BASE + ["mirror"]),
        ("set", BASE + ["dhcpv6-options", "pd", "0", "interface", "eth1", "sla-id", "2"]),
        ("set", wpa + ["passphrase", "a:b:c d"]),
        ("set", wpa + ["cipher", "CCMP"]),
        ("delete", wpa + ["cipher", "TKIP"]),
        ("delete", wpa + ["cipher"]),
        ("set", server),
        ("set", server + ["key", "k:e:y"]),
        ("set", server + ["port", "1813"]),
        ("delete", server + ["port"]),
        ("set", server + ["accounting"]),
        ("delete", server),
        ("delete", wpa + ["radius"]),
        ("delete", BASE + ["security", "wep", "key"]),
        ("set", BASE + ["security", "wep", "key", "0123456789"]),
        ("set", station + ["accept", "mac", "00:11:22:33:44:55"]),
        ("delete", station + ["deny", "mac", "00:11:22:33:44:66"]),
        ("delete", station + ["accept"]),
        ("set", caps),
        ("set", caps + ["ht"]),
        ("set", caps + ["ht", "channel-set-width", "ht40+"]),
        ("set", caps + ["ht", "stbc", "rx", "12"]),
        ("delete", caps + ["ht", "stbc"]),
        ("set", caps + ["vht", "center-channel-freq", "freq-1", "42"]),
        ("set", caps + ["he", "beamform", "multi-user-beamformer"]),
        ("delete", caps + ["he", "beamform", "single-user-beamformee"]),
        ("delete", caps + ["he", "beamform"]),
        ("delete", caps + ["he"]),
        ("delete", caps),
        ("delete", BASE + ["security"]),
        ("set", BASE + ["vif", "100"]),
        ("set", BASE + ["vif", "100", "address", "2001:db8::1/64"]),
        ("set", BASE + ["vif", "100", "egress-qos", "0:1 1:6"]),
        ("set", BASE + ["vif-s", "200", "protocol", "802.1q"]),
        ("set", vif_c + ["mtu", "1400"]),
        ("set", vif_c + ["mac", "02:00:00:aa:bb:dd"]),
        ("set", vif_c + ["dhcpv6-options", "pd", "0", "interface", "eth1", "address", "1"]),
        ("delete", vif_c + ["mirror"]),
        ("delete", BASE + ["vif-s", "200", "ipv6", "address"]),
        ("delete", vif_c),
    ]]


@pytest.mark.parametrize(
    "op,value,detail",
    [
        ("set_interface_ssid", None, "Operation 'set_interface_ssid' requires a value"),
        ("set_interface_ssid", "", "Operation 'set_interface_ssid' requires a value"),
        ("set_reduce_transmit_power", None, "Operation 'set_reduce_transmit_power' requires a value"),
        ("set_security_wpa_passphrase", "", "Operation 'set_security_wpa_passphrase' requires a value"),
        ("set_security_wep_key", None, "Operation 'set_security_wep_key' requires a value"),
        ("delete_security_wpa_cipher", None, "Operation 'delete_security_wpa_cipher' requires a value"),
        ("delete_security_wpa_radius_server", "", "Operation 'delete_security_wpa_radius_server' requires a value"),
        ("set_security_wpa_radius_server_key", "192.0.2.1",
         "Operation 'set_security_wpa_radius_server_key' requires value in 'param1:param2' format"),
        ("set_security_wpa_radius_server_key", "192.0.2.1:",
         "Operation 'set_security_wpa_radius_server_key' requires value in 'param1:param2' format"),
        ("set_security_wpa_radius_server_port", ":1813",
         "Operation 'set_security_wpa_radius_server_port' requires value in 'param1:param2' format"),
        ("set_cap_he_beamform", None, "Operation 'set_cap_he_beamform' requires a value"),
        ("set_cap_he_beamform", "multi-user-beamformee",
         "capabilities he beamform must be one of: multi-user-beamformer, single-user-beamformee, single-user-beamformer"),
        ("set_nope", "1", "Unknown operation: set_nope"),
        # Leaves the wireless tree does not have at the interface level on either lab.
        ("set_interface_mtu", "1400", "Unknown operation: set_interface_mtu"),
        ("delete_interface_mtu", None, "Unknown operation: delete_interface_mtu"),
        ("set_interface", None, "Unknown operation: set_interface"),
        ("delete_vif", "", "Operation 'delete_vif' requires a value"),
        ("set_vif_mtu", ":1400", "Operation 'set_vif_mtu' requires value in 'param1:param2' format"),
        ("set_vif_c_mtu", "200:1400", "Operation 'set_vif_c_mtu' requires value in 'param1:param2:param3' format"),
        # Ops the beta builder had under other names.
        ("delete_ipv6_address_eui64_all", None, "Unknown operation: delete_ipv6_address_eui64_all"),
        ("delete_security_station_accept_all", None, "Unknown operation: delete_security_station_accept_all"),
        ("delete_security_station_deny_all", None, "Unknown operation: delete_security_station_deny_all"),
        # A RADIUS server commits only with its key; the stored WEP keys are masked.
        ("delete_security_wpa_radius_server_key", "192.0.2.1", "Unknown operation: delete_security_wpa_radius_server_key"),
        ("delete_security_wep_key", "0123456789", "Unknown operation: delete_security_wep_key"),
        ("_mapper", None, "Invalid operation: _mapper"),
        ("_versioned_path", "x", "Invalid operation: _versioned_path"),
        ("get_capabilities", None, "Invalid operation: get_capabilities"),
    ],
)
def test_batch_rejects_bad_ops_without_commit(monkeypatch, commit, op, value, detail):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = _batch(client, ("set_interface_description", "uplink"), (op, value))
    assert response.status_code == 400
    assert response.json()["detail"] == detail
    assert executed == []


@pytest.mark.parametrize(
    "op,value,node",
    [
        ("set_bssid", "00:11:22:33:44:77", "bssid"),
        ("delete_bssid", None, "bssid"),
        ("set_security_wpa_username", "user1", "security wpa username"),
        ("delete_security_wpa_username", None, "security wpa username"),
        ("set_dhcpv6_options_no_request_dns", None, "dhcpv6-options no-request-dns"),
        ("delete_dhcpv6_options_no_request_dns", None, "dhcpv6-options no-request-dns"),
        ("set_dhcpv6_options_no_request_domain_name", None, "dhcpv6-options no-request-domain-name"),
        ("delete_dhcpv6_options_no_request_domain_name", None, "dhcpv6-options no-request-domain-name"),
        ("set_ipv6_address_interface_identifier", "::1:2", "ipv6 address interface-identifier"),
        ("delete_ipv6_address_interface_identifier", None, "ipv6 address interface-identifier"),
        ("set_vif_dhcpv6_options_no_request_dns", "100", "dhcpv6-options no-request-dns"),
        ("set_vif_s_dhcpv6_options_no_request_domain_name", "200", "dhcpv6-options no-request-domain-name"),
        ("set_vif_c_ipv6_address_interface_identifier", "200:30:::1:2", "ipv6 address interface-identifier"),
        ("delete_vif_c_ipv6_address_interface_identifier", "200:30", "ipv6 address interface-identifier"),
    ],
)
def test_v15_only_ops_are_400_on_14_without_commit(monkeypatch, commit, op, value, node):
    client, executed, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client, ("set_interface_description", "uplink"), (op, value))
    assert response.status_code == 400
    assert response.json()["detail"] == f"wireless {node} is not supported on this device"
    assert executed == []


@pytest.mark.parametrize("op,value", [("set_country_code", "de"), ("delete_country_code", None)])
def test_v14_only_ops_are_400_on_rolling_without_commit(monkeypatch, commit, op, value):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = _batch(client, ("set_interface_description", "uplink"), (op, value))
    assert response.status_code == 400
    assert response.json()["detail"] == "wireless country-code is not supported on this device"
    assert executed == []


def test_v15_only_ops_commit_on_rolling(monkeypatch, commit):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = _batch(
        client,
        ("set_bssid", "00:11:22:33:44:77"),
        ("delete_bssid", None),
        ("set_security_wpa_username", "user:1"),
        ("delete_security_wpa_username", None),
        ("set_dhcpv6_options_no_request_dns", None),
        ("delete_dhcpv6_options_no_request_domain_name", None),
        ("set_ipv6_address_interface_identifier", "::1:2"),
        ("delete_ipv6_address_interface_identifier", None),
        ("set_vif_dhcpv6_options_no_request_dns", "100"),
        ("set_vif_c_ipv6_address_interface_identifier", "200:30:::1:2"),
    )
    assert response.status_code == 200
    assert executed == [[
        ("set", BASE + ["bssid", "00:11:22:33:44:77"]),
        ("delete", BASE + ["bssid"]),
        ("set", BASE + ["security", "wpa", "username", "user:1"]),
        ("delete", BASE + ["security", "wpa", "username"]),
        ("set", BASE + ["dhcpv6-options", "no-request-dns"]),
        ("delete", BASE + ["dhcpv6-options", "no-request-domain-name"]),
        ("set", BASE + ["ipv6", "address", "interface-identifier", "::1:2"]),
        ("delete", BASE + ["ipv6", "address", "interface-identifier"]),
        ("set", BASE + ["vif", "100", "dhcpv6-options", "no-request-dns"]),
        ("set", BASE + ["vif-s", "200", "vif-c", "30", "ipv6", "address", "interface-identifier", "::1:2"]),
    ]]


def test_failed_commit_is_success_false(monkeypatch, commit):
    commit.update(status=400, error="SSID must be configured unless type is set to \"monitor\"!")
    client, _, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client, ("set_interface_type", "station"))
    assert response.status_code == 200
    assert response.json() == {
        "success": False, "data": None, "error": "SSID must be configured unless type is set to \"monitor\"!",
    }


def test_empty_batch_stays_500(monkeypatch, commit):
    client, executed, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client)
    assert response.status_code == 500
    assert response.json() == {"detail": "Internal server error"}
    assert executed == []


def test_commit_exception_is_500(monkeypatch, commit):
    commit.update({"raise": RuntimeError("device unreachable")})
    client, _, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client, ("set_interface_description", "uplink"))
    assert response.status_code == 500
    assert response.json()["detail"] == "Internal server error"


@pytest.mark.parametrize(
    "method,path,body",
    [
        ("get", f"{URL}/capabilities", None),
        ("get", f"{URL}/config", None),
        ("post", f"{URL}/batch", {"interface": "wlan1", "operations": [{"op": "delete_interface"}]}),
    ],
)
def test_no_session_400_passes_through(monkeypatch, commit, method, path, body):
    error = HTTPException(status_code=400, detail="No active VyOS session")
    client, executed, _ = _client(monkeypatch, commit, "1.4.3", session_error=error)
    response = client.request(method.upper(), path, json=body)
    assert response.status_code == 400
    assert response.json()["detail"] == "No active VyOS session"
    assert executed == []


def test_router_builds_no_paths_and_has_no_op_ladder():
    source = ROUTER.read_text()
    tree = ast.parse(source)
    for node in ast.walk(tree):
        if isinstance(node, ast.AsyncFunctionDef):
            for inner in ast.walk(node):
                assert not isinstance(inner, (ast.Import, ast.ImportFrom)), node.name
        if isinstance(node, ast.Try):
            caught = [ast.unparse(handler.type) if handler.type else "" for handler in node.handlers]
            assert caught[0] == "HTTPException", caught
    assert "op_type ==" not in source
    assert "full_config.get(" not in source
    assert "wireless_versions" not in source
    assert "parse_interfaces_of_type" not in source
    assert "| Operation |" not in source
    assert 'CommandMapperRegistry.get_mapper("interface_wireless"' in source
    assert "WirelessInterfacesConfigResponse(**mapper.parse_config(full_config))" in source
    assert "name_pattern=WIRELESS_NAME_PATTERN" in source
    assert "WirelessInterfaceBatchBuilder(version=service.get_version())" in source
    assert "FeatureGroup.WIRELESS" in source
    assert "await run_in_threadpool(service.get_full_config, refresh)" in source


def test_name_pattern_is_the_lab_tag_regex_defined_once():
    assert WIRELESS_NAME_PATTERN == r"wlan[0-9]+"
    assert WIRELESS_NAME_PATTERN is mapper_module.WIRELESS_NAME_PATTERN
    assert re.fullmatch(WIRELESS_NAME_PATTERN, "wlan0")
    assert "wlan[" not in ROUTER.read_text()
    assert MAPPER.read_text().count('r"wlan[0-9]+"') == 1


@pytest.mark.parametrize(
    "name",
    ["", " ", "wlan1a", "eth0", "wlan1\n", "wlan", "wlanX", "wlan1.100", "WLAN1", "wlan1;x", " wlan1"],
)
def test_batch_rejects_a_name_the_lab_regex_refuses(monkeypatch, commit, name):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = _batch(client, ("delete_interface", None), interface=name)
    assert response.status_code == 400
    assert response.json()["detail"] == "Invalid interface name"
    assert executed == []


@pytest.mark.parametrize("name", ["wlan0", "wlan1", "wlan98", "wlan00"])
def test_batch_accepts_every_lab_name_form(monkeypatch, commit, name):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = _batch(client, ("delete_interface", None), interface=name)
    assert response.status_code == 200
    assert executed == [[("delete", ["interfaces", "wireless", name])]]
