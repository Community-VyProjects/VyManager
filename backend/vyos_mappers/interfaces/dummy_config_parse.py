"""Config walk for ``interfaces dummy``.

Returns plain dicts in the shape the dummy client type declares; the router
builds its response models from them.
"""

from typing import TYPE_CHECKING, Any, Dict, List

if TYPE_CHECKING:
    from .dummy import DummyInterfaceMapper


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
    return {
        "name": name,
        "type": "dummy",
        "addresses": _as_list(config.get("address")),
        "description": config.get("description"),
        "vrf": config.get("vrf"),
        "mtu": config.get("mtu"),
        "disable": "disable" in config,
        "ip_disable_forwarding": "disable-forwarding" in ip,
        "ip_source_validation": ip.get("source-validation"),
        "ipv6_disable_forwarding": "disable-forwarding" in ipv6,
        "ipv6_address_eui64": _as_list(ipv6_address.get("eui64")),
        "ipv6_address_no_default_link_local": "no-default-link-local" in ipv6_address,
        # Deleting both mirror leaves leaves a bare `mirror {}` that still
        # blocks redirect; the screen deletes that node by this flag.
        "mirror_configured": "mirror" in config,
        "mirror_ingress": mirror.get("ingress"),
        "mirror_egress": mirror.get("egress"),
        "redirect": config.get("redirect"),
        # VyOS 1.5 only; absent on 1.4.
        "mac": config.get("mac"),
        "netns": config.get("netns"),
    }


def parse_config(_mapper: "DummyInterfaceMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Every dummy interface, plus the configured network namespace names.

    ``netns`` on a dummy interface is ``allowed: listNodes netns name``, so the
    screen picks from ``netns_names``. 1.4 has no ``netns`` tree; the list is
    then empty.
    """
    interfaces_tree = _section(full_config, "interfaces")
    dummy_tree = _section(interfaces_tree, "dummy")

    interfaces: List[Dict[str, Any]] = []
    by_vrf: Dict[str, int] = {}
    for name, config in dummy_tree.items():
        # A dummy with no leaves set comes back as `{}` (or None): it still exists.
        if config is None:
            config = {}
        if not isinstance(config, dict):
            continue
        interface = _parse_interface(name, config)
        interfaces.append(interface)
        vrf = interface["vrf"]
        if vrf:
            by_vrf[vrf] = by_vrf.get(vrf, 0) + 1

    netns_names = sorted(_section(_section(full_config, "netns"), "name"))

    return {
        "interfaces": interfaces,
        "total": len(interfaces),
        "by_type": {"dummy": len(interfaces)},
        "by_vrf": by_vrf,
        "netns_names": netns_names,
    }
