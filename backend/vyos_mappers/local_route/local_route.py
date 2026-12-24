"""
Local Route Command Mapper

Handles command path generation for VyOS local route policy configuration.
``set vrf`` under a local-route or local-route6 rule exists only on 1.5; its
path methods live on the 1.5 subclass. ``_VERSIONED_NODES`` maps that node to
the subclass path method that defines it; ``versioned_nodes()`` is the set the
device has.
"""

from typing import Any, Dict, FrozenSet, List, Optional, Tuple

from ..base import BaseFeatureMapper
from ..ip_protocols import IP_PROTOCOLS

# Rule type -> CLI node under ``policy``.
FAMILIES: Dict[str, str] = {"ipv4": "local-route", "ipv6": "local-route6"}

# ``set table`` takes this name beside a table number.
TABLE_NAMES: Tuple[str, ...] = ("main",)

# Version-only rule node (key of LocalRouteMapper._VERSIONED_NODES).
SET_VRF = "set vrf"


class LocalRouteMapper(BaseFeatureMapper):
    """Local route policy commands both VyOS versions have."""

    _VERSIONED_NODES: Dict[str, str] = {
        SET_VRF: "get_local_route_rule_set_vrf",
    }

    def versioned_nodes(self) -> FrozenSet[str]:
        """Version-only rule nodes this device has.

        Each one is a path method on the version subclass. Capabilities and
        the builder read this set instead of the version string.
        """
        return frozenset(
            node
            for node, method in self._VERSIONED_NODES.items()
            if callable(getattr(self, method, None))
        )

    def require_node(self, node: str) -> None:
        if node not in self.versioned_nodes():
            raise ValueError(
                f"policy local-route/local-route6 rule {node} is not supported on this device"
            )

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_local_route_config

        return parse_local_route_config(self, full_config)

    def rule_trees(self, full_config: Dict[str, Any], rule_type: str) -> Dict[int, Any]:
        """Raw rule subtrees of one family (reorder)."""
        from .config_parse import rule_trees

        return rule_trees(full_config, FAMILIES[rule_type])

    def rule_tree_paths(self, rule_type: str, rule_number: int, tree: Any) -> List[List[str]]:
        """Set paths that recreate a rule from its config subtree (reorder).

        A value leaf is one path per value and an empty node is the path
        itself, so every address and leaf the device holds is kept.
        """
        base = ["policy", FAMILIES[rule_type], "rule", str(rule_number)]
        paths = [base]

        def walk(prefix: List[str], node: Dict[str, Any]) -> None:
            for key, value in node.items():
                path = prefix + [str(key)]
                if isinstance(value, dict):
                    if value:
                        walk(path, value)
                    else:
                        paths.append(path)
                elif isinstance(value, list):
                    paths.extend(path + [str(item)] for item in value)
                elif value is not None:
                    paths.append(path + [str(value)])

        walk(base, tree if isinstance(tree, dict) else {})
        return paths

    # ========================================================================
    # Value lists
    # ========================================================================

    def protocol_values(self) -> Tuple[str, ...]:
        """Protocol names the device installs a rule for.

        The ``ip-protocol`` validator also takes ``all``, ``tcp_udp``,
        ``icmpv6`` and a negated name, but ``ip rule`` refuses them: the
        commit succeeds and no rule is installed (1.4 and 1.5).
        """
        return IP_PROTOCOLS

    def table_values(self) -> Tuple[str, ...]:
        return TABLE_NAMES

    def vrf_name_characters(self) -> Optional[str]:
        """Character class of the lab ``vrf-name`` validator; None when it has none (1.4)."""
        return None

    # ========================================================================
    # IPv4 Local Route - Rule Paths
    # ========================================================================

    def get_local_route_rule(self, rule_number: int) -> List[str]:
        """Get command path for creating IPv4 local route rule."""
        return ["policy", "local-route", "rule", str(rule_number)]

    def get_local_route_rule_path(self, rule_number: int) -> List[str]:
        """Get command path for IPv4 rule (for deletion)."""
        return ["policy", "local-route", "rule", str(rule_number)]

    # ========================================================================
    # IPv4 Local Route - Rule Properties
    # ========================================================================

    def get_local_route_rule_source(
        self, rule_number: int, source: str
    ) -> List[str]:
        """One IPv4 source address or prefix (a multi leaf)."""
        return ["policy", "local-route", "rule", str(rule_number), "source", "address", source]

    def get_local_route_rule_source_node_path(self, rule_number: int) -> List[str]:
        """The whole source node, address and port."""
        return ["policy", "local-route", "rule", str(rule_number), "source"]

    def get_local_route_rule_source_path(self, rule_number: int) -> List[str]:
        """Every source address; the source port is kept."""
        return ["policy", "local-route", "rule", str(rule_number), "source", "address"]

    def get_local_route_rule_destination(
        self, rule_number: int, destination: str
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

    def get_local_route_rule_destination_node_path(self, rule_number: int) -> List[str]:
        """The whole destination node, address and port."""
        return ["policy", "local-route", "rule", str(rule_number), "destination"]

    def get_local_route_rule_destination_path(self, rule_number: int) -> List[str]:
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
        self, rule_number: int, interface: str
    ) -> List[str]:
        """Get command path for IPv4 rule inbound interface."""
        return [
            "policy",
            "local-route",
            "rule",
            str(rule_number),
            "inbound-interface",
            interface,
        ]

    def get_local_route_rule_inbound_interface_path(
        self, rule_number: int
    ) -> List[str]:
        """Get command path for IPv4 rule inbound interface (for deletion)."""
        return ["policy", "local-route", "rule", str(rule_number), "inbound-interface"]

    def get_local_route_rule_fwmark(self, rule_number: int, fwmark: str) -> List[str]:
        return ["policy", "local-route", "rule", str(rule_number), "fwmark", fwmark]

    def get_local_route_rule_fwmark_path(self, rule_number: int) -> List[str]:
        return ["policy", "local-route", "rule", str(rule_number), "fwmark"]

    def get_local_route_rule_protocol(self, rule_number: int, protocol: str) -> List[str]:
        return ["policy", "local-route", "rule", str(rule_number), "protocol", protocol]

    def get_local_route_rule_protocol_path(self, rule_number: int) -> List[str]:
        return ["policy", "local-route", "rule", str(rule_number), "protocol"]

    def get_local_route_rule_source_port(self, rule_number: int, port: str) -> List[str]:
        return ["policy", "local-route", "rule", str(rule_number), "source", "port", port]

    def get_local_route_rule_source_port_path(self, rule_number: int) -> List[str]:
        return ["policy", "local-route", "rule", str(rule_number), "source", "port"]

    def get_local_route_rule_destination_port(
        self, rule_number: int, port: str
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

    def get_local_route_rule_destination_port_path(self, rule_number: int) -> List[str]:
        return ["policy", "local-route", "rule", str(rule_number), "destination", "port"]

    def get_local_route_rule_set_table(
        self, rule_number: int, table: str
    ) -> List[str]:
        """Get command path for IPv4 rule routing table."""
        return ["policy", "local-route", "rule", str(rule_number), "set", "table", table]

    def get_local_route_rule_set_table_path(self, rule_number: int) -> List[str]:
        """Get command path for IPv4 rule table (for deletion)."""
        return ["policy", "local-route", "rule", str(rule_number), "set", "table"]

    # ========================================================================
    # IPv6 Local Route - Rule Paths
    # ========================================================================

    def get_local_route6_rule(self, rule_number: int) -> List[str]:
        """Get command path for creating IPv6 local route rule."""
        return ["policy", "local-route6", "rule", str(rule_number)]

    def get_local_route6_rule_path(self, rule_number: int) -> List[str]:
        """Get command path for IPv6 rule (for deletion)."""
        return ["policy", "local-route6", "rule", str(rule_number)]

    # ========================================================================
    # IPv6 Local Route - Rule Properties
    # ========================================================================

    def get_local_route6_rule_source(
        self, rule_number: int, source: str
    ) -> List[str]:
        """One IPv6 source address or prefix (a multi leaf)."""
        return ["policy", "local-route6", "rule", str(rule_number), "source", "address", source]

    def get_local_route6_rule_source_node_path(self, rule_number: int) -> List[str]:
        """The whole source node, address and port."""
        return ["policy", "local-route6", "rule", str(rule_number), "source"]

    def get_local_route6_rule_source_path(self, rule_number: int) -> List[str]:
        """Every source address; the source port is kept."""
        return ["policy", "local-route6", "rule", str(rule_number), "source", "address"]

    def get_local_route6_rule_destination(
        self, rule_number: int, destination: str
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

    def get_local_route6_rule_destination_node_path(self, rule_number: int) -> List[str]:
        """The whole destination node, address and port."""
        return ["policy", "local-route6", "rule", str(rule_number), "destination"]

    def get_local_route6_rule_destination_path(self, rule_number: int) -> List[str]:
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
        self, rule_number: int, interface: str
    ) -> List[str]:
        """Get command path for IPv6 rule inbound interface."""
        return [
            "policy",
            "local-route6",
            "rule",
            str(rule_number),
            "inbound-interface",
            interface,
        ]

    def get_local_route6_rule_inbound_interface_path(
        self, rule_number: int
    ) -> List[str]:
        """Get command path for IPv6 rule inbound interface (for deletion)."""
        return ["policy", "local-route6", "rule", str(rule_number), "inbound-interface"]

    def get_local_route6_rule_fwmark(self, rule_number: int, fwmark: str) -> List[str]:
        return ["policy", "local-route6", "rule", str(rule_number), "fwmark", fwmark]

    def get_local_route6_rule_fwmark_path(self, rule_number: int) -> List[str]:
        return ["policy", "local-route6", "rule", str(rule_number), "fwmark"]

    def get_local_route6_rule_protocol(
        self, rule_number: int, protocol: str
    ) -> List[str]:
        return ["policy", "local-route6", "rule", str(rule_number), "protocol", protocol]

    def get_local_route6_rule_protocol_path(self, rule_number: int) -> List[str]:
        return ["policy", "local-route6", "rule", str(rule_number), "protocol"]

    def get_local_route6_rule_source_port(
        self, rule_number: int, port: str
    ) -> List[str]:
        return ["policy", "local-route6", "rule", str(rule_number), "source", "port", port]

    def get_local_route6_rule_source_port_path(self, rule_number: int) -> List[str]:
        return ["policy", "local-route6", "rule", str(rule_number), "source", "port"]

    def get_local_route6_rule_destination_port(
        self, rule_number: int, port: str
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

    def get_local_route6_rule_destination_port_path(self, rule_number: int) -> List[str]:
        return ["policy", "local-route6", "rule", str(rule_number), "destination", "port"]

    def get_local_route6_rule_set_table(
        self, rule_number: int, table: str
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

    def get_local_route6_rule_set_table_path(self, rule_number: int) -> List[str]:
        """Get command path for IPv6 rule table (for deletion)."""
        return ["policy", "local-route6", "rule", str(rule_number), "set", "table"]
