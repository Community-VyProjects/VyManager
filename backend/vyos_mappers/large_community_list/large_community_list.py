"""Large community list mapper: the policy list family for ``policy large-community-list``."""

from vyos_mappers.policy_list import PolicyListMapper


class LargeCommunityListMapper(PolicyListMapper):
    kind = "large-community-list"
