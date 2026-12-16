"""VyOS 1.5 wireless interface mapper.

Holds what only 1.5 has (lab ``node.def``): ``bssid``, ``security wpa
username``, ``dhcpv6-options no-request-dns`` / ``no-request-domain-name``,
``ipv6 address interface-identifier``, the ``interface-address`` validator on
``address`` and the WPA-Enterprise passphrase length. The builder already
called ``_require_interface_node`` before it reaches these paths, so they do
not check again.
"""

from typing import Dict, List

from ..wireless import WirelessInterfaceMapper


class WirelessMapper_v1_5(WirelessInterfaceMapper):
    """Wireless interface mapper for VyOS 1.5 and rolling."""

    def address_allows_ipv6_network(self) -> bool:
        """1.5 validates ``address`` as ``interface-address`` (2001:db8::/64 commits)."""
        return True

    def limits(self) -> Dict[str, int]:
        return {**super().limits(), "wpa_username": 128}

    def ranges(self) -> Dict[str, Dict[str, int]]:
        """Beside ``security wpa username`` the passphrase is 1 to 256 characters."""
        return {**super().ranges(), "wpa_enterprise_passphrase": {"min": 1, "max": 256}}

    # ========================================================================
    # Interface paths
    # ========================================================================

    def get_bssid(self, interface: str, bssid: str) -> List[str]:
        return self._base(interface) + ["bssid", bssid]

    def get_bssid_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["bssid"]

    def get_security_wpa_username(self, interface: str, username: str) -> List[str]:
        return self._base(interface) + ["security", "wpa", "username", username]

    def get_security_wpa_username_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["security", "wpa", "username"]

    def get_dhcpv6_options_no_request_dns(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "no-request-dns"]

    def get_dhcpv6_options_no_request_domain_name(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "no-request-domain-name"]

    def get_ipv6_address_interface_identifier(self, interface: str, identifier: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "interface-identifier", identifier]

    def get_ipv6_address_interface_identifier_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "interface-identifier"]
