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

VyOS rewrites the keys of the result (``gql_show.op_result_key``), so the peer
``2001:db8::1`` arrives under ``2001_db8_1`` and nothing else in the result
holds its address. ``BgpPeerNames`` names each peer from the configuration.
"""

import ipaddress
from typing import Dict, Iterable, List, Optional, Set, Tuple, Union

from pydantic import BaseModel

from gql_show import gql_result, op_field, op_result_key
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


def _frr_texts(address: Union[ipaddress.IPv4Address, ipaddress.IPv6Address]) -> List[str]:
    """Every text FRR prints for ``address`` in the summary (both labs).

    The compressed lower-case form, with two exceptions. After six zero
    groups the rest is dotted (``::c000:201`` is ``::192.0.2.1``, while
    ``::2`` stays). An IPv4-mapped address is hex on the 1.4 lab
    (``::ffff:c000:201``) and dotted on the 1.5 lab (``::ffff:192.0.2.1``).
    """
    if isinstance(address, ipaddress.IPv4Address):
        return [str(address)]
    high, low = divmod(int(address), 1 << 32)
    dotted = str(ipaddress.IPv4Address(low))
    if high == 0xFFFF:
        return [f"::ffff:{low >> 16:x}:{low & 0xFFFF:x}", f"::ffff:{dotted}"]
    if high == 0 and low >> 16:
        return [f"::{dotted}"]
    return [address.compressed]


def _decode_peer_addr(key: str, id_type: str) -> str:
    """The name of a peer from its key alone.

    An IPv4 address has one text form, so its key gives it back. An IPv6 key
    is shown with ``:`` between its groups: where a ``::`` stood is not in
    it. Any other peer keeps its key.
    """
    if id_type == "ipv4":
        return key.replace("_", ".")
    if id_type == "ipv6":
        return key.replace("_", ":")
    return key


class BgpPeerNames:
    """Names the peers of ``show bgp summary`` from ``BgpMapper.summary_peers``.

    A configured neighbor is found by the key of the name FRR reports for it:
    an address in FRR's text however it was typed, an interface as it is. A
    dynamic peer is not in the configuration: its key fits several addresses,
    and it is the one inside a listen range.
    """

    def __init__(self, neighbors: Iterable[str] = (), listen_ranges: Iterable[str] = ()):
        reported: Dict[Tuple[str, str], Set[str]] = {}
        self._neighbors: Set[ipaddress.IPv6Address] = set()
        for neighbor in neighbors:
            try:
                address = ipaddress.ip_address(neighbor)
                kind, names = f"ipv{address.version}", _frr_texts(address)
            except ValueError:
                kind, names = "interface", [neighbor]
            else:
                if isinstance(address, ipaddress.IPv6Address):
                    self._neighbors.add(address)
            for name in names:
                reported.setdefault((kind, op_result_key(name)), set()).add(name)
        # A key that two neighbors share does not say which of them a peer is.
        self._configured = {peer: names.pop() for peer, names in reported.items() if len(names) == 1}
        self._ranges = []
        for prefix in listen_ranges:
            try:
                self._ranges.append(ipaddress.ip_network(prefix, strict=False))
            except ValueError:
                continue

    def _dynamic_ipv6(self, key: str) -> Optional[str]:
        """The one address in a listen range that FRR prints under ``key``.

        A key of fewer than eight groups had a ``::`` at one of its group
        boundaries, or is a dotted tail after ``::`` or ``::ffff:``. A
        configured neighbor is not a dynamic peer.
        """
        groups = key.split("_")
        texts = [":".join(groups[:at]) + "::" + ":".join(groups[at:]) for at in range(len(groups) + 1)]
        texts += ["::" + ".".join(groups), "::ffff:" + ".".join(groups[1:])]
        fitting: Dict[ipaddress.IPv6Address, str] = {}
        for text in texts:
            try:
                address = ipaddress.IPv6Address(text)
            except ValueError:
                continue
            if address in self._neighbors or not any(address in network for network in self._ranges):
                continue
            for name in _frr_texts(address):
                if op_result_key(name) == key:
                    fitting[address] = name
        return next(iter(fitting.values())) if len(fitting) == 1 else None

    def name(self, key: str, peer: dict) -> str:
        kind = str(peer.get("id_type"))
        if not peer.get("dynamic_peer"):
            name = self._configured.get((kind, key))
        else:
            name = self._dynamic_ipv6(key) if kind == "ipv6" else None
        return name or _decode_peer_addr(key, kind)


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
    # FRR's ``l2VpnEvpn`` arrives as ``l2_vpn_evpn``.
    words = afi.replace("l2_vpn", "l2vpn").split("_")
    return " ".join(_AFI_WORDS.get(word, word.title()) for word in words)


def _parse_address_family(afi: str, section: dict, names: BgpPeerNames) -> BgpAddressFamilyStatus:
    peers: List[BgpPeerStatus] = []
    for key, peer in (section.get("peers") or {}).items():
        if not isinstance(peer, dict):
            continue
        state = peer.get("state")
        peers.append(BgpPeerStatus(
            neighbor=names.name(key, peer),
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


def build_bgp_status(gql: Optional[dict], summary_peers: Optional[Dict[str, List[str]]] = None) -> Optional[dict]:
    """Build the ``bgp-status`` SSE payload, or ``None`` when the read failed.

    ``summary_peers`` is ``BgpMapper.summary_peers`` of the router's
    configuration; without it a peer is named from its key alone.
    """
    result = gql_result(gql, BGP_ALIAS)
    if not isinstance(result, dict):
        return None
    names = BgpPeerNames(**(summary_peers or {}))
    return bgp_status_payload([
        _parse_address_family(afi, section, names) for afi, section in result.items() if isinstance(section, dict)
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
