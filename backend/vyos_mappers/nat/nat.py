"""NAT command mapper.

This shared class is the VyOS 1.4 mapper. ``nat cgnat`` and the source and
destination rule ``fqdn`` matches exist only on 1.5; their path methods live on
``nat_versions.v1_5.NATMapper_v1_5``. The builder calls ``require_node`` before
it reads one of those paths, so 1.4 gets a ``ValueError``.
"""

from typing import Any, Dict, List, Tuple

from vyos_builders.value_checks import interface_name, interface_names

from ..base import VersionedNodeMapper
from ..ip_protocols import IP_PROTOCOLS, PROTOCOL_KEYWORDS
from ..rule_tree import RuleNumber, tree_set_paths

CGNAT_NODE = "nat cgnat"
FQDN_NODE = "nat rule fqdn"

# Children of a source/destination rule ``source group`` / ``destination group`` on both labs.
NAT_GROUP_TYPES: Tuple[str, ...] = ("address-group", "domain-group", "mac-group", "network-group", "port-group")

# Numeric bounds from the lab validators.
RANGES: Dict[str, Dict[str, int]] = {
    # Source and destination rule; the static rule tag has no lab validator and keeps the same bounds.
    "rule_number": {"min": 1, "max": 999999},
    # load-balance backend <address> weight
    "backend_weight": {"min": 1, "max": 100},
}


class NATMapper(VersionedNodeMapper):
    """Mapper for NAT configuration commands."""

    # Version-only CLI node -> every path method under it (on the subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        CGNAT_NODE: (
            "get_cgnat",
            "get_cgnat_log_allocation",
            "get_cgnat_pool_external",
            "get_cgnat_pool_external_port_range",
            "get_cgnat_pool_external_port_range_path",
            "get_cgnat_pool_external_per_user_limit_port",
            "get_cgnat_pool_external_per_user_limit_port_path",
            "get_cgnat_pool_external_per_user_limit_path",
            "get_cgnat_pool_external_range",
            "get_cgnat_pool_external_range_seq",
            "get_cgnat_pool_external_range_seq_path",
            "get_cgnat_pool_internal",
            "get_cgnat_pool_internal_range",
            "get_cgnat_pool_internal_range_path",
            "get_cgnat_rule",
            "get_cgnat_rule_source_pool",
            "get_cgnat_rule_source_pool_path",
            "get_cgnat_rule_translation_pool",
            "get_cgnat_rule_translation_pool_path",
        ),
        FQDN_NODE: (
            "get_source_rule_source_fqdn",
            "get_source_rule_source_fqdn_path",
            "get_source_rule_destination_fqdn",
            "get_source_rule_destination_fqdn_path",
            "get_destination_rule_source_fqdn",
            "get_destination_rule_source_fqdn_path",
            "get_destination_rule_destination_fqdn",
            "get_destination_rule_destination_fqdn_path",
        ),
    }

    # ==================== Core ====================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_nat_config

        return parse_nat_config(self, full_config)

    def _device_type(self, nat_type: str) -> str:
        """The NAT type; ValueError for ``cgnat`` on 1.4."""
        if nat_type == "cgnat":
            self.require_node(CGNAT_NODE)
        return nat_type

    def rule_trees(self, full_config: Dict[str, Any], nat_type: str) -> Dict[str, Any]:
        """Raw rule subtrees of one NAT type keyed by stored number (reorder)."""
        from .config_parse import rule_trees

        return rule_trees(full_config, self._device_type(nat_type))

    def rule_tree_paths(self, nat_type: str, rule_number: RuleNumber, tree: Any) -> List[List[str]]:
        """Set paths that recreate a rule from its config subtree (reorder)."""
        base = getattr(self, f"get_{self._device_type(nat_type)}_rule")(rule_number)
        return tree_set_paths(base, tree)

    # ==================== Allowed values (lab ``allowed:`` lists) ====================

    def protocols(self) -> List[str]:
        """Rule ``protocol`` values on both labs: ``all tcp_udp`` plus the shared IP protocol names."""
        return [*PROTOCOL_KEYWORDS, *IP_PROTOCOLS]

    def packet_types(self) -> List[str]:
        """Source and destination rule ``packet-type`` values on both labs."""
        return ["broadcast", "host", "multicast", "other"]

    def load_balance_hashes(self) -> List[str]:
        """Source and destination rule ``load-balance hash`` values on both labs (``multi:``)."""
        return ["source-address", "destination-address", "source-port", "destination-port", "random"]

    def source_translation_keywords(self) -> List[str]:
        """What a source rule's ``translation address`` takes beside an address, on both labs."""
        return ["masquerade"]

    def address_mappings(self) -> List[str]:
        """``translation options address-mapping`` values on both labs."""
        return ["persistent", "random"]

    def port_mappings(self) -> List[str]:
        """``translation options port-mapping`` values on both labs."""
        return ["random", "none"]

    def group_types(self) -> List[str]:
        """Group types under source and destination rule ``source|destination group`` on both labs."""
        return list(NAT_GROUP_TYPES)

    def static_inbound_interface_keywords(self) -> List[str]:
        """What a static rule's ``inbound-interface`` takes beside an interface name."""
        return ["any"]

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    # ==================== Source NAT Commands ====================

    def get_source_rule(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for source NAT rule."""
        return ["nat", "source", "rule", str(rule_number)]

    def get_source_rule_packet_type(self, rule_number: RuleNumber, packet_type: str) -> List[str]:
        """Get command path for source rule packet-type."""
        return ["nat", "source", "rule", str(rule_number), "packet-type", packet_type]

    def get_source_rule_packet_type_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for source rule packet-type (for deletion)."""
        return ["nat", "source", "rule", str(rule_number), "packet-type"]

    def get_source_rule_description(self, rule_number: RuleNumber, description: str) -> List[str]:
        """Get command path for source rule description."""
        return ["nat", "source", "rule", str(rule_number), "description", description]

    def get_source_rule_description_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for source rule description (for deletion)."""
        return ["nat", "source", "rule", str(rule_number), "description"]

    def get_source_rule_destination_address(self, rule_number: RuleNumber, address: str) -> List[str]:
        """Get command path for source rule destination address."""
        return ["nat", "source", "rule", str(rule_number), "destination", "address", address]

    def get_source_rule_destination_address_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for source rule destination address (for deletion)."""
        return ["nat", "source", "rule", str(rule_number), "destination", "address"]

    def get_source_rule_destination_group(self, rule_number: RuleNumber, group_type: str, group_name: str) -> List[str]:
        """Get command path for source rule destination group."""
        return ["nat", "source", "rule", str(rule_number), "destination", "group", group_type, group_name]

    def get_source_rule_destination_group_path(self, rule_number: RuleNumber, group_type: str) -> List[str]:
        """Get command path for source rule destination group (for deletion)."""
        return ["nat", "source", "rule", str(rule_number), "destination", "group", group_type]

    def get_source_rule_destination_port(self, rule_number: RuleNumber, port: str) -> List[str]:
        """Get command path for source rule destination port."""
        return ["nat", "source", "rule", str(rule_number), "destination", "port", port]

    def get_source_rule_destination_port_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for source rule destination port (for deletion)."""
        return ["nat", "source", "rule", str(rule_number), "destination", "port"]

    def get_source_rule_disable(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for source rule disable."""
        return ["nat", "source", "rule", str(rule_number), "disable"]

    def get_source_rule_exclude(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for source rule exclude."""
        return ["nat", "source", "rule", str(rule_number), "exclude"]

    def get_source_rule_load_balance_hash(self, rule_number: RuleNumber, hash_type: str) -> List[str]:
        """Get command path for source rule load-balance hash."""
        return ["nat", "source", "rule", str(rule_number), "load-balance", "hash", hash_type]

    def get_source_rule_load_balance_hash_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for source rule load-balance hash (for deletion)."""
        return ["nat", "source", "rule", str(rule_number), "load-balance", "hash"]

    def get_source_rule_load_balance_backend(self, rule_number: RuleNumber, backend: str) -> List[str]:
        """Get command path for source rule load-balance backend."""
        return ["nat", "source", "rule", str(rule_number), "load-balance", "backend", backend]

    def get_source_rule_load_balance_backend_path(self, rule_number: RuleNumber, backend: str) -> List[str]:
        """Get command path for source rule load-balance backend (for deletion)."""
        return ["nat", "source", "rule", str(rule_number), "load-balance", "backend", backend]

    def get_source_rule_log(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for source rule log."""
        return ["nat", "source", "rule", str(rule_number), "log"]

    def get_source_rule_outbound_interface(self, rule_number: RuleNumber) -> List[str]:
        """Source rule outbound-interface node; deleting it clears ``name`` or ``group``."""
        return ["nat", "source", "rule", str(rule_number), "outbound-interface"]

    def get_source_rule_outbound_interface_name(self, rule_number: RuleNumber, interface: str) -> List[str]:
        """Get command path for source rule outbound-interface name."""
        return ["nat", "source", "rule", str(rule_number), "outbound-interface", "name", interface_names("outbound-interface name", interface)]

    def get_source_rule_outbound_interface_name_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for source rule outbound-interface name (for deletion)."""
        return ["nat", "source", "rule", str(rule_number), "outbound-interface", "name"]

    def get_source_rule_outbound_interface_group(self, rule_number: RuleNumber, group: str) -> List[str]:
        """Get command path for source rule outbound-interface group."""
        return ["nat", "source", "rule", str(rule_number), "outbound-interface", "group", group]

    def get_source_rule_outbound_interface_group_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for source rule outbound-interface group (for deletion)."""
        return ["nat", "source", "rule", str(rule_number), "outbound-interface", "group"]

    def get_source_rule_protocol(self, rule_number: RuleNumber, protocol: str) -> List[str]:
        """Get command path for source rule protocol."""
        return ["nat", "source", "rule", str(rule_number), "protocol", protocol]

    def get_source_rule_protocol_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for source rule protocol (for deletion)."""
        return ["nat", "source", "rule", str(rule_number), "protocol"]

    def get_source_rule_source_address(self, rule_number: RuleNumber, address: str) -> List[str]:
        """Get command path for source rule source address."""
        return ["nat", "source", "rule", str(rule_number), "source", "address", address]

    def get_source_rule_source_address_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for source rule source address (for deletion)."""
        return ["nat", "source", "rule", str(rule_number), "source", "address"]

    def get_source_rule_source_group(self, rule_number: RuleNumber, group_type: str, group_name: str) -> List[str]:
        """Get command path for source rule source group."""
        return ["nat", "source", "rule", str(rule_number), "source", "group", group_type, group_name]

    def get_source_rule_source_group_path(self, rule_number: RuleNumber, group_type: str) -> List[str]:
        """Get command path for source rule source group (for deletion)."""
        return ["nat", "source", "rule", str(rule_number), "source", "group", group_type]

    def get_source_rule_source_port(self, rule_number: RuleNumber, port: str) -> List[str]:
        """Get command path for source rule source port."""
        return ["nat", "source", "rule", str(rule_number), "source", "port", port]

    def get_source_rule_source_port_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for source rule source port (for deletion)."""
        return ["nat", "source", "rule", str(rule_number), "source", "port"]

    def get_source_rule_translation_address(self, rule_number: RuleNumber, address: str) -> List[str]:
        """Get command path for source rule translation address."""
        return ["nat", "source", "rule", str(rule_number), "translation", "address", address]

    def get_source_rule_translation_address_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for source rule translation address (for deletion)."""
        return ["nat", "source", "rule", str(rule_number), "translation", "address"]

    def get_source_rule_translation_port(self, rule_number: RuleNumber, port: str) -> List[str]:
        """Get command path for source rule translation port."""
        return ["nat", "source", "rule", str(rule_number), "translation", "port", port]

    def get_source_rule_translation_port_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for source rule translation port (for deletion)."""
        return ["nat", "source", "rule", str(rule_number), "translation", "port"]

    def get_source_rule_translation_options_address_mapping(self, rule_number: RuleNumber, value: str) -> List[str]:
        """Get command path for source rule translation options address-mapping."""
        return ["nat", "source", "rule", str(rule_number), "translation", "options", "address-mapping", value]

    def get_source_rule_translation_options_address_mapping_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for source rule translation options address-mapping (for deletion)."""
        return ["nat", "source", "rule", str(rule_number), "translation", "options", "address-mapping"]

    def get_source_rule_translation_options_port_mapping(self, rule_number: RuleNumber, value: str) -> List[str]:
        """Get command path for source rule translation options port-mapping."""
        return ["nat", "source", "rule", str(rule_number), "translation", "options", "port-mapping", value]

    def get_source_rule_translation_options_port_mapping_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for source rule translation options port-mapping (for deletion)."""
        return ["nat", "source", "rule", str(rule_number), "translation", "options", "port-mapping"]

    def get_source_rule_load_balance_backend_weight(self, rule_number: RuleNumber, backend: str, weight: str) -> List[str]:
        """Get command path for source rule load-balance backend weight."""
        return ["nat", "source", "rule", str(rule_number), "load-balance", "backend", backend, "weight", weight]

    def get_source_rule_load_balance_backend_weight_path(self, rule_number: RuleNumber, backend: str) -> List[str]:
        """Get command path for source rule load-balance backend weight (for deletion)."""
        return ["nat", "source", "rule", str(rule_number), "load-balance", "backend", backend, "weight"]

    # ==================== Destination NAT Commands ====================

    def get_destination_rule(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for destination NAT rule."""
        return ["nat", "destination", "rule", str(rule_number)]

    def get_destination_rule_packet_type(self, rule_number: RuleNumber, packet_type: str) -> List[str]:
        """Get command path for destination rule packet-type."""
        return ["nat", "destination", "rule", str(rule_number), "packet-type", packet_type]

    def get_destination_rule_packet_type_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for destination rule packet-type (for deletion)."""
        return ["nat", "destination", "rule", str(rule_number), "packet-type"]

    def get_destination_rule_description(self, rule_number: RuleNumber, description: str) -> List[str]:
        """Get command path for destination rule description."""
        return ["nat", "destination", "rule", str(rule_number), "description", description]

    def get_destination_rule_description_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for destination rule description (for deletion)."""
        return ["nat", "destination", "rule", str(rule_number), "description"]

    def get_destination_rule_destination_address(self, rule_number: RuleNumber, address: str) -> List[str]:
        """Get command path for destination rule destination address."""
        return ["nat", "destination", "rule", str(rule_number), "destination", "address", address]

    def get_destination_rule_destination_address_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for destination rule destination address (for deletion)."""
        return ["nat", "destination", "rule", str(rule_number), "destination", "address"]

    def get_destination_rule_destination_group(self, rule_number: RuleNumber, group_type: str, group_name: str) -> List[str]:
        """Get command path for destination rule destination group."""
        return ["nat", "destination", "rule", str(rule_number), "destination", "group", group_type, group_name]

    def get_destination_rule_destination_group_path(self, rule_number: RuleNumber, group_type: str) -> List[str]:
        """Get command path for destination rule destination group (for deletion)."""
        return ["nat", "destination", "rule", str(rule_number), "destination", "group", group_type]

    def get_destination_rule_destination_port(self, rule_number: RuleNumber, port: str) -> List[str]:
        """Get command path for destination rule destination port."""
        return ["nat", "destination", "rule", str(rule_number), "destination", "port", port]

    def get_destination_rule_destination_port_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for destination rule destination port (for deletion)."""
        return ["nat", "destination", "rule", str(rule_number), "destination", "port"]

    def get_destination_rule_disable(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for destination rule disable."""
        return ["nat", "destination", "rule", str(rule_number), "disable"]

    def get_destination_rule_exclude(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for destination rule exclude."""
        return ["nat", "destination", "rule", str(rule_number), "exclude"]

    def get_destination_rule_load_balance_hash(self, rule_number: RuleNumber, hash_type: str) -> List[str]:
        """Get command path for destination rule load-balance hash."""
        return ["nat", "destination", "rule", str(rule_number), "load-balance", "hash", hash_type]

    def get_destination_rule_load_balance_hash_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for destination rule load-balance hash (for deletion)."""
        return ["nat", "destination", "rule", str(rule_number), "load-balance", "hash"]

    def get_destination_rule_load_balance_backend(self, rule_number: RuleNumber, backend: str) -> List[str]:
        """Get command path for destination rule load-balance backend."""
        return ["nat", "destination", "rule", str(rule_number), "load-balance", "backend", backend]

    def get_destination_rule_load_balance_backend_path(self, rule_number: RuleNumber, backend: str) -> List[str]:
        """Get command path for destination rule load-balance backend (for deletion)."""
        return ["nat", "destination", "rule", str(rule_number), "load-balance", "backend", backend]

    def get_destination_rule_log(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for destination rule log."""
        return ["nat", "destination", "rule", str(rule_number), "log"]

    def get_destination_rule_inbound_interface(self, rule_number: RuleNumber) -> List[str]:
        """Destination rule inbound-interface node; deleting it clears ``name`` or ``group``."""
        return ["nat", "destination", "rule", str(rule_number), "inbound-interface"]

    def get_destination_rule_inbound_interface_name(self, rule_number: RuleNumber, interface: str) -> List[str]:
        """Get command path for destination rule inbound-interface name."""
        return ["nat", "destination", "rule", str(rule_number), "inbound-interface", "name", interface_names("inbound-interface name", interface)]

    def get_destination_rule_inbound_interface_name_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for destination rule inbound-interface name (for deletion)."""
        return ["nat", "destination", "rule", str(rule_number), "inbound-interface", "name"]

    def get_destination_rule_inbound_interface_group(self, rule_number: RuleNumber, group: str) -> List[str]:
        """Get command path for destination rule inbound-interface group."""
        return ["nat", "destination", "rule", str(rule_number), "inbound-interface", "group", group]

    def get_destination_rule_inbound_interface_group_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for destination rule inbound-interface group (for deletion)."""
        return ["nat", "destination", "rule", str(rule_number), "inbound-interface", "group"]

    def get_destination_rule_protocol(self, rule_number: RuleNumber, protocol: str) -> List[str]:
        """Get command path for destination rule protocol."""
        return ["nat", "destination", "rule", str(rule_number), "protocol", protocol]

    def get_destination_rule_protocol_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for destination rule protocol (for deletion)."""
        return ["nat", "destination", "rule", str(rule_number), "protocol"]

    def get_destination_rule_source_address(self, rule_number: RuleNumber, address: str) -> List[str]:
        """Get command path for destination rule source address."""
        return ["nat", "destination", "rule", str(rule_number), "source", "address", address]

    def get_destination_rule_source_address_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for destination rule source address (for deletion)."""
        return ["nat", "destination", "rule", str(rule_number), "source", "address"]

    def get_destination_rule_source_group(self, rule_number: RuleNumber, group_type: str, group_name: str) -> List[str]:
        """Get command path for destination rule source group."""
        return ["nat", "destination", "rule", str(rule_number), "source", "group", group_type, group_name]

    def get_destination_rule_source_group_path(self, rule_number: RuleNumber, group_type: str) -> List[str]:
        """Get command path for destination rule source group (for deletion)."""
        return ["nat", "destination", "rule", str(rule_number), "source", "group", group_type]

    def get_destination_rule_source_port(self, rule_number: RuleNumber, port: str) -> List[str]:
        """Get command path for destination rule source port."""
        return ["nat", "destination", "rule", str(rule_number), "source", "port", port]

    def get_destination_rule_source_port_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for destination rule source port (for deletion)."""
        return ["nat", "destination", "rule", str(rule_number), "source", "port"]

    def get_destination_rule_translation_address(self, rule_number: RuleNumber, address: str) -> List[str]:
        """Get command path for destination rule translation address."""
        return ["nat", "destination", "rule", str(rule_number), "translation", "address", address]

    def get_destination_rule_translation_address_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for destination rule translation address (for deletion)."""
        return ["nat", "destination", "rule", str(rule_number), "translation", "address"]

    def get_destination_rule_translation_port(self, rule_number: RuleNumber, port: str) -> List[str]:
        """Get command path for destination rule translation port."""
        return ["nat", "destination", "rule", str(rule_number), "translation", "port", port]

    def get_destination_rule_translation_port_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for destination rule translation port (for deletion)."""
        return ["nat", "destination", "rule", str(rule_number), "translation", "port"]

    def get_destination_rule_translation_options_address_mapping(self, rule_number: RuleNumber, value: str) -> List[str]:
        """Get command path for destination rule translation options address-mapping."""
        return ["nat", "destination", "rule", str(rule_number), "translation", "options", "address-mapping", value]

    def get_destination_rule_translation_options_address_mapping_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for destination rule translation options address-mapping (for deletion)."""
        return ["nat", "destination", "rule", str(rule_number), "translation", "options", "address-mapping"]

    def get_destination_rule_translation_options_port_mapping(self, rule_number: RuleNumber, value: str) -> List[str]:
        """Get command path for destination rule translation options port-mapping."""
        return ["nat", "destination", "rule", str(rule_number), "translation", "options", "port-mapping", value]

    def get_destination_rule_translation_options_port_mapping_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for destination rule translation options port-mapping (for deletion)."""
        return ["nat", "destination", "rule", str(rule_number), "translation", "options", "port-mapping"]

    def get_destination_rule_translation_redirect(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for the destination rule translation redirect node (a redirect to the router itself)."""
        return ["nat", "destination", "rule", str(rule_number), "translation", "redirect"]

    def get_destination_rule_translation_redirect_port(self, rule_number: RuleNumber, port: str) -> List[str]:
        """Get command path for destination rule translation redirect port."""
        return ["nat", "destination", "rule", str(rule_number), "translation", "redirect", "port", port]

    def get_destination_rule_translation_redirect_port_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for destination rule translation redirect port (for deletion)."""
        return ["nat", "destination", "rule", str(rule_number), "translation", "redirect", "port"]

    def get_destination_rule_load_balance_backend_weight(self, rule_number: RuleNumber, backend: str, weight: str) -> List[str]:
        """Get command path for destination rule load-balance backend weight."""
        return ["nat", "destination", "rule", str(rule_number), "load-balance", "backend", backend, "weight", weight]

    def get_destination_rule_load_balance_backend_weight_path(self, rule_number: RuleNumber, backend: str) -> List[str]:
        """Get command path for destination rule load-balance backend weight (for deletion)."""
        return ["nat", "destination", "rule", str(rule_number), "load-balance", "backend", backend, "weight"]

    # ==================== Static NAT Commands ====================

    def get_static_rule(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for static NAT rule."""
        return ["nat", "static", "rule", str(rule_number)]

    def get_static_rule_description(self, rule_number: RuleNumber, description: str) -> List[str]:
        """Get command path for static rule description."""
        return ["nat", "static", "rule", str(rule_number), "description", description]

    def get_static_rule_description_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for static rule description (for deletion)."""
        return ["nat", "static", "rule", str(rule_number), "description"]

    def get_static_rule_destination_address(self, rule_number: RuleNumber, address: str) -> List[str]:
        """Get command path for static rule destination address."""
        return ["nat", "static", "rule", str(rule_number), "destination", "address", address]

    def get_static_rule_destination_address_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for static rule destination address (for deletion)."""
        return ["nat", "static", "rule", str(rule_number), "destination", "address"]

    def get_static_rule_inbound_interface(self, rule_number: RuleNumber, interface: str) -> List[str]:
        """Get command path for static rule inbound-interface."""
        return ["nat", "static", "rule", str(rule_number), "inbound-interface", interface_name("inbound-interface", interface)]

    def get_static_rule_inbound_interface_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for static rule inbound-interface (for deletion)."""
        return ["nat", "static", "rule", str(rule_number), "inbound-interface"]

    def get_static_rule_log(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for static rule log."""
        return ["nat", "static", "rule", str(rule_number), "log"]

    def get_static_rule_translation(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for the static rule translation node."""
        return ["nat", "static", "rule", str(rule_number), "translation"]

    def get_static_rule_translation_address(self, rule_number: RuleNumber, address: str) -> List[str]:
        """Get command path for static rule translation address."""
        return ["nat", "static", "rule", str(rule_number), "translation", "address", address]

    def get_static_rule_translation_address_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for static rule translation address (for deletion)."""
        return ["nat", "static", "rule", str(rule_number), "translation", "address"]
