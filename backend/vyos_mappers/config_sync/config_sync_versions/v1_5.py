"""VyOS 1.5 Config-Sync mapper.

``service config-sync section system login`` exists only on 1.5.
"""
from typing import List

from ..config_sync import BASE, ConfigSyncMapper


class ConfigSyncMapperV1_5(ConfigSyncMapper):
    """VyOS 1.5 config-sync mapper with section system login."""

    def get_section_system_login(self) -> List[str]:
        return BASE + ["section", "system", "login"]

    def get_section_system_login_delete(self) -> List[str]:
        return BASE + ["section", "system", "login"]
