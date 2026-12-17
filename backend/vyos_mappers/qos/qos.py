"""QoS (Quality of Service) Command Mapper.

Shared ``qos`` commands for VyOS 1.4 and 1.5:

  qos interface <if> ingress|egress <policy>   — interface bindings
  qos policy <type> <name> ...                 — 12 policy types
  qos policy <type> <name> class <id> ...      — classes (5 types)
  qos policy <type> <name> default ...         — default class
  qos policy <type> <name> class <id> match <rule> ...

The dashboard's live stats read the typed GraphQL ops ``ShowShaperQos`` and
``ShowCakeQos`` named here, for the interfaces ``stats_targets`` returns.

QoS is a large, regular tree, so the policy, class, default and match leaves
are passed as "/"-joined leaf names and checked against the per-type leaf
tables below (the lab templates). A leaf this device lacks raises
``ValueError``; nothing outside these tables reaches the device.

The 1.5-only nodes (``traffic-match-group``, class ``match-group``, cake
``ack-filter`` and ``no-split-gso``), the 1.5 cake flow-isolation shape and
the 1.5 ranges live on the subclass in ``qos_versions``.
"""

from typing import Any, Dict, FrozenSet, List, Optional, Tuple
import re

from ..base import BaseFeatureMapper

BASE = ["qos"]

U32_MAX = 4294967295

# Lab regex for policy names; [[:alnum:]] in the validator's C locale is ASCII.
_POLICY_NAME = re.compile(r"[A-Za-z0-9][-_A-Za-z0-9]*")

# Leaf name -> (min, max) for a numeric leaf, or None for a text/enum leaf.
LeafTable = Dict[str, Optional[Tuple[int, int]]]

POLICY_TYPES = [
    "cake",
    "drop-tail",
    "fair-queue",
    "fq-codel",
    "limiter",
    "network-emulator",
    "priority-queue",
    "random-detect",
    "rate-control",
    "round-robin",
    "shaper",
    "shaper-hfsc",
]

# `qos interface <if> ingress` lists only limiter policies; verify rejects a
# limiter on egress.
INGRESS_POLICY_TYPES = ["limiter"]

FLOW_ISOLATION_MODES = [
    "blind",
    "dst-host",
    "dual-dst-host",
    "dual-src-host",
    "flow",
    "host",
    "src-host",
    "triple-isolate",
]

QUEUE_TYPES = ["drop-tail", "fair-queue", "fq-codel", "priority", "random-detect"]
EXCEED_ACTIONS = ["continue", "drop", "ok", "reclassify", "pipe"]
DSCP_NAMES = [
    "default", "reliability", "throughput", "lowdelay", "priority", "immediate",
    "flash", "flash-override", "critical", "internet", "network",
    "AF11", "AF12", "AF13", "AF21", "AF22", "AF23", "AF31", "AF32", "AF33",
    "AF41", "AF42", "AF43", "CS1", "CS2", "CS3", "CS4", "CS5", "CS6", "CS7", "EF",
]
ETHER_PROTOCOLS = [
    "all", "802.1Q", "802_2", "802_3", "aarp", "aoe", "arp", "atalk", "dec",
    "ip", "ipv6", "ipx", "lat", "localtalk", "rarp", "snap", "x25",
]
# Output of the lab completion script list_protocols.sh (same on both labs).
IP_PROTOCOLS = [
    "ip", "hopopt", "icmp", "igmp", "ggp", "ipencap", "st", "tcp", "egp", "igp",
    "pup", "udp", "hmp", "xns-idp", "rdp", "iso-tp4", "dccp", "xtp", "ddp",
    "idpr-cmtp", "ipv6", "ipv6-route", "ipv6-frag", "idrp", "rsvp", "gre", "esp",
    "ah", "skip", "ipv6-icmp", "ipv6-nonxt", "ipv6-opts", "rspf", "vmtp", "eigrp",
    "ospf", "ax.25", "ipip", "etherip", "encap", "pim", "ipcomp", "vrrp", "l2tp",
    "isis", "sctp", "fc", "mobility-header", "udplite", "mpls-in-ip", "manet",
    "hip", "shim6", "wesp", "rohc", "ethernet", "mptcp",
]

_CODEL: LeafTable = {
    "codel-quantum": (0, 1048576),
    "flows": (1, 65536),
    "interval": (0, U32_MAX),
    "target": (0, U32_MAX),
}

_CURVES = ("linkshare", "realtime", "upperlimit")


def _curve_leaves() -> LeafTable:
    table: LeafTable = {}
    for curve in _CURVES:
        table[f"{curve}/d"] = (0, 65535)
        table[f"{curve}/m1"] = None
        table[f"{curve}/m2"] = None
    return table


_POLICY_LEAVES: Dict[str, LeafTable] = {
    "cake": {"bandwidth": None, "description": None, "rtt": (1, 3600000)},
    "drop-tail": {"description": None, "queue-limit": (1, U32_MAX)},
    "fair-queue": {
        "description": None,
        "hash-interval": (0, 127),
        "queue-limit": (1, 127),
    },
    "fq-codel": {**_CODEL, "description": None, "queue-limit": (2, 10999)},
    "limiter": {"description": None},
    "network-emulator": {
        "bandwidth": None,
        "corruption": (0, 100),
        "delay": (0, 65535),
        "description": None,
        "duplicate": (0, 100),
        "loss": (0, 100),
        "queue-limit": (1, U32_MAX),
        "reordering": (0, 100),
    },
    "priority-queue": {"description": None},
    "random-detect": {"bandwidth": None, "description": None},
    "rate-control": {
        "bandwidth": None,
        "burst": None,
        "description": None,
        "latency": (0, 4096),
    },
    "round-robin": {"description": None},
    "shaper": {"bandwidth": None, "description": None},
    "shaper-hfsc": {"bandwidth": None, "description": None},
}

_CLASS_LEAVES: Dict[str, LeafTable] = {
    "limiter": {
        "bandwidth": None,
        "burst": None,
        "description": None,
        "exceed": None,
        "mtu": (256, 65535),
        "not-exceed": None,
        "priority": (0, 20),
    },
    "priority-queue": {
        **_CODEL,
        "description": None,
        "queue-limit": (1, U32_MAX),
        "queue-type": None,
    },
    "round-robin": {
        **_CODEL,
        "description": None,
        "quantum": (1, U32_MAX),
        "queue-limit": (1, U32_MAX),
        "queue-type": None,
    },
    "shaper": {
        **_CODEL,
        "average-packet": (16, 10240),
        "bandwidth": None,
        "burst": None,
        "ceiling": None,
        "description": None,
        "mark-probability": (1, U32_MAX),
        "maximum-threshold": (0, 4096),
        "minimum-threshold": (0, 4096),
        "priority": (0, 20),
        "queue-limit": (1, U32_MAX),
        "queue-type": None,
        "set-dscp": (0, 63),
    },
    "shaper-hfsc": {"description": None, **_curve_leaves()},
}

# The default class has no description and no match on any type; limiter
# default has no priority, round-robin default no quantum, and shaper default
# priority is 0-7.
_DEFAULT_LEAVES: Dict[str, LeafTable] = {
    "limiter": {
        k: v for k, v in _CLASS_LEAVES["limiter"].items()
        if k not in ("description", "priority")
    },
    "priority-queue": {
        k: v for k, v in _CLASS_LEAVES["priority-queue"].items() if k != "description"
    },
    "round-robin": {
        k: v for k, v in _CLASS_LEAVES["round-robin"].items()
        if k not in ("description", "quantum")
    },
    "shaper": {
        **{k: v for k, v in _CLASS_LEAVES["shaper"].items() if k != "description"},
        "priority": (0, 7),
    },
    "shaper-hfsc": _curve_leaves(),
}

_CLASS_ID_RANGES: Dict[str, Tuple[int, int]] = {
    "limiter": (1, 4090),
    "priority-queue": (1, 7),
    "round-robin": (1, 4095),
    "shaper": (2, 4095),
    "shaper-hfsc": (1, 4095),
}

_PRECEDENCE_ID_RANGE = (0, 7)
_PRECEDENCE_LEAVES: LeafTable = {
    "average-packet": (16, 10240),
    "mark-probability": (1, U32_MAX),
    "maximum-threshold": (0, 4096),
    "minimum-threshold": (0, 4096),
    "queue-limit": (1, U32_MAX),
}


def _addr_match(proto: str) -> LeafTable:
    return {
        f"{proto}/destination/address": None,
        f"{proto}/destination/port": (1, 65535),
        f"{proto}/dscp": (0, 63),
        f"{proto}/max-length": (1, 65535),
        f"{proto}/protocol": (0, 255),
        f"{proto}/source/address": None,
        f"{proto}/source/port": (1, 65535),
    }


# Class match leaves (the same on every class type and both labs). dscp,
# protocol and ether protocol take a name or a number; the range is the number.
_MATCH_LEAVES: LeafTable = {
    "description": None,
    "ether/destination": None,
    "ether/protocol": (1, 65535),
    "ether/source": None,
    "interface": None,
    **_addr_match("ip"),
    **_addr_match("ipv6"),
    "mark": (0, U32_MAX),
    "vif": (0, 4095),
}
_MATCH_FLAGS = ("ip/tcp/ack", "ip/tcp/syn", "ipv6/tcp/ack", "ipv6/tcp/syn")


def _range_dict(table: LeafTable) -> Dict[str, Optional[Dict[str, int]]]:
    return {
        leaf: ({"min": bounds[0], "max": bounds[1]} if bounds else None)
        for leaf, bounds in table.items()
    }


def _containers(names) -> FrozenSet[str]:
    """Every plain container above a leaf (``ip/tcp/ack`` -> ip, ip/tcp)."""
    found = set()
    for name in names:
        parts = name.split("/")
        for i in range(1, len(parts)):
            found.add("/".join(parts[:i]))
    return frozenset(found)


class QoSMapper(BaseFeatureMapper):
    """Shared QoS commands (the 1.4 tree)."""

    # node -> path methods that only the version subclass defines
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        "traffic-match-group": (
            "get_tmg",
            "get_tmg_description",
            "get_tmg_description_delete",
            "get_tmg_match_group",
            "get_tmg_match",
            "get_tmg_match_field",
            "get_tmg_match_field_delete",
            "get_tmg_match_flag",
        ),
        "class match-group": ("get_class_match_group",),
    }

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config

        return parse_config(self, full_config)

    def stats_targets(self, full_config: Dict[str, Any]) -> Dict[str, List[Tuple[str, str]]]:
        """``{"shaper": [(interface, policy)], "cake": [...]}`` for the live stats reads."""
        from .config_parse import find_stats_targets

        return find_stats_targets(self, full_config)

    # ========================================================================
    # Op mode (dashboard stats; the typed GraphQL ops match on both labs)
    # ========================================================================

    def get_shaper_stats_op(self, ifname: str) -> Tuple[str, Dict[str, Any]]:
        """``show qos shaper interface <if> detail``: one shaper interface."""
        return "ShowShaperQos", {"ifname": ifname, "detail": True}

    def get_cake_stats_op(self, ifname: str) -> Tuple[str, Dict[str, Any]]:
        """``show qos cake interface <if>``: one cake qdisc."""
        return "ShowCakeQos", {"ifname": ifname}

    # ========================================================================
    # Version allowlist
    # ========================================================================

    def versioned_nodes(self) -> FrozenSet[str]:
        """Version-only nodes this device has.

        A node counts when every path method below it is on this mapper.
        Capabilities and the builder read this set instead of the version
        string.
        """
        return frozenset(
            node
            for node, methods in self._VERSIONED_NODES.items()
            if all(callable(getattr(self, method, None)) for method in methods)
        )

    def require_node(self, node: str) -> None:
        if node not in self.versioned_nodes():
            raise ValueError(f"qos {node} is not supported on this device")

    # ========================================================================
    # Leaf tables and allowed values (lab templates)
    # ========================================================================

    def policy_types(self) -> List[str]:
        return list(POLICY_TYPES)

    def ingress_policy_types(self) -> List[str]:
        return list(INGRESS_POLICY_TYPES)

    def egress_policy_types(self) -> List[str]:
        return [t for t in POLICY_TYPES if t not in INGRESS_POLICY_TYPES]

    def policy_leaves(self) -> Dict[str, LeafTable]:
        return {ptype: dict(table) for ptype, table in _POLICY_LEAVES.items()}

    def policy_flags(self) -> Dict[str, Tuple[str, ...]]:
        """Valueless policy leaves per type (none on 1.4)."""
        return {}

    def class_leaves(self) -> Dict[str, LeafTable]:
        return {ptype: dict(table) for ptype, table in _CLASS_LEAVES.items()}

    def default_leaves(self) -> Dict[str, LeafTable]:
        return {ptype: dict(table) for ptype, table in _DEFAULT_LEAVES.items()}

    def class_id_ranges(self) -> Dict[str, Tuple[int, int]]:
        return dict(_CLASS_ID_RANGES)

    def precedence_id_range(self) -> Tuple[int, int]:
        return _PRECEDENCE_ID_RANGE

    def precedence_leaves(self) -> LeafTable:
        return dict(_PRECEDENCE_LEAVES)

    def match_leaves(self) -> LeafTable:
        return dict(_MATCH_LEAVES)

    def match_flags(self) -> Tuple[str, ...]:
        return _MATCH_FLAGS

    def tmg_match_leaves(self) -> LeafTable:
        """traffic-match-group match leaves (the node is 1.5-only)."""
        return {}

    def tmg_match_flags(self) -> Tuple[str, ...]:
        return ()

    def flow_isolation_modes(self) -> List[str]:
        return list(FLOW_ISOLATION_MODES)

    def cake_flow_isolation_single(self) -> bool:
        """True when cake ``flow-isolation`` holds one value.

        On 1.4 each mode (and ``nat``) is its own valueless child of
        ``flow-isolation``: several can be set at once, so a mode change also
        deletes the old child.
        """
        return False

    def queue_types(self) -> List[str]:
        return list(QUEUE_TYPES)

    def exceed_actions(self) -> List[str]:
        return list(EXCEED_ACTIONS)

    def dscp_names(self) -> List[str]:
        return list(DSCP_NAMES)

    def ether_protocols(self) -> List[str]:
        return list(ETHER_PROTOCOLS)

    def ip_protocols(self) -> List[str]:
        return list(IP_PROTOCOLS)

    def capability_leaves(self) -> Dict[str, Any]:
        """Leaf tables in the capabilities shape: leaf -> {min, max} | None."""
        lo, hi = self.precedence_id_range()
        return {
            "policy": {p: _range_dict(t) for p, t in self.policy_leaves().items()},
            "policy_flags": {p: list(f) for p, f in self.policy_flags().items()},
            "class": {p: _range_dict(t) for p, t in self.class_leaves().items()},
            "default": {p: _range_dict(t) for p, t in self.default_leaves().items()},
            "class_id": {
                p: {"min": c_lo, "max": c_hi}
                for p, (c_lo, c_hi) in self.class_id_ranges().items()
            },
            "precedence_id": {"min": lo, "max": hi},
            "precedence": _range_dict(self.precedence_leaves()),
            "match": _range_dict(self.match_leaves()),
            "match_flags": list(self.match_flags()),
            "tmg_match": _range_dict(self.tmg_match_leaves()),
            "tmg_match_flags": list(self.tmg_match_flags()),
        }

    # ========================================================================
    # Leaf checks
    # ========================================================================

    def _require_type(self, ptype: str) -> None:
        if ptype not in POLICY_TYPES:
            raise ValueError(f"Unknown qos policy type: {ptype}")

    @staticmethod
    def _policy_name(name: str) -> str:
        """Lab regex for a policy name (``[[:alnum:]][-_[:alnum:]]*``)."""
        if not _POLICY_NAME.fullmatch(name):
            raise ValueError(f"Invalid qos policy name: {name}")
        return name

    @staticmethod
    def _object_name(name: str) -> str:
        """Lab rule for match and traffic-match-group names: no leading hyphen."""
        if not name or name.startswith("-"):
            raise ValueError(f"Invalid qos match name: {name}")
        return name

    def _class_table(self, ptype: str, cls: str) -> LeafTable:
        if ptype not in _CLASS_ID_RANGES:
            raise ValueError(f"qos policy {ptype} has no classes")
        if cls == "default":
            return self.default_leaves()[ptype]
        lo, hi = self.class_id_ranges()[ptype]
        if not cls.isascii() or not cls.isdigit() or not lo <= int(cls) <= hi:
            raise ValueError(f"qos policy {ptype} class must be {lo}-{hi}")
        return self.class_leaves()[ptype]

    @staticmethod
    def _leaf(table, leaf: str, what: str) -> List[str]:
        if leaf not in table:
            raise ValueError(f"qos {what} has no leaf {leaf} on this device")
        return leaf.split("/")

    @staticmethod
    def _delete_leaf(table, flags, leaf: str, what: str) -> List[str]:
        """A value leaf, or a plain container above value leaves and flags."""
        if leaf in table or leaf in _containers((*table, *flags)):
            return leaf.split("/")
        raise ValueError(f"qos {what} has no leaf {leaf} on this device")

    # ========================================================================
    # Global
    # ========================================================================

    def get_qos_delete(self) -> List[str]:
        return list(BASE)

    # ========================================================================
    # Interface bindings
    # ========================================================================

    def get_interface(self, ifname: str) -> List[str]:
        return BASE + ["interface", ifname]

    def get_interface_ingress(self, ifname: str, policy: str) -> List[str]:
        return BASE + ["interface", ifname, "ingress", self._policy_name(policy)]

    def get_interface_ingress_delete(self, ifname: str) -> List[str]:
        return BASE + ["interface", ifname, "ingress"]

    def get_interface_egress(self, ifname: str, policy: str) -> List[str]:
        return BASE + ["interface", ifname, "egress", self._policy_name(policy)]

    def get_interface_egress_delete(self, ifname: str) -> List[str]:
        return BASE + ["interface", ifname, "egress"]

    # ========================================================================
    # Policy roots and leaves
    # ========================================================================

    def get_policy(self, ptype: str, name: str) -> List[str]:
        self._require_type(ptype)
        return BASE + ["policy", ptype, self._policy_name(name)]

    def get_policy_field(self, ptype: str, name: str, leaf: str, value: str) -> List[str]:
        return self.get_policy_field_delete(ptype, name, leaf) + [value]

    def get_policy_field_delete(self, ptype: str, name: str, leaf: str) -> List[str]:
        base = self.get_policy(ptype, name)
        return base + self._leaf(self.policy_leaves()[ptype], leaf, f"policy {ptype}")

    def get_policy_flag(self, ptype: str, name: str, leaf: str) -> List[str]:
        base = self.get_policy(ptype, name)
        return base + self._leaf(self.policy_flags().get(ptype, ()), leaf, f"policy {ptype}")

    # ------------------------------------------------------ cake isolation
    def get_cake_flow_isolation(self, name: str, mode: str) -> List[str]:
        if mode not in self.flow_isolation_modes():
            raise ValueError(f"Unknown cake flow-isolation mode: {mode}")
        return self.get_cake_flow_isolation_delete(name) + [mode]

    def get_cake_flow_isolation_delete(self, name: str) -> List[str]:
        return self.get_policy("cake", name) + ["flow-isolation"]

    def get_cake_flow_isolation_nat(self, name: str) -> List[str]:
        return self.get_policy("cake", name) + ["flow-isolation", "nat"]

    # ------------------------------------------------ random-detect precedence
    def get_precedence(self, name: str, precedence: str) -> List[str]:
        lo, hi = self.precedence_id_range()
        if not precedence.isascii() or not precedence.isdigit() or not lo <= int(precedence) <= hi:
            raise ValueError(f"qos precedence must be {lo}-{hi}")
        return self.get_policy("random-detect", name) + ["precedence", precedence]

    def get_precedence_field(self, name: str, precedence: str, leaf: str, value: str) -> List[str]:
        return self.get_precedence_field_delete(name, precedence, leaf) + [value]

    def get_precedence_field_delete(self, name: str, precedence: str, leaf: str) -> List[str]:
        base = self.get_precedence(name, precedence)
        return base + self._leaf(self.precedence_leaves(), leaf, "precedence")

    # ========================================================================
    # Class / default (cls == "default" targets the default node)
    # ========================================================================

    def get_class(self, ptype: str, name: str, cls: str) -> List[str]:
        self._class_table(ptype, cls)
        base = self.get_policy(ptype, name)
        if cls == "default":
            return base + ["default"]
        return base + ["class", cls]

    def get_class_field(self, ptype: str, name: str, cls: str, leaf: str, value: str) -> List[str]:
        table = self._class_table(ptype, cls)
        return self.get_class(ptype, name, cls) + self._leaf(table, leaf, f"policy {ptype} class") + [value]

    def get_class_field_delete(self, ptype: str, name: str, cls: str, leaf: str) -> List[str]:
        table = self._class_table(ptype, cls)
        return self.get_class(ptype, name, cls) + self._delete_leaf(table, (), leaf, f"policy {ptype} class")

    # ------------------------------------------------------------ class match
    def get_class_match(self, ptype: str, name: str, cls: str, rule: str) -> List[str]:
        if cls == "default":
            raise ValueError("The qos default class has no match")
        return self.get_class(ptype, name, cls) + ["match", self._object_name(rule)]

    def get_class_match_field(
        self, ptype: str, name: str, cls: str, rule: str, leaf: str, value: str
    ) -> List[str]:
        base = self.get_class_match(ptype, name, cls, rule)
        return base + self._leaf(self.match_leaves(), leaf, "match") + [value]

    def get_class_match_flag(self, ptype: str, name: str, cls: str, rule: str, leaf: str) -> List[str]:
        base = self.get_class_match(ptype, name, cls, rule)
        return base + self._leaf(self.match_flags(), leaf, "match")

    def get_class_match_field_delete(
        self, ptype: str, name: str, cls: str, rule: str, leaf: str
    ) -> List[str]:
        base = self.get_class_match(ptype, name, cls, rule)
        return base + self._delete_leaf(self.match_leaves(), self.match_flags(), leaf, "match")
