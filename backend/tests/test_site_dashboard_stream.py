"""Site dashboard stream: per-instance gating, multiplexing, and teardown.

The stream rides each instance's shared DeviceDataBroadcaster. These tests
swap the broadcaster and the database for fakes and drive the SSE generator
directly.
"""

import asyncio
import json
from contextlib import asynccontextmanager
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

import routers.site_dashboard.site_dashboard as sd
from rbac_permissions import FeatureGroup

ALL_EVENTS = {"system-info", "interface-counters", "vrrp-status"}


def _row(iid, name, active=True):
    return {
        "id": iid, "name": name, "host": f"{name}.example", "port": 443,
        "apiKey": "secret-key", "protocol": "https", "verifySsl": False,
        "vyosVersion": "1.5", "isActive": active, "timeout": 10,
    }


class FakeBroadcaster:
    def __init__(self):
        self.queues = []
        self.unsubscribed = []

    def subscribe(self, interests=None):
        q = asyncio.Queue()
        self.queues.append(q)
        return q

    def unsubscribe(self, q):
        self.unsubscribed.append(q)


class FakeRequest:
    def __init__(self, session_id="sess-1"):
        self.state = SimpleNamespace(user={"id": "u1"}, session_id=session_id, org=None)
        self.disconnected = False

    async def is_disconnected(self):
        return self.disconnected


@pytest.fixture
def env(monkeypatch):
    """Two active routers and one inactive one; the user is a site ADMIN."""
    rows = [_row("i1", "r1"), _row("i2", "r2"), _row("i3", "r3", active=False)]
    state = SimpleNamespace(rows=rows, sees_all=True, grants={}, alive=True, broadcasters={})

    @asynccontextmanager
    async def scoped(_request):
        yield object()

    async def instances(_conn, _site_id, _user_id):
        return state.rows, state.sees_all

    async def check(_conn, _user, iid, feature, _level, org_id=None):
        return feature in state.grants.get(iid, set())

    async def alive(_request, _session_id):
        return state.alive

    def get_broadcaster(service):
        return state.broadcasters.setdefault(service.config.instance_id, FakeBroadcaster())

    monkeypatch.setattr(sd, "request_scoped_conn", scoped)
    monkeypatch.setattr(sd, "site_instances_for_user", instances)
    monkeypatch.setattr(sd, "check_permission", check)
    monkeypatch.setattr(sd, "_session_alive", alive)
    monkeypatch.setattr(sd, "_get_broadcaster", get_broadcaster)
    monkeypatch.setattr(sd, "cached_session_service", lambda _iid: None)
    monkeypatch.setattr(sd, "_TICK_SECONDS", 0.01)
    return state


def _parse(chunk):
    if chunk.startswith(":"):
        return None, None
    lines = dict(line.split(": ", 1) for line in chunk.strip().split("\n"))
    return lines["event"], json.loads(lines["data"])


async def _collect(response, request, until, limit=50):
    """Read SSE chunks until ``until(events)`` holds, then disconnect."""
    events = []
    it = response.body_iterator
    try:
        for _ in range(limit):
            chunk = await asyncio.wait_for(it.__anext__(), timeout=2)
            kind, data = _parse(chunk)
            if kind:
                events.append((kind, data))
            if until(events):
                break
    except StopAsyncIteration:
        pass  # The stream closed on its own; return what it sent.
    request.disconnected = True
    await it.aclose()
    return events


# ---------------------------------------------------------------------------
# Totals
# ---------------------------------------------------------------------------


def test_interface_totals_sum_every_port_but_loopback():
    totals = sd.interface_totals({"interfaces": [
        {"interface": "eth0", "rx_bytes": 100, "tx_bytes": 10, "rx_errors": 1, "tx_dropped": 2},
        {"interface": "eth1", "rx_bytes": 50, "tx_bytes": 5, "rx_errors": 0, "tx_dropped": 3},
        {"interface": "lo", "rx_bytes": 999, "tx_bytes": 999, "rx_errors": 9},
    ]})
    assert totals["interfaces"] == 2
    assert totals["rx_bytes"] == 150
    assert totals["tx_bytes"] == 15
    assert totals["rx_errors"] == 1
    assert totals["tx_dropped"] == 5


@pytest.mark.parametrize("payload", [None, {}, {"interfaces": None}, {"interfaces": []}])
def test_interface_totals_of_nothing_is_zero(payload):
    totals = sd.interface_totals(payload)
    assert totals["interfaces"] == 0
    assert totals["rx_bytes"] == 0


# ---------------------------------------------------------------------------
# Who sees what
# ---------------------------------------------------------------------------


def test_site_admin_gets_every_event_on_every_instance(env):
    allowed = asyncio.run(sd._allowed_features(FakeRequest(), "s1", "u1"))
    assert set(allowed) == {"i1", "i2", "i3"}
    assert all(a["events"] == ALL_EVENTS for a in allowed.values())


def test_non_admin_is_gated_per_instance_and_feature(env):
    env.sees_all = False
    env.grants = {
        "i1": {FeatureGroup.SYSTEM},
        "i2": {FeatureGroup.INTERFACES, FeatureGroup.HIGH_AVAILABILITY},
        # i3: a role on the instance but no feature grant -> left out.
    }
    allowed = asyncio.run(sd._allowed_features(FakeRequest(), "s1", "u1"))
    assert set(allowed) == {"i1", "i2"}
    assert allowed["i1"]["events"] == {"system-info"}
    assert allowed["i2"]["events"] == {"interface-counters", "vrrp-status"}


def test_unknown_or_unreadable_site_is_404(env):
    env.rows = []
    with pytest.raises(HTTPException) as exc:
        asyncio.run(sd.stream_site_dashboard(FakeRequest(), "nope"))
    assert exc.value.status_code == 404


def test_api_token_callers_are_refused(env):
    with pytest.raises(HTTPException) as exc:
        asyncio.run(sd.stream_site_dashboard(FakeRequest(session_id=None), "s1"))
    assert exc.value.status_code == 403


# ---------------------------------------------------------------------------
# The stream
# ---------------------------------------------------------------------------


def test_stream_multiplexes_tagged_events_and_tears_down(env):
    env.sees_all = False
    env.grants = {
        "i1": {FeatureGroup.SYSTEM, FeatureGroup.INTERFACES},  # no HIGH_AVAILABILITY
        "i2": {FeatureGroup.SYSTEM},
        "i3": {FeatureGroup.SYSTEM},
    }
    request = FakeRequest()

    async def run():
        response = await sd.stream_site_dashboard(request, "s1")
        it = response.body_iterator
        # site + three initial statuses are sent before any router speaks.
        head = [_parse(await it.__anext__()) for _ in range(4)]
        b1 = env.broadcasters["i1"]
        q1 = b1.queues[0]
        await q1.put({"type": "vrrp-status", "data": {"groups": []}})  # not granted
        await q1.put({"type": "interface-counters", "data": {"interfaces": [
            {"interface": "eth0", "rx_bytes": 7, "tx_bytes": 3},
            {"interface": "lo", "rx_bytes": 100},
        ]}})
        await q1.put({"type": "system-info", "data": {"load": {"load_1min": 1.0}}})
        rest = []
        while len([e for e in rest if e[0] != "instance-status"]) < 2:
            rest.append(_parse(await asyncio.wait_for(it.__anext__(), timeout=2)))
        request.disconnected = True
        await it.aclose()
        return head, rest

    head, rest = asyncio.run(run())

    kind, site = head[0]
    assert kind == "site"
    assert [i["instance_id"] for i in site["instances"]] == ["i1", "i2", "i3"]
    assert "apiKey" not in json.dumps(site) and "secret-key" not in json.dumps(site)
    assert dict((d["instance_id"], d["status"]) for _, d in head[1:]) == {
        "i1": "connecting", "i2": "connecting", "i3": "inactive",
    }
    # The inactive router is never subscribed.
    assert "i3" not in env.broadcasters

    assert ("instance-status", {"instance_id": "i1", "status": "online"}) in rest
    data_events = [e for e in rest if e[0] != "instance-status"]
    assert data_events[0] == ("interface-totals", {"instance_id": "i1", "data": {
        "rx_bytes": 7, "tx_bytes": 3, "rx_packets": 0, "tx_packets": 0,
        "rx_errors": 0, "tx_errors": 0, "rx_dropped": 0, "tx_dropped": 0,
        "interfaces": 1,
    }})
    assert data_events[1] == ("system-info", {"instance_id": "i1", "data": {"load": {"load_1min": 1.0}}})
    assert not any(k == "vrrp-status" for k, _ in rest)

    # Every subscription is released when the client goes away.
    for b in env.broadcasters.values():
        assert b.unsubscribed == b.queues


def test_silent_router_is_reported_unreachable(env, monkeypatch):
    monkeypatch.setattr(sd, "_STALE_AFTER_SECONDS", 0.05)
    request = FakeRequest()

    async def run():
        response = await sd.stream_site_dashboard(request, "s1")
        return await _collect(
            response, request,
            until=lambda ev: sum(1 for k, d in ev if k == "instance-status" and d["status"] == "unreachable") == 2,
        )

    events = asyncio.run(run())
    unreachable = {d["instance_id"] for k, d in events if k == "instance-status" and d["status"] == "unreachable"}
    assert unreachable == {"i1", "i2"}


def test_stream_closes_when_the_login_session_ends(env, monkeypatch):
    monkeypatch.setattr(sd, "_RECHECK_SECONDS", 0.02)
    request = FakeRequest()

    async def run():
        response = await sd.stream_site_dashboard(request, "s1")
        it = response.body_iterator
        for _ in range(4):
            await it.__anext__()
        env.alive = False
        # The generator must finish on its own, without a client disconnect.
        rest = []
        async for chunk in it:
            rest.append(chunk)
            assert len(rest) < 20
        return rest

    asyncio.run(asyncio.wait_for(run(), timeout=3))
    for b in env.broadcasters.values():
        assert b.unsubscribed == b.queues


def test_stream_closes_when_a_grant_is_revoked(env, monkeypatch):
    monkeypatch.setattr(sd, "_RECHECK_SECONDS", 0.02)
    request = FakeRequest()

    async def run():
        response = await sd.stream_site_dashboard(request, "s1")
        it = response.body_iterator
        for _ in range(4):
            await it.__anext__()
        env.rows = env.rows[:1]  # the user lost access to r2 and r3
        async for _chunk in it:
            pass

    asyncio.run(asyncio.wait_for(run(), timeout=3))
