"""Unit tests for the QoS stats reads on the dashboard stream.

Fixtures are the structured ``result`` returned by the typed GraphQL operations
``ShowShaperQos`` / ``ShowCakeQos`` (captured from a live VyOS 1.4.3 box). The
op names and inputs come from ``QoSMapper``; the shaper and cake interfaces
come from ``QoSMapper.stats_targets``.
"""

import ast
import asyncio
import json
from pathlib import Path
from types import SimpleNamespace

import pytest

import dashboard_broadcaster as pump
from qos_status import _CAKE_DIFFSERV_TINS, build_qos_stats, parse_cake_qos_json, parse_shaper_qos_json, qos_gql_fields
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
    iface = parse_shaper_qos_json(SHAPER_JSON, "eth3")
    assert iface is not None
    assert iface.interface == "eth3"
    assert iface.policy_name == "VYMGR_PROBE"
    assert [c.class_name for c in iface.classes] == ["root", "10", "default"]


def test_shaper_class_fields_and_counters():
    iface = parse_shaper_qos_json(SHAPER_JSON, "eth3")
    assert iface is not None
    by_name = {c.class_name: c for c in iface.classes}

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
    assert parse_shaper_qos_json(None, "eth3") is None
    assert parse_shaper_qos_json({}, "eth3") is None
    assert parse_shaper_qos_json({"qos": {}}, "eth3") is None
    assert parse_shaper_qos_json({"qos": None}, "eth3") is None
    # A cake-only interface is listed with no shaper classes.
    assert parse_shaper_qos_json({"qos": {"eth3": {}}}, "eth3") is None
    assert parse_shaper_qos_json({"qos": {"eth3": "no classes"}}, "eth3") is None
    # Only the interface that was asked for is read.
    assert parse_shaper_qos_json(SHAPER_JSON, "eth4") is None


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

# The ``ShowCakeQos`` result ``build_qos_stats`` passes the parser: the wrapped qdisc.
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


def test_cake_tins_keyed_and_mapped():
    res = parse_cake_qos_json(CAKE_JSON, "eth3")
    assert res is not None
    assert [(t.index, t.key) for t in res.tins] == [(0, "bulk"), (1, "best-effort"), (2, "voice")]

    be = res.tins[1]
    assert be.threshold_rate == 50_000_000      # 6_250_000 * 8
    assert be.sent_bytes == 123456
    assert be.sent_packets == 789
    assert be.drops == 4
    assert be.marks == 3                        # "ecn_mark" -> marks
    assert be.backlog_bytes == 1500


def test_cake_unknown_diffserv_sends_numbered_tins():
    qdisc = {**CAKE_QDISC, "options": {**CAKE_QDISC["options"], "diffserv": "diffserv8"}}
    # diffserv8 has no key list, so the screen numbers the tins.
    res = parse_cake_qos_json({"qos": {"eth3": qdisc}}, "eth3")
    assert res is not None
    assert [(t.index, t.key) for t in res.tins] == [(0, None), (1, None), (2, None)]


def test_cake_tin_count_that_differs_from_the_mode_sends_numbered_tins():
    qdisc = {**CAKE_QDISC, "options": {**CAKE_QDISC["options"], "diffserv": "diffserv4"}}
    res = parse_cake_qos_json({"qos": {"eth3": qdisc}}, "eth3")
    assert res is not None
    assert [(t.index, t.key) for t in res.tins] == [(0, None), (1, None), (2, None)]


def test_a_tin_carries_no_display_name_and_every_key_is_in_both_catalogs():
    """The card names a tin from ``qos.cake.tins``, so every locale has it (#1194)."""
    res = parse_cake_qos_json(CAKE_JSON, "eth3")
    assert res is not None and "name" not in res.tins[0].model_dump()
    sent = {key for keys in _CAKE_DIFFSERV_TINS.values() for key in keys}
    frontend = Path(__file__).resolve().parents[2] / "frontend"
    for locale in ("en", "zh-CN"):
        cake = json.loads((frontend / "messages" / locale / "qos.json").read_text(encoding="utf-8"))["cake"]
        assert set(cake["tins"]) == sent
        assert all(text.strip() for text in cake["tins"].values())
        assert "{number}" in cake["tinNumber"]
    view = (frontend / "src/components/qos/QoSCakeInterfaceView.tsx").read_text()
    assert 'tin.key ? t(`cake.tins.${tin.key}`) : t("cake.tinNumber", { number: tin.index })' in view
    assert "tin.name" not in view


def test_cake_non_cake_or_none_returns_none():
    assert parse_cake_qos_json({"qos": {"eth3": {"kind": "fq_codel"}}}, "eth3") is None
    assert parse_cake_qos_json(None, "eth3") is None
    assert parse_cake_qos_json({}, "eth3") is None
    assert parse_cake_qos_json({"qos": {}}, "eth3") is None
    assert parse_cake_qos_json({"qos": None}, "eth3") is None
    assert parse_cake_qos_json({"qos": {"eth3": "no qdisc"}}, "eth3") is None
    assert parse_cake_qos_json(CAKE_JSON, "eth4") is None


# ---------------------------------------------------------------------------
# Query fields, event payload and cake interfaces
# ---------------------------------------------------------------------------


def _qos_mapper(version: str) -> QoSMapper:
    mapper = CommandMapperRegistry.get_mapper("qos", version)
    assert isinstance(mapper, QoSMapper)
    return mapper


def _ok(result):
    return {"success": True, "errors": None, "data": {"result": result}}


# An op that raised ``vyos.opmode.Error`` ("<if> does not exist!", "QoS is not
# applied to <if>!"): the GraphQL session puts a marker in ``errors``.
REPORTED = {
    "success": False,
    "errors": ["op_mode_error"],
    "op_mode_error": {"name": "Error", "message": "pppoe0 does not exist!", "vyos_code": 9999},
    "data": None,
}
# Any other exception (a shaper on a missing device makes tc fail).
FAILED = {
    "success": False,
    "errors": ["OSError(1, 'failed to run command: tc -j -s class show dev pppoe0')"],
    "data": None,
}

TARGETS = {"shaper": [("eth3", "VYMGR_PROBE")], "cake": [("eth4", "CAKE_PROBE")]}


@pytest.mark.parametrize("version", VERSIONS)
def test_qos_fields_read_one_interface_each(version):
    fields = qos_gql_fields(
        '"key"',
        _qos_mapper(version),
        {"shaper": [("eth3", "S1"), ("eth5", "S2")], "cake": [("eth4", "C1"), ("eth\"6", "C2")]},
    )
    assert fields == [
        'Shaper_0: ShowShaperQos(data: {key: "key", ifname: "eth3", detail: true}) ' + SELECTION,
        'Shaper_1: ShowShaperQos(data: {key: "key", ifname: "eth5", detail: true}) ' + SELECTION,
        'Cake_0: ShowCakeQos(data: {key: "key", ifname: "eth4"}) ' + SELECTION,
        "Cake_1: ShowCakeQos(data: {key: \"key\", ifname: " + json.dumps('eth"6') + "}) " + SELECTION,
    ]
    assert qos_gql_fields('"key"', _qos_mapper(version), {}) == []


CAKE_STATS = {
    "interface": "eth4",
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
        {"index": 0, "key": "bulk", "threshold_rate": 3_125_000, "sent_bytes": 0, "sent_packets": 0, "drops": 0, "marks": 0, "backlog_bytes": 0},
        {"index": 1, "key": "best-effort", "threshold_rate": 50_000_000, "sent_bytes": 123456, "sent_packets": 789, "drops": 4, "marks": 3, "backlog_bytes": 1500},
        {"index": 2, "key": "voice", "threshold_rate": 12_500_000, "sent_bytes": 0, "sent_packets": 0, "drops": 0, "marks": 0, "backlog_bytes": 0},
    ],
}
CAKE_ETH4 = {"qos": {"eth4": CAKE_QDISC}}

SHAPER_CLASS_10 = {
    "class_name": "10", "queue_type": "fq_codel", "direction": "egress",
    "bandwidth": 30_000_000, "ceiling": 30_000_000,
    "bytes": 4096, "packets": 32, "drops": 2, "queued": 0,
    "overlimits": 5, "requeues": 1, "lended": 0, "borrowed": 0, "giants": 0,
}


def test_qos_stats_payload_is_the_event_contract():
    """Literal keys and values of the ``qos-stats`` event the dashboard reads."""
    data = build_qos_stats({"Shaper_0": _ok(SHAPER_JSON), "Cake_0": _ok(CAKE_ETH4)}, TARGETS)
    assert data is not None
    assert set(data) == {"applied", "interfaces", "cake"}
    assert data["applied"] is True
    [iface] = data["interfaces"]
    assert set(iface) == {"interface", "policy_name", "classes"}
    assert (iface["interface"], iface["policy_name"]) == ("eth3", "VYMGR_PROBE")
    assert [c["class_name"] for c in iface["classes"]] == ["root", "10", "default"]
    assert iface["classes"][1] == SHAPER_CLASS_10
    assert data["cake"] == [CAKE_STATS]


def test_a_vlan_interface_is_read_by_its_result_key():
    """Both labs key the result ``eth1_91`` for ``eth1.91``."""
    classes = {name: {**row, "interface_name": "eth1.91"} for name, row in SHAPER_JSON["qos"]["eth3"].items()}
    gql = {"Shaper_0": _ok({"qos": {"eth1_91": classes}}), "Cake_0": _ok({"qos": {"eth1_92": CAKE_QDISC}})}
    data = build_qos_stats(gql, {"shaper": [("eth1.91", "VYMGR_PROBE")], "cake": [("eth1.92", "CAKE_PROBE")]})
    assert data is not None
    [iface] = data["interfaces"]
    assert (iface["interface"], iface["policy_name"]) == ("eth1.91", "VYMGR_PROBE")
    assert iface["classes"][1] == SHAPER_CLASS_10
    assert data["cake"] == [{**CAKE_STATS, "interface": "eth1.92"}]


def test_an_interface_with_capitals_is_read_by_its_result_key():
    """A container network interface: both labs key ``pod-MyNet`` as ``pod_my_net``."""
    gql = {"Shaper_0": _ok({"qos": {"pod_my_net": SHAPER_JSON["qos"]["eth3"]}}), "Cake_0": _ok({"qos": {"pod_dm_znet": CAKE_QDISC}})}
    data = build_qos_stats(gql, {"shaper": [("pod-MyNet", "VYMGR_PROBE")], "cake": [("pod-DMZnet", "CAKE_PROBE")]})
    assert data is not None
    assert [iface["interface"] for iface in data["interfaces"]] == ["pod-MyNet"]
    assert data["cake"] == [{**CAKE_STATS, "interface": "pod-DMZnet"}]


def test_cake_only_device_is_applied():
    data = build_qos_stats({"Cake_0": _ok(CAKE_ETH4)}, {"cake": [("eth4", "CAKE_PROBE")]})
    assert data == {"applied": True, "interfaces": [], "cake": [CAKE_STATS]}


@pytest.mark.parametrize(
    "gql",
    [
        # The op reports the interface missing (a dialup link that is down).
        {"Shaper_0": REPORTED, "Cake_0": REPORTED},
        # No cake qdisc on the interface yet.
        {"Shaper_0": _ok({"qos": {"eth3": {}}}), "Cake_0": _ok("")},
        {"Shaper_0": REPORTED, "Cake_0": _ok(None)},
        {"Shaper_0": REPORTED, "Cake_0": _ok({"qos": {"eth4": {"kind": "fq_codel"}}})},
    ],
)
def test_qos_stats_payload_nothing_applied(gql):
    assert build_qos_stats(gql, TARGETS) == {"applied": False, "interfaces": [], "cake": []}


def test_no_targets_is_nothing_applied():
    assert build_qos_stats({}, {}) == {"applied": False, "interfaces": [], "cake": []}


def test_a_down_interface_does_not_hide_the_others():
    targets = {"shaper": [("pppoe0", "S1"), ("eth3", "VYMGR_PROBE")], "cake": [("pppoe1", "C1"), ("eth4", "CAKE_PROBE")]}
    gql = {"Shaper_0": REPORTED, "Shaper_1": _ok(SHAPER_JSON), "Cake_0": REPORTED, "Cake_1": _ok(CAKE_ETH4)}
    data = build_qos_stats(gql, targets)
    assert data is not None
    assert [i["interface"] for i in data["interfaces"]] == ["eth3"]
    assert data["cake"] == [CAKE_STATS]


@pytest.mark.parametrize(
    "gql",
    [
        None,
        {},
        {"Shaper_0": None, "Cake_0": _ok(CAKE_ETH4)},
        {"Shaper_0": FAILED, "Cake_0": _ok(CAKE_ETH4)},
        {"Shaper_0": _ok(SHAPER_JSON)},
        {"Shaper_0": _ok(SHAPER_JSON), "Cake_0": None},
        {"Shaper_0": _ok(SHAPER_JSON), "Cake_0": FAILED},
        {"Shaper_0": {"success": None, "data": {"result": SHAPER_JSON}}, "Cake_0": _ok(CAKE_ETH4)},
    ],
)
def test_a_failed_read_builds_no_payload(gql):
    """A field error or an op that failed keeps the card's last snapshot."""
    assert build_qos_stats(gql, TARGETS) is None


QOS_TREE = {
    "qos": {
        "interface": {
            "eth5": {"ingress": "L1"},
            "eth4": {"egress": "S1"},
            "eth3": {"egress": "C1"},
            "eth2": {"egress": "C2", "ingress": "L1"},
            "eth6": {"egress": "missing"},
            "eth8": {"egress": "F1"},
            # Verify rejects cake or shaper on ingress on both labs; the walk ignores them.
            "eth7": {"ingress": "C1"},
            "eth9": {"ingress": "S1"},
        },
        "policy": {
            "cake": {"C1": {"bandwidth": "10mbit"}, "C2": {"bandwidth": "20mbit"}},
            "shaper": {"S1": {"bandwidth": "10mbit"}},
            "fq-codel": {"F1": {}},
            "limiter": {"L1": {}},
        },
    }
}


@pytest.mark.parametrize("version", VERSIONS)
def test_stats_targets_are_the_egress_shaper_and_cake_bindings(version):
    mapper = _qos_mapper(version)
    assert mapper.stats_targets(QOS_TREE) == {
        "shaper": [("eth4", "S1")],
        "cake": [("eth2", "C2"), ("eth3", "C1")],
    }
    assert mapper.stats_targets({}) == {"shaper": [], "cake": []}
    assert mapper.stats_targets({"qos": {}}) == {"shaper": [], "cake": []}
    assert mapper.stats_targets({"qos": {"interface": {"eth3": {"egress": "C1"}}}}) == {"shaper": [], "cake": []}


class _Config:
    apikey = "key"
    protocol = "https"
    hostname = "router"
    port = 443
    verify = False


class _Service:
    config = _Config()
    retired = False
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

        def get_shaper_stats_op(self, ifname):
            return "TaggedShaper", {"ifname": f"tagged-{ifname}"}

        def get_cake_stats_op(self, ifname):
            return "TaggedCake", {"ifname": f"tagged-{ifname}"}

        def stats_targets(self, full_config):
            return {"shaper": [("tagged-sh", "P1")], "cake": [("tagged-cake", "P2")]}

    monkeypatch.setitem(CommandMapperRegistry._features, "qos", TaggedQoS)
    client = type("Client", (_Client,), {"queries": []})
    monkeypatch.setattr(pump.httpx, "AsyncClient", client)
    service = _Service()
    service.version = "2026.09.23-0027-rolling"
    asyncio.run(pump._fetch_graphql_dashboard(service, qos_targets=TARGETS))
    asyncio.run(pump._fetch_graphql_fast(service, qos_targets=TARGETS))
    assert len(client.queries) == 2
    for query in client.queries:
        assert 'Shaper_0: TaggedShaper(data: {key: "key", ifname: "tagged-eth3"})' in query
        assert 'Cake_0: TaggedCake(data: {key: "key", ifname: "tagged-eth4"})' in query

    broadcaster = pump.DeviceDataBroadcaster("instance", service=service)
    asyncio.run(broadcaster._refresh_config_state())
    assert broadcaster._cached_qos_targets == {"shaper": [("tagged-sh", "P1")], "cake": [("tagged-cake", "P2")]}
    # Each read loaded the mapper for the device's own version.
    assert versions and set(versions) == {"2026.09.23-0027-rolling"}


def _broadcast(gql):
    broadcaster = pump.DeviceDataBroadcaster("instance", service=_Service())
    pushed = []
    broadcaster._push_to_all = lambda event: pushed.append(event)
    broadcaster._broadcast_qos(gql, TARGETS)
    return pushed


def test_broadcaster_pushes_the_qos_stats_payload():
    pushed = _broadcast({"Shaper_0": REPORTED, "Cake_0": _ok(CAKE_ETH4)})
    assert pushed == [
        {"type": "qos-stats", "data": {"applied": True, "interfaces": [], "cake": [CAKE_STATS]}}
    ]


def test_broadcaster_keeps_the_last_snapshot_on_a_failed_read():
    def error(message):
        return [{"type": "error", "data": {"channel": "qos-stats", "message": message}}]

    assert _broadcast({"Shaper_0": _ok(SHAPER_JSON), "Cake_0": FAILED}) == error(FAILED["errors"][0])
    # Both reads failed the same way: the text once. An op's own report is no failure.
    assert _broadcast({"Shaper_0": FAILED, "Cake_0": FAILED}) == error(FAILED["errors"][0])
    assert _broadcast({"Shaper_0": REPORTED, "Cake_0": FAILED}) == error(FAILED["errors"][0])
    assert _broadcast({}) == error("")


def test_dashboard_stream_imports_no_router():
    """The broadcaster reads QoS through qos_status and the mapper, not a router."""
    tree = ast.parse((Path(__file__).resolve().parents[1] / "dashboard_broadcaster.py").read_text())
    modules = {node.module or "" for node in ast.walk(tree) if isinstance(node, ast.ImportFrom)}
    assert not {m for m in modules if m == "routers" or m.startswith("routers.")}


def _run_cycles(broadcaster, count, monkeypatch):
    """Drive ``_run`` for ``count`` cycles (slow first, then fast)."""
    calls = {"n": 0}

    async def sleep(_seconds):
        calls["n"] += 1
        if calls["n"] >= count:
            broadcaster._subscribers.clear()

    monkeypatch.setattr(pump.asyncio, "sleep", sleep)
    asyncio.run(broadcaster._run())


def _cycle_events(service, monkeypatch, answer):
    broadcaster = pump.DeviceDataBroadcaster("instance", service=service)
    queue: asyncio.Queue = asyncio.Queue(maxsize=256)
    broadcaster._subscribers.append((queue, frozenset()))
    seen: list = []

    async def fetch(_service, **kwargs):
        seen.append(kwargs.get("qos_targets"))
        return answer

    monkeypatch.setattr(pump, "_fetch_graphql_dashboard", fetch)
    monkeypatch.setattr(pump, "_fetch_graphql_fast", fetch)
    _run_cycles(broadcaster, 2, monkeypatch)
    events = []
    while not queue.empty():
        events.append(queue.get_nowait())
    return seen, [
        event for event in events
        if event["type"] == "qos-stats" or (event["type"] == "error" and event["data"].get("channel") == "qos-stats")
    ]


def test_no_qos_read_or_push_before_the_config_read(monkeypatch):
    """Unknown targets are not "nothing applied": the card keeps waiting."""

    class Unreadable(_Service):
        def get_full_config(self, refresh=False):
            raise RuntimeError("device down")

    seen, pushed = _cycle_events(Unreadable(), monkeypatch, {"Shaper_0": _ok(SHAPER_JSON)})
    assert seen == [None, None]
    assert pushed == []


def test_slow_and_fast_cycles_push_qos_stats_for_the_config_targets(monkeypatch):
    answer = {"Shaper_0": _ok({"qos": {"eth4": SHAPER_JSON["qos"]["eth3"]}}), "Cake_0": REPORTED, "Cake_1": REPORTED}
    seen, pushed = _cycle_events(_Service(), monkeypatch, answer)
    targets = {"shaper": [("eth4", "S1")], "cake": [("eth2", "C2"), ("eth3", "C1")]}
    assert seen == [targets, targets]
    assert len(pushed) == 2
    assert all([i["interface"] for i in event["data"]["interfaces"]] == ["eth4"] for event in pushed)
