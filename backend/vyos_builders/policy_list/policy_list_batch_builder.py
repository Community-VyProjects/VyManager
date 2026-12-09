"""Policy list batch builder parameterized by list family (as-path and community lists)."""

from typing import Any, Dict, Self, cast

from vyos_builders.base import BatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.policy_list import KIND_SPEC, POLICY_LIST_KINDS, PolicyListMapper


class PolicyListBatchBuilder(BatchBuilder):
    """Batch builder for the policy list families.

    Each family subclass sets ``kind`` and names its list ops after the family.
    """

    kind: str = ""

    def __init__(self, version: str):
        if self.kind not in POLICY_LIST_KINDS:
            raise ValueError(f"unsupported policy list kind: {self.kind}")
        super().__init__(version)
        self.ident = KIND_SPEC[self.kind]["ident"]
        self.mapper = cast(PolicyListMapper, CommandMapperRegistry.get_mapper(self.ident, version))

    def _set_list(self, name: str) -> Self:
        return self.add_set(self.mapper.get_list(name))

    def _delete_list(self, name: str) -> Self:
        return self.add_delete(self.mapper.get_list_path(name))

    def _set_list_description(self, name: str, description: str) -> Self:
        return self.add_set(self.mapper.get_list_description(name, description))

    def _delete_list_description(self, name: str) -> Self:
        return self.add_delete(self.mapper.get_list_description_path(name))

    def set_rule(self, name: str, rule: str) -> Self:
        """Create a rule."""
        return self.add_set(self.mapper.get_rule(name, rule))

    def delete_rule(self, name: str, rule: str) -> Self:
        """Delete a rule."""
        return self.add_delete(self.mapper.get_rule_path(name, rule))

    def set_rule_action(self, name: str, rule: str, action: str) -> Self:
        """Set the rule action (permit or deny)."""
        return self.add_set(self.mapper.get_rule_action(name, rule, action))

    def set_rule_description(self, name: str, rule: str, description: str) -> Self:
        """Set the rule description."""
        return self.add_set(self.mapper.get_rule_description(name, rule, description))

    def delete_rule_description(self, name: str, rule: str) -> Self:
        """Delete the rule description."""
        return self.add_delete(self.mapper.get_rule_description_path(name, rule))

    def set_rule_regex(self, name: str, rule: str, regex: str) -> Self:
        """Set the rule regex."""
        return self.add_set(self.mapper.get_rule_regex(name, rule, regex))

    def delete_rule_regex(self, name: str, rule: str) -> Self:
        """Delete the rule regex."""
        return self.add_delete(self.mapper.get_rule_regex_path(name, rule))

    def get_capabilities(self) -> Dict[str, Any]:
        return {
            "version": self.version,
            "features": {
                "basic": {
                    "supported": True,
                    "description": f"Basic {self.kind} configuration",
                },
                "rules": {
                    "supported": True,
                    "description": "Rule-based filtering with permit/deny actions",
                },
                "actions": {
                    "supported": True,
                    "description": "Permit and deny actions for rules",
                },
            },
            "version_notes": {
                "identical_versions": "Commands are identical between VyOS 1.4 and 1.5",
            },
        }
