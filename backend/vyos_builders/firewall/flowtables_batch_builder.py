"""
Flowtables Batch Builder

Batch operations for ``firewall flowtable``. The tree is the same on 1.4 and
1.5, so ``get_capabilities`` only serves the mapper's value list.
"""

from typing import Any, Dict, cast

from vyos_builders.base import BatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.firewall.flowtables import FlowtablesMapper


class FlowtablesBatchBuilder(BatchBuilder):
    """Batch builder for flowtable operations."""

    def __init__(self, version: str):
        super().__init__(version)
        self.mapper_key = "firewall_flowtables"
        self.mappers = {self.mapper_key: CommandMapperRegistry.get_mapper(self.mapper_key, version)}

    @property
    def m(self) -> FlowtablesMapper:
        return cast(FlowtablesMapper, self.mappers[self.mapper_key])

    # ========================================================================
    # Flowtable Operations
    # ========================================================================

    def set_flowtable(self, name: str) -> "FlowtablesBatchBuilder":
        """Create a flowtable."""
        return self.add_set(self.m.get_flowtable(name))

    def delete_flowtable(self, name: str) -> "FlowtablesBatchBuilder":
        """Delete a flowtable."""
        return self.add_delete(self.m.get_flowtable(name))

    def set_flowtable_description(
        self, name: str, description: str
    ) -> "FlowtablesBatchBuilder":
        """Set flowtable description."""
        return self.add_set(self.m.get_flowtable_description(name, description))

    def delete_flowtable_description(self, name: str) -> "FlowtablesBatchBuilder":
        """Delete flowtable description."""
        return self.add_delete(self.m.get_flowtable_description_path(name))

    def set_flowtable_interface(
        self, name: str, interface: str
    ) -> "FlowtablesBatchBuilder":
        """Add an interface to the flowtable."""
        return self.add_set(self.m.get_flowtable_interface(name, interface))

    def delete_flowtable_interface(
        self, name: str, interface: str
    ) -> "FlowtablesBatchBuilder":
        """Remove an interface from the flowtable."""
        return self.add_delete(self.m.get_flowtable_interface(name, interface))

    def set_flowtable_offload(
        self, name: str, offload_type: str
    ) -> "FlowtablesBatchBuilder":
        """Set flowtable offload type (hardware or software)."""
        return self.add_set(self.m.get_flowtable_offload(name, offload_type))

    def delete_flowtable_offload(self, name: str) -> "FlowtablesBatchBuilder":
        """Delete flowtable offload setting."""
        return self.add_delete(self.m.get_flowtable_offload_path(name))

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        """Offload values, read from the mapper."""
        return {"offload_types": self.m.offload_values()}


__all__ = ["FlowtablesBatchBuilder"]
