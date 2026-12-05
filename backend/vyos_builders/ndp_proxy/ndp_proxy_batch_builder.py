"""
NDP Proxy Batch Builder

Provides all batch operations for NDP proxy configuration.
No version differences between VyOS 1.4 and 1.5.

Config tree:
  service ndp-proxy/
    route-refresh          (10000-120000 ms, default 30000)
    interface/<IFACE>/
      disable
      enable-router-bit
      timeout              (500-120000 ms, default 500)
      ttl                  (10000-120000 ms, default 30000)
      prefix/<PREFIX>/
        disable
        mode               (static|auto|interface)
        interface          (iface name, required for interface mode)
"""

from typing import Dict, Any, cast
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.ndp_proxy import NdpProxyMapper
from vyos_builders.base import BatchBuilder


class NdpProxyBatchBuilder(BatchBuilder):
    """Complete batch builder for NDP proxy operations."""

    def __init__(self, version: str):
        super().__init__(version)
        self.m = cast(
            NdpProxyMapper,
            CommandMapperRegistry.get_mapper("ndp_proxy", version),
        )

    # ========================================================================
    # Global Operations
    # ========================================================================

    def delete_ndp_proxy(self) -> "NdpProxyBatchBuilder":
        """Delete service ndp-proxy, bare node included."""
        return self.add_delete(self.m.get_ndp_proxy_path())

    def set_route_refresh(self, value: str) -> "NdpProxyBatchBuilder":
        return self.add_set(self.m.get_route_refresh(value))

    def delete_route_refresh(self) -> "NdpProxyBatchBuilder":
        return self.add_delete(self.m.get_route_refresh_path())

    # ========================================================================
    # Interface Operations
    # ========================================================================

    def set_interface(self, interface: str) -> "NdpProxyBatchBuilder":
        return self.add_set(self.m.get_interface_path(interface))

    def delete_interface(self, interface: str) -> "NdpProxyBatchBuilder":
        return self.add_delete(self.m.get_interface_path(interface))

    def set_interface_disable(self, interface: str) -> "NdpProxyBatchBuilder":
        return self.add_set(self.m.get_interface_disable(interface))

    def delete_interface_disable(self, interface: str) -> "NdpProxyBatchBuilder":
        return self.add_delete(self.m.get_interface_disable(interface))

    def set_interface_enable_router_bit(self, interface: str) -> "NdpProxyBatchBuilder":
        return self.add_set(self.m.get_interface_enable_router_bit(interface))

    def delete_interface_enable_router_bit(self, interface: str) -> "NdpProxyBatchBuilder":
        return self.add_delete(self.m.get_interface_enable_router_bit(interface))

    def set_interface_timeout(self, interface: str, value: str) -> "NdpProxyBatchBuilder":
        return self.add_set(self.m.get_interface_timeout(interface, value))

    def delete_interface_timeout(self, interface: str) -> "NdpProxyBatchBuilder":
        return self.add_delete(self.m.get_interface_timeout_path(interface))

    def set_interface_ttl(self, interface: str, value: str) -> "NdpProxyBatchBuilder":
        return self.add_set(self.m.get_interface_ttl(interface, value))

    def delete_interface_ttl(self, interface: str) -> "NdpProxyBatchBuilder":
        return self.add_delete(self.m.get_interface_ttl_path(interface))

    # ========================================================================
    # Prefix Operations
    # ========================================================================

    def set_prefix(self, interface: str, prefix: str) -> "NdpProxyBatchBuilder":
        return self.add_set(self.m.get_prefix_path(interface, prefix))

    def delete_prefix(self, interface: str, prefix: str) -> "NdpProxyBatchBuilder":
        return self.add_delete(self.m.get_prefix_path(interface, prefix))

    def set_prefix_disable(self, interface: str, prefix: str) -> "NdpProxyBatchBuilder":
        return self.add_set(self.m.get_prefix_disable(interface, prefix))

    def delete_prefix_disable(self, interface: str, prefix: str) -> "NdpProxyBatchBuilder":
        return self.add_delete(self.m.get_prefix_disable(interface, prefix))

    def set_prefix_mode(self, interface: str, prefix: str, value: str) -> "NdpProxyBatchBuilder":
        return self.add_set(self.m.get_prefix_mode(interface, prefix, value))

    def delete_prefix_mode(self, interface: str, prefix: str) -> "NdpProxyBatchBuilder":
        return self.add_delete(self.m.get_prefix_mode_path(interface, prefix))

    def set_prefix_interface(self, interface: str, prefix: str, value: str) -> "NdpProxyBatchBuilder":
        return self.add_set(self.m.get_prefix_interface(interface, prefix, value))

    def delete_prefix_interface(self, interface: str, prefix: str) -> "NdpProxyBatchBuilder":
        return self.add_delete(self.m.get_prefix_interface_path(interface, prefix))

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        # Ranges and defaults are the lab node.def val_help/help on both versions.
        return {
            "version": self.version,
            "features": {
                "ndp_proxy": {"supported": True, "description": "NDP Proxy configuration"},
                "route_refresh": {
                    "supported": True,
                    "description": "IPv6 route refresh interval in ms",
                    "range": {"min": 10000, "max": 120000},
                    "default": 30000,
                },
                "interface": {"supported": True, "description": "Listener interface configuration"},
                "interface_disable": {"supported": True, "description": "Disable an interface instance"},
                "interface_enable_router_bit": {"supported": True, "description": "Enable router bit in Neighbor Advertisement messages"},
                "interface_timeout": {
                    "supported": True,
                    "description": "NA response timeout in ms",
                    "range": {"min": 500, "max": 120000},
                    "default": 500,
                },
                "interface_ttl": {
                    "supported": True,
                    "description": "Proxy entry cache TTL in ms",
                    "range": {"min": 10000, "max": 120000},
                    "default": 30000,
                },
                "prefix": {"supported": True, "description": "IPv6 prefix/address for NDP proxy"},
                "prefix_disable": {"supported": True, "description": "Disable a prefix instance"},
                "prefix_mode": {"supported": True, "description": "Proxy mode: static, auto, or interface"},
                "prefix_interface": {"supported": True, "description": "Forwarding interface (required for interface mode)"},
            },
        }
