"""
NAT Batch Builder

Provides all NAT batch operations following the standard pattern. ``nat cgnat``
and the rule ``fqdn`` matches exist only on VyOS 1.5: those ops read their path
through ``_versioned_path``, which calls ``require_node`` on the mapper first,
so 1.4 gets a ``ValueError`` and nothing is queued.
"""

from typing import Any, Dict, List, cast

from vyos_mappers import CommandMapperRegistry
from vyos_mappers.nat.nat import CGNAT_NODE, FQDN_NODE, NATMapper
from vyos_mappers.rule_tree import RuleNumber
from vyos_builders.base import BatchBuilder
from vyos_builders.value_checks import choice


class NATBatchBuilder(BatchBuilder):
    """Complete batch builder for NAT operations"""

    # Reorder helper the router calls itself, not a batch op.
    _INTERNAL_BUILDER_METHODS = frozenset({"restore_rule"})

    def __init__(self, version: str):
        """Initialize NAT batch builder."""
        super().__init__(version)

        self.mapper_key = "nat"
        self.mappers = {self.mapper_key: CommandMapperRegistry.get_mapper(self.mapper_key, version)}

    def _mapper(self) -> NATMapper:
        return cast(NATMapper, self.mappers[self.mapper_key])

    def _group_path(self, method: str, rule_number: RuleNumber, group_type: str, *args: Any) -> List[str]:
        """Path under ``source|destination group <group_type>``; ValueError for a type neither lab has."""
        mapper = self._mapper()
        choice("nat group type", group_type, tuple(mapper.group_types()))
        return getattr(mapper, method)(rule_number, group_type, *args)

    def _versioned_path(self, node: str, method: str, *args: Any) -> List[str]:
        """Path under a 1.5-only node; ValueError where the node does not exist."""
        mapper = self._mapper()
        mapper.require_node(node)
        return getattr(mapper, method)(*args)

    def restore_rule(self, nat_type: str, rule_number: RuleNumber, tree: Any) -> "NATBatchBuilder":
        """Recreate a rule from the config subtree the device returned (reorder)."""
        for path in self._mapper().rule_tree_paths(nat_type, rule_number, tree):
            self.add_set(path)
        return self

    # ========================================================================
    # Source NAT Rule Operations
    # ========================================================================

    def set_source_rule(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Create source NAT rule."""
        path = self._mapper().get_source_rule(rule_number)
        return self.add_set(path)

    def delete_source_rule(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete source NAT rule."""
        path = self._mapper().get_source_rule(rule_number)
        return self.add_delete(path)

    def set_source_rule_packet_type(
        self, rule_number: RuleNumber, packet_type: str
    ) -> "NATBatchBuilder":
        """Set source rule packet-type."""
        path = self._mapper().get_source_rule_packet_type(
            rule_number, packet_type
        )
        return self.add_set(path)

    def delete_source_rule_packet_type(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete source rule packet-type."""
        path = self._mapper().get_source_rule_packet_type_path(rule_number)
        return self.add_delete(path)

    def set_source_rule_description(
        self, rule_number: RuleNumber, description: str
    ) -> "NATBatchBuilder":
        """Set source rule description."""
        path = self._mapper().get_source_rule_description(
            rule_number, description
        )
        return self.add_set(path)

    def delete_source_rule_description(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete source rule description."""
        path = self._mapper().get_source_rule_description_path(rule_number)
        return self.add_delete(path)

    def set_source_rule_destination_address(
        self, rule_number: RuleNumber, address: str
    ) -> "NATBatchBuilder":
        """Set source rule destination address."""
        path = self._mapper().get_source_rule_destination_address(
            rule_number, address
        )
        return self.add_set(path)

    def delete_source_rule_destination_address(
        self, rule_number: RuleNumber
    ) -> "NATBatchBuilder":
        """Delete source rule destination address."""
        path = self._mapper().get_source_rule_destination_address_path(
            rule_number
        )
        return self.add_delete(path)

    def set_source_rule_destination_group(
        self, rule_number: RuleNumber, group_type: str, group_name: str
    ) -> "NATBatchBuilder":
        """Set source rule destination group."""
        path = self._group_path(
            "get_source_rule_destination_group", rule_number, group_type, group_name
        )
        return self.add_set(path)

    def delete_source_rule_destination_group(
        self, rule_number: RuleNumber, group_type: str
    ) -> "NATBatchBuilder":
        """Delete source rule destination group."""
        path = self._group_path("get_source_rule_destination_group_path", rule_number, group_type)
        return self.add_delete(path)

    def set_source_rule_destination_port(
        self, rule_number: RuleNumber, port: str
    ) -> "NATBatchBuilder":
        """Set source rule destination port."""
        path = self._mapper().get_source_rule_destination_port(
            rule_number, port
        )
        return self.add_set(path)

    def delete_source_rule_destination_port(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete source rule destination port."""
        path = self._mapper().get_source_rule_destination_port_path(
            rule_number
        )
        return self.add_delete(path)

    def set_source_rule_disable(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Set source rule disable flag."""
        path = self._mapper().get_source_rule_disable(rule_number)
        return self.add_set(path)

    def delete_source_rule_disable(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete source rule disable flag (enable the rule)."""
        path = self._mapper().get_source_rule_disable(rule_number)
        return self.add_delete(path)

    def set_source_rule_exclude(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Set source rule exclude flag."""
        path = self._mapper().get_source_rule_exclude(rule_number)
        return self.add_set(path)

    def delete_source_rule_exclude(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete source rule exclude flag."""
        path = self._mapper().get_source_rule_exclude(rule_number)
        return self.add_delete(path)

    def set_source_rule_load_balance_hash(
        self, rule_number: RuleNumber, hash_type: str
    ) -> "NATBatchBuilder":
        """Set source rule load-balance hash."""
        path = self._mapper().get_source_rule_load_balance_hash(
            rule_number, hash_type
        )
        return self.add_set(path)

    def delete_source_rule_load_balance_hash(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete source rule load-balance hash."""
        path = self._mapper().get_source_rule_load_balance_hash_path(
            rule_number
        )
        return self.add_delete(path)

    def delete_source_rule_load_balance_hash_value(
        self, rule_number: RuleNumber, hash_value: str
    ) -> "NATBatchBuilder":
        """Delete one ``load-balance hash`` value (the leaf is ``multi:``)."""
        path = self._mapper().get_source_rule_load_balance_hash(rule_number, hash_value)
        return self.add_delete(path)

    def set_source_rule_load_balance_backend(
        self, rule_number: RuleNumber, backend: str
    ) -> "NATBatchBuilder":
        """Set source rule load-balance backend."""
        path = self._mapper().get_source_rule_load_balance_backend(
            rule_number, backend
        )
        return self.add_set(path)

    def delete_source_rule_load_balance_backend(
        self, rule_number: RuleNumber, backend: str
    ) -> "NATBatchBuilder":
        """Delete source rule load-balance backend."""
        path = self._mapper().get_source_rule_load_balance_backend_path(
            rule_number, backend
        )
        return self.add_delete(path)

    def set_source_rule_log(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Set source rule log flag."""
        path = self._mapper().get_source_rule_log(rule_number)
        return self.add_set(path)

    def delete_source_rule_log(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete source rule log flag."""
        path = self._mapper().get_source_rule_log(rule_number)
        return self.add_delete(path)

    def delete_source_rule_outbound_interface(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete source rule outbound-interface (the name or group under it)."""
        path = self._mapper().get_source_rule_outbound_interface(rule_number)
        return self.add_delete(path)

    def set_source_rule_outbound_interface_name(
        self, rule_number: RuleNumber, interface: str
    ) -> "NATBatchBuilder":
        """Set source rule outbound-interface name."""
        path = self._mapper().get_source_rule_outbound_interface_name(
            rule_number, interface
        )
        return self.add_set(path)

    def delete_source_rule_outbound_interface_name(
        self, rule_number: RuleNumber
    ) -> "NATBatchBuilder":
        """Delete source rule outbound-interface name."""
        path = self._mapper().get_source_rule_outbound_interface_name_path(
            rule_number
        )
        return self.add_delete(path)

    def set_source_rule_outbound_interface_group(
        self, rule_number: RuleNumber, group: str
    ) -> "NATBatchBuilder":
        """Set source rule outbound-interface group."""
        path = self._mapper().get_source_rule_outbound_interface_group(
            rule_number, group
        )
        return self.add_set(path)

    def delete_source_rule_outbound_interface_group(
        self, rule_number: RuleNumber
    ) -> "NATBatchBuilder":
        """Delete source rule outbound-interface group."""
        path = self._mapper().get_source_rule_outbound_interface_group_path(
            rule_number
        )
        return self.add_delete(path)

    def set_source_rule_protocol(
        self, rule_number: RuleNumber, protocol: str
    ) -> "NATBatchBuilder":
        """Set source rule protocol."""
        path = self._mapper().get_source_rule_protocol(rule_number, protocol)
        return self.add_set(path)

    def delete_source_rule_protocol(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete source rule protocol."""
        path = self._mapper().get_source_rule_protocol_path(rule_number)
        return self.add_delete(path)

    def set_source_rule_source_address(
        self, rule_number: RuleNumber, address: str
    ) -> "NATBatchBuilder":
        """Set source rule source address."""
        path = self._mapper().get_source_rule_source_address(
            rule_number, address
        )
        return self.add_set(path)

    def delete_source_rule_source_address(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete source rule source address."""
        path = self._mapper().get_source_rule_source_address_path(rule_number)
        return self.add_delete(path)

    def set_source_rule_source_group(
        self, rule_number: RuleNumber, group_type: str, group_name: str
    ) -> "NATBatchBuilder":
        """Set source rule source group."""
        path = self._group_path(
            "get_source_rule_source_group", rule_number, group_type, group_name
        )
        return self.add_set(path)

    def delete_source_rule_source_group(
        self, rule_number: RuleNumber, group_type: str
    ) -> "NATBatchBuilder":
        """Delete source rule source group."""
        path = self._group_path("get_source_rule_source_group_path", rule_number, group_type)
        return self.add_delete(path)

    def set_source_rule_source_port(
        self, rule_number: RuleNumber, port: str
    ) -> "NATBatchBuilder":
        """Set source rule source port."""
        path = self._mapper().get_source_rule_source_port(rule_number, port)
        return self.add_set(path)

    def delete_source_rule_source_port(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete source rule source port."""
        path = self._mapper().get_source_rule_source_port_path(rule_number)
        return self.add_delete(path)

    def set_source_rule_translation_address(
        self, rule_number: RuleNumber, address: str
    ) -> "NATBatchBuilder":
        """Set source rule translation address."""
        path = self._mapper().get_source_rule_translation_address(
            rule_number, address
        )
        return self.add_set(path)

    def delete_source_rule_translation_address(
        self, rule_number: RuleNumber
    ) -> "NATBatchBuilder":
        """Delete source rule translation address."""
        path = self._mapper().get_source_rule_translation_address_path(
            rule_number
        )
        return self.add_delete(path)

    def set_source_rule_translation_port(
        self, rule_number: RuleNumber, port: str
    ) -> "NATBatchBuilder":
        """Set source rule translation port."""
        path = self._mapper().get_source_rule_translation_port(
            rule_number, port
        )
        return self.add_set(path)

    def delete_source_rule_translation_port(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete source rule translation port."""
        path = self._mapper().get_source_rule_translation_port_path(rule_number)
        return self.add_delete(path)

    def set_source_rule_source_fqdn(
        self, rule_number: RuleNumber, fqdn: str
    ) -> "NATBatchBuilder":
        """Set source rule source FQDN."""
        path = self._versioned_path(FQDN_NODE, "get_source_rule_source_fqdn", rule_number, fqdn)
        return self.add_set(path)

    def delete_source_rule_source_fqdn(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete source rule source FQDN."""
        path = self._versioned_path(FQDN_NODE, "get_source_rule_source_fqdn_path", rule_number)
        return self.add_delete(path)

    def set_source_rule_destination_fqdn(
        self, rule_number: RuleNumber, fqdn: str
    ) -> "NATBatchBuilder":
        """Set source rule destination FQDN."""
        path = self._versioned_path(FQDN_NODE, "get_source_rule_destination_fqdn", rule_number, fqdn)
        return self.add_set(path)

    def delete_source_rule_destination_fqdn(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete source rule destination FQDN."""
        path = self._versioned_path(FQDN_NODE, "get_source_rule_destination_fqdn_path", rule_number)
        return self.add_delete(path)

    def set_source_rule_translation_options_address_mapping(
        self, rule_number: RuleNumber, value: str
    ) -> "NATBatchBuilder":
        """Set source rule translation options address-mapping."""
        path = self._mapper().get_source_rule_translation_options_address_mapping(
            rule_number, value
        )
        return self.add_set(path)

    def delete_source_rule_translation_options_address_mapping(
        self, rule_number: RuleNumber
    ) -> "NATBatchBuilder":
        """Delete source rule translation options address-mapping."""
        path = self._mapper().get_source_rule_translation_options_address_mapping_path(
            rule_number
        )
        return self.add_delete(path)

    def set_source_rule_translation_options_port_mapping(
        self, rule_number: RuleNumber, value: str
    ) -> "NATBatchBuilder":
        """Set source rule translation options port-mapping."""
        path = self._mapper().get_source_rule_translation_options_port_mapping(
            rule_number, value
        )
        return self.add_set(path)

    def delete_source_rule_translation_options_port_mapping(
        self, rule_number: RuleNumber
    ) -> "NATBatchBuilder":
        """Delete source rule translation options port-mapping."""
        path = self._mapper().get_source_rule_translation_options_port_mapping_path(
            rule_number
        )
        return self.add_delete(path)

    def set_source_rule_load_balance_backend_weight(
        self, rule_number: RuleNumber, backend: str, weight: str
    ) -> "NATBatchBuilder":
        """Set source rule load-balance backend weight."""
        path = self._mapper().get_source_rule_load_balance_backend_weight(
            rule_number, backend, weight
        )
        return self.add_set(path)

    def delete_source_rule_load_balance_backend_weight(
        self, rule_number: RuleNumber, backend: str
    ) -> "NATBatchBuilder":
        """Delete source rule load-balance backend weight."""
        path = self._mapper().get_source_rule_load_balance_backend_weight_path(
            rule_number, backend
        )
        return self.add_delete(path)

    # ========================================================================
    # Destination NAT Rule Operations
    # ========================================================================

    def set_destination_rule(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Create destination NAT rule."""
        path = self._mapper().get_destination_rule(rule_number)
        return self.add_set(path)

    def delete_destination_rule(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete destination NAT rule."""
        path = self._mapper().get_destination_rule(rule_number)
        return self.add_delete(path)

    def set_destination_rule_packet_type(
        self, rule_number: RuleNumber, packet_type: str
    ) -> "NATBatchBuilder":
        """Set destination rule packet-type."""
        path = self._mapper().get_destination_rule_packet_type(
            rule_number, packet_type
        )
        return self.add_set(path)

    def delete_destination_rule_packet_type(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete destination rule packet-type."""
        path = self._mapper().get_destination_rule_packet_type_path(
            rule_number
        )
        return self.add_delete(path)

    def set_destination_rule_description(
        self, rule_number: RuleNumber, description: str
    ) -> "NATBatchBuilder":
        """Set destination rule description."""
        path = self._mapper().get_destination_rule_description(
            rule_number, description
        )
        return self.add_set(path)

    def delete_destination_rule_description(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete destination rule description."""
        path = self._mapper().get_destination_rule_description_path(
            rule_number
        )
        return self.add_delete(path)

    def set_destination_rule_destination_address(
        self, rule_number: RuleNumber, address: str
    ) -> "NATBatchBuilder":
        """Set destination rule destination address."""
        path = self._mapper().get_destination_rule_destination_address(
            rule_number, address
        )
        return self.add_set(path)

    def delete_destination_rule_destination_address(
        self, rule_number: RuleNumber
    ) -> "NATBatchBuilder":
        """Delete destination rule destination address."""
        path = self._mapper().get_destination_rule_destination_address_path(
            rule_number
        )
        return self.add_delete(path)

    def set_destination_rule_destination_group(
        self, rule_number: RuleNumber, group_type: str, group_name: str
    ) -> "NATBatchBuilder":
        """Set destination rule destination group."""
        path = self._group_path(
            "get_destination_rule_destination_group", rule_number, group_type, group_name
        )
        return self.add_set(path)

    def delete_destination_rule_destination_group(
        self, rule_number: RuleNumber, group_type: str
    ) -> "NATBatchBuilder":
        """Delete destination rule destination group."""
        path = self._group_path("get_destination_rule_destination_group_path", rule_number, group_type)
        return self.add_delete(path)

    def set_destination_rule_destination_port(
        self, rule_number: RuleNumber, port: str
    ) -> "NATBatchBuilder":
        """Set destination rule destination port."""
        path = self._mapper().get_destination_rule_destination_port(
            rule_number, port
        )
        return self.add_set(path)

    def delete_destination_rule_destination_port(
        self, rule_number: RuleNumber
    ) -> "NATBatchBuilder":
        """Delete destination rule destination port."""
        path = self._mapper().get_destination_rule_destination_port_path(
            rule_number
        )
        return self.add_delete(path)

    def set_destination_rule_disable(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Set destination rule disable flag."""
        path = self._mapper().get_destination_rule_disable(rule_number)
        return self.add_set(path)

    def delete_destination_rule_disable(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete destination rule disable flag (enable the rule)."""
        path = self._mapper().get_destination_rule_disable(rule_number)
        return self.add_delete(path)

    def set_destination_rule_exclude(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Set destination rule exclude flag."""
        path = self._mapper().get_destination_rule_exclude(rule_number)
        return self.add_set(path)

    def delete_destination_rule_exclude(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete destination rule exclude flag."""
        path = self._mapper().get_destination_rule_exclude(rule_number)
        return self.add_delete(path)

    def set_destination_rule_load_balance_hash(
        self, rule_number: RuleNumber, hash_type: str
    ) -> "NATBatchBuilder":
        """Set destination rule load-balance hash."""
        path = self._mapper().get_destination_rule_load_balance_hash(
            rule_number, hash_type
        )
        return self.add_set(path)

    def delete_destination_rule_load_balance_hash(
        self, rule_number: RuleNumber
    ) -> "NATBatchBuilder":
        """Delete destination rule load-balance hash."""
        path = self._mapper().get_destination_rule_load_balance_hash_path(
            rule_number
        )
        return self.add_delete(path)

    def delete_destination_rule_load_balance_hash_value(
        self, rule_number: RuleNumber, hash_value: str
    ) -> "NATBatchBuilder":
        """Delete one ``load-balance hash`` value (the leaf is ``multi:``)."""
        path = self._mapper().get_destination_rule_load_balance_hash(rule_number, hash_value)
        return self.add_delete(path)

    def set_destination_rule_load_balance_backend(
        self, rule_number: RuleNumber, backend: str
    ) -> "NATBatchBuilder":
        """Set destination rule load-balance backend."""
        path = self._mapper().get_destination_rule_load_balance_backend(
            rule_number, backend
        )
        return self.add_set(path)

    def delete_destination_rule_load_balance_backend(
        self, rule_number: RuleNumber, backend: str
    ) -> "NATBatchBuilder":
        """Delete destination rule load-balance backend."""
        path = self._mapper().get_destination_rule_load_balance_backend_path(
            rule_number, backend
        )
        return self.add_delete(path)

    def set_destination_rule_log(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Set destination rule log flag."""
        path = self._mapper().get_destination_rule_log(rule_number)
        return self.add_set(path)

    def delete_destination_rule_log(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete destination rule log flag."""
        path = self._mapper().get_destination_rule_log(rule_number)
        return self.add_delete(path)

    def delete_destination_rule_inbound_interface(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete destination rule inbound-interface (the name or group under it)."""
        path = self._mapper().get_destination_rule_inbound_interface(rule_number)
        return self.add_delete(path)

    def set_destination_rule_inbound_interface_name(
        self, rule_number: RuleNumber, interface: str
    ) -> "NATBatchBuilder":
        """Set destination rule inbound-interface name."""
        path = self._mapper().get_destination_rule_inbound_interface_name(
            rule_number, interface
        )
        return self.add_set(path)

    def delete_destination_rule_inbound_interface_name(
        self, rule_number: RuleNumber
    ) -> "NATBatchBuilder":
        """Delete destination rule inbound-interface name."""
        path = self._mapper().get_destination_rule_inbound_interface_name_path(
            rule_number
        )
        return self.add_delete(path)

    def set_destination_rule_inbound_interface_group(
        self, rule_number: RuleNumber, group: str
    ) -> "NATBatchBuilder":
        """Set destination rule inbound-interface group."""
        path = self._mapper().get_destination_rule_inbound_interface_group(
            rule_number, group
        )
        return self.add_set(path)

    def delete_destination_rule_inbound_interface_group(
        self, rule_number: RuleNumber
    ) -> "NATBatchBuilder":
        """Delete destination rule inbound-interface group."""
        path = self._mapper().get_destination_rule_inbound_interface_group_path(
            rule_number
        )
        return self.add_delete(path)

    def set_destination_rule_protocol(
        self, rule_number: RuleNumber, protocol: str
    ) -> "NATBatchBuilder":
        """Set destination rule protocol."""
        path = self._mapper().get_destination_rule_protocol(
            rule_number, protocol
        )
        return self.add_set(path)

    def delete_destination_rule_protocol(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete destination rule protocol."""
        path = self._mapper().get_destination_rule_protocol_path(rule_number)
        return self.add_delete(path)

    def set_destination_rule_source_address(
        self, rule_number: RuleNumber, address: str
    ) -> "NATBatchBuilder":
        """Set destination rule source address."""
        path = self._mapper().get_destination_rule_source_address(
            rule_number, address
        )
        return self.add_set(path)

    def delete_destination_rule_source_address(
        self, rule_number: RuleNumber
    ) -> "NATBatchBuilder":
        """Delete destination rule source address."""
        path = self._mapper().get_destination_rule_source_address_path(
            rule_number
        )
        return self.add_delete(path)

    def set_destination_rule_source_group(
        self, rule_number: RuleNumber, group_type: str, group_name: str
    ) -> "NATBatchBuilder":
        """Set destination rule source group."""
        path = self._group_path(
            "get_destination_rule_source_group", rule_number, group_type, group_name
        )
        return self.add_set(path)

    def delete_destination_rule_source_group(
        self, rule_number: RuleNumber, group_type: str
    ) -> "NATBatchBuilder":
        """Delete destination rule source group."""
        path = self._group_path("get_destination_rule_source_group_path", rule_number, group_type)
        return self.add_delete(path)

    def set_destination_rule_source_port(
        self, rule_number: RuleNumber, port: str
    ) -> "NATBatchBuilder":
        """Set destination rule source port."""
        path = self._mapper().get_destination_rule_source_port(
            rule_number, port
        )
        return self.add_set(path)

    def delete_destination_rule_source_port(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete destination rule source port."""
        path = self._mapper().get_destination_rule_source_port_path(
            rule_number
        )
        return self.add_delete(path)

    def set_destination_rule_translation_address(
        self, rule_number: RuleNumber, address: str
    ) -> "NATBatchBuilder":
        """Set destination rule translation address."""
        path = self._mapper().get_destination_rule_translation_address(
            rule_number, address
        )
        return self.add_set(path)

    def delete_destination_rule_translation_address(
        self, rule_number: RuleNumber
    ) -> "NATBatchBuilder":
        """Delete destination rule translation address."""
        path = self._mapper().get_destination_rule_translation_address_path(
            rule_number
        )
        return self.add_delete(path)

    def set_destination_rule_translation_port(
        self, rule_number: RuleNumber, port: str
    ) -> "NATBatchBuilder":
        """Set destination rule translation port."""
        path = self._mapper().get_destination_rule_translation_port(
            rule_number, port
        )
        return self.add_set(path)

    def delete_destination_rule_translation_port(
        self, rule_number: RuleNumber
    ) -> "NATBatchBuilder":
        """Delete destination rule translation port."""
        path = self._mapper().get_destination_rule_translation_port_path(
            rule_number
        )
        return self.add_delete(path)

    def set_destination_rule_source_fqdn(
        self, rule_number: RuleNumber, fqdn: str
    ) -> "NATBatchBuilder":
        """Set destination rule source FQDN."""
        path = self._versioned_path(FQDN_NODE, "get_destination_rule_source_fqdn", rule_number, fqdn)
        return self.add_set(path)

    def delete_destination_rule_source_fqdn(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete destination rule source FQDN."""
        path = self._versioned_path(FQDN_NODE, "get_destination_rule_source_fqdn_path", rule_number)
        return self.add_delete(path)

    def set_destination_rule_destination_fqdn(
        self, rule_number: RuleNumber, fqdn: str
    ) -> "NATBatchBuilder":
        """Set destination rule destination FQDN."""
        path = self._versioned_path(FQDN_NODE, "get_destination_rule_destination_fqdn", rule_number, fqdn)
        return self.add_set(path)

    def delete_destination_rule_destination_fqdn(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete destination rule destination FQDN."""
        path = self._versioned_path(FQDN_NODE, "get_destination_rule_destination_fqdn_path", rule_number)
        return self.add_delete(path)

    def set_destination_rule_translation_options_address_mapping(
        self, rule_number: RuleNumber, value: str
    ) -> "NATBatchBuilder":
        """Set destination rule translation options address-mapping."""
        path = self._mapper().get_destination_rule_translation_options_address_mapping(
            rule_number, value
        )
        return self.add_set(path)

    def delete_destination_rule_translation_options_address_mapping(
        self, rule_number: RuleNumber
    ) -> "NATBatchBuilder":
        """Delete destination rule translation options address-mapping."""
        path = self._mapper().get_destination_rule_translation_options_address_mapping_path(
            rule_number
        )
        return self.add_delete(path)

    def set_destination_rule_translation_options_port_mapping(
        self, rule_number: RuleNumber, value: str
    ) -> "NATBatchBuilder":
        """Set destination rule translation options port-mapping."""
        path = self._mapper().get_destination_rule_translation_options_port_mapping(
            rule_number, value
        )
        return self.add_set(path)

    def delete_destination_rule_translation_options_port_mapping(
        self, rule_number: RuleNumber
    ) -> "NATBatchBuilder":
        """Delete destination rule translation options port-mapping."""
        path = self._mapper().get_destination_rule_translation_options_port_mapping_path(
            rule_number
        )
        return self.add_delete(path)

    def set_destination_rule_translation_redirect(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Set the destination rule translation redirect node (redirect to the router, port unchanged)."""
        path = self._mapper().get_destination_rule_translation_redirect(rule_number)
        return self.add_set(path)

    def delete_destination_rule_translation_redirect(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete the destination rule translation redirect node, its port included."""
        path = self._mapper().get_destination_rule_translation_redirect(rule_number)
        return self.add_delete(path)

    def set_destination_rule_translation_redirect_port(
        self, rule_number: RuleNumber, port: str
    ) -> "NATBatchBuilder":
        """Set destination rule translation redirect port."""
        path = self._mapper().get_destination_rule_translation_redirect_port(
            rule_number, port
        )
        return self.add_set(path)

    def delete_destination_rule_translation_redirect_port(
        self, rule_number: RuleNumber
    ) -> "NATBatchBuilder":
        """Delete destination rule translation redirect port."""
        path = self._mapper().get_destination_rule_translation_redirect_port_path(
            rule_number
        )
        return self.add_delete(path)

    def set_destination_rule_load_balance_backend_weight(
        self, rule_number: RuleNumber, backend: str, weight: str
    ) -> "NATBatchBuilder":
        """Set destination rule load-balance backend weight."""
        path = self._mapper().get_destination_rule_load_balance_backend_weight(
            rule_number, backend, weight
        )
        return self.add_set(path)

    def delete_destination_rule_load_balance_backend_weight(
        self, rule_number: RuleNumber, backend: str
    ) -> "NATBatchBuilder":
        """Delete destination rule load-balance backend weight."""
        path = self._mapper().get_destination_rule_load_balance_backend_weight_path(
            rule_number, backend
        )
        return self.add_delete(path)

    # ========================================================================
    # Static NAT Rule Operations
    # ========================================================================

    def set_static_rule(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Create static NAT rule."""
        path = self._mapper().get_static_rule(rule_number)
        return self.add_set(path)

    def delete_static_rule(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete static NAT rule."""
        path = self._mapper().get_static_rule(rule_number)
        return self.add_delete(path)

    def set_static_rule_description(
        self, rule_number: RuleNumber, description: str
    ) -> "NATBatchBuilder":
        """Set static rule description."""
        path = self._mapper().get_static_rule_description(
            rule_number, description
        )
        return self.add_set(path)

    def delete_static_rule_description(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete static rule description."""
        path = self._mapper().get_static_rule_description_path(rule_number)
        return self.add_delete(path)

    def set_static_rule_log(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Set static rule log flag."""
        path = self._mapper().get_static_rule_log(rule_number)
        return self.add_set(path)

    def delete_static_rule_log(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete static rule log flag."""
        path = self._mapper().get_static_rule_log(rule_number)
        return self.add_delete(path)

    def set_static_rule_destination_address(
        self, rule_number: RuleNumber, address: str
    ) -> "NATBatchBuilder":
        """Set static rule destination address."""
        path = self._mapper().get_static_rule_destination_address(
            rule_number, address
        )
        return self.add_set(path)

    def delete_static_rule_destination_address(
        self, rule_number: RuleNumber
    ) -> "NATBatchBuilder":
        """Delete static rule destination address."""
        path = self._mapper().get_static_rule_destination_address_path(
            rule_number
        )
        return self.add_delete(path)

    def set_static_rule_inbound_interface(
        self, rule_number: RuleNumber, interface: str
    ) -> "NATBatchBuilder":
        """Set static rule inbound-interface."""
        path = self._mapper().get_static_rule_inbound_interface(
            rule_number, interface
        )
        return self.add_set(path)

    def delete_static_rule_inbound_interface(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete static rule inbound-interface."""
        path = self._mapper().get_static_rule_inbound_interface_path(
            rule_number
        )
        return self.add_delete(path)

    def set_static_rule_translation_address(
        self, rule_number: RuleNumber, address: str
    ) -> "NATBatchBuilder":
        """Set static rule translation address."""
        path = self._mapper().get_static_rule_translation_address(
            rule_number, address
        )
        return self.add_set(path)

    def delete_static_rule_translation_address(
        self, rule_number: RuleNumber
    ) -> "NATBatchBuilder":
        """Delete static rule translation address."""
        path = self._mapper().get_static_rule_translation_address_path(
            rule_number
        )
        return self.add_delete(path)

    def delete_static_rule_translation(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete the static rule translation node (the address alone leaves an empty node the commit rejects)."""
        path = self._mapper().get_static_rule_translation(rule_number)
        return self.add_delete(path)

    # ========================================================================
    # CGNAT Operations (1.5 only)
    # ========================================================================

    def delete_cgnat(self) -> "NATBatchBuilder":
        """Delete the whole CGNAT tree (pools and rules depend on each other)."""
        path = self._versioned_path(CGNAT_NODE, "get_cgnat")
        return self.add_delete(path)

    def set_cgnat_log_allocation(self) -> "NATBatchBuilder":
        """Enable CGNAT log-allocation."""
        path = self._versioned_path(CGNAT_NODE, "get_cgnat_log_allocation")
        return self.add_set(path)

    def delete_cgnat_log_allocation(self) -> "NATBatchBuilder":
        """Disable CGNAT log-allocation."""
        path = self._versioned_path(CGNAT_NODE, "get_cgnat_log_allocation")
        return self.add_delete(path)

    # -- External Pool --

    def set_cgnat_pool_external(self, pool_name: str) -> "NATBatchBuilder":
        """Create CGNAT external pool."""
        path = self._versioned_path(CGNAT_NODE, "get_cgnat_pool_external", pool_name)
        return self.add_set(path)

    def delete_cgnat_pool_external(self, pool_name: str) -> "NATBatchBuilder":
        """Delete CGNAT external pool."""
        path = self._versioned_path(CGNAT_NODE, "get_cgnat_pool_external", pool_name)
        return self.add_delete(path)

    def set_cgnat_pool_external_port_range(
        self, pool_name: str, port_range: str
    ) -> "NATBatchBuilder":
        """Set CGNAT external pool external-port-range."""
        path = self._versioned_path(CGNAT_NODE, "get_cgnat_pool_external_port_range", pool_name, port_range)
        return self.add_set(path)

    def delete_cgnat_pool_external_port_range(self, pool_name: str) -> "NATBatchBuilder":
        """Delete CGNAT external pool external-port-range."""
        path = self._versioned_path(CGNAT_NODE, "get_cgnat_pool_external_port_range_path", pool_name)
        return self.add_delete(path)

    def set_cgnat_pool_external_per_user_limit_port(
        self, pool_name: str, port: str
    ) -> "NATBatchBuilder":
        """Set CGNAT external pool per-user-limit port."""
        path = self._versioned_path(CGNAT_NODE, "get_cgnat_pool_external_per_user_limit_port", pool_name, port)
        return self.add_set(path)

    def delete_cgnat_pool_external_per_user_limit_port(self, pool_name: str) -> "NATBatchBuilder":
        """Delete CGNAT external pool per-user-limit port."""
        path = self._versioned_path(CGNAT_NODE, "get_cgnat_pool_external_per_user_limit_port_path", pool_name)
        return self.add_delete(path)

    def delete_cgnat_pool_external_per_user_limit(self, pool_name: str) -> "NATBatchBuilder":
        """Delete CGNAT external pool per-user-limit (the port delete leaves the empty node)."""
        path = self._versioned_path(
            CGNAT_NODE, "get_cgnat_pool_external_per_user_limit_path", pool_name
        )
        return self.add_delete(path)

    def set_cgnat_pool_external_range(
        self, pool_name: str, ip_range: str
    ) -> "NATBatchBuilder":
        """Add CGNAT external pool range."""
        path = self._versioned_path(CGNAT_NODE, "get_cgnat_pool_external_range", pool_name, ip_range)
        return self.add_set(path)

    def delete_cgnat_pool_external_range(
        self, pool_name: str, ip_range: str
    ) -> "NATBatchBuilder":
        """Delete CGNAT external pool range."""
        path = self._versioned_path(CGNAT_NODE, "get_cgnat_pool_external_range", pool_name, ip_range)
        return self.add_delete(path)

    def set_cgnat_pool_external_range_seq(
        self, pool_name: str, ip_range: str, seq: str
    ) -> "NATBatchBuilder":
        """Set CGNAT external pool range sequence."""
        path = self._versioned_path(CGNAT_NODE, "get_cgnat_pool_external_range_seq", pool_name, ip_range, seq)
        return self.add_set(path)

    def delete_cgnat_pool_external_range_seq(
        self, pool_name: str, ip_range: str
    ) -> "NATBatchBuilder":
        """Delete CGNAT external pool range sequence."""
        path = self._versioned_path(CGNAT_NODE, "get_cgnat_pool_external_range_seq_path", pool_name, ip_range)
        return self.add_delete(path)

    # -- Internal Pool --

    def set_cgnat_pool_internal(self, pool_name: str) -> "NATBatchBuilder":
        """Create CGNAT internal pool."""
        path = self._versioned_path(CGNAT_NODE, "get_cgnat_pool_internal", pool_name)
        return self.add_set(path)

    def delete_cgnat_pool_internal(self, pool_name: str) -> "NATBatchBuilder":
        """Delete CGNAT internal pool."""
        path = self._versioned_path(CGNAT_NODE, "get_cgnat_pool_internal", pool_name)
        return self.add_delete(path)

    def set_cgnat_pool_internal_range(
        self, pool_name: str, ip_range: str
    ) -> "NATBatchBuilder":
        """Add CGNAT internal pool range."""
        path = self._versioned_path(CGNAT_NODE, "get_cgnat_pool_internal_range", pool_name, ip_range)
        return self.add_set(path)

    def delete_cgnat_pool_internal_range(
        self, pool_name: str, ip_range: str
    ) -> "NATBatchBuilder":
        """Delete CGNAT internal pool range."""
        path = self._versioned_path(CGNAT_NODE, "get_cgnat_pool_internal_range", pool_name, ip_range)
        return self.add_delete(path)

    # -- CGNAT Rules --

    def set_cgnat_rule(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Create CGNAT rule."""
        path = self._versioned_path(CGNAT_NODE, "get_cgnat_rule", rule_number)
        return self.add_set(path)

    def delete_cgnat_rule(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete CGNAT rule."""
        path = self._versioned_path(CGNAT_NODE, "get_cgnat_rule", rule_number)
        return self.add_delete(path)

    def set_cgnat_rule_source_pool(
        self, rule_number: RuleNumber, pool_name: str
    ) -> "NATBatchBuilder":
        """Set CGNAT rule source pool."""
        path = self._versioned_path(CGNAT_NODE, "get_cgnat_rule_source_pool", rule_number, pool_name)
        return self.add_set(path)

    def delete_cgnat_rule_source_pool(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete CGNAT rule source pool."""
        path = self._versioned_path(CGNAT_NODE, "get_cgnat_rule_source_pool_path", rule_number)
        return self.add_delete(path)

    def set_cgnat_rule_translation_pool(
        self, rule_number: RuleNumber, pool_name: str
    ) -> "NATBatchBuilder":
        """Set CGNAT rule translation pool."""
        path = self._versioned_path(CGNAT_NODE, "get_cgnat_rule_translation_pool", rule_number, pool_name)
        return self.add_set(path)

    def delete_cgnat_rule_translation_pool(self, rule_number: RuleNumber) -> "NATBatchBuilder":
        """Delete CGNAT rule translation pool."""
        path = self._versioned_path(CGNAT_NODE, "get_cgnat_rule_translation_pool_path", rule_number)
        return self.add_delete(path)

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        """Get capabilities for the current VyOS version."""
        mapper = self._mapper()
        versioned = mapper.versioned_nodes()
        cgnat_supported = CGNAT_NODE in versioned
        fqdn_supported = FQDN_NODE in versioned

        capabilities = {
            "nat_types": {
                "source": {
                    "supported": True,
                    "description": "Source NAT (SNAT) and Masquerade"
                },
                "destination": {
                    "supported": True,
                    "description": "Destination NAT (DNAT) for port forwarding"
                },
                "static": {
                    "supported": True,
                    "description": "Static 1:1 NAT mapping"
                },
                "cgnat": {
                    "supported": cgnat_supported,
                    "description": "Carrier-grade NAT (CGNAT) with internal/external pools"
                }
            },
            "features": {
                "fqdn": {"supported": fqdn_supported, "description": "FQDN-based matching for source/destination"},
            },
            "values": {
                "protocols": mapper.protocols(),
                "packet_types": mapper.packet_types(),
                "load_balance_hashes": mapper.load_balance_hashes(),
                "static_inbound_interface_keywords": mapper.static_inbound_interface_keywords(),
                "source_translation_keywords": mapper.source_translation_keywords(),
                "address_mappings": mapper.address_mappings(),
                "port_mappings": mapper.port_mappings(),
                "group_types": mapper.group_types(),
            },
            "ranges": mapper.ranges(),
            "operations": {
                "source_nat": [
                    "set_source_rule",
                    "delete_source_rule",
                    "set_source_rule_packet_type",
                    "delete_source_rule_packet_type",
                    "set_source_rule_description",
                    "delete_source_rule_description",
                    "set_source_rule_destination_address",
                    "delete_source_rule_destination_address",
                    "set_source_rule_destination_fqdn",
                    "delete_source_rule_destination_fqdn",
                    "set_source_rule_destination_group",
                    "delete_source_rule_destination_group",
                    "set_source_rule_destination_port",
                    "delete_source_rule_destination_port",
                    "set_source_rule_disable",
                    "delete_source_rule_disable",
                    "set_source_rule_exclude",
                    "delete_source_rule_exclude",
                    "set_source_rule_load_balance_hash",
                    "delete_source_rule_load_balance_hash",
                    "delete_source_rule_load_balance_hash_value",
                    "set_source_rule_load_balance_backend",
                    "delete_source_rule_load_balance_backend",
                    "set_source_rule_load_balance_backend_weight",
                    "delete_source_rule_load_balance_backend_weight",
                    "set_source_rule_log",
                    "delete_source_rule_log",
                    "delete_source_rule_outbound_interface",
                    "set_source_rule_outbound_interface_name",
                    "delete_source_rule_outbound_interface_name",
                    "set_source_rule_outbound_interface_group",
                    "delete_source_rule_outbound_interface_group",
                    "set_source_rule_protocol",
                    "delete_source_rule_protocol",
                    "set_source_rule_source_address",
                    "delete_source_rule_source_address",
                    "set_source_rule_source_fqdn",
                    "delete_source_rule_source_fqdn",
                    "set_source_rule_source_group",
                    "delete_source_rule_source_group",
                    "set_source_rule_source_port",
                    "delete_source_rule_source_port",
                    "set_source_rule_translation_address",
                    "delete_source_rule_translation_address",
                    "set_source_rule_translation_port",
                    "delete_source_rule_translation_port",
                    "set_source_rule_translation_options_address_mapping",
                    "delete_source_rule_translation_options_address_mapping",
                    "set_source_rule_translation_options_port_mapping",
                    "delete_source_rule_translation_options_port_mapping",
                ],
                "destination_nat": [
                    "set_destination_rule",
                    "delete_destination_rule",
                    "set_destination_rule_packet_type",
                    "delete_destination_rule_packet_type",
                    "set_destination_rule_description",
                    "delete_destination_rule_description",
                    "set_destination_rule_destination_address",
                    "delete_destination_rule_destination_address",
                    "set_destination_rule_destination_fqdn",
                    "delete_destination_rule_destination_fqdn",
                    "set_destination_rule_destination_group",
                    "delete_destination_rule_destination_group",
                    "set_destination_rule_destination_port",
                    "delete_destination_rule_destination_port",
                    "set_destination_rule_disable",
                    "delete_destination_rule_disable",
                    "set_destination_rule_exclude",
                    "delete_destination_rule_exclude",
                    "set_destination_rule_load_balance_hash",
                    "delete_destination_rule_load_balance_hash",
                    "delete_destination_rule_load_balance_hash_value",
                    "set_destination_rule_load_balance_backend",
                    "delete_destination_rule_load_balance_backend",
                    "set_destination_rule_load_balance_backend_weight",
                    "delete_destination_rule_load_balance_backend_weight",
                    "set_destination_rule_log",
                    "delete_destination_rule_log",
                    "delete_destination_rule_inbound_interface",
                    "set_destination_rule_inbound_interface_name",
                    "delete_destination_rule_inbound_interface_name",
                    "set_destination_rule_inbound_interface_group",
                    "delete_destination_rule_inbound_interface_group",
                    "set_destination_rule_protocol",
                    "delete_destination_rule_protocol",
                    "set_destination_rule_source_address",
                    "delete_destination_rule_source_address",
                    "set_destination_rule_source_fqdn",
                    "delete_destination_rule_source_fqdn",
                    "set_destination_rule_source_group",
                    "delete_destination_rule_source_group",
                    "set_destination_rule_source_port",
                    "delete_destination_rule_source_port",
                    "set_destination_rule_translation_address",
                    "delete_destination_rule_translation_address",
                    "set_destination_rule_translation_port",
                    "delete_destination_rule_translation_port",
                    "set_destination_rule_translation_options_address_mapping",
                    "delete_destination_rule_translation_options_address_mapping",
                    "set_destination_rule_translation_options_port_mapping",
                    "delete_destination_rule_translation_options_port_mapping",
                    "set_destination_rule_translation_redirect",
                    "delete_destination_rule_translation_redirect",
                    "set_destination_rule_translation_redirect_port",
                    "delete_destination_rule_translation_redirect_port",
                ],
                "static_nat": [
                    "set_static_rule",
                    "delete_static_rule",
                    "set_static_rule_description",
                    "delete_static_rule_description",
                    "set_static_rule_destination_address",
                    "delete_static_rule_destination_address",
                    "set_static_rule_inbound_interface",
                    "delete_static_rule_inbound_interface",
                    "set_static_rule_log",
                    "delete_static_rule_log",
                    "set_static_rule_translation_address",
                    "delete_static_rule_translation_address",
                    "delete_static_rule_translation",
                ],
                "cgnat": [
                    "delete_cgnat",
                    "set_cgnat_log_allocation",
                    "delete_cgnat_log_allocation",
                    "set_cgnat_pool_external",
                    "delete_cgnat_pool_external",
                    "set_cgnat_pool_external_port_range",
                    "delete_cgnat_pool_external_port_range",
                    "set_cgnat_pool_external_per_user_limit_port",
                    "delete_cgnat_pool_external_per_user_limit_port",
                    "delete_cgnat_pool_external_per_user_limit",
                    "set_cgnat_pool_external_range",
                    "delete_cgnat_pool_external_range",
                    "set_cgnat_pool_external_range_seq",
                    "delete_cgnat_pool_external_range_seq",
                    "set_cgnat_pool_internal",
                    "delete_cgnat_pool_internal",
                    "set_cgnat_pool_internal_range",
                    "delete_cgnat_pool_internal_range",
                    "set_cgnat_rule",
                    "delete_cgnat_rule",
                    "set_cgnat_rule_source_pool",
                    "delete_cgnat_rule_source_pool",
                    "set_cgnat_rule_translation_pool",
                    "delete_cgnat_rule_translation_pool",
                ] if cgnat_supported else []
            }
        }
        if not fqdn_supported:
            operations = capabilities["operations"]
            for group in ("source_nat", "destination_nat"):
                operations[group] = [op for op in operations[group] if not op.endswith("_fqdn")]
        return capabilities
