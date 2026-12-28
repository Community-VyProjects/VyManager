"""
VXLAN Interface Mapper - VyOS 1.5

VyOS 1.5 adds:
  - ipv6 address interface-identifier
  - vlan-to-vni <id> description
"""

from typing import List
from ..vxlan import VxlanInterfaceMapper


class VxlanMapper_v1_5(VxlanInterfaceMapper):
    """VyOS 1.5 vxlan interface mapper with the 1.5-only leaves."""

    def supports_gpe(self) -> bool:
        return True

    def address_allows_ipv6_network(self) -> bool:
        """1.5 validates ``address`` as ``interface-address`` (2001:db8::/64 commits)."""
        return True

    def get_ipv6_address_interface_identifier(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "interface-identifier", value]

    def get_ipv6_address_interface_identifier_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "interface-identifier"]

    def get_vlan_to_vni_description(self, interface: str, vlan_id: str, value: str) -> List[str]:
        return self._base(interface) + ["vlan-to-vni", vlan_id, "description", value]

    def get_vlan_to_vni_description_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._base(interface) + ["vlan-to-vni", vlan_id, "description"]
