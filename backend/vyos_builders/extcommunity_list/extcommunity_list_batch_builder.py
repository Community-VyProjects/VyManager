from typing import Self

from vyos_builders.policy_list import PolicyListBatchBuilder


class ExtCommunityListBatchBuilder(PolicyListBatchBuilder):
    kind = "extcommunity-list"

    def set_extcommunity_list(self, name: str) -> Self:
        """Create an extended community list."""
        return self._set_list(name)

    def delete_extcommunity_list(self, name: str) -> Self:
        """Delete an extended community list."""
        return self._delete_list(name)

    def set_extcommunity_list_description(self, name: str, description: str) -> Self:
        """Set the extended community list description."""
        return self._set_list_description(name, description)

    def delete_extcommunity_list_description(self, name: str) -> Self:
        """Delete the extended community list description."""
        return self._delete_list_description(name)
