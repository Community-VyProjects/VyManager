"""Op-mode ``show system updates`` and the URL it checks.

Both labs have the command and the leaf, so one class serves every version.
"""
from typing import List

from ..base import BaseFeatureMapper


class SystemUpdatesMapper(BaseFeatureMapper):
    """Shared mapper for ``show system updates`` on every VyOS version."""

    def get_updates_show_path(self) -> List[str]:
        """Op path of ``show system updates``."""
        return ["system", "updates"]

    def get_check_url_path(self) -> List[str]:
        """Config path of the URL the command reads the newest version from."""
        return ["system", "update-check", "url"]
