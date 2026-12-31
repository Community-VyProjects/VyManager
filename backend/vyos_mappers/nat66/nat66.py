"""NAT66 mapper - base path definitions for nat66 commands.

Common command tree (VyOS 1.4 and 1.5):
  nat66 source rule <num>
    description <text>
    destination port <port>
    destination prefix <ipv6net>
    disable
    exclude
    log
    outbound-interface name <iface>
    protocol <proto>
    source port <port>
    source prefix <ipv6net>
    translation address <ipv6|ipv6net|masquerade>
    translation port <port>

  nat66 destination rule <num>
    description <text>
    destination address <ipv6>
    destination port <port>
    disable
    exclude
    inbound-interface name <iface>
    log
    protocol <proto>
    source address <ipv6>
    source port <port>
    translation address <ipv6>
    translation port <port>

The ``source group`` and ``destination group`` subtrees on both rule types
exist only on 1.5; their paths live on the 1.5 subclass.
"""
from typing import Any, Dict, List, Tuple

from vyos_builders.value_checks import interface_names

from ..base import VersionedNodeMapper
from ..ip_protocols import IP_PROTOCOLS, PROTOCOL_KEYWORDS
from ..rule_tree import RuleNumber, tree_set_paths

# Numeric bounds from the lab validators.
RANGES: Dict[str, Dict[str, int]] = {
    # source and destination rule
    "rule_number": {"min": 1, "max": 999999},
}


class NAT66Mapper(VersionedNodeMapper):
    """Shared nat66 source and destination rule commands (VyOS 1.4 and 1.5)."""

    # Version-only node -> every path method under it (on the subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        "source rule source group": ("get_source_rule_source_group", "get_source_rule_source_group_path"),
        "source rule destination group": (
            "get_source_rule_destination_group",
            "get_source_rule_destination_group_path",
        ),
        "destination rule source group": (
            "get_destination_rule_source_group",
            "get_destination_rule_source_group_path",
        ),
        "destination rule destination group": (
            "get_destination_rule_destination_group",
            "get_destination_rule_destination_group_path",
        ),
    }
    _NODE_LABEL = "nat66 {node}"

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_nat66_config

        return parse_nat66_config(self, full_config)

    def rule_trees(self, full_config: Dict[str, Any], rule_type: str) -> Dict[str, Any]:
        """Raw ``source`` or ``destination`` rule subtrees keyed by stored number (reorder)."""
        from .config_parse import rule_trees

        return rule_trees(full_config, rule_type)

    def rule_tree_paths(self, rule_type: str, rule_number: RuleNumber, tree: Any) -> List[List[str]]:
        """Set paths that recreate a rule from its config subtree (reorder)."""
        base = self.get_source_rule(rule_number) if rule_type == "source" else self.get_destination_rule(rule_number)
        return tree_set_paths(base, tree)

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    # ==================== Allowed values (lab ``allowed:`` lists) ====================

    def protocols(self) -> List[str]:
        """``protocol`` values on both labs: ``all tcp_udp`` plus the shared IP protocol names."""
        return [*PROTOCOL_KEYWORDS, *IP_PROTOCOLS]

    def source_translation_keywords(self) -> List[str]:
        """What a source rule's ``translation address`` takes beside an address, on both labs."""
        return ["masquerade"]

    def group_types(self) -> List[str]:
        """Children of a rule's ``source group`` / ``destination group`` (none on 1.4)."""
        return []

    # ==================== Source Rule paths ====================

    def get_source_rule(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number)]

    def get_source_rule_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number)]

    def get_source_rule_description(self, rule_number: RuleNumber, description: str) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number), "description", description]

    def get_source_rule_description_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number), "description"]

    def get_source_rule_disable(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number), "disable"]

    def get_source_rule_disable_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number), "disable"]

    def get_source_rule_exclude(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number), "exclude"]

    def get_source_rule_exclude_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number), "exclude"]

    def get_source_rule_log(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number), "log"]

    def get_source_rule_log_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number), "log"]

    def get_source_rule_protocol(self, rule_number: RuleNumber, protocol: str) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number), "protocol", protocol]

    def get_source_rule_protocol_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number), "protocol"]

    def get_source_rule_outbound_interface_name(self, rule_number: RuleNumber, name: str) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number), "outbound-interface", "name", interface_names("outbound-interface name", name)]

    def get_source_rule_outbound_interface_path(self, rule_number: RuleNumber) -> List[str]:
        # `name` is the only child; deleting it alone leaves an empty node 1.4 cannot render
        return ["nat66", "source", "rule", str(rule_number), "outbound-interface"]

    # Source rule - source
    def get_source_rule_source_prefix(self, rule_number: RuleNumber, prefix: str) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number), "source", "prefix", prefix]

    def get_source_rule_source_prefix_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number), "source", "prefix"]

    def get_source_rule_source_port(self, rule_number: RuleNumber, port: str) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number), "source", "port", port]

    def get_source_rule_source_port_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number), "source", "port"]

    # Source rule - destination
    def get_source_rule_destination_prefix(self, rule_number: RuleNumber, prefix: str) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number), "destination", "prefix", prefix]

    def get_source_rule_destination_prefix_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number), "destination", "prefix"]

    def get_source_rule_destination_port(self, rule_number: RuleNumber, port: str) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number), "destination", "port", port]

    def get_source_rule_destination_port_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number), "destination", "port"]

    # Source rule - translation
    def get_source_rule_translation_address(self, rule_number: RuleNumber, address: str) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number), "translation", "address", address]

    def get_source_rule_translation_address_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number), "translation", "address"]

    def get_source_rule_translation_port(self, rule_number: RuleNumber, port: str) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number), "translation", "port", port]

    def get_source_rule_translation_port_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "source", "rule", str(rule_number), "translation", "port"]

    # ==================== Destination Rule paths ====================

    def get_destination_rule(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number)]

    def get_destination_rule_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number)]

    def get_destination_rule_description(self, rule_number: RuleNumber, description: str) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number), "description", description]

    def get_destination_rule_description_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number), "description"]

    def get_destination_rule_disable(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number), "disable"]

    def get_destination_rule_disable_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number), "disable"]

    def get_destination_rule_exclude(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number), "exclude"]

    def get_destination_rule_exclude_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number), "exclude"]

    def get_destination_rule_log(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number), "log"]

    def get_destination_rule_log_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number), "log"]

    def get_destination_rule_protocol(self, rule_number: RuleNumber, protocol: str) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number), "protocol", protocol]

    def get_destination_rule_protocol_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number), "protocol"]

    def get_destination_rule_inbound_interface_name(self, rule_number: RuleNumber, name: str) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number), "inbound-interface", "name", interface_names("inbound-interface name", name)]

    def get_destination_rule_inbound_interface_path(self, rule_number: RuleNumber) -> List[str]:
        # `name` is the only child; deleting it alone leaves an empty node 1.4 cannot render
        return ["nat66", "destination", "rule", str(rule_number), "inbound-interface"]

    # Destination rule - source
    def get_destination_rule_source_address(self, rule_number: RuleNumber, address: str) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number), "source", "address", address]

    def get_destination_rule_source_address_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number), "source", "address"]

    def get_destination_rule_source_port(self, rule_number: RuleNumber, port: str) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number), "source", "port", port]

    def get_destination_rule_source_port_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number), "source", "port"]

    # Destination rule - destination
    def get_destination_rule_destination_address(self, rule_number: RuleNumber, address: str) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number), "destination", "address", address]

    def get_destination_rule_destination_address_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number), "destination", "address"]

    def get_destination_rule_destination_port(self, rule_number: RuleNumber, port: str) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number), "destination", "port", port]

    def get_destination_rule_destination_port_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number), "destination", "port"]

    # Destination rule - translation
    def get_destination_rule_translation_address(self, rule_number: RuleNumber, address: str) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number), "translation", "address", address]

    def get_destination_rule_translation_address_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number), "translation", "address"]

    def get_destination_rule_translation_port(self, rule_number: RuleNumber, port: str) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number), "translation", "port", port]

    def get_destination_rule_translation_port_path(self, rule_number: RuleNumber) -> List[str]:
        return ["nat66", "destination", "rule", str(rule_number), "translation", "port"]
