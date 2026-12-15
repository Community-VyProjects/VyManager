"""Config walk for ``interfaces pseudo-ethernet``.

Returns plain dicts; the router builds its response models from them. The
leaves pseudo-ethernet shares with ethernet (on the interface and on every
vif, vif-s and vif-c) come from the ethernet walk, so both types return the
same per-level shape: every section always present, empty lists, ``None``
values and ``False`` flags when unset.
"""

from typing import TYPE_CHECKING, Any, Dict

from .ethernet_config_parse import config_section, config_value, parse_common, parse_vif, parse_vif_s

if TYPE_CHECKING:
    from .pseudo_ethernet import PseudoEthernetInterfaceMapper


def _interface(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "name": name,
        "type": "pseudo-ethernet",
        **parse_common(config),
        "source_interface": config_value(config, "source-interface"),
        "mode": config_value(config, "mode"),
        "anycast_gateway": "anycast-gateway" in config,
        "vif": [
            parse_vif(vlan_id, vif if isinstance(vif, dict) else {})
            for vlan_id, vif in config_section(config, "vif").items()
        ],
        "vif_s": [
            parse_vif_s(vlan_id, vif_s if isinstance(vif_s, dict) else {})
            for vlan_id, vif_s in config_section(config, "vif-s").items()
        ],
    }


def parse_config(_mapper: "PseudoEthernetInterfaceMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Every pseudo-ethernet interface with its sub-interfaces."""
    raw = config_section(config_section(full_config, "interfaces"), "pseudo-ethernet")
    interfaces = [
        _interface(name, config if isinstance(config, dict) else {})
        for name, config in raw.items()
    ]
    return {"interfaces": interfaces, "total": len(interfaces)}
