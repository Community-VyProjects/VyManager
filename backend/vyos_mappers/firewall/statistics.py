"""Op-mode ``show firewall statistics``.

Both lab op trees have the command (only the ``run:`` line's ``sudo``
differs), so one class serves every version.
"""
from typing import List

from ..base import BaseFeatureMapper


class FirewallStatisticsMapper(BaseFeatureMapper):
    """Shared mapper for ``show firewall statistics`` on every VyOS version."""

    def get_statistics_show_path(self) -> List[str]:
        """Op path of ``show firewall statistics``."""
        return ["firewall", "statistics"]
