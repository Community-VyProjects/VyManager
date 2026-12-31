"""
NTP Service Batch Builder

Generates VyOS set/delete operations for the NTP service.

Configuration lives under: service ntp

Structure:
  service ntp
    allow-client address <addr>   # Multi-value IPv4/IPv6/CIDR — restrict NTP clients
    interface <name>              # Single value — bind to one interface
    leap-second <value>           # Single value: ignore|smear|system|timezone
    listen-address <addr>         # Multi-value IPv4/IPv6 — bind to specific address(es)
    local-stratum <1-15>          # 1.5 only
    ptp                           # 1.5 only — PTP transport (plain node)
      port <1-65535>
    server <hostname>             # Tag node — upstream NTP server
      interleave                  # 1.5 only
      noselect                    # Presence flag — mark server as unused
      nts                         # Presence flag — enable Network Time Security
      pool                        # Presence flag — treat as NTP pool
      prefer                      # Presence flag — mark as preferred server
      ptp                         # 1.5 only — needs `service ntp ptp`
    source-address <addr>         # 1.5 only — multi-value
    source-interface <name>       # 1.5 only — single value
    timestamp interface <if>      # 1.5 only — tag node
      receive-filter <value>      # all|ntp|ptp|none
    vrf <name>                    # Single value — VRF instance

Version differences:
  The 1.5-only nodes have their path methods on the 1.5 mapper subclass.
  Capabilities and ops read the mapper allowlist, not the version string.
"""

from typing import Dict, Any, List, cast
from vyos_mappers import CommandMapperRegistry
from vyos_builders.base import BatchBuilder
from vyos_mappers.ntp.ntp import NTPMapper


class NTPBatchBuilder(BatchBuilder):
    def __init__(self, version: str):
        super().__init__(version)
        self.m = cast(NTPMapper, CommandMapperRegistry.get_mapper("ntp", version))

    def _versioned_path(self, node: str, method: str, *args: str) -> List[str]:
        """Path of a version-only node; ValueError when this device lacks it."""
        self.m.require_node(node)
        return getattr(self.m, method)(*args)

    def get_capabilities(self) -> Dict[str, Any]:
        nodes = self.m.versioned_nodes()

        return {
            "version": self.version,
            "features": {
                "ntp": {
                    "supported": True,
                    "description": "Network Time Protocol service",
                },
                "allow_client": {
                    "supported": True,
                    "description": "Restrict NTP service to specific client addresses/subnets",
                    "multi_value": True,
                },
                "interface": {
                    "supported": True,
                    "description": "Bind NTP service to one network interface",
                    "multi_value": False,
                },
                "leap_second": {
                    "supported": True,
                    "description": "Leap second handling behavior",
                    "values": self.m.leap_second_values(),
                    "default": "timezone",
                },
                "listen_address": {
                    "supported": True,
                    "description": "Bind NTP service to specific local IP addresses",
                    "multi_value": True,
                },
                "local_stratum": {
                    "supported": "local_stratum" in nodes,
                    "description": "Local reference stratum",
                },
                "ptp": {
                    "supported": "ptp" in nodes,
                    "description": "Precision Time Protocol transport",
                },
                "server": {
                    "supported": True,
                    "description": "Upstream NTP server configuration",
                },
                "server_interleave": {
                    "supported": "server_interleave" in nodes,
                    "description": "Interleaved mode for a server",
                },
                "server_ptp": {
                    "supported": "server_ptp" in nodes,
                    "description": "PTP transport for a server",
                },
                "source_address": {
                    "supported": "source_address" in nodes,
                    "description": "Source addresses for NTP packets",
                    "multi_value": True,
                },
                "source_interface": {
                    "supported": "source_interface" in nodes,
                    "description": "Source interface for NTP packets",
                },
                "vrf": {
                    "supported": True,
                    "description": "Bind NTP service to a VRF instance",
                },
                "timestamp": {
                    "supported": "timestamp" in nodes,
                    "description": "NIC hardware timestamping per interface",
                    "values": self.m.receive_filter_values(),
                },
            },
            "values": {
                "vrf_keywords": self.m.vrf_keywords(),
                "timestamp_interface_keywords": self.m.timestamp_interface_keywords(),
            },
            "ranges": self.m.ranges(),
        }

    # -----------------------------------------------------------------------
    # Global
    # -----------------------------------------------------------------------

    def delete_ntp(self) -> "NTPBatchBuilder":
        """Delete the entire NTP service configuration."""
        return self.add_delete(self.m.get_ntp_delete())

    # -----------------------------------------------------------------------
    # Allow-client address
    # -----------------------------------------------------------------------

    def set_allow_client(self, address: str) -> "NTPBatchBuilder":
        """Allow NTP queries from a specific address or subnet."""
        return self.add_set(self.m.get_allow_client(address))

    def delete_allow_client(self, address: str) -> "NTPBatchBuilder":
        """Remove a specific allow-client address."""
        return self.add_delete(self.m.get_allow_client_delete(address))

    def delete_all_allow_clients(self) -> "NTPBatchBuilder":
        """Remove all allow-client restrictions."""
        return self.add_delete(self.m.get_all_allow_clients_delete())

    # -----------------------------------------------------------------------
    # Interface
    # -----------------------------------------------------------------------

    def set_interface(self, name: str) -> "NTPBatchBuilder":
        """Bind NTP service to an interface (a set replaces the old one)."""
        return self.add_set(self.m.get_interface(name))

    def delete_interface(self) -> "NTPBatchBuilder":
        """Remove the interface binding."""
        return self.add_delete(self.m.get_interface_delete())

    # -----------------------------------------------------------------------
    # Leap-second
    # -----------------------------------------------------------------------

    def set_leap_second(self, value: str) -> "NTPBatchBuilder":
        """Set leap second handling (ignore|smear|system|timezone)."""
        return self.add_set(self.m.get_leap_second(value))

    def delete_leap_second(self) -> "NTPBatchBuilder":
        """Remove leap second setting (reverts to default: timezone)."""
        return self.add_delete(self.m.get_leap_second_delete())

    # -----------------------------------------------------------------------
    # Listen-address
    # -----------------------------------------------------------------------

    def set_listen_address(self, address: str) -> "NTPBatchBuilder":
        """Bind NTP service to a specific local IP address."""
        return self.add_set(self.m.get_listen_address(address))

    def delete_listen_address(self, address: str) -> "NTPBatchBuilder":
        """Remove a specific listen address."""
        return self.add_delete(self.m.get_listen_address_delete(address))

    def delete_all_listen_addresses(self) -> "NTPBatchBuilder":
        """Remove all listen address bindings."""
        return self.add_delete(self.m.get_all_listen_addresses_delete())

    # -----------------------------------------------------------------------
    # Local stratum (VyOS 1.5+)
    # -----------------------------------------------------------------------

    def set_local_stratum(self, value: str) -> "NTPBatchBuilder":
        """Serve local time at this stratum (1-15)."""
        return self.add_set(self._versioned_path("local_stratum", "get_local_stratum", value))

    def delete_local_stratum(self) -> "NTPBatchBuilder":
        """Remove the local stratum."""
        return self.add_delete(self._versioned_path("local_stratum", "get_local_stratum_delete"))

    # -----------------------------------------------------------------------
    # PTP transport (VyOS 1.5+)
    # -----------------------------------------------------------------------

    def set_ptp(self) -> "NTPBatchBuilder":
        """Enable the PTP transport for the NTP service."""
        return self.add_set(self._versioned_path("ptp", "get_ptp"))

    def delete_ptp(self) -> "NTPBatchBuilder":
        """Disable the PTP transport (and drop its port)."""
        return self.add_delete(self._versioned_path("ptp", "get_ptp_delete"))

    def set_ptp_port(self, port: str) -> "NTPBatchBuilder":
        """Set the PTP transport port (1-65535)."""
        return self.add_set(self._versioned_path("ptp", "get_ptp_port", port))

    def delete_ptp_port(self) -> "NTPBatchBuilder":
        """Remove the PTP transport port (PTP stays enabled)."""
        return self.add_delete(self._versioned_path("ptp", "get_ptp_port_delete"))

    # -----------------------------------------------------------------------
    # Server
    # -----------------------------------------------------------------------

    def set_server(self, name: str) -> "NTPBatchBuilder":
        """Add an NTP server entry."""
        return self.add_set(self.m.get_server(name))

    def delete_server(self, name: str) -> "NTPBatchBuilder":
        """Remove an NTP server and all its flags."""
        return self.add_delete(self.m.get_server_delete(name))

    def set_server_interleave(self, name: str) -> "NTPBatchBuilder":
        """Use the interleaved mode for a server (1.5+)."""
        return self.add_set(self._versioned_path("server_interleave", "get_server_interleave", name))

    def delete_server_interleave(self, name: str) -> "NTPBatchBuilder":
        """Remove the interleave flag from a server (1.5+)."""
        return self.add_delete(self._versioned_path("server_interleave", "get_server_interleave", name))

    def set_server_noselect(self, name: str) -> "NTPBatchBuilder":
        """Mark a server as unused (excluded from sync selection)."""
        return self.add_set(self.m.get_server_noselect(name))

    def delete_server_noselect(self, name: str) -> "NTPBatchBuilder":
        """Remove the noselect flag from a server."""
        return self.add_delete(self.m.get_server_noselect(name))

    def set_server_nts(self, name: str) -> "NTPBatchBuilder":
        """Enable Network Time Security (NTS) for a server."""
        return self.add_set(self.m.get_server_nts(name))

    def delete_server_nts(self, name: str) -> "NTPBatchBuilder":
        """Disable Network Time Security (NTS) for a server."""
        return self.add_delete(self.m.get_server_nts(name))

    def set_server_pool(self, name: str) -> "NTPBatchBuilder":
        """Mark a server as an NTP pool."""
        return self.add_set(self.m.get_server_pool(name))

    def delete_server_pool(self, name: str) -> "NTPBatchBuilder":
        """Remove the pool flag from a server."""
        return self.add_delete(self.m.get_server_pool(name))

    def set_server_prefer(self, name: str) -> "NTPBatchBuilder":
        """Mark a server as the preferred time source."""
        return self.add_set(self.m.get_server_prefer(name))

    def delete_server_prefer(self, name: str) -> "NTPBatchBuilder":
        """Remove the prefer flag from a server."""
        return self.add_delete(self.m.get_server_prefer(name))

    def set_server_ptp(self, name: str) -> "NTPBatchBuilder":
        """Use the PTP transport for a server (1.5+, needs `service ntp ptp`)."""
        return self.add_set(self._versioned_path("server_ptp", "get_server_ptp", name))

    def delete_server_ptp(self, name: str) -> "NTPBatchBuilder":
        """Remove the PTP transport flag from a server (1.5+)."""
        return self.add_delete(self._versioned_path("server_ptp", "get_server_ptp", name))

    # -----------------------------------------------------------------------
    # Source address / interface (VyOS 1.5+)
    # -----------------------------------------------------------------------

    def set_source_address(self, address: str) -> "NTPBatchBuilder":
        """Add a source address for NTP packets."""
        return self.add_set(self._versioned_path("source_address", "get_source_address", address))

    def delete_source_address(self, address: str) -> "NTPBatchBuilder":
        """Remove one source address."""
        return self.add_delete(
            self._versioned_path("source_address", "get_source_address_delete", address)
        )

    def delete_all_source_addresses(self) -> "NTPBatchBuilder":
        """Remove every source address."""
        return self.add_delete(
            self._versioned_path("source_address", "get_all_source_addresses_delete")
        )

    def set_source_interface(self, name: str) -> "NTPBatchBuilder":
        """Send NTP packets from this interface (a set replaces the old one)."""
        return self.add_set(self._versioned_path("source_interface", "get_source_interface", name))

    def delete_source_interface(self) -> "NTPBatchBuilder":
        """Remove the source interface."""
        return self.add_delete(
            self._versioned_path("source_interface", "get_source_interface_delete")
        )

    # -----------------------------------------------------------------------
    # VRF
    # -----------------------------------------------------------------------

    def set_vrf(self, name: str) -> "NTPBatchBuilder":
        """Bind NTP service to a VRF instance."""
        return self.add_set(self.m.get_vrf(name))

    def delete_vrf(self) -> "NTPBatchBuilder":
        """Remove the VRF binding from the NTP service."""
        return self.add_delete(self.m.get_vrf_delete())

    # -----------------------------------------------------------------------
    # Hardware timestamping (VyOS 1.5+)
    # -----------------------------------------------------------------------

    def delete_timestamp(self) -> "NTPBatchBuilder":
        """Remove hardware timestamping (the bare node the last interface delete leaves)."""
        return self.add_delete(self._versioned_path("timestamp", "get_timestamp_delete"))

    def set_timestamp_interface(self, iface: str) -> "NTPBatchBuilder":
        """Enable hardware timestamping on an interface (or `all`)."""
        return self.add_set(self._versioned_path("timestamp", "get_timestamp_interface", iface))

    def delete_timestamp_interface(self, iface: str) -> "NTPBatchBuilder":
        """Disable hardware timestamping on an interface."""
        return self.add_delete(
            self._versioned_path("timestamp", "get_timestamp_interface_delete", iface)
        )

    def set_timestamp_interface_receive_filter(self, iface: str, value: str) -> "NTPBatchBuilder":
        """Set the NIC receive timestamp filter on an interface (all|ntp|ptp|none)."""
        return self.add_set(
            self._versioned_path("timestamp", "get_timestamp_interface_receive_filter", iface, value)
        )

    def delete_timestamp_interface_receive_filter(self, iface: str) -> "NTPBatchBuilder":
        """Remove the receive timestamp filter from an interface."""
        return self.add_delete(
            self._versioned_path("timestamp", "get_timestamp_interface_receive_filter_delete", iface)
        )
