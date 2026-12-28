"""Config walk for ``interfaces macsec``.

Returns plain dicts in the shape the MACsec client type declares; the router
builds its response models from them.
"""

from typing import TYPE_CHECKING, Any, Dict, List

from ..masked_secret import MASKED_SECRET
from .ethernet_config_parse import (
    config_list,
    config_section,
    config_value,
    parse_dhcp_options,
    parse_ip,
    parse_ipv6,
)

if TYPE_CHECKING:
    from .macsec import MacsecInterfaceMapper


def _secret(value: Any) -> Any:
    """A stored CAK, static key or peer key reads back as the mask."""
    return MASKED_SECRET if value else None


def _parse_static_peers(static: Dict[str, Any]) -> List[Dict[str, Any]]:
    peers: List[Dict[str, Any]] = []
    for peer_name, peer in config_section(static, "peer").items():
        peer = peer if isinstance(peer, dict) else {}
        peers.append({
            "name": peer_name,
            "key": _secret(peer.get("key")),
            "mac": config_value(peer, "mac"),
            "disable": "disable" in peer,
        })
    return peers


def _parse_dhcpv6_pd(dhcpv6_options: Dict[str, Any]) -> Dict[str, Any]:
    pd: Dict[str, Any] = {}
    for pd_id, pd_config in config_section(dhcpv6_options, "pd").items():
        pd_config = pd_config if isinstance(pd_config, dict) else {}
        interfaces: Dict[str, Any] = {}
        for pd_iface, pd_iface_config in config_section(pd_config, "interface").items():
            pd_iface_config = pd_iface_config if isinstance(pd_iface_config, dict) else {}
            interfaces[pd_iface] = {
                "address": config_value(pd_iface_config, "address"),
                "sla_id": config_value(pd_iface_config, "sla-id"),
            }
        pd[pd_id] = {"length": config_value(pd_config, "length"), "interfaces": interfaces}
    return pd


def _parse_interface(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    mirror = config_section(config, "mirror")
    security = config_section(config, "security")
    mka = config_section(security, "mka")
    static = config_section(security, "static")
    dhcpv6_options = config_section(config, "dhcpv6-options")

    return {
        "name": name,
        "type": "macsec",
        "addresses": config_list(config.get("address")),
        "description": config_value(config, "description"),
        "disabled": "disable" in config,
        "mtu": config_value(config, "mtu"),
        "source_interface": config_value(config, "source-interface"),
        "vrf": config_value(config, "vrf"),
        "security": {
            "cipher": config_value(security, "cipher"),
            "encrypt": "encrypt" in security,
            "replay_window": config_value(security, "replay-window"),
            # A bare `mka {}` / `static {}` left by deleting its last leaf
            # still exists, so presence is key membership.
            "mka": {
                "cak": _secret(mka.get("cak")),
                "ckn": config_value(mka, "ckn"),
                "priority": config_value(mka, "priority"),
            } if "mka" in security else None,
            "static": {
                "key": _secret(static.get("key")),
                "peers": _parse_static_peers(static),
            } if "static" in security else None,
        },
        "ip": parse_ip(config),
        "ipv6": parse_ipv6(config),
        "dhcp_options": parse_dhcp_options(config) if "dhcp-options" in config else None,
        # MACsec keys `pd` by id (the client type is a record), unlike the
        # ethernet list, so the DHCPv6 walk stays here.
        "dhcpv6_options": {
            "duid": config_value(dhcpv6_options, "duid"),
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
        "mirror_ingress": config_value(mirror, "ingress"),
        "mirror_egress": config_value(mirror, "egress"),
        "redirect": config_value(config, "redirect"),
    }


def parse_config(_mapper: "MacsecInterfaceMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Every MACsec interface."""
    macsec_tree = config_section(config_section(full_config, "interfaces"), "macsec")

    interfaces: List[Dict[str, Any]] = []
    for name, config in macsec_tree.items():
        if not isinstance(config, dict):
            continue
        interfaces.append(_parse_interface(name, config))

    return {
        "interfaces": interfaces,
        "total": len(interfaces),
    }
