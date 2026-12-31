"""VyOS 1.5 firewall zones mapper.

1.5 lists interfaces and VRFs under ``member`` and adds ``default-firewall``.
Path methods do not re-check the node: the builder already called
``require_node``.

  firewall zone <z> member interface <if>
  firewall zone <z> member vrf <vrf>
  firewall zone <z> default-firewall name|ipv6-name <ruleset>

1.5 verify rejects a ``default-firewall`` with no name left, so clearing both
names deletes the node.
"""

from typing import Any, Dict, List, Set, Tuple

from vyos_builders.value_checks import interface_names

from ..zones import FirewallZonesMapper, checked_name, multi_values


class FirewallZonesMapperV1_5(FirewallZonesMapper):
    """Firewall zones mapper for VyOS 1.5 and rolling."""

    def zone_members(
        self, zone: Dict[str, Any], vrf_names: Set[str]
    ) -> Tuple[List[str], List[str]]:
        member = zone.get("member")
        member = member if isinstance(member, dict) else {}
        return multi_values(member.get("interface")), multi_values(member.get("vrf"))

    def get_zone_interface(self, zone_name: str, interface: str) -> List[str]:
        return self.get_zone(zone_name) + ["member", "interface", interface_names("member interface", interface)]

    def get_zone_vrf(self, zone_name: str, vrf: str) -> List[str]:
        return self.get_zone(zone_name) + ["member", "vrf", vrf]

    # ========================================================================
    # Default firewall
    # ========================================================================

    def get_zone_default_firewall(self, zone_name: str) -> List[str]:
        return self.get_zone(zone_name) + ["default-firewall"]

    def get_zone_default_firewall_name(self, zone_name: str, ruleset: str) -> List[str]:
        return self.get_zone_default_firewall_name_path(zone_name) + [
            checked_name(ruleset, "Ruleset")
        ]

    def get_zone_default_firewall_name_path(self, zone_name: str) -> List[str]:
        return self.get_zone_default_firewall(zone_name) + ["name"]

    def get_zone_default_firewall_ipv6_name(self, zone_name: str, ruleset: str) -> List[str]:
        return self.get_zone_default_firewall_ipv6_name_path(zone_name) + [
            checked_name(ruleset, "Ruleset")
        ]

    def get_zone_default_firewall_ipv6_name_path(self, zone_name: str) -> List[str]:
        return self.get_zone_default_firewall(zone_name) + ["ipv6-name"]
