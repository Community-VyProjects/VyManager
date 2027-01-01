"""
LLDP Service Batch Builder

Generates VyOS set/delete operations for ``service lldp``.

The version-only leaves (1.4 interface ``disable``, 1.5 interface ``mode``) go
through ``_versioned_path``: the mapper allowlist decides, and a leaf this
device lacks raises ``ValueError``.
"""

from typing import Any, Dict, List, cast

from vyos_builders.base import BatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.lldp import LLDPMapper
from vyos_mappers.lldp.lldp import INTERFACE_DISABLE, INTERFACE_MODE


class LLDPBatchBuilder(BatchBuilder):
    def __init__(self, version: str):
        super().__init__(version)
        self.m = cast(LLDPMapper, CommandMapperRegistry.get_mapper("lldp", version))

    def _versioned_path(self, node: str, method: str, *args: Any) -> List[str]:
        """Path for a leaf only one VyOS version has; ValueError elsewhere."""
        self.m.require_node(node)
        return getattr(self.m, method)(*args)

    def get_capabilities(self) -> Dict[str, Any]:
        """Version-only leaves and value lists, read from the mapper."""
        m = self.m
        nodes = m.versioned_nodes()
        return {
            "version": self.version,
            "features": {
                "interface_mode": INTERFACE_MODE in nodes,
                "interface_disable": INTERFACE_DISABLE in nodes,
            },
            "values": {
                "interface_keywords": m.interface_keywords(),
                "modes": m.mode_values(),
                "datums": m.datum_values(),
                "legacy_protocols": m.legacy_protocols(),
            },
            "defaults": m.defaults(),
        }

    # -----------------------------------------------------------------------
    # Service
    # -----------------------------------------------------------------------

    def set_lldp(self) -> "LLDPBatchBuilder":
        """The bare ``service lldp`` node: runs lldpd with its defaults."""
        return self.add_set(self.m.get_lldp())

    def delete_lldp(self) -> "LLDPBatchBuilder":
        """The whole ``service lldp`` node."""
        return self.add_delete(self.m.get_lldp_delete())

    # -----------------------------------------------------------------------
    # Management address
    # -----------------------------------------------------------------------

    def set_management_address(self, ip: str) -> "LLDPBatchBuilder":
        return self.add_set(self.m.get_management_address(ip))

    def delete_management_address(self, ip: str) -> "LLDPBatchBuilder":
        return self.add_delete(self.m.get_management_address_delete(ip))

    def delete_all_management_addresses(self) -> "LLDPBatchBuilder":
        return self.add_delete(self.m.get_all_management_addresses_delete())

    # -----------------------------------------------------------------------
    # SNMP
    # -----------------------------------------------------------------------

    def set_snmp(self) -> "LLDPBatchBuilder":
        return self.add_set(self.m.get_snmp())

    def delete_snmp(self) -> "LLDPBatchBuilder":
        return self.add_delete(self.m.get_snmp())

    # -----------------------------------------------------------------------
    # Legacy protocols
    # -----------------------------------------------------------------------

    def set_legacy_protocol(self, protocol: str) -> "LLDPBatchBuilder":
        return self.add_set(self.m.get_legacy_protocol(protocol))

    def delete_legacy_protocol(self, protocol: str) -> "LLDPBatchBuilder":
        return self.add_delete(self.m.get_legacy_protocol(protocol))

    def delete_all_legacy_protocols(self) -> "LLDPBatchBuilder":
        """``legacy-protocols`` itself (deleting the last protocol leaves the bare node)."""
        return self.add_delete(self.m.get_legacy_protocols_delete())

    # -----------------------------------------------------------------------
    # Interface
    # -----------------------------------------------------------------------

    def set_interface(self, name: str) -> "LLDPBatchBuilder":
        return self.add_set(self.m.get_interface(name))

    def delete_interface(self, name: str) -> "LLDPBatchBuilder":
        return self.add_delete(self.m.get_interface_delete(name))

    def set_interface_disable(self, name: str) -> "LLDPBatchBuilder":
        return self.add_set(self._versioned_path(INTERFACE_DISABLE, "get_interface_disable", name))

    def delete_interface_disable(self, name: str) -> "LLDPBatchBuilder":
        return self.add_delete(self._versioned_path(INTERFACE_DISABLE, "get_interface_disable", name))

    def set_interface_mode(self, name: str, mode: str) -> "LLDPBatchBuilder":
        return self.add_set(self._versioned_path(INTERFACE_MODE, "get_interface_mode", name, mode))

    def delete_interface_mode(self, name: str) -> "LLDPBatchBuilder":
        return self.add_delete(self._versioned_path(INTERFACE_MODE, "get_interface_mode_delete", name))

    # -----------------------------------------------------------------------
    # Interface location: coordinate-based
    # -----------------------------------------------------------------------

    def set_interface_location_coordinate_altitude(self, name: str, value: str) -> "LLDPBatchBuilder":
        return self.add_set(self.m.get_interface_location_coordinate_altitude(name, value))

    def delete_interface_location_coordinate_altitude(self, name: str) -> "LLDPBatchBuilder":
        return self.add_delete(self.m.get_interface_location_coordinate_altitude_delete(name))

    def set_interface_location_coordinate_datum(self, name: str, value: str) -> "LLDPBatchBuilder":
        return self.add_set(self.m.get_interface_location_coordinate_datum(name, value))

    def delete_interface_location_coordinate_datum(self, name: str) -> "LLDPBatchBuilder":
        return self.add_delete(self.m.get_interface_location_coordinate_datum_delete(name))

    def set_interface_location_coordinate_latitude(self, name: str, value: str) -> "LLDPBatchBuilder":
        return self.add_set(self.m.get_interface_location_coordinate_latitude(name, value))

    def delete_interface_location_coordinate_latitude(self, name: str) -> "LLDPBatchBuilder":
        return self.add_delete(self.m.get_interface_location_coordinate_latitude_delete(name))

    def set_interface_location_coordinate_longitude(self, name: str, value: str) -> "LLDPBatchBuilder":
        return self.add_set(self.m.get_interface_location_coordinate_longitude(name, value))

    def delete_interface_location_coordinate_longitude(self, name: str) -> "LLDPBatchBuilder":
        return self.add_delete(self.m.get_interface_location_coordinate_longitude_delete(name))

    def delete_interface_location_coordinate_based(self, name: str) -> "LLDPBatchBuilder":
        """``coordinate-based`` itself: it cannot stay without latitude."""
        return self.add_delete(self.m.get_interface_location_coordinate_based_delete(name))

    # -----------------------------------------------------------------------
    # Interface location: ELIN
    # -----------------------------------------------------------------------

    def set_interface_location_elin(self, name: str, value: str) -> "LLDPBatchBuilder":
        return self.add_set(self.m.get_interface_location_elin(name, value))

    def delete_interface_location_elin(self, name: str) -> "LLDPBatchBuilder":
        return self.add_delete(self.m.get_interface_location_elin_delete(name))

    def delete_interface_location(self, name: str) -> "LLDPBatchBuilder":
        """``location`` itself (deleting its last leaf leaves the bare node)."""
        return self.add_delete(self.m.get_interface_location_delete(name))
