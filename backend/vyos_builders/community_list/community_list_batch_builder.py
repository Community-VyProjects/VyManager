from typing import Self

from vyos_builders.policy_list import PolicyListBatchBuilder


class CommunityListBatchBuilder(PolicyListBatchBuilder):
    kind = "community-list"

    def set_community_list(self, name: str) -> Self:
        """Create a community list."""
        return self._set_list(name)

    def delete_community_list(self, name: str) -> Self:
        """Delete a community list."""
        return self._delete_list(name)

    def set_community_list_description(self, name: str, description: str) -> Self:
        """Set the community list description."""
        return self._set_list_description(name, description)

    def delete_community_list_description(self, name: str) -> Self:
        """Delete the community list description."""
        return self._delete_list_description(name)
