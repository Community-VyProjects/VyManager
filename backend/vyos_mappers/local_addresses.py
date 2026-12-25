"""The router's own interface addresses, read from the ``interfaces`` tree."""

import ipaddress
from typing import Any, Dict, Iterator, List, Union

_VLAN_TAGS = ("vif", "vif-s", "vif-c")


def _section(config: Any, key: str) -> Dict[str, Any]:
    value = config.get(key) if isinstance(config, dict) else None
    return value if isinstance(value, dict) else {}


def _nodes(node: Dict[str, Any]) -> Iterator[Dict[str, Any]]:
    """An interface node and every VLAN below it (``vif``, ``vif-s``, ``vif-s <s> vif-c``)."""
    yield node
    for tag in _VLAN_TAGS:
        for child in _section(node, tag).values():
            if isinstance(child, dict):
                yield from _nodes(child)


def local_addresses(interfaces: Any) -> List[str]:
    """Static IPv4 and IPv6 addresses of every interface, without the prefix length.

    ``interfaces`` is the ``interfaces`` node of the config. ``dhcp`` and
    ``dhcpv6`` are not addresses and are left out. IPv4 first, each family in
    numeric order, no duplicates.
    """
    found: set[Union[ipaddress.IPv4Address, ipaddress.IPv6Address]] = set()
    for by_name in (interfaces.values() if isinstance(interfaces, dict) else ()):
        for interface in (by_name.values() if isinstance(by_name, dict) else ()):
            for node in _nodes(interface if isinstance(interface, dict) else {}):
                raw = node.get("address")
                for value in raw if isinstance(raw, list) else [raw]:
                    if not isinstance(value, str) or "/" not in value:
                        continue
                    try:
                        found.add(ipaddress.ip_interface(value).ip)
                    except ValueError:
                        continue
    return [str(address) for address in sorted(found, key=lambda a: (a.version, int(a)))]
