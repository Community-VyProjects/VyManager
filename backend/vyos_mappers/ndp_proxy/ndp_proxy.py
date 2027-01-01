"""
NDP Proxy Command Mapper

service ndp-proxy is the same on VyOS 1.4 and 1.5. One class holds the
commands.

Config tree:
  service ndp-proxy/
    route-refresh          (10000-120000 ms, default 30000)
    interface/<IFACE>/
      disable
      enable-router-bit
      timeout              (500-120000 ms, default 500)
      ttl                  (10000-120000 ms, default 30000)
      prefix/<PREFIX>/
        disable
        mode               (static|auto|interface, default static)
        interface          (required for interface mode)
"""

from typing import Any, Dict, List

from vyos_builders.value_checks import choice, interface_name

from ..base import BaseFeatureMapper

BASE = ["service", "ndp-proxy"]

# Numeric bounds from the lab val_help, the same on 1.4 and 1.5; milliseconds.
RANGES: Dict[str, Dict[str, int]] = {
    "route_refresh": {"min": 10000, "max": 120000},
    "interface_timeout": {"min": 500, "max": 120000},
    "interface_ttl": {"min": 10000, "max": 120000},
}

# prefix <p> mode, from the lab ``allowed:`` line (same on 1.4 and 1.5).
PREFIX_MODES = ("static", "auto", "interface")


class NdpProxyMapper(BaseFeatureMapper):
    """Mapper for NDP Proxy commands. Identical on VyOS 1.4 and 1.5."""

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_ndp_proxy_config

        return parse_ndp_proxy_config(self, full_config)

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    def prefix_mode_values(self) -> List[str]:
        return list(PREFIX_MODES)

    # ========================================================================
    # Global Paths
    # ========================================================================

    def get_ndp_proxy_path(self) -> List[str]:
        return BASE[:]

    def get_route_refresh(self, value: str) -> List[str]:
        return BASE + ["route-refresh", value]

    def get_route_refresh_path(self) -> List[str]:
        return BASE + ["route-refresh"]

    # ========================================================================
    # Interface Paths
    # ========================================================================

    def _interface(self, interface: str) -> List[str]:
        return BASE + ["interface", interface_name("interface", interface)]

    def get_interface_path(self, interface: str) -> List[str]:
        return self._interface(interface)

    def get_interface_disable(self, interface: str) -> List[str]:
        return self._interface(interface) + ["disable"]

    def get_interface_enable_router_bit(self, interface: str) -> List[str]:
        return self._interface(interface) + ["enable-router-bit"]

    def get_interface_timeout(self, interface: str, value: str) -> List[str]:
        return self._interface(interface) + ["timeout", value]

    def get_interface_timeout_path(self, interface: str) -> List[str]:
        return self._interface(interface) + ["timeout"]

    def get_interface_ttl(self, interface: str, value: str) -> List[str]:
        return self._interface(interface) + ["ttl", value]

    def get_interface_ttl_path(self, interface: str) -> List[str]:
        return self._interface(interface) + ["ttl"]

    # ========================================================================
    # Prefix Paths
    # ========================================================================

    def get_prefix_path(self, interface: str, prefix: str) -> List[str]:
        return self._interface(interface) + ["prefix", prefix]

    def get_prefix_disable(self, interface: str, prefix: str) -> List[str]:
        return self._interface(interface) + ["prefix", prefix, "disable"]

    def get_prefix_mode(self, interface: str, prefix: str, value: str) -> List[str]:
        return self._interface(interface) + ["prefix", prefix, "mode", choice("prefix mode", value, tuple(self.prefix_mode_values()))]

    def get_prefix_mode_path(self, interface: str, prefix: str) -> List[str]:
        return self._interface(interface) + ["prefix", prefix, "mode"]

    def get_prefix_interface(self, interface: str, prefix: str, value: str) -> List[str]:
        return self._interface(interface) + ["prefix", prefix, "interface", interface_name("prefix interface", value)]

    def get_prefix_interface_path(self, interface: str, prefix: str) -> List[str]:
        return self._interface(interface) + ["prefix", prefix, "interface"]
