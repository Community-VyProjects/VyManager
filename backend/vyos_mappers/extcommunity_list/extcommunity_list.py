"""Extended community list mapper: the policy list family for ``policy extcommunity-list``."""

from vyos_mappers.policy_list import PolicyListMapper


class ExtCommunityListMapper(PolicyListMapper):
    kind = "extcommunity-list"
