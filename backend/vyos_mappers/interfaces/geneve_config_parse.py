"""Config walk for ``interfaces geneve``.

Returns plain dicts in the shape the geneve client type declares; the router
builds its response models from them. A valueless flag is ``True`` when set
and ``None`` when absent.
"""

from typing import TYPE_CHECKING, Any, Dict, List, Optional

if TYPE_CHECKING:
    from .geneve import GeneveInterfaceMapper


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


def _flag(config: Dict[str, Any], key: str) -> Optional[bool]:
    return True if key in config else None


def _parse_interface(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    ip = _section(config, "ip")
    ipv6 = _section(config, "ipv6")
    ipv6_address = _section(ipv6, "address")
    mirror = _section(config, "mirror")
    parameters = _section(config, "parameters")
    parameters_ip = _section(parameters, "ip")
    parameters_ipv6 = _section(parameters, "ipv6")
    return {
        "name": name,
        "type": "geneve",
        "addresses": _as_list(config.get("address")),
        "description": config.get("description"),
        "vrf": config.get("vrf"),
        "mtu": config.get("mtu"),
        "mac": config.get("mac"),
        "disable": _flag(config, "disable"),
        "remote": config.get("remote"),
        "vni": config.get("vni"),
        "port": config.get("port"),
        "parameters_ip_df": parameters_ip.get("df"),
        "parameters_ip_tos": parameters_ip.get("tos"),
        "parameters_ip_ttl": parameters_ip.get("ttl"),
        "parameters_ip_innerproto": _flag(parameters_ip, "innerproto"),
        "parameters_ipv6_flowlabel": parameters_ipv6.get("flowlabel"),
        "ip_adjust_mss": ip.get("adjust-mss"),
        "ip_arp_cache_timeout": ip.get("arp-cache-timeout"),
        "ip_disable_arp_filter": _flag(ip, "disable-arp-filter"),
        "ip_disable_forwarding": _flag(ip, "disable-forwarding"),
        "ip_enable_arp_accept": _flag(ip, "enable-arp-accept"),
        "ip_enable_arp_announce": _flag(ip, "enable-arp-announce"),
        "ip_enable_arp_ignore": _flag(ip, "enable-arp-ignore"),
        "ip_enable_directed_broadcast": _flag(ip, "enable-directed-broadcast"),
        "ip_enable_proxy_arp": _flag(ip, "enable-proxy-arp"),
        "ip_proxy_arp_pvlan": _flag(ip, "proxy-arp-pvlan"),
        "ip_source_validation": ip.get("source-validation"),
        "ipv6_accept_dad": ipv6.get("accept-dad"),
        "ipv6_adjust_mss": ipv6.get("adjust-mss"),
        "ipv6_base_reachable_time": ipv6.get("base-reachable-time"),
        "ipv6_disable_forwarding": _flag(ipv6, "disable-forwarding"),
        "ipv6_dup_addr_detect_transmits": ipv6.get("dup-addr-detect-transmits"),
        "ipv6_source_validation": ipv6.get("source-validation"),
        "ipv6_address_autoconf": _flag(ipv6_address, "autoconf"),
        "ipv6_address_eui64": _as_list(ipv6_address.get("eui64")),
        "ipv6_address_no_default_link_local": _flag(ipv6_address, "no-default-link-local"),
        # VyOS 1.5 only; absent on 1.4.
        "ipv6_address_interface_identifier": ipv6_address.get("interface-identifier"),
        "mirror_ingress": mirror.get("ingress"),
        "mirror_egress": mirror.get("egress"),
        "redirect": config.get("redirect"),
    }


def parse_config(_mapper: "GeneveInterfaceMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Every geneve interface, with totals by type and by VRF."""
    geneve_tree = _section(_section(full_config, "interfaces"), "geneve")

    interfaces: List[Dict[str, Any]] = []
    by_vrf: Dict[str, int] = {}
    for name, config in geneve_tree.items():
        if not isinstance(config, dict):
            continue
        interface = _parse_interface(name, config)
        interfaces.append(interface)
        vrf = interface["vrf"]
        if vrf:
            by_vrf[vrf] = by_vrf.get(vrf, 0) + 1

    return {
        "interfaces": interfaces,
        "total": len(interfaces),
        "by_type": {"geneve": len(interfaces)},
        "by_vrf": by_vrf,
    }
