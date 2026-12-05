"""
DHCPv6 Relay Service Batch Builder

Generates VyOS set/delete operations for the dhcpv6-relay service.

Configuration lives under: service dhcpv6-relay

Structure:
  service dhcpv6-relay
    disable                                       # Disable relay (presence flag)
    max-hop-count <1-255>                         # Max hop count (default: 10)
    use-interface-id-option                       # Enable interface-ID option (presence flag)
    listen-interface <iface>                      # Listen interfaces (tag node)
      address <ipv6>                              # IPv6 address to listen on (one value)
    upstream-interface <iface>                    # Upstream interfaces (tag node)
      address <ipv6>                              # IPv6 server address(es) (multi-value)

The template structure is identical between VyOS 1.4 and 1.5.
Two-argument batch operations encode their values as "interface,address".
"""

from typing import Dict, Any, cast
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.dhcpv6_relay import DHCPv6RelayMapper
from vyos_builders.base import BatchBuilder

# val_help on both labs
MAX_HOP_COUNT_RANGE = {"min": 1, "max": 255}


class DHCPv6RelayBatchBuilder(BatchBuilder):
    def __init__(self, version: str):
        super().__init__(version)
        self.m = cast(DHCPv6RelayMapper, CommandMapperRegistry.get_mapper("dhcpv6_relay", version))

    # -----------------------------------------------------------------------
    # Capabilities
    # -----------------------------------------------------------------------

    def get_capabilities(self) -> Dict[str, Any]:
        return {
            "version": self.version,
            "features": {
                "dhcpv6_relay": {
                    "supported": True,
                    "description": "DHCPv6 Relay Agent service",
                },
                "disable": {
                    "supported": True,
                    "description": "Disable the DHCPv6 relay service",
                },
                "max_hop_count": {
                    "supported": True,
                    "description": "Maximum hop count for which requests are processed",
                    "range": dict(MAX_HOP_COUNT_RANGE),
                    "default": 10,
                },
                "use_interface_id_option": {
                    "supported": True,
                    "description": "Add interface-ID option to relayed packets",
                },
                "listen_interface": {
                    "supported": True,
                    "description": "Interface(s) for the relay agent to listen for client requests",
                },
                "listen_interface_address": {
                    "supported": True,
                    "description": "IPv6 address on the listen interface to accept requests on",
                },
                "upstream_interface": {
                    "supported": True,
                    "description": "Interface(s) for the relay agent to forward requests out",
                },
                "upstream_interface_address": {
                    "supported": True,
                    "description": "IPv6 server address(es) to forward requests to",
                },
            },
        }

    # -----------------------------------------------------------------------
    # Global service operations
    # -----------------------------------------------------------------------

    def set_disable(self) -> "DHCPv6RelayBatchBuilder":
        return self.add_set(self.m.get_global_disable())

    def delete_disable(self) -> "DHCPv6RelayBatchBuilder":
        return self.add_delete(self.m.get_global_disable())

    def delete_dhcpv6_relay(self) -> "DHCPv6RelayBatchBuilder":
        return self.add_delete(self.m.get_dhcpv6_relay_delete())

    def set_use_interface_id_option(self) -> "DHCPv6RelayBatchBuilder":
        return self.add_set(self.m.get_use_interface_id_option())

    def delete_use_interface_id_option(self) -> "DHCPv6RelayBatchBuilder":
        return self.add_delete(self.m.get_use_interface_id_option())

    def set_max_hop_count(self, value: str) -> "DHCPv6RelayBatchBuilder":
        return self.add_set(self.m.get_max_hop_count(value))

    def delete_max_hop_count(self) -> "DHCPv6RelayBatchBuilder":
        return self.add_delete(self.m.get_max_hop_count_delete())

    # -----------------------------------------------------------------------
    # Listen interface operations
    # -----------------------------------------------------------------------

    def set_listen_interface(self, interface: str) -> "DHCPv6RelayBatchBuilder":
        return self.add_set(self.m.get_listen_interface(interface))

    def delete_listen_interface(self, interface: str) -> "DHCPv6RelayBatchBuilder":
        return self.add_delete(self.m.get_listen_interface(interface))

    def delete_listen_interfaces(self) -> "DHCPv6RelayBatchBuilder":
        return self.add_delete(self.m.get_listen_interfaces_delete())

    def set_listen_interface_address(self, interface: str, address: str) -> "DHCPv6RelayBatchBuilder":
        return self.add_set(self.m.get_listen_interface_address(interface, address))

    def delete_listen_interface_address(self, interface: str) -> "DHCPv6RelayBatchBuilder":
        return self.add_delete(self.m.get_listen_interface_address_delete(interface))

    # -----------------------------------------------------------------------
    # Upstream interface operations
    # -----------------------------------------------------------------------

    def set_upstream_interface(self, interface: str) -> "DHCPv6RelayBatchBuilder":
        return self.add_set(self.m.get_upstream_interface(interface))

    def delete_upstream_interface(self, interface: str) -> "DHCPv6RelayBatchBuilder":
        return self.add_delete(self.m.get_upstream_interface(interface))

    def delete_upstream_interfaces(self) -> "DHCPv6RelayBatchBuilder":
        return self.add_delete(self.m.get_upstream_interfaces_delete())

    def set_upstream_interface_address(self, interface: str, address: str) -> "DHCPv6RelayBatchBuilder":
        return self.add_set(self.m.get_upstream_interface_address(interface, address))

    def delete_upstream_interface_address(self, interface: str, address: str) -> "DHCPv6RelayBatchBuilder":
        return self.add_delete(self.m.get_upstream_interface_address(interface, address))

    def delete_upstream_interface_addresses(self, interface: str) -> "DHCPv6RelayBatchBuilder":
        return self.add_delete(self.m.get_upstream_interface_addresses_delete(interface))
