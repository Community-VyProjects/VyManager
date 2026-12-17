"""Config walk for ``interfaces input``.

Returns plain dicts in the shape the input client type declares; the router
builds its response models from them.
"""

from typing import TYPE_CHECKING, Any, Dict, List

if TYPE_CHECKING:
    from .input import InputInterfaceMapper


def _section(config: Dict[str, Any], key: str) -> Dict[str, Any]:
    value = config.get(key)
    return value if isinstance(value, dict) else {}


def _parse_interface(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "name": name,
        "type": "input",
        "description": config.get("description"),
        "disable": "disable" in config,
        "redirect": config.get("redirect"),
    }


def parse_config(_mapper: "InputInterfaceMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Every input (IFB) interface."""
    input_tree = _section(_section(full_config, "interfaces"), "input")

    interfaces: List[Dict[str, Any]] = []
    for name, config in input_tree.items():
        # An input with no leaves set comes back as `{}` (or None): it still exists.
        if config is None:
            config = {}
        if not isinstance(config, dict):
            continue
        interfaces.append(_parse_interface(name, config))

    return {
        "interfaces": interfaces,
        "total": len(interfaces),
        "by_type": {"input": len(interfaces)},
    }
