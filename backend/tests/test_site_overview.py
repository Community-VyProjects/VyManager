"""Site overview stream: who sees what, one queue for every router, and when it ends."""

import asyncio
import json
from contextlib import asynccontextmanager
from types import SimpleNamespace
from typing import Any, cast

import pytest
from fastapi import HTTPException
from fastapi_permissions import require_browser_login

import routers.site_overview.site_overview as so
from rbac_permissions import FeatureGroup, PermissionLevel
from site_access import SiteInstance, readable_site_instances
from stream_auth import RecheckClock

EVERYTHING = frozenset(so._FEATURES.values())


def _row(iid, active=True, **over):
    return {
        "instance_id": iid, "instance_name": f"r{iid[1:]}", "host": f"{iid}.example", "port": 443,
        "api_key": "secret-key", "is_active": active, "site_id": "s1", "vyos_version": "1.5", "protocol": "https",
        "verify_ssl": False, "commit_confirm_enabled": False, "commit_confirm_minutes": 5, "timeout": 10,
        "org_id": "o1", **over,
    }


class Pump:
    def __init__(self):
        self.queues: list = []
        self.left: list = []

    def subscribe(self):
        self.queues.append(asyncio.Queue())
        return self.queues[-1]

    def unsubscribe(self, queue):
        self.left.append(queue)

    def send(self, kind, data):
        for queue in self.queues:
            queue.put_nowait({"type": kind, "data": data})


class StreamRequest:
    def __init__(self):
        self.state = SimpleNamespace(user={"id": "u1"})
        self.gone = False

    async def is_disconnected(self):
        return self.gone


@pytest.fixture
def env(monkeypatch):
    """Two active routers and one that is inactive, all readable; the clock never comes due by itself."""
    state = SimpleNamespace(
        site=[SiteInstance(_row("i1"), EVERYTHING), SiteInstance(_row("i2"), EVERYTHING),
              SiteInstance(_row("i3", active=False), EVERYTHING)],
        login={"in_date": True}, pumps={}, revocations=asyncio.Queue(), unsubscribed=[], edited=set(), time=0.0,
        built=[],
    )

    @asynccontextmanager
    async def scoped(_request):
        yield object()

    async def readable(_request, _site, _user, _features):
        return state.site

    async def login(_conn, _request):
        return state.login

    def service(instance, org_id):
        if instance["id"] in state.edited:
            raise HTTPException(status_code=409, detail="edited")
        state.built.append((instance["id"], org_id))
        return instance["id"]

    monkeypatch.setattr(so, "request_scoped_conn", scoped)
    monkeypatch.setattr(so, "readable_site_instances", readable)
    monkeypatch.setattr(so, "read_login", login)
    monkeypatch.setattr(so, "instance_service", service)
    monkeypatch.setattr(so, "summary_pump", lambda iid: state.pumps.setdefault(iid, Pump()))
    monkeypatch.setattr(so, "RecheckClock", lambda: RecheckClock(30.0, now=lambda: state.time))
    monkeypatch.setattr(so, "_KEEP_ALIVE_SECONDS", 0.01)
    monkeypatch.setattr(so.revocation_bus, "subscribe", lambda: state.revocations)
    monkeypatch.setattr(so.revocation_bus, "unsubscribe", state.unsubscribed.append)
    return state


async def _open(request):
    response = await so.stream_site_overview(cast(Any, request), "s1")
    return cast(Any, response.body_iterator)


async def _next(stream):
    """The next event, past the keep-alive comments."""
    while True:
        chunk = await asyncio.wait_for(stream.__anext__(), 2)
        if not chunk.startswith(":"):
            lines = dict(line.split(": ", 1) for line in chunk.strip().split("\n"))
            return lines["event"], json.loads(lines["data"])


async def _ends(stream):
    """Read until the stream ends by itself."""
    async def drain():
        async for _chunk in stream:
            pass

    await asyncio.wait_for(drain(), 2)


def _everything_released(env):
    assert all(pump.left == pump.queues for pump in env.pumps.values())
    assert env.unsubscribed == [env.revocations]


# ---------------------------------------------------------------------------
# Opening
# ---------------------------------------------------------------------------


def test_a_site_nobody_may_read_has_no_routers(env):
    env.site = []

    async def run():
        stream = await _open(StreamRequest())
        first = await _next(stream)
        await stream.aclose()
        return first

    kind, site = asyncio.run(run())
    assert (kind, site["instances"], env.pumps) == ("site", [], {})


def test_a_request_without_a_user_is_refused(env):
    request = StreamRequest()
    request.state = SimpleNamespace()
    with pytest.raises(HTTPException) as refused:
        asyncio.run(so.stream_site_overview(cast(Any, request), "s1"))
    assert refused.value.status_code == 401


def test_api_tokens_are_refused_before_any_connection():
    route = next(r for r in so.router.routes if cast(Any, r).path.endswith("/overview/stream"))
    assert [d.call for d in cast(Any, route).dependant.dependencies] == [require_browser_login]


def test_the_first_event_lists_the_routers_without_their_keys(env):
    async def run():
        stream = await _open(StreamRequest())
        first = await _next(stream)
        await stream.aclose()
        return first

    kind, site = asyncio.run(run())
    assert kind == "site"
    assert [(i["instance_id"], i["is_active"], i["shows"]) for i in site["instances"]] == [
        ("i1", True, ["interfaces", "system", "vrrp"]),
        ("i2", True, ["interfaces", "system", "vrrp"]),
        ("i3", False, ["interfaces", "system", "vrrp"]),
    ]
    assert isinstance(site["now"], float)
    assert "secret-key" not in json.dumps(site)


# ---------------------------------------------------------------------------
# Running
# ---------------------------------------------------------------------------


def test_events_name_their_router_and_only_readable_kinds_pass(env):
    env.site[0] = SiteInstance(_row("i1"), frozenset({FeatureGroup.SYSTEM}))

    async def run():
        request = StreamRequest()
        stream = await _open(request)
        await _next(stream)
        chunk = await stream.__anext__()  # joins the pumps
        assert chunk.startswith(":")
        env.pumps["i1"].send("interfaces", {"interfaces": []})
        env.pumps["i1"].send("vrrp", {"groups": []})
        env.pumps["i1"].send("state", {"state": "online"})
        env.pumps["i1"].send("system", {"cpu": 1.0})
        got = [await _next(stream), await _next(stream)]
        env.pumps["i2"].send("vrrp", {"groups": []})
        got.append(await _next(stream))
        request.gone = True
        await _ends(stream)
        return got

    assert asyncio.run(run()) == [
        ("state", {"instance_id": "i1", "data": {"state": "online"}}),
        ("system", {"instance_id": "i1", "data": {"cpu": 1.0}}),
        ("vrrp", {"instance_id": "i2", "data": {"groups": []}}),
    ]
    assert set(env.pumps) == {"i1", "i2"}  # the inactive router is not read
    assert env.built == [("i1", "o1"), ("i2", "o1")]
    _everything_released(env)


def _run_until_recheck(env, change, *, revocation=None):
    async def run():
        stream = await _open(StreamRequest())
        await _next(stream)
        await stream.__anext__()
        change()
        if revocation:
            env.revocations.put_nowait(revocation)
        else:
            env.time = 31.0
        await _ends(stream)

    asyncio.run(run())
    _everything_released(env)


@pytest.mark.parametrize(
    "login", [None, {"in_date": False}],
)
def test_the_stream_ends_with_the_login(env, login):
    _run_until_recheck(env, lambda: setattr(env, "login", login))


@pytest.mark.parametrize(
    "site",
    [
        [],
        [SiteInstance(_row("i1"), EVERYTHING)],
        [SiteInstance(_row("i1"), frozenset({FeatureGroup.SYSTEM})), SiteInstance(_row("i2"), EVERYTHING),
         SiteInstance(_row("i3", active=False), EVERYTHING)],
        [SiteInstance(_row("i1", host="other"), EVERYTHING), SiteInstance(_row("i2"), EVERYTHING),
         SiteInstance(_row("i3", active=False), EVERYTHING)],
    ],
)
def test_the_stream_ends_when_what_it_was_opened_with_changes(env, site):
    _run_until_recheck(env, lambda: setattr(env, "site", site))


@pytest.mark.parametrize("payload", ["user:u1", "instance:i2"])
def test_a_revocation_is_asked_about_at_once(env, payload):
    _run_until_recheck(env, lambda: setattr(env, "site", []), revocation=payload)


def test_a_check_that_fails_ends_the_stream(env, monkeypatch):
    async def broken(_conn, _request):
        raise RuntimeError("no database")

    _run_until_recheck(env, lambda: monkeypatch.setattr(so, "read_login", broken))


def test_someone_elses_revocation_and_a_recheck_that_holds_keep_it_open(env):
    async def run():
        stream = await _open(StreamRequest())
        await _next(stream)
        await stream.__anext__()
        env.revocations.put_nowait("user:someone")
        env.time = 31.0
        await stream.__anext__()
        env.pumps["i1"].send("state", {"state": "online"})
        kind, _data = await _next(stream)
        await stream.aclose()
        return kind

    assert asyncio.run(run()) == "state"
    assert [len(p.queues) for p in env.pumps.values()] == [1, 1]  # a recheck does not subscribe twice
    assert env.built == [("i1", "o1"), ("i2", "o1")] * 2  # but hands each pump the current service


def test_a_busy_stream_is_still_rechecked(env):
    async def run():
        stream = await _open(StreamRequest())
        await _next(stream)
        await stream.__anext__()
        for _ in range(50):
            env.pumps["i1"].send("system", {})
        await _next(stream)
        env.login = None
        env.time = 31.0
        left = 0
        async for _chunk in stream:
            left += 1
        return left

    assert asyncio.run(run()) <= 1


def test_a_router_that_is_being_edited_joins_at_the_next_recheck(env):
    env.edited = {"i2"}

    async def run():
        stream = await _open(StreamRequest())
        await _next(stream)
        await stream.__anext__()
        assert set(env.pumps) == {"i1"}
        env.edited = set()
        env.time = 31.0
        await stream.__anext__()
        assert set(env.pumps) == {"i1", "i2"}
        await stream.aclose()

    asyncio.run(run())
    _everything_released(env)


def test_a_pump_that_crashed_is_replaced_at_the_next_recheck(env):
    async def run():
        stream = await _open(StreamRequest())
        await _next(stream)
        await stream.__anext__()
        crashed = env.pumps.pop("i1")
        env.time = 31.0
        await stream.__anext__()
        assert crashed.left == crashed.queues
        env.pumps["i1"].send("state", {"state": "online"})
        kind, data = await _next(stream)
        await stream.aclose()
        return kind, data["instance_id"]

    assert asyncio.run(run()) == ("state", "i1")
    _everything_released(env)


def test_one_instance_without_a_service_leaves_the_others(env, monkeypatch):
    build = so.instance_service

    def service(instance, org_id):
        if instance["id"] == "i1":
            raise RuntimeError("bad row")
        return build(instance, org_id)

    monkeypatch.setattr(so, "instance_service", service)

    async def run():
        stream = await _open(StreamRequest())
        await _next(stream)
        await stream.__anext__()
        await stream.aclose()

    asyncio.run(run())
    assert set(env.pumps) == {"i2"}


# ---------------------------------------------------------------------------
# site_access
# ---------------------------------------------------------------------------


class Conn:
    def __init__(self, role):
        self.role = role
        self.queries: list = []

    async def fetchval(self, query, *_args):
        return self.role if "FROM users" in query else None

    async def fetch(self, query, *_args):
        self.queries.append(query)
        return [_row("i1"), _row("i2"), _row("i3")]


def _readable(monkeypatch, role, grants, **limits):
    async def permissions(_conn, _user, iid, org_id=None):
        return grants.get(iid, {})

    monkeypatch.setattr("site_access.get_user_permissions", permissions)
    monkeypatch.setattr("org_scope.ORG_ENFORCEMENT", False)
    request = SimpleNamespace(state=SimpleNamespace(**limits))
    conn = Conn(role)

    @asynccontextmanager
    async def opened(_request, site_id):
        assert site_id == "s1"
        yield conn

    monkeypatch.setattr("site_access.site_conn", opened)
    found = asyncio.run(readable_site_instances(
        cast(Any, request), "s1", "u1", (FeatureGroup.SYSTEM, FeatureGroup.INTERFACES)
    ))
    return {one.row["instance_id"]: set(one.features) for one in found}, conn


def test_a_site_admin_reads_every_feature_of_every_instance(monkeypatch):
    found, conn = _readable(monkeypatch, "ADMIN", {})
    assert found == {i: {FeatureGroup.SYSTEM, FeatureGroup.INTERFACES} for i in ("i1", "i2", "i3")}
    assert "user_instance_roles" not in conn.queries[0]


def test_everyone_else_reads_what_their_grants_say(monkeypatch):
    found, conn = _readable(monkeypatch, "VIEWER", {
        "i1": {FeatureGroup.SYSTEM: PermissionLevel.READ, FeatureGroup.INTERFACES: PermissionLevel.NONE},
        "i2": {FeatureGroup.INTERFACES: PermissionLevel.WRITE},
        "i3": {FeatureGroup.BGP: PermissionLevel.WRITE},
    })
    assert found == {"i1": {FeatureGroup.SYSTEM}, "i2": {FeatureGroup.INTERFACES}}
    assert "user_instance_roles" in conn.queries[0]


def test_a_limited_token_reads_its_instances_only(monkeypatch):
    found, _conn = _readable(monkeypatch, "ADMIN", {}, api_token_allowed_instance_ids=["i2"])
    assert set(found) == {"i2"}
