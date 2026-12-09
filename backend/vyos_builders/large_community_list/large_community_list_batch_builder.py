from typing import Self

from vyos_builders.policy_list import PolicyListBatchBuilder


class LargeCommunityListBatchBuilder(PolicyListBatchBuilder):
    kind = "large-community-list"

    def set_large_community_list(self, name: str) -> Self:
        """Create a large community list."""
        return self._set_list(name)

    def delete_large_community_list(self, name: str) -> Self:
        """Delete a large community list."""
        return self._delete_list(name)

    def set_large_community_list_description(self, name: str, description: str) -> Self:
        """Set the large community list description."""
        return self._set_list_description(name, description)

    def delete_large_community_list_description(self, name: str) -> Self:
        """Delete the large community list description."""
        return self._delete_list_description(name)
