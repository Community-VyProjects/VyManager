"""LLDP service command mapper.

Config tree (version-only leaves are on the subclasses):
  service lldp
    interface <name|all>
      disable                       (1.4 only, valueless)
      location
        coordinate-based            (needs latitude)
          altitude <integer>
          datum <WGS84|NAD83|MLLW>
          latitude <n.nN|S>
          longitude <n.nE|W>
        elin <10-25 digits>
      mode <disable|rx-tx|tx|rx>    (1.5 only)
    legacy-protocols
      cdp | edp | fdp | sonmp       (valueless)
    management-address <ip>         (multi)
    snmp                            (valueless, needs service snmp)
"""

from typing import Any, Dict, FrozenSet, List, Tuple

from vyos_builders.value_checks import interface_names

from ..base import BaseFeatureMapper

BASE = ["service", "lldp"]

INTERFACE_DISABLE = "interface disable"
INTERFACE_MODE = "interface mode"

# `allowed:` on both labs.
LEGACY_PROTOCOLS = ["cdp", "edp", "fdp", "sonmp"]
DATUM_VALUES = ["WGS84", "NAD83", "MLLW"]


class LLDPMapper(BaseFeatureMapper):
    """LLDP commands both labs share.

    ``interface disable`` lives on ``LLDPMapperV1_4`` and ``interface mode`` on
    ``LLDPMapperV1_5``. ``versioned_nodes`` reports a node when every path
    method under it is on this mapper, so the builder and capabilities never
    read the version string.
    """

    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        INTERFACE_DISABLE: ("get_interface_disable",),
        INTERFACE_MODE: ("get_interface_mode", "get_interface_mode_delete"),
    }

    def versioned_nodes(self) -> FrozenSet[str]:
        """Version-only nodes this device has."""
        return frozenset(
            node
            for node, methods in self._VERSIONED_NODES.items()
            if all(callable(getattr(self, method, None)) for method in methods)
        )

    def require_node(self, node: str) -> None:
        if node not in self.versioned_nodes():
            raise ValueError(f"lldp {node} is not supported on this device")

    # ========================================================================
    # Allowed values (lab templates)
    # ========================================================================

    def legacy_protocols(self) -> List[str]:
        return list(LEGACY_PROTOCOLS)

    def datum_values(self) -> List[str]:
        return list(DATUM_VALUES)

    def mode_values(self) -> List[str]:
        """``interface mode`` values; the node is 1.5-only."""
        return []

    def defaults(self) -> Dict[str, str]:
        """Values lldpd applies to an unset leaf (not written to the tree)."""
        return {"datum": "WGS84", "altitude": "0"}

    # ========================================================================
    # Parse
    # ========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config

        return parse_config(self, full_config)

    # ========================================================================
    # Service
    # ========================================================================

    def get_lldp(self) -> List[str]:
        return list(BASE)

    def get_lldp_delete(self) -> List[str]:
        return list(BASE)

    # ========================================================================
    # Management address (multi)
    # ========================================================================

    def get_management_address(self, ip: str) -> List[str]:
        return BASE + ["management-address", ip]

    def get_management_address_delete(self, ip: str) -> List[str]:
        return BASE + ["management-address", ip]

    def get_all_management_addresses_delete(self) -> List[str]:
        return BASE + ["management-address"]

    # ========================================================================
    # SNMP (valueless)
    # ========================================================================

    def get_snmp(self) -> List[str]:
        return BASE + ["snmp"]

    # ========================================================================
    # Legacy protocols (valueless: cdp, edp, fdp, sonmp)
    # ========================================================================

    def get_legacy_protocol(self, protocol: str) -> List[str]:
        return BASE + ["legacy-protocols", protocol]

    def get_legacy_protocols_delete(self) -> List[str]:
        return BASE + ["legacy-protocols"]

    # ========================================================================
    # Interface (tag node)
    # ========================================================================

    def _interface(self, name: str) -> List[str]:
        return BASE + ["interface", interface_names("interface", name)]

    def get_interface(self, name: str) -> List[str]:
        return self._interface(name)

    def get_interface_delete(self, name: str) -> List[str]:
        return self._interface(name)

    # ========================================================================
    # Interface location: coordinate-based
    # ========================================================================

    def _coordinate(self, name: str) -> List[str]:
        return self._interface(name) + ["location", "coordinate-based"]

    def get_interface_location_coordinate_altitude(self, name: str, value: str) -> List[str]:
        return self._coordinate(name) + ["altitude", value]

    def get_interface_location_coordinate_altitude_delete(self, name: str) -> List[str]:
        return self._coordinate(name) + ["altitude"]

    def get_interface_location_coordinate_datum(self, name: str, value: str) -> List[str]:
        return self._coordinate(name) + ["datum", value]

    def get_interface_location_coordinate_datum_delete(self, name: str) -> List[str]:
        return self._coordinate(name) + ["datum"]

    def get_interface_location_coordinate_latitude(self, name: str, value: str) -> List[str]:
        return self._coordinate(name) + ["latitude", value]

    def get_interface_location_coordinate_latitude_delete(self, name: str) -> List[str]:
        return self._coordinate(name) + ["latitude"]

    def get_interface_location_coordinate_longitude(self, name: str, value: str) -> List[str]:
        return self._coordinate(name) + ["longitude", value]

    def get_interface_location_coordinate_longitude_delete(self, name: str) -> List[str]:
        return self._coordinate(name) + ["longitude"]

    def get_interface_location_coordinate_based_delete(self, name: str) -> List[str]:
        return self._coordinate(name)

    # ========================================================================
    # Interface location: ELIN
    # ========================================================================

    def get_interface_location_elin(self, name: str, value: str) -> List[str]:
        return self._interface(name) + ["location", "elin", value]

    def get_interface_location_elin_delete(self, name: str) -> List[str]:
        return self._interface(name) + ["location", "elin"]

    def get_interface_location_delete(self, name: str) -> List[str]:
        return self._interface(name) + ["location"]
