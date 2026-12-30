"""Config walk for ``interfaces loopback``.

Returns plain dicts in the shape the loopback client type declares; the router
builds its response models from them.
"""

from typing import TYPE_CHECKING, Any, Dict, List

if TYPE_CHECKING:
    from .loopback import LoopbackInterfaceMapper


def _as_list(value: Any) -> List[str]:
    """A ``multi:`` leaf: one value comes back as a string, several as a list."""
    if isinstance(value, list):
        return [str(v) for v in value]
    if isinstance(value, str):
        return [value]
    return []


def _section(config: Dict[str, Any], key: str) -> Dict[str, Any]:
    value = config.get(key)
    return value if isinstance(value, dict) else {}


def _parse_interface(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    ip = _section(config, "ip")
    mirror = _section(config, "mirror")
    return {
        "name": name,
        "type": "loopback",
        "addresses": _as_list(config.get("address")),
        "description": config.get("description"),
        "ip_source_validation": ip.get("source-validation"),
        # Deleting both mirror leaves leaves a bare `mirror {}` that still
        # blocks redirect.
        "mirror_configured": "mirror" in config,
        "mirror_ingress": mirror.get("ingress"),
        "mirror_egress": mirror.get("egress"),
        "redirect": config.get("redirect"),
    }


def parse_config(_mapper: "LoopbackInterfaceMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Every loopback interface (VyOS allows only ``lo``)."""
    loopback_tree = _section(_section(full_config, "interfaces"), "loopback")

    interfaces: List[Dict[str, Any]] = []
    for name, config in loopback_tree.items():
        # `lo` with no leaves set comes back as `{}` (or None): it still exists.
        if config is None:
            config = {}
        if not isinstance(config, dict):
            continue
        interfaces.append(_parse_interface(name, config))

    return {
        "interfaces": interfaces,
        "total": len(interfaces),
    }
