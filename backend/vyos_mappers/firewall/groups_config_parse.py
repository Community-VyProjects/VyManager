"""Read-model for firewall group config.

Mappers own the VyOS tree. Routers call parse_config and do not walk it.
"""

import re
from typing import Any, Dict, List, Optional

from ..system.archive_location import MASKED_SECRET

# (response key, group type, member leaf, has include)
_GROUP_SECTIONS = (
    ("address_groups", "address-group", "address", True),
    ("ipv6_address_groups", "ipv6-address-group", "address", True),
    ("network_groups", "network-group", "network", True),
    ("ipv6_network_groups", "ipv6-network-group", "network", True),
    ("port_groups", "port-group", "port", True),
    ("interface_groups", "interface-group", "interface", True),
    ("mac_groups", "mac-group", "mac-address", True),
    ("domain_groups", "domain-group", "address", False),
    ("remote_groups", "remote-group", "url", False),
    ("dynamic_address_groups", "dynamic-address-group", None, False),
    ("dynamic_ipv6_address_groups", "dynamic-ipv6-address-group", None, False),
)

# Group types whose node sits under `dynamic-group`, by the node's own name.
_DYNAMIC_NODES = {
    "dynamic-address-group": "address-group",
    "dynamic-ipv6-address-group": "ipv6-address-group",
}


# The user part of an HTTP(S) URL ends at the last `@` before the path, query or fragment.
_USER_PART = re.compile(r"^(https?://)([^/?#]*)@", re.IGNORECASE)


def mask_url(url: str) -> str:
    """The URL with its credentials replaced: ``https://user:***@host``, or
    ``https://***@host`` when the user part is a bare token."""
    match = _USER_PART.match(url)
    if not match:
        return url
    user, colon, _password = match.group(2).partition(":")
    masked = f"{user}:{MASKED_SECRET}" if colon else MASKED_SECRET
    return f"{match.group(1)}{masked}@{url[match.end():]}"


def has_masked_credentials(url: str) -> bool:
    """Whether the URL is one ``mask_url`` returned for a URL with credentials."""
    return bool(_USER_PART.match(url)) and mask_url(url) == url


def _dict(value: Any) -> dict:
    return value if isinstance(value, dict) else {}


def _names(value: Any) -> List[str]:
    """A multi leaf: one value is a string, several are a list."""
    if isinstance(value, str):
        return [value]
    if isinstance(value, list):
        return [str(item) for item in value]
    if isinstance(value, dict):
        return list(value.keys())
    return []


def _parse_group(
    name: str, group_type: str, data: Any, member_leaf: Optional[str], has_include: bool
) -> Dict[str, Any]:
    """One group. A remote group's single URL is its only member; a dynamic
    group is filled by firewall rules and has none in the config."""
    data = _dict(data)
    members = _names(data.get(member_leaf)) if member_leaf else []
    if member_leaf == "url":
        members = [mask_url(url) for url in members]
    return {
        "name": name,
        "type": group_type,
        "description": data.get("description"),
        "members": members,
        "included_groups": _names(data.get("include")) if has_include else [],
        "interval": data.get("interval"),
    }


def parse_config(_mapper, full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Every firewall group, by type, in the router response's field names."""
    groups = _dict(_dict(_dict(full_config).get("firewall")).get("group"))
    result: Dict[str, Any] = {}
    by_type: Dict[str, int] = {}
    dynamic = _dict(groups.get("dynamic-group"))
    for key, group_type, member_leaf, has_include in _GROUP_SECTIONS:
        node = _DYNAMIC_NODES.get(group_type)
        section = dynamic.get(node) if node else groups.get(group_type)
        rows = [
            _parse_group(name, group_type, data, member_leaf, has_include)
            for name, data in _dict(section).items()
        ]
        result[key] = rows
        by_type[group_type] = len(rows)
    result["total"] = sum(by_type.values())
    result["by_type"] = by_type
    return result
