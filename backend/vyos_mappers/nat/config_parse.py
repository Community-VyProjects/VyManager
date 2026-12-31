"""Parse ``nat`` source, destination, static and CGNAT config from the VyOS config tree."""

from typing import TYPE_CHECKING, Any, Dict, List, Optional

from vyos_mappers.rule_tree import numbered_trees

if TYPE_CHECKING:
    from .nat import NATMapper

# ``outbound-interface`` / ``inbound-interface`` children on source and destination rules.
_INTERFACE_KEYS = ("name", "group")


def _dict(value: Any) -> Dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _text(value: Any) -> Optional[str]:
    """A single leaf value as a string; ``None`` when unset."""
    if value is None or isinstance(value, (dict, list)):
        return None
    return str(value)


def _values(value: Any) -> List[str]:
    """A ``multi:`` leaf: one stored value parses as a one-item list."""
    if value is None:
        return []
    if isinstance(value, list):
        return [str(item) for item in value if item is not None]
    return [str(value)]


def _parse_match(side_config: Any) -> Optional[Dict[str, Any]]:
    """``source`` / ``destination`` match: address, fqdn, port and ``{group-type: name}``."""
    if not isinstance(side_config, dict):
        return None
    group = {
        str(group_type): str(name)
        for group_type, name in _dict(side_config.get("group")).items()
        if _text(name) is not None
    }
    return {
        "address": _text(side_config.get("address")),
        "fqdn": _text(side_config.get("fqdn")),
        "port": _text(side_config.get("port")),
        "group": group or None,
    }


def _parse_interface(interface_config: Any) -> Optional[Dict[str, str]]:
    """``{name: <if>}`` or ``{group: <interface-group>}``."""
    interface = {
        key: str(value)
        for key, value in _dict(interface_config).items()
        if key in _INTERFACE_KEYS and _text(value) is not None
    }
    return interface or None


def _parse_translation(translation_config: Any, with_redirect: bool) -> Optional[Dict[str, Any]]:
    if not isinstance(translation_config, dict):
        return None
    options = translation_config.get("options")
    translation: Dict[str, Any] = {
        "address": _text(translation_config.get("address")),
        "port": _text(translation_config.get("port")),
        "options": {
            "address_mapping": _text(options.get("address-mapping")),
            "port_mapping": _text(options.get("port-mapping")),
        } if isinstance(options, dict) else None,
        "redirect": None,
    }
    redirect = translation_config.get("redirect")
    if with_redirect and isinstance(redirect, dict):
        translation["redirect"] = {"port": _text(redirect.get("port"))}
    return translation


def _parse_load_balance(lb_config: Any) -> Optional[Dict[str, Any]]:
    if not isinstance(lb_config, dict):
        return None
    backends: List[Dict[str, Any]] = []
    backend_config = lb_config.get("backend")
    if isinstance(backend_config, dict):
        for name, backend in backend_config.items():
            weight = _text(backend.get("weight")) if isinstance(backend, dict) else None
            backends.append({"name": str(name), "weight": weight or None})
    else:
        backends = [{"name": name, "weight": None} for name in _values(backend_config)]
    return {"hash": _values(lb_config.get("hash")), "backends": backends}


def rule_trees(full_config: Dict[str, Any], nat_type: str) -> Dict[str, Any]:
    """Raw rule subtrees of ``source``, ``destination``, ``static`` or ``cgnat`` keyed by stored number."""
    return numbered_trees(_dict(_dict(_dict(full_config).get("nat")).get(nat_type)).get("rule"))


def _parse_nat_rules(trees: Dict[str, Any], direction: str) -> List[Dict[str, Any]]:
    """Source rules carry ``outbound_interface``; destination rules ``inbound_interface`` and redirect."""
    is_destination = direction == "inbound"
    rules = []
    for number, tree in trees.items():
        rule = _dict(tree)
        rules.append({
            "rule_number": number,
            "description": _text(rule.get("description")),
            "source": _parse_match(rule.get("source")),
            "destination": _parse_match(rule.get("destination")),
            f"{direction}_interface": _parse_interface(rule.get(f"{direction}-interface")),
            "protocol": _text(rule.get("protocol")),
            "packet_type": _text(rule.get("packet-type")),
            "translation": _parse_translation(rule.get("translation"), with_redirect=is_destination),
            "load_balance": _parse_load_balance(rule.get("load-balance")),
            "disable": "disable" in rule,
            "exclude": "exclude" in rule,
            "log": "log" in rule,
        })
    return rules


def _parse_static_rules(trees: Dict[str, Any]) -> List[Dict[str, Any]]:
    rules = []
    for number, tree in trees.items():
        rule = _dict(tree)
        destination = rule.get("destination")
        translation = rule.get("translation")
        rules.append({
            "rule_number": number,
            "description": _text(rule.get("description")),
            "destination": {"address": _text(destination.get("address"))} if isinstance(destination, dict) else None,
            "inbound_interface": _text(rule.get("inbound-interface")),
            "translation": {"address": _text(translation.get("address"))} if isinstance(translation, dict) else None,
            "log": "log" in rule,
        })
    return rules


def _parse_cgnat(cgnat_config: Any, trees: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    if not isinstance(cgnat_config, dict):
        return None
    pools = _dict(cgnat_config.get("pool"))

    external_pools = []
    for name, pool in _dict(pools.get("external")).items():
        if not isinstance(pool, dict):
            continue
        ranges = [
            {"range": str(ip_range), "seq": _text(range_data.get("seq")) if isinstance(range_data, dict) else None}
            for ip_range, range_data in _dict(pool.get("range")).items()
        ]
        external_pools.append({
            "name": str(name),
            "external_port_range": _text(pool.get("external-port-range")) or None,
            "per_user_limit_port": _text(_dict(pool.get("per-user-limit")).get("port")),
            "ranges": ranges,
        })

    internal_pools = [
        {"name": str(name), "ranges": _values(pool.get("range"))}
        for name, pool in _dict(pools.get("internal")).items()
        if isinstance(pool, dict)
    ]

    rules = [
        {
            "rule_number": number,
            "source_pool": _text(_dict(_dict(tree).get("source")).get("pool")),
            "translation_pool": _text(_dict(_dict(tree).get("translation")).get("pool")),
        }
        for number, tree in trees.items()
    ]

    return {
        "log_allocation": "log-allocation" in cgnat_config,
        "external_pools": external_pools,
        "internal_pools": internal_pools,
        "rules": rules,
    }


def parse_config(_mapper: "NATMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Return the GET /config shape: rules per NAT type, CGNAT, and their counts."""
    source_rules = _parse_nat_rules(rule_trees(full_config, "source"), "outbound")
    destination_rules = _parse_nat_rules(rule_trees(full_config, "destination"), "inbound")
    static_rules = _parse_static_rules(rule_trees(full_config, "static"))
    cgnat = _parse_cgnat(_dict(_dict(full_config).get("nat")).get("cgnat"), rule_trees(full_config, "cgnat"))
    by_type = {
        "source": len(source_rules),
        "destination": len(destination_rules),
        "static": len(static_rules),
        "cgnat": len(cgnat["rules"]) if cgnat else 0,
    }
    return {
        "source_rules": source_rules,
        "destination_rules": destination_rules,
        "static_rules": static_rules,
        "cgnat": cgnat,
        "total": sum(by_type.values()),
        "by_type": by_type,
    }
