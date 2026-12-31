"""Broadcast Relay Service Command Mapper.

service broadcast-relay is the same on VyOS 1.4 and 1.5. One class holds the commands.
"""
from typing import Any, Dict, List

from vyos_builders.value_checks import interface_name

from ..base import BaseFeatureMapper

BASE = ["service", "broadcast-relay"]

# Numeric bounds from the lab val_help, the same on 1.4 and 1.5.
RANGES: Dict[str, Dict[str, int]] = {
    "instance_id": {"min": 1, "max": 99},
    "port": {"min": 1, "max": 65535},
}


class BroadcastRelayMapper(BaseFeatureMapper):
    """Mapper for service broadcast-relay. Identical on VyOS 1.4 and 1.5."""

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_broadcast_relay_config

        return parse_broadcast_relay_config(self, full_config)

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    def _id(self, relay_id: str) -> List[str]:
        return BASE + ["id", relay_id]

    # ========================================================================
    # Global service paths
    # ========================================================================

    def get_global_disable(self) -> List[str]:
        return BASE + ["disable"]

    def get_broadcast_relay_delete(self) -> List[str]:
        return list(BASE)

    # ========================================================================
    # Instance paths
    # ========================================================================

    def get_instance(self, relay_id: str) -> List[str]:
        return self._id(relay_id)

    def get_instance_address(self, relay_id: str, address: str) -> List[str]:
        return self._id(relay_id) + ["address", address]

    def get_instance_address_delete(self, relay_id: str) -> List[str]:
        return self._id(relay_id) + ["address"]

    def get_instance_description(self, relay_id: str, description: str) -> List[str]:
        return self._id(relay_id) + ["description", description]

    def get_instance_description_delete(self, relay_id: str) -> List[str]:
        return self._id(relay_id) + ["description"]

    def get_instance_disable(self, relay_id: str) -> List[str]:
        return self._id(relay_id) + ["disable"]

    def get_instance_interface(self, relay_id: str, interface: str) -> List[str]:
        return self._id(relay_id) + ["interface", interface_name("interface", interface)]

    def get_instance_interface_delete(self, relay_id: str, interface: str) -> List[str]:
        return self._id(relay_id) + ["interface", interface_name("interface", interface)]

    def get_instance_interfaces_delete(self, relay_id: str) -> List[str]:
        return self._id(relay_id) + ["interface"]

    def get_instance_port(self, relay_id: str, port: str) -> List[str]:
        return self._id(relay_id) + ["port", port]

    def get_instance_port_delete(self, relay_id: str) -> List[str]:
        return self._id(relay_id) + ["port"]
