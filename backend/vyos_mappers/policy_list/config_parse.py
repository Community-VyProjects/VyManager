"""Read-model for the policy list families (as-path and community lists).

Mappers own VyOS tree shape. Routers call parse_config and do not rebuild
the tree.
"""

from typing import Any, Dict, Optional

from .policy_list import KIND_SPEC, PolicyListMapper


def _dict(value: Any) -> Dict[str, Any]:
    return value if isinstance(value, dict) else {}


def parse_config(mapper: PolicyListMapper, full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Return ``{<lists_field>: [...], "total": n}`` for the mapper's kind."""
    lists_field = KIND_SPEC[mapper.kind]["lists_field"]
    raw = _dict(_dict(_dict(full_config).get("policy")).get(mapper.kind))
    lists = []
    for name, list_data in raw.items():
        list_data = _dict(list_data)
        rules = []
        for rule_number, rule_data in _dict(list_data.get("rule")).items():
            if not str(rule_number).isdigit():
                continue
            rule_data = _dict(rule_data)
            rules.append(
                {
                    "rule_number": int(rule_number),
                    "description": rule_data.get("description"),
                    "action": rule_data.get("action"),
                    "regex": rule_data.get("regex"),
                }
            )
        lists.append(
            {
                "name": name,
                "description": list_data.get("description"),
                "rules": sorted(rules, key=lambda rule: rule["rule_number"]),
            }
        )
    return {lists_field: lists, "total": len(lists)}


def rule_trees(mapper: PolicyListMapper, full_config: Dict[str, Any], name: str) -> Optional[Dict[int, Any]]:
    """Raw rule subtrees of one list keyed by rule number, or None when the list is absent."""
    lists = _dict(_dict(_dict(full_config).get("policy")).get(mapper.kind))
    if name not in lists:
        return None
    rules = _dict(_dict(lists[name]).get("rule"))
    return {int(number): tree for number, tree in rules.items() if str(number).isdigit()}
