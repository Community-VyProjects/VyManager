"""VyOS 1.5 WWAN interface mapper.

Holds what only 1.5 has (lab ``node.def``): ``dhcpv6-options no-request-dns``
/ ``no-request-domain-name``, ``ipv6 address interface-identifier``, the
``interface-address`` validator on ``address`` and the 512-character
``authentication password``. The builder already called
``_require_interface_node`` before it reaches these paths, so they do not
check again.
"""

from typing import Dict, List

from ..wwan import WwanInterfaceMapper


class WwanMapper_v1_5(WwanInterfaceMapper):
    """WWAN interface mapper for VyOS 1.5 and rolling."""

    def address_allows_ipv6_network(self) -> bool:
        """1.5 validates ``address`` as ``interface-address`` (2001:db8::/64 commits)."""
        return True

    def limits(self) -> Dict[str, int]:
        return {**super().limits(), "authentication_password": 512}

    # ========================================================================
    # Interface paths
    # ========================================================================

    def get_dhcpv6_options_no_request_dns(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "no-request-dns"]

    def get_dhcpv6_options_no_request_domain_name(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "no-request-domain-name"]

    def get_ipv6_address_interface_identifier(self, interface: str, identifier: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "interface-identifier", identifier]

    def get_ipv6_address_interface_identifier_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "interface-identifier"]
