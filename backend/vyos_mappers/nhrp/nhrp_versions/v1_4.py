"""VyOS 1.4 NHRP mapper.

Leaf names and the nodes only 1.4 has. Path methods do not re-check the node:
the builder already called ``require_node``. None of the 1.4-only leaves has a
lab validator (all ``type: txt``), so their values go to the device as sent;
the lab commits ``holding-time abc`` and ``map 10.99.0.2/24``.

  cisco-authentication <1-8 bytes, no ASCII whitespace>
  holding-time <txt>
  map <ip>                          (needs nbma-address to commit)
    nbma-address <txt>
    cisco | register                (valueless)
  dynamic-map <ipv4net>             (needs nbma-domain-name to commit)
    nbma-domain-name <fqdn>
  multicast <dynamic|nhs>           (single value: a second set replaces)
  non-caching | shortcut-destination (valueless)
  shortcut-target <net>             (commits bare)
    holding-time <txt>
"""

from typing import List

from ..nhrp import NhrpMapper

# Lab `allowed:` line.
MULTICAST_VALUES = ("dynamic", "nhs")


class NhrpMapperV1_4(NhrpMapper):
    """NHRP mapper for VyOS 1.4."""

    AUTHENTICATION_KEY = "cisco-authentication"
    HOLD_TIME_KEY = "holding-time"
    MAP_PATH = ("map",)
    MAP_NBMA_KEY = "nbma-address"

    # ========================================================================
    # Value lists
    # ========================================================================

    def multicast_values(self) -> List[str]:
        return list(MULTICAST_VALUES)

    def map_nbma_required(self) -> bool:
        return True

    def map_prefix_length(self) -> bool:
        return True

    # ========================================================================
    # Map flags
    # ========================================================================

    def get_map_cisco_path(self, tunnel: str, tunnel_ip: str) -> List[str]:
        return self.get_map_delete_path(tunnel, tunnel_ip) + ["cisco"]

    def get_map_register_path(self, tunnel: str, tunnel_ip: str) -> List[str]:
        return self.get_map_delete_path(tunnel, tunnel_ip) + ["register"]

    # ========================================================================
    # Dynamic map
    # ========================================================================

    def get_dynamic_map_path(self, tunnel: str, network: str) -> List[str]:
        return self.get_tunnel_path(tunnel) + ["dynamic-map", network]

    def get_dynamic_map_nbma_domain_path(self, tunnel: str, network: str, fqdn: str) -> List[str]:
        return self.get_dynamic_map_path(tunnel, network) + ["nbma-domain-name", fqdn]

    def get_dynamic_map_nbma_domain_base_path(self, tunnel: str, network: str) -> List[str]:
        return self.get_dynamic_map_path(tunnel, network) + ["nbma-domain-name"]

    # ========================================================================
    # Flags
    # ========================================================================

    def get_non_caching_path(self, tunnel: str) -> List[str]:
        return self.get_tunnel_path(tunnel) + ["non-caching"]

    def get_shortcut_destination_path(self, tunnel: str) -> List[str]:
        return self.get_tunnel_path(tunnel) + ["shortcut-destination"]

    # ========================================================================
    # Shortcut target
    # ========================================================================

    def get_shortcut_target_path(self, tunnel: str, target: str) -> List[str]:
        return self.get_tunnel_path(tunnel) + ["shortcut-target", target]

    def get_shortcut_target_holding_time_path(self, tunnel: str, target: str, seconds: str) -> List[str]:
        return self.get_shortcut_target_path(tunnel, target) + ["holding-time", seconds]

    def get_shortcut_target_holding_time_base_path(self, tunnel: str, target: str) -> List[str]:
        return self.get_shortcut_target_path(tunnel, target) + ["holding-time"]
