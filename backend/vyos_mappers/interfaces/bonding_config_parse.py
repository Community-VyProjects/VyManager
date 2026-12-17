"""Config walk for ``interfaces bonding``.

Returns plain dicts; the router builds its response models from them. The
common leaves bonding shares with ethernet (on the interface and on every vif,
vif-s and vif-c) and ``eapol`` (``parse_eapol``) come from the ethernet walk;
``evpn uplink`` is read here. Both types return the same per-level shape:
every section always present, empty lists, ``None`` values and ``False``
flags when unset. The stored ``eapol passphrase`` comes back as ``***``,
never the value.
"""

from typing import TYPE_CHECKING, Any, Dict

from .ethernet_config_parse import (
    config_list,
    config_section,
    config_value,
    parse_common,
    parse_eapol,
    parse_vif,
    parse_vif_s,
)

if TYPE_CHECKING:
    from .bonding import BondingInterfaceMapper


def _interface(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    member = config_section(config, "member")
    arp_monitor = config_section(config, "arp-monitor")
    evpn = config_section(config, "evpn")
    return {
        "name": name,
        "type": "bonding",
        **parse_common(config),
        "mode": config_value(config, "mode"),
        "hash_policy": config_value(config, "hash-policy"),
        "lacp_rate": config_value(config, "lacp-rate"),
        "min_links": config_value(config, "min-links"),
        "mii_mon_interval": config_value(config, "mii-mon-interval"),
        "primary": config_value(config, "primary"),
        "system_mac": config_value(config, "system-mac"),
        "members": config_list(member.get("interface")),
        "arp_monitor": {
            "interval": config_value(arp_monitor, "interval"),
            "targets": config_list(arp_monitor.get("target")),
        },
        "evpn": {
            "es_df_pref": config_value(evpn, "es-df-pref"),
            "es_id": config_value(evpn, "es-id"),
            "es_sys_mac": config_value(evpn, "es-sys-mac"),
            "uplink": "uplink" in evpn,
        },
        "eapol": parse_eapol(config),
        "vif": [
            parse_vif(vlan_id, vif if isinstance(vif, dict) else {})
            for vlan_id, vif in config_section(config, "vif").items()
        ],
        "vif_s": [
            parse_vif_s(vlan_id, vif_s if isinstance(vif_s, dict) else {})
            for vlan_id, vif_s in config_section(config, "vif-s").items()
        ],
    }


def parse_config(_mapper: "BondingInterfaceMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Every bonding interface with its sub-interfaces."""
    raw = config_section(config_section(full_config, "interfaces"), "bonding")
    interfaces = [
        _interface(name, config if isinstance(config, dict) else {})
        for name, config in raw.items()
    ]
    return {"interfaces": interfaces, "total": len(interfaces)}
