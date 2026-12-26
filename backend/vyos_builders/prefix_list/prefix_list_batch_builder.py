"""Prefix List Batch Builder.

Provides all batch operations for ``policy prefix-list`` (list type ipv4) and
``policy prefix-list6`` (list type ipv6). The templates are the same on VyOS
1.4 and 1.5. A list name outside the lab regex, a rule number, ge or le
outside the lab range, a prefix the lab validator rejects (host bits set,
zone index, a dotted IPv4 tail in an IPv6 prefix), an action outside the lab values, a description over 255
bytes, or a quote character in a description raises ValueError before the op is queued.
"""

from typing import Any, Dict, cast

from vyos_builders.base import BatchBuilder
from vyos_builders.value_checks import DESCRIPTION_MAX_LENGTH, choice, padded_number, prefix, prefix_list_name
from vyos_builders.value_checks import description as _description
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.prefix_list.prefix_list import PrefixListMapper

# Lab syntax bounds (the same on 1.4 and 1.5).
RANGES: Dict[str, Dict[str, int]] = {
    "rule": {"min": 1, "max": 65535},
    # ge / le of a prefix-list (ipv4) and a prefix-list6 (ipv6) rule.
    "prefix_length_ipv4": {"min": 0, "max": 32},
    "prefix_length_ipv6": {"min": 0, "max": 128},
}


def _ranged_number(key: str, label: str, value: str) -> str:
    return padded_number(label, value, RANGES[key])


def _length_key(list_type: str) -> str:
    return "prefix_length_ipv6" if list_type == "ipv6" else "prefix_length_ipv4"


class PrefixListBatchBuilder(BatchBuilder):
    """Complete batch builder for prefix-list operations."""

    # Not a batch op: reorder calls it with a raw config subtree.
    _INTERNAL_BUILDER_METHODS = frozenset({"restore_rule"})

    def __init__(self, version: str):
        super().__init__(version)
        self.mapper_key = "prefix_list"
        self.mappers = {self.mapper_key: CommandMapperRegistry.get_mapper(self.mapper_key, version)}

    def _mapper(self) -> PrefixListMapper:
        return cast(PrefixListMapper, self.mappers[self.mapper_key])

    def _list(self, list_type: str, name: str) -> PrefixListMapper:
        mapper = self._mapper()
        mapper.get_prefix_list_path(list_type, name)
        prefix_list_name("prefix-list name", name)
        return mapper

    def _rule(self, list_type: str, name: str, rule: str) -> PrefixListMapper:
        mapper = self._list(list_type, name)
        _ranged_number("rule", "rule", rule)
        return mapper

    # ========================================================================
    # List
    # ========================================================================

    def create_prefix_list(self, list_type: str, name: str) -> "PrefixListBatchBuilder":
        return self.add_set(self._list(list_type, name).get_prefix_list_path(list_type, name))

    def delete_prefix_list(self, list_type: str, name: str) -> "PrefixListBatchBuilder":
        return self.add_delete(self._list(list_type, name).get_prefix_list_path(list_type, name))

    def set_prefix_list_description(self, list_type: str, name: str, value: str) -> "PrefixListBatchBuilder":
        mapper = self._list(list_type, name)
        return self.add_set(mapper.get_prefix_list_description(list_type, name, _description(value)))

    def delete_prefix_list_description(self, list_type: str, name: str) -> "PrefixListBatchBuilder":
        return self.add_delete(self._list(list_type, name).get_prefix_list_description_path(list_type, name))

    # ========================================================================
    # Rule
    # ========================================================================

    def create_rule(self, list_type: str, name: str, rule: str) -> "PrefixListBatchBuilder":
        return self.add_set(self._rule(list_type, name, rule).get_rule_path(list_type, name, rule))

    def delete_rule(self, list_type: str, name: str, rule: str) -> "PrefixListBatchBuilder":
        return self.add_delete(self._rule(list_type, name, rule).get_rule_path(list_type, name, rule))

    def restore_rule(self, list_type: str, name: str, rule: str, tree: Any) -> "PrefixListBatchBuilder":
        """Recreate a rule under a new number from its config subtree (reorder)."""
        for path in self._rule(list_type, name, rule).rule_tree_paths(list_type, name, rule, tree):
            self.add_set(path)
        return self

    # Rule leaves. action and prefix are required by the lab verify, so they
    # have no delete op: an edit replaces them with a set.

    def set_rule_action(self, list_type: str, name: str, rule: str, value: str) -> "PrefixListBatchBuilder":
        mapper = self._rule(list_type, name, rule)
        value = choice("action", value, mapper.rule_action_values())
        return self.add_set(mapper.get_rule_action(list_type, name, rule, value))

    def set_rule_description(self, list_type: str, name: str, rule: str, value: str) -> "PrefixListBatchBuilder":
        mapper = self._rule(list_type, name, rule)
        return self.add_set(mapper.get_rule_description(list_type, name, rule, _description(value)))

    def delete_rule_description(self, list_type: str, name: str, rule: str) -> "PrefixListBatchBuilder":
        return self.add_delete(self._rule(list_type, name, rule).get_rule_description_path(list_type, name, rule))

    def set_rule_prefix(self, list_type: str, name: str, rule: str, value: str) -> "PrefixListBatchBuilder":
        mapper = self._rule(list_type, name, rule)
        return self.add_set(mapper.get_rule_prefix(list_type, name, rule, prefix("prefix", value, "ipv6" if list_type == "ipv6" else "ipv4")))

    def set_rule_ge(self, list_type: str, name: str, rule: str, value: str) -> "PrefixListBatchBuilder":
        mapper = self._rule(list_type, name, rule)
        return self.add_set(mapper.get_rule_ge(list_type, name, rule, _ranged_number(_length_key(list_type), "ge", value)))

    def delete_rule_ge(self, list_type: str, name: str, rule: str) -> "PrefixListBatchBuilder":
        return self.add_delete(self._rule(list_type, name, rule).get_rule_ge_path(list_type, name, rule))

    def set_rule_le(self, list_type: str, name: str, rule: str, value: str) -> "PrefixListBatchBuilder":
        mapper = self._rule(list_type, name, rule)
        return self.add_set(mapper.get_rule_le(list_type, name, rule, _ranged_number(_length_key(list_type), "le", value)))

    def delete_rule_le(self, list_type: str, name: str, rule: str) -> "PrefixListBatchBuilder":
        return self.add_delete(self._rule(list_type, name, rule).get_rule_le_path(list_type, name, rule))

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        return {
            "version": self.version,
            "features": {
                "ipv4_prefix_lists": {"supported": True},
                "ipv6_prefix_lists": {"supported": True},
            },
            "values": {"rule_actions": list(self._mapper().rule_action_values())},
            "ranges": RANGES,
            "description_max_length": DESCRIPTION_MAX_LENGTH,
        }
