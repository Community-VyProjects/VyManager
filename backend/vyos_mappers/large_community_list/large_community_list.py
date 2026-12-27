"""Large community list mapper: the policy list family for ``policy large-community-list``."""

from typing import Any, Dict

from vyos_builders.value_checks import PREFIX_LIST_NAME_PATTERN
from vyos_mappers.policy_list import PolicyListMapper


class LargeCommunityListMapper(PolicyListMapper):
    kind = "large-community-list"
    # The lab tag regex of the list name is the shared prefix-list name one.
    name_pattern = PREFIX_LIST_NAME_PATTERN

    def regex_format(self) -> Dict[str, Any]:
        """The 1.4 ``bgp-large-community-list`` validator: exactly three colon-separated parts."""
        return {"characters": "0123456789.+*?^$()[]{}|\\:-", "min_parts": 3, "max_parts": 3, "compiles": False}
