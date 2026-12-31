"""Op-mode ``show ip route 0.0.0.0/0`` and ``show ipv6 route ::/0``.

Both labs answer the typed op the same way, so one class serves every version.
"""
from typing import Any, List, Optional

from gql_show import EnumValue, gql_result, gql_succeeded, op_field

from ..base import BaseFeatureMapper

_FAMILIES = (("DefaultRoute4", "inet", "0.0.0.0/0"), ("DefaultRoute6", "inet6", "::/0"))


class DefaultRouteMapper(BaseFeatureMapper):
    """Shared mapper for the default route in use on every VyOS version."""

    def gql_fields(self, key_literal: str) -> List[str]:
        return [
            op_field(alias, "ShowRoute", key_literal, {"family": EnumValue(family), "net": net})
            for alias, family, net in _FAMILIES
        ]

    def answered(self, gql: Optional[dict]) -> bool:
        """Whether every family was read: a failed read is not a missing route."""
        return all(gql_succeeded(gql, alias) for alias, _family, _net in _FAMILIES)

    def interface(self, gql: Optional[dict]) -> Optional[str]:
        """The interface the selected default route leaves by, IPv4 before IPv6; None without one."""
        for alias, _family, _net in _FAMILIES:
            routes: Any = gql_result(gql, alias)
            for route in routes if isinstance(routes, list) else []:
                if not route.get("selected"):
                    continue
                for hop in route.get("nexthops") or []:
                    if hop.get("active") and hop.get("interface_name"):
                        return hop["interface_name"]
        return None
