"""VyOS 1.5 local route mapper.

1.5 adds ``set vrf`` under local-route and local-route6 rules. Path methods
do not re-check the node: the builder already called ``require_node``.
"""

from typing import List

from ...rule_tree import RuleNumber
from ...vrf_names import VRF_NAME_CHARACTERS_V1_5
from ..local_route import LocalRouteMapper


class LocalRouteMapperV1_5(LocalRouteMapper):
    """VyOS 1.5 local route mapper."""

    def vrf_name_characters(self) -> str:
        """Character class of the lab ``vrf-name`` validator."""
        return VRF_NAME_CHARACTERS_V1_5

    def vrf_keywords(self) -> List[str]:
        """What ``set vrf`` takes beside a VRF name."""
        return ["default"]

    def get_local_route_rule_set_vrf(self, rule_number: RuleNumber, vrf: str) -> List[str]:
        return ["policy", "local-route", "rule", str(rule_number), "set", "vrf", vrf]

    def get_local_route_rule_set_vrf_path(self, rule_number: RuleNumber) -> List[str]:
        return ["policy", "local-route", "rule", str(rule_number), "set", "vrf"]

    def get_local_route6_rule_set_vrf(self, rule_number: RuleNumber, vrf: str) -> List[str]:
        return ["policy", "local-route6", "rule", str(rule_number), "set", "vrf", vrf]

    def get_local_route6_rule_set_vrf_path(self, rule_number: RuleNumber) -> List[str]:
        return ["policy", "local-route6", "rule", str(rule_number), "set", "vrf"]
