"""Read-model for NTP config.

Mappers own VyOS tree shape. Routers call parse_config and do not rebuild
the tree. The method lives on NTPMapper so the subclass instance keeps
its version.
"""

from typing import Any, Dict, List, Optional


def _parse_multi_value(raw: Any) -> List[str]:
    """Parse a VyOS multi-value node into a sorted list of strings."""
    if raw is None:
        return []
    if isinstance(raw, list):
        return sorted(str(v) for v in raw)
    if isinstance(raw, dict):
        return sorted(raw.keys())
    return [str(raw)]


def _parse_value(raw: Any) -> Optional[str]:
    """Parse a single-value leaf; a one-key dict is that key."""
    if raw is None:
        return None
    if isinstance(raw, dict):
        return next(iter(raw), None)
    if isinstance(raw, list):
        return str(raw[0]) if raw else None
    return str(raw)


def _parse_allow_clients(ntp_raw: dict) -> List[str]:
    allow_raw = ntp_raw.get("allow-client")
    if not isinstance(allow_raw, dict):
        return []
    return _parse_multi_value(allow_raw.get("address"))


def _parse_servers(ntp_raw: dict) -> List[Dict[str, Any]]:
    servers_raw = ntp_raw.get("server", {})
    if not servers_raw or not isinstance(servers_raw, dict):
        return []

    servers = []
    for server_name, server_cfg in servers_raw.items():
        if not isinstance(server_cfg, dict):
            server_cfg = {}
        servers.append(
            {
                "name": server_name,
                "interleave": "interleave" in server_cfg,
                "noselect": "noselect" in server_cfg,
                "nts": "nts" in server_cfg,
                "pool": "pool" in server_cfg,
                "prefer": "prefer" in server_cfg,
                "ptp": "ptp" in server_cfg,
            }
        )

    servers.sort(key=lambda s: s["name"])
    return servers


def _parse_timestamp_interfaces(timestamp_raw: Any) -> List[Dict[str, Any]]:
    """Every ``timestamp interface`` tag, with its receive-filter or None."""
    if not isinstance(timestamp_raw, dict):
        return []
    iface_raw = timestamp_raw.get("interface")
    if isinstance(iface_raw, str):
        iface_raw = {iface_raw: {}}
    if not isinstance(iface_raw, dict):
        return []

    result = []
    for iface_name, iface_cfg in iface_raw.items():
        receive_filter = None
        if isinstance(iface_cfg, dict):
            receive_filter = _parse_value(iface_cfg.get("receive-filter"))
        result.append({"interface": iface_name, "receive_filter": receive_filter})

    result.sort(key=lambda t: t["interface"])
    return result


def _parse_ptp_port(ntp_raw: dict) -> Optional[str]:
    ptp_raw = ntp_raw.get("ptp")
    if not isinstance(ptp_raw, dict):
        return None
    return _parse_value(ptp_raw.get("port"))


def _empty() -> Dict[str, Any]:
    return {
        "configured": False,
        "allow_clients": [],
        "interface": None,
        "leap_second": None,
        "listen_addresses": [],
        "local_stratum": None,
        "ptp": False,
        "ptp_port": None,
        "servers": [],
        "source_addresses": [],
        "source_interface": None,
        "timestamp": False,
        "timestamp_interfaces": [],
        "vrf": None,
    }


def parse_config(_mapper, full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Normalise full VyOS config into the GET /vyos/ntp/config payload.

    ``configured``, ``ptp`` and ``timestamp`` are key membership: a bare
    ``service ntp {}``, ``ptp {}`` or ``timestamp {}`` still exists.
    """
    service = full_config.get("service")
    if not isinstance(service, dict) or "ntp" not in service:
        return _empty()
    ntp_raw = service.get("ntp")
    if not isinstance(ntp_raw, dict):
        ntp_raw = {}

    return {
        "configured": True,
        "allow_clients": _parse_allow_clients(ntp_raw),
        "interface": _parse_value(ntp_raw.get("interface")),
        "leap_second": _parse_value(ntp_raw.get("leap-second")),
        "listen_addresses": _parse_multi_value(ntp_raw.get("listen-address")),
        "local_stratum": _parse_value(ntp_raw.get("local-stratum")),
        "ptp": "ptp" in ntp_raw,
        "ptp_port": _parse_ptp_port(ntp_raw),
        "servers": _parse_servers(ntp_raw),
        "source_addresses": _parse_multi_value(ntp_raw.get("source-address")),
        "source_interface": _parse_value(ntp_raw.get("source-interface")),
        "timestamp": "timestamp" in ntp_raw,
        "timestamp_interfaces": _parse_timestamp_interfaces(ntp_raw.get("timestamp")),
        "vrf": _parse_value(ntp_raw.get("vrf")),
    }
