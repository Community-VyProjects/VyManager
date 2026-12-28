"""DNS Dynamic Service Batch Builder.

Generates VyOS set/delete operations for the dns dynamic service (ddclient).

Configuration lives under: service dns dynamic

Structure:
  service dns dynamic
    interval <60-3600>         # Update check interval (default: 300)
    vrf <name>                 # VRF instance
    name <name>                # Named DDNS entry (tagged)
      protocol <protocol>      # ddclient protocol (allowed values from the mapper)
      server <hostname>        # DDNS service server
      username <user>          # Authentication username
      password <pass>          # Authentication password
      host-name <fqdn>         # Hostname(s) to update (multi-value)
      ip-version ipv4|ipv6|both
      address
        interface <iface>      # Get IP from interface
        web                    # Get IP from a web service (bare: ddclient default)
          url <url>            # Get IP from web service
          skip <words>         # Skip words in web response
      description <text>
      ttl <seconds>
      key <keyfile>
      expiry-time <seconds>
      wait-time <seconds>
      zone <zone>

The leaves are the same on VyOS 1.4 and 1.5; the protocol list and the
password length differ and come from the mapper.
"""

from typing import Any, Dict, cast
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.dns_dynamic import DNSDynamicMapper
from vyos_builders.base import BatchBuilder

# val_help on both labs
INTERVAL_RANGE = {"min": 60, "max": 3600}
TTL_RANGE = {"min": 0, "max": 2147483647}
EXPIRY_TIME_RANGE = {"min": 300, "max": 2160000}
WAIT_TIME_RANGE = {"min": 60, "max": 86400}
INTERVAL_DEFAULT = 300


class DNSDynamicBatchBuilder(BatchBuilder):
    def __init__(self, version: str):
        super().__init__(version)
        self.m = cast(DNSDynamicMapper, CommandMapperRegistry.get_mapper("dns_dynamic", version))

    # -----------------------------------------------------------------------
    # Capabilities
    # -----------------------------------------------------------------------

    def get_capabilities(self) -> Dict[str, Any]:
        return {
            "version": self.version,
            "ranges": {
                "interval": dict(INTERVAL_RANGE),
                "ttl": dict(TTL_RANGE),
                "expiry_time": dict(EXPIRY_TIME_RANGE),
                "wait_time": dict(WAIT_TIME_RANGE),
            },
            "defaults": {"interval": INTERVAL_DEFAULT},
            "values": {
                "protocols": self.m.protocol_values(),
                "ip_versions": self.m.ip_version_values(),
                "password_max_length": self.m.password_max_length(),
            },
        }

    # -----------------------------------------------------------------------
    # Global settings
    # -----------------------------------------------------------------------

    def delete_dynamic(self) -> "DNSDynamicBatchBuilder":
        return self.add_delete(self.m.get_dynamic_delete())

    def set_interval(self, value: str) -> "DNSDynamicBatchBuilder":
        return self.add_set(self.m.get_interval(value))

    def delete_interval(self) -> "DNSDynamicBatchBuilder":
        return self.add_delete(self.m.get_interval_delete())

    def set_vrf(self, name: str) -> "DNSDynamicBatchBuilder":
        return self.add_set(self.m.get_vrf(name))

    def delete_vrf(self) -> "DNSDynamicBatchBuilder":
        return self.add_delete(self.m.get_vrf_delete())

    # -----------------------------------------------------------------------
    # Named entries
    # -----------------------------------------------------------------------

    def delete_name(self, name: str) -> "DNSDynamicBatchBuilder":
        return self.add_delete(self.m.get_name_delete(name))

    def set_name_protocol(self, name: str, protocol: str) -> "DNSDynamicBatchBuilder":
        return self.add_set(self.m.get_name_protocol(name, protocol))

    def delete_name_protocol(self, name: str) -> "DNSDynamicBatchBuilder":
        return self.add_delete(self.m.get_name_protocol_delete(name))

    def set_name_server(self, name: str, server: str) -> "DNSDynamicBatchBuilder":
        return self.add_set(self.m.get_name_server(name, server))

    def delete_name_server(self, name: str) -> "DNSDynamicBatchBuilder":
        return self.add_delete(self.m.get_name_server_delete(name))

    def set_name_username(self, name: str, username: str) -> "DNSDynamicBatchBuilder":
        return self.add_set(self.m.get_name_username(name, username))

    def delete_name_username(self, name: str) -> "DNSDynamicBatchBuilder":
        return self.add_delete(self.m.get_name_username_delete(name))

    def set_name_password(self, name: str, password: str) -> "DNSDynamicBatchBuilder":
        return self.add_set(self.m.get_name_password(name, password))

    def delete_name_password(self, name: str) -> "DNSDynamicBatchBuilder":
        return self.add_delete(self.m.get_name_password_delete(name))

    def set_name_hostname(self, name: str, hostname: str) -> "DNSDynamicBatchBuilder":
        return self.add_set(self.m.get_name_hostname(name, hostname))

    def delete_name_hostname(self, name: str, hostname: str) -> "DNSDynamicBatchBuilder":
        return self.add_delete(self.m.get_name_hostname(name, hostname))

    def delete_name_hostnames(self, name: str) -> "DNSDynamicBatchBuilder":
        return self.add_delete(self.m.get_name_hostnames_delete(name))

    def set_name_ip_version(self, name: str, version: str) -> "DNSDynamicBatchBuilder":
        return self.add_set(self.m.get_name_ip_version(name, version))

    def delete_name_ip_version(self, name: str) -> "DNSDynamicBatchBuilder":
        return self.add_delete(self.m.get_name_ip_version_delete(name))

    def set_name_address_interface(self, name: str, iface: str) -> "DNSDynamicBatchBuilder":
        return self.add_set(self.m.get_name_address_interface(name, iface))

    def delete_name_address_interface(self, name: str) -> "DNSDynamicBatchBuilder":
        return self.add_delete(self.m.get_name_address_interface_delete(name))

    def set_name_address_web(self, name: str) -> "DNSDynamicBatchBuilder":
        """Bare `address web`: ddclient uses its default web lookup."""
        return self.add_set(self.m.get_name_address_web(name))

    def delete_name_address_web(self, name: str) -> "DNSDynamicBatchBuilder":
        """The whole `address web` node; deleting url and skip leaves the node behind."""
        return self.add_delete(self.m.get_name_address_web(name))

    def set_name_address_web_url(self, name: str, url: str) -> "DNSDynamicBatchBuilder":
        return self.add_set(self.m.get_name_address_web_url(name, url))

    def delete_name_address_web_url(self, name: str) -> "DNSDynamicBatchBuilder":
        return self.add_delete(self.m.get_name_address_web_url_delete(name))

    def set_name_address_web_skip(self, name: str, skip: str) -> "DNSDynamicBatchBuilder":
        return self.add_set(self.m.get_name_address_web_skip(name, skip))

    def delete_name_address_web_skip(self, name: str) -> "DNSDynamicBatchBuilder":
        return self.add_delete(self.m.get_name_address_web_skip_delete(name))

    def set_name_description(self, name: str, description: str) -> "DNSDynamicBatchBuilder":
        return self.add_set(self.m.get_name_description(name, description))

    def delete_name_description(self, name: str) -> "DNSDynamicBatchBuilder":
        return self.add_delete(self.m.get_name_description_delete(name))

    def set_name_ttl(self, name: str, ttl: str) -> "DNSDynamicBatchBuilder":
        return self.add_set(self.m.get_name_ttl(name, ttl))

    def delete_name_ttl(self, name: str) -> "DNSDynamicBatchBuilder":
        return self.add_delete(self.m.get_name_ttl_delete(name))

    def set_name_key(self, name: str, key: str) -> "DNSDynamicBatchBuilder":
        return self.add_set(self.m.get_name_key(name, key))

    def delete_name_key(self, name: str) -> "DNSDynamicBatchBuilder":
        return self.add_delete(self.m.get_name_key_delete(name))

    def set_name_expiry_time(self, name: str, value: str) -> "DNSDynamicBatchBuilder":
        return self.add_set(self.m.get_name_expiry_time(name, value))

    def delete_name_expiry_time(self, name: str) -> "DNSDynamicBatchBuilder":
        return self.add_delete(self.m.get_name_expiry_time_delete(name))

    def set_name_wait_time(self, name: str, value: str) -> "DNSDynamicBatchBuilder":
        return self.add_set(self.m.get_name_wait_time(name, value))

    def delete_name_wait_time(self, name: str) -> "DNSDynamicBatchBuilder":
        return self.add_delete(self.m.get_name_wait_time_delete(name))

    def set_name_zone(self, name: str, zone: str) -> "DNSDynamicBatchBuilder":
        return self.add_set(self.m.get_name_zone(name, zone))

    def delete_name_zone(self, name: str) -> "DNSDynamicBatchBuilder":
        return self.add_delete(self.m.get_name_zone_delete(name))
