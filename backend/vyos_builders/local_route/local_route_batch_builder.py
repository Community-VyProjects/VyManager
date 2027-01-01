"""
Local Route Batch Builder

Provides all batch operations for VyOS local route policy configuration.
Handles both IPv4 (local-route) and IPv6 (local-route6) rules. A rule node
only one VyOS version has goes through ``_versioned_path`` and raises
``ValueError`` elsewhere. So does a value the lab refuses, or commits without
installing a rule: an address of the other family, a number out of range, a
protocol or table name the device does not route by.
"""

from typing import Any, Dict, List, cast

from vyos_builders.base import BatchBuilder
from vyos_builders.value_checks import address_or_prefix, choice, number, vrf_name, word
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.local_route.local_route import RANGES, SET_VRF, LocalRouteMapper
from vyos_mappers.rule_tree import RuleNumber


class LocalRouteBatchBuilder(BatchBuilder):
    """Complete batch builder for local route policy operations"""

    # Not a batch op: reorder calls it with a raw config subtree.
    _INTERNAL_BUILDER_METHODS = frozenset({"restore_rule"})

    def __init__(self, version: str):
        """Initialize builder with VyOS version."""
        super().__init__(version)

        self.mapper_key = "local_route"
        self.mappers = {self.mapper_key: CommandMapperRegistry.get_mapper(self.mapper_key, version)}

    # ========================================================================
    # Core
    # ========================================================================

    @property
    def m(self) -> LocalRouteMapper:
        return cast(LocalRouteMapper, self.mappers[self.mapper_key])

    def _versioned_path(self, node: str, method: str, *args: Any) -> List[str]:
        """Path for a rule node only one VyOS version has; ValueError elsewhere."""
        mapper = self.m
        mapper.require_node(node)
        return getattr(mapper, method)(*args)

    def _protocol(self, value: str) -> str:
        """A protocol number, or a name the device routes by."""
        bounds = RANGES["protocol"]
        try:
            if value.isdecimal():
                return number("protocol", value, bounds)
            return choice("protocol", value, self.m.protocol_values())
        except ValueError:
            raise ValueError(
                f"protocol {value} is not a protocol name or a number from {bounds['min']} to {bounds['max']}"
            ) from None

    def _table(self, value: str) -> str:
        """A table number, or a table name."""
        bounds, names = RANGES["table"], self.m.table_values()
        try:
            if value.isdecimal():
                return number("table", value, bounds)
            return choice("table", value, names)
        except ValueError:
            raise ValueError(
                f"table must be a number from {bounds['min']} to {bounds['max']}, or {', '.join(names)}"
            ) from None

    def _vrf(self, value: str) -> str:
        return vrf_name("set vrf", value, self.m.vrf_name_characters())

    def restore_rule(self, rule_type: str, rule_number: RuleNumber, tree: Any) -> "LocalRouteBatchBuilder":
        """Recreate a rule under a new number from its config subtree (reorder)."""
        for path in self.m.rule_tree_paths(rule_type, rule_number, tree):
            self.add_set(path)
        return self

    # ========================================================================
    # IPv4 Local Route - Rule Operations
    # ========================================================================

    def set_local_route_rule(self, rule_number: RuleNumber) -> "LocalRouteBatchBuilder":
        """Create IPv4 local route rule."""
        path = self.m.get_local_route_rule(rule_number)
        return self.add_set(path)

    def delete_local_route_rule(self, rule_number: RuleNumber) -> "LocalRouteBatchBuilder":
        """Delete IPv4 local route rule."""
        path = self.m.get_local_route_rule(rule_number)
        return self.add_delete(path)

    # ========================================================================
    # IPv4 Local Route - Rule Properties
    # ========================================================================

    def set_local_route_rule_source(
        self, rule_number: RuleNumber, source: str
    ) -> "LocalRouteBatchBuilder":
        """Add one IPv4 source address or prefix."""
        path = self.m.get_local_route_rule_source(
            rule_number, address_or_prefix("source", source, "ipv4")
        )
        return self.add_set(path)

    def delete_local_route_rule_source(
        self, rule_number: RuleNumber
    ) -> "LocalRouteBatchBuilder":
        """Delete every IPv4 source address; the source port is kept."""
        path = self.m.get_local_route_rule_source_path(
            rule_number
        )
        return self.add_delete(path)

    def delete_local_route_rule_source_address(
        self, rule_number: RuleNumber, source: str
    ) -> "LocalRouteBatchBuilder":
        """Delete one IPv4 source address or prefix."""
        return self.add_delete(self.m.get_local_route_rule_source(rule_number, word("source", source)))

    def delete_local_route_rule_source_node(self, rule_number: RuleNumber) -> "LocalRouteBatchBuilder":
        """Delete the whole IPv4 source match, addresses and port.

        An empty source node left behind passes the device's check for a match
        and makes the rule apply to all traffic.
        """
        return self.add_delete(self.m.get_local_route_rule_source_node_path(rule_number))

    def set_local_route_rule_destination(
        self, rule_number: RuleNumber, destination: str
    ) -> "LocalRouteBatchBuilder":
        """Add one IPv4 destination address or prefix."""
        path = self.m.get_local_route_rule_destination(
            rule_number, address_or_prefix("destination", destination, "ipv4")
        )
        return self.add_set(path)

    def delete_local_route_rule_destination(
        self, rule_number: RuleNumber
    ) -> "LocalRouteBatchBuilder":
        """Delete every IPv4 destination address; the destination port is kept."""
        path = self.m.get_local_route_rule_destination_path(
            rule_number
        )
        return self.add_delete(path)

    def delete_local_route_rule_destination_address(
        self, rule_number: RuleNumber, destination: str
    ) -> "LocalRouteBatchBuilder":
        """Delete one IPv4 destination address or prefix."""
        return self.add_delete(self.m.get_local_route_rule_destination(rule_number, word("destination", destination)))

    def delete_local_route_rule_destination_node(self, rule_number: RuleNumber) -> "LocalRouteBatchBuilder":
        """Delete the whole IPv4 destination match, addresses and port.

        An empty destination node left behind passes the device's check for a match
        and makes the rule apply to all traffic.
        """
        return self.add_delete(self.m.get_local_route_rule_destination_node_path(rule_number))

    def set_local_route_rule_inbound_interface(
        self, rule_number: RuleNumber, interface: str
    ) -> "LocalRouteBatchBuilder":
        """Set IPv4 rule inbound interface."""
        return self.add_set(self.m.get_local_route_rule_inbound_interface(rule_number, interface))

    def delete_local_route_rule_inbound_interface(
        self, rule_number: RuleNumber
    ) -> "LocalRouteBatchBuilder":
        """Delete IPv4 rule inbound interface."""
        path = self.m.get_local_route_rule_inbound_interface_path(rule_number)
        return self.add_delete(path)

    def set_local_route_rule_fwmark(
        self, rule_number: RuleNumber, fwmark: str
    ) -> "LocalRouteBatchBuilder":
        path = self.m.get_local_route_rule_fwmark(
            rule_number, number("fwmark", fwmark, RANGES["fwmark"])
        )
        return self.add_set(path)

    def delete_local_route_rule_fwmark(
        self, rule_number: RuleNumber
    ) -> "LocalRouteBatchBuilder":
        path = self.m.get_local_route_rule_fwmark_path(
            rule_number
        )
        return self.add_delete(path)

    def set_local_route_rule_protocol(
        self, rule_number: RuleNumber, protocol: str
    ) -> "LocalRouteBatchBuilder":
        path = self.m.get_local_route_rule_protocol(
            rule_number, self._protocol(protocol)
        )
        return self.add_set(path)

    def delete_local_route_rule_protocol(
        self, rule_number: RuleNumber
    ) -> "LocalRouteBatchBuilder":
        path = self.m.get_local_route_rule_protocol_path(
            rule_number
        )
        return self.add_delete(path)

    def set_local_route_rule_source_port(
        self, rule_number: RuleNumber, port: str
    ) -> "LocalRouteBatchBuilder":
        path = self.m.get_local_route_rule_source_port(
            rule_number, number("source port", port, RANGES["port"])
        )
        return self.add_set(path)

    def delete_local_route_rule_source_port(
        self, rule_number: RuleNumber
    ) -> "LocalRouteBatchBuilder":
        path = self.m.get_local_route_rule_source_port_path(
            rule_number
        )
        return self.add_delete(path)

    def set_local_route_rule_destination_port(
        self, rule_number: RuleNumber, port: str
    ) -> "LocalRouteBatchBuilder":
        path = self.m.get_local_route_rule_destination_port(
            rule_number, number("destination port", port, RANGES["port"])
        )
        return self.add_set(path)

    def delete_local_route_rule_destination_port(
        self, rule_number: RuleNumber
    ) -> "LocalRouteBatchBuilder":
        path = self.m.get_local_route_rule_destination_port_path(
            rule_number
        )
        return self.add_delete(path)

    def set_local_route_rule_set_table(
        self, rule_number: RuleNumber, table: str
    ) -> "LocalRouteBatchBuilder":
        """Set IPv4 rule routing table."""
        path = self.m.get_local_route_rule_set_table(
            rule_number, self._table(table)
        )
        return self.add_set(path)

    def delete_local_route_rule_set_table(
        self, rule_number: RuleNumber
    ) -> "LocalRouteBatchBuilder":
        """Delete IPv4 rule routing table."""
        path = self.m.get_local_route_rule_set_table_path(
            rule_number
        )
        return self.add_delete(path)

    def set_local_route_rule_set_vrf(
        self, rule_number: RuleNumber, vrf: str
    ) -> "LocalRouteBatchBuilder":
        """Set IPv4 rule VRF (VyOS 1.5+)."""
        path = self._versioned_path(SET_VRF, "get_local_route_rule_set_vrf", rule_number, vrf)
        self._vrf(vrf)
        return self.add_set(path)

    def delete_local_route_rule_set_vrf(
        self, rule_number: RuleNumber
    ) -> "LocalRouteBatchBuilder":
        """Delete IPv4 rule VRF."""
        path = self._versioned_path(SET_VRF, "get_local_route_rule_set_vrf_path", rule_number)
        return self.add_delete(path)

    # ========================================================================
    # IPv6 Local Route - Rule Operations
    # ========================================================================

    def set_local_route6_rule(self, rule_number: RuleNumber) -> "LocalRouteBatchBuilder":
        """Create IPv6 local route rule."""
        path = self.m.get_local_route6_rule(rule_number)
        return self.add_set(path)

    def delete_local_route6_rule(self, rule_number: RuleNumber) -> "LocalRouteBatchBuilder":
        """Delete IPv6 local route rule."""
        path = self.m.get_local_route6_rule(rule_number)
        return self.add_delete(path)

    # ========================================================================
    # IPv6 Local Route - Rule Properties
    # ========================================================================

    def set_local_route6_rule_source(
        self, rule_number: RuleNumber, source: str
    ) -> "LocalRouteBatchBuilder":
        """Add one IPv6 source address or prefix."""
        path = self.m.get_local_route6_rule_source(
            rule_number, address_or_prefix("source", source, "ipv6")
        )
        return self.add_set(path)

    def delete_local_route6_rule_source(
        self, rule_number: RuleNumber
    ) -> "LocalRouteBatchBuilder":
        """Delete every IPv6 source address; the source port is kept."""
        path = self.m.get_local_route6_rule_source_path(
            rule_number
        )
        return self.add_delete(path)

    def delete_local_route6_rule_source_address(
        self, rule_number: RuleNumber, source: str
    ) -> "LocalRouteBatchBuilder":
        """Delete one IPv6 source address or prefix."""
        return self.add_delete(self.m.get_local_route6_rule_source(rule_number, word("source", source)))

    def delete_local_route6_rule_source_node(self, rule_number: RuleNumber) -> "LocalRouteBatchBuilder":
        """Delete the whole IPv6 source match, addresses and port.

        An empty source node left behind passes the device's check for a match
        and makes the rule apply to all traffic.
        """
        return self.add_delete(self.m.get_local_route6_rule_source_node_path(rule_number))

    def set_local_route6_rule_destination(
        self, rule_number: RuleNumber, destination: str
    ) -> "LocalRouteBatchBuilder":
        """Add one IPv6 destination address or prefix."""
        path = self.m.get_local_route6_rule_destination(
            rule_number, address_or_prefix("destination", destination, "ipv6")
        )
        return self.add_set(path)

    def delete_local_route6_rule_destination(
        self, rule_number: RuleNumber
    ) -> "LocalRouteBatchBuilder":
        """Delete every IPv6 destination address; the destination port is kept."""
        path = self.m.get_local_route6_rule_destination_path(
            rule_number
        )
        return self.add_delete(path)

    def delete_local_route6_rule_destination_address(
        self, rule_number: RuleNumber, destination: str
    ) -> "LocalRouteBatchBuilder":
        """Delete one IPv6 destination address or prefix."""
        return self.add_delete(self.m.get_local_route6_rule_destination(rule_number, word("destination", destination)))

    def delete_local_route6_rule_destination_node(self, rule_number: RuleNumber) -> "LocalRouteBatchBuilder":
        """Delete the whole IPv6 destination match, addresses and port.

        An empty destination node left behind passes the device's check for a match
        and makes the rule apply to all traffic.
        """
        return self.add_delete(self.m.get_local_route6_rule_destination_node_path(rule_number))

    def set_local_route6_rule_inbound_interface(
        self, rule_number: RuleNumber, interface: str
    ) -> "LocalRouteBatchBuilder":
        """Set IPv6 rule inbound interface."""
        return self.add_set(self.m.get_local_route6_rule_inbound_interface(rule_number, interface))

    def delete_local_route6_rule_inbound_interface(
        self, rule_number: RuleNumber
    ) -> "LocalRouteBatchBuilder":
        """Delete IPv6 rule inbound interface."""
        path = self.m.get_local_route6_rule_inbound_interface_path(rule_number)
        return self.add_delete(path)

    def set_local_route6_rule_fwmark(
        self, rule_number: RuleNumber, fwmark: str
    ) -> "LocalRouteBatchBuilder":
        path = self.m.get_local_route6_rule_fwmark(
            rule_number, number("fwmark", fwmark, RANGES["fwmark"])
        )
        return self.add_set(path)

    def delete_local_route6_rule_fwmark(
        self, rule_number: RuleNumber
    ) -> "LocalRouteBatchBuilder":
        path = self.m.get_local_route6_rule_fwmark_path(
            rule_number
        )
        return self.add_delete(path)

    def set_local_route6_rule_protocol(
        self, rule_number: RuleNumber, protocol: str
    ) -> "LocalRouteBatchBuilder":
        path = self.m.get_local_route6_rule_protocol(
            rule_number, self._protocol(protocol)
        )
        return self.add_set(path)

    def delete_local_route6_rule_protocol(
        self, rule_number: RuleNumber
    ) -> "LocalRouteBatchBuilder":
        path = self.m.get_local_route6_rule_protocol_path(
            rule_number
        )
        return self.add_delete(path)

    def set_local_route6_rule_source_port(
        self, rule_number: RuleNumber, port: str
    ) -> "LocalRouteBatchBuilder":
        path = self.m.get_local_route6_rule_source_port(
            rule_number, number("source port", port, RANGES["port"])
        )
        return self.add_set(path)

    def delete_local_route6_rule_source_port(
        self, rule_number: RuleNumber
    ) -> "LocalRouteBatchBuilder":
        path = self.m.get_local_route6_rule_source_port_path(
            rule_number
        )
        return self.add_delete(path)

    def set_local_route6_rule_destination_port(
        self, rule_number: RuleNumber, port: str
    ) -> "LocalRouteBatchBuilder":
        path = self.m.get_local_route6_rule_destination_port(
            rule_number, number("destination port", port, RANGES["port"])
        )
        return self.add_set(path)

    def delete_local_route6_rule_destination_port(
        self, rule_number: RuleNumber
    ) -> "LocalRouteBatchBuilder":
        path = self.m.get_local_route6_rule_destination_port_path(
            rule_number
        )
        return self.add_delete(path)

    def set_local_route6_rule_set_table(
        self, rule_number: RuleNumber, table: str
    ) -> "LocalRouteBatchBuilder":
        """Set IPv6 rule routing table."""
        path = self.m.get_local_route6_rule_set_table(
            rule_number, self._table(table)
        )
        return self.add_set(path)

    def delete_local_route6_rule_set_table(
        self, rule_number: RuleNumber
    ) -> "LocalRouteBatchBuilder":
        """Delete IPv6 rule routing table."""
        path = self.m.get_local_route6_rule_set_table_path(
            rule_number
        )
        return self.add_delete(path)

    def set_local_route6_rule_set_vrf(
        self, rule_number: RuleNumber, vrf: str
    ) -> "LocalRouteBatchBuilder":
        """Set IPv6 rule VRF (VyOS 1.5+)."""
        path = self._versioned_path(SET_VRF, "get_local_route6_rule_set_vrf", rule_number, vrf)
        self._vrf(vrf)
        return self.add_set(path)

    def delete_local_route6_rule_set_vrf(
        self, rule_number: RuleNumber
    ) -> "LocalRouteBatchBuilder":
        """Delete IPv6 rule VRF."""
        path = self._versioned_path(SET_VRF, "get_local_route6_rule_set_vrf_path", rule_number)
        return self.add_delete(path)

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        """Feature flags, value lists and ranges for this device."""
        mapper = self.m
        return {
            "version": self.version,
            "features": {
                "ipv4_local_route": {"supported": True},
                "ipv6_local_route": {"supported": True},
                "vrf_support": {"supported": SET_VRF in mapper.versioned_nodes()},
            },
            "values": {
                "protocols": list(mapper.protocol_values()),
                "tables": list(mapper.table_values()),
                "vrf_keywords": mapper.vrf_keywords(),
            },
            "ranges": mapper.ranges(),
        }
