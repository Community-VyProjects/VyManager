"""Config walk for ``interfaces pppoe``.

Returns plain dicts in the shape the pppoe client type declares; the router
builds its response models from them.
"""

from typing import TYPE_CHECKING, Any, Dict, List, Optional

from ..masked_secret import MASKED_SECRET

if TYPE_CHECKING:
    from .pppoe import PppoeInterfaceMapper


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


def _parse_pd(dhcpv6: Dict[str, Any]) -> List[Dict[str, Any]]:
    """``dhcpv6-options pd <instance>`` with its delegated interfaces."""
    instances: List[Dict[str, Any]] = []
    for instance, raw in _section(dhcpv6, "pd").items():
        pd = raw if isinstance(raw, dict) else {}
        delegated = _section(pd, "interface")
        interfaces = [
            {
                "name": name,
                "address": _section(delegated, name).get("address"),
                "sla_id": _section(delegated, name).get("sla-id"),
            }
            for name in delegated
        ]
        instances.append({"instance": instance, "length": pd.get("length"), "interfaces": interfaces})
    return instances


def _parse_authentication(config: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Username and a masked password; the stored password never leaves the backend."""
    auth = _section(config, "authentication")
    if not auth:
        return None
    return {
        "username": auth.get("username"),
        "password": MASKED_SECRET if auth.get("password") else None,
    }


def _parse_dhcpv6_options(config: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    dhcpv6 = _section(config, "dhcpv6-options")
    if not dhcpv6:
        return None
    return {
        "duid": dhcpv6.get("duid"),
        "no_release": "no-release" in dhcpv6,
        # VyOS 1.5 only; absent on 1.4.
        "no_request_dns": "no-request-dns" in dhcpv6,
        "no_request_domain_name": "no-request-domain-name" in dhcpv6,
        "parameters_only": "parameters-only" in dhcpv6,
        "rapid_commit": "rapid-commit" in dhcpv6,
        "temporary": "temporary" in dhcpv6,
        "pd": _parse_pd(dhcpv6),
    }


def _parse_interface(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    ip = _section(config, "ip")
    ipv6 = _section(config, "ipv6")
    ipv6_address = _section(ipv6, "address")
    mirror = _section(config, "mirror")
    return {
        "name": name,
        "type": "pppoe",
        "description": config.get("description"),
        "disabled": "disable" in config,
        "access_concentrator": config.get("access-concentrator"),
        "service_name": config.get("service-name"),
        "source_interface": config.get("source-interface"),
        "vrf": config.get("vrf"),
        "redirect": config.get("redirect"),
        "connect_on_demand": "connect-on-demand" in config,
        "default_route_distance": config.get("default-route-distance"),
        "no_default_route": "no-default-route" in config,
        "no_peer_dns": "no-peer-dns" in config,
        "holdoff": config.get("holdoff"),
        "idle_timeout": config.get("idle-timeout"),
        "host_uniq": config.get("host-uniq"),
        "mtu": config.get("mtu"),
        "mru": config.get("mru"),
        "local_address": config.get("local-address"),
        "remote_address": config.get("remote-address"),
        # VyOS 1.5 only (`address dhcpv6`); absent on 1.4.
        "addresses": _as_list(config.get("address")),
        "authentication": _parse_authentication(config),
        "dhcpv6_options": _parse_dhcpv6_options(config),
        "ip": {
            "adjust_mss": ip.get("adjust-mss"),
            "disable_forwarding": "disable-forwarding" in ip,
            "source_validation": ip.get("source-validation"),
        },
        "ipv6": {
            "adjust_mss": ipv6.get("adjust-mss"),
            "disable_forwarding": "disable-forwarding" in ipv6,
            "address_autoconf": "autoconf" in ipv6_address,
            # VyOS 1.5 only; absent on 1.4.
            "address_interface_identifier": ipv6_address.get("interface-identifier"),
        },
        # Deleting both mirror leaves leaves a bare `mirror {}` that still
        # blocks redirect; the screen deletes that node by this flag.
        "mirror_configured": "mirror" in config,
        "mirror_ingress": mirror.get("ingress"),
        "mirror_egress": mirror.get("egress"),
    }


def parse_config(_mapper: "PppoeInterfaceMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Every pppoe interface, with the total."""
    pppoe_tree = _section(_section(full_config, "interfaces"), "pppoe")
    interfaces = [
        _parse_interface(name, config)
        for name, config in pppoe_tree.items()
        if isinstance(config, dict)
    ]
    return {"interfaces": interfaces, "total": len(interfaces)}
