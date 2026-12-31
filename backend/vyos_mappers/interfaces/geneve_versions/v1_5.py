"""
GENEVE Interface Mapper - VyOS 1.5

VyOS 1.5 adds support for:
- ipv6 address interface-identifier (SLAAC interface identifier)
- an IPv6 network address (all-zero host bits) as an interface address
"""

from typing import List
from ..geneve import GeneveInterfaceMapper


class GeneveMapper_v1_5(GeneveInterfaceMapper):
    """VyOS 1.5 geneve interface mapper with additional features."""

    def address_allows_ipv6_network(self) -> bool:
        """1.5 validates ``address`` as ``interface-address`` (2001:db8::/64 commits)."""
        return True

    # --- IPv6 address interface-identifier - VyOS 1.5 only ---
    def get_ipv6_address_interface_identifier(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "interface-identifier", value]

    def get_ipv6_address_interface_identifier_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "interface-identifier"]
