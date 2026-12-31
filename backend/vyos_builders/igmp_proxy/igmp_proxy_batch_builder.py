"""
IGMP Proxy Batch Builder

Provides all batch operations for IGMP proxy configuration.
No version differences between VyOS 1.4 and 1.5.
"""

from typing import Dict, Any, cast
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.igmp_proxy.igmp_proxy import IgmpProxyMapper
from vyos_builders.base import BatchBuilder


class IgmpProxyBatchBuilder(BatchBuilder):
    """Complete batch builder for IGMP proxy operations."""

    def __init__(self, version: str):
        super().__init__(version)
        self.mapper_key = "igmp_proxy"
        self.mappers = {self.mapper_key: CommandMapperRegistry.get_mapper(self.mapper_key, version)}

    @property
    def m(self) -> IgmpProxyMapper:
        return cast(IgmpProxyMapper, self.mappers[self.mapper_key])

    # ========================================================================
    # Global Operations
    # ========================================================================

    def delete_igmp_proxy(self) -> "IgmpProxyBatchBuilder":
        return self.add_delete(self.m.get_igmp_proxy_path())

    def set_disable(self) -> "IgmpProxyBatchBuilder":
        return self.add_set(self.m.get_disable_path())

    def delete_disable(self) -> "IgmpProxyBatchBuilder":
        return self.add_delete(self.m.get_disable_path())

    def set_disable_quickleave(self) -> "IgmpProxyBatchBuilder":
        return self.add_set(self.m.get_disable_quickleave_path())

    def delete_disable_quickleave(self) -> "IgmpProxyBatchBuilder":
        return self.add_delete(self.m.get_disable_quickleave_path())

    # ========================================================================
    # Interface Operations
    # ========================================================================

    def set_interface(self, interface: str) -> "IgmpProxyBatchBuilder":
        return self.add_set(self.m.get_interface_path(interface))

    def delete_interface(self, interface: str) -> "IgmpProxyBatchBuilder":
        return self.add_delete(self.m.get_interface_path(interface))

    def set_interface_role(self, interface: str, value: str) -> "IgmpProxyBatchBuilder":
        return self.add_set(self.m.get_interface_role(interface, value))

    def delete_interface_role(self, interface: str) -> "IgmpProxyBatchBuilder":
        return self.add_delete(self.m.get_interface_role_path(interface))

    def set_interface_threshold(self, interface: str, value: str) -> "IgmpProxyBatchBuilder":
        return self.add_set(self.m.get_interface_threshold(interface, value))

    def delete_interface_threshold(self, interface: str) -> "IgmpProxyBatchBuilder":
        return self.add_delete(self.m.get_interface_threshold_path(interface))

    def set_interface_alt_subnet(self, interface: str, value: str) -> "IgmpProxyBatchBuilder":
        return self.add_set(self.m.get_interface_alt_subnet(interface, value))

    def delete_interface_alt_subnet(self, interface: str, value: str) -> "IgmpProxyBatchBuilder":
        return self.add_delete(self.m.get_interface_alt_subnet(interface, value))

    def delete_interface_all_alt_subnets(self, interface: str) -> "IgmpProxyBatchBuilder":
        return self.add_delete(self.m.get_interface_alt_subnet_path(interface))

    def set_interface_whitelist(self, interface: str, value: str) -> "IgmpProxyBatchBuilder":
        return self.add_set(self.m.get_interface_whitelist(interface, value))

    def delete_interface_whitelist(self, interface: str, value: str) -> "IgmpProxyBatchBuilder":
        return self.add_delete(self.m.get_interface_whitelist(interface, value))

    def delete_interface_all_whitelists(self, interface: str) -> "IgmpProxyBatchBuilder":
        return self.add_delete(self.m.get_interface_whitelist_path(interface))

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        return {
            "version": self.version,
            "features": {
                "igmp_proxy": {"supported": True, "description": "IGMP Proxy configuration"},
                "disable": {"supported": True, "description": "Disable IGMP proxy"},
                "disable_quickleave": {"supported": True, "description": "Disable quickleave optimization"},
                "interface": {"supported": True, "description": "Interface configuration"},
                "role": {"supported": True, "description": "Interface role (upstream/downstream/disabled)"},
                "threshold": {"supported": True, "description": "TTL threshold"},
                "alt_subnet": {"supported": True, "description": "Alternate source subnets"},
                "whitelist": {"supported": True, "description": "Multicast group whitelist"},
            },
            "values": {"role": self.m.role_values()},
            "ranges": self.m.ranges(),
        }
