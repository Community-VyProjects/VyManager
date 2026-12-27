"""Parse ``firewall ipv4`` / ``firewall ipv6`` into the GET /config shape.

A rule is ``{"rule_number", "nodes"}``: every leaf the device holds under
``rule <n>``, keyed by the node names of ``FirewallFamilyMapper.rule_nodes``
(``source geoip country-code``). A leaf's values are a list, empty for a leaf
without a value (``log``), so nothing the device holds is lost on the way to
the screen.
"""

from typing import TYPE_CHECKING, Any, Dict, FrozenSet, List, Optional

if TYPE_CHECKING:
    from .family import FirewallFamilyMapper


def _dict(node: Any) -> Dict[str, Any]:
    return node if isinstance(node, dict) else {}


def _text(node: Any) -> Optional[str]:
    return str(node) if node not in (None, "") and not isinstance(node, (dict, list)) else None


def _tcp_flags(flags: Any) -> List[str]:
    """``syn`` for a set flag, ``not ack`` for a clear one."""
    found: List[str] = []
    for flag, below in _dict(flags).items():
        if flag == "not":
            found.extend(f"not {name}" for name in _dict(below))
        else:
            found.append(str(flag))
    return found


def rule_nodes(tree: Any, known: FrozenSet[str]) -> Dict[str, List[str]]:
    """Every leaf below a rule as node name -> values."""
    found: Dict[str, List[str]] = {}
    parents = {name.rpartition(" ")[0] for name in known}

    def walk(name: str, node: Any) -> None:
        if name == "tcp flags":
            found[name] = _tcp_flags(node)
        elif isinstance(node, dict) and node:
            if name in known and name not in parents:
                # A multi: leaf read as a dict of its values.
                found[name] = [str(value) for value in node]
                return
            for child, below in node.items():
                walk(f"{name} {child}".strip(), below)
        elif name in known:
            if isinstance(node, list):
                found[name] = [str(value) for value in node]
            else:
                value = _text(node)
                found[name] = [] if value is None else [value]

    walk("", _dict(tree))
    return found


def _rules(raw: Any) -> Dict[int, Any]:
    return {int(number): tree for number, tree in _dict(_dict(raw).get("rule")).items() if str(number).isdecimal()}


def _chain(mapper: "FirewallFamilyMapper", name: str, is_custom: bool, raw: Dict[str, Any]) -> Dict[str, Any]:
    known = mapper.rule_nodes("name" if is_custom else name)
    return {
        "name": name,
        "description": _text(raw.get("description")),
        "default_action": _text(raw.get("default-action")),
        "default_jump_target": _text(raw.get("default-jump-target")),
        "default_log": "default-log" in raw,
        "disable_conntrack": "disable-conntrack" in raw,
        "rules": [
            {"rule_number": number, "nodes": rule_nodes(tree, known)} for number, tree in sorted(_rules(raw).items())
        ],
    }


def _node_at(full_config: Dict[str, Any], path: List[str]) -> Dict[str, Any]:
    node: Any = full_config
    for part in path:
        node = _dict(node).get(part)
    return _dict(node)


def parse_config(mapper: "FirewallFamilyMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Return the GET /config payload for ``mapper.family``."""
    names = _node_at(full_config, ["firewall", mapper.family, "name"])
    return {
        "base_chains": [
            _chain(mapper, chain, False, _node_at(full_config, mapper.chain_path(chain, False)))
            for chain in mapper.base_chains()
        ],
        "custom_chains": [_chain(mapper, name, True, _dict(raw)) for name, raw in sorted(names.items())],
    }


def rule_trees(full_config: Dict[str, Any], chain_path: List[str]) -> Dict[int, Any]:
    """Raw rule subtrees of one chain keyed by number."""
    return _rules(_node_at(full_config, chain_path))
