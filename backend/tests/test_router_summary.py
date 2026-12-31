"""The light pump behind the site overview: its query, what it makes of the answers, and its states."""

import asyncio
import threading
from types import SimpleNamespace
from typing import Any, cast

import httpx
import pytest

import router_summary as rs
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.system.default_route import DefaultRouteMapper

VERSIONS = ("1.4", "1.5")


def _ok(result):
    return {"success": True, "errors": None, "data": {"result": result}}


FAILED = {"success": False, "errors": ["ConfigSessionError('no')"], "data": None}


def _route(interface, *, selected=True, active=True):
    return {"selected": selected, "nexthops": [{"active": active, "interface_name": interface}]}


VRRP_TEXT = (
    "Name    Interface      VRID  State      Priority  Last Transition\n"
    "------  -----------  ------  -------  ----------  -----------------\n"
    "LAN     eth1             10  MASTER          200  1m4s\n"
)
GOOD = {
    "InterfaceCounters": _ok([
        {"ifname": "eth0", "rx_bytes": 100, "tx_bytes": 10},
        {"ifname": "eth0.20", "rx_bytes": 40, "tx_bytes": 4},
        {"ifname": "lo", "rx_bytes": 999, "tx_bytes": 999},
    ]),
    "SystemStatus": _ok({
        "version": {"version": "1.4.3"},
        "uptime": {"uptime": "1w 1d", "load_average": {"1": 0.25}},
        "ram": {"total": 2000, "used": 500, "free": 1500},
    }),
    "Storage": _ok({"filesystem": "/dev/xvda3", "use_percentage": "81"}),
    "DefaultRoute4": _ok([_route("eth0")]),
    "DefaultRoute6": _ok([]),
    "Vrrp": _ok(VRRP_TEXT),
}
# What both labs answer to a REST showConfig of the section.
VRRP_CONFIG = {
    "group": {
        "LAN": {
            "vrid": "10", "interface": "eth1", "address": {"10.0.0.2/24": {}, "10.0.0.1/24": {}},
            "authentication": {"type": "ah", "password": "hunter2"},
        }
    }
}


class Config:
    protocol, hostname, port, apikey, verify, instance_id = "https", "r1", 443, 'k"1', False, "i1"


class Service:
    config = Config()
    retired = False

    def __init__(self, status=200, result: Any = VRRP_CONFIG):
        self.read: list = []
        self.answer = SimpleNamespace(status=status, result=result, error=None)
        self.device = SimpleNamespace(retrieve_show_config=self._show_config)

    def _show_config(self, path):
        self.read.append((path, threading.get_ident()))
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer

    def get_version(self):
        return "1.4"

    def get_full_config(self, refresh=False):
        raise AssertionError("the overview never reads the whole configuration")


# ---------------------------------------------------------------------------
# The query
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("version", VERSIONS)
def test_fast_poll_reads_only_the_counters(version):
    query = rs.build_summary_query("key", version, slow=False)["query"]
    assert query.count("(data:") == 1
    assert "ShowCountersInterfaces" in query


@pytest.mark.parametrize("version", VERSIONS)
def test_slow_poll_reads_what_a_row_shows(version):
    query = rs.build_summary_query('k"1', version, slow=True)["query"]
    for part in (
        'ShowRoute(data: {key: "k\\"1", family: inet, net: "0.0.0.0/0"})',
        'ShowRoute(data: {key: "k\\"1", family: inet6, net: "::/0"})',
        "SystemStatus(", "ShowStorage(", 'path: ["vrrp"]',
    ):
        assert part in query
    assert query.count("(data:") == 6


# ---------------------------------------------------------------------------
# The answers
# ---------------------------------------------------------------------------


def test_system_is_in_percent():
    assert rs.build_system(GOOD) == {
        "version": "1.4.3", "uptime": "1w 1d", "cpu": 25.0, "memory": 25.0, "disk": 81.0
    }


@pytest.mark.parametrize("storage", [FAILED, _ok(None), _ok({}), _ok({"use_percentage": "n/a"})])
def test_an_unread_disk_is_unknown_and_the_rest_is_kept(storage):
    system = cast(dict, rs.build_system({**GOOD, "Storage": storage}))
    assert (system["disk"], system["memory"]) == (None, 25.0)


def test_unread_status_makes_no_system():
    assert rs.build_system({**GOOD, "SystemStatus": FAILED}) is None


def test_interfaces_leave_out_the_loopback_and_are_not_added_up():
    assert rs.build_interfaces(GOOD) == [
        {"name": "eth0", "rx_bytes": 100, "tx_bytes": 10},
        {"name": "eth0.20", "rx_bytes": 40, "tx_bytes": 4},
    ]
    assert rs.build_interfaces({**GOOD, "InterfaceCounters": FAILED}) is None


def test_vrrp_groups_carry_their_virtual_addresses_and_no_secret():
    service = Service()
    addresses = cast(dict, rs.read_virtual_addresses(service))
    assert [path for path, _thread in service.read] == [["high-availability", "vrrp"]]
    groups = rs.build_vrrp(GOOD, addresses)
    assert groups == [{"name": "LAN", "vrid": 10, "state": "MASTER", "addresses": ["10.0.0.1/24", "10.0.0.2/24"]}]


@pytest.mark.parametrize("answer", [{"status": 400, "result": {}}, {"result": "text"}, {"result": None}])
def test_unread_addresses_are_unknown(answer):
    assert rs.read_virtual_addresses(Service(**answer)) is None
    assert cast(list, rs.build_vrrp(GOOD, {}))[0]["addresses"] == []


def test_vrrp_that_is_not_configured_is_no_group_and_a_failed_read_is_unknown():
    assert rs.build_vrrp({**GOOD, "Vrrp": _ok("VRRP not configured!\n")}, {}) == []
    assert rs.build_vrrp({**GOOD, "Vrrp": FAILED}, {}) is None


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize(
    "v4,v6,expected",
    [
        ([_route("eth0")], [_route("eth9")], "eth0"),
        ([], [_route("eth9")], "eth9"),
        ([_route("eth0", selected=False), _route("pppoe0")], [], "pppoe0"),
        ([_route("eth0", active=False)], [], None),
        ([{"selected": True, "nexthops": [{"active": True, "blackhole": True}]}], [], None),
        ([], [], None),
    ],
)
def test_the_default_route_names_its_interface(version, v4, v6, expected):
    mapper = CommandMapperRegistry.get_mapper("default_route", version)
    assert type(mapper) is DefaultRouteMapper
    assert mapper.interface({"DefaultRoute4": _ok(v4), "DefaultRoute6": _ok(v6)}) == expected


# ---------------------------------------------------------------------------
# One request
# ---------------------------------------------------------------------------


def _answering(monkeypatch, answer):
    class Client:
        def __init__(self, **_kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_exc):
            return False

        async def post(self, url, **_kwargs):
            if isinstance(answer, Exception):
                raise answer
            return answer

    monkeypatch.setattr(rs.httpx, "AsyncClient", Client)
    return asyncio.run(rs.fetch_summary(Service(), slow=False))


def test_an_answer_with_one_good_field_is_online(monkeypatch):
    data = {"InterfaceCounters": _ok([]), "Vrrp": FAILED}
    assert _answering(monkeypatch, httpx.Response(200, json={"data": data})) == (data, rs.ONLINE)


@pytest.mark.parametrize(
    "answer",
    [
        httpx.Response(404, json={"detail": "Not Found"}),  # GraphQL is off
        httpx.Response(200, json={"data": {"InterfaceCounters": FAILED}}),  # the key is refused
        httpx.Response(200, json={"errors": [{"message": "x"}]}),
        httpx.Response(200, text="<html>"),
    ],
)
def test_a_reply_without_live_data_is_not_an_unreachable_router(monkeypatch, answer):
    assert _answering(monkeypatch, answer) == (None, rs.NO_DATA)


@pytest.mark.parametrize("error", [httpx.ConnectError("no"), httpx.ConnectTimeout("no"), httpx.ReadTimeout("no")])
def test_no_reply_is_no_answer(monkeypatch, error):
    assert _answering(monkeypatch, error) == (None, rs.NO_ANSWER)


# ---------------------------------------------------------------------------
# The pump
# ---------------------------------------------------------------------------


@pytest.fixture
def pump(monkeypatch):
    """A pump whose polls answer from ``script``, without its task."""
    made = rs.RouterSummaryPump("i1", Service())
    script: list = []
    asked: list = []
    sent: list = []

    async def fetch(_service, *, slow):
        asked.append(slow)
        return script.pop(0)

    monkeypatch.setattr(rs, "fetch_summary", fetch)
    monkeypatch.setattr(made, "_push_to_all", sent.append)
    made.script, made.asked, made.sent = script, asked, sent  # type: ignore[attr-defined]
    return cast(Any, made)


def _poll(pump, *answers):
    pump.script.extend(answers)
    pump.sent.clear()
    for _ in answers:
        assert asyncio.run(pump._poll()) is True
    return pump.sent


def _states(sent):
    return [e["data"]["state"] for e in sent if e["type"] == "state"]


def test_the_first_poll_sends_everything_and_every_third_is_slow(pump):
    sent = _poll(pump, *[(GOOD, rs.ONLINE)] * 4)
    assert [e["type"] for e in sent] == [
        "state", "system", "vrrp", "interfaces", "interfaces", "interfaces", "system", "vrrp", "interfaces"
    ]
    assert pump.asked == [True, False, False, True]
    counters = [e["data"] for e in sent if e["type"] == "interfaces"]
    assert {c["default"] for c in counters} == {"eth0"}
    assert all(isinstance(c["at"], float) for c in counters)


def test_a_failed_route_read_keeps_the_last_interface_and_a_missing_route_does_not(pump):
    lost = {**GOOD, "DefaultRoute4": FAILED}
    gone = {**GOOD, "DefaultRoute4": _ok([])}
    fast = {"InterfaceCounters": GOOD["InterfaceCounters"]}
    sent = _poll(pump, (GOOD, rs.ONLINE), *[(fast, rs.ONLINE)] * 2, (lost, rs.ONLINE), *[(fast, rs.ONLINE)] * 2, (gone, rs.ONLINE))
    assert [e["data"]["default"] for e in sent if e["type"] == "interfaces"] == ["eth0"] * 6 + [None]


def test_a_router_that_never_answered_is_lost_at_once(pump):
    sent = _poll(pump, (None, rs.NO_ANSWER))
    assert sent == [{"type": "state", "data": {"state": "no-answer", "last_answer": None}}]


def test_one_missed_poll_does_not_lose_a_router_and_two_do(pump):
    _poll(pump, (GOOD, rs.ONLINE))
    assert _states(_poll(pump, (None, rs.NO_ANSWER))) == []
    assert _states(_poll(pump, (GOOD, rs.ONLINE), (None, rs.NO_ANSWER))) == []
    sent = _poll(pump, (None, rs.NO_ANSWER))
    assert _states(sent) == ["no-answer"]
    assert isinstance(sent[0]["data"]["last_answer"], float)


def test_a_reply_without_data_shows_at_once(pump):
    assert _states(_poll(pump, (GOOD, rs.ONLINE), (None, rs.NO_DATA))) == ["online", "no-data"]


def test_a_router_that_comes_back_is_read_whole(pump):
    _poll(pump, (GOOD, rs.ONLINE), (None, rs.NO_ANSWER), (None, rs.NO_ANSWER))
    sent = _poll(pump, (GOOD, rs.ONLINE))
    assert pump.asked[-1] is True
    assert [e["type"] for e in sent] == ["state", "system", "vrrp", "interfaces"]


def test_an_unreadable_part_does_not_stop_the_pump(pump, monkeypatch):
    monkeypatch.setattr(rs, "build_system", lambda _gql: 1 / 0)
    assert _states(_poll(pump, (GOOD, rs.ONLINE), (GOOD, rs.ONLINE))) == ["online"]


def _addresses(sent):
    return [e["data"]["groups"][0]["addresses"] for e in sent if e["type"] == "vrrp"]


def test_the_addresses_are_read_off_the_event_loop_and_a_failed_read_keeps_them(pump):
    service = pump._service
    fast = {"InterfaceCounters": GOOD["InterfaceCounters"]}
    assert _addresses(_poll(pump, *[(GOOD, rs.ONLINE)])) == [["10.0.0.1/24", "10.0.0.2/24"]]
    assert [thread != threading.get_ident() for _path, thread in service.read] == [True]
    _poll(pump, (fast, rs.ONLINE), (fast, rs.ONLINE))
    assert len(service.read) == 1
    service.answer = RuntimeError("no")
    assert _addresses(_poll(pump, (GOOD, rs.ONLINE))) == [["10.0.0.1/24", "10.0.0.2/24"]]


def test_a_router_without_vrrp_is_not_asked_for_addresses(pump):
    _poll(pump, ({**GOOD, "Vrrp": _ok("VRRP not configured!\n")}, rs.ONLINE))
    assert pump._service.read == []


def test_a_retired_service_sends_nothing(pump):
    pump.script.append((GOOD, rs.ONLINE))
    pump._service.retired = True
    assert asyncio.run(pump._poll()) is False
    assert pump.sent == []


def test_subscribers_share_one_pump_and_a_late_one_gets_the_latest(monkeypatch):
    monkeypatch.setattr(rs, "_pumps", {})

    async def fetch(_service, *, slow):
        return GOOD, rs.ONLINE

    monkeypatch.setattr(rs, "fetch_summary", fetch)

    async def run():
        first = rs.summary_pump(Service())
        queue = first.subscribe()
        for _ in range(4):
            await asyncio.wait_for(queue.get(), 1)
        assert rs.summary_pump(Service()) is first
        late = first.subscribe()
        kinds = [late.get_nowait()["type"] for _ in range(late.qsize())]
        first.unsubscribe(queue)
        assert rs._pumps == {"i1": first}
        first.unsubscribe(late)
        assert rs._pumps == {}
        return kinds

    assert asyncio.run(run()) == ["state", "system", "vrrp", "interfaces"]
