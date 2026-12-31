"""The light pump behind the site overview: its query, what it makes of the answers, and its states."""

import asyncio
from typing import Any, cast
from unittest.mock import ANY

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
    "Uptime": _ok({"uptime": "1w 1d", "load_average": {"1": 0.25}}),
    "Memory": _ok({"total": 2000, "used": 500, "free": 1500}),
    "Version": _ok({"version": "1.4.3"}),
    "Storage": _ok({"filesystem": "/dev/xvda3", "use_percentage": "81"}),
    "DefaultRoute4": _ok([_route("eth0")]),
    "DefaultRoute6": _ok([]),
    "HaConfig": _ok(
        " vrrp {\n group LAN {\n     address 10.0.0.2/24 {\n     }\n     address 10.0.0.1/24 {\n     }\n"
        "     authentication {\n         password hunter2\n         type ah\n     }\n     vrid 10\n }\n }\n"
    ),
}
VRRP = {"Vrrp": _ok(VRRP_TEXT)}
ADDRESSES = {"LAN": ["10.0.0.1/24", "10.0.0.2/24"]}
# Both labs, for a path without configuration.
NO_VRRP = {
    "success": False, "data": None,
    "errors": ["ConfigSessionError('Configuration under specified path is empty\\n')"],
}


class Config:
    protocol, hostname, port, apikey, verify, instance_id = "https", "r1", 443, 'k"1', False, "i1"


class Service:
    config = Config()
    retired = False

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
        "ShowUptime(", "ShowMemory(", "ShowVersion(", "ShowStorage(",
        'ShowConfig(data: {key: "k\\"1", path: ["high-availability"]})',
    ):
        assert part in query
    assert query.count("(data:") == 8
    # The two that cost a router the most.
    assert "SystemStatus" not in query and "Show(" not in query


@pytest.mark.parametrize("version", VERSIONS)
def test_show_vrrp_is_a_request_of_its_own(version):
    query = rs.build_vrrp_query("key", version)["query"]
    assert query.count("(data:") == 1
    assert 'Show(data: {key: "key", path: ["vrrp"]})' in query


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


def test_each_unread_part_is_unknown():
    system = cast(dict, rs.build_system({**GOOD, "Uptime": FAILED, "Memory": FAILED}))
    assert system == {"version": "1.4.3", "uptime": None, "cpu": None, "memory": None, "disk": 81.0}
    unread = rs.build_system({"Uptime": FAILED, "Memory": FAILED, "Version": FAILED, "Storage": FAILED})
    assert set(unread.values()) == {None}


def test_interfaces_leave_out_the_loopback_and_are_not_added_up():
    assert rs.build_interfaces(GOOD) == [
        {"name": "eth0", "rx_bytes": 100, "tx_bytes": 10},
        {"name": "eth0.20", "rx_bytes": 40, "tx_bytes": 4},
    ]
    assert rs.build_interfaces({**GOOD, "InterfaceCounters": FAILED}) is None
    assert rs.build_interfaces({"InterfaceCounters": _ok([{"ifname": "eth0", "rx_bytes": None, "tx_bytes": 1}])}) == []


@pytest.mark.parametrize("version", VERSIONS)
def test_vrrp_groups_carry_their_virtual_addresses_and_no_secret(version):
    addresses = cast(dict, rs.virtual_addresses(GOOD, version))
    assert addresses == ADDRESSES
    assert rs.build_vrrp(VRRP, addresses) == [
        {"name": "LAN", "vrid": 10, "state": "MASTER", "addresses": ["10.0.0.1/24", "10.0.0.2/24"]}
    ]


def test_no_vrrp_is_told_from_an_unread_configuration():
    assert rs.virtual_addresses({"HaConfig": NO_VRRP}, "1.4") == {}
    assert rs.virtual_addresses({"HaConfig": FAILED}, "1.4") is None
    assert rs.virtual_addresses({}, "1.4") is None


def test_an_unread_state_is_unknown():
    assert rs.build_vrrp({"Vrrp": FAILED}, ADDRESSES) is None
    assert rs.build_vrrp(None, ADDRESSES) is None


def test_a_configured_group_that_does_not_run_has_no_state():
    silent = {"Vrrp": _ok("VRRP data is not available (wait time exceeded)")}
    assert rs.build_vrrp(silent, ADDRESSES) == [
        {"name": "LAN", "vrid": None, "state": None, "addresses": ["10.0.0.1/24", "10.0.0.2/24"]}
    ]


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("text,expected", [
    ("disable\nvrrp {\n group LAN {\n address 10.0.0.1/24 {\n }\n vrid 10\n }\n}\n", {}),
    ("vrrp {\n group LAN {\n disable\n vrid 10\n }\n group B {\n vrid 11\n }\n}\n", {"B": []}),
    ("virtual-server a {\n port 80\n}\n", {}),
])
def test_a_disabled_group_is_not_expected_to_run(version, text, expected):
    assert rs.virtual_addresses({"HaConfig": _ok(text)}, version) == expected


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


def _answering(monkeypatch, answer, slow=True):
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
    return asyncio.run(rs.fetch_summary(Service(), slow=slow))


def test_an_answer_with_one_good_field_is_online(monkeypatch):
    data = {"InterfaceCounters": _ok([]), "Storage": FAILED}
    assert _answering(monkeypatch, httpx.Response(200, json={"data": data})) == (data, rs.ONLINE)


def test_only_a_slow_poll_tells_a_refused_key_from_one_failed_op(monkeypatch):
    data = {"InterfaceCounters": FAILED}
    answer = httpx.Response(200, json={"data": data})
    assert _answering(monkeypatch, answer, slow=False) == (data, rs.ONLINE)
    assert _answering(monkeypatch, answer) == (None, rs.NO_DATA)


@pytest.mark.parametrize(
    "answer",
    [
        httpx.Response(404, json={"detail": "Not Found"}),  # GraphQL is off
        httpx.Response(502, text="Bad Gateway"),
        httpx.Response(200, json={"errors": [{"message": "x"}]}),
        httpx.Response(200, text="<html>"),
    ],
)
@pytest.mark.parametrize("slow", [True, False])
def test_a_reply_without_live_data_is_not_an_unreachable_router(monkeypatch, answer, slow):
    assert _answering(monkeypatch, answer, slow=slow) == (None, rs.NO_DATA)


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
    vrrp: list = [VRRP]
    vrrp_asked: list = []
    asked: list = []
    sent: list = []

    async def fetch(_service, *, slow):
        asked.append(slow)
        return script.pop(0)

    async def fetch_vrrp(_service):
        vrrp_asked.append(len(asked))
        return vrrp[0]

    monkeypatch.setattr(rs, "fetch_summary", fetch)
    monkeypatch.setattr(rs, "fetch_vrrp", fetch_vrrp)
    monkeypatch.setattr(made, "_push_to_all", sent.append)
    made.vrrp, made.vrrp_asked = vrrp, vrrp_asked  # type: ignore[attr-defined]
    made.script, made.asked, made.sent = script, asked, sent  # type: ignore[attr-defined]
    return cast(Any, made)


def _poll(pump, *answers):
    pump.script.extend(answers)
    pump.sent.clear()
    for _ in answers:
        assert asyncio.run(_poll_once(pump)) is True
    return pump.sent


async def _poll_once(pump):
    """One poll and the ``show vrrp`` it started."""
    went_on = await pump._poll()
    if pump._vrrp_task is not None:
        await pump._vrrp_task
        pump._vrrp_task = None
    return went_on


def _states(sent):
    return [e["data"]["state"] for e in sent if e["type"] == "state"]


def test_the_first_poll_sends_everything_and_every_third_is_slow(pump):
    sent = _poll(pump, *[(GOOD, rs.ONLINE)] * 4)
    assert [e["type"] for e in sent] == [
        "state", "system", "interfaces", "vrrp", "interfaces", "interfaces", "state", "system", "interfaces"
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
    assert _states(_poll(pump, (GOOD, rs.ONLINE), (None, rs.NO_ANSWER))) == ["online"]
    sent = _poll(pump, (None, rs.NO_ANSWER))
    assert _states(sent) == ["no-answer"]
    assert isinstance(sent[0]["data"]["last_answer"], float)


def test_one_reply_without_data_is_not_shown_and_two_are(pump):
    _poll(pump, (GOOD, rs.ONLINE))
    assert _states(_poll(pump, (None, rs.NO_DATA), (GOOD, rs.ONLINE))) == ["online"]
    assert _states(_poll(pump, (None, rs.NO_DATA), (None, rs.NO_DATA))) == ["no-data"]


def test_a_router_lost_after_replies_without_data_answered_then(pump):
    _poll(pump, (GOOD, rs.ONLINE))
    pump._last_answer = 1.0
    _poll(pump, (None, rs.NO_DATA), (None, rs.NO_DATA))
    sent = _poll(pump, (None, rs.NO_ANSWER))
    assert _states(sent) == ["no-answer"] and sent[0]["data"]["last_answer"] > 1.0


def test_a_failed_counter_read_is_unknown_and_the_router_stays_online(pump):
    failed = {"InterfaceCounters": FAILED}
    sent = _poll(pump, (GOOD, rs.ONLINE), (failed, rs.ONLINE), (failed, rs.ONLINE))
    assert _states(sent) == ["online"]
    assert [e["data"]["interfaces"] is None for e in sent if e["type"] == "interfaces"] == [False, True, True]
    assert pump.asked == [True, False, False]


def test_a_router_that_comes_back_is_read_whole(pump):
    _poll(pump, (GOOD, rs.ONLINE), (None, rs.NO_ANSWER), (None, rs.NO_ANSWER))
    sent = _poll(pump, (GOOD, rs.ONLINE))
    assert pump.asked[-1] is True
    assert [e["type"] for e in sent] == ["state", "system", "interfaces", "vrrp"]


def test_an_unreadable_part_does_not_stop_the_pump(pump, monkeypatch):
    monkeypatch.setattr(rs, "build_system", lambda _gql: 1 / 0)
    assert _states(_poll(pump, (GOOD, rs.ONLINE), (GOOD, rs.ONLINE))) == ["online"]


FAST = {"InterfaceCounters": GOOD["InterfaceCounters"]}


def _slow_polls(pump, *answers):
    """Each answer as a slow poll, with the fast ones between; the VRRP events sent."""
    sent = []
    for answer in answers:
        sent += _poll(pump, (answer, rs.ONLINE), (FAST, rs.ONLINE), (FAST, rs.ONLINE))
    return [e["data"]["groups"] for e in sent if e["type"] == "vrrp"]


def test_show_vrrp_runs_on_every_second_slow_poll(pump):
    assert len(_slow_polls(pump, *[GOOD] * 4)) == 2
    assert pump.vrrp_asked == [1, 7]


def test_a_router_without_vrrp_is_never_asked_for_its_state(pump):
    assert _slow_polls(pump, *[{**GOOD, "HaConfig": NO_VRRP}] * 3) == [[], []]
    assert pump.vrrp_asked == []


def test_a_changed_vrrp_configuration_is_read_at_once(pump):
    none = {**GOOD, "HaConfig": NO_VRRP}
    groups = _slow_polls(pump, none, GOOD, none, none)
    assert [len(g) for g in groups] == [0, 1, 0]
    assert pump.vrrp_asked == [4]


def test_an_unread_configuration_keeps_the_addresses_and_an_unread_state_is_sent_as_unknown(pump):
    unread = {**GOOD, "HaConfig": FAILED}
    assert [g[0]["addresses"] for g in _slow_polls(pump, GOOD, GOOD, unread, unread)] == [ADDRESSES["LAN"]] * 2
    for answer in (None, {"Vrrp": FAILED}):
        pump.vrrp[0] = answer
        assert _slow_polls(pump, GOOD, GOOD) == [None]


def test_a_configuration_that_was_never_read_is_not_no_vrrp(pump):
    assert _slow_polls(pump, {**GOOD, "HaConfig": FAILED}, GOOD) == [None, [ANY]]


def test_a_service_retired_during_show_vrrp_sends_no_groups(pump, monkeypatch):
    async def fetch_vrrp(service):
        service.retired = True
        return VRRP

    monkeypatch.setattr(rs, "fetch_vrrp", fetch_vrrp)
    pump.script.append((GOOD, rs.ONLINE))
    asyncio.run(_poll_once(pump))
    assert [e["type"] for e in pump.sent] == ["state", "system", "interfaces"]


def test_the_counters_do_not_wait_for_show_vrrp(pump, monkeypatch):
    async def never(_service):
        await asyncio.Event().wait()

    monkeypatch.setattr(rs, "fetch_vrrp", never)
    pump.script.extend([(GOOD, rs.ONLINE), (FAST, rs.ONLINE)])

    async def run():
        assert await pump._poll() and await pump._poll()
        hanging = pump._vrrp_task
        pump._cancel_fetches()
        await asyncio.wait({hanging}, timeout=1)
        return hanging.cancelled()

    assert asyncio.run(run()) is True
    assert [e["type"] for e in pump.sent] == ["state", "system", "interfaces", "interfaces"]


def test_a_vrrp_state_that_cannot_be_parsed_is_unknown(pump, monkeypatch):
    monkeypatch.setattr(rs, "build_vrrp", lambda *_args: 1 / 0)
    assert _slow_polls(pump, GOOD) == [None]


def test_nothing_from_before_an_outage_is_told_to_a_late_subscriber(pump):
    _poll(pump, (GOOD, rs.ONLINE), (None, rs.NO_ANSWER), (None, rs.NO_ANSWER))
    assert list(pump._latest) == ["state"]


def test_a_retired_service_sends_nothing(pump):
    pump.script.append((GOOD, rs.ONLINE))
    pump._service.retired = True
    assert asyncio.run(pump._poll()) is False
    assert pump.sent == []


def test_subscribers_share_one_pump_and_a_late_one_gets_the_latest(monkeypatch):
    monkeypatch.setattr(rs, "_pumps", {})

    async def fetch(_service, *, slow):
        return GOOD, rs.ONLINE

    async def fetch_vrrp(_service):
        return VRRP

    monkeypatch.setattr(rs, "fetch_summary", fetch)
    monkeypatch.setattr(rs, "fetch_vrrp", fetch_vrrp)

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

    assert asyncio.run(run()) == ["state", "system", "interfaces", "vrrp"]
