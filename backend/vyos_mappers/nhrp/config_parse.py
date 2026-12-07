"""Read-model for NHRP config.

Mappers own VyOS tree shape. Routers call parse_config and do not rebuild
the tree. The leaf names that differ by version are the mapper's class
constants, and a version-only node is read only when the mapper's allowlist
has it, so nothing here tests the version string. The tunnel pass phrase is a
secret and loads as MASKED_SECRET, never in plaintext.
"""

from typing import TYPE_CHECKING, Any, Dict, FrozenSet, List, Optional

from .nhrp import (
    DYNAMIC_MAP_NODE,
    MAP_CISCO_NODE,
    MAP_REGISTER_NODE,
    MTU_NODE,
    NETWORK_ID_NODE,
    NHS_NODE,
    NON_CACHING_NODE,
    REGISTRATION_NO_UNIQUE_NODE,
    SHORTCUT_DESTINATION_NODE,
    SHORTCUT_TARGET_NODE,
)

if TYPE_CHECKING:
    from .nhrp import NhrpMapper

MASKED_SECRET = "***"


def _to_list(value: Any) -> List[str]:
    """A multi-value leaf: a list, a single value, or a dict keyed by value."""
    if value is None:
        return []
    if isinstance(value, list):
        return [str(item) for item in value]
    if isinstance(value, dict):
        return list(value.keys())
    return [str(value)]


def _text(value: Any) -> Optional[str]:
    return str(value) if value is not None else None


def _children(raw: Any) -> Dict[str, Dict[str, Any]]:
    """Entries of a tag node; a bare entry parses as an empty dict."""
    if not isinstance(raw, dict):
        return {}
    return {name: cfg if isinstance(cfg, dict) else {} for name, cfg in raw.items()}


def _parse_maps(mapper: "NhrpMapper", cfg: Dict[str, Any], nodes: FrozenSet[str]) -> List[Dict[str, Any]]:
    raw: Any = cfg
    for key in mapper.MAP_PATH:
        raw = raw.get(key) if isinstance(raw, dict) else None
    return [
        {
            "tunnel_ip": tunnel_ip,
            "nbma_address": _text(map_cfg.get(mapper.MAP_NBMA_KEY)),
            "cisco": MAP_CISCO_NODE in nodes and "cisco" in map_cfg,
            "register": MAP_REGISTER_NODE in nodes and "register" in map_cfg,
        }
        for tunnel_ip, map_cfg in sorted(_children(raw).items())
    ]


def _parse_dynamic_maps(raw: Any) -> List[Dict[str, Any]]:
    return [
        {"network": network, "nbma_domain_name": _text(entry.get("nbma-domain-name"))}
        for network, entry in sorted(_children(raw).items())
    ]


def _parse_nhs(raw: Any) -> List[Dict[str, Any]]:
    entries = raw.get("tunnel-ip") if isinstance(raw, dict) else None
    return [
        {"tunnel_ip": tunnel_ip, "nbma_addresses": sorted(_to_list(entry.get("nbma")))}
        for tunnel_ip, entry in sorted(_children(entries).items())
    ]


def _parse_shortcut_targets(raw: Any) -> List[Dict[str, Any]]:
    return [
        {"target": target, "holding_time": _text(entry.get("holding-time"))}
        for target, entry in sorted(_children(raw).items())
    ]


def _parse_tunnel(mapper: "NhrpMapper", name: str, cfg: Dict[str, Any]) -> Dict[str, Any]:
    nodes = mapper.versioned_nodes()
    return {
        "name": name,
        "authentication": MASKED_SECRET if cfg.get(mapper.AUTHENTICATION_KEY) is not None else None,
        "holding_time": _text(cfg.get(mapper.HOLD_TIME_KEY)),
        "maps": _parse_maps(mapper, cfg, nodes),
        "dynamic_maps": _parse_dynamic_maps(cfg.get("dynamic-map")) if DYNAMIC_MAP_NODE in nodes else [],
        "nhs_entries": _parse_nhs(cfg.get("nhs")) if NHS_NODE in nodes else [],
        "multicast": _to_list(cfg.get("multicast")),
        "mtu": _text(cfg.get("mtu")) if MTU_NODE in nodes else None,
        "network_id": _text(cfg.get("network-id")) if NETWORK_ID_NODE in nodes else None,
        "redirect": "redirect" in cfg,
        "registration_no_unique": REGISTRATION_NO_UNIQUE_NODE in nodes and "registration-no-unique" in cfg,
        "shortcut": "shortcut" in cfg,
        "non_caching": NON_CACHING_NODE in nodes and "non-caching" in cfg,
        "shortcut_destination": SHORTCUT_DESTINATION_NODE in nodes and "shortcut-destination" in cfg,
        "shortcut_targets": (
            _parse_shortcut_targets(cfg.get("shortcut-target")) if SHORTCUT_TARGET_NODE in nodes else []
        ),
    }


def parse_config(mapper: "NhrpMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Normalise full VyOS config into the GET /vyos/nhrp/config payload."""
    protocols = full_config.get("protocols") or {}
    # A bare `protocols nhrp {}` parses as {} but the node still exists: 1.4
    # leaves one behind when its last tunnel is deleted.
    if "nhrp" not in protocols:
        return {"configured": False, "enabled": False, "tunnels": []}
    tunnels = _children((protocols.get("nhrp") or {}).get("tunnel"))
    return {
        "configured": True,
        "enabled": True,
        "tunnels": [_parse_tunnel(mapper, name, cfg) for name, cfg in sorted(tunnels.items())],
    }
