"""Read-model for DHCPv6 relay config.

Mappers own VyOS tree shape. Routers call parse_config and do not rebuild
the tree. The tree is the same on VyOS 1.4 and 1.5.
"""

import logging
from typing import Any, Dict, List

logger = logging.getLogger(__name__)


def _empty(configured: bool) -> Dict[str, Any]:
    return {
        "configured": configured,
        "disabled": False,
        "max_hop_count": None,
        "use_interface_id_option": False,
        "listen_interfaces": [],
        "upstream_interfaces": [],
    }


def _addresses(raw) -> List[str]:
    if raw is None:
        return []
    if isinstance(raw, list):
        return sorted(str(a) for a in raw)
    if isinstance(raw, dict):
        return sorted(raw.keys())
    return [str(raw)]


def parse_listen_interfaces(raw) -> List[Dict[str, Any]]:
    """Parse the listen-interface tag node; address is one value."""
    if not raw or not isinstance(raw, dict):
        return []
    result = []
    for iface, iface_data in sorted(raw.items()):
        address = None
        if isinstance(iface_data, dict):
            addr_raw = iface_data.get("address")
            if addr_raw is not None:
                address = str(addr_raw)
        result.append({"interface": iface, "address": address})
    return result


def parse_upstream_interfaces(raw) -> List[Dict[str, Any]]:
    """Parse the upstream-interface tag node; address is multi-value."""
    if not raw or not isinstance(raw, dict):
        return []
    result = []
    for iface, iface_data in sorted(raw.items()):
        addresses = _addresses(iface_data.get("address")) if isinstance(iface_data, dict) else []
        result.append({"interface": iface, "addresses": addresses})
    return result


def parse_config(_mapper, full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Normalise full VyOS config into the GET /vyos/dhcpv6-relay/config payload.

    ``configured`` is key membership of ``service dhcpv6-relay``: a bare node
    still exists on the device, and only the service delete removes it.
    """
    service = full_config.get("service", {})
    if not isinstance(service, dict) or "dhcpv6-relay" not in service:
        return _empty(False)
    relay_raw = service["dhcpv6-relay"]
    if not isinstance(relay_raw, dict):
        return _empty(True)

    max_hop_count = None
    raw_hop = relay_raw.get("max-hop-count")
    if raw_hop is not None:
        try:
            max_hop_count = int(raw_hop)
        except (ValueError, TypeError):
            logger.debug("Non-integer max-hop-count value %r; ignoring", raw_hop)

    return {
        "configured": True,
        "disabled": "disable" in relay_raw,
        "max_hop_count": max_hop_count,
        "use_interface_id_option": "use-interface-id-option" in relay_raw,
        "listen_interfaces": parse_listen_interfaces(relay_raw.get("listen-interface")),
        "upstream_interfaces": parse_upstream_interfaces(relay_raw.get("upstream-interface")),
    }
