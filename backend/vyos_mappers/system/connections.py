"""Op-mode ``show system connections``.

Both lab op trees have the command (``netstat -an``), so one class serves
every version. ``show system connections tcp`` is not used: it runs
``ss -t -r``, which prints host names in place of addresses.
"""
from typing import List

from ..base import BaseFeatureMapper


class SystemConnectionsMapper(BaseFeatureMapper):
    """Shared mapper for ``show system connections`` on every VyOS version."""

    def get_connections_show_path(self) -> List[str]:
        """Op path of ``show system connections``."""
        return ["system", "connections"]
