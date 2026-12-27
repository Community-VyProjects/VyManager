"""
Config-Sync Service Batch Builder

Generates VyOS set/delete operations for the config-sync service.

Configuration lives under: service config-sync

Structure:
  service config-sync
    mode (load|set)               # Sync mode
    secondary                     # Secondary (target) router settings
      address <ip/hostname>
      key <api-key>
      port <1-65535>              # Default: 443
      timeout <1-3600>            # Default: 60
    section                       # Which config sections to sync
      <name>                      # A section with no children syncs all of it
        <child>                   # Children narrow a section to those subtrees

The section names and their children are the mapper's ``section_tree()``.
``section system login`` exists only on 1.5. Path methods live on the
1.5 mapper subclass. Capabilities and ops read that allowlist.
"""

from typing import Any, Dict, List, cast
from vyos_mappers import CommandMapperRegistry
from vyos_builders.base import BatchBuilder
from vyos_mappers.config_sync.config_parse import MASKED_SECRET
from vyos_mappers.config_sync.config_sync import (
    PORT_DEFAULT,
    PORT_MAX,
    PORT_MIN,
    TIMEOUT_DEFAULT,
    TIMEOUT_MAX,
    TIMEOUT_MIN,
    ConfigSyncMapper,
)


class ConfigSyncBatchBuilder(BatchBuilder):
    def __init__(self, version: str):
        super().__init__(version)
        self.m = cast(ConfigSyncMapper, CommandMapperRegistry.get_mapper("config_sync", version))

    def _versioned_path(self, node: str, method: str, *args: Any) -> List[str]:
        """Path for a node only one VyOS version has; ValueError elsewhere."""
        self.m.require_node(node)
        return getattr(self.m, method)(*args)

    # -----------------------------------------------------------------------
    # Capabilities
    # -----------------------------------------------------------------------

    def get_capabilities(self) -> Dict[str, Any]:
        nodes = self.m.versioned_nodes()
        tree = self.m.section_tree()
        if "system_login" in nodes:
            tree["system"] = sorted(tree["system"] + ["login"])

        return {
            "version": self.version,
            "features": {
                "config_sync": {
                    "supported": True,
                    "description": "Primary/secondary configuration synchronization service",
                },
                "mode": {
                    "supported": True,
                    "description": "Synchronization mode: load (replace) or set (merge)",
                    "values": self.m.mode_values(),
                },
                "secondary": {
                    "supported": True,
                    "description": "Secondary router connection settings",
                    "port": {"range": {"min": PORT_MIN, "max": PORT_MAX}, "default": PORT_DEFAULT},
                    "timeout": {
                        "range": {"min": TIMEOUT_MIN, "max": TIMEOUT_MAX},
                        "default": TIMEOUT_DEFAULT,
                    },
                },
                "sections": {
                    "supported": True,
                    "description": "Config sections to synchronize and the children that narrow each",
                    "tree": tree,
                },
            },
        }

    # -----------------------------------------------------------------------
    # Service-level
    # -----------------------------------------------------------------------

    def delete_config_sync(self) -> "ConfigSyncBatchBuilder":
        """Delete the entire config-sync service configuration."""
        return self.add_delete(self.m.get_config_sync_delete())

    # -----------------------------------------------------------------------
    # Mode
    # -----------------------------------------------------------------------

    def set_mode(self, value: str) -> "ConfigSyncBatchBuilder":
        return self.add_set(self.m.get_mode(value))

    def delete_mode(self) -> "ConfigSyncBatchBuilder":
        return self.add_delete(self.m.get_mode_delete())

    # -----------------------------------------------------------------------
    # Secondary
    # -----------------------------------------------------------------------

    def set_secondary_address(self, address: str) -> "ConfigSyncBatchBuilder":
        return self.add_set(self.m.get_secondary_address(address))

    def delete_secondary_address(self) -> "ConfigSyncBatchBuilder":
        return self.add_delete(self.m.get_secondary_address_delete())

    def set_secondary_key(self, key: str) -> "ConfigSyncBatchBuilder":
        if key == MASKED_SECRET:
            raise ValueError("Secondary key must be the real key, not the masked one")
        return self.add_set(self.m.get_secondary_key(key))

    def delete_secondary_key(self) -> "ConfigSyncBatchBuilder":
        return self.add_delete(self.m.get_secondary_key_delete())

    def set_secondary_port(self, port: str) -> "ConfigSyncBatchBuilder":
        return self.add_set(self.m.get_secondary_port(port))

    def delete_secondary_port(self) -> "ConfigSyncBatchBuilder":
        return self.add_delete(self.m.get_secondary_port_delete())

    def set_secondary_timeout(self, timeout: str) -> "ConfigSyncBatchBuilder":
        return self.add_set(self.m.get_secondary_timeout(timeout))

    def delete_secondary_timeout(self) -> "ConfigSyncBatchBuilder":
        return self.add_delete(self.m.get_secondary_timeout_delete())

    # -----------------------------------------------------------------------
    # Sections
    # -----------------------------------------------------------------------

    def set_section(self, section_name: str) -> "ConfigSyncBatchBuilder":
        """Sync a whole section (e.g. 'firewall', or 'interfaces' with no children)."""
        return self.add_set(self.m.get_section(section_name))

    def delete_section(self, section_name: str) -> "ConfigSyncBatchBuilder":
        """Stop syncing a section, with every child that narrowed it."""
        return self.add_delete(self.m.get_section(section_name))

    def set_section_sub(self, section_name: str, sub_name: str) -> "ConfigSyncBatchBuilder":
        """Narrow a section to one child (e.g. section='interfaces', sub='ethernet')."""
        return self.add_set(self.m.get_section_sub(section_name, sub_name))

    def delete_section_sub(self, section_name: str, sub_name: str) -> "ConfigSyncBatchBuilder":
        """Drop one child of a section."""
        return self.add_delete(self.m.get_section_sub(section_name, sub_name))

    # -----------------------------------------------------------------------
    # Section system login (VyOS 1.5+)
    # -----------------------------------------------------------------------

    def set_section_system_login(self) -> "ConfigSyncBatchBuilder":
        """Narrow section system to user login. Absent on 1.4."""
        return self.add_set(self._versioned_path("system_login", "get_section_system_login"))

    def delete_section_system_login(self) -> "ConfigSyncBatchBuilder":
        """Drop user login from section system. Absent on 1.4."""
        return self.add_delete(self._versioned_path("system_login", "get_section_system_login_delete"))
