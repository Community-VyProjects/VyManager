"""VyOS 1.4 DHCPv6 server mapper.

On 1.4 the shared-network options sit under ``common-options`` (name-server,
domain-search and info-refresh-time only), the subnet options sit directly on
the subnet, the static-mapping client identifier is ``identifier``, and these
nodes exist only here (lab template tree)::

  subnet <s> address-range start <ip> stop <ip>      stop single, required
  subnet <s> address-range prefix <ipv6net> [temporary]
  subnet <s> prefix-delegation start <ip> stop <ip>   stop single, required
  subnet <s> prefix-delegation start <ip> prefix-length <32-64>

Path methods do not re-check the node: the builder already called
``require_node``.
"""

from typing import Dict, List, Tuple

from ..dhcpv6_server import SHARED_NETWORK, SUBNET, DHCPv6ServerMapper

# Lab `numeric --range` validators of the 1.4-only leaves.
RANGES_V1_4: Dict[str, Dict[str, int]] = {
    "pd_start_prefix_length": {"min": 32, "max": 64},
}


class DHCPv6ServerMapperV1_4(DHCPv6ServerMapper):
    """VyOS 1.4 DHCPv6 server mapper."""

    OPTION_CONTAINERS: Dict[str, Tuple[str, ...]] = {
        SHARED_NETWORK: ("common-options",),
        SUBNET: (),
    }
    DUID_LEAF = "identifier"
    DUID_PATTERN = r"([0-9A-Fa-f]{1,2}[:])*([0-9A-Fa-f]{1,2})"
    MAPPING_PATTERN = r"[-_a-zA-Z0-9.]+"

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {**super().ranges(), **{key: dict(b) for key, b in RANGES_V1_4.items()}}

    # ========================================================================
    # Address ranges (address-range start/stop and prefix)
    # ========================================================================

    def get_subnet_addr_range_start(self, name: str, subnet: str, start: str) -> List[str]:
        return self.get_subnet(name, subnet) + ["address-range", "start", start]

    def get_subnet_addr_range_start_stop(
        self, name: str, subnet: str, start: str, stop: str
    ) -> List[str]:
        return self.get_subnet_addr_range_start(name, subnet, start) + ["stop", stop]

    def get_subnet_addr_range_prefix(self, name: str, subnet: str, prefix: str) -> List[str]:
        return self.get_subnet(name, subnet) + ["address-range", "prefix", prefix]

    def get_subnet_addr_range_prefix_temporary(self, name: str, subnet: str, prefix: str) -> List[str]:
        return self.get_subnet_addr_range_prefix(name, subnet, prefix) + ["temporary"]

    # ========================================================================
    # Prefix delegation (prefix-delegation start)
    # ========================================================================

    def get_subnet_pd_start(self, name: str, subnet: str, start: str) -> List[str]:
        return self.get_subnet(name, subnet) + ["prefix-delegation", "start", start]

    def get_subnet_pd_start_stop(self, name: str, subnet: str, start: str, stop: str) -> List[str]:
        return self.get_subnet_pd_start(name, subnet, start) + ["stop", stop]

    def get_subnet_pd_start_prefix_length(
        self, name: str, subnet: str, start: str, length: str
    ) -> List[str]:
        return self.get_subnet_pd_start_prefix_length_delete(name, subnet, start) + [length]

    def get_subnet_pd_start_prefix_length_delete(self, name: str, subnet: str, start: str) -> List[str]:
        return self.get_subnet_pd_start(name, subnet, start) + ["prefix-length"]
