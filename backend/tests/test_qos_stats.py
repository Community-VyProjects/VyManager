"""Unit tests for the QoS stats reads on the dashboard stream.

Fixtures are the structured ``result`` returned by the typed GraphQL operations
``ShowShaperQos`` / ``ShowCakeQos`` (captured from a live VyOS 1.4.3 box). The
op names and inputs come from ``QoSMapper``; the cake interfaces come from
``QoSMapper.cake_targets``.
"""

import ast
import asyncio
import json
from pathlib import Path

import pytest

import dashboard_broadcaster as pump
from qos_status import build_qos_stats, parse_cake_qos_json, parse_shaper_qos_json, qos_gql_fields
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.qos.qos import QoSMapper

# 1.4, the 1.5 lab's rolling string, and a bare 1.5.
VERSIONS = ["1.4", "1.4.3", "2026.09.23-0027-rolling", "1.5"]
SELECTION = "{ success errors data { result } }"


# ``ShowShaperQos(detail:true).result`` — class 10 counters edited non-zero.
SHAPER_JSON = {
    "qos": {
        "eth3": {
            "root": {
                "interface_name": "eth3", "policy_name": "VYMGR_PROBE",
                "direction": "egress", "class_name": "root", "queue_type": "htb",
                "rate": "100000000", "ceil": "100000000",
                "bytes": 0, "packets": 0, "drops": 0, "queued": 0,
                "overlimits": 0, "requeues": 0, "lended": 0, "borrowed": 0, "giants": 0,
            },
            "10": {
                "interface_name": "eth3", "policy_name": "VYMGR_PROBE",
                "direction": "egress", "class_name": "10", "queue_type": "fq_codel",
                "rate": "30000000", "ceil": "30000000",
                "bytes": 4096, "packets": 32, "drops": 2, "queued": 0,
                "overlimits": 5, "requeues": 1, "lended": 0, "borrowed": 0, "giants": 0,
            },
            "default": {
                "interface_name": "eth3", "policy_name": "VYMGR_PROBE",
                "direction": "egress", "class_name": "default", "queue_type": "sfq",
                "rate": "50000000", "ceil": "50000000",
                "bytes": 0, "packets": 0, "drops": 0, "queued": 0,
                "overlimits": 0, "requeues": 0, "lended": 0, "borrowed": 0, "giants": 0,
            },
        }
    }
}


def test_shaper_interface_and_classes():
    res = parse_shaper_qos_json(SHAPER_JSON)
    assert res.applied is True
    assert len(res.interfaces) == 1
    iface = res.interfaces[0]
    assert iface.interface == "eth3"
    assert iface.policy_name == "VYMGR_PROBE"
    assert [c.class_name for c in iface.classes] == ["root", "10", "default"]


def test_shaper_class_fields_and_counters():
    by_name = {c.class_name: c for c in parse_shaper_qos_json(SHAPER_JSON).interfaces[0].classes}

    root = by_name["root"]
    assert root.queue_type == "htb"
    assert root.direction == "egress"
    assert root.bandwidth == 100_000_000   # shaper rate already in bits/s
    assert root.ceiling == 100_000_000

    c10 = by_name["10"]
    assert c10.queue_type == "fq_codel"
    assert c10.bandwidth == 30_000_000
    assert c10.bytes == 4096
    assert c10.packets == 32
    assert c10.drops == 2
    assert c10.overlimits == 5
    assert c10.requeues == 1


def test_shaper_not_applied_or_empty():
    # ShowShaperQos returns success:false when nothing is applied -> None result.
    assert parse_shaper_qos_json(None).applied is False
    assert parse_shaper_qos_json(None).interfaces == []
    assert parse_shaper_qos_json({}).applied is False
    assert parse_shaper_qos_json({"qos": {}}).applied is False


# ``ShowCakeQos(ifname).result`` — wrapped as {"qos": {ifname: <qdisc>}};
# diffserv3, "Best Effort" tin edited non-zero.
CAKE_QDISC = {
    "kind": "cake", "handle": "1:", "root": True, "refcnt": 9,
    "options": {
        "bandwidth": 6250000, "diffserv": "diffserv3", "flowmode": "flows",
        "nat": False, "wash": False, "ingress": False, "ack_filter": "disabled",
        "split_gso": True, "rtt": 100000, "raw": True, "overhead": 0, "fwmark": "0",
    },
    "bytes": 123456, "packets": 789, "drops": 4, "overlimits": 6, "requeues": 2,
    "backlog": 1500, "qlen": 0,
    "memory_used": 262144, "memory_limit": 4194304, "capacity_estimate": 6250000,
    "tins": [
        {"threshold_rate": 390625, "sent_bytes": 0, "sent_packets": 0, "drops": 0, "ecn_mark": 0, "backlog_bytes": 0},
        {"threshold_rate": 6250000, "sent_bytes": 123456, "sent_packets": 789, "drops": 4, "ecn_mark": 3, "backlog_bytes": 1500},
        {"threshold_rate": 1562500, "sent_bytes": 0, "sent_packets": 0, "drops": 0, "ecn_mark": 0, "backlog_bytes": 0},
    ],
}

# What the endpoint actually passes the parser: the wrapped result.
CAKE_JSON = {"qos": {"eth3": CAKE_QDISC}}


def test_cake_aggregate_and_unit_conversion():
    res = parse_cake_qos_json(CAKE_JSON, "eth3", "CAKE_PROBE")
    assert res is not None
    assert res.interface == "eth3"
    assert res.policy_name == "CAKE_PROBE"
    assert res.diffserv == "diffserv3"
    assert res.flow_mode == "flows"
    # tc reports CAKE rates in bytes/s -> converted to bits/s (x8).
    assert res.bandwidth == 50_000_000          # 6_250_000 * 8
    assert res.capacity_estimate == 50_000_000
    assert res.memory_used == 262144            # bytes, no conversion
    assert res.memory_limit == 4194304
    assert res.bytes == 123456
    assert res.packets == 789
    assert res.drops == 4
    assert res.overlimits == 6
    assert res.requeues == 2
    assert res.backlog == 1500


def test_cake_tins_named_and_mapped():
    res = parse_cake_qos_json(CAKE_JSON, "eth3")
    assert res is not None
    assert [t.name for t in res.tins] == ["Bulk", "Best Effort", "Voice"]

    be = res.tins[1]
    assert be.threshold_rate == 50_000_000      # 6_250_000 * 8
    assert be.sent_bytes == 123456
    assert be.sent_packets == 789
    assert be.drops == 4
    assert be.marks == 3                        # "ecn_mark" -> marks
    assert be.backlog_bytes == 1500


def test_cake_unknown_diffserv_falls_back_to_tin_n():
    qdisc = {**CAKE_QDISC, "options": {**CAKE_QDISC["options"], "diffserv": "diffserv8"}}
    # tin count (3) doesn't match diffserv8's expected 8 -> generic names.
    res = parse_cake_qos_json({"qos": {"eth3": qdisc}}, "eth3")
    assert res is not None
    assert [t.name for t in res.tins] == ["Tin 0", "Tin 1", "Tin 2"]


def test_cake_non_cake_or_none_returns_none():
    assert parse_cake_qos_json({"qos": {"eth3": {"kind": "fq_codel"}}}, "eth3") is None
    assert parse_cake_qos_json(None, "eth3") is None
    assert parse_cake_qos_json({}, "eth3") is None
    assert parse_cake_qos_json({"qos": {}}, "eth3") is None


# ---------------------------------------------------------------------------
# Query fields, event payload and cake interfaces
# ---------------------------------------------------------------------------


def _qos_mapper(version: str) -> QoSMapper:
    mapper = CommandMapperRegistry.get_mapper("qos", version)
    assert isinstance(mapper, QoSMapper)
    return mapper


def _ok(result):
    return {"success": True, "errors": None, "data": {"result": result}}


FAILED = {"success": False, "errors": ["QoS is not applied to any interface!"], "data": None}


@pytest.mark.parametrize("version", VERSIONS)
def test_qos_fields_read_the_mapper_ops(version):
    """Same ops and inputs as before the move, with the shared selection."""
    fields = qos_gql_fields('"key"', _qos_mapper(version), [("eth3", "C1"), ("eth\"4", "C2")])
    assert fields == [
        'Shaper: ShowShaperQos(data: {key: "key", detail: true}) ' + SELECTION,
        'Cake_0: ShowCakeQos(data: {key: "key", ifname: "eth3"}) ' + SELECTION,
        "Cake_1: ShowCakeQos(data: {key: \"key\", ifname: " + json.dumps('eth"4') + "}) " + SELECTION,
    ]


def test_qos_stats_payload_reads_each_alias():
    gql = {"Shaper": _ok(SHAPER_JSON), "Cake_0": _ok(CAKE_JSON)}
    data = build_qos_stats(gql, [("eth3", "CAKE_PROBE")])
    assert data["applied"] is True
    assert [i["interface"] for i in data["interfaces"]] == ["eth3"]
    assert [c["class_name"] for c in data["interfaces"][0]["classes"]] == ["root", "10", "default"]
    assert [(c["interface"], c["policy_name"]) for c in data["cake"]] == [("eth3", "CAKE_PROBE")]
    assert set(data) == {"applied", "interfaces", "cake"}


@pytest.mark.parametrize(
    "gql",
    [
        {},
        {"Shaper": FAILED, "Cake_0": FAILED},
        # An interface with no cake qdisc answers an empty string.
        {"Shaper": FAILED, "Cake_0": _ok("")},
        {"Shaper": _ok({"qos": {}}), "Cake_0": _ok({"qos": {"eth3": {"kind": "fq_codel"}}})},
    ],
)
def test_qos_stats_payload_nothing_applied(gql):
    assert build_qos_stats(gql, [("eth3", "C1")]) == {"applied": False, "interfaces": [], "cake": []}


QOS_TREE = {
    "qos": {
        "interface": {
            "eth5": {"ingress": "L1"},
            "eth4": {"egress": "S1"},
            "eth3": {"egress": "C1"},
            "eth2": {"egress": "C2", "ingress": "L1"},
            "eth6": {"egress": "missing"},
        },
        "policy": {
            "cake": {"C1": {"bandwidth": "10mbit"}, "C2": {"bandwidth": "20mbit"}},
            "shaper": {"S1": {"bandwidth": "10mbit"}},
            "limiter": {"L1": {}},
        },
    }
}


@pytest.mark.parametrize("version", VERSIONS)
def test_cake_targets_are_the_egress_cake_bindings(version):
    mapper = _qos_mapper(version)
    assert mapper.cake_targets(QOS_TREE) == [("eth2", "C2"), ("eth3", "C1")]
    assert mapper.cake_targets({}) == []
    assert mapper.cake_targets({"qos": {}}) == []
    assert mapper.cake_targets({"qos": {"interface": {"eth3": {"egress": "C1"}}}}) == []


class _Config:
    apikey = "key"
    protocol = "https"
    hostname = "router"
    port = 443
    verify = False


class _Service:
    config = _Config()

    def get_version(self):
        return "1.4"

    def get_full_config(self, refresh=False):
        return QOS_TREE


def test_qos_reads_come_from_the_registered_mapper(monkeypatch):
    """Swap the registry entry for a subclass that tags every op and the targets."""

    class TaggedQoS(QoSMapper):
        def shaper_stats_op(self):
            return "TaggedShaper", {"detail": True}

        def cake_stats_op(self, ifname):
            return "TaggedCake", {"ifname": f"tagged-{ifname}"}

        def cake_targets(self, full_config):
            return [("tagged-if", "tagged-policy")]

    monkeypatch.setitem(CommandMapperRegistry._features, "qos", TaggedQoS)
    targets = [("eth3", "C1")]
    for query in (
        pump._build_gql_payload("key", "1.4", targets)["query"],
        pump._build_fast_gql_payload("key", "1.4", targets)["query"],
    ):
        assert 'Shaper: TaggedShaper(data: {key: "key", detail: true})' in query
        assert 'Cake_0: TaggedCake(data: {key: "key", ifname: "tagged-eth3"})' in query

    broadcaster = pump.DeviceDataBroadcaster("instance", service=_Service())
    asyncio.run(broadcaster._refresh_config_state())
    assert broadcaster._cached_cake_targets == [("tagged-if", "tagged-policy")]


def test_broadcaster_pushes_the_qos_stats_payload():
    broadcaster = pump.DeviceDataBroadcaster("instance", service=_Service())
    pushed = []
    broadcaster._push_to_all = lambda event: pushed.append(event)
    gql = {"Shaper": _ok(SHAPER_JSON), "Cake_0": _ok(CAKE_JSON)}
    broadcaster._broadcast_qos(gql, [("eth3", "CAKE_PROBE")])
    assert pushed == [{"type": "qos-stats", "data": build_qos_stats(gql, [("eth3", "CAKE_PROBE")])}]


def test_dashboard_stream_imports_no_router():
    """The broadcaster reads QoS through qos_status and the mapper, not a router."""
    tree = ast.parse((Path(__file__).resolve().parents[1] / "dashboard_broadcaster.py").read_text())
    modules = {node.module or "" for node in ast.walk(tree) if isinstance(node, ast.ImportFrom)}
    assert not {m for m in modules if m == "routers" or m.startswith("routers.")}
