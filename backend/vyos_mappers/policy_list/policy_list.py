"""Policy list mapper parameterized by list family (as-path and community lists)."""

from typing import Any, Dict, List, Optional, Tuple

from ..base import BaseFeatureMapper

POLICY_LIST_KINDS: Tuple[str, ...] = (
    "as-path-list",
    "community-list",
    "extcommunity-list",
    "large-community-list",
)

KIND_SPEC = {
    "as-path-list": {
        "ident": "as_path_list",
        "lists_field": "as_path_lists",
        "label": "AS path list",
    },
    "community-list": {
        "ident": "community_list",
        "lists_field": "community_lists",
        "label": "community list",
    },
    "extcommunity-list": {
        "ident": "extcommunity_list",
        "lists_field": "extcommunity_lists",
        "label": "extcommunity list",
    },
    "large-community-list": {
        "ident": "large_community_list",
        "lists_field": "large_community_lists",
        "label": "large community list",
    },
}


# Lab ``allowed:`` of a rule's ``action`` (every family, both versions).
RULE_ACTIONS: Tuple[str, ...] = ("permit", "deny")

# Lab syntax bounds (the same for every family, on 1.4 and 1.5).
RANGES: Dict[str, Dict[str, int]] = {"rule": {"min": 1, "max": 65535}}


class PolicyListMapper(BaseFeatureMapper):
    """Mapper for the policy list families (the command tree is the same on 1.4 and 1.5).

    Each family subclass sets ``kind`` to its ``policy`` node.
    """

    kind: str = ""
    # Lab tag regex of the list name; None where the lab node has no validator.
    name_pattern: Optional[str] = None

    def rule_action_values(self) -> Tuple[str, ...]:
        return RULE_ACTIONS

    def regex_format(self) -> Optional[Dict[str, Any]]:
        """What the lab validator of a rule ``regex`` takes; None where the leaf has none."""
        return None

    def __init__(self, version: str):
        if self.kind not in POLICY_LIST_KINDS:
            raise ValueError(f"unsupported policy list kind: {self.kind}")
        super().__init__(version)

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_policy_list_config

        return parse_policy_list_config(self, full_config)

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    def rule_trees(self, full_config: Dict[str, Any], name: str) -> Optional[Dict[int, Any]]:
        """Raw rule subtrees of one list (reorder), or None when the list is absent."""
        from .config_parse import rule_trees

        return rule_trees(self, full_config, name)

    def rule_tree_paths(self, name: str, rule: str, tree: Any) -> List[List[str]]:
        """Set paths that recreate a rule from its config subtree (reorder).

        Every rule leaf is a single value, so one path per leaf.
        """
        base = self.get_rule_path(name, rule)
        node = tree if isinstance(tree, dict) else {}
        paths = [base]
        for leaf, value in node.items():
            if isinstance(value, (str, int)) and not isinstance(value, bool):
                paths.append(base + [str(leaf), str(value)])
        return paths

    def _path(self, *parts: str) -> List[str]:
        return ["policy", self.kind, *parts]

    def get_list(self, name: str) -> List[str]:
        return self._path(name)

    def get_list_path(self, name: str) -> List[str]:
        return self._path(name)

    def get_list_description(self, name: str, description: str) -> List[str]:
        return self._path(name, "description", description)

    def get_list_description_path(self, name: str) -> List[str]:
        return self._path(name, "description")

    def get_rule(self, name: str, rule: str) -> List[str]:
        return self._path(name, "rule", rule)

    def get_rule_path(self, name: str, rule: str) -> List[str]:
        return self._path(name, "rule", rule)

    def get_rule_action(self, name: str, rule: str, action: str) -> List[str]:
        return self._path(name, "rule", rule, "action", action)

    def get_rule_description(self, name: str, rule: str, description: str) -> List[str]:
        return self._path(name, "rule", rule, "description", description)

    def get_rule_description_path(self, name: str, rule: str) -> List[str]:
        return self._path(name, "rule", rule, "description")

    def get_rule_regex(self, name: str, rule: str, regex: str) -> List[str]:
        return self._path(name, "rule", rule, "regex", regex)

    def get_rule_regex_path(self, name: str, rule: str) -> List[str]:
        return self._path(name, "rule", rule, "regex")
