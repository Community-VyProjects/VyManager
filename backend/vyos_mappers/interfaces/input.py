"""
Input (IFB) Interface Command Mapper

Handles Input Functional Block (IFB) interface commands.
Input interfaces are simple interfaces with description, disable, and redirect.
Command paths live here; the config walk is ``input_config_parse``.
"""

from typing import List, Dict, Any

from vyos_builders.value_checks import interface_name

from ..base import BaseFeatureMapper

# The lab tag regex for `interfaces input <name>` (same on 1.4 and 1.5).
INPUT_NAME_PATTERN = r"ifb[0-9]+"


class InputInterfaceMapper(BaseFeatureMapper):
    """Input (IFB) interface mapper with all input interface operations."""

    def __init__(self, version: str):
        super().__init__(version)
        self.interface_type = "input"

    # ========================================================================
    # Internal helpers
    # ========================================================================

    def _base(self, interface: str) -> List[str]:
        return ["interfaces", self.interface_type, interface_name("interface", interface)]

    # ========================================================================
    # Command Path Methods (for WRITE operations)
    # ========================================================================

    def get_interface(self, interface: str) -> List[str]:
        return self._base(interface)

    def get_description(self, interface: str, description: str) -> List[str]:
        return self._base(interface) + ["description", description]

    def get_description_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["description"]

    def get_disable(self, interface: str) -> List[str]:
        return self._base(interface) + ["disable"]

    def get_redirect(self, interface: str, destination: str) -> List[str]:
        return self._base(interface) + ["redirect", interface_name("redirect", destination)]

    def get_redirect_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["redirect"]

    # ========================================================================
    # Config Parsing (for READ operations)
    # ========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .input_config_parse import parse_config as parse_input_config

        return parse_input_config(self, full_config)
