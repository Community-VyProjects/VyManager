"""VyOS 1.5 WireGuard mapper.

These leaves exist only on 1.5. Path methods do not re-check the node: the
builder already called ``require_node``.

  interfaces wireguard <if> max-dns-retry <1-15>
  interfaces wireguard <if> peer <name> host-name <fqdn>

1.5 verify also commits an interface with no peer, and ``address`` is validated
as ``interface-address`` (1.4: ``ip-host``), which takes an IPv6 network address.
"""

from typing import Dict, List

from vyos_builders.value_checks import number

from ..wireguard import WireGuardMapper

# Lab `numeric --range` validators of the 1.5-only leaves.
RANGES_V1_5: Dict[str, Dict[str, int]] = {
    "max_dns_retry": {"min": 1, "max": 15},
}


class WireGuardMapperV1_5(WireGuardMapper):
    """VyOS 1.5 WireGuard mapper with the 1.5-only leaves."""

    def requires_peer(self) -> bool:
        return False

    def address_allows_ipv6_network(self) -> bool:
        """1.5 validates ``address`` as ``interface-address``, which takes an
        IPv6 network address (``2001:db8::/64``)."""
        return True

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {
            **super().ranges(),
            **{key: dict(bounds) for key, bounds in RANGES_V1_5.items()},
        }

    def get_interface_max_dns_retry(self, interface: str, retries: str) -> List[str]:
        return self.get_interface_path(interface) + [
            "max-dns-retry",
            number("Max DNS retry", retries, RANGES_V1_5["max_dns_retry"]),
        ]

    def get_interface_max_dns_retry_delete(self, interface: str) -> List[str]:
        return self.get_interface_path(interface) + ["max-dns-retry"]

    def get_peer_host_name(self, interface: str, peer: str, hostname: str) -> List[str]:
        return self.get_peer_path(interface, peer) + ["host-name", hostname]

    def get_peer_host_name_delete(self, interface: str, peer: str) -> List[str]:
        return self.get_peer_path(interface, peer) + ["host-name"]
