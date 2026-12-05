"""Read-model for SLA config.

Mappers own VyOS tree shape. Routers call parse_config and do not rebuild
the tree. The tree is the same on VyOS 1.4 and 1.5.
"""

from typing import Any, Dict, Optional


def _parse_port(server_raw: dict) -> Optional[int]:
    """Parse an optional port value from a server config dict."""
    port_val = server_raw.get("port")
    if port_val is not None:
        try:
            return int(port_val)
        except (ValueError, TypeError):
            pass  # Unparseable port reads as unset.
    return None


def _disabled_server() -> Dict[str, Any]:
    return {"enabled": False, "port": None}


def _parse_owamp_server(sla_raw: dict) -> Dict[str, Any]:
    owamp_raw = sla_raw.get("owamp-server")
    if owamp_raw is None:
        return _disabled_server()
    if not isinstance(owamp_raw, dict):
        owamp_raw = {}
    return {"enabled": True, "port": _parse_port(owamp_raw)}


def _parse_twamp_server(sla_raw: dict) -> Dict[str, Any]:
    twamp_raw = sla_raw.get("twamp-server")
    if twamp_raw is None:
        return _disabled_server()
    if not isinstance(twamp_raw, dict):
        twamp_raw = {}
    return {"enabled": True, "port": _parse_port(twamp_raw)}


def _empty(configured: bool) -> Dict[str, Any]:
    return {
        "configured": configured,
        "owamp_server": _disabled_server(),
        "twamp_server": _disabled_server(),
    }


def parse_config(_mapper, full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Normalise full VyOS config into the GET /vyos/sla/config payload.

    ``configured`` is key membership of ``service sla``: removing the last
    server leaves the bare node on the device, and only the service delete
    removes it.
    """
    service = full_config.get("service", {})
    if not isinstance(service, dict) or "sla" not in service:
        return _empty(False)
    sla_raw = service["sla"]
    if not isinstance(sla_raw, dict):
        return _empty(True)

    return {
        "configured": True,
        "owamp_server": _parse_owamp_server(sla_raw),
        "twamp_server": _parse_twamp_server(sla_raw),
    }
