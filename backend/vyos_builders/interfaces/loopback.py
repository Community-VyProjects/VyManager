"""
Loopback Interface Batch Builder

Provides all loopback interface batch operations.
Loopback supports: address, description, ip source-validation, mirror, redirect.
"""

from typing import List, Dict, Any, cast
from vyos_mappers import CommandMapperRegistry
from vyos_builders.base import BatchBuilder
from vyos_mappers.interfaces.loopback import LoopbackInterfaceMapper


class LoopbackInterfaceBuilderMixin(BatchBuilder):
    """Complete batch builder for loopback interface operations."""

    def __init__(self, version: str):
        super().__init__(version)
        self.interface_mapper_key = "interface_loopback"
        self.mappers = {self.interface_mapper_key: CommandMapperRegistry.get_mapper(self.interface_mapper_key, version)}

    # ========================================================================
    # Core Batch Operations
    # ========================================================================

    def add_multiple_sets(self, paths: List[List[str]]) -> "LoopbackInterfaceBuilderMixin":
        for path in paths:
            self.add_set(path)
        return self

    def clear(self) -> None:
        self._operations = []

    def operation_count(self) -> int:
        return len(self._operations)

    def _mapper(self) -> LoopbackInterfaceMapper:
        return cast(LoopbackInterfaceMapper, self.mappers[self.interface_mapper_key])

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        mapper = self._mapper()
        return {
            "version": self.version,
            "features": {
                "address": {"supported": True, "description": "IPv4/IPv6 address assignment"},
                "address_ipv6_network": {
                    "supported": mapper.address_allows_ipv6_network(),
                    "description": "An IPv6 network address (all-zero host bits) is a valid interface address",
                },
                "description": {"supported": True, "description": "Interface description"},
                "ip_source_validation": {"supported": True, "description": "Source validation (strict/loose/disable)"},
                "mirror": {"supported": True, "description": "Mirror ingress/egress traffic"},
                "redirect": {"supported": True, "description": "Redirect incoming packets to destination interface"},
            },
            "values": {
                "source_validation": mapper.source_validation_values(),
            },
        }

    # ========================================================================
    # Basic Interface Operations
    # ========================================================================

    def set_interface_description(self, interface: str, description: str) -> "LoopbackInterfaceBuilderMixin":
        path = self._mapper().get_description(interface, description)
        return self.add_set(path)

    def delete_interface_description(self, interface: str) -> "LoopbackInterfaceBuilderMixin":
        path = self._mapper().get_description_path(interface)
        return self.add_delete(path)

    def set_interface_address(self, interface: str, address: str) -> "LoopbackInterfaceBuilderMixin":
        path = self._mapper().get_address(interface, address)
        return self.add_set(path)

    def delete_interface_address(self, interface: str, address: str) -> "LoopbackInterfaceBuilderMixin":
        path = self._mapper().get_address(interface, address)
        return self.add_delete(path)

    def set_interface(self, interface: str) -> "LoopbackInterfaceBuilderMixin":
        """Create the bare tag node (an interface with no other leaves commits)."""
        return self.add_set(self._mapper().get_interface(interface))

    def delete_interface(self, interface: str) -> "LoopbackInterfaceBuilderMixin":
        path = self._mapper().get_interface(interface)
        return self.add_delete(path)

    # ========================================================================
    # IP Settings
    # ========================================================================

    def set_ip_source_validation(self, interface: str, mode: str) -> "LoopbackInterfaceBuilderMixin":
        path = self._mapper().get_ip_source_validation(interface, mode)
        return self.add_set(path)

    def delete_ip_source_validation(self, interface: str) -> "LoopbackInterfaceBuilderMixin":
        path = self._mapper().get_ip_source_validation_path(interface)
        return self.add_delete(path)

    # ========================================================================
    # Mirror Operations
    # ========================================================================

    def delete_mirror(self, interface: str) -> "LoopbackInterfaceBuilderMixin":
        """Delete the whole ``mirror`` node; a bare ``mirror {}`` still blocks redirect."""
        return self.add_delete(self._mapper().get_mirror_path(interface))

    def set_mirror_ingress(self, interface: str, destination: str) -> "LoopbackInterfaceBuilderMixin":
        path = self._mapper().get_mirror_ingress(interface, destination)
        return self.add_set(path)

    def delete_mirror_ingress(self, interface: str) -> "LoopbackInterfaceBuilderMixin":
        path = self._mapper().get_mirror_ingress_path(interface)
        return self.add_delete(path)

    def set_mirror_egress(self, interface: str, destination: str) -> "LoopbackInterfaceBuilderMixin":
        path = self._mapper().get_mirror_egress(interface, destination)
        return self.add_set(path)

    def delete_mirror_egress(self, interface: str) -> "LoopbackInterfaceBuilderMixin":
        path = self._mapper().get_mirror_egress_path(interface)
        return self.add_delete(path)

    # ========================================================================
    # Redirect Operation
    # ========================================================================

    def set_redirect(self, interface: str, destination: str) -> "LoopbackInterfaceBuilderMixin":
        path = self._mapper().get_redirect(interface, destination)
        return self.add_set(path)

    def delete_redirect(self, interface: str) -> "LoopbackInterfaceBuilderMixin":
        path = self._mapper().get_redirect_path(interface)
        return self.add_delete(path)
