"""VyOS 1.5 NHRP mapper.

Leaf names and the nodes only 1.5 has. Path methods do not re-check the node:
the builder already called ``require_node``.

  authentication <1-8 bytes, no ASCII whitespace>
  holdtime <1-65000>
  map tunnel-ip <ipv4>              (commits bare)
    nbma <ipv4|local>
  multicast <dynamic|ipv4|ipv6>     (multi)
  mtu <68-16000>
  network-id <1-4294967295>         (the commit checks it, not the template)
  nhs tunnel-ip <ipv4|dynamic>      (commits bare)
    nbma <ipv4|ipv6>                (multi)
  registration-no-unique            (valueless)

The templates' address validator also passes IPv6 on the map and on the NHS
tunnel IP, but FRR rejects that commit, so those are IPv4 only here.
"""

from typing import Dict, List

from vyos_builders.value_checks import ip_address, ipv4_address, padded_number

from ..nhrp import NhrpMapper

# Lab `allowed:` lines.
MULTICAST_VALUES = ("dynamic",)
MAP_NBMA_VALUES = ("local",)
NHS_TUNNEL_IP_VALUES = ("dynamic",)

# Integer ranges the lab enforces (template validator or commit).
RANGES: Dict[str, Dict[str, int]] = {
    "holding_time": {"min": 1, "max": 65000},
    "mtu": {"min": 68, "max": 16000},
    "network_id": {"min": 1, "max": 4294967295},
}


class NhrpMapperV1_5(NhrpMapper):
    """NHRP mapper for VyOS 1.5."""

    AUTHENTICATION_KEY = "authentication"
    HOLD_TIME_KEY = "holdtime"
    MAP_PATH = ("map", "tunnel-ip")
    MAP_NBMA_KEY = "nbma"

    # ========================================================================
    # Value lists and ranges
    # ========================================================================

    def multicast_values(self) -> List[str]:
        return list(MULTICAST_VALUES)

    def multicast_multi(self) -> bool:
        return True

    def multicast_address(self) -> bool:
        return True

    def map_nbma_values(self) -> List[str]:
        return list(MAP_NBMA_VALUES)

    def typed_addresses(self) -> bool:
        return True

    def nhs_tunnel_ip_values(self) -> List[str]:
        return list(NHS_TUNNEL_IP_VALUES)

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    # ========================================================================
    # Value checks
    # ========================================================================

    def _map_tunnel_ip(self, tunnel_ip: str) -> str:
        return ipv4_address("Map tunnel IP", tunnel_ip)

    def _map_nbma(self, nbma: str) -> str:
        return nbma if nbma in MAP_NBMA_VALUES else ipv4_address("Map NBMA address", nbma)

    # ========================================================================
    # NHS
    # ========================================================================

    def get_nhs_path(self, tunnel: str, tunnel_ip: str) -> List[str]:
        if tunnel_ip not in NHS_TUNNEL_IP_VALUES:
            ipv4_address("NHS tunnel IP", tunnel_ip)
        return self.get_nhs_delete_path(tunnel, tunnel_ip)

    def get_nhs_delete_path(self, tunnel: str, tunnel_ip: str) -> List[str]:
        return self.get_nhs_base_path(tunnel) + ["tunnel-ip", tunnel_ip]

    def get_nhs_nbma_path(self, tunnel: str, tunnel_ip: str, nbma: str) -> List[str]:
        return self.get_nhs_path(tunnel, tunnel_ip) + ["nbma", ip_address("NHS NBMA address", nbma)]

    def get_nhs_nbma_delete_path(self, tunnel: str, tunnel_ip: str, nbma: str) -> List[str]:
        return self.get_nhs_nbma_base_path(tunnel, tunnel_ip) + [nbma]

    def get_nhs_nbma_base_path(self, tunnel: str, tunnel_ip: str) -> List[str]:
        return self.get_nhs_delete_path(tunnel, tunnel_ip) + ["nbma"]

    def get_nhs_base_path(self, tunnel: str) -> List[str]:
        return self.get_tunnel_path(tunnel) + ["nhs"]

    # ========================================================================
    # MTU
    # ========================================================================

    def get_mtu_path(self, tunnel: str, mtu: str) -> List[str]:
        return self.get_mtu_base_path(tunnel) + [padded_number("MTU", mtu, RANGES["mtu"])]

    def get_mtu_base_path(self, tunnel: str) -> List[str]:
        return self.get_tunnel_path(tunnel) + ["mtu"]

    # ========================================================================
    # Network ID
    # ========================================================================

    def get_network_id_path(self, tunnel: str, network_id: str) -> List[str]:
        return self.get_network_id_base_path(tunnel) + [
            padded_number("Network ID", network_id, RANGES["network_id"])
        ]

    def get_network_id_base_path(self, tunnel: str) -> List[str]:
        return self.get_tunnel_path(tunnel) + ["network-id"]

    # ========================================================================
    # Registration no-unique
    # ========================================================================

    def get_registration_no_unique_path(self, tunnel: str) -> List[str]:
        return self.get_tunnel_path(tunnel) + ["registration-no-unique"]
