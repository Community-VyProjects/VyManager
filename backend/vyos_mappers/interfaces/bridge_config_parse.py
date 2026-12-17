"""Config walk for ``interfaces bridge``.

Returns plain dicts; the router builds its response models from them. The
common leaves bridge shares with ethernet (on the interface and on every vif)
come from the ethernet walk, so they have the same per-level shape: every
section always present, empty lists, ``None`` values and ``False`` flags when
unset. ``igmp`` is always present; ``members`` holds one entry per ``member
interface <name>`` tag. The 1.5-only member flags read ``False`` on 1.4, where
the device never holds them.
"""

from typing import TYPE_CHECKING, Any, Dict, List

from .ethernet_config_parse import (
    config_list,
    config_section,
    config_value,
    parse_common,
    parse_vif,
)

if TYPE_CHECKING:
    from .bridge import BridgeInterfaceMapper


def _members(config: Dict[str, Any]) -> List[Dict[str, Any]]:
    ports = config_section(config_section(config, "member"), "interface")
    out = []
    for name, port in ports.items():
        port = port if isinstance(port, dict) else {}
        out.append({
            "name": str(name),
            "cost": config_value(port, "cost"),
            "priority": config_value(port, "priority"),
            "native_vlan": config_value(port, "native-vlan"),
            "allowed_vlan": config_list(port.get("allowed-vlan")),
            "isolated": "isolated" in port,
            "bpdu_guard": "bpdu-guard" in port,
            "root_guard": "root-guard" in port,
            "disable_learning": "disable-learning" in port,
        })
    return out


def _interface(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    igmp = config_section(config, "igmp")
    return {
        "name": name,
        "type": "bridge",
        **parse_common(config),
        "aging": config_value(config, "aging"),
        "forwarding_delay": config_value(config, "forwarding-delay"),
        "hello_time": config_value(config, "hello-time"),
        "max_age": config_value(config, "max-age"),
        "priority": config_value(config, "priority"),
        "protocol": config_value(config, "protocol"),
        "stp": "stp" in config,
        "enable_vlan": "enable-vlan" in config,
        "igmp": {"snooping": "snooping" in igmp, "querier": "querier" in igmp},
        "members": _members(config),
        "vif": [
            parse_vif(vlan_id, vif if isinstance(vif, dict) else {})
            for vlan_id, vif in config_section(config, "vif").items()
        ],
    }


def parse_config(_mapper: "BridgeInterfaceMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Every bridge interface with its members and vif sub-interfaces."""
    raw = config_section(config_section(full_config, "interfaces"), "bridge")
    interfaces = [
        _interface(name, config if isinstance(config, dict) else {})
        for name, config in raw.items()
    ]
    return {"interfaces": interfaces, "total": len(interfaces)}
