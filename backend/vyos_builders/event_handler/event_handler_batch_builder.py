"""Event Handler Service Batch Builder.

Generates VyOS set/delete operations for the event handler service.

Configuration lives under: service event-handler event <name>

Key sections:
  - filter: pattern (regex match) and syslog-identifier (process name filter)
  - script: path, arguments, and per-variable environment settings

Version differences:
  - Schema is identical on VyOS 1.4 and 1.5
"""

from typing import Dict, Any, cast
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.event_handler import EventHandlerMapper
from vyos_builders.base import BatchBuilder


class EventHandlerBatchBuilder(BatchBuilder):
    def __init__(self, version: str):
        super().__init__(version)
        self.m = cast(
            EventHandlerMapper,
            CommandMapperRegistry.get_mapper("event_handler", version),
        )

    # -----------------------------------------------------------------------
    # Capabilities
    # -----------------------------------------------------------------------

    def get_capabilities(self) -> Dict[str, Any]:
        return {
            "version": self.version,
            "features": {
                "filter_pattern": {
                    "supported": True,
                    "description": "Regex pattern to match log lines that trigger the event",
                },
                "filter_syslog_identifier": {
                    "supported": True,
                    "description": "Syslog process identifier to filter events by source",
                },
                "script_path": {
                    "supported": True,
                    "description": "Absolute path to the script to execute on match",
                },
                "script_arguments": {
                    "supported": True,
                    "description": "Command-line arguments passed to the script",
                },
                "script_environment": {
                    "supported": True,
                    "description": "Environment variables injected into the script process",
                },
            },
        }

    # -----------------------------------------------------------------------
    # Service and event-level delete
    # -----------------------------------------------------------------------

    def delete_event_handler(self) -> "EventHandlerBatchBuilder":
        return self.add_delete(self.m.get_event_handler_delete())

    def delete_event(self, name: str) -> "EventHandlerBatchBuilder":
        return self.add_delete(self.m.get_event_delete(name))

    def delete_events(self) -> "EventHandlerBatchBuilder":
        return self.add_delete(self.m.get_events_delete())

    # -----------------------------------------------------------------------
    # Filter settings
    # -----------------------------------------------------------------------

    def set_event_filter_pattern(self, name: str, pattern: str) -> "EventHandlerBatchBuilder":
        return self.add_set(self.m.get_event_filter_pattern(name, pattern))

    def delete_event_filter_pattern(self, name: str) -> "EventHandlerBatchBuilder":
        return self.add_delete(self.m.get_event_filter_pattern_delete(name))

    def set_event_filter_syslog_identifier(self, name: str, identifier: str) -> "EventHandlerBatchBuilder":
        return self.add_set(self.m.get_event_filter_syslog_identifier(name, identifier))

    def delete_event_filter_syslog_identifier(self, name: str) -> "EventHandlerBatchBuilder":
        return self.add_delete(self.m.get_event_filter_syslog_identifier_delete(name))

    # -----------------------------------------------------------------------
    # Script settings
    # -----------------------------------------------------------------------

    def set_event_script_path(self, name: str, path: str) -> "EventHandlerBatchBuilder":
        return self.add_set(self.m.get_event_script_path(name, path))

    def delete_event_script_path(self, name: str) -> "EventHandlerBatchBuilder":
        return self.add_delete(self.m.get_event_script_path_delete(name))

    def set_event_script_arguments(self, name: str, arguments: str) -> "EventHandlerBatchBuilder":
        return self.add_set(self.m.get_event_script_arguments(name, arguments))

    def delete_event_script_arguments(self, name: str) -> "EventHandlerBatchBuilder":
        return self.add_delete(self.m.get_event_script_arguments_delete(name))

    # -----------------------------------------------------------------------
    # Script environment variables
    # -----------------------------------------------------------------------

    def set_event_script_environment_value(self, name: str, env_name: str, value: str) -> "EventHandlerBatchBuilder":
        return self.add_set(self.m.get_event_script_environment_value(name, env_name, value))

    def delete_event_script_environment(self, name: str, env_name: str) -> "EventHandlerBatchBuilder":
        return self.add_delete(self.m.get_event_script_environment_delete(name, env_name))

    def delete_event_script_environments(self, name: str) -> "EventHandlerBatchBuilder":
        return self.add_delete(self.m.get_event_script_environments_delete(name))
