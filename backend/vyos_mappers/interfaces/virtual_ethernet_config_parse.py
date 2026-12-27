"""Config walk for ``interfaces virtual-ethernet``.

Returns plain dicts; the router builds its response models from them. The
interface itself holds only its own small leaf set (no mac, mirror, redirect,
ip or ipv6), so it returns no key for those. Its DHCP sections and every vif,
vif-s and vif-c come from the ethernet walk, so they have the ethernet shape:
every section always present, empty lists, ``None`` values and ``False`` flags
when unset.
"""

from typing import TYPE_CHECKING, Any, Dict

from .ethernet_config_parse import (
    config_list,
    config_section,
    config_value,
    parse_dhcp_options,
    parse_dhcpv6_options,
    parse_vif,
    parse_vif_s,
)

if TYPE_CHECKING:
    from .virtual_ethernet import VirtualEthernetInterfaceMapper


def _interface(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "name": name,
        "type": "virtual-ethernet",
        "addresses": config_list(config.get("address")),
        "description": config_value(config, "description"),
        "mtu": config_value(config, "mtu"),
        "vrf": config_value(config, "vrf"),
        "disable": "disable" in config,
        "dhcp_options": parse_dhcp_options(config),
        "dhcpv6_options": parse_dhcpv6_options(config),
        "peer_name": config_value(config, "peer-name"),
        # VyOS 1.5 only; absent on 1.4.
        "netns": config_value(config, "netns"),
        "vif": [
            parse_vif(vlan_id, vif if isinstance(vif, dict) else {})
            for vlan_id, vif in config_section(config, "vif").items()
        ],
        "vif_s": [
            parse_vif_s(vlan_id, vif_s if isinstance(vif_s, dict) else {})
            for vlan_id, vif_s in config_section(config, "vif-s").items()
        ],
    }


def parse_config(_mapper: "VirtualEthernetInterfaceMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Every virtual-ethernet interface with its sub-interfaces, plus the configured network namespace names.

    ``netns`` on a virtual-ethernet interface is ``allowed: listNodes netns
    name``, so the screen picks from ``netns_names``. 1.4 has no ``netns``
    tree; the list is then empty.
    """
    raw = config_section(config_section(full_config, "interfaces"), "virtual-ethernet")
    interfaces = [
        _interface(name, config if isinstance(config, dict) else {})
        for name, config in raw.items()
    ]
    netns_names = sorted(config_section(config_section(full_config, "netns"), "name"))
    return {"interfaces": interfaces, "total": len(interfaces), "netns_names": netns_names}
