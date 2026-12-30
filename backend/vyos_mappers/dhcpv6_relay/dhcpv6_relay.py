"""DHCPv6 Relay Service Command Mapper.

service dhcpv6-relay is the same on VyOS 1.4 and 1.5. One class holds the commands.
"""
from typing import Any, Dict, List

from vyos_builders.value_checks import interface_name

from ..base import BaseFeatureMapper

BASE = ["service", "dhcpv6-relay"]

# Numeric bounds from the lab val_help, the same on 1.4 and 1.5.
RANGES: Dict[str, Dict[str, int]] = {
    "max_hop_count": {"min": 1, "max": 255},
}


class DHCPv6RelayMapper(BaseFeatureMapper):
    """Mapper for service dhcpv6-relay. Identical on VyOS 1.4 and 1.5."""

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_dhcpv6_relay_config

        return parse_dhcpv6_relay_config(self, full_config)

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    # ========================================================================
    # Global service paths
    # ========================================================================

    def get_dhcpv6_relay_delete(self) -> List[str]:
        return BASE[:]

    def get_global_disable(self) -> List[str]:
        return BASE + ["disable"]

    def get_use_interface_id_option(self) -> List[str]:
        return BASE + ["use-interface-id-option"]

    def get_max_hop_count(self, value: str) -> List[str]:
        return BASE + ["max-hop-count", value]

    def get_max_hop_count_delete(self) -> List[str]:
        return BASE + ["max-hop-count"]

    # ========================================================================
    # Listen interface paths (tag node with one optional address)
    # ========================================================================

    def get_listen_interface(self, interface: str) -> List[str]:
        return BASE + ["listen-interface", interface_name("listen-interface", interface)]

    def get_listen_interfaces_delete(self) -> List[str]:
        return BASE + ["listen-interface"]

    def get_listen_interface_address(self, interface: str, address: str) -> List[str]:
        return self.get_listen_interface(interface) + ["address", address]

    def get_listen_interface_address_delete(self, interface: str) -> List[str]:
        return self.get_listen_interface(interface) + ["address"]

    # ========================================================================
    # Upstream interface paths (tag node with multi-value address)
    # ========================================================================

    def get_upstream_interface(self, interface: str) -> List[str]:
        return BASE + ["upstream-interface", interface_name("upstream-interface", interface)]

    def get_upstream_interfaces_delete(self) -> List[str]:
        return BASE + ["upstream-interface"]

    def get_upstream_interface_address(self, interface: str, address: str) -> List[str]:
        return self.get_upstream_interface(interface) + ["address", address]

    def get_upstream_interface_addresses_delete(self, interface: str) -> List[str]:
        return self.get_upstream_interface(interface) + ["address"]
