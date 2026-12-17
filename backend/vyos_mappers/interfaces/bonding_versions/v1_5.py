"""VyOS 1.5 bonding interface mapper.

Holds the path methods for the leaves only 1.5 has (lab ``node.def``): the
whole ``eapol`` tree on the interface, and ``dhcpv6-options no-request-dns`` /
``no-request-domain-name`` and ``ipv6 address interface-identifier`` on the
interface and every vif, vif-s and vif-c. 1.5 also validates ``address`` as
``interface-address``. The builder already called ``_require_interface_node``
before it reaches these, so they do not check again.
"""

from typing import List

from ..bonding import BondingInterfaceMapper


class BondingMapper_v1_5(BondingInterfaceMapper):
    """Bonding interface mapper for VyOS 1.5 and rolling."""

    def address_allows_ipv6_network(self) -> bool:
        """1.5 validates ``address`` as ``interface-address`` (2001:db8:5::/64 commits)."""
        return True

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

    def get_eapol_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["eapol"]

    def get_eapol_ca_certificate(self, interface: str, ca: str) -> List[str]:
        return self._base(interface) + ["eapol", "ca-certificate", ca]

    def get_eapol_certificate(self, interface: str, certificate: str) -> List[str]:
        return self._base(interface) + ["eapol", "certificate", certificate]

    def get_eapol_certificate_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["eapol", "certificate"]

    def get_eapol_passphrase(self, interface: str, passphrase: str) -> List[str]:
        return self._base(interface) + ["eapol", "passphrase", passphrase]

    def get_eapol_passphrase_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["eapol", "passphrase"]

    # ========================================================================
    # VIF (802.1q VLAN) paths
    # ========================================================================

    def get_vif_dhcpv6_options_no_request_dns(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options", "no-request-dns"]

    def get_vif_dhcpv6_options_no_request_domain_name(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options", "no-request-domain-name"]

    def get_vif_ipv6_address_interface_identifier(self, interface: str, vlan_id: str, identifier: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "address", "interface-identifier", identifier]

    def get_vif_ipv6_address_interface_identifier_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "address", "interface-identifier"]

    # ========================================================================
    # VIF-S (QinQ service VLAN) paths
    # ========================================================================

    def get_vif_s_dhcpv6_options_no_request_dns(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcpv6-options", "no-request-dns"]

    def get_vif_s_dhcpv6_options_no_request_domain_name(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcpv6-options", "no-request-domain-name"]

    def get_vif_s_ipv6_address_interface_identifier(self, interface: str, s_vlan_id: str, identifier: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ipv6", "address", "interface-identifier", identifier]

    def get_vif_s_ipv6_address_interface_identifier_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ipv6", "address", "interface-identifier"]

    # ========================================================================
    # VIF-C (QinQ customer VLAN) paths
    # ========================================================================

    def get_vif_c_dhcpv6_options_no_request_dns(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcpv6-options", "no-request-dns"]

    def get_vif_c_dhcpv6_options_no_request_domain_name(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcpv6-options", "no-request-domain-name"]

    def get_vif_c_ipv6_address_interface_identifier(self, interface: str, s_vlan_id: str, c_vlan_id: str, identifier: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ipv6", "address", "interface-identifier", identifier]

    def get_vif_c_ipv6_address_interface_identifier_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ipv6", "address", "interface-identifier"]
