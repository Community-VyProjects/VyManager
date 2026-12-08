"""Op-mode ``show environment sensors``.

Both lab op trees have the command, so one class serves every version.
"""
from typing import List

from ..base import BaseFeatureMapper


class SystemEnvironmentMapper(BaseFeatureMapper):
    """Shared mapper for ``show environment ...`` on every VyOS version."""

    def get_sensors_show_path(self) -> List[str]:
        """Op path of ``show environment sensors``."""
        return ["environment", "sensors"]
