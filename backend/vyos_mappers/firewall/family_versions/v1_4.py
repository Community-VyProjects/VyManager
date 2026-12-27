"""VyOS 1.4 firewall ipv4/ipv6 mapper.

The non-directional ``ipsec match-ipsec`` and ``match-none`` leaves exist
only on 1.4, and its output chain has no ``ipsec`` node.
"""

from typing import FrozenSet

from ..family import FirewallFamilyMapper


class FirewallFamilyMapperV1_4(FirewallFamilyMapper):
    """Firewall ipv4/ipv6 mapper for VyOS 1.4."""

    def _rule_nodes(self) -> FrozenSet[str]:
        return super()._rule_nodes() | {"ipsec match-ipsec", "ipsec match-none"}

    def _absent_rule_nodes(self, chain: str) -> FrozenSet[str]:
        absent = super()._absent_rule_nodes(chain)
        return absent | {"ipsec"} if chain == "output" else absent
