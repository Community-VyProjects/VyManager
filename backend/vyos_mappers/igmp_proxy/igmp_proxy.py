"""
IGMP Proxy Command Mapper

Handles command path generation for protocols igmp-proxy configuration.
IGMP Proxy has no version differences between VyOS 1.4 and 1.5.

Config tree:
  protocols igmp-proxy/
    disable
    disable-quickleave
    interface/<IFACE>/
      role           (upstream|downstream|disabled)
      threshold      (1-255)
      alt-subnet     (multi-value, IPv4 prefix)
      whitelist      (multi-value, IPv4 prefix)
"""

from typing import Any, Dict, List

from vyos_builders.value_checks import interface_name

from ..base import BaseFeatureMapper

# Numeric bounds from the lab validators.
RANGES: Dict[str, Dict[str, int]] = {
    "threshold": {"min": 1, "max": 255},
}


class IgmpProxyMapper(BaseFeatureMapper):
    """Mapper for IGMP Proxy commands. Identical on VyOS 1.4 and 1.5."""

    def parse_config(self, full_config: Any) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_igmp_proxy_config

        return parse_igmp_proxy_config(self, full_config)

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    def _base(self) -> List[str]:
        return ["protocols", "igmp-proxy"]

    def _interface(self, interface: str) -> List[str]:
        return self._base() + ["interface", interface_name("interface", interface)]

    # ========================================================================
    # Global Paths
    # ========================================================================

    def get_igmp_proxy_path(self) -> List[str]:
        return self._base()

    def get_disable_path(self) -> List[str]:
        return self._base() + ["disable"]

    def get_disable_quickleave_path(self) -> List[str]:
        return self._base() + ["disable-quickleave"]

    # ========================================================================
    # Interface Paths
    # ========================================================================

    def get_interface_path(self, interface: str) -> List[str]:
        return self._interface(interface)

    def get_interface_role(self, interface: str, value: str) -> List[str]:
        return self._interface(interface) + ["role", value]

    def get_interface_role_path(self, interface: str) -> List[str]:
        return self._interface(interface) + ["role"]

    def get_interface_threshold(self, interface: str, value: str) -> List[str]:
        return self._interface(interface) + ["threshold", value]

    def get_interface_threshold_path(self, interface: str) -> List[str]:
        return self._interface(interface) + ["threshold"]

    def get_interface_alt_subnet(self, interface: str, value: str) -> List[str]:
        return self._interface(interface) + ["alt-subnet", value]

    def get_interface_alt_subnet_path(self, interface: str) -> List[str]:
        return self._interface(interface) + ["alt-subnet"]

    def get_interface_whitelist(self, interface: str, value: str) -> List[str]:
        return self._interface(interface) + ["whitelist", value]

    def get_interface_whitelist_path(self, interface: str) -> List[str]:
        return self._interface(interface) + ["whitelist"]
