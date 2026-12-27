"""AS path list mapper: the policy list family for ``policy as-path-list``."""

from vyos_mappers.policy_list import PolicyListMapper


class AsPathListMapper(PolicyListMapper):
    kind = "as-path-list"
