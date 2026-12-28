"""Config walk for ``interfaces ethernet``.

Returns plain dicts in the shape the ethernet client type declares; the router
builds its response models from them. Every section is always present (empty
lists, ``None`` values and ``False`` flags when unset), so the screen diffs an
edit against the same shape whether or not the device holds the node.
"""

from typing import TYPE_CHECKING, Any, Dict, List, Optional

from ..masked_secret import MASKED_SECRET

if TYPE_CHECKING:
    from .ethernet import EthernetInterfaceMapper


COALESCE_FLAGS = ("adaptive-rx", "adaptive-tx", "cqe-mode-rx", "cqe-mode-tx")
COALESCE_VALUES = (
    "pkt-rate-high", "pkt-rate-low", "rx-frame-high", "rx-frame-low", "rx-frames", "rx-frames-irq",
    "rx-usecs", "rx-usecs-high", "rx-usecs-irq", "rx-usecs-low", "sample-interval", "stats-block-usecs",
    "tx-aggr-max-bytes", "tx-aggr-max-frames", "tx-aggr-time-usecs", "tx-frame-high", "tx-frame-low",
    "tx-frames", "tx-frames-irq", "tx-usecs", "tx-usecs-high", "tx-usecs-irq", "tx-usecs-low",
)
OFFLOAD_FLAGS = ("gro", "gso", "hw-tc-offload", "lro", "rfs", "rps", "rx", "sg", "tso")


def config_list(value: Any) -> List[str]:
    """A ``multi:`` leaf: one value comes back as a string, several as a list."""
    if isinstance(value, list):
        return [str(v) for v in value]
    if isinstance(value, str):
        return [value]
    return []


def config_section(config: Dict[str, Any], key: str) -> Dict[str, Any]:
    value = config.get(key)
    return value if isinstance(value, dict) else {}


def config_value(config: Dict[str, Any], key: str) -> Optional[str]:
    value = config.get(key)
    return value if isinstance(value, str) else None


def _key(name: str) -> str:
    return name.replace("-", "_")


def parse_dhcp_options(config: Dict[str, Any]) -> Dict[str, Any]:
    dhcp = config_section(config, "dhcp-options")
    return {
        "client_id": config_value(dhcp, "client-id"),
        "default_route_distance": config_value(dhcp, "default-route-distance"),
        "host_name": config_value(dhcp, "host-name"),
        "mtu": "mtu" in dhcp,
        "no_default_route": "no-default-route" in dhcp,
        "reject": config_list(dhcp.get("reject")),
        "user_class": config_value(dhcp, "user-class"),
        "vendor_class_id": config_value(dhcp, "vendor-class-id"),
    }


def _prefix_delegations(dhcpv6: Dict[str, Any]) -> List[Dict[str, Any]]:
    out = []
    for pd_id, pd in config_section(dhcpv6, "pd").items():
        pd = pd if isinstance(pd, dict) else {}
        interfaces = []
        for name, iface in config_section(pd, "interface").items():
            iface = iface if isinstance(iface, dict) else {}
            interfaces.append({
                "name": name,
                "address": config_value(iface, "address"),
                "sla_id": config_value(iface, "sla-id"),
            })
        out.append({"id": str(pd_id), "length": config_value(pd, "length"), "interfaces": interfaces})
    return out


def parse_dhcpv6_options(config: Dict[str, Any]) -> Dict[str, Any]:
    dhcpv6 = config_section(config, "dhcpv6-options")
    return {
        "duid": config_value(dhcpv6, "duid"),
        "no_release": "no-release" in dhcpv6,
        "no_request_dns": "no-request-dns" in dhcpv6,
        "no_request_domain_name": "no-request-domain-name" in dhcpv6,
        "parameters_only": "parameters-only" in dhcpv6,
        "rapid_commit": "rapid-commit" in dhcpv6,
        "temporary": "temporary" in dhcpv6,
        "pd": _prefix_delegations(dhcpv6),
    }


def parse_ip(config: Dict[str, Any]) -> Dict[str, Any]:
    ip = config_section(config, "ip")
    return {
        "adjust_mss": config_value(ip, "adjust-mss"),
        "arp_cache_timeout": config_value(ip, "arp-cache-timeout"),
        "disable_arp_filter": "disable-arp-filter" in ip,
        "disable_forwarding": "disable-forwarding" in ip,
        "enable_arp_accept": "enable-arp-accept" in ip,
        "enable_arp_announce": "enable-arp-announce" in ip,
        "enable_arp_ignore": "enable-arp-ignore" in ip,
        "enable_directed_broadcast": "enable-directed-broadcast" in ip,
        "enable_proxy_arp": "enable-proxy-arp" in ip,
        "proxy_arp_pvlan": "proxy-arp-pvlan" in ip,
        "source_validation": config_value(ip, "source-validation"),
    }


def parse_ipv6(config: Dict[str, Any]) -> Dict[str, Any]:
    ipv6 = config_section(config, "ipv6")
    address = config_section(ipv6, "address")
    return {
        "accept_dad": config_value(ipv6, "accept-dad"),
        "address_autoconf": "autoconf" in address,
        "address_eui64": config_list(address.get("eui64")),
        "address_interface_identifier": config_value(address, "interface-identifier"),
        "address_no_default_link_local": "no-default-link-local" in address,
        "adjust_mss": config_value(ipv6, "adjust-mss"),
        "base_reachable_time": config_value(ipv6, "base-reachable-time"),
        "disable_forwarding": "disable-forwarding" in ipv6,
        "dup_addr_detect_transmits": config_value(ipv6, "dup-addr-detect-transmits"),
        "source_validation": config_value(ipv6, "source-validation"),
    }


def parse_mirror(config: Dict[str, Any]) -> Dict[str, Any]:
    mirror = config_section(config, "mirror")
    return {
        # A bare `mirror {}` left by deleting both leaves still exists; the
        # screen deletes that node by this flag.
        "configured": "mirror" in config,
        "ingress": config_value(mirror, "ingress"),
        "egress": config_value(mirror, "egress"),
    }


def parse_eapol(config: Dict[str, Any]) -> Dict[str, Any]:
    eapol = config_section(config, "eapol")
    return {
        # A bare `eapol {}` fails verify (it needs a certificate); the
        # screen removes the whole node by this flag.
        "configured": "eapol" in config,
        "ca_certificate": config_list(eapol.get("ca-certificate")),
        "certificate": config_value(eapol, "certificate"),
        "passphrase": MASKED_SECRET if eapol.get("passphrase") else None,
    }


def parse_common(config: Dict[str, Any]) -> Dict[str, Any]:
    """Leaves the interface and every vif, vif-s and vif-c share."""
    return {
        "addresses": config_list(config.get("address")),
        "description": config_value(config, "description"),
        "mtu": config_value(config, "mtu"),
        "mac": config_value(config, "mac"),
        "vrf": config_value(config, "vrf"),
        "disable": "disable" in config,
        "disable_link_detect": "disable-link-detect" in config,
        "redirect": config_value(config, "redirect"),
        "mirror": parse_mirror(config),
        "dhcp_options": parse_dhcp_options(config),
        "dhcpv6_options": parse_dhcpv6_options(config),
        "ip": parse_ip(config),
        "ipv6": parse_ipv6(config),
    }


def parse_vif(vlan_id: str, config: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "vlan_id": str(vlan_id),
        **parse_common(config),
        "egress_qos": config_value(config, "egress-qos"),
        "ingress_qos": config_value(config, "ingress-qos"),
    }


def _vif_c(vlan_id: str, config: Dict[str, Any]) -> Dict[str, Any]:
    return {"vlan_id": str(vlan_id), **parse_common(config)}


def parse_vif_s(vlan_id: str, config: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "vlan_id": str(vlan_id),
        **parse_common(config),
        "protocol": config_value(config, "protocol"),
        "vif_c": [
            _vif_c(c_id, c_conf if isinstance(c_conf, dict) else {})
            for c_id, c_conf in config_section(config, "vif-c").items()
        ],
    }


def _interface(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    offload = config_section(config, "offload")
    ring = config_section(config, "ring-buffer")
    coalesce = config_section(config, "interrupt-coalescing")
    evpn = config_section(config, "evpn")
    return {
        "name": name,
        "type": "ethernet",
        **parse_common(config),
        "hw_id": config_value(config, "hw-id"),
        "duplex": config_value(config, "duplex"),
        "speed": config_value(config, "speed"),
        "disable_flow_control": "disable-flow-control" in config,
        "offload": {_key(flag): flag in offload for flag in OFFLOAD_FLAGS},
        "ring_buffer": {"rx": config_value(ring, "rx"), "tx": config_value(ring, "tx")},
        "switchdev": "switchdev" in config,
        "interrupt_coalescing": {
            **{_key(flag): flag in coalesce for flag in COALESCE_FLAGS},
            **{_key(leaf): config_value(coalesce, leaf) for leaf in COALESCE_VALUES},
        },
        "eapol": parse_eapol(config),
        "evpn": {"uplink": "uplink" in evpn},
        "vif": [
            parse_vif(vlan_id, vif if isinstance(vif, dict) else {})
            for vlan_id, vif in config_section(config, "vif").items()
        ],
        "vif_s": [
            parse_vif_s(vlan_id, vif_s if isinstance(vif_s, dict) else {})
            for vlan_id, vif_s in config_section(config, "vif-s").items()
        ],
    }


def parse_config(_mapper: "EthernetInterfaceMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Every ethernet interface with its sub-interfaces, plus counts by VRF."""
    raw = config_section(config_section(full_config, "interfaces"), "ethernet")
    interfaces = [
        _interface(name, config if isinstance(config, dict) else {})
        for name, config in raw.items()
    ]
    by_vrf: Dict[str, int] = {}
    for interface in interfaces:
        if interface["vrf"]:
            by_vrf[interface["vrf"]] = by_vrf.get(interface["vrf"], 0) + 1
    return {
        "interfaces": interfaces,
        "total": len(interfaces),
        "by_type": {"ethernet": len(interfaces)},
        "by_vrf": by_vrf,
    }
