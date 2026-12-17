"""VyOS 1.5 bridge interface mapper.

Holds the path methods for the leaves only 1.5 has (lab ``node.def``):
``dhcpv6-options no-request-dns`` / ``no-request-domain-name`` and ``ipv6
address interface-identifier`` on the interface and every vif, and ``member
interface <name> bpdu-guard`` / ``root-guard`` / ``disable-learning``. 1.5 also
validates ``address`` as ``interface-address``. The builder already called
``_require_interface_node`` before it reaches these, so they do not check
again.
"""

from typing import List

from ..bridge import BridgeInterfaceMapper


class BridgeMapper_v1_5(BridgeInterfaceMapper):
    """Bridge interface mapper for VyOS 1.5 and rolling."""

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

    # ========================================================================
    # Member interface (member interface <name>) paths
    # ========================================================================

    def get_member_interface_bpdu_guard(self, interface: str, member: str) -> List[str]:
        return self._member_base(interface, member) + ["bpdu-guard"]

    def get_member_interface_root_guard(self, interface: str, member: str) -> List[str]:
        return self._member_base(interface, member) + ["root-guard"]

    def get_member_interface_disable_learning(self, interface: str, member: str) -> List[str]:
        return self._member_base(interface, member) + ["disable-learning"]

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
