"""Policy list batch builder parameterized by list family (as-path and community lists).

A list name outside the family's lab tag regex, a rule number outside the lab
range, an action outside the lab values, a description over 255 bytes, a rule
regex the family's lab validator rejects, or a quote character in any of them
raises ValueError before the op is queued.
"""

import re
from typing import Any, Dict, Self, cast

from vyos_builders.base import BatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.policy_list import KIND_SPEC, POLICY_LIST_KINDS, PolicyListMapper

# Lab syntax bounds (the same for every family, on 1.4 and 1.5).
RANGES: Dict[str, Dict[str, int]] = {"rule": {"min": 1, "max": 65535}}
# The lab regex `.{0,255}` counts bytes: 85 three-byte characters pass, 86 do not.
DESCRIPTION_MAX_LENGTH = 255

# ASCII: a Unicode digit is not a number the lab takes.
_DECIMAL = re.compile(r"\d{1,6}", re.ASCII)


def _unquoted(label: str, value: str) -> str:
    # Both labs refuse a single or double quote in any value at set.
    if "'" in value or '"' in value:
        raise ValueError(f"{label} must not contain a quote character")
    return value


def _description(value: str) -> str:
    # `.` takes no line break.
    if len(value.encode("utf-8")) > DESCRIPTION_MAX_LENGTH or "\n" in value or "\r" in value:
        raise ValueError(f"description must be one line of at most {DESCRIPTION_MAX_LENGTH} bytes")
    return _unquoted("description", value)


class PolicyListBatchBuilder(BatchBuilder):
    """Batch builder for the policy list families.

    Each family subclass sets ``kind`` and names its list ops after the family.
    """

    kind: str = ""
    # Not a batch op: reorder calls it with a raw config subtree.
    _INTERNAL_BUILDER_METHODS = frozenset({"restore_rule"})

    def __init__(self, version: str):
        if self.kind not in POLICY_LIST_KINDS:
            raise ValueError(f"unsupported policy list kind: {self.kind}")
        super().__init__(version)
        self.ident = KIND_SPEC[self.kind]["ident"]
        self.mapper = cast(PolicyListMapper, CommandMapperRegistry.get_mapper(self.ident, version))

    def _name(self, name: str) -> str:
        pattern = self.mapper.name_pattern
        if pattern is not None and not re.fullmatch(pattern, name, re.ASCII):
            raise ValueError(f"{self.kind} name may only contain letters, digits, hyphen and underscore")
        return _unquoted(f"{self.kind} name", name)

    def _rule(self, rule: str) -> str:
        bounds = RANGES["rule"]
        if not _DECIMAL.fullmatch(rule) or not bounds["min"] <= int(rule) <= bounds["max"]:
            raise ValueError(f"rule must be a number from {bounds['min']} to {bounds['max']}")
        return rule

    def _regex(self, value: str) -> str:
        fmt = self.mapper.regex_format()
        if fmt is None:
            return _unquoted("regex", value)
        parts = len(value.split(":"))
        too_many = fmt["max_parts"] is not None and parts > fmt["max_parts"]
        if parts < fmt["min_parts"] or too_many or not set(value) <= set(fmt["characters"]):
            raise ValueError(f"regex is not a {self.kind} pattern")
        if fmt["compiles"]:
            try:
                re.compile(value)
            except re.error:
                raise ValueError(f"regex is not a {self.kind} pattern") from None
        return value

    def _set_list(self, name: str) -> Self:
        return self.add_set(self.mapper.get_list(self._name(name)))

    def _delete_list(self, name: str) -> Self:
        return self.add_delete(self.mapper.get_list_path(self._name(name)))

    def _set_list_description(self, name: str, description: str) -> Self:
        return self.add_set(self.mapper.get_list_description(self._name(name), _description(description)))

    def _delete_list_description(self, name: str) -> Self:
        return self.add_delete(self.mapper.get_list_description_path(self._name(name)))

    def set_rule(self, name: str, rule: str) -> Self:
        """Create a rule."""
        return self.add_set(self.mapper.get_rule(self._name(name), self._rule(rule)))

    def delete_rule(self, name: str, rule: str) -> Self:
        """Delete a rule."""
        return self.add_delete(self.mapper.get_rule_path(self._name(name), self._rule(rule)))

    def restore_rule(self, name: str, rule: str, tree: Any) -> Self:
        """Recreate a rule under a new number from its config subtree (reorder)."""
        for path in self.mapper.rule_tree_paths(self._name(name), self._rule(rule), tree):
            self.add_set(path)
        return self

    # Rule leaves. The lab verify requires action and regex on every rule, so
    # an edit replaces them with a set; the regex delete commits only together
    # with the rule's own delete.

    def set_rule_action(self, name: str, rule: str, action: str) -> Self:
        """Set the rule action (permit or deny)."""
        actions = self.mapper.rule_action_values()
        if action not in actions:
            raise ValueError(f"action must be one of: {', '.join(actions)}")
        return self.add_set(self.mapper.get_rule_action(self._name(name), self._rule(rule), action))

    def set_rule_description(self, name: str, rule: str, description: str) -> Self:
        """Set the rule description."""
        return self.add_set(
            self.mapper.get_rule_description(self._name(name), self._rule(rule), _description(description))
        )

    def delete_rule_description(self, name: str, rule: str) -> Self:
        """Delete the rule description."""
        return self.add_delete(self.mapper.get_rule_description_path(self._name(name), self._rule(rule)))

    def set_rule_regex(self, name: str, rule: str, regex: str) -> Self:
        """Set the rule regex."""
        return self.add_set(self.mapper.get_rule_regex(self._name(name), self._rule(rule), self._regex(regex)))

    def delete_rule_regex(self, name: str, rule: str) -> Self:
        """Delete the rule regex."""
        return self.add_delete(self.mapper.get_rule_regex_path(self._name(name), self._rule(rule)))

    def get_capabilities(self) -> Dict[str, Any]:
        return {
            "version": self.version,
            "values": {"rule_actions": list(self.mapper.rule_action_values())},
            "ranges": RANGES,
            "description_max_length": DESCRIPTION_MAX_LENGTH,
            "name_pattern": self.mapper.name_pattern,
            "regex_format": self.mapper.regex_format(),
        }
