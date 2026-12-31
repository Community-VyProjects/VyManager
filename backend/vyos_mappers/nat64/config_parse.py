"""Parse ``nat64 source rule`` entries from the VyOS config tree."""

from typing import TYPE_CHECKING, Any, Dict, List, Optional

from vyos_mappers.rule_tree import numbered_trees

if TYPE_CHECKING:
    from .nat64 import NAT64Mapper


def _parse_protocol(protocol_config: Any) -> Optional[Dict[str, bool]]:
    if not isinstance(protocol_config, dict) or not protocol_config:
        return None
    return {
        "tcp": "tcp" in protocol_config,
        "udp": "udp" in protocol_config,
        "icmp": "icmp" in protocol_config,
    }


def _parse_pools(pools_config: Any) -> List[Dict[str, Any]]:
    pools = []
    for pool_number, pool_data in numbered_trees(pools_config).items():
        pool_data = pool_data or {}
        pools.append({
            "pool_number": pool_number,
            "address": pool_data.get("address"),
            "description": pool_data.get("description"),
            "disable": "disable" in pool_data,
            "port": pool_data.get("port"),
            "protocol": _parse_protocol(pool_data.get("protocol")),
        })
    return pools


def rule_trees(full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Raw source rule subtrees keyed by stored number."""
    source = ((full_config or {}).get("nat64") or {}).get("source") or {}
    return numbered_trees(source.get("rule"))


def parse_config(_mapper: "NAT64Mapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Return ``{"source_rules": [...], "total": n}``, the shape the client type declares."""
    source_rules = []
    for rule_number, rule_data in rule_trees(full_config).items():
        rule_data = rule_data or {}
        source_rules.append({
            "rule_number": rule_number,
            "description": rule_data.get("description"),
            "disable": "disable" in rule_data,
            "match_mark": (rule_data.get("match") or {}).get("mark"),
            "source_prefix": (rule_data.get("source") or {}).get("prefix"),
            "translation_pools": _parse_pools((rule_data.get("translation") or {}).get("pool")),
        })

    return {"source_rules": source_rules, "total": len(source_rules)}
