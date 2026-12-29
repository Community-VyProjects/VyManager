"""Config walk for ``interfaces vxlan``.

Returns plain dicts in the shape the vxlan client type declares; the router
builds its response models from them. The walk is the same on both versions:
a 1.5-only leaf is read when present.
"""

from typing import TYPE_CHECKING, Any, Dict, List

if TYPE_CHECKING:
    from .vxlan import VxlanInterfaceMapper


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


def _parse_vlan_to_vni(config: Dict[str, Any]) -> List[Dict[str, Any]]:
    """``vlan-to-vni <id>`` rows; a mapping with no leaf keeps its row."""
    mappings = _section(config, "vlan-to-vni")
    return [
        {
            "vlan_id": str(vlan_id),
            "vni": _section(mappings, vlan_id).get("vni"),
            "description": _section(mappings, vlan_id).get("description"),
        }
        for vlan_id in mappings
    ]


def _parse_interface(name: str, data: Dict[str, Any]) -> Dict[str, Any]:
    ip_data = _section(data, "ip")
    ipv6_data = _section(data, "ipv6")
    ipv6_addr_data = _section(ipv6_data, "address")
    mirror_data = _section(data, "mirror")
    params_data = _section(data, "parameters")
    params_ip_data = _section(params_data, "ip")
    params_ipv6_data = _section(params_data, "ipv6")

    return {
        "name": name,
        "addresses": _as_list(data.get("address")),
        "description": data.get("description"),
        "disabled": "disable" in data,
        "gpe": "gpe" in data,
        "group": data.get("group"),
        "ip": {
            "adjust_mss": ip_data.get("adjust-mss"),
            "arp_cache_timeout": ip_data.get("arp-cache-timeout"),
            "disable_arp_filter": "disable-arp-filter" in ip_data,
            "disable_forwarding": "disable-forwarding" in ip_data,
            "enable_arp_accept": "enable-arp-accept" in ip_data,
            "enable_arp_announce": "enable-arp-announce" in ip_data,
            "enable_arp_ignore": "enable-arp-ignore" in ip_data,
            "enable_directed_broadcast": "enable-directed-broadcast" in ip_data,
            "enable_proxy_arp": "enable-proxy-arp" in ip_data,
            "proxy_arp_pvlan": "proxy-arp-pvlan" in ip_data,
            "source_validation": ip_data.get("source-validation"),
        },
        "ipv6": {
            "accept_dad": ipv6_data.get("accept-dad"),
            "address": {
                "autoconf": "autoconf" in ipv6_addr_data,
                "eui64": _as_list(ipv6_addr_data.get("eui64")),
                "interface_identifier": ipv6_addr_data.get("interface-identifier"),
                "no_default_link_local": "no-default-link-local" in ipv6_addr_data,
            },
            "adjust_mss": ipv6_data.get("adjust-mss"),
            "base_reachable_time": ipv6_data.get("base-reachable-time"),
            "disable_forwarding": "disable-forwarding" in ipv6_data,
            "dup_addr_detect_transmits": ipv6_data.get("dup-addr-detect-transmits"),
            "source_validation": ipv6_data.get("source-validation"),
        },
        "mac": data.get("mac"),
        "mirror": {
            "egress": mirror_data.get("egress"),
            "ingress": mirror_data.get("ingress"),
        },
        "mirror_configured": "mirror" in data,
        "mtu": data.get("mtu"),
        "parameters": {
            "external": "external" in params_data,
            "ip": {
                "df": params_ip_data.get("df"),
                "tos": params_ip_data.get("tos"),
                "ttl": params_ip_data.get("ttl"),
            },
            "ipv6": {
                "flowlabel": params_ipv6_data.get("flowlabel"),
            },
            "neighbor_suppress": "neighbor-suppress" in params_data,
            "nolearning": "nolearning" in params_data,
            "vni_filter": "vni-filter" in params_data,
        },
        "port": data.get("port"),
        "redirect": data.get("redirect"),
        "remotes": _as_list(data.get("remote")),
        "source_address": data.get("source-address"),
        "source_interface": data.get("source-interface"),
        "vlan_to_vni": _parse_vlan_to_vni(data),
        "vni": data.get("vni"),
        "vrf": data.get("vrf"),
    }


def parse_config(_mapper: "VxlanInterfaceMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Every vxlan interface; a bare tag keeps its row."""
    vxlan_tree = _section(_section(full_config, "interfaces"), "vxlan")
    interfaces = [_parse_interface(name, _section(vxlan_tree, name)) for name in vxlan_tree]
    return {"interfaces": interfaces, "total": len(interfaces)}
