"""Large community list mapper: the policy list family for ``policy large-community-list``."""

from typing import Any, Dict

from vyos_mappers.policy_list import ALPHANUMERIC_NAME, PolicyListMapper


class LargeCommunityListMapper(PolicyListMapper):
    kind = "large-community-list"
    name_pattern = ALPHANUMERIC_NAME

    def regex_format(self) -> Dict[str, Any]:
        """The 1.4 ``bgp-large-community-list`` validator: exactly three colon-separated parts."""
        return {"characters": "0123456789.+*?^$()[]{}|\\:-", "min_parts": 3, "max_parts": 3, "compiles": False}
