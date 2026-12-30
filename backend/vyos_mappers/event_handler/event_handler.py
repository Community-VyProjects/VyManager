"""Event Handler Service Command Mapper.

service event-handler is the same on VyOS 1.4 and 1.5. One class holds the
commands.
"""
from typing import Any, Dict, List
from ..base import BaseFeatureMapper

ROOT = ["service", "event-handler"]
BASE = ROOT + ["event"]


class EventHandlerMapper(BaseFeatureMapper):
    """Mapper for service event-handler. Identical on VyOS 1.4 and 1.5."""

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_event_handler_config

        return parse_event_handler_config(self, full_config)

    # ========================================================================
    # Global delete
    # ========================================================================

    def get_event_handler_delete(self) -> List[str]:
        return list(ROOT)

    def get_events_delete(self) -> List[str]:
        return list(BASE)

    def get_event_delete(self, name: str) -> List[str]:
        return BASE + [name]

    # ========================================================================
    # Filter settings
    # ========================================================================

    def get_event_filter_pattern(self, name: str, pattern: str) -> List[str]:
        return BASE + [name, "filter", "pattern", pattern]

    def get_event_filter_pattern_delete(self, name: str) -> List[str]:
        return BASE + [name, "filter", "pattern"]

    def get_event_filter_syslog_identifier(self, name: str, identifier: str) -> List[str]:
        return BASE + [name, "filter", "syslog-identifier", identifier]

    def get_event_filter_syslog_identifier_delete(self, name: str) -> List[str]:
        return BASE + [name, "filter", "syslog-identifier"]

    # ========================================================================
    # Script settings
    # ========================================================================

    def get_event_script_path(self, name: str, path: str) -> List[str]:
        return BASE + [name, "script", "path", path]

    def get_event_script_path_delete(self, name: str) -> List[str]:
        return BASE + [name, "script", "path"]

    def get_event_script_arguments(self, name: str, arguments: str) -> List[str]:
        return BASE + [name, "script", "arguments", arguments]

    def get_event_script_arguments_delete(self, name: str) -> List[str]:
        return BASE + [name, "script", "arguments"]

    # ========================================================================
    # Script environment variables (tagged sub-node)
    # ========================================================================

    def get_event_script_environment_value(self, name: str, env_name: str, value: str) -> List[str]:
        return BASE + [name, "script", "environment", env_name, "value", value]

    def get_event_script_environment_delete(self, name: str, env_name: str) -> List[str]:
        return BASE + [name, "script", "environment", env_name]

    def get_event_script_environments_delete(self, name: str) -> List[str]:
        return BASE + [name, "script", "environment"]
