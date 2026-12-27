"""Read-model for the mDNS repeater config.

Mappers own VyOS tree shape. Routers call parse_config and do not rebuild
the tree. An unset leaf stays ``None``; the lab defaults are served by
capabilities.
"""

from typing import TYPE_CHECKING, Any, Dict, List, Optional

if TYPE_CHECKING:
    from .mdns import MdnsMapper


def _to_list(value: Any) -> List[str]:
    if value is None:
        return []
    if isinstance(value, list):
        return [str(item) for item in value]
    if isinstance(value, dict):
        return list(value.keys())
    return [str(value)]


def _value(value: Any) -> Optional[str]:
    """A single-value leaf; a dict form (``{"x": {}}``) gives its key."""
    if value is None:
        return None
    if isinstance(value, dict):
        return next(iter(value), None)
    return str(value)


def parse_config(_mapper: "MdnsMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Normalise the full VyOS config into the GET /vyos/mdns/config payload.

    ``configured`` and ``repeater_configured`` are key membership: a commit the
    device refuses can leave a bare ``service mdns`` behind, which still exists
    and is removed with the service delete.
    """
    service = full_config.get("service") or {}
    mdns = service.get("mdns") or {}
    mdns = mdns if isinstance(mdns, dict) else {}
    raw = mdns.get("repeater") or {}
    raw = raw if isinstance(raw, dict) else {}

    return {
        "configured": "mdns" in service,
        "repeater_configured": "repeater" in mdns,
        "disable": "disable" in raw,
        "vrrp_disable": "vrrp-disable" in raw,
        "interfaces": _to_list(raw.get("interface")),
        "allow_services": _to_list(raw.get("allow-service")),
        "browse_domains": _to_list(raw.get("browse-domain")),
        "cache_entries": _value(raw.get("cache-entries")),
        "ip_version": _value(raw.get("ip-version")),
    }
