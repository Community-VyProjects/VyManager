"""Config walk for ``interfaces tunnel``.

Returns plain dicts in the shape the tunnel client type declares; the router
builds its response models from them.
"""

from typing import TYPE_CHECKING, Any, Dict, List

if TYPE_CHECKING:
    from .tunnel import TunnelInterfaceMapper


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


def _parse_interface(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    ip = _section(config, "ip")
    ipv6 = _section(config, "ipv6")
    ipv6_address = _section(ipv6, "address")
    mirror = _section(config, "mirror")
    parameters = _section(config, "parameters")
    erspan = _section(parameters, "erspan")
    params_ip = _section(parameters, "ip")
    params_ipv6 = _section(parameters, "ipv6")
    return {
        "name": name,
        "type": "tunnel",
        "encapsulation": config.get("encapsulation"),
        "remote": config.get("remote"),
        "source_address": config.get("source-address"),
        "source_interface": config.get("source-interface"),
        "addresses": _as_list(config.get("address")),
        "description": config.get("description"),
        "mtu": config.get("mtu"),
        "disable": "disable" in config,
        "disable_link_detect": "disable-link-detect" in config,
        "enable_multicast": "enable-multicast" in config,
        "vrf": config.get("vrf"),
        "sixrd_prefix": config.get("6rd-prefix"),
        "sixrd_relay_prefix": config.get("6rd-relay-prefix"),
        "redirect": config.get("redirect"),
        # Deleting both mirror leaves leaves a bare `mirror {}` that still
        # blocks redirect; the screen deletes that node by this flag.
        "mirror_configured": "mirror" in config,
        "mirror_ingress": mirror.get("ingress"),
        "mirror_egress": mirror.get("egress"),
        "ip_adjust_mss": ip.get("adjust-mss"),
        "ip_arp_cache_timeout": ip.get("arp-cache-timeout"),
        "ip_disable_arp_filter": "disable-arp-filter" in ip,
        "ip_disable_forwarding": "disable-forwarding" in ip,
        "ip_enable_arp_accept": "enable-arp-accept" in ip,
        "ip_enable_arp_announce": "enable-arp-announce" in ip,
        "ip_enable_arp_ignore": "enable-arp-ignore" in ip,
        "ip_enable_directed_broadcast": "enable-directed-broadcast" in ip,
        "ip_enable_proxy_arp": "enable-proxy-arp" in ip,
        "ip_proxy_arp_pvlan": "proxy-arp-pvlan" in ip,
        "ip_source_validation": ip.get("source-validation"),
        "ipv6_accept_dad": ipv6.get("accept-dad"),
        "ipv6_address_autoconf": "autoconf" in ipv6_address,
        "ipv6_address_eui64": _as_list(ipv6_address.get("eui64")),
        "ipv6_address_no_default_link_local": "no-default-link-local" in ipv6_address,
        "ipv6_adjust_mss": ipv6.get("adjust-mss"),
        "ipv6_base_reachable_time": ipv6.get("base-reachable-time"),
        "ipv6_disable_forwarding": "disable-forwarding" in ipv6,
        "ipv6_dup_addr_detect_transmits": ipv6.get("dup-addr-detect-transmits"),
        "ipv6_source_validation": ipv6.get("source-validation"),
        "parameters_erspan_direction": erspan.get("direction"),
        "parameters_erspan_hw_id": erspan.get("hw-id"),
        "parameters_erspan_index": erspan.get("index"),
        "parameters_erspan_version": erspan.get("version"),
        "parameters_ip_ignore_df": "ignore-df" in params_ip,
        "parameters_ip_key": params_ip.get("key"),
        "parameters_ip_no_pmtu_discovery": "no-pmtu-discovery" in params_ip,
        "parameters_ip_tos": params_ip.get("tos"),
        "parameters_ip_ttl": params_ip.get("ttl"),
        "parameters_ipv6_encaplimit": params_ipv6.get("encaplimit"),
        "parameters_ipv6_flowlabel": params_ipv6.get("flowlabel"),
        "parameters_ipv6_hoplimit": params_ipv6.get("hoplimit"),
        "parameters_ipv6_tclass": params_ipv6.get("tclass"),
    }


def parse_config(_mapper: "TunnelInterfaceMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Every tunnel interface."""
    tunnel_tree = _section(_section(full_config, "interfaces"), "tunnel")

    interfaces: List[Dict[str, Any]] = []
    for name, config in tunnel_tree.items():
        interfaces.append(_parse_interface(name, config if isinstance(config, dict) else {}))

    return {"interfaces": interfaces, "total": len(interfaces)}
