"""
Local Route Command Mapper

Handles command path generation for VyOS local route policy configuration.
``set vrf`` under a local-route or local-route6 rule exists only on 1.5; its
path methods live on the 1.5 subclass. ``_VERSIONED_NODES`` maps that node to
every subclass path method under it; ``versioned_nodes()`` is the set the
device has.
"""

from typing import Any, Dict, List, Optional, Tuple

from vyos_builders.value_checks import interface_name

from ..base import VersionedNodeMapper
from ..ip_protocols import IP_PROTOCOLS
from ..rule_tree import RuleNumber, tree_set_paths

# Rule type -> CLI node under ``policy``.
FAMILIES: Dict[str, str] = {"ipv4": "local-route", "ipv6": "local-route6"}

# Names of protocol 0, which the kernel reads as "any protocol".
PROTOCOL_ZERO_NAMES: Tuple[str, ...] = ("ip", "hopopt")

# ``set table`` takes this name beside a table number.
TABLE_NAMES: Tuple[str, ...] = ("main",)

# Version-only rule node (key of LocalRouteMapper._VERSIONED_NODES).
SET_VRF = "set vrf"

# Lab bounds, the same on 1.4 and 1.5. ``set table`` has no validator: its bounds
# are the val_help ones. Protocol 0 passes set, but the rule then matches every
# protocol.
RANGES: Dict[str, Dict[str, int]] = {
    "rule": {"min": 1, "max": 32765},
    "fwmark": {"min": 1, "max": 2147483647},
    "protocol": {"min": 1, "max": 255},
    "port": {"min": 1, "max": 65535},
    "table": {"min": 1, "max": 200},
}


class LocalRouteMapper(VersionedNodeMapper):
    """Local route policy commands both VyOS versions have."""

    # Version-only rule node -> every path method under it (on the subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        SET_VRF: (
            "get_local_route_rule_set_vrf",
            "get_local_route_rule_set_vrf_path",
            "get_local_route6_rule_set_vrf",
            "get_local_route6_rule_set_vrf_path",
        ),
    }
    _NODE_LABEL = "policy local-route/local-route6 rule {node}"

    def vrf_name_characters(self) -> Optional[str]:
        """Character class of the lab ``vrf-name`` validator; None when it has none (1.4)."""
        return None

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_local_route_config

        return parse_local_route_config(self, full_config)

    def vrf_keywords(self) -> List[str]:
        """What ``set vrf`` takes beside a VRF name. 1.4 has no such leaf."""
        return []

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    def rule_trees(self, full_config: Dict[str, Any], rule_type: str) -> Dict[str, Any]:
        """Raw rule subtrees of one family (reorder)."""
        from .config_parse import rule_trees

        return rule_trees(full_config, FAMILIES[rule_type])

    def rule_tree_paths(self, rule_type: str, rule_number: RuleNumber, tree: Any) -> List[List[str]]:
        """Set paths that recreate a rule from its config subtree (reorder)."""
        base = self.get_local_route_rule(rule_number) if rule_type == "ipv4" else self.get_local_route6_rule(rule_number)
        return tree_set_paths(base, tree)

    # ========================================================================
    # Value lists
    # ========================================================================

    def protocol_values(self) -> Tuple[str, ...]:
        """Protocol names the device installs a matching rule for.

        The ``ip-protocol`` validator takes more, and the commit succeeds, but
        on 1.4 and 1.5 ``ip rule`` refuses ``all``, ``tcp_udp``, ``icmpv6`` and
        a negated name, so no rule is installed, and reads ``ip`` and
        ``hopopt`` (protocol 0) as no protocol match, so all traffic matches.
        """
        return tuple(name for name in IP_PROTOCOLS if name not in PROTOCOL_ZERO_NAMES)

    def table_values(self) -> Tuple[str, ...]:
        return TABLE_NAMES

    # ========================================================================
    # IPv4 Local Route - Rule Paths
    # ========================================================================

    def get_local_route_rule(self, rule_number: RuleNumber) -> List[str]:
        """An IPv4 local route rule."""
        return ["policy", "local-route", "rule", str(rule_number)]

    # ========================================================================
    # IPv4 Local Route - Rule Properties
    # ========================================================================

    def get_local_route_rule_source(
        self, rule_number: RuleNumber, source: str
    ) -> List[str]:
        """One IPv4 source address or prefix (a multi leaf)."""
        return ["policy", "local-route", "rule", str(rule_number), "source", "address", source]

    def get_local_route_rule_source_node_path(self, rule_number: RuleNumber) -> List[str]:
        """The whole source node, address and port."""
        return ["policy", "local-route", "rule", str(rule_number), "source"]

    def get_local_route_rule_source_path(self, rule_number: RuleNumber) -> List[str]:
        """Every source address; the source port is kept."""
        return ["policy", "local-route", "rule", str(rule_number), "source", "address"]

    def get_local_route_rule_destination(
        self, rule_number: RuleNumber, destination: str
    ) -> List[str]:
        """One IPv4 destination address or prefix (a multi leaf)."""
        return [
            "policy",
            "local-route",
            "rule",
            str(rule_number),
            "destination",
            "address",
            destination,
        ]

    def get_local_route_rule_destination_node_path(self, rule_number: RuleNumber) -> List[str]:
        """The whole destination node, address and port."""
        return ["policy", "local-route", "rule", str(rule_number), "destination"]

    def get_local_route_rule_destination_path(self, rule_number: RuleNumber) -> List[str]:
        """Every destination address; the destination port is kept."""
        return [
            "policy",
            "local-route",
            "rule",
            str(rule_number),
            "destination",
            "address",
        ]

    def get_local_route_rule_inbound_interface(
        self, rule_number: RuleNumber, interface: str
    ) -> List[str]:
        """Get command path for IPv4 rule inbound interface."""
        return [
            "policy",
            "local-route",
            "rule",
            str(rule_number),
            "inbound-interface",
            interface_name("inbound-interface", interface),
        ]

    def get_local_route_rule_inbound_interface_path(
        self, rule_number: RuleNumber
    ) -> List[str]:
        """Get command path for IPv4 rule inbound interface (for deletion)."""
        return ["policy", "local-route", "rule", str(rule_number), "inbound-interface"]

    def get_local_route_rule_fwmark(self, rule_number: RuleNumber, fwmark: str) -> List[str]:
        return ["policy", "local-route", "rule", str(rule_number), "fwmark", fwmark]

    def get_local_route_rule_fwmark_path(self, rule_number: RuleNumber) -> List[str]:
        return ["policy", "local-route", "rule", str(rule_number), "fwmark"]

    def get_local_route_rule_protocol(self, rule_number: RuleNumber, protocol: str) -> List[str]:
        return ["policy", "local-route", "rule", str(rule_number), "protocol", protocol]

    def get_local_route_rule_protocol_path(self, rule_number: RuleNumber) -> List[str]:
        return ["policy", "local-route", "rule", str(rule_number), "protocol"]

    def get_local_route_rule_source_port(self, rule_number: RuleNumber, port: str) -> List[str]:
        return ["policy", "local-route", "rule", str(rule_number), "source", "port", port]

    def get_local_route_rule_source_port_path(self, rule_number: RuleNumber) -> List[str]:
        return ["policy", "local-route", "rule", str(rule_number), "source", "port"]

    def get_local_route_rule_destination_port(
        self, rule_number: RuleNumber, port: str
    ) -> List[str]:
        return [
            "policy",
            "local-route",
            "rule",
            str(rule_number),
            "destination",
            "port",
            port,
        ]

    def get_local_route_rule_destination_port_path(self, rule_number: RuleNumber) -> List[str]:
        return ["policy", "local-route", "rule", str(rule_number), "destination", "port"]

    def get_local_route_rule_set_table(
        self, rule_number: RuleNumber, table: str
    ) -> List[str]:
        """Get command path for IPv4 rule routing table."""
        return ["policy", "local-route", "rule", str(rule_number), "set", "table", table]

    def get_local_route_rule_set_table_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for IPv4 rule table (for deletion)."""
        return ["policy", "local-route", "rule", str(rule_number), "set", "table"]

    # ========================================================================
    # IPv6 Local Route - Rule Paths
    # ========================================================================

    def get_local_route6_rule(self, rule_number: RuleNumber) -> List[str]:
        """An IPv6 local route rule."""
        return ["policy", "local-route6", "rule", str(rule_number)]

    # ========================================================================
    # IPv6 Local Route - Rule Properties
    # ========================================================================

    def get_local_route6_rule_source(
        self, rule_number: RuleNumber, source: str
    ) -> List[str]:
        """One IPv6 source address or prefix (a multi leaf)."""
        return ["policy", "local-route6", "rule", str(rule_number), "source", "address", source]

    def get_local_route6_rule_source_node_path(self, rule_number: RuleNumber) -> List[str]:
        """The whole source node, address and port."""
        return ["policy", "local-route6", "rule", str(rule_number), "source"]

    def get_local_route6_rule_source_path(self, rule_number: RuleNumber) -> List[str]:
        """Every source address; the source port is kept."""
        return ["policy", "local-route6", "rule", str(rule_number), "source", "address"]

    def get_local_route6_rule_destination(
        self, rule_number: RuleNumber, destination: str
    ) -> List[str]:
        """One IPv6 destination address or prefix (a multi leaf)."""
        return [
            "policy",
            "local-route6",
            "rule",
            str(rule_number),
            "destination",
            "address",
            destination,
        ]

    def get_local_route6_rule_destination_node_path(self, rule_number: RuleNumber) -> List[str]:
        """The whole destination node, address and port."""
        return ["policy", "local-route6", "rule", str(rule_number), "destination"]

    def get_local_route6_rule_destination_path(self, rule_number: RuleNumber) -> List[str]:
        """Every destination address; the destination port is kept."""
        return [
            "policy",
            "local-route6",
            "rule",
            str(rule_number),
            "destination",
            "address",
        ]

    def get_local_route6_rule_inbound_interface(
        self, rule_number: RuleNumber, interface: str
    ) -> List[str]:
        """Get command path for IPv6 rule inbound interface."""
        return [
            "policy",
            "local-route6",
            "rule",
            str(rule_number),
            "inbound-interface",
            interface_name("inbound-interface", interface),
        ]

    def get_local_route6_rule_inbound_interface_path(
        self, rule_number: RuleNumber
    ) -> List[str]:
        """Get command path for IPv6 rule inbound interface (for deletion)."""
        return ["policy", "local-route6", "rule", str(rule_number), "inbound-interface"]

    def get_local_route6_rule_fwmark(self, rule_number: RuleNumber, fwmark: str) -> List[str]:
        return ["policy", "local-route6", "rule", str(rule_number), "fwmark", fwmark]

    def get_local_route6_rule_fwmark_path(self, rule_number: RuleNumber) -> List[str]:
        return ["policy", "local-route6", "rule", str(rule_number), "fwmark"]

    def get_local_route6_rule_protocol(
        self, rule_number: RuleNumber, protocol: str
    ) -> List[str]:
        return ["policy", "local-route6", "rule", str(rule_number), "protocol", protocol]

    def get_local_route6_rule_protocol_path(self, rule_number: RuleNumber) -> List[str]:
        return ["policy", "local-route6", "rule", str(rule_number), "protocol"]

    def get_local_route6_rule_source_port(
        self, rule_number: RuleNumber, port: str
    ) -> List[str]:
        return ["policy", "local-route6", "rule", str(rule_number), "source", "port", port]

    def get_local_route6_rule_source_port_path(self, rule_number: RuleNumber) -> List[str]:
        return ["policy", "local-route6", "rule", str(rule_number), "source", "port"]

    def get_local_route6_rule_destination_port(
        self, rule_number: RuleNumber, port: str
    ) -> List[str]:
        return [
            "policy",
            "local-route6",
            "rule",
            str(rule_number),
            "destination",
            "port",
            port,
        ]

    def get_local_route6_rule_destination_port_path(self, rule_number: RuleNumber) -> List[str]:
        return ["policy", "local-route6", "rule", str(rule_number), "destination", "port"]

    def get_local_route6_rule_set_table(
        self, rule_number: RuleNumber, table: str
    ) -> List[str]:
        """Get command path for IPv6 rule routing table."""
        return [
            "policy",
            "local-route6",
            "rule",
            str(rule_number),
            "set",
            "table",
            table,
        ]

    def get_local_route6_rule_set_table_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for IPv6 rule table (for deletion)."""
        return ["policy", "local-route6", "rule", str(rule_number), "set", "table"]
