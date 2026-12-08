"""
Bridge Firewall Command Mapper

Handles command path generation for bridge (layer 2) firewall rules.
This class holds the paths both labs have (VyOS 1.4 and 1.5). Rule nodes
that only 1.5 has live on ``bridge_versions/v1_5.py`` and are listed by
``versioned_nodes()``; the builder checks that set through
``require_node`` before it calls one of those path methods.
"""

from typing import Any, Dict, FrozenSet, List
from ..base import BaseFeatureMapper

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


class BridgeFirewallMapper(BaseFeatureMapper):
    """Mapper for bridge firewall operations.

    This class is the 1.4 tree: the chain and rule paths both labs have.
    The 1.5 subclass adds the base chains, rule nodes and value lists only
    1.5 has.
    """

    # ========================================================================
    # Version tables
    # ========================================================================

    def versioned_nodes(self) -> FrozenSet[str]:
        """Rule nodes only one VyOS version has.

        Each one has its path methods on the version subclass. Capabilities
        and the builder read this set instead of the version string.
        """
        return frozenset()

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
