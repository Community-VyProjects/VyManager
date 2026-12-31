"""NAT mapper for VyOS 1.5 and rolling.

``nat cgnat`` and the source and destination rule ``fqdn`` matches exist only
here. Path methods do not re-check the node: the builder already called
``require_node``.
"""

from typing import Dict, List

from ...rule_tree import RuleNumber
from ..nat import NATMapper

# ``nat cgnat`` bounds from the lab validators.
RANGES_V1_5: Dict[str, Dict[str, int]] = {
    "cgnat_rule_number": {"min": 1, "max": 999999},
    # pool external <name> range <range> seq
    "cgnat_range_seq": {"min": 1, "max": 999999},
    # Ports per user, a count.
    "cgnat_per_user_limit_port": {"min": 1, "max": 65535},
}


class NATMapper_v1_5(NATMapper):
    """NAT mapper for VyOS 1.5 and rolling."""

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {**super().ranges(), **{key: dict(bounds) for key, bounds in RANGES_V1_5.items()}}

    # ==================== Rule FQDN matches ====================

    def get_source_rule_source_fqdn(self, rule_number: RuleNumber, fqdn: str) -> List[str]:
        """Get command path for source rule source FQDN."""
        return ["nat", "source", "rule", str(rule_number), "source", "fqdn", fqdn]

    def get_source_rule_source_fqdn_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for source rule source FQDN (for deletion)."""
        return ["nat", "source", "rule", str(rule_number), "source", "fqdn"]

    def get_source_rule_destination_fqdn(self, rule_number: RuleNumber, fqdn: str) -> List[str]:
        """Get command path for source rule destination FQDN."""
        return ["nat", "source", "rule", str(rule_number), "destination", "fqdn", fqdn]

    def get_source_rule_destination_fqdn_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for source rule destination FQDN (for deletion)."""
        return ["nat", "source", "rule", str(rule_number), "destination", "fqdn"]

    def get_destination_rule_source_fqdn(self, rule_number: RuleNumber, fqdn: str) -> List[str]:
        """Get command path for destination rule source FQDN."""
        return ["nat", "destination", "rule", str(rule_number), "source", "fqdn", fqdn]

    def get_destination_rule_source_fqdn_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for destination rule source FQDN (for deletion)."""
        return ["nat", "destination", "rule", str(rule_number), "source", "fqdn"]

    def get_destination_rule_destination_fqdn(self, rule_number: RuleNumber, fqdn: str) -> List[str]:
        """Get command path for destination rule destination FQDN."""
        return ["nat", "destination", "rule", str(rule_number), "destination", "fqdn", fqdn]

    def get_destination_rule_destination_fqdn_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for destination rule destination FQDN (for deletion)."""
        return ["nat", "destination", "rule", str(rule_number), "destination", "fqdn"]

    # ==================== CGNAT ====================

    def get_cgnat(self) -> List[str]:
        """Get command path for the whole CGNAT tree (for deletion)."""
        return ["nat", "cgnat"]

    def get_cgnat_log_allocation(self) -> List[str]:
        """Get command path for CGNAT log-allocation."""
        return ["nat", "cgnat", "log-allocation"]

    def get_cgnat_pool_external(self, pool_name: str) -> List[str]:
        """Get command path for CGNAT external pool."""
        return ["nat", "cgnat", "pool", "external", pool_name]

    def get_cgnat_pool_external_port_range(self, pool_name: str, port_range: str) -> List[str]:
        """Get command path for CGNAT external pool external-port-range."""
        return ["nat", "cgnat", "pool", "external", pool_name, "external-port-range", port_range]

    def get_cgnat_pool_external_port_range_path(self, pool_name: str) -> List[str]:
        """Get command path for CGNAT external pool external-port-range (for deletion)."""
        return ["nat", "cgnat", "pool", "external", pool_name, "external-port-range"]

    def get_cgnat_pool_external_per_user_limit_port(self, pool_name: str, port: str) -> List[str]:
        """Get command path for CGNAT external pool per-user-limit port."""
        return ["nat", "cgnat", "pool", "external", pool_name, "per-user-limit", "port", port]

    def get_cgnat_pool_external_per_user_limit_port_path(self, pool_name: str) -> List[str]:
        """Get command path for CGNAT external pool per-user-limit port (for deletion)."""
        return ["nat", "cgnat", "pool", "external", pool_name, "per-user-limit", "port"]

    def get_cgnat_pool_external_per_user_limit_path(self, pool_name: str) -> List[str]:
        """Get command path for CGNAT external pool per-user-limit (for deletion)."""
        return ["nat", "cgnat", "pool", "external", pool_name, "per-user-limit"]

    def get_cgnat_pool_external_range(self, pool_name: str, ip_range: str) -> List[str]:
        """Get command path for CGNAT external pool range."""
        return ["nat", "cgnat", "pool", "external", pool_name, "range", ip_range]

    def get_cgnat_pool_external_range_seq(self, pool_name: str, ip_range: str, seq: str) -> List[str]:
        """Get command path for CGNAT external pool range sequence."""
        return ["nat", "cgnat", "pool", "external", pool_name, "range", ip_range, "seq", seq]

    def get_cgnat_pool_external_range_seq_path(self, pool_name: str, ip_range: str) -> List[str]:
        """Get command path for CGNAT external pool range sequence (for deletion)."""
        return ["nat", "cgnat", "pool", "external", pool_name, "range", ip_range, "seq"]

    def get_cgnat_pool_internal(self, pool_name: str) -> List[str]:
        """Get command path for CGNAT internal pool."""
        return ["nat", "cgnat", "pool", "internal", pool_name]

    def get_cgnat_pool_internal_range(self, pool_name: str, ip_range: str) -> List[str]:
        """Get command path for CGNAT internal pool range."""
        return ["nat", "cgnat", "pool", "internal", pool_name, "range", ip_range]

    def get_cgnat_pool_internal_range_path(self, pool_name: str) -> List[str]:
        """Get command path for CGNAT internal pool range (for deletion)."""
        return ["nat", "cgnat", "pool", "internal", pool_name, "range"]

    def get_cgnat_rule(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for CGNAT rule."""
        return ["nat", "cgnat", "rule", str(rule_number)]

    def get_cgnat_rule_source_pool(self, rule_number: RuleNumber, pool_name: str) -> List[str]:
        """Get command path for CGNAT rule source pool."""
        return ["nat", "cgnat", "rule", str(rule_number), "source", "pool", pool_name]

    def get_cgnat_rule_source_pool_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for CGNAT rule source pool (for deletion)."""
        return ["nat", "cgnat", "rule", str(rule_number), "source", "pool"]

    def get_cgnat_rule_translation_pool(self, rule_number: RuleNumber, pool_name: str) -> List[str]:
        """Get command path for CGNAT rule translation pool."""
        return ["nat", "cgnat", "rule", str(rule_number), "translation", "pool", pool_name]

    def get_cgnat_rule_translation_pool_path(self, rule_number: RuleNumber) -> List[str]:
        """Get command path for CGNAT rule translation pool (for deletion)."""
        return ["nat", "cgnat", "rule", str(rule_number), "translation", "pool"]
