"""IP protocol names every lab ``protocol`` leaf takes.

The ``protocol`` leaves (firewall bridge, NAT66, QoS match, IPsec tunnel,
conntrack ignore) complete from ``list_protocols.sh`` and validate with the
``ip-protocol`` validator; both are the same on 1.4 and 1.5. Policy route
offers the same names (plus ``icmpv6``, which the validator also takes). The completion
also prints ``ethernet`` and ``mptcp``, which the validator rejects ("is not a
valid IP protocol" on both labs), so they are left out.
"""

from typing import Tuple

# ``list_protocols.sh`` output, in its order, minus the names ``ip-protocol`` rejects.
IP_PROTOCOLS: Tuple[str, ...] = (
    "ip", "hopopt", "icmp", "igmp", "ggp", "ipencap", "st", "tcp", "egp", "igp",
    "pup", "udp", "hmp", "xns-idp", "rdp", "iso-tp4", "dccp", "xtp", "ddp",
    "idpr-cmtp", "ipv6", "ipv6-route", "ipv6-frag", "idrp", "rsvp", "gre", "esp",
    "ah", "skip", "ipv6-icmp", "ipv6-nonxt", "ipv6-opts", "rspf", "vmtp", "eigrp",
    "ospf", "ax.25", "ipip", "etherip", "encap", "pim", "ipcomp", "vrrp", "l2tp",
    "isis", "sctp", "fc", "mobility-header", "udplite", "mpls-in-ip", "manet",
    "hip", "shim6", "wesp", "rohc",
)

# The ``echo "all tcp_udp"`` a leaf's ``allowed:`` puts before the list.
PROTOCOL_KEYWORDS: Tuple[str, ...] = ("all", "tcp_udp")
