"""Config walk for ``interfaces sstpc``.

Returns plain dicts in the shape the SSTPC client type declares; the router
builds its response models from them.
"""

from typing import TYPE_CHECKING, Any, Dict, List

if TYPE_CHECKING:
    from .sstpc import SstpcInterfaceMapper

# The config response never carries the stored password. The screen starts the
# password field blank (blank means keep) and only tests the loaded value for
# presence, so the mask is never sent back.
MASKED_SECRET = "***"


def _section(config: Dict[str, Any], key: str) -> Dict[str, Any]:
    value = config.get(key)
    return value if isinstance(value, dict) else {}


def _parse_interface(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    auth = _section(config, "authentication")
    ssl = _section(config, "ssl")
    return {
        "name": name,
        "type": "sstpc",
        "description": config.get("description"),
        "disabled": "disable" in config,
        "server": config.get("server"),
        "port": config.get("port"),
        "default_route_distance": config.get("default-route-distance"),
        "no_default_route": "no-default-route" in config,
        "no_peer_dns": "no-peer-dns" in config,
        "mtu": config.get("mtu"),
        "vrf": config.get("vrf"),
        "authentication": {
            "username": auth.get("username"),
            "password": MASKED_SECRET if auth.get("password") else None,
        } if auth else None,
        "ssl": {
            "ca_certificate": ssl.get("ca-certificate"),
        } if ssl else None,
    }


def parse_config(_mapper: "SstpcInterfaceMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Every SSTP client interface."""
    sstpc_tree = _section(_section(full_config, "interfaces"), "sstpc")

    interfaces: List[Dict[str, Any]] = []
    for name, config in sstpc_tree.items():
        if not isinstance(config, dict):
            continue
        interfaces.append(_parse_interface(name, config))

    return {
        "interfaces": interfaces,
        "total": len(interfaces),
    }
