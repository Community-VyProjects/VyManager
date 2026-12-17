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
from types import SimpleNamespace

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
    interfaces = parse_shaper_qos_json(SHAPER_JSON)
    assert len(interfaces) == 1
    iface = interfaces[0]
    assert iface.interface == "eth3"
    assert iface.policy_name == "VYMGR_PROBE"
    assert [c.class_name for c in iface.classes] == ["root", "10", "default"]


def test_shaper_class_fields_and_counters():
    by_name = {c.class_name: c for c in parse_shaper_qos_json(SHAPER_JSON)[0].classes}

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
    assert parse_shaper_qos_json(None) == []
    assert parse_shaper_qos_json({}) == []
    assert parse_shaper_qos_json({"qos": {}}) == []
    # A cake-only interface is listed with no shaper classes.
    assert parse_shaper_qos_json({"qos": {"eth3": {}}}) == []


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


CAKE_STATS = {
    "interface": "eth3",
    "policy_name": "CAKE_PROBE",
    "bandwidth": 50_000_000,
    "diffserv": "diffserv3",
    "flow_mode": "flows",
    "capacity_estimate": 50_000_000,
    "memory_used": 262144,
    "memory_limit": 4194304,
    "bytes": 123456,
    "packets": 789,
    "drops": 4,
    "overlimits": 6,
    "requeues": 2,
    "backlog": 1500,
    "tins": [
        {"name": "Bulk", "threshold_rate": 3_125_000, "sent_bytes": 0, "sent_packets": 0, "drops": 0, "marks": 0, "backlog_bytes": 0},
        {"name": "Best Effort", "threshold_rate": 50_000_000, "sent_bytes": 123456, "sent_packets": 789, "drops": 4, "marks": 3, "backlog_bytes": 1500},
        {"name": "Voice", "threshold_rate": 12_500_000, "sent_bytes": 0, "sent_packets": 0, "drops": 0, "marks": 0, "backlog_bytes": 0},
    ],
}

SHAPER_CLASS_10 = {
    "class_name": "10", "queue_type": "fq_codel", "direction": "egress",
    "bandwidth": 30_000_000, "ceiling": 30_000_000,
    "bytes": 4096, "packets": 32, "drops": 2, "queued": 0,
    "overlimits": 5, "requeues": 1, "lended": 0, "borrowed": 0, "giants": 0,
}


def test_qos_stats_payload_is_the_event_contract():
    """Literal keys and values of the ``qos-stats`` event the dashboard reads."""
    gql = {"Shaper": _ok(SHAPER_JSON), "Cake_0": _ok(CAKE_JSON)}
    data = build_qos_stats(gql, [("eth3", "CAKE_PROBE")])
    assert data is not None
    assert set(data) == {"applied", "interfaces", "cake"}
    assert data["applied"] is True
    [iface] = data["interfaces"]
    assert set(iface) == {"interface", "policy_name", "classes"}
    assert (iface["interface"], iface["policy_name"]) == ("eth3", "VYMGR_PROBE")
    assert [c["class_name"] for c in iface["classes"]] == ["root", "10", "default"]
    assert iface["classes"][1] == SHAPER_CLASS_10
    assert data["cake"] == [CAKE_STATS]


def test_cake_only_device_is_applied():
    gql = {"Shaper": FAILED, "Cake_0": _ok(CAKE_JSON)}
    assert build_qos_stats(gql, [("eth3", "CAKE_PROBE")]) == {
        "applied": True, "interfaces": [], "cake": [CAKE_STATS],
    }


@pytest.mark.parametrize(
    "gql",
    [
        {"Shaper": FAILED, "Cake_0": _ok("")},
        {"Shaper": FAILED, "Cake_0": _ok(None)},
        {"Shaper": _ok({"qos": {}}), "Cake_0": _ok({"qos": {"eth3": {"kind": "fq_codel"}}})},
    ],
)
def test_qos_stats_payload_nothing_applied(gql):
    """Shaper ``success:false`` is "not applied"; a cake read with no cake qdisc is none."""
    assert build_qos_stats(gql, [("eth3", "C1")]) == {"applied": False, "interfaces": [], "cake": []}


@pytest.mark.parametrize(
    "gql",
    [
        None,
        {},
        {"Shaper": None, "Cake_0": _ok(CAKE_JSON)},
        {"Shaper": _ok(SHAPER_JSON)},
        {"Shaper": _ok(SHAPER_JSON), "Cake_0": None},
        {"Shaper": _ok(SHAPER_JSON), "Cake_0": FAILED},
    ],
)
def test_a_failed_read_builds_no_payload(gql):
    """A field error or a failed cake read keeps the card's last snapshot."""
    assert build_qos_stats(gql, [("eth3", "C1")]) is None


QOS_TREE = {
    "qos": {
        "interface": {
            "eth5": {"ingress": "L1"},
            "eth4": {"egress": "S1"},
            "eth3": {"egress": "C1"},
            "eth2": {"egress": "C2", "ingress": "L1"},
            "eth6": {"egress": "missing"},
            # Verify rejects cake on ingress on both labs; the walk ignores it.
            "eth7": {"ingress": "C1"},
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
    version = "1.4"

    def get_version(self):
        return self.version

    def get_full_config(self, refresh=False):
        return QOS_TREE


class _Client:
    """Stub ``httpx.AsyncClient`` recording each query and answering no data."""

    queries: list = []

    def __init__(self, *args, **kwargs):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def post(self, url, json, auth):
        type(self).queries.append(json["query"])
        return SimpleNamespace(status_code=200, json=lambda: {"data": {}})


def test_qos_reads_come_from_the_registered_mapper(monkeypatch):
    """Swap the registry entry for a subclass that tags every op and the targets."""
    versions: list = []

    class TaggedQoS(QoSMapper):
        def __init__(self, version):
            super().__init__(version)
            versions.append(version)

        def get_shaper_stats_op(self):
            return "TaggedShaper", {"detail": True}

        def get_cake_stats_op(self, ifname):
            return "TaggedCake", {"ifname": f"tagged-{ifname}"}

        def cake_targets(self, full_config):
            return [("tagged-if", "tagged-policy")]

    monkeypatch.setitem(CommandMapperRegistry._features, "qos", TaggedQoS)
    client = type("Client", (_Client,), {"queries": []})
    monkeypatch.setattr(pump.httpx, "AsyncClient", client)
    service = _Service()
    service.version = "2026.09.23-0027-rolling"
    targets = [("eth3", "C1")]
    asyncio.run(pump._fetch_graphql_dashboard(service, cake_targets=targets))
    asyncio.run(pump._fetch_graphql_fast(service, cake_targets=targets))
    assert len(client.queries) == 2
    for query in client.queries:
        assert 'Shaper: TaggedShaper(data: {key: "key", detail: true})' in query
        assert 'Cake_0: TaggedCake(data: {key: "key", ifname: "tagged-eth3"})' in query

    broadcaster = pump.DeviceDataBroadcaster("instance", service=service)
    asyncio.run(broadcaster._refresh_config_state())
    assert broadcaster._cached_cake_targets == [("tagged-if", "tagged-policy")]
    # Each read loaded the mapper for the device's own version.
    assert versions and set(versions) == {"2026.09.23-0027-rolling"}


def _broadcast(gql):
    broadcaster = pump.DeviceDataBroadcaster("instance", service=_Service())
    pushed = []
    broadcaster._push_to_all = lambda event: pushed.append(event)
    broadcaster._broadcast_qos(gql, [("eth3", "CAKE_PROBE")])
    return pushed


def test_broadcaster_pushes_the_qos_stats_payload():
    pushed = _broadcast({"Shaper": FAILED, "Cake_0": _ok(CAKE_JSON)})
    assert pushed == [
        {"type": "qos-stats", "data": {"applied": True, "interfaces": [], "cake": [CAKE_STATS]}}
    ]


def test_broadcaster_keeps_the_last_snapshot_on_a_failed_read():
    assert _broadcast({"Shaper": _ok(SHAPER_JSON), "Cake_0": FAILED}) == []
    assert _broadcast({}) == []


def test_dashboard_stream_imports_no_router():
    """The broadcaster reads QoS through qos_status and the mapper, not a router."""
    tree = ast.parse((Path(__file__).resolve().parents[1] / "dashboard_broadcaster.py").read_text())
    modules = {node.module or "" for node in ast.walk(tree) if isinstance(node, ast.ImportFrom)}
    assert not {m for m in modules if m == "routers" or m.startswith("routers.")}
