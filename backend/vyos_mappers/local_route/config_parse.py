"""Read-model for local-route config.

Mappers own VyOS tree shape. The router returns this dict unchanged.
``source address`` and ``destination address`` are ``multi:`` leaves on both
labs, so each is a list.
"""

from typing import Any, Dict, List, Optional

from .local_route import FAMILIES


def _dict(value: Any) -> Dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _str(value: Any) -> Optional[str]:
    if isinstance(value, (str, int)) and not isinstance(value, bool):
        return str(value)
    return None


def _list(value: Any) -> List[str]:
    """A multi leaf: a string for one value, a list for more."""
    values = value if isinstance(value, list) else [value]
    return [text for text in map(_str, values) if text is not None]


def _parse_rule(rule_number: int, raw: Any) -> Dict[str, Any]:
    rule = _dict(raw)
    source = _dict(rule.get("source"))
    destination = _dict(rule.get("destination"))
    target = _dict(rule.get("set"))
    return {
        "rule_number": rule_number,
        "source_addresses": _list(source.get("address")),
        "destination_addresses": _list(destination.get("address")),
        "inbound_interface": _str(rule.get("inbound-interface")),
        "fwmark": _str(rule.get("fwmark")),
        "protocol": _str(rule.get("protocol")),
        "source_port": _str(source.get("port")),
        "destination_port": _str(destination.get("port")),
        "table": _str(target.get("table")),
        "vrf": _str(target.get("vrf")),
    }


def rule_trees(full_config: Dict[str, Any], node: str) -> Dict[int, Any]:
    """Raw rule subtrees of one family keyed by number."""
    rules = _dict(_dict(_dict(_dict(full_config).get("policy")).get(node)).get("rule"))
    return {int(number): tree for number, tree in rules.items() if str(number).isdigit()}


def parse_config(_mapper: Any, full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Parse ``policy local-route`` and ``policy local-route6`` into the shape the client reads."""
    parsed = {
        rule_type: [_parse_rule(number, tree) for number, tree in sorted(rule_trees(full_config, node).items())]
        for rule_type, node in FAMILIES.items()
    }
    return {
        "ipv4_rules": parsed["ipv4"],
        "ipv6_rules": parsed["ipv6"],
        "total_ipv4": len(parsed["ipv4"]),
        "total_ipv6": len(parsed["ipv6"]),
    }
