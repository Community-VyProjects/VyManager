"""
mDNS Repeater Batch Builder

Generates VyOS set/delete operations for ``service mdns repeater``. The
command tree is the same on VyOS 1.4 and 1.5; the mapper checks each value
and raises ``ValueError`` for one the labs refuse.
"""

from typing import Any, Dict, cast

from vyos_builders.base import BatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.mdns import MdnsMapper


class MdnsBatchBuilder(BatchBuilder):
    def __init__(self, version: str):
        super().__init__(version)
        self.m = cast(MdnsMapper, CommandMapperRegistry.get_mapper("mdns", version))

    def get_capabilities(self) -> Dict[str, Any]:
        """Value lists, bounds and defaults, read from the mapper."""
        m = self.m
        return {
            "values": {"ip_versions": m.ip_versions()},
            "ranges": m.ranges(),
            "defaults": m.defaults(),
        }

    # -----------------------------------------------------------------------
    # Service
    # -----------------------------------------------------------------------

    def delete_mdns(self) -> "MdnsBatchBuilder":
        """The whole ``service mdns`` node (``repeater`` is its only child)."""
        return self.add_delete(self.m.get_mdns_delete())

    # -----------------------------------------------------------------------
    # Flags
    # -----------------------------------------------------------------------

    def set_disable(self) -> "MdnsBatchBuilder":
        return self.add_set(self.m.get_disable())

    def delete_disable(self) -> "MdnsBatchBuilder":
        return self.add_delete(self.m.get_disable())

    def set_vrrp_disable(self) -> "MdnsBatchBuilder":
        return self.add_set(self.m.get_vrrp_disable())

    def delete_vrrp_disable(self) -> "MdnsBatchBuilder":
        return self.add_delete(self.m.get_vrrp_disable())

    # -----------------------------------------------------------------------
    # Interface
    # -----------------------------------------------------------------------

    def set_interface(self, interface: str) -> "MdnsBatchBuilder":
        return self.add_set(self.m.get_interface(interface))

    def delete_interface(self, interface: str) -> "MdnsBatchBuilder":
        return self.add_delete(self.m.get_interface(interface))

    def delete_interfaces(self) -> "MdnsBatchBuilder":
        return self.add_delete(self.m.get_interfaces_delete())

    # -----------------------------------------------------------------------
    # Allowed services
    # -----------------------------------------------------------------------

    def set_allow_service(self, service: str) -> "MdnsBatchBuilder":
        return self.add_set(self.m.get_allow_service(service))

    def delete_allow_service(self, service: str) -> "MdnsBatchBuilder":
        return self.add_delete(self.m.get_allow_service(service))

    def delete_allow_services(self) -> "MdnsBatchBuilder":
        return self.add_delete(self.m.get_allow_services_delete())

    # -----------------------------------------------------------------------
    # Browse domains
    # -----------------------------------------------------------------------

    def set_browse_domain(self, domain: str) -> "MdnsBatchBuilder":
        return self.add_set(self.m.get_browse_domain(domain))

    def delete_browse_domain(self, domain: str) -> "MdnsBatchBuilder":
        return self.add_delete(self.m.get_browse_domain(domain))

    def delete_browse_domains(self) -> "MdnsBatchBuilder":
        return self.add_delete(self.m.get_browse_domains_delete())

    # -----------------------------------------------------------------------
    # Cache entries
    # -----------------------------------------------------------------------

    def set_cache_entries(self, value: str) -> "MdnsBatchBuilder":
        return self.add_set(self.m.get_cache_entries(value))

    def delete_cache_entries(self) -> "MdnsBatchBuilder":
        return self.add_delete(self.m.get_cache_entries_delete())

    # -----------------------------------------------------------------------
    # IP version
    # -----------------------------------------------------------------------

    def set_ip_version(self, value: str) -> "MdnsBatchBuilder":
        return self.add_set(self.m.get_ip_version(value))

    def delete_ip_version(self) -> "MdnsBatchBuilder":
        return self.add_delete(self.m.get_ip_version_delete())
