"""Read-model for Salt Minion config.

Mappers own VyOS tree shape. Routers call parse_config and do not rebuild
the tree. ``service salt-minion`` exists only on 1.4; on 1.5 the node is
never present, so the parse reports it unconfigured.
"""

from typing import Any, Dict, List, Optional


def _parse_int(value: Any) -> Optional[int]:
    if value is None:
        return None
    try:
        return int(value)
    except (ValueError, TypeError):
        return None


def _parse_masters(sm_raw: dict) -> List[str]:
    """``master`` is multi: keep the order the device stores."""
    master = sm_raw.get("master")
    if master is None:
        return []
    if isinstance(master, list):
        return [str(v) for v in master]
    if isinstance(master, dict):
        return list(master.keys())
    return [str(master)]


def parse_config(_mapper, full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Normalise full VyOS config into the GET /vyos/salt-minion/config payload.

    ``configured`` is key membership: a bare ``service salt-minion`` (every
    leaf deleted) still exists and parses as ``{}``.
    """
    service = full_config.get("service") or {}
    configured = "salt-minion" in service
    sm_raw = service.get("salt-minion") or {}

    return {
        "configured": configured,
        "hash": sm_raw.get("hash"),
        "id": sm_raw.get("id"),
        "interval": _parse_int(sm_raw.get("interval")),
        "master_key": sm_raw.get("master-key"),
        "masters": _parse_masters(sm_raw),
        "source_interface": sm_raw.get("source-interface"),
    }
