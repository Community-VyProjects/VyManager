"""Config walk for ``interfaces wireless``.

Returns plain dicts in the shape the wireless client type declares; the router
builds its response models from them. Every leaf wireless shares with ethernet
(on the interface and on every vif, vif-s and vif-c) comes from the ethernet
walk, so it has the ethernet shape. Every section is always present (empty
lists, ``None`` values and ``False`` flags when unset). ``configured`` (key
membership) is carried only where the bare node changes what the device
accepts: ``security wpa`` and its ``radius`` (a bare ``radius`` satisfies the
passphrase-or-RADIUS rule), ``capabilities`` (a WPA3 access point commits only
with the node), ``capabilities ht`` (VHT needs the node), ``vht`` and ``he``
(an access point with the ``he`` node needs its channel width). The interface
has no ``mtu`` key (its tree has no ``mtu``). The stored WPA passphrase,
RADIUS keys and WEP keys never leave the backend.
"""

from typing import TYPE_CHECKING, Any, Dict, List

from ..masked_secret import MASKED_SECRET, mask_secret
from .ethernet_config_parse import (
    config_list,
    config_section,
    config_value,
    parse_dhcp_options,
    parse_dhcpv6_options,
    parse_ip,
    parse_ipv6,
    parse_mirror,
    parse_vif,
    parse_vif_s,
)

if TYPE_CHECKING:
    from .wireless import WirelessInterfaceMapper

HT_FLAGS = (
    "40mhz-incapable", "auto-powersave", "delayed-block-ack", "dsss-cck-40", "greenfield", "ldpc", "lsig-protection",
)
VHT_FLAGS = ("antenna-pattern-fixed", "ldpc", "tx-powersave", "vht-cf")


def _key(name: str) -> str:
    """``40mhz-incapable`` is ``mhz_incapable_40``: a field name cannot start with a digit."""
    if name == "40mhz-incapable":
        return "mhz_incapable_40"
    return name.replace("-", "_")


def _stbc(section: Dict[str, Any]) -> Dict[str, Any]:
    stbc = config_section(section, "stbc")
    return {"stbc_rx": config_value(stbc, "rx"), "stbc_tx": "tx" in stbc}


def _center_channel_freq(section: Dict[str, Any]) -> Dict[str, Any]:
    freq = config_section(section, "center-channel-freq")
    return {
        "center_channel_freq_1": config_value(freq, "freq-1"),
        "center_channel_freq_2": config_value(freq, "freq-2"),
    }


def _radius_servers(radius: Dict[str, Any]) -> List[Dict[str, Any]]:
    servers = []
    for address, raw in config_section(radius, "server").items():
        server = raw if isinstance(raw, dict) else {}
        servers.append({
            "server": str(address),
            "key": mask_secret(server.get("key")),
            "port": config_value(server, "port"),
            "accounting": "accounting" in server,
            "disable": "disable" in server,
        })
    return servers


def _parse_security(config: Dict[str, Any]) -> Dict[str, Any]:
    security = config_section(config, "security")
    wpa = config_section(security, "wpa")
    radius = config_section(wpa, "radius")
    wep = config_section(security, "wep")
    station = config_section(security, "station-address")
    return {
        "wpa": {
            "configured": "wpa" in security,
            "mode": config_value(wpa, "mode"),
            "passphrase": mask_secret(wpa.get("passphrase")),
            "username": config_value(wpa, "username"),
            "cipher": config_list(wpa.get("cipher")),
            "group_cipher": config_value(wpa, "group-cipher"),
            "group_mgmt_cipher": config_value(wpa, "group-mgmt-cipher"),
            "radius": {
                "configured": "radius" in wpa,
                "source_address": config_value(radius, "source-address"),
                "servers": _radius_servers(radius),
            },
        },
        "wep": {"keys": [MASKED_SECRET for _ in config_list(wep.get("key"))]},
        "station_address": {
            "mode": config_value(station, "mode"),
            "accept_mac": config_list(config_section(station, "accept").get("mac")),
            "deny_mac": config_list(config_section(station, "deny").get("mac")),
        },
    }


def _parse_capabilities(config: Dict[str, Any]) -> Dict[str, Any]:
    capabilities = config_section(config, "capabilities")
    ht = config_section(capabilities, "ht")
    vht = config_section(capabilities, "vht")
    he = config_section(capabilities, "he")
    return {
        "configured": "capabilities" in config,
        "require_ht": "require-ht" in capabilities,
        "require_vht": "require-vht" in capabilities,
        "require_he": "require-he" in capabilities,
        "ht": {
            "configured": "ht" in capabilities,
            **{_key(flag): flag in ht for flag in HT_FLAGS},
            "channel_set_width": config_list(ht.get("channel-set-width")),
            "max_amsdu": config_value(ht, "max-amsdu"),
            "short_gi": config_list(ht.get("short-gi")),
            "smps": config_value(ht, "smps"),
            **_stbc(ht),
        },
        "vht": {
            "configured": "vht" in capabilities,
            **{_key(flag): flag in vht for flag in VHT_FLAGS},
            "antenna_count": config_value(vht, "antenna-count"),
            "beamform": config_list(vht.get("beamform")),
            **_center_channel_freq(vht),
            "channel_set_width": config_value(vht, "channel-set-width"),
            "link_adaptation": config_value(vht, "link-adaptation"),
            "max_mpdu_exp": config_value(vht, "max-mpdu-exp"),
            "max_mpdu": config_value(vht, "max-mpdu"),
            "short_gi": config_list(vht.get("short-gi")),
            **_stbc(vht),
        },
        "he": {
            "configured": "he" in capabilities,
            "antenna_pattern_fixed": "antenna-pattern-fixed" in he,
            # The valueless children of ``beamform`` that are set.
            "beamform": list(config_section(he, "beamform")),
            "bss_color": config_value(he, "bss-color"),
            **_center_channel_freq(he),
            "channel_set_width": config_value(he, "channel-set-width"),
            "coding_scheme": config_value(he, "coding-scheme"),
        },
    }


def _interface(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "name": name,
        "type": "wireless",
        "addresses": config_list(config.get("address")),
        "description": config_value(config, "description"),
        "mac": config_value(config, "mac"),
        "vrf": config_value(config, "vrf"),
        "disable": "disable" in config,
        "disable_link_detect": "disable-link-detect" in config,
        "redirect": config_value(config, "redirect"),
        "mirror": parse_mirror(config),
        "dhcp_options": parse_dhcp_options(config),
        "dhcpv6_options": parse_dhcpv6_options(config),
        "ip": parse_ip(config),
        "ipv6": parse_ipv6(config),
        "wireless_type": config_value(config, "type"),
        "mode": config_value(config, "mode"),
        "ssid": config_value(config, "ssid"),
        "channel": config_value(config, "channel"),
        "hw_id": config_value(config, "hw-id"),
        "physical_device": config_value(config, "physical-device"),
        "country_code": config_value(config, "country-code"),
        "bssid": config_value(config, "bssid"),
        "disable_broadcast_ssid": "disable-broadcast-ssid" in config,
        "expunge_failing_stations": "expunge-failing-stations" in config,
        "isolate_stations": "isolate-stations" in config,
        "max_stations": config_value(config, "max-stations"),
        "mgmt_frame_protection": config_value(config, "mgmt-frame-protection"),
        "per_client_thread": "per-client-thread" in config,
        "reduce_transmit_power": config_value(config, "reduce-transmit-power"),
        "stationary_ap": "stationary-ap" in config,
        "enable_bf_protection": "enable-bf-protection" in config,
        "security": _parse_security(config),
        "capabilities": _parse_capabilities(config),
        "vif": [
            parse_vif(vlan_id, vif if isinstance(vif, dict) else {})
            for vlan_id, vif in config_section(config, "vif").items()
        ],
        "vif_s": [
            parse_vif_s(vlan_id, vif_s if isinstance(vif_s, dict) else {})
            for vlan_id, vif_s in config_section(config, "vif-s").items()
        ],
    }


def parse_config(_mapper: "WirelessInterfaceMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Every wireless interface with its sub-interfaces."""
    raw = config_section(config_section(full_config, "interfaces"), "wireless")
    interfaces = [
        _interface(name, config if isinstance(config, dict) else {})
        for name, config in raw.items()
    ]
    return {"interfaces": interfaces, "total": len(interfaces)}
