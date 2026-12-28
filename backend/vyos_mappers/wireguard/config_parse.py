"""Read-model for WireGuard config.

Mappers own VyOS tree shape. Routers call parse_config and do not rebuild
the tree.
"""

from typing import Any, Dict, List

from ..masked_secret import MASKED_SECRET


def _as_list(value: Any) -> List[str]:
    """A multi leaf is a string when it holds one value."""
    if value is None:
        return []
    if isinstance(value, list):
        return value
    return [value]


def _parse_peer(name: str, raw: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "name": name,
        "public_key": raw.get("public-key"),
        "preshared_key": MASKED_SECRET if raw.get("preshared-key") else None,
        "allowed_ips": _as_list(raw.get("allowed-ips")),
        "address": raw.get("address"),
        "port": raw.get("port"),
        "persistent_keepalive": raw.get("persistent-keepalive"),
        "description": raw.get("description"),
        "disabled": "disable" in raw,
        "host_name": raw.get("host-name"),
    }


def _parse_ip(raw: Dict[str, Any]) -> Dict[str, Any]:
    """``ip`` options except ``adjust-mss`` (``mss_clamping``)."""
    return {
        "arp_cache_timeout": raw.get("arp-cache-timeout"),
        "disable_arp_filter": "disable-arp-filter" in raw,
        "disable_forwarding": "disable-forwarding" in raw,
        "enable_arp_accept": "enable-arp-accept" in raw,
        "enable_arp_announce": "enable-arp-announce" in raw,
        "enable_arp_ignore": "enable-arp-ignore" in raw,
        "enable_directed_broadcast": "enable-directed-broadcast" in raw,
        "enable_proxy_arp": "enable-proxy-arp" in raw,
        "proxy_arp_pvlan": "proxy-arp-pvlan" in raw,
        "source_validation": raw.get("source-validation"),
    }


def _parse_ipv6(raw: Dict[str, Any]) -> Dict[str, Any]:
    address = raw.get("address") or {}
    return {
        "accept_dad": raw.get("accept-dad"),
        "address": {
            "autoconf": "autoconf" in address,
            "eui64": _as_list(address.get("eui64")),
            "no_default_link_local": "no-default-link-local" in address,
        },
        "adjust_mss": raw.get("adjust-mss"),
        "base_reachable_time": raw.get("base-reachable-time"),
        "disable_forwarding": "disable-forwarding" in raw,
        "dup_addr_detect_transmits": raw.get("dup-addr-detect-transmits"),
        "source_validation": raw.get("source-validation"),
    }


def _parse_interface(name: str, raw: Dict[str, Any]) -> Dict[str, Any]:
    peers = [_parse_peer(peer, peer_raw or {}) for peer, peer_raw in (raw.get("peer") or {}).items()]
    mirror = raw.get("mirror") or {}
    return {
        "name": name,
        "description": raw.get("description"),
        "addresses": _as_list(raw.get("address")),
        "port": raw.get("port"),
        "private_key": MASKED_SECRET if raw.get("private-key") else None,
        "mtu": raw.get("mtu"),
        "fwmark": raw.get("fwmark"),
        "per_client_thread": "per-client-thread" in raw,
        "disabled": "disable" in raw,
        "mss_clamping": (raw.get("ip") or {}).get("adjust-mss") or None,
        "max_dns_retry": raw.get("max-dns-retry"),
        "vrf": raw.get("vrf"),
        "redirect": raw.get("redirect"),
        "mirror": {"ingress": mirror.get("ingress"), "egress": mirror.get("egress")},
        # A bare ``mirror {}`` left by leaf deletes still blocks ``redirect``.
        "mirror_configured": "mirror" in raw,
        "ip": _parse_ip(raw.get("ip") or {}),
        "ipv6": _parse_ipv6(raw.get("ipv6") or {}),
        "peers": peers,
        "peer_count": len(peers),
    }


def parse_config(_mapper: Any, full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Return every ``interfaces wireguard`` entry with secrets masked."""
    raw_interfaces = (full_config.get("interfaces") or {}).get("wireguard") or {}
    interfaces = [_parse_interface(name, raw or {}) for name, raw in raw_interfaces.items()]
    return {"interfaces": interfaces, "total": len(interfaces)}
