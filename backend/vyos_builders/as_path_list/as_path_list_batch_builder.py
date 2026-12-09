from typing import Self

from vyos_builders.policy_list import PolicyListBatchBuilder


class AsPathListBatchBuilder(PolicyListBatchBuilder):
    kind = "as-path-list"

    def set_as_path_list(self, name: str) -> Self:
        """Create an AS path list."""
        return self._set_list(name)

    def delete_as_path_list(self, name: str) -> Self:
        """Delete an AS path list."""
        return self._delete_list(name)

    def set_as_path_list_description(self, name: str, description: str) -> Self:
        """Set the AS path list description."""
        return self._set_list_description(name, description)

    def delete_as_path_list_description(self, name: str) -> Self:
        """Delete the AS path list description."""
        return self._delete_list_description(name)
