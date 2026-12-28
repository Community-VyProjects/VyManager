"""Config walk for ``interfaces sstpc``.

Returns plain dicts in the shape the SSTPC client type declares; the router
builds its response models from them.
"""

from typing import TYPE_CHECKING, Any, Dict, List

from ..masked_secret import MASKED_SECRET
from .ethernet_config_parse import config_section, config_value

if TYPE_CHECKING:
    from .sstpc import SstpcInterfaceMapper


def _parse_interface(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    auth = config_section(config, "authentication")
    ssl = config_section(config, "ssl")
    return {
        "name": name,
        "type": "sstpc",
        "description": config_value(config, "description"),
        "disabled": "disable" in config,
        "server": config_value(config, "server"),
        "port": config_value(config, "port"),
        "default_route_distance": config_value(config, "default-route-distance"),
        "no_default_route": "no-default-route" in config,
        "no_peer_dns": "no-peer-dns" in config,
        "mtu": config_value(config, "mtu"),
        "vrf": config_value(config, "vrf"),
        # The stored password reads back as the mask; the screen starts the
        # password field blank (blank means keep) and only tests the loaded
        # value for presence, so the mask is never sent back.
        "authentication": {
            "username": config_value(auth, "username"),
            "password": MASKED_SECRET if auth.get("password") else None,
        } if auth else None,
        "ssl": {
            "ca_certificate": config_value(ssl, "ca-certificate"),
        } if ssl else None,
    }


def parse_config(_mapper: "SstpcInterfaceMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Every SSTP client interface."""
    sstpc_tree = config_section(config_section(full_config, "interfaces"), "sstpc")

    interfaces: List[Dict[str, Any]] = []
    for name, config in sstpc_tree.items():
        if not isinstance(config, dict):
            continue
        interfaces.append(_parse_interface(name, config))

    return {
        "interfaces": interfaces,
        "total": len(interfaces),
    }
