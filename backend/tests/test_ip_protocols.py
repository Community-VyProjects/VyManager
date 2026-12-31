"""Every mapper that offers the ``protocol`` leaf reads the one shared IP protocol table."""

import re
from pathlib import Path

import pytest

from vyos_mappers import CommandMapperRegistry
from vyos_mappers.ip_protocols import IP_PROTOCOLS, PROTOCOL_KEYWORDS

BACKEND = Path(__file__).resolve().parents[1]

# ``list_protocols.sh`` output on both labs.
LAB_COMPLETION = """
ip hopopt icmp igmp ggp ipencap st tcp egp igp pup udp hmp xns-idp rdp iso-tp4 dccp xtp ddp idpr-cmtp ipv6
ipv6-route ipv6-frag idrp rsvp gre esp ah skip ipv6-icmp ipv6-nonxt ipv6-opts rspf vmtp eigrp ospf ax.25 ipip
etherip encap pim ipcomp vrrp l2tp isis sctp fc mobility-header udplite mpls-in-ip manet hip shim6 wesp rohc
ethernet mptcp
""".split()

# The ``ip-protocol`` validator on both labs (validators/ip-protocol).
LAB_VALIDATOR = re.compile(
    "!?\\b(all|ip|hopopt|icmp|igmp|ggp|ipencap|st|tcp|egp|igp|pup|udp|"
    "tcp_udp|hmp|xns-idp|rdp|iso-tp4|dccp|xtp|ddp|idpr-cmtp|ipv6|"
    "ipv6-route|ipv6-frag|idrp|rsvp|gre|esp|ah|skip|ipv6-icmp|icmpv6|"
    "ipv6-nonxt|ipv6-opts|rspf|vmtp|eigrp|ospf|ax.25|ipip|etherip|"
    "encap|99|pim|ipcomp|vrrp|l2tp|isis|sctp|fc|mobility-header|"
    "udplite|mpls-in-ip|manet|hip|shim6|wesp|rohc)\\b"
)

SHARED = list(IP_PROTOCOLS)
WITH_KEYWORDS = ["all", "tcp_udp", *IP_PROTOCOLS]

# (registry ident, mapper method, version, expected values)
CASES = [
    ("nat66", "protocols", "1.4", WITH_KEYWORDS),
    ("nat66", "protocols", "1.5", WITH_KEYWORDS),
    ("route", "protocol_values", "1.4", ["all", "tcp_udp", "icmpv6", *IP_PROTOCOLS]),
    ("route", "protocol_values", "1.5", ["all", "tcp_udp", "icmpv6", *IP_PROTOCOLS]),
    ("qos", "ip_protocols", "1.4", SHARED),
    ("qos", "ip_protocols", "1.5", SHARED),
    ("ipsec", "tunnel_protocols", "1.4", SHARED),
    ("ipsec", "tunnel_protocols", "1.5", SHARED),
    ("firewall_bridge", "protocol_values", "1.5", WITH_KEYWORDS),
    ("system", "conntrack_ignore_protocols", "1.4", SHARED),
    ("system", "conntrack_ignore_protocols", "1.5", WITH_KEYWORDS),
]


def test_table_is_the_lab_completion_the_validator_accepts():
    accepted = [name for name in LAB_COMPLETION if LAB_VALIDATOR.fullmatch(name)]
    assert list(IP_PROTOCOLS) == accepted
    assert not {"ethernet", "mptcp"} & set(IP_PROTOCOLS)
    assert list(PROTOCOL_KEYWORDS) == ["all", "tcp_udp"]
    assert all(LAB_VALIDATOR.fullmatch(name) for name in PROTOCOL_KEYWORDS)


@pytest.mark.parametrize(
    ("ident", "method", "version", "expected"),
    CASES,
    ids=[f"{ident}-{method}-{version}" for ident, method, version, _ in CASES],
)
def test_mapper_lists_come_from_the_shared_table(ident, method, version, expected):
    values = list(getattr(CommandMapperRegistry.get_mapper(ident, version), method)())
    assert values == expected
    assert all(LAB_VALIDATOR.fullmatch(name) for name in values)


def test_no_mapper_keeps_its_own_copy():
    copies = [
        str(path.relative_to(BACKEND))
        for path in sorted((BACKEND / "vyos_mappers").rglob("*.py"))
        if path.name != "ip_protocols.py" and "mobility-header" in path.read_text()
    ]
    assert copies == []
