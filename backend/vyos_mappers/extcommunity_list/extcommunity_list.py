"""Extended community list mapper: the policy list family for ``policy extcommunity-list``."""

from vyos_builders.value_checks import PREFIX_LIST_NAME_PATTERN
from vyos_mappers.policy_list import PolicyListMapper


class ExtCommunityListMapper(PolicyListMapper):
    kind = "extcommunity-list"
    # The lab tag regex of the list name is the shared prefix-list name one.
    name_pattern = PREFIX_LIST_NAME_PATTERN
