"""Community list mapper: the policy list family for ``policy community-list``."""

from vyos_mappers.policy_list import PolicyListMapper


class CommunityListMapper(PolicyListMapper):
    kind = "community-list"
