"""The router's own interface addresses, read from the ``interfaces`` tree."""

import ipaddress
from typing import Any, List, Union

from .interface_nodes import interface_nodes

def local_addresses(interfaces: Any) -> List[str]:
    """Static IPv4 and IPv6 addresses of every interface, without the prefix length.

    ``interfaces`` is the ``interfaces`` node of the config. ``dhcp`` and
    ``dhcpv6`` are not addresses and are left out. IPv4 first, each family in
    numeric order, no duplicates.
    """
    found: set[Union[ipaddress.IPv4Address, ipaddress.IPv6Address]] = set()
    for _name, _path, node in interface_nodes(interfaces):
        raw = node.get("address")
        for value in raw if isinstance(raw, list) else [raw]:
            if not isinstance(value, str) or "/" not in value:
                continue
            try:
                found.add(ipaddress.ip_interface(value).ip)
            except ValueError:
                continue
    return [str(address) for address in sorted(found, key=lambda a: (a.version, int(a)))]
