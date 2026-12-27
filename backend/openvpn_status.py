"""OpenVPN live status for the dashboard stream.

Parses the structured ``ShowOpenvpn`` GraphQL op (one per mode: server / client /
site_to_site) into per-tunnel status with connected clients, and builds the
GraphQL alias fields of the query the dashboard broadcaster sends for them.

Note: the op-mode reports ``rx_bytes`` / ``tx_bytes`` as human-formatted strings
(e.g. "2.8 MB"), not raw integers — so this is connection/status data, not a live
bandwidth source.
"""

from typing import List, Optional

from pydantic import BaseModel

from gql_show import EnumValue, gql_errors, gql_result, op_field
from vyos_mappers.interfaces.openvpn import OpenvpnInterfaceMapper

# (GraphQL alias, ``show openvpn`` mode, payload key).
_OPENVPN_MODES = [
    ("OpenvpnServer", "server", "servers"),
    ("OpenvpnClient", "client", "clients"),
    ("OpenvpnS2S", "site_to_site", "site_to_site"),
]


class OpenVpnClient(BaseModel):
    name: Optional[str] = None
    remote_host: Optional[str] = None
    remote_port: Optional[str] = None
    tunnel: Optional[str] = None       # VPN-assigned IP
    rx_bytes: Optional[str] = None     # human-formatted, e.g. "2.8 MB"
    tx_bytes: Optional[str] = None
    online_since: Optional[str] = None


class OpenVpnTunnel(BaseModel):
    mode: str                          # server / client / site_to_site
    interface: str
    local_host: Optional[str] = None
    local_port: Optional[str] = None
    state: Optional[str] = None        # UP / DOWN
    description: Optional[str] = None
    date: Optional[str] = None         # status-file timestamp
    configured_clients: List[str] = []
    clients: List[OpenVpnClient] = []


def openvpn_configured(full_config) -> bool:
    """True when any OpenVPN interface is configured (gates the dashboard fetch)."""
    ifaces = (full_config or {}).get("interfaces", {}) or {}
    return bool(ifaces.get("openvpn"))


def openvpn_gql_fields(key_literal: str, mapper: OpenvpnInterfaceMapper) -> List[str]:
    """GraphQL alias fields fetching OpenVPN status for all three modes.

    ``key_literal`` must be a JSON-encoded API key (``json.dumps(key)``).
    """
    return [
        op_field(alias, op, key_literal, args, op_error=True)
        for alias, mode, _key in _OPENVPN_MODES
        for op, args in [mapper.get_status_op(mode)]
    ]


def openvpn_read_errors(gql: Optional[dict]) -> str:
    """The device's error lines of the failed modes, each once; ``""`` when it gave none."""
    errors = [gql_errors(gql, alias) for alias, _mode, _key in _OPENVPN_MODES]
    return "\n".join(dict.fromkeys(error for error in errors if error))


def _parse_tunnels(result: list, mode_label: str) -> List[OpenVpnTunnel]:
    tunnels: List[OpenVpnTunnel] = []
    for t in result:
        if not isinstance(t, dict):
            continue
        clients = [
            OpenVpnClient(
                name=c.get("name"),
                remote_host=c.get("remote_host"),
                remote_port=c.get("remote_port"),
                tunnel=c.get("tunnel"),
                rx_bytes=c.get("rx_bytes"),
                tx_bytes=c.get("tx_bytes"),
                online_since=c.get("online_since"),
            )
            for c in (t.get("clients") or [])
            if isinstance(c, dict)
        ]
        tunnels.append(OpenVpnTunnel(
            mode=t.get("mode") or mode_label,
            interface=t.get("intf") or "",
            local_host=t.get("local_host") or None,
            local_port=t.get("local_port") or None,
            state=t.get("state") or None,
            description=t.get("description") or None,
            date=t.get("date") or None,
            configured_clients=t.get("configured_clients") or [],
            clients=clients,
        ))
    return tunnels


def empty_openvpn_status() -> dict:
    """The ``openvpn-status`` payload with no tunnel to show."""
    return {key: [] for _alias, _mode, key in _OPENVPN_MODES}


def build_openvpn_status(gql: Optional[dict]) -> Optional[dict]:
    """Build the ``openvpn-status`` SSE payload, or ``None`` when a mode was not read."""
    payload = empty_openvpn_status()
    for alias, mode, key in _OPENVPN_MODES:
        result = gql_result(gql, alias)
        if not isinstance(result, list):
            return None
        payload[key] = [t.model_dump() for t in _parse_tunnels(result, mode)]
    return payload
