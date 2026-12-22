"""Extended community list mapper: the policy list family for ``policy extcommunity-list``."""

from vyos_mappers.policy_list import ALPHANUMERIC_NAME, PolicyListMapper


class ExtCommunityListMapper(PolicyListMapper):
    kind = "extcommunity-list"
    name_pattern = ALPHANUMERIC_NAME
