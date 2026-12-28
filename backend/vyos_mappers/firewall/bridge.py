"""
Bridge Firewall Command Mapper

Handles command path generation for bridge (layer 2) firewall rules.
This class holds the paths both labs have (VyOS 1.4 and 1.5). Rule nodes
that only 1.5 has live on ``bridge_versions/v1_5.py``; ``_VERSIONED_NODES``
names every path method under each one, and the builder checks
``versioned_nodes()`` through ``require_node`` before it calls one.
"""

from typing import Any, Dict, FrozenSet, List, Mapping, Tuple
from ..base import BaseFeatureMapper
from .family import BYTE_RANGE, LIMIT_RATE_COUNT, RULE_NUMBER, RULE_RANGES, SET_RANGES

# Every base chain name on any version. A name outside this set is a named
# chain (``firewall bridge name <chain>``).
BASE_CHAINS = ("forward", "input", "output", "prerouting")

# Base chains on 1.4 (find of node.def). 1.5 has all of BASE_CHAINS.
_BASE_CHAINS_V14 = ("forward",)

# Rule actions (rule action node.def on both builds). Every chain on 1.4
# and 1.5 takes these. Only the 1.5 prerouting chain adds more.
RULE_ACTIONS = ("accept", "continue", "jump", "return", "drop", "queue")

# Value lists from the lab ``allowed:`` lines; both labs use the same list.
LOG_LEVEL_VALUES = ("emerg", "alert", "crit", "err", "warn", "notice", "info", "debug")
QUEUE_OPTION_VALUES = ("bypass", "fanout")

# Numeric rule leaves whose bounds are the ipv4/ipv6 ones.
_FAMILY_NODES = (
    "connection-mark",
    "dscp",
    "dscp-exclude",
    "limit burst",
    "log-options group",
    "log-options queue-threshold",
    "log-options snapshot-length",
    "mark",
    "packet-length",
    "packet-length-exclude",
    "queue",
    "tcp mss",
)
_BYTE_NODES = (
    *(f"{leaf} {child}" for leaf in ("ttl", "hop-limit") for child in ("eq", "gt", "lt")),
    *(f"{leaf} {child}" for leaf in ("icmp", "icmpv6") for child in ("type", "code")),
    "set ttl",
    "set hop-limit",
)

# Bounds from the lab validators, keyed by the rule field.
RANGES: Dict[str, Mapping[str, int]] = {
    "rule_number": RULE_NUMBER,
    # val_help says 4096, which the validator refuses.
    "vlan_id": {"min": 0, "max": 4095},
    "vlan_priority": {"min": 0, "max": 7},
    # ``<n>`` of ``limit rate <n>/<unit>``.
    "limit_rate_count": LIMIT_RATE_COUNT,
    **{
        node.replace(" ", "_").replace("-", "_"): bounds
        for node, bounds in (
            *((node, RULE_RANGES[node]) for node in _FAMILY_NODES),
            *((node, BYTE_RANGE) for node in _BYTE_NODES),
            *SET_RANGES.items(),
        )
    },
}


class BridgeFirewallMapper(BaseFeatureMapper):
    """Mapper for bridge firewall operations.

    This class is the 1.4 tree: the chain and rule paths both labs have.
    The 1.5 subclass adds the base chains, rule nodes and value lists only
    1.5 has.
    """

    # ========================================================================
    # Version tables
    # ========================================================================

    # Version-only rule node -> every path method under it (on the subclass).
    # ``vlan-ethernet-type`` is ``vlan ethernet-type``.
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        "description": (
            "get_rule_description",
            "get_rule_description_path",
        ),
        "protocol": (
            "get_rule_protocol",
            "get_rule_protocol_path",
        ),
        "ethernet-type": (
            "get_rule_ethernet_type",
            "get_rule_ethernet_type_path",
        ),
        "vlan-ethernet-type": (
            "get_rule_vlan_ethernet_type",
            "get_rule_vlan_ethernet_type_path",
        ),
        "address": (
            "get_rule_source_address",
            "get_rule_source_address_path",
            "get_rule_destination_address",
            "get_rule_destination_address_path",
        ),
        "address-mask": (
            "get_rule_source_address_mask",
            "get_rule_source_address_mask_path",
            "get_rule_destination_address_mask",
            "get_rule_destination_address_mask_path",
        ),
        "mac-address-mask": (
            "get_rule_source_mac_mask",
            "get_rule_source_mac_mask_path",
            "get_rule_destination_mac_mask",
            "get_rule_destination_mac_mask_path",
        ),
        "port": (
            "get_rule_source_port",
            "get_rule_source_port_path",
            "get_rule_destination_port",
            "get_rule_destination_port_path",
        ),
        "group": (
            "get_rule_source_groups_path",
            "get_rule_source_group",
            "get_rule_source_group_path",
            "get_rule_destination_groups_path",
            "get_rule_destination_group",
            "get_rule_destination_group_path",
        ),
        "icmp": (
            "get_rule_icmp_path",
            "get_rule_icmp_type",
            "get_rule_icmp_type_path",
            "get_rule_icmp_code",
            "get_rule_icmp_code_path",
            "get_rule_icmp_type_name",
            "get_rule_icmp_type_name_path",
        ),
        "icmpv6": (
            "get_rule_icmpv6_path",
            "get_rule_icmpv6_type",
            "get_rule_icmpv6_type_path",
            "get_rule_icmpv6_code",
            "get_rule_icmpv6_code_path",
            "get_rule_icmpv6_type_name",
            "get_rule_icmpv6_type_name_path",
        ),
        "tcp": (
            "get_rule_tcp_path",
            "get_rule_tcp_flags_path",
            "get_rule_tcp_flags_not_path",
            "get_rule_tcp_flag",
            "get_rule_tcp_flag_not",
            "get_rule_tcp_mss",
            "get_rule_tcp_mss_path",
        ),
        "limit": (
            "get_rule_limit_rate",
            "get_rule_limit_rate_path",
            "get_rule_limit_burst",
            "get_rule_limit_burst_path",
            "get_rule_limit_path",
        ),
        "mark": (
            "get_rule_mark",
            "get_rule_mark_path",
        ),
        "connection-mark": (
            "get_rule_connection_mark",
        ),
        "connection-status": (
            "get_rule_connection_status_path",
            "get_rule_connection_status_nat",
            "get_rule_connection_status_nat_path",
        ),
        "state": (
            "get_rule_state",
        ),
        "last-used": (
            "get_rule_last_used",
        ),
        "dscp": (
            "get_rule_dscp",
        ),
        "dscp-exclude": (
            "get_rule_dscp_exclude",
        ),
        "fragment": (
            "get_rule_fragment_path",
            "get_rule_fragment_match_frag",
            "get_rule_fragment_match_non_frag",
        ),
        "ipsec": (
            "get_rule_ipsec_path",
            "get_rule_ipsec_match_ipsec_in",
            "get_rule_ipsec_match_ipsec_out",
            "get_rule_ipsec_match_none_in",
            "get_rule_ipsec_match_none_out",
        ),
        "ttl": (
            "get_rule_ttl_path",
            "get_rule_ttl_eq",
            "get_rule_ttl_eq_path",
            "get_rule_ttl_gt",
            "get_rule_ttl_gt_path",
            "get_rule_ttl_lt",
            "get_rule_ttl_lt_path",
        ),
        "hop-limit": (
            "get_rule_hop_limit_path",
            "get_rule_hop_limit_eq",
            "get_rule_hop_limit_eq_path",
            "get_rule_hop_limit_gt",
            "get_rule_hop_limit_gt_path",
            "get_rule_hop_limit_lt",
            "get_rule_hop_limit_lt_path",
        ),
        "packet-type": (
            "get_rule_packet_type",
            "get_rule_packet_type_path",
        ),
        "packet-length": (
            "get_rule_packet_length",
        ),
        "packet-length-exclude": (
            "get_rule_packet_length_exclude",
        ),
        "time": (
            "get_rule_time_startdate",
            "get_rule_time_startdate_path",
            "get_rule_time_stopdate",
            "get_rule_time_stopdate_path",
            "get_rule_time_starttime",
            "get_rule_time_starttime_path",
            "get_rule_time_stoptime",
            "get_rule_time_stoptime_path",
            "get_rule_time_weekdays",
            "get_rule_time_weekdays_path",
            "get_rule_time_path",
        ),
        "set": (
            "get_rule_set_dscp",
            "get_rule_set_dscp_path",
            "get_rule_set_mark",
            "get_rule_set_mark_path",
            "get_rule_set_connection_mark",
            "get_rule_set_connection_mark_path",
            "get_rule_set_ttl",
            "get_rule_set_ttl_path",
            "get_rule_set_hop_limit",
            "get_rule_set_hop_limit_path",
            "get_rule_set_tcp_mss",
            "get_rule_set_tcp_mss_path",
            "get_rule_set_path",
        ),
    }

    def versioned_nodes(self) -> FrozenSet[str]:
        """Rule nodes only one VyOS version has.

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
            raise ValueError(f"Bridge firewall rule {node} is not supported on this device")

    def excluded_rule_nodes(self, chain: str) -> FrozenSet[str]:
        """Rule-relative paths ``chain`` lacks, space-joined (``"set connection-mark"``).

        ``_rule`` rejects any path under one of these. 1.4 chains all have
        the same rule nodes.
        """
        return frozenset()

    def get_supported_chains(self) -> List[str]:
        """Base chains this device has."""
        return list(_BASE_CHAINS_V14)

    def get_supported_rule_actions(self, chain: str) -> List[str]:
        """Rule actions this device accepts on ``chain`` (base or custom)."""
        return list(RULE_ACTIONS)

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    def tcp_flag_names(self) -> List[str]:
        """TCP flag names. 1.4 has no tcp flags node."""
        return []

    def packet_type_values(self) -> List[str]:
        """packet-type allowed values. 1.4 has no packet-type node."""
        return []

    def ethernet_type_values(self) -> List[str]:
        """ethernet-type allowed values. 1.4 has no ethernet-type node."""
        return []

    def icmp_type_names(self) -> List[str]:
        """icmp type-name allowed values. 1.4 has no icmp node."""
        return []

    def icmpv6_type_names(self) -> List[str]:
        """icmpv6 type-name allowed values. 1.4 has no icmpv6 node."""
        return []

    def state_values(self) -> List[str]:
        """state allowed values. 1.4 has no state node."""
        return []

    def connection_status_nat_values(self) -> List[str]:
        """connection-status nat allowed values. 1.4 has no connection-status node."""
        return []

    def group_types(self) -> List[str]:
        """Children of a rule's ``source group`` / ``destination group`` (none on 1.4)."""
        return []

    def protocol_values(self) -> List[str]:
        """protocol completion values. 1.4 has no protocol node."""
        return []

    def log_level_values(self) -> List[str]:
        """log-options level allowed values. Both labs use the same list."""
        return list(LOG_LEVEL_VALUES)

    def queue_option_values(self) -> List[str]:
        """queue-options allowed values (multi). Both labs use the same list."""
        return list(QUEUE_OPTION_VALUES)

    def base_default_actions(self) -> List[str]:
        """default-action on a base chain. Both labs allow drop and accept."""
        return ["drop", "accept"]

    def custom_default_actions(self) -> List[str]:
        """default-action values on a named chain (lab ``allowed:``).

        jump needs default-jump-target in the same commit; the screen
        sets it with the target control.
        """
        return ["drop", "jump", "reject", "return", "accept", "continue"]

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .bridge_config_parse import parse_config as parse_bridge_config

        return parse_bridge_config(self, full_config)

    # ========================================================================
    # Chain Operations
    # ========================================================================

    def _is_base_chain(self, chain: str) -> bool:
        """Check if chain is a base chain (forward, input, output, prerouting)."""
        return chain in BASE_CHAINS

    def _get_chain_base(self, chain: str) -> List[str]:
        """Base path for a chain. Base chains sit under the 'filter' table."""
        if not self._is_base_chain(chain):
            # Named chains: firewall bridge name <chain-name>
            return ["firewall", "bridge", "name", chain]

        if chain not in self.get_supported_chains():
            raise ValueError(f"Bridge firewall {chain} chain is not supported on this device")

        # Base chains use: firewall bridge <chain> filter on 1.4 and 1.5.
        return ["firewall", "bridge", chain, "filter"]

    def get_chain_path(self, chain: str) -> List[str]:
        """Get command path for a chain."""
        return self._get_chain_base(chain)

    def get_chain_default_action(self, chain: str, action: str) -> List[str]:
        """Get command path for setting default action on a chain."""
        allowed = self.base_default_actions() if self._is_base_chain(chain) else self.custom_default_actions()
        if action not in allowed:
            raise ValueError(f"Bridge firewall default-action {action} is not supported on the {chain} chain")
        return self._get_chain_base(chain) + ["default-action", action]

    def get_chain_default_action_path(self, chain: str) -> List[str]:
        """Get command path for default action (for deletion)."""
        return self._get_chain_base(chain) + ["default-action"]

    def _named_chain(self, chain: str) -> List[str]:
        """Path of a named chain; a base chain has no default-jump-target."""
        if self._is_base_chain(chain):
            raise ValueError(f"Bridge firewall {chain} chain has no default-jump-target")
        return self._get_chain_base(chain)

    def get_chain_default_jump_target(self, chain: str, target: str) -> List[str]:
        """Named chain default-jump-target (pairs with default-action jump)."""
        return self._named_chain(chain) + ["default-jump-target", target]

    def get_chain_default_jump_target_path(self, chain: str) -> List[str]:
        """Named chain default-jump-target (for deletion)."""
        return self._named_chain(chain) + ["default-jump-target"]

    def get_chain_description(self, chain: str, description: str) -> List[str]:
        """Get command path for setting chain description."""
        return self._get_chain_base(chain) + ["description", description]

    def get_chain_description_path(self, chain: str) -> List[str]:
        """Get command path for chain description (for deletion)."""
        return self._get_chain_base(chain) + ["description"]

    def get_chain_default_log(self, chain: str) -> List[str]:
        """Presence node: set and delete use the same path."""
        return self._get_chain_base(chain) + ["default-log"]

    # ========================================================================
    # Rule Operations
    # ========================================================================

    def _rule(self, chain: str, rule_number: int, *tail: str) -> List[str]:
        """Path under ``rule <n>``. Raises when ``chain`` lacks a prefix of ``tail``."""
        for excluded in self.excluded_rule_nodes(chain):
            parts = excluded.split(" ")
            if list(tail[: len(parts)]) == parts:
                raise ValueError(f"Bridge firewall {chain} chain has no rule {excluded} on this device")
        return self._get_chain_base(chain) + ["rule", str(rule_number)] + list(tail)

    def get_rule_path(self, chain: str, rule_number: int) -> List[str]:
        """Get command path for a rule."""
        return self._rule(chain, rule_number)

    def get_rule_action(self, chain: str, rule_number: int, action: str) -> List[str]:
        """Get command path for setting rule action."""
        if action not in self.get_supported_rule_actions(chain):
            raise ValueError(
                f"Bridge firewall rule action {action} is not supported on the {chain} chain of this device"
            )
        return self._rule(chain, rule_number, "action", action)

    def get_rule_action_path(self, chain: str, rule_number: int) -> List[str]:
        """Get command path for rule action (for deletion)."""
        return self._rule(chain, rule_number, "action")

    def get_rule_disable(self, chain: str, rule_number: int) -> List[str]:
        """Presence node: set and delete use the same path."""
        return self._rule(chain, rule_number, "disable")

    def get_rule_log(self, chain: str, rule_number: int) -> List[str]:
        """Presence node: set and delete use the same path."""
        return self._rule(chain, rule_number, "log")

    # ========================================================================
    # Rule Properties - Source / Destination MAC
    # ========================================================================

    def get_rule_source_mac(self, chain: str, rule_number: int, mac: str) -> List[str]:
        """Get command path for setting source MAC address."""
        return self._rule(chain, rule_number, "source", "mac-address", mac)

    def get_rule_source_mac_path(self, chain: str, rule_number: int) -> List[str]:
        """Get command path for source MAC address (for deletion)."""
        return self._rule(chain, rule_number, "source", "mac-address")

    def get_rule_source_path(self, chain: str, rule_number: int) -> List[str]:
        """Get command path for entire source node (for deletion)."""
        return self._rule(chain, rule_number, "source")

    def get_rule_destination_mac(self, chain: str, rule_number: int, mac: str) -> List[str]:
        """Get command path for setting destination MAC address."""
        return self._rule(chain, rule_number, "destination", "mac-address", mac)

    def get_rule_destination_mac_path(self, chain: str, rule_number: int) -> List[str]:
        """Get command path for destination MAC address (for deletion)."""
        return self._rule(chain, rule_number, "destination", "mac-address")

    def get_rule_destination_path(self, chain: str, rule_number: int) -> List[str]:
        """Get command path for entire destination node (for deletion)."""
        return self._rule(chain, rule_number, "destination")

    # ========================================================================
    # Rule Properties - VLAN
    # ========================================================================

    def get_rule_vlan_id(self, chain: str, rule_number: int, vlan_id: str) -> List[str]:
        """Get command path for setting VLAN ID matching."""
        return self._rule(chain, rule_number, "vlan", "id", vlan_id)

    def get_rule_vlan_id_path(self, chain: str, rule_number: int) -> List[str]:
        """Get command path for VLAN ID (for deletion)."""
        return self._rule(chain, rule_number, "vlan", "id")

    def get_rule_vlan_priority(self, chain: str, rule_number: int, priority: str) -> List[str]:
        """Get command path for setting VLAN priority matching."""
        return self._rule(chain, rule_number, "vlan", "priority", priority)

    def get_rule_vlan_priority_path(self, chain: str, rule_number: int) -> List[str]:
        """Get command path for VLAN priority (for deletion)."""
        return self._rule(chain, rule_number, "vlan", "priority")

    def get_rule_vlan_path(self, chain: str, rule_number: int) -> List[str]:
        """Get command path for entire VLAN node (for deletion)."""
        return self._rule(chain, rule_number, "vlan")

    # ========================================================================
    # Rule Properties - Interface
    # ========================================================================

    def get_rule_inbound_interface_path(self, chain: str, rule_number: int) -> List[str]:
        """Whole inbound-interface node (for deletion)."""
        return self._rule(chain, rule_number, "inbound-interface")

    def get_rule_inbound_interface_name(self, chain: str, rule_number: int, interface: str) -> List[str]:
        """Get command path for setting inbound interface."""
        return self._rule(chain, rule_number, "inbound-interface", "name", interface)

    def get_rule_inbound_interface_name_path(self, chain: str, rule_number: int) -> List[str]:
        """Get command path for inbound interface name (for deletion)."""
        return self._rule(chain, rule_number, "inbound-interface", "name")

    def get_rule_inbound_interface_group(self, chain: str, rule_number: int, group: str) -> List[str]:
        """Get command path for setting inbound interface group."""
        return self._rule(chain, rule_number, "inbound-interface", "group", group)

    def get_rule_inbound_interface_group_path(self, chain: str, rule_number: int) -> List[str]:
        """Get command path for inbound interface group (for deletion)."""
        return self._rule(chain, rule_number, "inbound-interface", "group")

    def get_rule_outbound_interface_path(self, chain: str, rule_number: int) -> List[str]:
        """Whole outbound-interface node (for deletion)."""
        return self._rule(chain, rule_number, "outbound-interface")

    def get_rule_outbound_interface_name(self, chain: str, rule_number: int, interface: str) -> List[str]:
        """Get command path for setting outbound interface."""
        return self._rule(chain, rule_number, "outbound-interface", "name", interface)

    def get_rule_outbound_interface_name_path(self, chain: str, rule_number: int) -> List[str]:
        """Get command path for outbound interface name (for deletion)."""
        return self._rule(chain, rule_number, "outbound-interface", "name")

    def get_rule_outbound_interface_group(self, chain: str, rule_number: int, group: str) -> List[str]:
        """Get command path for setting outbound interface group."""
        return self._rule(chain, rule_number, "outbound-interface", "group", group)

    def get_rule_outbound_interface_group_path(self, chain: str, rule_number: int) -> List[str]:
        """Get command path for outbound interface group (for deletion)."""
        return self._rule(chain, rule_number, "outbound-interface", "group")

    # ========================================================================
    # Rule Properties - Jump Target / Queue
    # ========================================================================

    def get_rule_jump_target(self, chain: str, rule_number: int, target: str) -> List[str]:
        """Get command path for setting jump target."""
        return self._rule(chain, rule_number, "jump-target", target)

    def get_rule_jump_target_path(self, chain: str, rule_number: int) -> List[str]:
        """Get command path for jump target (for deletion)."""
        return self._rule(chain, rule_number, "jump-target")

    def get_rule_queue(self, chain: str, rule_number: int, queue: str) -> List[str]:
        """Get command path for queue target."""
        return self._rule(chain, rule_number, "queue", queue)

    def get_rule_queue_path(self, chain: str, rule_number: int) -> List[str]:
        """Delete path for rule_queue."""
        return self._rule(chain, rule_number, "queue")

    def get_rule_queue_options(self, chain: str, rule_number: int, option: str) -> List[str]:
        """queue-options value (multi: set and delete name the value)."""
        return self._rule(chain, rule_number, "queue-options", option)

    # ========================================================================
    # Rule Properties - Log Options
    # ========================================================================

    def get_rule_log_options_level(self, chain: str, rule_number: int, level: str) -> List[str]:
        """Get command path for log level."""
        return self._rule(chain, rule_number, "log-options", "level", level)

    def get_rule_log_options_level_path(self, chain: str, rule_number: int) -> List[str]:
        """Delete path for rule_log_options_level."""
        return self._rule(chain, rule_number, "log-options", "level")

    def get_rule_log_options_group(self, chain: str, rule_number: int, group: str) -> List[str]:
        """Get command path for log group."""
        return self._rule(chain, rule_number, "log-options", "group", group)

    def get_rule_log_options_group_path(self, chain: str, rule_number: int) -> List[str]:
        """Delete path for rule_log_options_group."""
        return self._rule(chain, rule_number, "log-options", "group")

    def get_rule_log_options_queue_threshold(self, chain: str, rule_number: int, value: str) -> List[str]:
        """log-options queue-threshold."""
        return self._rule(chain, rule_number, "log-options", "queue-threshold", value)

    def get_rule_log_options_queue_threshold_path(self, chain: str, rule_number: int) -> List[str]:
        """Delete path for rule_log_options_queue_threshold."""
        return self._rule(chain, rule_number, "log-options", "queue-threshold")

    def get_rule_log_options_snapshot_length(self, chain: str, rule_number: int, value: str) -> List[str]:
        """log-options snapshot-length."""
        return self._rule(chain, rule_number, "log-options", "snapshot-length", value)

    def get_rule_log_options_snapshot_length_path(self, chain: str, rule_number: int) -> List[str]:
        """Delete path for rule_log_options_snapshot_length."""
        return self._rule(chain, rule_number, "log-options", "snapshot-length")

    def get_rule_log_options_path(self, chain: str, rule_number: int) -> List[str]:
        """Get command path for log-options (for deletion)."""
        return self._rule(chain, rule_number, "log-options")
