"""BGP live session status for the dashboard stream.

Parses the structured ``ShowSummaryBgp`` GraphQL op (FRR ``show bgp summary json``)
into per-address-family session state, and builds the GraphQL alias field the
dashboard broadcaster folds into its shared query.

This surfaces the *running* BGP sessions — their live ``Established`` / ``Active``
/ ``Connect`` / ``Idle`` state, uptime and prefix counts — which never appear in
the configuration and so are invisible to the config-driven BGP page.

The op returns a JSON object keyed by address family, e.g.::

    {
      "ipv4_unicast": {
        "router_id": "10.0.0.1", "as": 65001, "vrf_name": "default",
        "peer_count": 1, "rib_count": 0,
        "peers": {
          "192_168_9_1": {
            "remote_as": 65002, "state": "Established", "peer_uptime": "01:23:45",
            "msg_rcvd": 10, "msg_sent": 12, "pfx_rcd": 3, "pfx_snt": 5,
            "id_type": "ipv4"
          }
        }
      }
    }

The VyOS GraphQL serializer replaces each run of dots/colons in dict keys with
one underscore, so the neighbor address only survives in the peer key
(``192_168_9_1``). That loses where the ``::`` of an IPv6 address was
(``2001:db8::1`` arrives as ``2001_db8_1``), so a configured neighbor is named
from the configuration. Any other peer is rebuilt from the key using its
``id_type``.
"""

import ipaddress
import re
from typing import Dict, List, Optional

from pydantic import BaseModel

from gql_show import gql_result, op_field
from vyos_mappers.bgp import BgpMapper

BGP_ALIAS = "Bgp"


class BgpPeerStatus(BaseModel):
    """A single live BGP neighbor as reported by ``show bgp summary``."""
    neighbor: str
    remote_as: Optional[int] = None
    state: Optional[str] = None            # "Established" / "Active" / "Connect" / "Idle" / ...
    established: bool = False
    uptime: Optional[str] = None           # e.g. "01:23:45" or "never"
    msg_rcvd: Optional[int] = None
    msg_sent: Optional[int] = None
    pfx_rcd: Optional[int] = None
    pfx_snt: Optional[int] = None


class BgpAddressFamilyStatus(BaseModel):
    """Live state for one BGP address family (one summary section)."""
    afi: str                               # raw key, e.g. "ipv4_unicast"
    label: str                             # display label, e.g. "IPv4 Unicast"
    router_id: Optional[str] = None
    local_as: Optional[int] = None
    vrf_name: Optional[str] = None
    rib_count: Optional[int] = None
    peers: List[BgpPeerStatus] = []


def bgp_configured(full_config) -> bool:
    """True when BGP is configured in the default VRF (gates the dashboard fetch)."""
    protocols = (full_config or {}).get("protocols", {}) or {}
    return bool(protocols.get("bgp"))


def bgp_gql_fields(key_literal: str, mapper: BgpMapper) -> List[str]:
    """GraphQL alias field fetching ``show bgp summary`` via ``ShowSummaryBgp``.

    ``key_literal`` must be a JSON-encoded API key (``json.dumps(key)``).
    """
    return [op_field(BGP_ALIAS, mapper.get_summary_op(), key_literal, op_error=True)]


def _int(value) -> Optional[int]:
    try:
        return int(value)
    except (ValueError, TypeError):
        return None


def _peer_key(neighbor: str) -> str:
    """The key VyOS gives this neighbor in the op result."""
    return re.sub(r"[.:_]+", "_", neighbor.lower()).strip("_")


def bgp_neighbor_names(full_config) -> Dict[str, str]:
    """Configured neighbors by their key in the op result."""
    bgp = ((full_config or {}).get("protocols", {}) or {}).get("bgp") or {}
    names: Dict[str, str] = {}
    for neighbor in bgp.get("neighbor") or {}:
        try:
            # FRR reports the compressed form, however the address was typed
            name = ipaddress.ip_address(neighbor).compressed
        except ValueError:
            name = neighbor  # an interface
        names[_peer_key(name)] = name
    return names


def _decode_peer_addr(key: str, id_type: Optional[str]) -> str:
    """Recover the address of a peer that is not a configured neighbor.

    VyOS replaces ``.`` (IPv4) and ``:`` (IPv6) in JSON keys with ``_``; the
    peer's ``id_type`` tells us which separator to restore. Interface / hostname
    peers (no separators) round-trip unchanged.
    """
    if id_type == "ipv4":
        return key.replace("_", ".")
    if id_type == "ipv6":
        return key.replace("_", ":")
    return key


# Pretty labels for the address-family key fragments.
_AFI_WORDS = {
    "ipv4": "IPv4",
    "ipv6": "IPv6",
    "l2vpn": "L2VPN",
    "evpn": "EVPN",
    "vpn": "VPN",
    "unicast": "Unicast",
    "multicast": "Multicast",
    "labeled": "Labeled",
    "flowspec": "Flowspec",
}


def _afi_label(afi: str) -> str:
    return " ".join(_AFI_WORDS.get(part, part.title()) for part in afi.split("_"))


def _parse_address_family(afi: str, section: dict, names: Dict[str, str]) -> BgpAddressFamilyStatus:
    peers: List[BgpPeerStatus] = []
    for key, peer in (section.get("peers") or {}).items():
        if not isinstance(peer, dict):
            continue
        state = peer.get("state")
        peers.append(BgpPeerStatus(
            neighbor=names.get(key) or _decode_peer_addr(key, peer.get("id_type")),
            remote_as=_int(peer.get("remote_as")),
            state=state,
            established=(isinstance(state, str) and state.lower() == "established"),
            uptime=peer.get("peer_uptime"),
            msg_rcvd=_int(peer.get("msg_rcvd")),
            msg_sent=_int(peer.get("msg_sent")),
            pfx_rcd=_int(peer.get("pfx_rcd")),
            pfx_snt=_int(peer.get("pfx_snt")),
        ))
    # Stable ordering: established first, then by neighbor address.
    peers.sort(key=lambda p: (not p.established, p.neighbor))
    return BgpAddressFamilyStatus(
        afi=afi,
        label=_afi_label(afi),
        router_id=section.get("router_id"),
        local_as=_int(section.get("as")),
        vrf_name=section.get("vrf_name"),
        rib_count=_int(section.get("rib_count")),
        peers=peers,
    )


def build_bgp_status(gql: Optional[dict], neighbor_names: Optional[Dict[str, str]] = None) -> Optional[dict]:
    """Build the ``bgp-status`` SSE payload, or ``None`` when the read failed."""
    result = gql_result(gql, BGP_ALIAS)
    if not isinstance(result, dict):
        return None
    return bgp_status_payload([
        _parse_address_family(afi, section, neighbor_names or {})
        for afi, section in result.items() if isinstance(section, dict)
    ])



def bgp_status_payload(families: List[BgpAddressFamilyStatus]) -> dict:
    """The ``bgp-status`` SSE payload for these families (none when BGP is not configured)."""
    total_peers = sum(len(f.peers) for f in families)
    established_peers = sum(1 for f in families for p in f.peers if p.established)
    return {
        "address_families": [f.model_dump() for f in families],
        "total_peers": total_peers,
        "established_peers": established_peers,
    }
