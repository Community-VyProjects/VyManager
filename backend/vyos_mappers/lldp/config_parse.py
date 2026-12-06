"""Read-model for LLDP config.

Mappers own VyOS tree shape. Routers call parse_config and do not rebuild
the tree. Each leaf parses as itself: ``mode`` (1.5) and ``disable`` (1.4)
are separate keys, and an unset leaf stays ``None``.
"""

from typing import TYPE_CHECKING, Any, Dict, List, Optional

if TYPE_CHECKING:
    from .lldp import LLDPMapper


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


def _parse_location(raw: Any) -> Optional[Dict[str, Any]]:
    """``None`` when the node is absent; a bare ``location`` gives empty fields."""
    if raw is None:
        return None
    raw = raw if isinstance(raw, dict) else {}
    coordinate = None
    if "coordinate-based" in raw:
        coord_raw = raw.get("coordinate-based") or {}
        coordinate = {
            "altitude": _value(coord_raw.get("altitude")),
            "datum": _value(coord_raw.get("datum")),
            "latitude": _value(coord_raw.get("latitude")),
            "longitude": _value(coord_raw.get("longitude")),
        }
    return {"coordinate_based": coordinate, "elin": _value(raw.get("elin"))}


def _parse_interface(name: str, raw: Any) -> Dict[str, Any]:
    cfg = raw if isinstance(raw, dict) else {}
    return {
        "name": name,
        "mode": _value(cfg.get("mode")),
        "disable": "disable" in cfg,
        "location": _parse_location(cfg.get("location")) if "location" in cfg else None,
    }


def parse_config(mapper: "LLDPMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Normalise the full VyOS config into the GET /vyos/lldp/config payload.

    ``configured`` is key membership: a bare ``service lldp`` runs the daemon.
    """
    service = full_config.get("service") or {}
    configured = "lldp" in service
    raw = service.get("lldp") or {}
    legacy = raw.get("legacy-protocols") or {}
    legacy = legacy if isinstance(legacy, dict) else {}
    interfaces_raw = raw.get("interface") or {}
    interfaces_raw = interfaces_raw if isinstance(interfaces_raw, dict) else {}

    return {
        "configured": configured,
        "management_addresses": sorted(_to_list(raw.get("management-address"))),
        "snmp_enabled": "snmp" in raw,
        "legacy_protocols": {
            protocol: protocol in legacy for protocol in mapper.legacy_protocols()
        },
        "interfaces": sorted(
            (_parse_interface(name, cfg) for name, cfg in interfaces_raw.items()),
            key=lambda item: item["name"],
        ),
    }
