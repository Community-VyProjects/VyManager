"""Read-model for config-sync config.

Mappers own VyOS tree shape. Routers call parse_config and do not rebuild
the tree. The method lives on ConfigSyncMapper so the subclass instance
keeps its version.
"""

from typing import Any, Dict, List, Optional

# The secondary API key is a secret: the response only says it is set.
MASKED_SECRET = "***"


def _int(raw: Any) -> Optional[int]:
    return int(raw) if raw is not None else None


def _sections(section_raw: Any) -> Dict[str, List[str]]:
    """Each configured section and its children; no children means all of it."""
    if not isinstance(section_raw, dict):
        return {}
    return {
        name: sorted(children) if isinstance(children, dict) else []
        for name, children in sorted(section_raw.items())
    }


def parse_config(_mapper, full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Normalise full VyOS config into the GET /vyos/config-sync/config payload."""
    service = full_config.get("service")
    service = service if isinstance(service, dict) else {}
    raw = service.get("config-sync")
    raw = raw if isinstance(raw, dict) else {}
    secondary = raw.get("secondary")
    secondary = secondary if isinstance(secondary, dict) else {}

    return {
        # A bare `service config-sync` node parses as {} and still exists.
        "configured": "config-sync" in service,
        "mode": raw.get("mode"),
        "secondary": {
            "address": secondary.get("address"),
            "key": MASKED_SECRET if "key" in secondary else None,
            "port": _int(secondary.get("port")),
            "timeout": _int(secondary.get("timeout")),
        },
        "sections": _sections(raw.get("section")),
    }
