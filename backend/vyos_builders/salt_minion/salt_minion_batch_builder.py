"""
Salt Minion Service Batch Builder

Generates VyOS set/delete operations under ``service salt-minion``.

The node exists only on VyOS 1.4: every op calls ``require_node`` on the
mapper first, so 1.5 raises ``ValueError``.

Structure:
  service salt-minion
    hash <algo>           # Single value: md5|sha1|sha224|sha256|sha384|sha512 (default: sha256)
    id <name>             # Single value — explicit minion ID (default: hostname)
    interval <minutes>    # Single value: 1-1440 — update interval (default: 60)
    master-key <url>      # Single value — URL for master signature verification
    master <host>         # Multi-value — Salt master hostname(s) or IP(s)
    source-interface <if> # Single value — interface used for connection
"""

from typing import Any, Dict, List, cast

from vyos_builders.base import BatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.salt_minion.salt_minion import (
    INTERVAL_MAX,
    INTERVAL_MIN,
    SALT_MINION_NODE,
    SaltMinionMapper,
)


class SaltMinionBatchBuilder(BatchBuilder):
    def __init__(self, version: str):
        super().__init__(version)
        self.m = cast(SaltMinionMapper, CommandMapperRegistry.get_mapper("salt_minion", version))

    def _versioned_path(self, node: str, method: str, *args: Any) -> List[str]:
        """Path for a node only one VyOS version has; ValueError elsewhere."""
        self.m.require_node(node)
        return getattr(self.m, method)(*args)

    # -----------------------------------------------------------------------
    # Capabilities
    # -----------------------------------------------------------------------

    def get_capabilities(self) -> Dict[str, Any]:
        """Feature flags and value lists, read from the mapper allowlist."""
        supported = SALT_MINION_NODE in self.m.versioned_nodes()
        return {
            "version": self.version,
            "features": {
                "salt_minion": {
                    "supported": supported,
                    "description": "Salt Minion configuration management agent",
                },
                "hash": {
                    "supported": supported,
                    "description": "Hash algorithm used when discovering files on master",
                    "values": self.m.hash_values(),
                    "default": "sha256",
                },
                "id": {
                    "supported": supported,
                    "description": "Explicit minion ID (defaults to hostname if unset)",
                },
                "interval": {
                    "supported": supported,
                    "description": "Interval in minutes between state updates",
                    "range": {"min": INTERVAL_MIN, "max": INTERVAL_MAX},
                    "default": 60,
                },
                "master_key": {
                    "supported": supported,
                    "description": "URL with master signature for auth reply verification",
                },
                "master": {
                    "supported": supported,
                    "description": "Salt master server hostname(s) or IP address(es)",
                    "multi_value": True,
                },
                "source_interface": {
                    "supported": supported,
                    "description": "Network interface used to establish connection to master",
                },
            },
        }

    # -----------------------------------------------------------------------
    # Global
    # -----------------------------------------------------------------------

    def delete_salt_minion(self) -> "SaltMinionBatchBuilder":
        """Delete the entire Salt Minion service configuration."""
        return self.add_delete(self._versioned_path(SALT_MINION_NODE, "get_salt_minion_delete"))

    # -----------------------------------------------------------------------
    # Hash
    # -----------------------------------------------------------------------

    def set_hash(self, value: str) -> "SaltMinionBatchBuilder":
        """Set the hash algorithm for file discovery (md5|sha1|sha224|sha256|sha384|sha512)."""
        return self.add_set(self._versioned_path(SALT_MINION_NODE, "get_hash", value))

    def delete_hash(self) -> "SaltMinionBatchBuilder":
        """Remove the hash setting (reverts to default: sha256)."""
        return self.add_delete(self._versioned_path(SALT_MINION_NODE, "get_hash_delete"))

    # -----------------------------------------------------------------------
    # ID
    # -----------------------------------------------------------------------

    def set_id(self, value: str) -> "SaltMinionBatchBuilder":
        """Set the explicit minion ID."""
        return self.add_set(self._versioned_path(SALT_MINION_NODE, "get_id", value))

    def delete_id(self) -> "SaltMinionBatchBuilder":
        """Remove the explicit minion ID (reverts to hostname)."""
        return self.add_delete(self._versioned_path(SALT_MINION_NODE, "get_id_delete"))

    # -----------------------------------------------------------------------
    # Interval
    # -----------------------------------------------------------------------

    def set_interval(self, value: str) -> "SaltMinionBatchBuilder":
        """Set the update interval in minutes (1-1440)."""
        return self.add_set(self._versioned_path(SALT_MINION_NODE, "get_interval", value))

    def delete_interval(self) -> "SaltMinionBatchBuilder":
        """Remove the interval setting (reverts to default: 60)."""
        return self.add_delete(self._versioned_path(SALT_MINION_NODE, "get_interval_delete"))

    # -----------------------------------------------------------------------
    # Master-key
    # -----------------------------------------------------------------------

    def set_master_key(self, value: str) -> "SaltMinionBatchBuilder":
        """Set the URL for master signature verification."""
        return self.add_set(self._versioned_path(SALT_MINION_NODE, "get_master_key", value))

    def delete_master_key(self) -> "SaltMinionBatchBuilder":
        """Remove the master key URL."""
        return self.add_delete(self._versioned_path(SALT_MINION_NODE, "get_master_key_delete"))

    # -----------------------------------------------------------------------
    # Master
    # -----------------------------------------------------------------------

    def set_master(self, address: str) -> "SaltMinionBatchBuilder":
        """Add a Salt master server (hostname or IP)."""
        return self.add_set(self._versioned_path(SALT_MINION_NODE, "get_master", address))

    def delete_master(self, address: str) -> "SaltMinionBatchBuilder":
        """Remove a specific Salt master server."""
        return self.add_delete(
            self._versioned_path(SALT_MINION_NODE, "get_master_delete", address)
        )

    def delete_all_masters(self) -> "SaltMinionBatchBuilder":
        """Remove all Salt master server entries."""
        return self.add_delete(self._versioned_path(SALT_MINION_NODE, "get_all_masters_delete"))

    # -----------------------------------------------------------------------
    # Source-interface
    # -----------------------------------------------------------------------

    def set_source_interface(self, name: str) -> "SaltMinionBatchBuilder":
        """Set the interface used to establish connection to the master."""
        return self.add_set(self._versioned_path(SALT_MINION_NODE, "get_source_interface", name))

    def delete_source_interface(self) -> "SaltMinionBatchBuilder":
        """Remove the source interface setting."""
        return self.add_delete(
            self._versioned_path(SALT_MINION_NODE, "get_source_interface_delete")
        )
