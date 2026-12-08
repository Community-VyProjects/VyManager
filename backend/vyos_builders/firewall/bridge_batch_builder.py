"""
Bridge Firewall Batch Builder

Batch operations for bridge (layer 2) firewall configuration. Every op
reads the mapper through ``_m()``. Rule nodes only 1.5 has go through
``_versioned_path`` (the mapper's ``require_node``); the mapper's ``_rule``
helper rejects a rule node the chain lacks. ``get_capabilities()`` is the
only version branch, and it reads the same mapper tables.
"""

from typing import Any, Dict, List, Mapping, Tuple, cast
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.firewall.bridge import BridgeFirewallMapper
from vyos_builders.base import BatchBuilder

# Parsed rule field -> (set op, kind) for restore_rule. kind is "value"
# (one set when present), "list" (one set per value), "flag" (presence
# set when true) or "group:<group-type>" (the group op with that type).
RULE_FIELD_OPS: Tuple[Tuple[str, str, str], ...] = (
    ("action", "set_rule_action", "value"),
    ("description", "set_rule_description", "value"),
    ("disabled", "set_rule_disable", "flag"),
    ("log", "set_rule_log", "flag"),
    ("source_mac", "set_rule_source_mac", "value"),
    ("source_address", "set_rule_source_address", "value"),
    ("source_address_mask", "set_rule_source_address_mask", "value"),
    ("source_mac_mask", "set_rule_source_mac_mask", "value"),
    ("source_port", "set_rule_source_port", "value"),
    ("source_group_ipv4_address", "set_rule_source_group", "group:ipv4-address-group"),
    ("source_group_ipv4_network", "set_rule_source_group", "group:ipv4-network-group"),
    ("source_group_ipv6_address", "set_rule_source_group", "group:ipv6-address-group"),
    ("source_group_ipv6_network", "set_rule_source_group", "group:ipv6-network-group"),
    ("source_group_mac", "set_rule_source_group", "group:mac-group"),
    ("source_group_port", "set_rule_source_group", "group:port-group"),
    ("destination_mac", "set_rule_destination_mac", "value"),
    ("destination_address", "set_rule_destination_address", "value"),
    ("destination_address_mask", "set_rule_destination_address_mask", "value"),
    ("destination_mac_mask", "set_rule_destination_mac_mask", "value"),
    ("destination_port", "set_rule_destination_port", "value"),
    ("destination_group_ipv4_address", "set_rule_destination_group", "group:ipv4-address-group"),
    ("destination_group_ipv4_network", "set_rule_destination_group", "group:ipv4-network-group"),
    ("destination_group_ipv6_address", "set_rule_destination_group", "group:ipv6-address-group"),
    ("destination_group_ipv6_network", "set_rule_destination_group", "group:ipv6-network-group"),
    ("destination_group_mac", "set_rule_destination_group", "group:mac-group"),
    ("destination_group_port", "set_rule_destination_group", "group:port-group"),
    ("vlan_id", "set_rule_vlan_id", "value"),
    ("vlan_priority", "set_rule_vlan_priority", "value"),
    ("vlan_ethernet_type", "set_rule_vlan_ethernet_type", "value"),
    ("inbound_interface", "set_rule_inbound_interface_name", "value"),
    ("inbound_interface_group", "set_rule_inbound_interface_group", "value"),
    ("outbound_interface", "set_rule_outbound_interface_name", "value"),
    ("outbound_interface_group", "set_rule_outbound_interface_group", "value"),
    ("protocol", "set_rule_protocol", "value"),
    ("ethernet_type", "set_rule_ethernet_type", "value"),
    ("icmp_type", "set_rule_icmp_type", "value"),
    ("icmp_code", "set_rule_icmp_code", "value"),
    ("icmp_type_name", "set_rule_icmp_type_name", "value"),
    ("icmpv6_type", "set_rule_icmpv6_type", "value"),
    ("icmpv6_code", "set_rule_icmpv6_code", "value"),
    ("icmpv6_type_name", "set_rule_icmpv6_type_name", "value"),
    ("tcp_flags", "set_rule_tcp_flag", "list"),
    ("tcp_flags_not", "set_rule_tcp_flag_not", "list"),
    ("tcp_mss", "set_rule_tcp_mss", "value"),
    ("limit_rate", "set_rule_limit_rate", "value"),
    ("limit_burst", "set_rule_limit_burst", "value"),
    ("time_startdate", "set_rule_time_startdate", "value"),
    ("time_stopdate", "set_rule_time_stopdate", "value"),
    ("time_starttime", "set_rule_time_starttime", "value"),
    ("time_stoptime", "set_rule_time_stoptime", "value"),
    ("time_weekdays", "set_rule_time_weekdays", "value"),
    ("mark", "set_rule_mark", "value"),
    ("connection_mark", "set_rule_connection_mark", "list"),
    ("connection_status_nat", "set_rule_connection_status_nat", "value"),
    ("state", "set_rule_state", "list"),
    ("last_used", "set_rule_last_used", "flag"),
    ("dscp", "set_rule_dscp", "list"),
    ("dscp_exclude", "set_rule_dscp_exclude", "list"),
    ("ttl_eq", "set_rule_ttl_eq", "value"),
    ("ttl_gt", "set_rule_ttl_gt", "value"),
    ("ttl_lt", "set_rule_ttl_lt", "value"),
    ("hop_limit_eq", "set_rule_hop_limit_eq", "value"),
    ("hop_limit_gt", "set_rule_hop_limit_gt", "value"),
    ("hop_limit_lt", "set_rule_hop_limit_lt", "value"),
    ("packet_type", "set_rule_packet_type", "value"),
    ("packet_length", "set_rule_packet_length", "list"),
    ("packet_length_exclude", "set_rule_packet_length_exclude", "list"),
    ("fragment_match_frag", "set_rule_fragment_match_frag", "flag"),
    ("fragment_match_non_frag", "set_rule_fragment_match_non_frag", "flag"),
    ("ipsec_match_ipsec_in", "set_rule_ipsec_match_ipsec_in", "flag"),
    ("ipsec_match_ipsec_out", "set_rule_ipsec_match_ipsec_out", "flag"),
    ("ipsec_match_none_in", "set_rule_ipsec_match_none_in", "flag"),
    ("ipsec_match_none_out", "set_rule_ipsec_match_none_out", "flag"),
    ("log_options_level", "set_rule_log_options_level", "value"),
    ("log_options_group", "set_rule_log_options_group", "value"),
    ("log_options_queue_threshold", "set_rule_log_options_queue_threshold", "value"),
    ("log_options_snapshot_length", "set_rule_log_options_snapshot_length", "value"),
    ("jump_target", "set_rule_jump_target", "value"),
    ("queue", "set_rule_queue", "value"),
    ("queue_options", "set_rule_queue_options", "list"),
    ("set_dscp", "set_rule_set_dscp", "value"),
    ("set_mark", "set_rule_set_mark", "value"),
    ("set_connection_mark", "set_rule_set_connection_mark", "value"),
    ("set_ttl", "set_rule_set_ttl", "value"),
    ("set_hop_limit", "set_rule_set_hop_limit", "value"),
    ("set_tcp_mss", "set_rule_set_tcp_mss", "value"),
)


class BridgeFirewallBatchBuilder(BatchBuilder):
    """Batch builder for bridge firewall operations"""

    # Not a batch op: reorder calls it with a parsed rule row.
    _INTERNAL_BUILDER_METHODS = frozenset({"restore_rule"})

    def __init__(self, version: str):
        """Initialize bridge firewall batch builder."""
        super().__init__(version)

        self.mapper_key = "firewall_bridge"
        self.mappers = {self.mapper_key: CommandMapperRegistry.get_mapper(self.mapper_key, version)}

    def _m(self) -> BridgeFirewallMapper:
        return cast(BridgeFirewallMapper, self.mappers[self.mapper_key])

    def _versioned_path(self, node: str, method: str, *args: Any) -> List[str]:
        """Path for a node only one VyOS version has; ValueError elsewhere."""
        mapper = self._m()
        mapper.require_node(node)
        return getattr(mapper, method)(*args)

    def _group_path(self, method: str, chain: str, rule_number: int, group_type: str, *value: str) -> List[str]:
        """Group match path; the group type must be one the lab template has."""
        path = self._versioned_path("group", method, chain, rule_number, group_type, *value)
        if group_type not in self._m().group_types():
            raise ValueError(f"Bridge firewall group type {group_type!r} is not supported on this device")
        return path

    # ========================================================================
    # Core Batch Operations
    # ========================================================================

    def clear(self) -> None:
        """Clear all operations from the batch."""
        self._operations = []

    def operation_count(self) -> int:
        """Get the number of operations in the batch."""
        return len(self._operations)

    # ========================================================================
    # Chain Operations (a base chain name, or any other name = named chain)
    # ========================================================================

    def set_chain(self, chain: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._m().get_chain_path(chain))

    def delete_chain(self, chain: str) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._m().get_chain_path(chain))

    def set_chain_default_action(self, chain: str, action: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._m().get_chain_default_action(chain, action))

    def delete_chain_default_action(self, chain: str) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._m().get_chain_default_action_path(chain))

    def set_chain_default_jump_target(self, chain: str, target: str) -> "BridgeFirewallBatchBuilder":
        """Named chains only; pairs with default-action jump."""
        return self.add_set(self._m().get_chain_default_jump_target(chain, target))

    def delete_chain_default_jump_target(self, chain: str) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._m().get_chain_default_jump_target_path(chain))

    def set_chain_description(self, chain: str, description: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._m().get_chain_description(chain, description))

    def delete_chain_description(self, chain: str) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._m().get_chain_description_path(chain))

    def set_chain_default_log(self, chain: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._m().get_chain_default_log(chain))

    def delete_chain_default_log(self, chain: str) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._m().get_chain_default_log_path(chain))

    # ========================================================================
    # Rule Operations
    # ========================================================================

    def set_rule(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._m().get_rule_path(chain, rule_number))

    def delete_rule(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._m().get_rule_path(chain, rule_number))

    def restore_rule(self, chain: str, rule_number: int, rule: Mapping[str, Any]) -> "BridgeFirewallBatchBuilder":
        """Recreate one parsed rule row under ``rule_number`` (reorder)."""
        self.set_rule(chain, rule_number)
        for field, op, kind in RULE_FIELD_OPS:
            value = rule.get(field)
            if not value:
                continue
            method = getattr(self, op)
            if kind == "flag":
                method(chain, rule_number)
            elif kind == "list":
                for item in value:
                    method(chain, rule_number, item)
            elif kind.startswith("group:"):
                method(chain, rule_number, kind.split(":", 1)[1], value)
            else:
                method(chain, rule_number, value)
        return self

    # ========================================================================
    # Rule leaves (both labs)
    # ========================================================================

    def set_rule_action(self, chain: str, rule_number: int, action: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._m().get_rule_action(chain, rule_number, action))

    def delete_rule_action(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._m().get_rule_action_path(chain, rule_number))

    def set_rule_disable(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._m().get_rule_disable(chain, rule_number))

    def delete_rule_disable(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._m().get_rule_disable(chain, rule_number))

    def set_rule_log(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._m().get_rule_log(chain, rule_number))

    def delete_rule_log(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._m().get_rule_log(chain, rule_number))

    def set_rule_source_mac(self, chain: str, rule_number: int, mac: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._m().get_rule_source_mac(chain, rule_number, mac))

    def delete_rule_source_mac(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._m().get_rule_source_mac_path(chain, rule_number))

    def delete_rule_source(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        """Delete the whole node."""
        return self.add_delete(self._m().get_rule_source_path(chain, rule_number))

    def set_rule_destination_mac(self, chain: str, rule_number: int, mac: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._m().get_rule_destination_mac(chain, rule_number, mac))

    def delete_rule_destination_mac(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._m().get_rule_destination_mac_path(chain, rule_number))

    def delete_rule_destination(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        """Delete the whole node."""
        return self.add_delete(self._m().get_rule_destination_path(chain, rule_number))

    def set_rule_vlan_id(self, chain: str, rule_number: int, vlan_id: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._m().get_rule_vlan_id(chain, rule_number, vlan_id))

    def delete_rule_vlan_id(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._m().get_rule_vlan_id_path(chain, rule_number))

    def set_rule_vlan_priority(self, chain: str, rule_number: int, priority: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._m().get_rule_vlan_priority(chain, rule_number, priority))

    def delete_rule_vlan_priority(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._m().get_rule_vlan_priority_path(chain, rule_number))

    def delete_rule_vlan(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        """Delete the whole node."""
        return self.add_delete(self._m().get_rule_vlan_path(chain, rule_number))

    def delete_rule_inbound_interface(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        """Delete the whole node."""
        return self.add_delete(self._m().get_rule_inbound_interface_path(chain, rule_number))

    def set_rule_inbound_interface_name(self, chain: str, rule_number: int, interface: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._m().get_rule_inbound_interface_name(chain, rule_number, interface))

    def delete_rule_inbound_interface_name(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._m().get_rule_inbound_interface_name_path(chain, rule_number))

    def set_rule_inbound_interface_group(self, chain: str, rule_number: int, group: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._m().get_rule_inbound_interface_group(chain, rule_number, group))

    def delete_rule_inbound_interface_group(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._m().get_rule_inbound_interface_group_path(chain, rule_number))

    def delete_rule_outbound_interface(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        """Delete the whole node."""
        return self.add_delete(self._m().get_rule_outbound_interface_path(chain, rule_number))

    def set_rule_outbound_interface_name(self, chain: str, rule_number: int, interface: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._m().get_rule_outbound_interface_name(chain, rule_number, interface))

    def delete_rule_outbound_interface_name(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._m().get_rule_outbound_interface_name_path(chain, rule_number))

    def set_rule_outbound_interface_group(self, chain: str, rule_number: int, group: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._m().get_rule_outbound_interface_group(chain, rule_number, group))

    def delete_rule_outbound_interface_group(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._m().get_rule_outbound_interface_group_path(chain, rule_number))

    def set_rule_jump_target(self, chain: str, rule_number: int, target: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._m().get_rule_jump_target(chain, rule_number, target))

    def delete_rule_jump_target(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._m().get_rule_jump_target_path(chain, rule_number))

    def set_rule_queue(self, chain: str, rule_number: int, queue: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._m().get_rule_queue(chain, rule_number, queue))

    def delete_rule_queue(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._m().get_rule_queue_path(chain, rule_number))

    def set_rule_queue_options(self, chain: str, rule_number: int, option: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._m().get_rule_queue_options(chain, rule_number, option))

    def delete_rule_queue_options(self, chain: str, rule_number: int, option: str) -> "BridgeFirewallBatchBuilder":
        """Delete one value; the leaf is multi."""
        return self.add_delete(self._m().get_rule_queue_options(chain, rule_number, option))

    def set_rule_log_options_level(self, chain: str, rule_number: int, level: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._m().get_rule_log_options_level(chain, rule_number, level))

    def delete_rule_log_options_level(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._m().get_rule_log_options_level_path(chain, rule_number))

    def set_rule_log_options_group(self, chain: str, rule_number: int, group: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._m().get_rule_log_options_group(chain, rule_number, group))

    def delete_rule_log_options_group(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._m().get_rule_log_options_group_path(chain, rule_number))

    def set_rule_log_options_queue_threshold(self, chain: str, rule_number: int, value: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._m().get_rule_log_options_queue_threshold(chain, rule_number, value))

    def delete_rule_log_options_queue_threshold(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._m().get_rule_log_options_queue_threshold_path(chain, rule_number))

    def set_rule_log_options_snapshot_length(self, chain: str, rule_number: int, value: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._m().get_rule_log_options_snapshot_length(chain, rule_number, value))

    def delete_rule_log_options_snapshot_length(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._m().get_rule_log_options_snapshot_length_path(chain, rule_number))

    def delete_rule_log_options(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        """Delete the whole node."""
        return self.add_delete(self._m().get_rule_log_options_path(chain, rule_number))

    # ========================================================================
    # Rule leaves only 1.5 has (versioned_nodes)
    # ========================================================================

    def set_rule_description(self, chain: str, rule_number: int, description: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("description", "get_rule_description", chain, rule_number, description))

    def delete_rule_description(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("description", "get_rule_description_path", chain, rule_number))

    def set_rule_protocol(self, chain: str, rule_number: int, protocol: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("protocol", "get_rule_protocol", chain, rule_number, protocol))

    def delete_rule_protocol(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("protocol", "get_rule_protocol_path", chain, rule_number))

    def set_rule_ethernet_type(self, chain: str, rule_number: int, eth_type: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("ethernet-type", "get_rule_ethernet_type", chain, rule_number, eth_type))

    def delete_rule_ethernet_type(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("ethernet-type", "get_rule_ethernet_type_path", chain, rule_number))

    def set_rule_vlan_ethernet_type(self, chain: str, rule_number: int, eth_type: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("vlan-ethernet-type", "get_rule_vlan_ethernet_type", chain, rule_number, eth_type))

    def delete_rule_vlan_ethernet_type(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("vlan-ethernet-type", "get_rule_vlan_ethernet_type_path", chain, rule_number))

    def set_rule_source_address(self, chain: str, rule_number: int, address: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("address", "get_rule_source_address", chain, rule_number, address))

    def delete_rule_source_address(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("address", "get_rule_source_address_path", chain, rule_number))

    def set_rule_source_address_mask(self, chain: str, rule_number: int, mask: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("address-mask", "get_rule_source_address_mask", chain, rule_number, mask))

    def delete_rule_source_address_mask(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("address-mask", "get_rule_source_address_mask_path", chain, rule_number))

    def set_rule_source_mac_mask(self, chain: str, rule_number: int, mask: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("mac-address-mask", "get_rule_source_mac_mask", chain, rule_number, mask))

    def delete_rule_source_mac_mask(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("mac-address-mask", "get_rule_source_mac_mask_path", chain, rule_number))

    def set_rule_source_port(self, chain: str, rule_number: int, port: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("port", "get_rule_source_port", chain, rule_number, port))

    def delete_rule_source_port(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("port", "get_rule_source_port_path", chain, rule_number))

    def delete_rule_source_groups(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        """Delete the whole ``source group`` node."""
        return self.add_delete(self._versioned_path("group", "get_rule_source_groups_path", chain, rule_number))

    def set_rule_source_group(self, chain: str, rule_number: int, group_type: str, name: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._group_path("get_rule_source_group", chain, rule_number, group_type, name))

    def delete_rule_source_group(self, chain: str, rule_number: int, group_type: str) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._group_path("get_rule_source_group_path", chain, rule_number, group_type))

    def set_rule_destination_address(self, chain: str, rule_number: int, address: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("address", "get_rule_destination_address", chain, rule_number, address))

    def delete_rule_destination_address(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("address", "get_rule_destination_address_path", chain, rule_number))

    def set_rule_destination_address_mask(self, chain: str, rule_number: int, mask: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("address-mask", "get_rule_destination_address_mask", chain, rule_number, mask))

    def delete_rule_destination_address_mask(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("address-mask", "get_rule_destination_address_mask_path", chain, rule_number))

    def set_rule_destination_mac_mask(self, chain: str, rule_number: int, mask: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("mac-address-mask", "get_rule_destination_mac_mask", chain, rule_number, mask))

    def delete_rule_destination_mac_mask(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("mac-address-mask", "get_rule_destination_mac_mask_path", chain, rule_number))

    def set_rule_destination_port(self, chain: str, rule_number: int, port: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("port", "get_rule_destination_port", chain, rule_number, port))

    def delete_rule_destination_port(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("port", "get_rule_destination_port_path", chain, rule_number))

    def delete_rule_destination_groups(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        """Delete the whole ``destination group`` node."""
        return self.add_delete(self._versioned_path("group", "get_rule_destination_groups_path", chain, rule_number))

    def set_rule_destination_group(self, chain: str, rule_number: int, group_type: str, name: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._group_path("get_rule_destination_group", chain, rule_number, group_type, name))

    def delete_rule_destination_group(self, chain: str, rule_number: int, group_type: str) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._group_path("get_rule_destination_group_path", chain, rule_number, group_type))

    def delete_rule_icmp(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        """Delete the whole node."""
        return self.add_delete(self._versioned_path("icmp", "get_rule_icmp_path", chain, rule_number))

    def set_rule_icmp_type(self, chain: str, rule_number: int, icmp_type: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("icmp", "get_rule_icmp_type", chain, rule_number, icmp_type))

    def delete_rule_icmp_type(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("icmp", "get_rule_icmp_type_path", chain, rule_number))

    def set_rule_icmp_code(self, chain: str, rule_number: int, code: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("icmp", "get_rule_icmp_code", chain, rule_number, code))

    def delete_rule_icmp_code(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("icmp", "get_rule_icmp_code_path", chain, rule_number))

    def set_rule_icmp_type_name(self, chain: str, rule_number: int, type_name: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("icmp", "get_rule_icmp_type_name", chain, rule_number, type_name))

    def delete_rule_icmp_type_name(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("icmp", "get_rule_icmp_type_name_path", chain, rule_number))

    def delete_rule_icmpv6(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        """Delete the whole node."""
        return self.add_delete(self._versioned_path("icmpv6", "get_rule_icmpv6_path", chain, rule_number))

    def set_rule_icmpv6_type(self, chain: str, rule_number: int, icmp_type: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("icmpv6", "get_rule_icmpv6_type", chain, rule_number, icmp_type))

    def delete_rule_icmpv6_type(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("icmpv6", "get_rule_icmpv6_type_path", chain, rule_number))

    def set_rule_icmpv6_code(self, chain: str, rule_number: int, code: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("icmpv6", "get_rule_icmpv6_code", chain, rule_number, code))

    def delete_rule_icmpv6_code(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("icmpv6", "get_rule_icmpv6_code_path", chain, rule_number))

    def set_rule_icmpv6_type_name(self, chain: str, rule_number: int, type_name: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("icmpv6", "get_rule_icmpv6_type_name", chain, rule_number, type_name))

    def delete_rule_icmpv6_type_name(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("icmpv6", "get_rule_icmpv6_type_name_path", chain, rule_number))

    def delete_rule_tcp(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        """Delete the whole node."""
        return self.add_delete(self._versioned_path("tcp", "get_rule_tcp_path", chain, rule_number))

    def delete_rule_tcp_flags(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        """Delete the whole ``tcp flags`` node."""
        return self.add_delete(self._versioned_path("tcp", "get_rule_tcp_flags_path", chain, rule_number))

    def delete_rule_tcp_flags_not(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        """Delete the whole ``tcp flags not`` node."""
        return self.add_delete(self._versioned_path("tcp", "get_rule_tcp_flags_not_path", chain, rule_number))

    def set_rule_tcp_flag(self, chain: str, rule_number: int, flag: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("tcp", "get_rule_tcp_flag", chain, rule_number, flag))

    def delete_rule_tcp_flag(self, chain: str, rule_number: int, flag: str) -> "BridgeFirewallBatchBuilder":
        """Delete one flag (presence node)."""
        return self.add_delete(self._versioned_path("tcp", "get_rule_tcp_flag", chain, rule_number, flag))

    def set_rule_tcp_flag_not(self, chain: str, rule_number: int, flag: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("tcp", "get_rule_tcp_flag_not", chain, rule_number, flag))

    def delete_rule_tcp_flag_not(self, chain: str, rule_number: int, flag: str) -> "BridgeFirewallBatchBuilder":
        """Delete one negated flag (presence node)."""
        return self.add_delete(self._versioned_path("tcp", "get_rule_tcp_flag_not", chain, rule_number, flag))

    def set_rule_tcp_mss(self, chain: str, rule_number: int, mss: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("tcp", "get_rule_tcp_mss", chain, rule_number, mss))

    def delete_rule_tcp_mss(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("tcp", "get_rule_tcp_mss_path", chain, rule_number))

    def set_rule_limit_rate(self, chain: str, rule_number: int, rate: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("limit", "get_rule_limit_rate", chain, rule_number, rate))

    def delete_rule_limit_rate(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("limit", "get_rule_limit_rate_path", chain, rule_number))

    def set_rule_limit_burst(self, chain: str, rule_number: int, burst: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("limit", "get_rule_limit_burst", chain, rule_number, burst))

    def delete_rule_limit_burst(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("limit", "get_rule_limit_burst_path", chain, rule_number))

    def delete_rule_limit(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        """Delete the whole node."""
        return self.add_delete(self._versioned_path("limit", "get_rule_limit_path", chain, rule_number))

    def set_rule_mark(self, chain: str, rule_number: int, mark: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("mark", "get_rule_mark", chain, rule_number, mark))

    def delete_rule_mark(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("mark", "get_rule_mark_path", chain, rule_number))

    def set_rule_connection_mark(self, chain: str, rule_number: int, mark: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("connection-mark", "get_rule_connection_mark", chain, rule_number, mark))

    def delete_rule_connection_mark(self, chain: str, rule_number: int, mark: str) -> "BridgeFirewallBatchBuilder":
        """Delete one value; the leaf is multi."""
        return self.add_delete(self._versioned_path("connection-mark", "get_rule_connection_mark", chain, rule_number, mark))

    def delete_rule_connection_status(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        """Delete the whole node."""
        return self.add_delete(
            self._versioned_path("connection-status", "get_rule_connection_status_path", chain, rule_number)
        )

    def set_rule_connection_status_nat(self, chain: str, rule_number: int, status: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("connection-status", "get_rule_connection_status_nat", chain, rule_number, status))

    def delete_rule_connection_status_nat(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("connection-status", "get_rule_connection_status_nat_path", chain, rule_number))

    def set_rule_state(self, chain: str, rule_number: int, state: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("state", "get_rule_state", chain, rule_number, state))

    def delete_rule_state(self, chain: str, rule_number: int, state: str) -> "BridgeFirewallBatchBuilder":
        """Delete one value; the leaf is multi."""
        return self.add_delete(self._versioned_path("state", "get_rule_state", chain, rule_number, state))

    def set_rule_last_used(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("last-used", "get_rule_last_used", chain, rule_number))

    def delete_rule_last_used(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("last-used", "get_rule_last_used", chain, rule_number))

    def set_rule_dscp(self, chain: str, rule_number: int, dscp: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("dscp", "get_rule_dscp", chain, rule_number, dscp))

    def delete_rule_dscp(self, chain: str, rule_number: int, dscp: str) -> "BridgeFirewallBatchBuilder":
        """Delete one value; the leaf is multi."""
        return self.add_delete(self._versioned_path("dscp", "get_rule_dscp", chain, rule_number, dscp))

    def set_rule_dscp_exclude(self, chain: str, rule_number: int, dscp: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("dscp-exclude", "get_rule_dscp_exclude", chain, rule_number, dscp))

    def delete_rule_dscp_exclude(self, chain: str, rule_number: int, dscp: str) -> "BridgeFirewallBatchBuilder":
        """Delete one value; the leaf is multi."""
        return self.add_delete(self._versioned_path("dscp-exclude", "get_rule_dscp_exclude", chain, rule_number, dscp))

    def delete_rule_fragment(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        """Delete the whole node."""
        return self.add_delete(self._versioned_path("fragment", "get_rule_fragment_path", chain, rule_number))

    def set_rule_fragment_match_frag(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("fragment", "get_rule_fragment_match_frag", chain, rule_number))

    def delete_rule_fragment_match_frag(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("fragment", "get_rule_fragment_match_frag", chain, rule_number))

    def set_rule_fragment_match_non_frag(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("fragment", "get_rule_fragment_match_non_frag", chain, rule_number))

    def delete_rule_fragment_match_non_frag(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("fragment", "get_rule_fragment_match_non_frag", chain, rule_number))

    def delete_rule_ipsec(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        """Delete the whole node."""
        return self.add_delete(self._versioned_path("ipsec", "get_rule_ipsec_path", chain, rule_number))

    def set_rule_ipsec_match_ipsec_in(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("ipsec", "get_rule_ipsec_match_ipsec_in", chain, rule_number))

    def delete_rule_ipsec_match_ipsec_in(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("ipsec", "get_rule_ipsec_match_ipsec_in", chain, rule_number))

    def set_rule_ipsec_match_ipsec_out(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("ipsec", "get_rule_ipsec_match_ipsec_out", chain, rule_number))

    def delete_rule_ipsec_match_ipsec_out(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("ipsec", "get_rule_ipsec_match_ipsec_out", chain, rule_number))

    def set_rule_ipsec_match_none_in(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("ipsec", "get_rule_ipsec_match_none_in", chain, rule_number))

    def delete_rule_ipsec_match_none_in(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("ipsec", "get_rule_ipsec_match_none_in", chain, rule_number))

    def set_rule_ipsec_match_none_out(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("ipsec", "get_rule_ipsec_match_none_out", chain, rule_number))

    def delete_rule_ipsec_match_none_out(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("ipsec", "get_rule_ipsec_match_none_out", chain, rule_number))

    def delete_rule_ttl(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        """Delete the whole node."""
        return self.add_delete(self._versioned_path("ttl", "get_rule_ttl_path", chain, rule_number))

    def set_rule_ttl_eq(self, chain: str, rule_number: int, value: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("ttl", "get_rule_ttl_eq", chain, rule_number, value))

    def delete_rule_ttl_eq(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("ttl", "get_rule_ttl_eq_path", chain, rule_number))

    def set_rule_ttl_gt(self, chain: str, rule_number: int, value: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("ttl", "get_rule_ttl_gt", chain, rule_number, value))

    def delete_rule_ttl_gt(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("ttl", "get_rule_ttl_gt_path", chain, rule_number))

    def set_rule_ttl_lt(self, chain: str, rule_number: int, value: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("ttl", "get_rule_ttl_lt", chain, rule_number, value))

    def delete_rule_ttl_lt(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("ttl", "get_rule_ttl_lt_path", chain, rule_number))

    def delete_rule_hop_limit(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        """Delete the whole node."""
        return self.add_delete(self._versioned_path("hop-limit", "get_rule_hop_limit_path", chain, rule_number))

    def set_rule_hop_limit_eq(self, chain: str, rule_number: int, value: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("hop-limit", "get_rule_hop_limit_eq", chain, rule_number, value))

    def delete_rule_hop_limit_eq(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("hop-limit", "get_rule_hop_limit_eq_path", chain, rule_number))

    def set_rule_hop_limit_gt(self, chain: str, rule_number: int, value: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("hop-limit", "get_rule_hop_limit_gt", chain, rule_number, value))

    def delete_rule_hop_limit_gt(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("hop-limit", "get_rule_hop_limit_gt_path", chain, rule_number))

    def set_rule_hop_limit_lt(self, chain: str, rule_number: int, value: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("hop-limit", "get_rule_hop_limit_lt", chain, rule_number, value))

    def delete_rule_hop_limit_lt(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("hop-limit", "get_rule_hop_limit_lt_path", chain, rule_number))

    def set_rule_packet_type(self, chain: str, rule_number: int, pkt_type: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("packet-type", "get_rule_packet_type", chain, rule_number, pkt_type))

    def delete_rule_packet_type(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("packet-type", "get_rule_packet_type_path", chain, rule_number))

    def set_rule_packet_length(self, chain: str, rule_number: int, length: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("packet-length", "get_rule_packet_length", chain, rule_number, length))

    def delete_rule_packet_length(self, chain: str, rule_number: int, length: str) -> "BridgeFirewallBatchBuilder":
        """Delete one value; the leaf is multi."""
        return self.add_delete(self._versioned_path("packet-length", "get_rule_packet_length", chain, rule_number, length))

    def set_rule_packet_length_exclude(self, chain: str, rule_number: int, length: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("packet-length-exclude", "get_rule_packet_length_exclude", chain, rule_number, length))

    def delete_rule_packet_length_exclude(self, chain: str, rule_number: int, length: str) -> "BridgeFirewallBatchBuilder":
        """Delete one value; the leaf is multi."""
        return self.add_delete(self._versioned_path("packet-length-exclude", "get_rule_packet_length_exclude", chain, rule_number, length))

    def set_rule_time_startdate(self, chain: str, rule_number: int, date: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("time", "get_rule_time_startdate", chain, rule_number, date))

    def delete_rule_time_startdate(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("time", "get_rule_time_startdate_path", chain, rule_number))

    def set_rule_time_stopdate(self, chain: str, rule_number: int, date: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("time", "get_rule_time_stopdate", chain, rule_number, date))

    def delete_rule_time_stopdate(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("time", "get_rule_time_stopdate_path", chain, rule_number))

    def set_rule_time_starttime(self, chain: str, rule_number: int, time: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("time", "get_rule_time_starttime", chain, rule_number, time))

    def delete_rule_time_starttime(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("time", "get_rule_time_starttime_path", chain, rule_number))

    def set_rule_time_stoptime(self, chain: str, rule_number: int, time: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("time", "get_rule_time_stoptime", chain, rule_number, time))

    def delete_rule_time_stoptime(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("time", "get_rule_time_stoptime_path", chain, rule_number))

    def set_rule_time_weekdays(self, chain: str, rule_number: int, weekdays: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("time", "get_rule_time_weekdays", chain, rule_number, weekdays))

    def delete_rule_time_weekdays(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("time", "get_rule_time_weekdays_path", chain, rule_number))

    def delete_rule_time(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        """Delete the whole node."""
        return self.add_delete(self._versioned_path("time", "get_rule_time_path", chain, rule_number))

    def set_rule_set_dscp(self, chain: str, rule_number: int, dscp: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("set", "get_rule_set_dscp", chain, rule_number, dscp))

    def delete_rule_set_dscp(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("set", "get_rule_set_dscp_path", chain, rule_number))

    def set_rule_set_mark(self, chain: str, rule_number: int, mark: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("set", "get_rule_set_mark", chain, rule_number, mark))

    def delete_rule_set_mark(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("set", "get_rule_set_mark_path", chain, rule_number))

    def set_rule_set_connection_mark(self, chain: str, rule_number: int, mark: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("set", "get_rule_set_connection_mark", chain, rule_number, mark))

    def delete_rule_set_connection_mark(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("set", "get_rule_set_connection_mark_path", chain, rule_number))

    def set_rule_set_ttl(self, chain: str, rule_number: int, ttl: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("set", "get_rule_set_ttl", chain, rule_number, ttl))

    def delete_rule_set_ttl(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("set", "get_rule_set_ttl_path", chain, rule_number))

    def set_rule_set_hop_limit(self, chain: str, rule_number: int, hop_limit: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("set", "get_rule_set_hop_limit", chain, rule_number, hop_limit))

    def delete_rule_set_hop_limit(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("set", "get_rule_set_hop_limit_path", chain, rule_number))

    def set_rule_set_tcp_mss(self, chain: str, rule_number: int, mss: str) -> "BridgeFirewallBatchBuilder":
        return self.add_set(self._versioned_path("set", "get_rule_set_tcp_mss", chain, rule_number, mss))

    def delete_rule_set_tcp_mss(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        return self.add_delete(self._versioned_path("set", "get_rule_set_tcp_mss_path", chain, rule_number))

    def delete_rule_set(self, chain: str, rule_number: int) -> "BridgeFirewallBatchBuilder":
        """Delete the whole node."""
        return self.add_delete(self._versioned_path("set", "get_rule_set_path", chain, rule_number))


    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        """
        Get capabilities for the current device.

        Every flag reads the mapper's node and value tables, so a flag is
        on exactly when the mapper emits the path.
        """
        mapper = self._m()
        chains = mapper.get_supported_chains()
        chain_actions = {chain: mapper.get_supported_rule_actions(chain) for chain in chains}
        # Actions every base chain takes (custom chains take this set too).
        actions = [
            a for a in chain_actions["forward"] if all(a in v for v in chain_actions.values())
        ]
        versioned = mapper.versioned_nodes()

        def node(name: str) -> bool:
            return name in versioned

        def flag(supported: bool, description: str) -> Dict[str, Any]:
            return {"supported": supported, "description": description}

        return {
            "version": self.version,
            "features": {
                "bridge_firewall": flag(True, "Layer 2 bridge firewall"),
                "forward_chain": flag("forward" in chains, "Forward chain filtering"),
                "input_chain": flag("input" in chains, "Input chain"),
                "output_chain": flag("output" in chains, "Output chain"),
                "prerouting_chain": flag("prerouting" in chains, "Prerouting chain"),
                "custom_chains": flag(True, "Custom named chains"),
                "chain_default_log": flag(True, "Log packets that hit the chain default action"),
                "default_jump_target": flag(
                    "jump" in mapper.custom_default_actions(), "Named chain default-action jump target"
                ),
                "rule_description": flag(node("description"), "Rule description"),
                "ethernet_type_matching": flag(node("ethernet-type"), "Match by ethernet type"),
                "packet_modifications": flag(
                    node("set"), "DSCP, mark, TTL, hop-limit and TCP MSS modifications"
                ),
                "notrack_action": flag(
                    any("notrack" in a for a in chain_actions.values()),
                    "notrack action for connection tracking bypass",
                ),
                "protocol_matching": flag(node("protocol"), "Match by protocol (tcp, udp, icmp, etc.)"),
                "ip_matching": flag(node("address"), "Match by source/destination IP address"),
                "address_mask": flag(node("address-mask"), "Mask applied to the source/destination IP address"),
                "mac_address_mask": flag(node("mac-address-mask"), "Mask applied to the source/destination MAC address"),
                "port_matching": flag(node("port"), "Match by source/destination port"),
                "firewall_groups": flag(bool(mapper.group_types()), "Match by firewall groups"),
                "icmp_matching": flag(
                    node("icmp") and node("icmpv6"), "Match by ICMP/ICMPv6 type and code"
                ),
                "tcp_flags": flag(node("tcp"), "Match by TCP flags (syn, ack, rst, etc.)"),
                "rate_limiting": flag(node("limit"), "Rate limiting rules"),
                "time_based": flag(node("time"), "Time-based rules"),
                "mark_matching": flag(node("mark") and node("connection-mark"), "Match by firewall mark"),
                "connection_status_nat": flag(
                    node("connection-status") and bool(mapper.connection_status_nat_values()),
                    "Match connections subject to source or destination NAT",
                ),
                "state_matching": flag(
                    node("state") and bool(mapper.state_values()), "Match by connection state"
                ),
                "last_used": flag(node("last-used"), "Track when the rule last matched"),
                "dscp_matching": flag(node("dscp") and node("dscp-exclude"), "Match by DSCP value"),
                "fragment_matching": flag(node("fragment"), "Match fragmented packets"),
                "ipsec_matching": flag(
                    node("ipsec") and bool(mapper.usable_ipsec_matches()),
                    "Match IPsec encapsulated packets",
                ),
                "ttl_matching": flag(node("ttl") and node("hop-limit"), "Match by TTL/hop-limit"),
                "packet_type": flag(node("packet-type"), "Match by packet type (broadcast, multicast, etc.)"),
                "packet_length": flag(node("packet-length"), "Match by packet length"),
                "packet_length_exclude": flag(node("packet-length-exclude"), "Packet lengths not to match"),
                "queue_options": flag(bool(mapper.queue_option_values()), "Queue options (bypass, fanout)"),
                "log_options": flag(True, "Advanced logging options"),
            },
            "supported_chains": chains,
            "supported_actions": actions,
            "chain_actions": chain_actions,
            "chain_excluded_rule_nodes": {
                **{chain: sorted(mapper.excluded_rule_nodes(chain)) for chain in chains},
                "name": sorted(mapper.excluded_rule_nodes("name")),
            },
            "base_default_actions": mapper.base_default_actions(),
            "custom_default_actions": mapper.custom_default_actions(),
            "tcp_flag_names": mapper.tcp_flag_names(),
            "packet_type_values": mapper.packet_type_values(),
            "ethernet_type_values": mapper.ethernet_type_values(),
            "icmp_type_names": mapper.icmp_type_names(),
            "icmpv6_type_names": mapper.icmpv6_type_names(),
            "log_level_values": mapper.log_level_values(),
            "queue_option_values": mapper.queue_option_values(),
            "state_values": mapper.state_values(),
            "connection_status_nat_values": mapper.connection_status_nat_values(),
            "group_types": mapper.group_types(),
            "protocol_values": mapper.protocol_values(),
            "matching_criteria": {
                "source_mac": flag(True, "Match by source MAC address"),
                "destination_mac": flag(True, "Match by destination MAC address"),
                "vlan_id": flag(True, "Match by VLAN ID"),
                "vlan_priority": flag(True, "Match by VLAN priority (0-7)"),
                "vlan_ethernet_type": flag(node("vlan-ethernet-type"), "Match by VLAN ethernet type"),
                "inbound_interface": flag(True, "Match by inbound interface"),
                "outbound_interface": flag(True, "Match by outbound interface"),
                "ethernet_type": flag(node("ethernet-type"), "Match by ethernet type"),
                "protocol": flag(node("protocol"), "Match by protocol"),
                "source_address": flag(node("address"), "Match by source IP address"),
                "destination_address": flag(node("address"), "Match by destination IP address"),
                "source_port": flag(node("port"), "Match by source port"),
                "destination_port": flag(node("port"), "Match by destination port"),
                "icmp": flag(node("icmp"), "Match by ICMP type/code"),
                "tcp_flags": flag(node("tcp"), "Match by TCP flags"),
                "limit": flag(node("limit"), "Rate limiting"),
                "time": flag(node("time"), "Time-based matching"),
            },
        }


__all__ = ["BridgeFirewallBatchBuilder"]
