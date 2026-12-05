"""Read-model for DHCP relay config.

Mappers own VyOS tree shape. Routers call parse_config and do not rebuild
the tree. The tree is the same on VyOS 1.4 and 1.5.
"""

import logging
from typing import Any, Dict, List, Optional

logger = logging.getLogger(__name__)


def _empty_options(configured: bool = False) -> Dict[str, Any]:
    return {
        "configured": configured,
        "hop_count": None,
        "max_size": None,
        "relay_agents_packets": None,
    }


def _empty(configured: bool) -> Dict[str, Any]:
    return {
        "configured": configured,
        "disabled": False,
        "interfaces": [],
        "listen_interfaces": [],
        "upstream_interfaces": [],
        "servers": [],
        "relay_options": _empty_options(),
    }


def parse_multi(value) -> List[str]:
    """Normalize a VyOS multi-value node to a sorted list of strings."""
    if value is None:
        return []
    if isinstance(value, list):
        return sorted(str(v) for v in value)
    if isinstance(value, dict):
        return sorted(value.keys())
    return [str(value)]


def _parse_int(raw, leaf: str) -> Optional[int]:
    if raw is None:
        return None
    try:
        return int(raw)
    except (ValueError, TypeError):
        logger.debug("Non-integer %s value %r; ignoring", leaf, raw)
        return None


def parse_relay_options(relay_raw: Dict[str, Any]) -> Dict[str, Any]:
    """Parse the relay-options sub-tree.

    ``configured`` is key membership: deleting the last option leaves a bare
    ``relay-options`` node on both labs, and only its own delete removes it.
    """
    if "relay-options" not in relay_raw:
        return _empty_options()
    opts = relay_raw["relay-options"]
    if not isinstance(opts, dict):
        return _empty_options(True)
    return {
        "configured": True,
        "hop_count": _parse_int(opts.get("hop-count"), "hop-count"),
        "max_size": _parse_int(opts.get("max-size"), "max-size"),
        "relay_agents_packets": opts.get("relay-agents-packets"),
    }


def parse_config(_mapper, full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Normalise full VyOS config into the GET /vyos/dhcp-relay/config payload.

    ``configured`` is key membership of ``service dhcp-relay``: a bare node
    still exists on the device, and only the service delete removes it.
    """
    service = full_config.get("service", {})
    if not isinstance(service, dict) or "dhcp-relay" not in service:
        return _empty(False)
    relay_raw = service["dhcp-relay"]
    if not isinstance(relay_raw, dict):
        return _empty(True)

    return {
        "configured": True,
        "disabled": "disable" in relay_raw,
        "interfaces": parse_multi(relay_raw.get("interface")),
        "listen_interfaces": parse_multi(relay_raw.get("listen-interface")),
        "upstream_interfaces": parse_multi(relay_raw.get("upstream-interface")),
        "servers": parse_multi(relay_raw.get("server")),
        "relay_options": parse_relay_options(relay_raw),
    }
