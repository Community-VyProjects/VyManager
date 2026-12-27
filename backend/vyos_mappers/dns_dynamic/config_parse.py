"""Read-model for dynamic DNS config.

Mappers own VyOS tree shape. Routers call parse_config and do not rebuild
the tree. The tree is the same on VyOS 1.4 and 1.5.
"""

import logging
from typing import Any, Dict, List, Optional

logger = logging.getLogger(__name__)

# What GET /config returns for a stored password. The client never sends it back.
MASKED_SECRET = "***"


def _parse_int(value: Any, leaf: str) -> Optional[int]:
    if value is None:
        return None
    try:
        return int(value)
    except (ValueError, TypeError):
        logger.debug("Non-integer %s value %r; ignoring", leaf, value)
        return None


def _parse_multi(value: Any) -> List[str]:
    if value is None:
        return []
    if isinstance(value, list):
        return sorted(str(v) for v in value)
    if isinstance(value, dict):
        return sorted(value.keys())
    return [str(value)]


def _empty(configured: bool) -> Dict[str, Any]:
    return {"configured": configured, "interval": None, "vrf": None, "entries": []}


def _parse_entry(name: str, attrs: Any) -> Dict[str, Any]:
    if not isinstance(attrs, dict):
        attrs = {}
    addr_raw = attrs.get("address")
    if not isinstance(addr_raw, dict):
        addr_raw = {}
    # A bare `address web` parses as {} or None: membership, not truthiness.
    has_web = "web" in addr_raw
    web_raw = addr_raw.get("web")
    if not isinstance(web_raw, dict):
        web_raw = {}
    return {
        "name": name,
        "protocol": attrs.get("protocol"),
        "server": attrs.get("server"),
        "username": attrs.get("username"),
        "password": MASKED_SECRET if attrs.get("password") is not None else None,
        "hostnames": _parse_multi(attrs.get("host-name")),
        "ip_version": attrs.get("ip-version"),
        "address": {
            "interface": addr_raw.get("interface"),
            "web": has_web,
            "web_url": web_raw.get("url"),
            "web_skip": web_raw.get("skip"),
        },
        "description": attrs.get("description"),
        "ttl": _parse_int(attrs.get("ttl"), "ttl"),
        "key": attrs.get("key"),
        "expiry_time": _parse_int(attrs.get("expiry-time"), "expiry-time"),
        "wait_time": _parse_int(attrs.get("wait-time"), "wait-time"),
        "zone": attrs.get("zone"),
    }


def parse_config(_mapper, full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Normalise full VyOS config into the GET /vyos/dns-dynamic/config payload.

    ``configured`` is key membership of ``service dns dynamic``: deleting the
    last name, interval and vrf leaves a bare node on both labs, and only the
    service delete removes it. Entries are sorted by name; a stored password
    is returned as ``***``.
    """
    service = full_config.get("service", {})
    dns = service.get("dns", {}) if isinstance(service, dict) else {}
    if not isinstance(dns, dict) or "dynamic" not in dns:
        return _empty(False)
    dyn = dns["dynamic"]
    if not isinstance(dyn, dict):
        return _empty(True)

    names = dyn.get("name")
    if not isinstance(names, dict):
        names = {}
    return {
        "configured": True,
        "interval": _parse_int(dyn.get("interval"), "interval"),
        "vrf": dyn.get("vrf"),
        "entries": [_parse_entry(name, names[name]) for name in sorted(names)],
    }
