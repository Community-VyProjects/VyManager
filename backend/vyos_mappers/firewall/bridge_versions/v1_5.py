"""VyOS 1.5 bridge firewall mapper.

1.5 adds the input, output and prerouting base chains and the rule nodes
of the shared class's ``_VERSIONED_NODES`` table. Every path method for
those nodes lives here, not on the shared class. Path methods do not
re-check the node: the builder already called ``require_node``. The shared
``_rule`` helper still applies the per-chain table from
``excluded_rule_nodes``.
"""

from typing import Dict, FrozenSet, List, Mapping

from ...ip_protocols import IP_PROTOCOLS, PROTOCOL_KEYWORDS
from ...rule_tree import RuleNumber
from ..bridge import BASE_CHAINS, RULE_ACTIONS, BridgeFirewallMapper
from ..family import BYTE_RANGE, LIMIT_RATE_COUNT, LIMIT_RATE_UNITS, RULE_RANGES, SET_RANGES, WEEKDAYS

# 1.5-only numeric rule leaves whose bounds are the ipv4/ipv6 ones.
_FAMILY_NODES = (
    "connection-mark",
    "dscp",
    "dscp-exclude",
    "limit burst",
    "mark",
    "packet-length",
    "packet-length-exclude",
    "tcp mss",
)
_BYTE_NODES = (
    *(f"{leaf} {child}" for leaf in ("ttl", "hop-limit") for child in ("eq", "gt", "lt")),
    *(f"{leaf} {child}" for leaf in ("icmp", "icmpv6") for child in ("type", "code")),
    "set ttl",
    "set hop-limit",
)

# Bounds of the 1.5-only rule leaves from the lab validators, keyed by the rule field.
RANGES_V1_5: Dict[str, Mapping[str, int]] = {
    # ``<n>`` of ``limit rate <n>/<unit>``.
    "limit_rate_count": LIMIT_RATE_COUNT,
    **{
        node.replace(" ", "_").replace("-", "_"): bounds
        for node, bounds in (
            *((node, RULE_RANGES[node]) for node in _FAMILY_NODES),
            *((node, BYTE_RANGE) for node in _BYTE_NODES),
            *SET_RANGES.items(),
        )
    },
}

# Base chains on 1.5 (find of node.def): all four.
BASE_CHAINS_V15 = BASE_CHAINS

# Rule actions on the 1.5 prerouting chain (rule action node.def): the
# shared six plus notrack and reject.
PREROUTING_RULE_ACTIONS_V15 = RULE_ACTIONS + ("notrack", "reject")

# Value lists from the 1.5 lab ``allowed:`` lines (1.4 has none of these nodes).
TCP_FLAG_NAMES = ("syn", "ack", "fin", "rst", "psh", "urg", "ecn", "cwr")
PACKET_TYPE_VALUES = ("broadcast", "host", "multicast", "other")
ETHERNET_TYPE_VALUES = ("802.1q", "802.1ad", "arp", "ipv4", "ipv6")
STATE_VALUES = ("established", "invalid", "new", "related")
CONNECTION_STATUS_NAT_VALUES = ("destination", "source")
# ``protocol`` values on the 1.5 lab: ``all tcp_udp`` plus the shared IP protocol names.
PROTOCOL_VALUES = (*PROTOCOL_KEYWORDS, *IP_PROTOCOLS)
GROUP_TYPES = (
    "ipv4-address-group",
    "ipv4-network-group",
    "ipv6-address-group",
    "ipv6-network-group",
    "mac-group",
    "port-group",
)
ICMP_TYPE_NAMES = (
    "echo-reply",
    "destination-unreachable",
    "source-quench",
    "redirect",
    "echo-request",
    "router-advertisement",
    "router-solicitation",
    "time-exceeded",
    "parameter-problem",
    "timestamp-request",
    "timestamp-reply",
    "info-request",
    "info-reply",
    "address-mask-request",
    "address-mask-reply",
)
ICMPV6_TYPE_NAMES = (
    "destination-unreachable",
    "packet-too-big",
    "time-exceeded",
    "parameter-problem",
    "echo-request",
    "echo-reply",
    "mld-listener-query",
    "mld-listener-report",
    "mld-listener-reduction",
    "nd-router-solicit",
    "nd-router-advert",
    "nd-neighbor-solicit",
    "nd-neighbor-advert",
    "nd-redirect",
    "router-renumbering",
    "ind-neighbor-solicit",
    "ind-neighbor-advert",
    "mld2-listener-report",
)

# Rule-relative paths each 1.5 chain lacks, space-joined (find of node.def
# and ``[x] is not valid`` on set). prerouting has ``set`` but not
# ``set connection-mark``. Key ``name`` is every named chain.
_V15_CHAIN_EXCLUDED: Dict[str, FrozenSet[str]] = {
    "forward": frozenset(),
    "input": frozenset({"outbound-interface", "set"}),
    "output": frozenset({"inbound-interface"}),
    "prerouting": frozenset({
        "connection-mark", "connection-status", "state", "outbound-interface", "set connection-mark",
    }),
    "name": frozenset({"set"}),
}


class BridgeFirewallMapperV1_5(BridgeFirewallMapper):
    """Bridge firewall mapper for VyOS 1.5 and rolling."""

    # ========================================================================
    # Version tables
    # ========================================================================

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {**super().ranges(), **{key: dict(bounds) for key, bounds in RANGES_V1_5.items()}}

    def excluded_rule_nodes(self, chain: str) -> FrozenSet[str]:
        return _V15_CHAIN_EXCLUDED[chain if self._is_base_chain(chain) else "name"]

    def get_supported_chains(self) -> List[str]:
        return list(BASE_CHAINS_V15)

    def get_supported_rule_actions(self, chain: str) -> List[str]:
        if chain == "prerouting":
            return list(PREROUTING_RULE_ACTIONS_V15)
        return list(RULE_ACTIONS)

    def tcp_flag_names(self) -> List[str]:
        return list(TCP_FLAG_NAMES)

    def packet_type_values(self) -> List[str]:
        return list(PACKET_TYPE_VALUES)

    def ethernet_type_values(self) -> List[str]:
        return list(ETHERNET_TYPE_VALUES)

    def icmp_type_names(self) -> List[str]:
        return list(ICMP_TYPE_NAMES)

    def icmpv6_type_names(self) -> List[str]:
        return list(ICMPV6_TYPE_NAMES)

    def state_values(self) -> List[str]:
        return list(STATE_VALUES)

    def connection_status_nat_values(self) -> List[str]:
        return list(CONNECTION_STATUS_NAT_VALUES)

    def group_types(self) -> List[str]:
        return list(GROUP_TYPES)

    def protocol_values(self) -> List[str]:
        return list(PROTOCOL_VALUES)

    def limit_rate_units(self) -> List[str]:
        return list(LIMIT_RATE_UNITS)

    def weekday_values(self) -> List[str]:
        return list(WEEKDAYS)

    # ========================================================================
    # Description / protocol / ethernet-type
    # ========================================================================

    def get_rule_description(self, chain: str, rule_number: RuleNumber, description: str) -> List[str]:
        return self._rule(chain, rule_number, "description", description)

    def get_rule_description_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "description")

    def get_rule_protocol(self, chain: str, rule_number: RuleNumber, protocol: str) -> List[str]:
        return self._rule(chain, rule_number, "protocol", protocol)

    def get_rule_protocol_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "protocol")

    def get_rule_ethernet_type(self, chain: str, rule_number: RuleNumber, eth_type: str) -> List[str]:
        return self._rule(chain, rule_number, "ethernet-type", eth_type)

    def get_rule_ethernet_type_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "ethernet-type")

    def get_rule_vlan_ethernet_type(self, chain: str, rule_number: RuleNumber, eth_type: str) -> List[str]:
        return self._rule(chain, rule_number, "vlan", "ethernet-type", eth_type)

    def get_rule_vlan_ethernet_type_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "vlan", "ethernet-type")

    # ========================================================================
    # Source / destination: address, masks, port, groups
    # ========================================================================

    def get_rule_source_address(self, chain: str, rule_number: RuleNumber, address: str) -> List[str]:
        return self._rule(chain, rule_number, "source", "address", address)

    def get_rule_source_address_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "source", "address")

    def get_rule_source_address_mask(self, chain: str, rule_number: RuleNumber, mask: str) -> List[str]:
        return self._rule(chain, rule_number, "source", "address-mask", mask)

    def get_rule_source_address_mask_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "source", "address-mask")

    def get_rule_source_mac_mask(self, chain: str, rule_number: RuleNumber, mask: str) -> List[str]:
        return self._rule(chain, rule_number, "source", "mac-address-mask", mask)

    def get_rule_source_mac_mask_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "source", "mac-address-mask")

    def get_rule_source_port(self, chain: str, rule_number: RuleNumber, port: str) -> List[str]:
        return self._rule(chain, rule_number, "source", "port", port)

    def get_rule_source_port_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "source", "port")

    def get_rule_source_groups_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        """Whole ``source group`` node (for deletion)."""
        return self._rule(chain, rule_number, "source", "group")

    def get_rule_source_group(self, chain: str, rule_number: RuleNumber, group_type: str, name: str) -> List[str]:
        return self._rule(chain, rule_number, "source", "group", group_type, name)

    def get_rule_source_group_path(self, chain: str, rule_number: RuleNumber, group_type: str) -> List[str]:
        return self._rule(chain, rule_number, "source", "group", group_type)

    def get_rule_destination_address(self, chain: str, rule_number: RuleNumber, address: str) -> List[str]:
        return self._rule(chain, rule_number, "destination", "address", address)

    def get_rule_destination_address_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "destination", "address")

    def get_rule_destination_address_mask(self, chain: str, rule_number: RuleNumber, mask: str) -> List[str]:
        return self._rule(chain, rule_number, "destination", "address-mask", mask)

    def get_rule_destination_address_mask_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "destination", "address-mask")

    def get_rule_destination_mac_mask(self, chain: str, rule_number: RuleNumber, mask: str) -> List[str]:
        return self._rule(chain, rule_number, "destination", "mac-address-mask", mask)

    def get_rule_destination_mac_mask_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "destination", "mac-address-mask")

    def get_rule_destination_port(self, chain: str, rule_number: RuleNumber, port: str) -> List[str]:
        return self._rule(chain, rule_number, "destination", "port", port)

    def get_rule_destination_port_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "destination", "port")

    def get_rule_destination_groups_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        """Whole ``destination group`` node (for deletion)."""
        return self._rule(chain, rule_number, "destination", "group")

    def get_rule_destination_group(self, chain: str, rule_number: RuleNumber, group_type: str, name: str) -> List[str]:
        return self._rule(chain, rule_number, "destination", "group", group_type, name)

    def get_rule_destination_group_path(self, chain: str, rule_number: RuleNumber, group_type: str) -> List[str]:
        return self._rule(chain, rule_number, "destination", "group", group_type)

    # ========================================================================
    # ICMP / ICMPv6
    # ========================================================================

    def get_rule_icmp_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        """Whole ``icmp`` node (for deletion)."""
        return self._rule(chain, rule_number, "icmp")

    def get_rule_icmpv6_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        """Whole ``icmpv6`` node (for deletion)."""
        return self._rule(chain, rule_number, "icmpv6")

    def get_rule_icmp_type(self, chain: str, rule_number: RuleNumber, icmp_type: str) -> List[str]:
        return self._rule(chain, rule_number, "icmp", "type", icmp_type)

    def get_rule_icmp_type_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "icmp", "type")

    def get_rule_icmp_code(self, chain: str, rule_number: RuleNumber, code: str) -> List[str]:
        return self._rule(chain, rule_number, "icmp", "code", code)

    def get_rule_icmp_code_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "icmp", "code")

    def get_rule_icmp_type_name(self, chain: str, rule_number: RuleNumber, type_name: str) -> List[str]:
        return self._rule(chain, rule_number, "icmp", "type-name", type_name)

    def get_rule_icmp_type_name_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "icmp", "type-name")

    def get_rule_icmpv6_type(self, chain: str, rule_number: RuleNumber, icmp_type: str) -> List[str]:
        return self._rule(chain, rule_number, "icmpv6", "type", icmp_type)

    def get_rule_icmpv6_type_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "icmpv6", "type")

    def get_rule_icmpv6_code(self, chain: str, rule_number: RuleNumber, code: str) -> List[str]:
        return self._rule(chain, rule_number, "icmpv6", "code", code)

    def get_rule_icmpv6_code_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "icmpv6", "code")

    def get_rule_icmpv6_type_name(self, chain: str, rule_number: RuleNumber, type_name: str) -> List[str]:
        return self._rule(chain, rule_number, "icmpv6", "type-name", type_name)

    def get_rule_icmpv6_type_name_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "icmpv6", "type-name")

    # ========================================================================
    # TCP
    # ========================================================================

    def get_rule_tcp_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        """Whole ``tcp`` node (for deletion)."""
        return self._rule(chain, rule_number, "tcp")

    def get_rule_tcp_flags_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        """Whole ``tcp flags`` node (for deletion)."""
        return self._rule(chain, rule_number, "tcp", "flags")

    def get_rule_tcp_flags_not_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        """Whole ``tcp flags not`` node (for deletion)."""
        return self._rule(chain, rule_number, "tcp", "flags", "not")

    def get_rule_tcp_flag(self, chain: str, rule_number: RuleNumber, flag: str) -> List[str]:
        """Presence node per flag: set and delete use the same path."""
        return self._rule(chain, rule_number, "tcp", "flags", flag)

    def get_rule_tcp_flag_not(self, chain: str, rule_number: RuleNumber, flag: str) -> List[str]:
        """Presence node per negated flag: set and delete use the same path."""
        return self._rule(chain, rule_number, "tcp", "flags", "not", flag)

    def get_rule_tcp_mss(self, chain: str, rule_number: RuleNumber, mss: str) -> List[str]:
        return self._rule(chain, rule_number, "tcp", "mss", mss)

    def get_rule_tcp_mss_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "tcp", "mss")

    # ========================================================================
    # Limit
    # ========================================================================

    def get_rule_limit_rate(self, chain: str, rule_number: RuleNumber, rate: str) -> List[str]:
        return self._rule(chain, rule_number, "limit", "rate", rate)

    def get_rule_limit_rate_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "limit", "rate")

    def get_rule_limit_burst(self, chain: str, rule_number: RuleNumber, burst: str) -> List[str]:
        return self._rule(chain, rule_number, "limit", "burst", burst)

    def get_rule_limit_burst_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "limit", "burst")

    def get_rule_limit_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "limit")

    # ========================================================================
    # Marks, connection status, state, DSCP
    # ========================================================================

    def get_rule_mark(self, chain: str, rule_number: RuleNumber, mark: str) -> List[str]:
        return self._rule(chain, rule_number, "mark", mark)

    def get_rule_mark_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "mark")

    def get_rule_connection_mark(self, chain: str, rule_number: RuleNumber, mark: str) -> List[str]:
        """connection-mark value (multi: set and delete name the value)."""
        return self._rule(chain, rule_number, "connection-mark", mark)

    def get_rule_connection_status_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        """Whole ``connection-status`` node (for deletion)."""
        return self._rule(chain, rule_number, "connection-status")

    def get_rule_connection_status_nat(self, chain: str, rule_number: RuleNumber, status: str) -> List[str]:
        return self._rule(chain, rule_number, "connection-status", "nat", status)

    def get_rule_connection_status_nat_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "connection-status", "nat")

    def get_rule_state(self, chain: str, rule_number: RuleNumber, state: str) -> List[str]:
        """state value (multi: set and delete name the value)."""
        return self._rule(chain, rule_number, "state", state)

    def get_rule_last_used(self, chain: str, rule_number: RuleNumber) -> List[str]:
        """Presence node: set and delete use the same path."""
        return self._rule(chain, rule_number, "last-used")

    def get_rule_dscp(self, chain: str, rule_number: RuleNumber, dscp: str) -> List[str]:
        """dscp value (multi: set and delete name the value)."""
        return self._rule(chain, rule_number, "dscp", dscp)

    def get_rule_dscp_exclude(self, chain: str, rule_number: RuleNumber, dscp: str) -> List[str]:
        """dscp-exclude value (multi: set and delete name the value)."""
        return self._rule(chain, rule_number, "dscp-exclude", dscp)

    # ========================================================================
    # Fragment / IPsec (presence nodes)
    #
    # The four ``ipsec`` match leaves exist on the 1.5 lab and commit through
    # verify, but each one alone on the forward chain fails at apply
    # (``meta ipsec == 1 ... Error: Could not process rule: Operation not
    # supported``). The paths and ops stay because they are lab leaves; the
    # screen does not offer them.
    # ========================================================================

    def get_rule_fragment_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        """Whole ``fragment`` node (for deletion)."""
        return self._rule(chain, rule_number, "fragment")

    def get_rule_ipsec_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        """Whole ``ipsec`` node (for deletion)."""
        return self._rule(chain, rule_number, "ipsec")

    def get_rule_fragment_match_frag(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "fragment", "match-frag")

    def get_rule_fragment_match_non_frag(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "fragment", "match-non-frag")

    def get_rule_ipsec_match_ipsec_in(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "ipsec", "match-ipsec-in")

    def get_rule_ipsec_match_ipsec_out(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "ipsec", "match-ipsec-out")

    def get_rule_ipsec_match_none_in(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "ipsec", "match-none-in")

    def get_rule_ipsec_match_none_out(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "ipsec", "match-none-out")

    # ========================================================================
    # TTL / hop-limit
    # ========================================================================

    def get_rule_ttl_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        """Whole ``ttl`` node (for deletion)."""
        return self._rule(chain, rule_number, "ttl")

    def get_rule_hop_limit_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        """Whole ``hop-limit`` node (for deletion)."""
        return self._rule(chain, rule_number, "hop-limit")

    def get_rule_ttl_eq(self, chain: str, rule_number: RuleNumber, value: str) -> List[str]:
        return self._rule(chain, rule_number, "ttl", "eq", value)

    def get_rule_ttl_eq_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "ttl", "eq")

    def get_rule_ttl_gt(self, chain: str, rule_number: RuleNumber, value: str) -> List[str]:
        return self._rule(chain, rule_number, "ttl", "gt", value)

    def get_rule_ttl_gt_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "ttl", "gt")

    def get_rule_ttl_lt(self, chain: str, rule_number: RuleNumber, value: str) -> List[str]:
        return self._rule(chain, rule_number, "ttl", "lt", value)

    def get_rule_ttl_lt_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "ttl", "lt")

    def get_rule_hop_limit_eq(self, chain: str, rule_number: RuleNumber, value: str) -> List[str]:
        return self._rule(chain, rule_number, "hop-limit", "eq", value)

    def get_rule_hop_limit_eq_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "hop-limit", "eq")

    def get_rule_hop_limit_gt(self, chain: str, rule_number: RuleNumber, value: str) -> List[str]:
        return self._rule(chain, rule_number, "hop-limit", "gt", value)

    def get_rule_hop_limit_gt_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "hop-limit", "gt")

    def get_rule_hop_limit_lt(self, chain: str, rule_number: RuleNumber, value: str) -> List[str]:
        return self._rule(chain, rule_number, "hop-limit", "lt", value)

    def get_rule_hop_limit_lt_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "hop-limit", "lt")

    # ========================================================================
    # Packet type / length
    # ========================================================================

    def get_rule_packet_type(self, chain: str, rule_number: RuleNumber, pkt_type: str) -> List[str]:
        return self._rule(chain, rule_number, "packet-type", pkt_type)

    def get_rule_packet_type_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "packet-type")

    def get_rule_packet_length(self, chain: str, rule_number: RuleNumber, length: str) -> List[str]:
        """packet-length value (multi: set and delete name the value)."""
        return self._rule(chain, rule_number, "packet-length", length)

    def get_rule_packet_length_exclude(self, chain: str, rule_number: RuleNumber, length: str) -> List[str]:
        """packet-length-exclude value (multi: set and delete name the value)."""
        return self._rule(chain, rule_number, "packet-length-exclude", length)

    # ========================================================================
    # Time
    # ========================================================================

    def get_rule_time_startdate(self, chain: str, rule_number: RuleNumber, date: str) -> List[str]:
        return self._rule(chain, rule_number, "time", "startdate", date)

    def get_rule_time_startdate_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "time", "startdate")

    def get_rule_time_stopdate(self, chain: str, rule_number: RuleNumber, date: str) -> List[str]:
        return self._rule(chain, rule_number, "time", "stopdate", date)

    def get_rule_time_stopdate_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "time", "stopdate")

    def get_rule_time_starttime(self, chain: str, rule_number: RuleNumber, time: str) -> List[str]:
        return self._rule(chain, rule_number, "time", "starttime", time)

    def get_rule_time_starttime_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "time", "starttime")

    def get_rule_time_stoptime(self, chain: str, rule_number: RuleNumber, time: str) -> List[str]:
        return self._rule(chain, rule_number, "time", "stoptime", time)

    def get_rule_time_stoptime_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "time", "stoptime")

    def get_rule_time_weekdays(self, chain: str, rule_number: RuleNumber, weekdays: str) -> List[str]:
        return self._rule(chain, rule_number, "time", "weekdays", weekdays)

    def get_rule_time_weekdays_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "time", "weekdays")

    def get_rule_time_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "time")

    # ========================================================================
    # set (packet modifications)
    # ========================================================================

    def get_rule_set_dscp(self, chain: str, rule_number: RuleNumber, dscp: str) -> List[str]:
        return self._rule(chain, rule_number, "set", "dscp", dscp)

    def get_rule_set_dscp_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "set", "dscp")

    def get_rule_set_mark(self, chain: str, rule_number: RuleNumber, mark: str) -> List[str]:
        return self._rule(chain, rule_number, "set", "mark", mark)

    def get_rule_set_mark_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "set", "mark")

    def get_rule_set_connection_mark(self, chain: str, rule_number: RuleNumber, mark: str) -> List[str]:
        return self._rule(chain, rule_number, "set", "connection-mark", mark)

    def get_rule_set_connection_mark_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "set", "connection-mark")

    def get_rule_set_ttl(self, chain: str, rule_number: RuleNumber, ttl: str) -> List[str]:
        return self._rule(chain, rule_number, "set", "ttl", ttl)

    def get_rule_set_ttl_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "set", "ttl")

    def get_rule_set_hop_limit(self, chain: str, rule_number: RuleNumber, hop_limit: str) -> List[str]:
        return self._rule(chain, rule_number, "set", "hop-limit", hop_limit)

    def get_rule_set_hop_limit_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "set", "hop-limit")

    def get_rule_set_tcp_mss(self, chain: str, rule_number: RuleNumber, mss: str) -> List[str]:
        return self._rule(chain, rule_number, "set", "tcp-mss", mss)

    def get_rule_set_tcp_mss_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "set", "tcp-mss")

    def get_rule_set_path(self, chain: str, rule_number: RuleNumber) -> List[str]:
        return self._rule(chain, rule_number, "set")
