"""QoS live statistics for the dashboard stream.

The broadcaster folds the QoS reads into its shared GraphQL query: one
``ShowShaperQos`` field per shaper interface and one ``ShowCakeQos`` field per
cake interface (``QoSMapper.stats_targets``). The op names and their inputs
come from ``QoSMapper``. One field per interface keeps a shaper bound to a
dialup link that is down from failing the other interfaces' reads (the
all-interface ``show qos shaper`` aborts on the missing device on both labs).

An interface the op reports as missing or unbound has no stats. A missing or
null alias (a GraphQL field error) or any other read that did not succeed is a
failed read: no payload is built and the card keeps its last snapshot.
"""

from typing import Any, Dict, List, Mapping, Optional, Sequence, Tuple

from pydantic import BaseModel

from gql_show import gql_errors, gql_result, op_field, op_reported, op_result_key
from vyos_mappers.qos.qos import QoSMapper

# ``QoSMapper.stats_targets``: policy type -> [(interface, policy)].
StatsTargets = Mapping[str, Sequence[Tuple[str, str]]]


def _alias(ptype: str, index: int) -> str:
    return f"{ptype.capitalize()}_{index}"


# ----- Shaper statistics (``show qos shaper interface <if> detail``) -----


class QoSClassStats(BaseModel):
    """Per-class shaper counters for one traffic class on one interface."""
    class_name: str                     # "root", "default", or a class id like "10"
    queue_type: Optional[str] = None    # htb, fq_codel, sfq, ...
    direction: Optional[str] = None     # egress
    bandwidth: Optional[int] = None     # configured rate, bits/s
    ceiling: Optional[int] = None       # max bandwidth (ceil), bits/s
    bytes: int = 0
    packets: int = 0
    drops: int = 0
    queued: int = 0
    overlimits: int = 0
    requeues: int = 0
    lended: int = 0
    borrowed: int = 0
    giants: int = 0


class QoSInterfaceStats(BaseModel):
    interface: str
    policy_name: Optional[str] = None
    classes: List[QoSClassStats] = []


# ----- CAKE statistics (``show qos cake interface <if>``) -----
#
# CAKE is a single qdisc (no per-config-class breakdown); its "classes" are
# diffserv tins (e.g. Bulk / Best Effort / Voice). ShowCakeQos returns the
# `tc -j -s qdisc` JSON for the interface, mapped below.


class QoSCakeTin(BaseModel):
    """One CAKE diffserv tin's counters."""
    index: int                           # position in the qdisc's tins[]
    key: Optional[str] = None            # "bulk", "best-effort", "video", "voice"; None when the mode is unknown
    threshold_rate: Optional[int] = None # tin shaper threshold, bits/s
    sent_bytes: int = 0
    sent_packets: int = 0
    drops: int = 0
    marks: int = 0                       # ECN marks
    backlog_bytes: int = 0


class QoSCakeStats(BaseModel):
    interface: str
    policy_name: Optional[str] = None
    bandwidth: Optional[int] = None         # configured shaper rate, bits/s (None = unlimited)
    diffserv: Optional[str] = None          # diffserv3 / diffserv4 / besteffort / ...
    flow_mode: Optional[str] = None         # flows / triple-isolate / dual-srchost / ...
    capacity_estimate: Optional[int] = None # bits/s
    memory_used: Optional[int] = None       # bytes
    memory_limit: Optional[int] = None      # bytes
    # Aggregate qdisc counters (top-level keys of the tc JSON):
    bytes: int = 0
    packets: int = 0
    drops: int = 0
    overlimits: int = 0
    requeues: int = 0
    backlog: int = 0
    tins: List[QoSCakeTin] = []


class QoSStatsResponse(BaseModel):
    # False when no QoS (shaper or cake) is applied to any interface.
    applied: bool = True
    interfaces: List[QoSInterfaceStats] = []   # shaper policies
    cake: List[QoSCakeStats] = []              # cake policies


# CAKE tin keys per diffserv mode (the raw JSON tins[] are unnamed). The screen
# names a tin by its key, from ``cake.tins`` in the ``qos`` message catalog.
_CAKE_DIFFSERV_TINS = {
    "besteffort": ["best-effort"],
    "diffserv3": ["bulk", "best-effort", "voice"],
    "diffserv4": ["bulk", "best-effort", "video", "voice"],
}


def _to_int(value, default: int = 0) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _to_int_or_none(value) -> Optional[int]:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _bytes_per_s_to_bits(value) -> Optional[int]:
    """tc reports CAKE rates in bytes/s; convert to bits/s for our models."""
    n = _to_int_or_none(value)
    return n * 8 if n is not None else None


def _interface_result(result: Optional[dict], interface: str) -> Optional[dict]:
    """The entry of ``interface`` in a QoS op result, which keys it by ``op_result_key``."""
    qos = result.get("qos") if isinstance(result, dict) else None
    entry = qos.get(op_result_key(interface)) if isinstance(qos, dict) else None
    return entry if isinstance(entry, dict) else None


def parse_shaper_qos_json(result: Optional[dict], interface: str) -> Optional[QoSInterfaceStats]:
    """Map ``ShowShaperQos`` structured JSON into the per-class stats of ``interface``, or None.

    Shape: ``{"qos": {iface: {class_name: {rate, ceil, bytes, packets, drops,
    queued, overlimits, requeues, lended, borrowed, giants, queue_type,
    direction, policy_name, ...}}}}``, where ``iface`` is the result key of
    the interface it was asked for. Shaper ``rate``/``ceil`` are already in
    bits/s (the op-mode multiplies tc's bytes/s by 8).
    """
    iface = QoSInterfaceStats(interface=interface, policy_name=None, classes=[])
    for cls_name, c in (_interface_result(result, interface) or {}).items():
        if not isinstance(c, dict):
            continue
        if iface.policy_name is None:
            iface.policy_name = c.get("policy_name") or None
        iface.classes.append(QoSClassStats(
            class_name=c.get("class_name") or cls_name,
            queue_type=c.get("queue_type") or None,
            direction=c.get("direction") or None,
            bandwidth=_to_int_or_none(c.get("rate")),
            ceiling=_to_int_or_none(c.get("ceil")),
            bytes=_to_int(c.get("bytes")),
            packets=_to_int(c.get("packets")),
            drops=_to_int(c.get("drops")),
            queued=_to_int(c.get("queued")),
            overlimits=_to_int(c.get("overlimits")),
            requeues=_to_int(c.get("requeues")),
            lended=_to_int(c.get("lended")),
            borrowed=_to_int(c.get("borrowed")),
            giants=_to_int(c.get("giants")),
        ))
    # An entry with no shaper classes has nothing to show.
    return iface if iface.classes else None


def parse_cake_qos_json(result: Optional[dict], interface: str, policy_name: Optional[str] = None) -> Optional[QoSCakeStats]:
    """Map ``ShowCakeQos`` structured JSON into CAKE stats, or None.

    Shape: ``ShowCakeQos`` wraps the ``tc -j -s qdisc`` object as
    ``{"qos": {ifname: {kind, options{bandwidth, diffserv, flowmode, ...}, bytes,
    packets, drops, overlimits, requeues, backlog, memory_used, memory_limit,
    capacity_estimate, tins:[{threshold_rate, sent_bytes, sent_packets, drops,
    ecn_mark, backlog_bytes, ...}]}}}``, where ``ifname`` is the result key of
    the interface it was asked for. CAKE rates are tc bytes/s, converted to bits/s here. Tin keys are
    derived from the diffserv mode (the JSON tins are unnamed). Returns None if
    not a cake qdisc.
    """
    cake = _interface_result(result, interface)
    if cake is None or cake.get("kind") != "cake":
        return None

    result = cake
    options = result.get("options") or {}
    diffserv = options.get("diffserv")
    raw_tins = result.get("tins") or []

    keys: List[Optional[str]] = list(_CAKE_DIFFSERV_TINS.get(diffserv or "", ()))
    if len(keys) != len(raw_tins):
        keys = [None] * len(raw_tins)

    tins: List[QoSCakeTin] = []
    for i, t in enumerate(raw_tins):
        if not isinstance(t, dict):
            continue
        tins.append(QoSCakeTin(
            index=i,
            key=keys[i],
            threshold_rate=_bytes_per_s_to_bits(t.get("threshold_rate")),
            sent_bytes=_to_int(t.get("sent_bytes")),
            sent_packets=_to_int(t.get("sent_packets")),
            drops=_to_int(t.get("drops")),
            marks=_to_int(t.get("ecn_mark")),
            backlog_bytes=_to_int(t.get("backlog_bytes")),
        ))

    return QoSCakeStats(
        interface=interface,
        policy_name=policy_name,
        bandwidth=_bytes_per_s_to_bits(options.get("bandwidth")),
        diffserv=diffserv,
        flow_mode=options.get("flowmode"),
        capacity_estimate=_bytes_per_s_to_bits(result.get("capacity_estimate")),
        memory_used=_to_int_or_none(result.get("memory_used")),
        memory_limit=_to_int_or_none(result.get("memory_limit")),
        bytes=_to_int(result.get("bytes")),
        packets=_to_int(result.get("packets")),
        drops=_to_int(result.get("drops")),
        overlimits=_to_int(result.get("overlimits")),
        requeues=_to_int(result.get("requeues")),
        backlog=_to_int(result.get("backlog")),
        tins=tins,
    )


def qos_gql_fields(key_literal: str, mapper: QoSMapper, targets: StatsTargets) -> List[str]:
    """GraphQL alias fields that fetch QoS stats, for the dashboard's shared query.

    ``key_literal`` must be a JSON-encoded API key (``json.dumps(key)``). One
    ``Shaper_<i>`` field per shaper target and one ``Cake_<i>`` field per cake
    target, each reading that one interface.
    """
    fields: List[str] = []
    for idx, (ifname, _policy) in enumerate(targets.get("shaper", ())):
        op, args = mapper.get_shaper_stats_op(ifname)
        fields.append(op_field(_alias("shaper", idx), op, key_literal, args))
    for idx, (ifname, _policy) in enumerate(targets.get("cake", ())):
        op, args = mapper.get_cake_stats_op(ifname)
        fields.append(op_field(_alias("cake", idx), op, key_literal, args))
    return fields


def _read_failed(gql: dict, alias: str) -> bool:
    """True when the read failed, other than by the op's own op-mode error.

    For one interface, ``show_shaper`` raises that only for "<if> does not
    exist!" and "QoS is not applied to <if>!", and ``show_cake`` only for "<if>
    does not exist!" (a policy on a dialup interface that is down commits with
    a warning).
    """
    node = gql.get(alias)
    if not isinstance(node, dict):
        return True
    return node.get("success") is not True and not op_reported(gql, alias)


def qos_read_errors(gql: dict, targets: StatsTargets) -> str:
    """The device's error lines of the failed reads, each once; ``""`` when it gave none."""
    aliases = [_alias(ptype, idx) for ptype in ("shaper", "cake") for idx in range(len(targets.get(ptype, ())))]
    errors = [gql_errors(gql, alias) for alias in aliases if _read_failed(gql, alias)]
    return "\n".join(dict.fromkeys(error for error in errors if error))


def _target_results(gql: dict, targets: StatsTargets, ptype: str) -> Optional[List[Tuple[str, str, Optional[dict]]]]:
    """``[(interface, policy, result)]`` for the targets with stats, or None on a failed read.

    An interface with no qdisc of that kind answers no structured result.
    """
    rows: List[Tuple[str, str, Optional[dict]]] = []
    for idx, (ifname, policy) in enumerate(targets.get(ptype, ())):
        alias = _alias(ptype, idx)
        if _read_failed(gql, alias):
            return None
        if op_reported(gql, alias):
            continue
        result = gql_result(gql, alias)
        rows.append((ifname, policy, result if isinstance(result, dict) else None))
    return rows


def build_qos_stats(gql: Optional[dict], targets: StatsTargets) -> Optional[Dict[str, Any]]:
    """The ``qos-stats`` event payload, or None when a read failed.

    ``targets`` must be the ones the query was built with, so the aliases line
    up by index.
    """
    gql = gql or {}
    shaper_rows = _target_results(gql, targets, "shaper")
    cake_rows = _target_results(gql, targets, "cake")
    if shaper_rows is None or cake_rows is None:
        return None
    interfaces: List[QoSInterfaceStats] = []
    for ifname, _policy, result in shaper_rows:
        shaper = parse_shaper_qos_json(result, ifname)
        if shaper:
            interfaces.append(shaper)
    cake: List[QoSCakeStats] = []
    for ifname, policy, result in cake_rows:
        parsed = parse_cake_qos_json(result, ifname, policy)
        if parsed:
            cake.append(parsed)
    return QoSStatsResponse(
        applied=bool(interfaces) or bool(cake),
        interfaces=interfaces,
        cake=cake,
    ).model_dump()
