"""
Tunnel Interface Mapper - VyOS 1.5

VyOS 1.5 adds support for:
- an IPv6 network address (all-zero host bits) as an interface address
"""

from ..tunnel import TunnelInterfaceMapper


class TunnelMapper_v1_5(TunnelInterfaceMapper):
    """VyOS 1.5 tunnel interface mapper."""

    def address_allows_ipv6_network(self) -> bool:
        """1.5 validates ``address`` as ``interface-address`` (2001:db8::/64 commits)."""
        return True
