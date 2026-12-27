"""The lab ``vrf-name`` validator facts more than one mapper needs, and the words no VRF can be named."""

from typing import FrozenSet

# The 1.5 validator adds a character class; 1.4 has none.
VRF_NAME_CHARACTERS_V1_5 = r"[A-Za-z0-9_-]+"
# What a 1.4 commit takes. Its script puts the name unquoted into `ip link add`
# and `nft add element` command lines: any other character fails the commit, or
# would reach a shell, and so does a leading hyphen.
VRF_NAME_COMMITS_V1_4 = r"[A-Za-z0-9_][A-Za-z0-9_.-]*"

# The commit runs `ip link add <name> type vrf ...` with the name unquoted, so a
# word `ip link` reads as an option is no name: both labs refuse the same ones.
_IP_LINK_WORDS = (
    "all", "allmulticast", "arp", "brd", "carrier", "default", "dev", "down", "gro_max_size", "group",
    "gso_max_segs", "gso_max_size", "index", "lo", "mode", "mtu", "multicast", "name", "netns", "parentdev",
    "promisc", "protodown", "qlen", "state", "trailers", "up", "vf", "vrf", "xdp", "xdpdrv", "xdpgeneric",
    "xdpoffload",
)  # fmt: skip
# `ip link` also reads any shortened form of these (`t` is `type`).
_IP_LINK_ABBREVIATED = (
    "address", "addrgenmode", "alias", "broadcast", "dynamic", "help", "link", "link-netns", "link-netnsid",
    "master", "nomaster", "numrxqueues", "numtxqueues", "txqlen", "txqueuelen", "type",
)  # fmt: skip
# Refused by the commit script itself; the rest of its list is `ip link` words.
_COMMIT_RESERVED = ("add", "delete", "get", "inet")

VRF_RESERVED_NAMES: FrozenSet[str] = frozenset(
    (*_COMMIT_RESERVED, *_IP_LINK_WORDS)
    + tuple(word[:end] for word in _IP_LINK_ABBREVIATED for end in range(1, len(word) + 1))
)
