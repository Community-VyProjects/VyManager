"""Factory for the DHCPv6 server mapper.

Both labs have version-only nodes, so each version has its subclass. A rolling
string is 1.5. Only a string that contains ``1.4`` is 1.4.
"""

from ..dhcpv6_server import DHCPv6ServerMapper
from .v1_4 import DHCPv6ServerMapperV1_4
from .v1_5 import DHCPv6ServerMapperV1_5


def get_dhcpv6_server_mapper(version: str) -> DHCPv6ServerMapper:
    """Return the 1.4 subclass on a 1.4 device, else the 1.5 subclass."""
    if "1.4" in version:
        return DHCPv6ServerMapperV1_4(version)
    return DHCPv6ServerMapperV1_5(version)


__all__ = ["DHCPv6ServerMapperV1_4", "DHCPv6ServerMapperV1_5", "get_dhcpv6_server_mapper"]
