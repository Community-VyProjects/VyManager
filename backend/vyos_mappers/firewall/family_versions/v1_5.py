"""VyOS 1.5 firewall ipv4/ipv6 mapper; a rolling string is 1.5.

1.5 adds the ``output raw`` and ``prerouting raw`` base chains, the rule
nodes in ``_V15_RULE_NODES``, directional IPsec matches and
``disable-conntrack`` on the filter base chains.
"""

from typing import Dict, FrozenSet, Mapping, Tuple

from ..family import FirewallFamilyMapper

_FILTER_CHAINS = ("forward", "input", "output")
_RAW_CHAINS: Mapping[str, Tuple[str, ...]] = {
    "output_raw": ("output", "raw"),
    "prerouting_raw": ("prerouting", "raw"),
}

_V15_RULE_NODES: FrozenSet[str] = frozenset({
    "source geoip asn",
    "source group remote-group",
    "source mac-address-mask",
    "destination geoip asn",
    "destination group remote-group",
    "destination mac-address-mask",
    "fib",
    "fib lookup",
    "fib match",
    "fib match route-type",
    "gre",
    "gre flags",
    "gre flags checksum",
    "gre flags checksum unset",
    "gre flags key",
    "gre flags key unset",
    "gre flags sequence",
    "gre flags sequence unset",
    "gre inner-proto",
    "gre key",
    "gre version",
    "ipsec match-ipsec-in",
    "ipsec match-ipsec-out",
    "ipsec match-none-in",
    "ipsec match-none-out",
    "last-used",
    "set",
    "set connection-mark",
    "set dscp",
    "set mark",
    "set tcp-mss",
})

_IPSEC_IN = frozenset({"ipsec match-ipsec-in", "ipsec match-none-in"})
_IPSEC_OUT = frozenset({"ipsec match-ipsec-out", "ipsec match-none-out"})

# Rule nodes neither raw chain has (find of node.def); both run before connection tracking.
_RAW_ABSENT = frozenset({
    "connection-mark",
    "connection-status",
    "conntrack-helper",
    "destination group remote-group",
    "gre",
    "mark",
    "offload-target",
    "packet-length",
    "packet-length-exclude",
    "packet-type",
    "source group remote-group",
    "state",
    "synproxy",
})
# Only the IPv4 raw chains lack the dynamic group match.
_RAW_ABSENT_IPV4 = frozenset({"source group dynamic-address-group", "destination group dynamic-address-group"})

_RAW_ACTIONS = ("accept", "drop", "reject", "continue", "return", "jump", "queue", "notrack")

_V15_RANGES: Mapping[str, Mapping[str, int]] = {
    "source geoip asn": {"min": 1, "max": 4294967294},
    "destination geoip asn": {"min": 1, "max": 4294967294},
    "gre key": {"min": 0, "max": 4294967295},
    "set connection-mark": {"min": 0, "max": 2147483647},
    "set dscp": {"min": 0, "max": 63},
    "set mark": {"min": 1, "max": 2147483647},
    "set tcp-mss": {"min": 500, "max": 1460},
}


class FirewallFamilyMapperV1_5(FirewallFamilyMapper):
    """Firewall ipv4/ipv6 mapper for VyOS 1.5 and rolling."""

    def base_chains(self) -> Mapping[str, Tuple[str, ...]]:
        return {**super().base_chains(), **_RAW_CHAINS}

    def _rule_nodes(self) -> FrozenSet[str]:
        return super()._rule_nodes() | _V15_RULE_NODES | {f"set {self.hop_leaf}"}

    def _absent_rule_nodes(self, chain: str) -> FrozenSet[str]:
        if chain in _RAW_CHAINS:
            raw = _RAW_ABSENT | (_RAW_ABSENT_IPV4 if self.family == "ipv4" else frozenset())
            if chain == "output_raw":
                return raw | _IPSEC_IN | {"inbound-interface", "jump-target"}
            return raw | _IPSEC_OUT | {"outbound-interface", "set connection-mark"}
        absent = super()._absent_rule_nodes(chain)
        if chain == "input":
            return absent | _IPSEC_OUT | {"set"}
        if chain == "output":
            return absent | _IPSEC_IN
        return absent

    def chain_nodes(self, chain: str) -> FrozenSet[str]:
        if chain == "prerouting_raw":
            return super().chain_nodes(chain) - {"default-log"} | {"default-jump-target"}
        if chain in _FILTER_CHAINS:
            return super().chain_nodes(chain) | {"disable-conntrack"}
        return super().chain_nodes(chain)

    def action_values(self, chain: str) -> Tuple[str, ...]:
        if chain not in _RAW_CHAINS:
            return super().action_values(chain)
        # ``jump`` needs its target leaf, which output raw does not have.
        has_target = "jump-target" in self.rule_nodes(chain)
        return tuple(action for action in _RAW_ACTIONS if action != "jump" or has_target)

    def rule_values(self) -> Dict[str, Tuple[str, ...]]:
        values = super().rule_values()
        return {
            **values,
            # The completion list leaves rtsp out; the validator takes it.
            "conntrack-helper": (*values["conntrack-helper"], "rtsp"),
            "fib lookup": ("source-address", "destination-address"),
            "fib match route-type": (
                "local", "unicast", "broadcast", "multicast", "anycast", "blackhole", "unreachable", "prohibit",
            ),
            "gre version": ("gre", "pptp"),
            # The leaf also takes an ethertype number.
            "gre inner-proto": ("ip", "ip6", "arp", "802.1q", "802.1ad", "gretap"),
        }

    def port_protocols(self) -> Tuple[str, ...]:
        return (*super().port_protocols(), "6", "17")

    def tcp_protocols(self) -> Tuple[str, ...]:
        return (*super().tcp_protocols(), "6")

    def gre_protocols(self) -> Tuple[str, ...]:
        return ("gre", "47")

    def ranges(self) -> Dict[str, Mapping[str, int]]:
        return {**super().ranges(), **_V15_RANGES, f"set {self.hop_leaf}": {"min": 0, "max": 255}}

