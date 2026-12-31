"""
Firewall address-family command mapper.

One implementation parameterized by family (ipv4 or ipv6). ``rule_path`` and
``chain_path`` build every command path and check it against the node tables,
so a node the chain, family or version lacks raises ValueError instead of
reaching the device. The tables here hold what both labs have; the nodes,
chains and values only one version has are added in ``family_versions/``.
There is no ``_VERSIONED_NODES`` table: it names the path methods of each node,
and these two methods take the node as an argument.
"""

import re
from typing import Any, Dict, FrozenSet, List, Mapping, Tuple

from vyos_builders.value_checks import choice, interface_names, supported

from ..base import BaseFeatureMapper
from ..ip_protocols import IP_PROTOCOLS, PROTOCOL_KEYWORDS
from ..rule_tree import RuleNumber, tree_set_paths

FAMILIES = ("ipv4", "ipv6")

# Key of every custom chain (``firewall <family> name <chain>``) in the per-chain tables.
NAMED_CHAIN = "name"

# Tag syntax of ``firewall ipv4|ipv6 name <chain>`` on both labs.
CHAIN_NAME_PATTERN = r"[a-zA-Z0-9][\w\-.]*"

# Base chain -> its CLI path below the family.
_BASE_CHAINS: Mapping[str, Tuple[str, ...]] = {
    "forward": ("forward", "filter"),
    "input": ("input", "filter"),
    "output": ("output", "filter"),
}

_SIDE_NODES = (
    "",
    "address",
    "address-mask",
    "fqdn",
    "geoip",
    "geoip country-code",
    "geoip inverse-match",
    "group",
    "group address-group",
    "group domain-group",
    "group dynamic-address-group",
    "group mac-group",
    "group network-group",
    "group port-group",
    "mac-address",
    "port",
)

# Nodes under ``rule <n>`` on both labs, space-joined (find of node.def). The
# family's hop and ICMP nodes are added by ``_rule_nodes``.
_RULE_NODES: FrozenSet[str] = frozenset(
    f"{side} {node}".strip() for side in ("source", "destination") for node in _SIDE_NODES
) | frozenset({
    "action",
    "add-address-to-group",
    "add-address-to-group destination-address",
    "add-address-to-group destination-address address-group",
    "add-address-to-group destination-address timeout",
    "add-address-to-group source-address",
    "add-address-to-group source-address address-group",
    "add-address-to-group source-address timeout",
    "connection-mark",
    "connection-status",
    "connection-status nat",
    "conntrack-helper",
    "description",
    "disable",
    "dscp",
    "dscp-exclude",
    "fragment",
    "fragment match-frag",
    "fragment match-non-frag",
    "inbound-interface",
    "inbound-interface group",
    "inbound-interface name",
    "ipsec",
    "jump-target",
    "limit",
    "limit burst",
    "limit rate",
    "log",
    "log-options",
    "log-options group",
    "log-options level",
    "log-options queue-threshold",
    "log-options snapshot-length",
    "mark",
    "offload-target",
    "outbound-interface",
    "outbound-interface group",
    "outbound-interface name",
    "packet-length",
    "packet-length-exclude",
    "packet-type",
    "protocol",
    "queue",
    "queue-options",
    "recent",
    "recent count",
    "recent time",
    "state",
    "synproxy",
    "synproxy tcp",
    "synproxy tcp mss",
    "synproxy tcp window-scale",
    "tcp",
    "tcp flags",
    "tcp mss",
    "time",
    "time startdate",
    "time starttime",
    "time stopdate",
    "time stoptime",
    "time weekdays",
})

# Rule nodes whose value is an interface match.
INTERFACE_NAME_NODES: FrozenSet[str] = frozenset({"inbound-interface name", "outbound-interface name"})

# Rule nodes a chain lacks on both labs; an entry covers everything below it.
_CHAIN_ABSENT: Mapping[str, FrozenSet[str]] = {
    "forward": frozenset(),
    "input": frozenset({"outbound-interface", "offload-target"}),
    "output": frozenset({"inbound-interface", "offload-target"}),
    NAMED_CHAIN: frozenset(),
}

# Nodes of the chain itself, beside its rules.
_CHAIN_NODES: FrozenSet[str] = frozenset({"default-action", "default-log", "description"})

_ACTIONS = ("accept", "drop", "reject", "continue", "return", "jump", "queue", "offload", "synproxy")
_BASE_DEFAULT_ACTIONS = ("accept", "drop")
_NAMED_DEFAULT_ACTIONS = ("accept", "drop", "reject", "return", "continue", "jump")

STATES = ("established", "new", "related", "invalid")
TCP_FLAGS = ("syn", "ack", "fin", "rst", "psh", "urg", "ecn", "cwr")
WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
# Packets per unit in ``limit rate <n>/<unit>``; the commit refuses 0.
LIMIT_RATE_COUNT = {"min": 1, "max": 4294967295}
LIMIT_RATE_UNITS = ("second", "minute", "hour", "day")
# Bounds of ``<n>`` in ``timeout <n><unit>``, by unit. Set takes any digits; at commit nft
# takes at most eight, and the kernel at most 18446744073 seconds (both labs).
TIMEOUT_RANGES: Mapping[str, Mapping[str, int]] = {
    "s": {"min": 1, "max": 99999999},
    "m": {"min": 1, "max": 99999999},
    "h": {"min": 1, "max": 5124095},
    "d": {"min": 1, "max": 213503},
}

# Country codes of the ``geoip country-code`` validator, the same on both labs.
COUNTRY_CODES = tuple(
    "ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bl bm bn bo bq br bs bt bv bw by "
    "bz ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg eh er es et fi fj fk "
    "fm fo fr ga gb gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir "
    "is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mf mg mh mk "
    "ml mm mn mo mp mq mr ms mt mu mv mw mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm "
    "pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh si sj sk sl sm sn so sr ss st sv sx sy sz tc td tf "
    "tg th tj tk tl tm tn to tr tt tv tw tz ua ug um us uy uz va vc ve vg vi vn vu wf ws ye yt za zm zw".split()
)

_ICMP_TYPE_NAMES: Mapping[str, Tuple[str, ...]] = {
    "ipv4": (
        "echo-reply", "destination-unreachable", "source-quench", "redirect", "echo-request",
        "router-advertisement", "router-solicitation", "time-exceeded", "parameter-problem",
        "timestamp-request", "timestamp-reply", "info-request", "info-reply", "address-mask-request",
        "address-mask-reply",
    ),
    "ipv6": (
        "destination-unreachable", "packet-too-big", "time-exceeded", "echo-request", "echo-reply",
        "mld-listener-query", "mld-listener-report", "mld-listener-reduction", "nd-router-solicit",
        "nd-router-advert", "nd-neighbor-solicit", "nd-neighbor-advert", "nd-redirect", "parameter-problem",
        "router-renumbering", "ind-neighbor-solicit", "ind-neighbor-advert", "mld2-listener-report",
    ),
}

_U31 = 2147483647
_U32 = 4294967295
RULE_NUMBER = {"min": 1, "max": 999999}

# Lab bounds of the numeric rule leaves both versions have.
RULE_RANGES: Mapping[str, Mapping[str, int]] = {
    "connection-mark": {"min": 0, "max": _U31},
    "dscp": {"min": 0, "max": 63},
    "dscp-exclude": {"min": 0, "max": 63},
    "limit burst": {"min": 0, "max": _U32},
    "log-options group": {"min": 0, "max": 65535},
    "log-options queue-threshold": {"min": 0, "max": 65535},
    "log-options snapshot-length": {"min": 0, "max": 9000},
    "mark": {"min": 0, "max": _U31},
    "packet-length": {"min": 1, "max": 65535},
    "packet-length-exclude": {"min": 1, "max": 65535},
    "queue": {"min": 0, "max": 65535},
    "recent count": {"min": 1, "max": 255},
    "synproxy tcp mss": {"min": 501, "max": 65535},
    "synproxy tcp window-scale": {"min": 1, "max": 14},
    "tcp mss": {"min": 1, "max": 16384},
}

# ttl, hop-limit, and the ICMP type and code.
BYTE_RANGE: Mapping[str, int] = {"min": 0, "max": 255}
# The numeric form of ``gre inner-proto``. Not in ``ranges()``: the leaf takes names and hex text too.
ETHERTYPE: Mapping[str, int] = {"min": 0, "max": 65535}

# The ``set`` leaves both families and the bridge have on 1.5; ``set ttl|hop-limit`` takes BYTE_RANGE.
SET_RANGES: Mapping[str, Mapping[str, int]] = {
    "set connection-mark": {"min": 0, "max": _U31},
    "set dscp": {"min": 0, "max": 63},
    "set mark": {"min": 1, "max": _U31},
    "set tcp-mss": {"min": 500, "max": 1460},
}

# Numeric leaves that also take ``a-b``; ``mark`` takes a leading ``!`` too.
SPAN_NODES = ("dscp", "dscp-exclude", "mark", "packet-length", "packet-length-exclude", "queue", "tcp mss")
NEGATED_NUMBER_NODES = ("mark",)


class FirewallFamilyMapper(BaseFeatureMapper):
    """Firewall ipv4/ipv6 mapper for the nodes both labs have."""

    def __init__(self, version: str, family: str):
        choice("firewall family", family, FAMILIES)
        super().__init__(version)
        self.family = family

    @property
    def hop_leaf(self) -> str:
        return "ttl" if self.family == "ipv4" else "hop-limit"

    @property
    def icmp_leaf(self) -> str:
        return "icmp" if self.family == "ipv4" else "icmpv6"

    # ========================================================================
    # Node tables
    # ========================================================================

    def base_chains(self) -> Mapping[str, Tuple[str, ...]]:
        """Base chain name -> its CLI path below the family."""
        return dict(_BASE_CHAINS)

    def _rule_nodes(self) -> FrozenSet[str]:
        """Rule nodes of this family on some chain of this version."""
        return _RULE_NODES | {
            node
            for leaf, children in ((self.hop_leaf, ("eq", "gt", "lt")), (self.icmp_leaf, ("code", "type", "type-name")))
            for node in (leaf, *(f"{leaf} {child}" for child in children))
        }

    def _absent_rule_nodes(self, chain: str) -> FrozenSet[str]:
        """Rule nodes ``chain`` lacks; an entry covers everything below it."""
        return _CHAIN_ABSENT[chain]

    def rule_nodes(self, chain: str) -> FrozenSet[str]:
        """Rule nodes of a base chain, or of the custom chains (``NAMED_CHAIN``)."""
        absent = self._absent_rule_nodes(chain)
        return frozenset(
            node
            for node in self._rule_nodes()
            if not any(node == entry or node.startswith(f"{entry} ") for entry in absent)
        )

    def chain_nodes(self, chain: str) -> FrozenSet[str]:
        """Nodes of the chain itself, beside its rules."""
        return _CHAIN_NODES | {"default-jump-target"} if chain == NAMED_CHAIN else _CHAIN_NODES

    # ========================================================================
    # Value lists and bounds
    # ========================================================================

    def action_values(self, chain: str) -> Tuple[str, ...]:
        """Rule actions that commit on the chain.

        ``offload`` needs its target leaf. The output chain has the ``synproxy``
        nodes, but both labs refuse the action there at commit.
        """
        refused = set() if "offload-target" in self.rule_nodes(chain) else {"offload"}
        if chain == "output":
            refused.add("synproxy")
        return tuple(action for action in _ACTIONS if action not in refused)

    def default_action_values(self, chain: str) -> Tuple[str, ...]:
        return _NAMED_DEFAULT_ACTIONS if chain == NAMED_CHAIN else _BASE_DEFAULT_ACTIONS

    def rule_values(self) -> Dict[str, Tuple[str, ...]]:
        """Values of each rule leaf with a fixed set, keyed by node."""
        return {
            "connection-status nat": ("destination", "source"),
            "conntrack-helper": ("ftp", "h323", "pptp", "nfs", "sip", "tftp", "sqlnet"),
            f"{self.icmp_leaf} type-name": _ICMP_TYPE_NAMES[self.family],
            "log-options level": ("emerg", "alert", "crit", "err", "warn", "notice", "info", "debug"),
            "packet-type": ("broadcast", "host", "multicast", "other"),
            "queue-options": ("bypass", "fanout"),
            "recent time": ("second", "minute", "hour"),
            "source geoip country-code": COUNTRY_CODES,
            "destination geoip country-code": COUNTRY_CODES,
        }

    def protocol_values(self) -> Tuple[str, ...]:
        """Protocol names to offer. The leaf also takes a number, and a name behind ``!``.

        ``icmpv6`` is not in the completion list, but both labs take it. Each
        family refuses the other one's ICMP name at commit.
        """
        other = ("ipv6-icmp",) if self.family == "ipv4" else ("icmp",)
        extra = () if self.family == "ipv4" else ("icmpv6",)
        return (*PROTOCOL_KEYWORDS, *extra, *(name for name in IP_PROTOCOLS if name not in other))

    def port_protocols(self) -> Tuple[str, ...]:
        """Protocols a rule must match before it can match a port."""
        return ("tcp", "udp", "tcp_udp")

    def tcp_protocols(self) -> Tuple[str, ...]:
        """Protocols that let a rule match TCP flags or run a SYN proxy."""
        return ("tcp",)

    def icmp_protocols(self) -> Tuple[str, ...]:
        """Protocols that carry the family's ICMP match, by name and number."""
        return ("icmp", "1") if self.family == "ipv4" else ("icmpv6", "ipv6-icmp", "58")

    def gre_protocols(self) -> Tuple[str, ...]:
        """Protocols that let a rule match GRE leaves (1.5 has them)."""
        return ()

    def ranges(self) -> Dict[str, Dict[str, int]]:
        """Bounds of each numeric rule leaf, keyed by node.

        ``rule_number`` is the rule's own tag, and ``limit_rate_count`` the
        ``<n>`` of ``limit rate <n>/<unit>``, whose leaf is no plain number.
        """
        bounds = {
            "rule_number": RULE_NUMBER,
            "limit_rate_count": LIMIT_RATE_COUNT,
            **RULE_RANGES,
            **{f"{self.hop_leaf} {child}": BYTE_RANGE for child in ("eq", "gt", "lt")},
            **{f"{self.icmp_leaf} {child}": BYTE_RANGE for child in ("code", "type")},
        }
        return {node: dict(pair) for node, pair in bounds.items()}

    def timeout_ranges(self) -> Dict[str, Dict[str, int]]:
        """Bounds of ``<n>`` in an add-to-group ``timeout <n><unit>``, keyed by unit."""
        return {unit: dict(pair) for unit, pair in TIMEOUT_RANGES.items()}

    # ========================================================================
    # Paths
    # ========================================================================

    def chain_key(self, chain: str, is_custom: bool) -> str:
        """Key of a chain in the per-chain tables; ValueError for an unknown base chain."""
        if is_custom:
            return NAMED_CHAIN
        return supported(f"firewall {self.family} base chain", chain, self.base_chains())

    def _chain_base(self, chain: str, is_custom: bool) -> List[str]:
        if not is_custom:
            return ["firewall", self.family, *self.base_chains()[self.chain_key(chain, False)]]
        if not re.fullmatch(CHAIN_NAME_PATTERN, chain, re.ASCII):
            raise ValueError(f"'{chain}' is not a valid firewall chain name")
        return ["firewall", self.family, "name", chain]

    def chain_path(self, chain: str, is_custom: bool, node: str = "", *value: str) -> List[str]:
        """Path of a chain, or of one of its own nodes."""
        base = self._chain_base(chain, is_custom)
        if not node:
            return base
        supported(f"firewall {self.family} chain {chain}", node, self.chain_nodes(self.chain_key(chain, is_custom)))
        return [*base, node, *value]

    def rule_path(self, chain: str, rule_number: RuleNumber, is_custom: bool, node: str = "", *value: str) -> List[str]:
        """Path of a rule, or of a node below it (space-joined, as in ``rule_nodes``)."""
        base = [*self._chain_base(chain, is_custom), "rule", str(rule_number)]
        if not node:
            return base
        supported(f"firewall {self.family} chain {chain} rule", node, self.rule_nodes(self.chain_key(chain, is_custom)))
        if node in INTERFACE_NAME_NODES:
            value = tuple(interface_names(node, name) for name in value)
        return [*base, *node.split(" "), *value]

    # ========================================================================
    # Config read
    # ========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .family_config_parse import parse_config as parse_family_config

        return parse_family_config(self, full_config)

    def rule_trees(self, full_config: Dict[str, Any], chain: str, is_custom: bool) -> Dict[str, Any]:
        """Raw rule subtrees of one chain keyed by stored number (reorder)."""
        from .family_config_parse import rule_trees

        return rule_trees(full_config, self.chain_path(chain, is_custom))

    def rule_tree_paths(self, chain: str, rule_number: RuleNumber, is_custom: bool, tree: Any) -> List[List[str]]:
        """Set paths that recreate a rule from its config subtree (reorder)."""
        return tree_set_paths(self.rule_path(chain, rule_number, is_custom), tree)
