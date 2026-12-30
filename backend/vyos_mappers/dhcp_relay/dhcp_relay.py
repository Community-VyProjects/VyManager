"""DHCP Relay Service Command Mapper.

service dhcp-relay is the same on VyOS 1.4 and 1.5. One class holds the commands.
"""
from typing import Any, Dict, List

from vyos_builders.value_checks import interface_name

from ..base import BaseFeatureMapper

BASE = ["service", "dhcp-relay"]

# relay-options relay-agents-packets `allowed:` on both labs.
RELAY_AGENTS_PACKETS_VALUES = ["append", "replace", "forward", "discard"]

# Numeric bounds from the lab val_help, the same on 1.4 and 1.5.
RANGES: Dict[str, Dict[str, int]] = {
    "hop_count": {"min": 1, "max": 255},
    "max_size": {"min": 64, "max": 1400},
}


class DHCPRelayMapper(BaseFeatureMapper):
    """Mapper for service dhcp-relay. Identical on VyOS 1.4 and 1.5."""

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_dhcp_relay_config

        return parse_dhcp_relay_config(self, full_config)

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    # ========================================================================
    # Global service paths
    # ========================================================================

    def get_dhcp_relay_delete(self) -> List[str]:
        return BASE[:]

    def get_global_disable(self) -> List[str]:
        return BASE + ["disable"]

    # ========================================================================
    # Interface paths (multi-value)
    # ========================================================================

    def get_interface(self, interface: str) -> List[str]:
        return BASE + ["interface", interface_name("interface", interface)]

    def get_interfaces_delete(self) -> List[str]:
        return BASE + ["interface"]

    def get_listen_interface(self, interface: str) -> List[str]:
        return BASE + ["listen-interface", interface_name("listen-interface", interface)]

    def get_listen_interfaces_delete(self) -> List[str]:
        return BASE + ["listen-interface"]

    def get_upstream_interface(self, interface: str) -> List[str]:
        return BASE + ["upstream-interface", interface_name("upstream-interface", interface)]

    def get_upstream_interfaces_delete(self) -> List[str]:
        return BASE + ["upstream-interface"]

    # ========================================================================
    # Server paths (multi-value)
    # ========================================================================

    def get_server(self, address: str) -> List[str]:
        return BASE + ["server", address]

    def get_servers_delete(self) -> List[str]:
        return BASE + ["server"]

    # ========================================================================
    # Relay options paths (single-value leaves)
    # ========================================================================

    def get_relay_options_delete(self) -> List[str]:
        return BASE + ["relay-options"]

    def get_hop_count(self, value: str) -> List[str]:
        return BASE + ["relay-options", "hop-count", value]

    def get_hop_count_delete(self) -> List[str]:
        return BASE + ["relay-options", "hop-count"]

    def get_max_size(self, value: str) -> List[str]:
        return BASE + ["relay-options", "max-size", value]

    def get_max_size_delete(self) -> List[str]:
        return BASE + ["relay-options", "max-size"]

    def get_relay_agents_packets(self, policy: str) -> List[str]:
        return BASE + ["relay-options", "relay-agents-packets", policy]

    def get_relay_agents_packets_delete(self) -> List[str]:
        return BASE + ["relay-options", "relay-agents-packets"]

    def relay_agents_packets_values(self) -> List[str]:
        """The relay-agents-packets policies the lab `allowed:` line lists."""
        return list(RELAY_AGENTS_PACKETS_VALUES)
