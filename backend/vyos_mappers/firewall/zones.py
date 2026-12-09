"""
Firewall Zones Command Mapper

``firewall zone`` exists on both labs. This shared class is the 1.4 mapper:
interfaces and VRFs are values of the zone's own ``interface`` leaf. The 1.5
subclass (``zones_versions.v1_5``) moves them under ``member interface`` and
``member vrf`` and adds ``default-firewall``. The builder calls
``require_node`` before it reads a ``default-firewall`` path, so 1.4 gets a
``ValueError``.
"""

import re
from typing import Any, Dict, FrozenSet, List, Set, Tuple

from ..base import BaseFeatureMapper

DEFAULT_FIREWALL_NODE = "default-firewall"

# Lab regex of `firewall zone`, `firewall ipv4 name` and `firewall ipv6 name`.
_NAME_RE = re.compile(r"[a-zA-Z0-9][\w\-.]*", re.ASCII)

_DEFAULT_ACTIONS = ("drop", "reject")
_INTRA_ZONE_ACTIONS = ("accept", "drop")


def checked_name(value: str, label: str) -> str:
    """A zone or ruleset name the lab validator accepts, else ValueError."""
    if not _NAME_RE.fullmatch(value):
        raise ValueError(f"{label} {value!r} is not a valid name")
    return value


def multi_values(value: Any) -> List[str]:
    """A `multi:` leaf as a list: one value is a string, several are a list."""
    if isinstance(value, str):
        return [value] if value else []
    if isinstance(value, list):
        return [str(item) for item in value if item]
    if isinstance(value, dict):
        return list(value.keys())
    return []


def _choice(value: str, label: str, allowed: Tuple[str, ...]) -> str:
    if value not in allowed:
        raise ValueError(f"{label} must be one of: {', '.join(allowed)}")
    return value


class FirewallZonesMapper(BaseFeatureMapper):
    """Shared firewall zone commands. 1.5-only path methods live on the subclass."""

    # Version-only CLI node -> every path method under it (on the subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        DEFAULT_FIREWALL_NODE: (
            "get_zone_default_firewall",
            "get_zone_default_firewall_name",
            "get_zone_default_firewall_name_path",
            "get_zone_default_firewall_ipv6_name",
            "get_zone_default_firewall_ipv6_name_path",
        ),
    }

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .zones_config_parse import parse_config as parse_zones_config

        return parse_zones_config(self, full_config)

    def versioned_nodes(self) -> FrozenSet[str]:
        """Zone nodes only some VyOS versions have.

        A node counts when every path method below it is on this mapper.
        Capabilities and the builder read this set instead of the version
        string.
        """
        return frozenset(
            node
            for node, methods in self._VERSIONED_NODES.items()
            if all(callable(getattr(self, method, None)) for method in methods)
        )

    def require_node(self, node: str) -> None:
        if node not in self.versioned_nodes():
            raise ValueError(f"firewall zone {node} is not supported on this device")

    def zone_members(
        self, zone: Dict[str, Any], vrf_names: Set[str]
    ) -> Tuple[List[str], List[str]]:
        """(interfaces, vrfs) of one zone's config.

        1.4 lists both in the zone's own ``interface`` leaf; a value that names
        a configured VRF is a VRF.
        """
        listed = multi_values(zone.get("interface"))
        return (
            [value for value in listed if value not in vrf_names],
            [value for value in listed if value in vrf_names],
        )

    def default_actions(self) -> List[str]:
        """``default-action`` values (lab ``allowed:``)."""
        return list(_DEFAULT_ACTIONS)

    def intra_zone_actions(self) -> List[str]:
        """``intra-zone-filtering action`` values (lab ``allowed:``)."""
        return list(_INTRA_ZONE_ACTIONS)

    # ========================================================================
    # Zone
    # ========================================================================

    def get_zone(self, zone_name: str) -> List[str]:
        """Zone node (create or delete)."""
        return ["firewall", "zone", checked_name(zone_name, "Zone")]

    def get_zone_description(self, zone_name: str, description: str) -> List[str]:
        return self.get_zone(zone_name) + ["description", description]

    def get_zone_description_path(self, zone_name: str) -> List[str]:
        return self.get_zone(zone_name) + ["description"]

    def get_zone_default_action(self, zone_name: str, action: str) -> List[str]:
        return self.get_zone(zone_name) + [
            "default-action",
            _choice(action, "default-action", _DEFAULT_ACTIONS),
        ]

    def get_zone_default_action_path(self, zone_name: str) -> List[str]:
        return self.get_zone(zone_name) + ["default-action"]

    def get_zone_default_log(self, zone_name: str) -> List[str]:
        return self.get_zone(zone_name) + ["default-log"]

    def get_zone_local_zone(self, zone_name: str) -> List[str]:
        return self.get_zone(zone_name) + ["local-zone"]

    # ========================================================================
    # Members (1.4: zone ``interface``; the subclass overrides both)
    # ========================================================================

    def get_zone_interface(self, zone_name: str, interface: str) -> List[str]:
        """One interface of the zone."""
        return self.get_zone(zone_name) + ["interface", interface]

    def get_zone_vrf(self, zone_name: str, vrf: str) -> List[str]:
        """One VRF of the zone; 1.4 takes a VRF name in ``interface``."""
        return self.get_zone(zone_name) + ["interface", vrf]

    # ========================================================================
    # From-zone rulesets
    # ========================================================================

    def get_zone_from(self, zone_name: str, from_zone: str) -> List[str]:
        return self.get_zone(zone_name) + ["from", checked_name(from_zone, "Zone")]

    def get_zone_from_firewall_name(
        self, zone_name: str, from_zone: str, ruleset: str
    ) -> List[str]:
        return self.get_zone_from_firewall_name_path(zone_name, from_zone) + [
            checked_name(ruleset, "Ruleset")
        ]

    def get_zone_from_firewall_name_path(self, zone_name: str, from_zone: str) -> List[str]:
        return self.get_zone_from(zone_name, from_zone) + ["firewall", "name"]

    def get_zone_from_firewall_ipv6_name(
        self, zone_name: str, from_zone: str, ruleset: str
    ) -> List[str]:
        return self.get_zone_from_firewall_ipv6_name_path(zone_name, from_zone) + [
            checked_name(ruleset, "Ruleset")
        ]

    def get_zone_from_firewall_ipv6_name_path(
        self, zone_name: str, from_zone: str
    ) -> List[str]:
        return self.get_zone_from(zone_name, from_zone) + ["firewall", "ipv6-name"]

    # ========================================================================
    # Intra-zone filtering
    # ========================================================================

    def get_zone_intra_zone(self, zone_name: str) -> List[str]:
        """``intra-zone-filtering`` node (delete clears every leaf below it)."""
        return self.get_zone(zone_name) + ["intra-zone-filtering"]

    def get_zone_intra_zone_action(self, zone_name: str, action: str) -> List[str]:
        return self.get_zone_intra_zone_action_path(zone_name) + [
            _choice(action, "intra-zone-filtering action", _INTRA_ZONE_ACTIONS)
        ]

    def get_zone_intra_zone_action_path(self, zone_name: str) -> List[str]:
        return self.get_zone_intra_zone(zone_name) + ["action"]

    def get_zone_intra_zone_firewall_name(self, zone_name: str, ruleset: str) -> List[str]:
        return self.get_zone_intra_zone_firewall_name_path(zone_name) + [
            checked_name(ruleset, "Ruleset")
        ]

    def get_zone_intra_zone_firewall_name_path(self, zone_name: str) -> List[str]:
        return self.get_zone_intra_zone(zone_name) + ["firewall", "name"]

    def get_zone_intra_zone_firewall_ipv6_name(
        self, zone_name: str, ruleset: str
    ) -> List[str]:
        return self.get_zone_intra_zone_firewall_ipv6_name_path(zone_name) + [
            checked_name(ruleset, "Ruleset")
        ]

    def get_zone_intra_zone_firewall_ipv6_name_path(self, zone_name: str) -> List[str]:
        return self.get_zone_intra_zone(zone_name) + ["firewall", "ipv6-name"]
