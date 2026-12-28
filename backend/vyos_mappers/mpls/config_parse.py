"""Read-model for MPLS config.

Mappers own VyOS tree shape. Routers call parse_config and do not rebuild
the tree. `enabled` and `ldp` follow key membership, so a bare
`protocols mpls` still reads as configured. An LDP neighbor password comes
back as MASKED_SECRET when stored.
"""

from typing import Any, Dict, List, Optional

from ..masked_secret import MASKED_SECRET


def _safe_int(val) -> Optional[int]:
    if val is None:
        return None
    try:
        return int(val)
    except (ValueError, TypeError):
        return None


def _to_list(val) -> List[str]:
    if val is None:
        return []
    if isinstance(val, list):
        return [str(v) for v in val]
    if isinstance(val, dict):
        return list(val.keys())
    return [str(val)]


def _node(raw: Dict[str, Any], key: str) -> Dict[str, Any]:
    """A plain child node; a bare node (`{}`) or an absent one is {}."""
    value = raw.get(key)
    return value if isinstance(value, dict) else {}


def parse_global_interfaces(raw: dict) -> List[str]:
    """Parse the multi-value 'interface' leaf under protocols/mpls."""
    return sorted(_to_list(raw.get("interface")))


def parse_parameters(raw: dict) -> Dict[str, Any]:
    return {
        "maximum_ttl": _safe_int(raw.get("maximum-ttl")),
        "no_propagate_ttl": "no-propagate-ttl" in raw,
    }


def parse_ldp_interfaces(raw: dict) -> List[Dict[str, Any]]:
    """Parse LDP interfaces (tag node with optional disable-establish-hello)."""
    interfaces = []
    for iface_name, cfg in raw.items():
        cfg = cfg if isinstance(cfg, dict) else {}
        interfaces.append(
            {
                "name": iface_name,
                "disable_establish_hello": "disable-establish-hello" in cfg,
            }
        )
    return sorted(interfaces, key=lambda x: x["name"])


def parse_ldp_neighbors(raw: dict) -> List[Dict[str, Any]]:
    """Parse LDP neighbors (tag node keyed by IPv4 address)."""
    neighbors = []
    for addr, cfg in raw.items():
        cfg = cfg if isinstance(cfg, dict) else {}
        ttl_security = cfg.get("ttl-security")
        neighbors.append(
            {
                "address": addr,
                "password": MASKED_SECRET if cfg.get("password") is not None else None,
                "session_holdtime": _safe_int(cfg.get("session-holdtime")),
                "ttl_security": str(ttl_security) if ttl_security is not None else None,
            }
        )
    return sorted(neighbors, key=lambda x: x["address"])


def parse_ldp_discovery(raw: dict) -> Dict[str, Any]:
    return {
        "hello_ipv4_holdtime": _safe_int(raw.get("hello-ipv4-holdtime")),
        "hello_ipv4_interval": _safe_int(raw.get("hello-ipv4-interval")),
        "hello_ipv6_holdtime": _safe_int(raw.get("hello-ipv6-holdtime")),
        "hello_ipv6_interval": _safe_int(raw.get("hello-ipv6-interval")),
        "session_ipv4_holdtime": _safe_int(raw.get("session-ipv4-holdtime")),
        "session_ipv6_holdtime": _safe_int(raw.get("session-ipv6-holdtime")),
        "transport_ipv4_address": raw.get("transport-ipv4-address"),
        "transport_ipv6_address": raw.get("transport-ipv6-address"),
    }


def parse_ldp_allocation(raw: dict) -> Dict[str, Any]:
    return {
        "ipv4_access_list": _node(raw, "ipv4").get("access-list"),
        "ipv6_access_list": _node(raw, "ipv6").get("access-list6"),
    }


def _filter(raw: dict, node: str, acl_key: str, neighbor_key: str) -> Dict[str, Any]:
    filter_raw = _node(raw, node)
    return {
        "filter_access_list": filter_raw.get(acl_key),
        "neighbor_access_list": filter_raw.get(neighbor_key),
    }


def parse_ldp_export(raw: dict) -> Dict[str, Any]:
    ipv4_raw = _node(raw, "ipv4")
    ipv6_raw = _node(raw, "ipv6")
    return {
        "ipv4_explicit_null": "explicit-null" in ipv4_raw,
        "ipv4_export_filter": _filter(
            ipv4_raw, "export-filter", "filter-access-list", "neighbor-access-list"
        ),
        "ipv6_explicit_null": "explicit-null" in ipv6_raw,
        "ipv6_export_filter": _filter(
            ipv6_raw, "export-filter", "filter-access-list6", "neighbor-access-list6"
        ),
    }


def parse_ldp_import(raw: dict) -> Dict[str, Any]:
    return {
        "ipv4_import_filter": _filter(
            _node(raw, "ipv4"), "import-filter", "filter-access-list", "neighbor-access-list"
        ),
        "ipv6_import_filter": _filter(
            _node(raw, "ipv6"), "import-filter", "filter-access-list6", "neighbor-access-list6"
        ),
    }


def parse_ldp_targeted(raw: dict) -> Dict[str, Any]:
    """One address family under targeted-neighbor (`address` is multi)."""
    return {
        "enable": "enable" in raw,
        "addresses": sorted(_to_list(raw.get("address"))),
        "hello_holdtime": _safe_int(raw.get("hello-holdtime")),
        "hello_interval": _safe_int(raw.get("hello-interval")),
    }


def parse_ldp_parameters(raw: dict) -> Dict[str, Any]:
    return {
        "cisco_interop_tlv": "cisco-interop-tlv" in raw,
        "ordered_control": "ordered-control" in raw,
        "transport_prefer_ipv4": "transport-prefer-ipv4" in raw,
    }


def parse_ldp(raw: dict) -> Dict[str, Any]:
    targeted = _node(raw, "targeted-neighbor")
    return {
        "router_id": raw.get("router-id"),
        "interfaces": parse_ldp_interfaces(_node(raw, "interface")),
        "neighbors": parse_ldp_neighbors(_node(raw, "neighbor")),
        "discovery": parse_ldp_discovery(_node(raw, "discovery")),
        "allocation": parse_ldp_allocation(_node(raw, "allocation")),
        "export": parse_ldp_export(_node(raw, "export")),
        "ldp_import": parse_ldp_import(_node(raw, "import")),
        "targeted_neighbor_ipv4": parse_ldp_targeted(_node(targeted, "ipv4")),
        "targeted_neighbor_ipv6": parse_ldp_targeted(_node(targeted, "ipv6")),
        "parameters": parse_ldp_parameters(_node(raw, "parameters")),
    }


def parse_config(_mapper, full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Normalise full VyOS config into the GET /vyos/mpls/config payload."""
    protocols = full_config.get("protocols")
    protocols = protocols if isinstance(protocols, dict) else {}
    mpls_raw = _node(protocols, "mpls")
    return {
        "enabled": "mpls" in protocols,
        "interfaces": parse_global_interfaces(mpls_raw),
        "parameters": parse_parameters(_node(mpls_raw, "parameters")),
        "ldp": parse_ldp(_node(mpls_raw, "ldp")) if "ldp" in mpls_raw else None,
    }
