"""
Flowtables Mapper

Handles path generation for VyOS flowtable commands.
Flowtables syntax is the same in VyOS 1.4 and 1.5.
"""

import re
from typing import Any, Dict, List

from ..base import BaseFeatureMapper

# Lab regex of `firewall flowtable <name>` (1.4 and 1.5).
_NAME_RE = re.compile(r"[a-zA-Z0-9][\w\-.]*", re.ASCII)
_OFFLOAD_VALUES = ("software", "hardware")


def _flowtable(name: str) -> List[str]:
    if not _NAME_RE.fullmatch(name):
        raise ValueError(f"Flowtable {name!r} is not a valid name")
    return ["firewall", "flowtable", name]


class FlowtablesMapper(BaseFeatureMapper):
    """Mapper for firewall flowtable commands."""

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .flowtables_config_parse import parse_config as parse_flowtables_config

        return parse_flowtables_config(self, full_config)

    def offload_values(self) -> List[str]:
        """``offload`` values (lab ``allowed:``; software is the default)."""
        return list(_OFFLOAD_VALUES)

    # ========================================================================
    # Flowtable paths
    # ========================================================================

    def get_flowtable(self, name: str) -> List[str]:
        """Get path for flowtable creation."""
        return _flowtable(name)

    def get_flowtable_description(self, name: str, description: str) -> List[str]:
        """Get path for flowtable description."""
        return _flowtable(name) + ["description", description]

    def get_flowtable_description_path(self, name: str) -> List[str]:
        """Get path for flowtable description (for delete)."""
        return _flowtable(name) + ["description"]

    def get_flowtable_interface(self, name: str, interface: str) -> List[str]:
        """Get path for flowtable interface."""
        return _flowtable(name) + ["interface", interface]

    def get_flowtable_offload(self, name: str, offload_type: str) -> List[str]:
        """Get path for flowtable offload type (hardware or software)."""
        if offload_type not in _OFFLOAD_VALUES:
            raise ValueError(f"offload must be one of: {', '.join(_OFFLOAD_VALUES)}")
        return _flowtable(name) + ["offload", offload_type]

    def get_flowtable_offload_path(self, name: str) -> List[str]:
        """Get path for flowtable offload (for delete)."""
        return _flowtable(name) + ["offload"]
