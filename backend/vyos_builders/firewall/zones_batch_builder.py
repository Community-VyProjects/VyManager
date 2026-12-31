"""
Firewall Zones Batch Builder

Batch operations for ``firewall zone``. Paths, value checks and the 1.5-only
``default-firewall`` node come from the mapper; ``get_capabilities`` reads the
mapper instead of the version string.
"""

from typing import Any, Dict, List, cast

from vyos_builders.base import BatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.firewall.zones import DEFAULT_FIREWALL_NODE, FirewallZonesMapper


class FirewallZonesBatchBuilder(BatchBuilder):
    """Batch builder for firewall zone operations."""

    def __init__(self, version: str):
        super().__init__(version)
        self.mapper_key = "firewall_zones"
        self.mappers = {self.mapper_key: CommandMapperRegistry.get_mapper(self.mapper_key, version)}

    # ========================================================================
    # Core
    # ========================================================================

    @property
    def m(self) -> FirewallZonesMapper:
        return cast(FirewallZonesMapper, self.mappers[self.mapper_key])

    def _versioned_path(self, node: str, method: str, *args: str) -> List[str]:
        """Path under a node only some VyOS versions have; ValueError elsewhere."""
        self.m.require_node(node)
        return getattr(self.m, method)(*args)

    # ========================================================================
    # Zone
    # ========================================================================

    def set_zone(self, zone_name: str) -> "FirewallZonesBatchBuilder":
        return self.add_set(self.m.get_zone(zone_name))

    def delete_zone(self, zone_name: str) -> "FirewallZonesBatchBuilder":
        return self.add_delete(self.m.get_zone(zone_name))

    def set_zone_description(
        self, zone_name: str, description: str
    ) -> "FirewallZonesBatchBuilder":
        return self.add_set(self.m.get_zone_description(zone_name, description))

    def delete_zone_description(self, zone_name: str) -> "FirewallZonesBatchBuilder":
        return self.add_delete(self.m.get_zone_description_path(zone_name))

    def set_zone_default_action(
        self, zone_name: str, action: str
    ) -> "FirewallZonesBatchBuilder":
        return self.add_set(self.m.get_zone_default_action(zone_name, action))

    def delete_zone_default_action(self, zone_name: str) -> "FirewallZonesBatchBuilder":
        return self.add_delete(self.m.get_zone_default_action_path(zone_name))

    def set_zone_default_log(self, zone_name: str) -> "FirewallZonesBatchBuilder":
        return self.add_set(self.m.get_zone_default_log(zone_name))

    def delete_zone_default_log(self, zone_name: str) -> "FirewallZonesBatchBuilder":
        return self.add_delete(self.m.get_zone_default_log(zone_name))

    def set_zone_local_zone(self, zone_name: str) -> "FirewallZonesBatchBuilder":
        return self.add_set(self.m.get_zone_local_zone(zone_name))

    def delete_zone_local_zone(self, zone_name: str) -> "FirewallZonesBatchBuilder":
        return self.add_delete(self.m.get_zone_local_zone(zone_name))

    # ========================================================================
    # Members (1.4: zone `interface`; 1.5: `member interface` / `member vrf`)
    # ========================================================================

    def set_zone_interface(
        self, zone_name: str, interface: str
    ) -> "FirewallZonesBatchBuilder":
        return self.add_set(self.m.get_zone_interface(zone_name, interface))

    def delete_zone_interface(
        self, zone_name: str, interface: str
    ) -> "FirewallZonesBatchBuilder":
        return self.add_delete(self.m.get_zone_interface(zone_name, interface))

    def set_zone_vrf(self, zone_name: str, vrf: str) -> "FirewallZonesBatchBuilder":
        return self.add_set(self.m.get_zone_vrf(zone_name, vrf))

    def delete_zone_vrf(self, zone_name: str, vrf: str) -> "FirewallZonesBatchBuilder":
        return self.add_delete(self.m.get_zone_vrf(zone_name, vrf))

    # ========================================================================
    # Default firewall (1.5 only)
    # ========================================================================

    def delete_zone_default_firewall(self, zone_name: str) -> "FirewallZonesBatchBuilder":
        """Delete both default-firewall rulesets (verify rejects the node empty)."""
        return self.add_delete(
            self._versioned_path(DEFAULT_FIREWALL_NODE, "get_zone_default_firewall", zone_name)
        )

    def set_zone_default_firewall_name(
        self, zone_name: str, ruleset: str
    ) -> "FirewallZonesBatchBuilder":
        return self.add_set(
            self._versioned_path(
                DEFAULT_FIREWALL_NODE, "get_zone_default_firewall_name", zone_name, ruleset
            )
        )

    def delete_zone_default_firewall_name(self, zone_name: str) -> "FirewallZonesBatchBuilder":
        return self.add_delete(
            self._versioned_path(
                DEFAULT_FIREWALL_NODE, "get_zone_default_firewall_name_path", zone_name
            )
        )

    def set_zone_default_firewall_ipv6_name(
        self, zone_name: str, ruleset: str
    ) -> "FirewallZonesBatchBuilder":
        return self.add_set(
            self._versioned_path(
                DEFAULT_FIREWALL_NODE, "get_zone_default_firewall_ipv6_name", zone_name, ruleset
            )
        )

    def delete_zone_default_firewall_ipv6_name(
        self, zone_name: str
    ) -> "FirewallZonesBatchBuilder":
        return self.add_delete(
            self._versioned_path(
                DEFAULT_FIREWALL_NODE, "get_zone_default_firewall_ipv6_name_path", zone_name
            )
        )

    # ========================================================================
    # From-zone rulesets
    # ========================================================================

    def set_zone_from(self, zone_name: str, from_zone: str) -> "FirewallZonesBatchBuilder":
        return self.add_set(self.m.get_zone_from(zone_name, from_zone))

    def delete_zone_from(self, zone_name: str, from_zone: str) -> "FirewallZonesBatchBuilder":
        """Delete a from-zone entry with both of its rulesets."""
        return self.add_delete(self.m.get_zone_from(zone_name, from_zone))

    def set_zone_from_firewall_name(
        self, zone_name: str, from_zone: str, ruleset: str
    ) -> "FirewallZonesBatchBuilder":
        return self.add_set(self.m.get_zone_from_firewall_name(zone_name, from_zone, ruleset))

    def delete_zone_from_firewall_name(
        self, zone_name: str, from_zone: str
    ) -> "FirewallZonesBatchBuilder":
        return self.add_delete(self.m.get_zone_from_firewall_name_path(zone_name, from_zone))

    def set_zone_from_firewall_ipv6_name(
        self, zone_name: str, from_zone: str, ruleset: str
    ) -> "FirewallZonesBatchBuilder":
        return self.add_set(
            self.m.get_zone_from_firewall_ipv6_name(zone_name, from_zone, ruleset)
        )

    def delete_zone_from_firewall_ipv6_name(
        self, zone_name: str, from_zone: str
    ) -> "FirewallZonesBatchBuilder":
        return self.add_delete(
            self.m.get_zone_from_firewall_ipv6_name_path(zone_name, from_zone)
        )

    # ========================================================================
    # Intra-zone filtering
    # ========================================================================

    def delete_zone_intra_zone_filtering(self, zone_name: str) -> "FirewallZonesBatchBuilder":
        """Delete intra-zone filtering with every leaf below it."""
        return self.add_delete(self.m.get_zone_intra_zone(zone_name))

    def set_zone_intra_zone_action(
        self, zone_name: str, action: str
    ) -> "FirewallZonesBatchBuilder":
        return self.add_set(self.m.get_zone_intra_zone_action(zone_name, action))

    def delete_zone_intra_zone_action(self, zone_name: str) -> "FirewallZonesBatchBuilder":
        return self.add_delete(self.m.get_zone_intra_zone_action_path(zone_name))

    def set_zone_intra_zone_firewall_name(
        self, zone_name: str, ruleset: str
    ) -> "FirewallZonesBatchBuilder":
        return self.add_set(self.m.get_zone_intra_zone_firewall_name(zone_name, ruleset))

    def delete_zone_intra_zone_firewall_name(
        self, zone_name: str
    ) -> "FirewallZonesBatchBuilder":
        return self.add_delete(self.m.get_zone_intra_zone_firewall_name_path(zone_name))

    def set_zone_intra_zone_firewall_ipv6_name(
        self, zone_name: str, ruleset: str
    ) -> "FirewallZonesBatchBuilder":
        return self.add_set(self.m.get_zone_intra_zone_firewall_ipv6_name(zone_name, ruleset))

    def delete_zone_intra_zone_firewall_ipv6_name(
        self, zone_name: str
    ) -> "FirewallZonesBatchBuilder":
        return self.add_delete(self.m.get_zone_intra_zone_firewall_ipv6_name_path(zone_name))

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        """Flags and value lists, read from the mapper."""
        return {
            "features": {
                "default_firewall": {
                    "supported": DEFAULT_FIREWALL_NODE in self.m.versioned_nodes(),
                },
            },
            "values": {
                "default_action": self.m.default_actions(),
                "intra_zone_action": self.m.intra_zone_actions(),
            },
        }


__all__ = ["FirewallZonesBatchBuilder"]
