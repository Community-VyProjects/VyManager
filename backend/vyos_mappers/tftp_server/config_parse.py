"""Read-model for TFTP server config.

Mappers own VyOS tree shape. Routers call parse_config and do not rebuild
the tree. service tftp-server is the same on VyOS 1.4 and 1.5.
"""

from typing import Any, Dict, List


def _parse_listen_addresses(tftp_raw: dict) -> List[Dict[str, Any]]:
    listen_raw = tftp_raw.get("listen-address", {})
    if not isinstance(listen_raw, dict):
        return []
    result = []
    for address, cfg in listen_raw.items():
        cfg = cfg if isinstance(cfg, dict) else {}
        result.append({"address": address, "vrf": cfg.get("vrf")})
    result.sort(key=lambda a: a["address"])
    return result


def _empty(configured: bool) -> Dict[str, Any]:
    return {
        "configured": configured,
        "directory": None,
        "allow_upload": False,
        "port": None,
        "listen_addresses": [],
    }


def parse_config(_mapper, full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Normalise full VyOS config into the GET /vyos/tftp-server/config payload.

    ``configured`` is key membership of ``service tftp-server``: a bare node
    still exists on the device and is what the service delete removes.
    """
    service = full_config.get("service", {})
    if not isinstance(service, dict) or "tftp-server" not in service:
        return _empty(False)
    tftp_raw = service["tftp-server"]
    if not isinstance(tftp_raw, dict):
        return _empty(True)

    return {
        "configured": True,
        "directory": tftp_raw.get("directory"),
        "allow_upload": "allow-upload" in tftp_raw,
        "port": tftp_raw.get("port"),
        "listen_addresses": _parse_listen_addresses(tftp_raw),
    }
