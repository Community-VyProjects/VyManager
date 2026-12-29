"""VyOS 1.5 route-map mapper.

1.5 adds ``match rpki-extcommunity`` and ``match source-peer``, more ``match
evpn route-type`` values, a wider ``set table`` range, a VRF name of letters,
digits, hyphen and underscore only, and rejects ``set as-path prepend``
together with ``prepend-last-as``. Path methods do not
re-check the node: the builder already called ``require_node``.
"""

from typing import Dict, List, Optional, Tuple

from ...vrf_names import VRF_NAME_CHARACTERS_V1_5
from ..route_map import RouteMapMapper

# ``match evpn route-type`` on 1.5 adds ead, es and the numeric 1-5 aliases.
EVPN_ROUTE_TYPES_V1_5: Tuple[str, ...] = ("ead", "macip", "multicast", "es", "prefix", "1", "2", "3", "4", "5")
# ``set table`` takes a wider range on 1.5.
RANGES_V1_5: Dict[str, Dict[str, int]] = {
    "table": {"min": 1, "max": 4294967295},
}


class RouteMapMapperV1_5(RouteMapMapper):
    """VyOS 1.5 route-map mapper."""

    def evpn_route_types(self) -> Tuple[str, ...]:
        return EVPN_ROUTE_TYPES_V1_5

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {**super().ranges(), **{key: dict(bounds) for key, bounds in RANGES_V1_5.items()}}

    def as_path_prepend_exclusive(self) -> bool:
        return True

    def vrf_name_characters(self) -> Optional[str]:
        return VRF_NAME_CHARACTERS_V1_5

    def get_match_rpki_extcommunity_path(self, name: str, rule: str) -> List[str]:
        return self.get_rule_path(name, rule) + ["match", "rpki-extcommunity"]

    def get_match_rpki_extcommunity(self, name: str, rule: str, state: str) -> List[str]:
        return self.get_match_rpki_extcommunity_path(name, rule) + [state]

    def get_match_source_peer_path(self, name: str, rule: str) -> List[str]:
        return self.get_rule_path(name, rule) + ["match", "source-peer"]

    def get_match_source_peer(self, name: str, rule: str, peer: str) -> List[str]:
        return self.get_match_source_peer_path(name, rule) + [peer]
