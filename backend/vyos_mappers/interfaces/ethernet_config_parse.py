"""Config walk for ``interfaces ethernet``.

Returns plain dicts in the shape the ethernet client type declares; the router
builds its response models from them. Every section is always present (empty
lists, ``None`` values and ``False`` flags when unset), so the screen diffs an
edit against the same shape whether or not the device holds the node.
"""

from typing import TYPE_CHECKING, Any, Dict, List, Optional

if TYPE_CHECKING:
    from .ethernet import EthernetInterfaceMapper

MASKED_SECRET = "***"

COALESCE_FLAGS = ("adaptive-rx", "adaptive-tx", "cqe-mode-rx", "cqe-mode-tx")
COALESCE_VALUES = (
    "pkt-rate-high", "pkt-rate-low", "rx-frame-high", "rx-frame-low", "rx-frames", "rx-frames-irq",
    "rx-usecs", "rx-usecs-high", "rx-usecs-irq", "rx-usecs-low", "sample-interval", "stats-block-usecs",
    "tx-aggr-max-bytes", "tx-aggr-max-frames", "tx-aggr-time-usecs", "tx-frame-high", "tx-frame-low",
    "tx-frames", "tx-frames-irq", "tx-usecs", "tx-usecs-high", "tx-usecs-irq", "tx-usecs-low",
)
OFFLOAD_FLAGS = ("gro", "gso", "hw-tc-offload", "lro", "rfs", "rps", "rx", "sg", "tso")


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


def _value(config: Dict[str, Any], key: str) -> Optional[str]:
    value = config.get(key)
    return value if isinstance(value, str) else None


def _key(name: str) -> str:
    return name.replace("-", "_")


def _dhcp_options(config: Dict[str, Any]) -> Dict[str, Any]:
    dhcp = _section(config, "dhcp-options")
    return {
        "client_id": _value(dhcp, "client-id"),
        "default_route_distance": _value(dhcp, "default-route-distance"),
        "host_name": _value(dhcp, "host-name"),
        "mtu": "mtu" in dhcp,
        "no_default_route": "no-default-route" in dhcp,
        "reject": _as_list(dhcp.get("reject")),
        "user_class": _value(dhcp, "user-class"),
        "vendor_class_id": _value(dhcp, "vendor-class-id"),
    }


def _prefix_delegations(dhcpv6: Dict[str, Any]) -> List[Dict[str, Any]]:
    out = []
    for pd_id, pd in _section(dhcpv6, "pd").items():
        pd = pd if isinstance(pd, dict) else {}
        interfaces = []
        for name, iface in _section(pd, "interface").items():
            iface = iface if isinstance(iface, dict) else {}
            interfaces.append({
                "name": name,
                "address": _value(iface, "address"),
                "sla_id": _value(iface, "sla-id"),
            })
        out.append({"id": str(pd_id), "length": _value(pd, "length"), "interfaces": interfaces})
    return out


def _dhcpv6_options(config: Dict[str, Any]) -> Dict[str, Any]:
    dhcpv6 = _section(config, "dhcpv6-options")
    return {
        "duid": _value(dhcpv6, "duid"),
        "no_release": "no-release" in dhcpv6,
        "no_request_dns": "no-request-dns" in dhcpv6,
        "no_request_domain_name": "no-request-domain-name" in dhcpv6,
        "parameters_only": "parameters-only" in dhcpv6,
        "rapid_commit": "rapid-commit" in dhcpv6,
        "temporary": "temporary" in dhcpv6,
        "pd": _prefix_delegations(dhcpv6),
    }


def _ip(config: Dict[str, Any]) -> Dict[str, Any]:
    ip = _section(config, "ip")
    return {
        "adjust_mss": _value(ip, "adjust-mss"),
        "arp_cache_timeout": _value(ip, "arp-cache-timeout"),
        "disable_arp_filter": "disable-arp-filter" in ip,
        "disable_forwarding": "disable-forwarding" in ip,
        "enable_arp_accept": "enable-arp-accept" in ip,
        "enable_arp_announce": "enable-arp-announce" in ip,
        "enable_arp_ignore": "enable-arp-ignore" in ip,
        "enable_directed_broadcast": "enable-directed-broadcast" in ip,
        "enable_proxy_arp": "enable-proxy-arp" in ip,
        "proxy_arp_pvlan": "proxy-arp-pvlan" in ip,
        "source_validation": _value(ip, "source-validation"),
    }


def _ipv6(config: Dict[str, Any]) -> Dict[str, Any]:
    ipv6 = _section(config, "ipv6")
    address = _section(ipv6, "address")
    return {
        "accept_dad": _value(ipv6, "accept-dad"),
        "address_autoconf": "autoconf" in address,
        "address_eui64": _as_list(address.get("eui64")),
        "address_interface_identifier": _value(address, "interface-identifier"),
        "address_no_default_link_local": "no-default-link-local" in address,
        "adjust_mss": _value(ipv6, "adjust-mss"),
        "base_reachable_time": _value(ipv6, "base-reachable-time"),
        "disable_forwarding": "disable-forwarding" in ipv6,
        "dup_addr_detect_transmits": _value(ipv6, "dup-addr-detect-transmits"),
        "source_validation": _value(ipv6, "source-validation"),
    }


def _mirror(config: Dict[str, Any]) -> Dict[str, Any]:
    mirror = _section(config, "mirror")
    return {
        # A bare `mirror {}` left by deleting both leaves still exists; the
        # screen deletes that node by this flag.
        "configured": "mirror" in config,
        "ingress": _value(mirror, "ingress"),
        "egress": _value(mirror, "egress"),
    }


def _common(config: Dict[str, Any]) -> Dict[str, Any]:
    """Leaves the interface and every vif, vif-s and vif-c share."""
    return {
        "addresses": _as_list(config.get("address")),
        "description": _value(config, "description"),
        "mtu": _value(config, "mtu"),
        "mac": _value(config, "mac"),
        "vrf": _value(config, "vrf"),
        "disable": "disable" in config,
        "disable_link_detect": "disable-link-detect" in config,
        "redirect": _value(config, "redirect"),
        "mirror": _mirror(config),
        "dhcp_options": _dhcp_options(config),
        "dhcpv6_options": _dhcpv6_options(config),
        "ip": _ip(config),
        "ipv6": _ipv6(config),
    }


def _vif(vlan_id: str, config: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "vlan_id": str(vlan_id),
        **_common(config),
        "egress_qos": _value(config, "egress-qos"),
        "ingress_qos": _value(config, "ingress-qos"),
    }


def _vif_c(vlan_id: str, config: Dict[str, Any]) -> Dict[str, Any]:
    return {"vlan_id": str(vlan_id), **_common(config)}


def _vif_s(vlan_id: str, config: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "vlan_id": str(vlan_id),
        **_common(config),
        "protocol": _value(config, "protocol"),
        "vif_c": [
            _vif_c(c_id, c_conf if isinstance(c_conf, dict) else {})
            for c_id, c_conf in _section(config, "vif-c").items()
        ],
    }


def _interface(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    offload = _section(config, "offload")
    ring = _section(config, "ring-buffer")
    coalesce = _section(config, "interrupt-coalescing")
    eapol = _section(config, "eapol")
    evpn = _section(config, "evpn")
    return {
        "name": name,
        "type": "ethernet",
        **_common(config),
        "hw_id": _value(config, "hw-id"),
        "duplex": _value(config, "duplex"),
        "speed": _value(config, "speed"),
        "disable_flow_control": "disable-flow-control" in config,
        "offload": {_key(flag): flag in offload for flag in OFFLOAD_FLAGS},
        "ring_buffer": {"rx": _value(ring, "rx"), "tx": _value(ring, "tx")},
        "switchdev": "switchdev" in config,
        "interrupt_coalescing": {
            **{_key(flag): flag in coalesce for flag in COALESCE_FLAGS},
            **{_key(leaf): _value(coalesce, leaf) for leaf in COALESCE_VALUES},
        },
        "eapol": {
            # A bare `eapol {}` fails verify (it needs a certificate); the
            # screen removes the whole node by this flag.
            "configured": "eapol" in config,
            "ca_certificate": _as_list(eapol.get("ca-certificate")),
            "certificate": _value(eapol, "certificate"),
            "passphrase": MASKED_SECRET if eapol.get("passphrase") else None,
        },
        "evpn": {"uplink": "uplink" in evpn},
        "vif": [
            _vif(vlan_id, vif if isinstance(vif, dict) else {})
            for vlan_id, vif in _section(config, "vif").items()
        ],
        "vif_s": [
            _vif_s(vlan_id, vif_s if isinstance(vif_s, dict) else {})
            for vlan_id, vif_s in _section(config, "vif-s").items()
        ],
    }


def parse_config(_mapper: "EthernetInterfaceMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Every ethernet interface with its sub-interfaces, plus counts by VRF."""
    raw = _section(_section(full_config, "interfaces"), "ethernet")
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
