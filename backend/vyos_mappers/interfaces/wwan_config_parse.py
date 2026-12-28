"""Config walk for ``interfaces wwan``.

Returns plain dicts; the router builds its response models from them. Every
leaf wwan shares with the ethernet interface level comes from the ethernet
walk, so it has the ethernet shape: every section always present, empty
lists, ``None`` values and ``False`` flags when unset. There is no ``mac``
key (the tree has no ``mac``) and no sub-interface list. The stored
``authentication password`` never leaves the backend.
"""

from typing import TYPE_CHECKING, Any, Dict, Optional

from ..masked_secret import MASKED_SECRET
from .ethernet_config_parse import (
    config_list,
    config_section,
    config_value,
    parse_dhcp_options,
    parse_dhcpv6_options,
    parse_ip,
    parse_ipv6,
    parse_mirror,
)

if TYPE_CHECKING:
    from .wwan import WwanInterfaceMapper


def _parse_authentication(config: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Username and a masked password; the stored password never leaves the backend."""
    auth = config_section(config, "authentication")
    if not auth:
        return None
    return {
        "username": config_value(auth, "username"),
        "password": MASKED_SECRET if auth.get("password") else None,
    }


def _interface(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "name": name,
        "type": "wwan",
        "addresses": config_list(config.get("address")),
        "description": config_value(config, "description"),
        "mtu": config_value(config, "mtu"),
        "vrf": config_value(config, "vrf"),
        "disable": "disable" in config,
        "disable_link_detect": "disable-link-detect" in config,
        "redirect": config_value(config, "redirect"),
        "mirror": parse_mirror(config),
        "dhcp_options": parse_dhcp_options(config),
        "dhcpv6_options": parse_dhcpv6_options(config),
        "ip": parse_ip(config),
        "ipv6": parse_ipv6(config),
        "apn": config_value(config, "apn"),
        "connect_on_demand": "connect-on-demand" in config,
        "authentication": _parse_authentication(config),
    }


def parse_config(_mapper: "WwanInterfaceMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Every wwan interface."""
    raw = config_section(config_section(full_config, "interfaces"), "wwan")
    interfaces = [
        _interface(name, config if isinstance(config, dict) else {})
        for name, config in raw.items()
    ]
    return {"interfaces": interfaces, "total": len(interfaces)}
