"""Config walk for ``interfaces macsec``.

Returns plain dicts in the shape the MACsec client type declares; the router
builds its response models from them.
"""

from typing import TYPE_CHECKING, Any, Dict, List

if TYPE_CHECKING:
    from .macsec import MacsecInterfaceMapper

# The config response never returns key material: a stored CAK, static key or
# peer key reads back as this mask, and the client skips it on save.
MASKED_SECRET = "***"


def _as_list(value: Any) -> List[str]:
    """A ``multi:`` leaf: one value comes back as a string, several as a list."""
    if isinstance(value, list):
        return [str(v) for v in value]
    if isinstance(value, str):
        return [value]
    return []


def _section(config: Dict[str, Any], key: str) -> Dict[str, Any]:
    value = config.get(key)
    return value if isinstance(value, dict) else {}


def _secret(value: Any) -> Any:
    return MASKED_SECRET if value else None


def _parse_static_peers(static: Dict[str, Any]) -> List[Dict[str, Any]]:
    peers: List[Dict[str, Any]] = []
    for peer_name, peer in _section(static, "peer").items():
        peer = peer if isinstance(peer, dict) else {}
        peers.append({
            "name": peer_name,
            "key": _secret(peer.get("key")),
            "mac": peer.get("mac"),
            "disable": "disable" in peer,
        })
    return peers


def _parse_dhcpv6_pd(dhcpv6_options: Dict[str, Any]) -> Dict[str, Any]:
    pd: Dict[str, Any] = {}
    for pd_id, pd_config in _section(dhcpv6_options, "pd").items():
        pd_config = pd_config if isinstance(pd_config, dict) else {}
        interfaces: Dict[str, Any] = {}
        for pd_iface, pd_iface_config in _section(pd_config, "interface").items():
            pd_iface_config = pd_iface_config if isinstance(pd_iface_config, dict) else {}
            interfaces[pd_iface] = {
                "address": pd_iface_config.get("address"),
                "sla_id": pd_iface_config.get("sla-id"),
            }
        pd[pd_id] = {"length": pd_config.get("length"), "interfaces": interfaces}
    return pd


def _parse_interface(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    ip = _section(config, "ip")
    ipv6 = _section(config, "ipv6")
    ipv6_address = _section(ipv6, "address")
    mirror = _section(config, "mirror")
    security = _section(config, "security")
    mka = _section(security, "mka")
    static = _section(security, "static")
    dhcp_options = _section(config, "dhcp-options")
    dhcpv6_options = _section(config, "dhcpv6-options")

    return {
        "name": name,
        "type": "macsec",
        "addresses": _as_list(config.get("address")),
        "description": config.get("description"),
        "disabled": "disable" in config,
        "mtu": config.get("mtu"),
        "source_interface": config.get("source-interface"),
        "vrf": config.get("vrf"),
        "security": {
            "cipher": security.get("cipher"),
            "encrypt": "encrypt" in security,
            "replay_window": security.get("replay-window"),
            # A bare `mka {}` / `static {}` left by deleting its last leaf
            # still exists, so presence is key membership.
            "mka": {
                "cak": _secret(mka.get("cak")),
                "ckn": mka.get("ckn"),
                "priority": mka.get("priority"),
            } if "mka" in security else None,
            "static": {
                "key": _secret(static.get("key")),
                "peers": _parse_static_peers(static),
            } if "static" in security else None,
        },
        "ip": {
            "adjust_mss": ip.get("adjust-mss"),
            "arp_cache_timeout": ip.get("arp-cache-timeout"),
            "disable_arp_filter": "disable-arp-filter" in ip,
            "disable_forwarding": "disable-forwarding" in ip,
            "enable_arp_accept": "enable-arp-accept" in ip,
            "enable_arp_announce": "enable-arp-announce" in ip,
            "enable_arp_ignore": "enable-arp-ignore" in ip,
            "enable_directed_broadcast": "enable-directed-broadcast" in ip,
            "enable_proxy_arp": "enable-proxy-arp" in ip,
            "proxy_arp_pvlan": "proxy-arp-pvlan" in ip,
            "source_validation": ip.get("source-validation"),
        },
        "ipv6": {
            "accept_dad": ipv6.get("accept-dad"),
            "address_autoconf": "autoconf" in ipv6_address,
            "address_eui64": _as_list(ipv6_address.get("eui64")),
            "address_no_default_link_local": "no-default-link-local" in ipv6_address,
            "address_interface_identifier": ipv6_address.get("interface-identifier"),
            "adjust_mss": ipv6.get("adjust-mss"),
            "base_reachable_time": ipv6.get("base-reachable-time"),
            "disable_forwarding": "disable-forwarding" in ipv6,
            "dup_addr_detect_transmits": ipv6.get("dup-addr-detect-transmits"),
            "source_validation": ipv6.get("source-validation"),
        },
        "dhcp_options": {
            "client_id": dhcp_options.get("client-id"),
            "default_route_distance": dhcp_options.get("default-route-distance"),
            "host_name": dhcp_options.get("host-name"),
            "mtu": "mtu" in dhcp_options,
            "no_default_route": "no-default-route" in dhcp_options,
            "reject": _as_list(dhcp_options.get("reject")),
            "user_class": dhcp_options.get("user-class"),
            "vendor_class_id": dhcp_options.get("vendor-class-id"),
        } if "dhcp-options" in config else None,
        "dhcpv6_options": {
            "duid": dhcpv6_options.get("duid"),
            "no_release": "no-release" in dhcpv6_options,
            "no_request_dns": "no-request-dns" in dhcpv6_options,
            "no_request_domain_name": "no-request-domain-name" in dhcpv6_options,
            "parameters_only": "parameters-only" in dhcpv6_options,
            "rapid_commit": "rapid-commit" in dhcpv6_options,
            "temporary": "temporary" in dhcpv6_options,
            "pd": _parse_dhcpv6_pd(dhcpv6_options),
        } if "dhcpv6-options" in config else None,
        # Deleting both mirror leaves leaves a bare `mirror {}` that still
        # blocks redirect; the screen deletes that node by this flag.
        "mirror_configured": "mirror" in config,
        "mirror_ingress": mirror.get("ingress"),
        "mirror_egress": mirror.get("egress"),
        "redirect": config.get("redirect"),
    }


def parse_config(_mapper: "MacsecInterfaceMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Every MACsec interface."""
    macsec_tree = _section(_section(full_config, "interfaces"), "macsec")

    interfaces: List[Dict[str, Any]] = []
    for name, config in macsec_tree.items():
        if not isinstance(config, dict):
            continue
        interfaces.append(_parse_interface(name, config))

    return {
        "interfaces": interfaces,
        "total": len(interfaces),
    }
