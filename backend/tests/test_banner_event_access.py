"""Who may open the banner stream, and which of its events each user is sent (#1772).

The stream used to need read on the configuration. A user without it, who still sees and
commits their own pending changes, never heard that somebody committed or removed them.
"""

import asyncio
import contextlib
import json
from types import SimpleNamespace
from typing import Any, Optional

import pytest
from fastapi import HTTPException

import device_keys
import revocation_bus
import vyos_service
from events import event_manager as hub
from rbac_permissions import FeatureGroup, PermissionLevel
from routers import events

CONFIGURATION_EVENTS = {hub.EVENT_CONFIG_DIFF, hub.EVENT_COMMIT_CONFIRM, hub.EVENT_CONFIG_COMMITTED}
READ, WRITE, NONE = PermissionLevel.READ, PermissionLevel.WRITE, PermissionLevel.NONE
CONN = object()  # the request-scoped connection


def _request(instance: Optional[str] = "inst", **state: Any) -> Any:
    return SimpleNamespace(
        state=SimpleNamespace(user={"id": "user"}, instance={"id": instance} if instance else None, **state), headers={},
    )


@pytest.fixture
def user(monkeypatch):
    """The user's permissions on the instance, a manager of its own, and what the banner parts answer."""
    held = SimpleNamespace(permissions={FeatureGroup.INTERFACES: WRITE}, acts=True, manager=hub.EventManager(), read=[])

    async def permissions(request, conn, instance):
        assert (conn, instance) == (CONN, {"id": "inst"})
        return dict(held.permissions)

    async def acts(conn, request, user_id, instance_id):
        assert (conn, user_id, instance_id) == (CONN, "user", "inst")
        return held.acts

    def part(name):
        async def state(request):
            held.read.append(name)
            return {"part": name}
        return state

    def commit_confirm(instance_id):
        held.read.append("commit_confirm")
        return {"part": "commit_confirm"}

    monkeypatch.setattr(events, "instance_permissions", permissions)
    monkeypatch.setattr(events, "still_acts_on", acts)
    monkeypatch.setattr(events, "request_scoped_conn", lambda request: contextlib.nullcontext(CONN))
    monkeypatch.setattr(events, "event_manager", held.manager)
    monkeypatch.setattr(events.device_keys, "key_for", lambda instance_id: "router")
    monkeypatch.setattr(events, "_get_config_diff_state", part("config_diff"))
    monkeypatch.setattr(events, "_get_commit_confirm_state", commit_confirm)
    monkeypatch.setattr(events, "_get_power_status_state", part("power_status"))
    return held


async def _stream(**request) -> Any:
    """The body of the stream this request is answered with."""
    return (await events.banner_events(_request(**request))).body_iterator


def _frames(chunks):
    return [json.loads(chunk.removeprefix("data: ")) for chunk in chunks if chunk.startswith("data: ")]


def test_every_event_has_a_rule_for_who_is_sent_it():
    named = {value for name, value in vars(hub).items() if name.startswith("EVENT_")}
    assert set(events.EVENT_READS) == named


@pytest.mark.parametrize("permissions, more", [
    ({}, set()),
    ({FeatureGroup.CONFIGURATION: NONE, FeatureGroup.POWER: NONE, FeatureGroup.INTERFACES: WRITE}, set()),
    ({FeatureGroup.CONFIGURATION: READ}, CONFIGURATION_EVENTS),
    ({FeatureGroup.CONFIGURATION: WRITE}, CONFIGURATION_EVENTS),
    ({FeatureGroup.POWER: READ}, {hub.EVENT_POWER_STATUS}),
    ({FeatureGroup.CONFIGURATION: READ, FeatureGroup.POWER: WRITE}, CONFIGURATION_EVENTS | {hub.EVENT_POWER_STATUS}),
], ids=["nothing", "other-page", "configuration-read", "configuration-write", "power", "both"])
def test_a_user_is_sent_the_events_they_may_read_and_the_pending_signal(user, permissions, more):
    user.permissions = permissions
    assert asyncio.run(events.heard_events(CONN, _request())) == {hub.EVENT_PENDING_CHANGES} | more


def test_a_user_without_read_on_the_configuration_hears_the_pending_signal_and_nothing_else(user):
    async def scenario():
        stream = await _stream()
        chunks = [await anext(stream)]
        user.manager.emit_to_instance("inst", hub.EVENT_CONFIG_DIFF, {"config_diff": {"added": "secret"}})
        user.manager.emit_to_instance("inst", hub.EVENT_COMMIT_CONFIRM, {"commit_confirm": {}})
        user.manager.emit_to_instance("inst", hub.EVENT_CONFIG_COMMITTED, {"id": "e1"})
        user.manager.emit_to_instance("inst", hub.EVENT_POWER_STATUS, None)
        user.manager.emit_to_instance("inst", hub.EVENT_PENDING_CHANGES, None)
        async with asyncio.timeout(5):
            chunks.append(await anext(stream))
        await stream.aclose()
        return chunks

    assert _frames(asyncio.run(scenario())) == [
        {"type": "banner_state", "data": {}}, {"type": "pending_changes", "data": None},
    ]
    assert user.read == []


@pytest.mark.parametrize("permissions, parts", [
    ({FeatureGroup.CONFIGURATION: READ}, ["config_diff", "commit_confirm"]),
    ({FeatureGroup.POWER: READ}, ["power_status"]),
    ({FeatureGroup.CONFIGURATION: READ, FeatureGroup.POWER: READ}, ["config_diff", "commit_confirm", "power_status"]),
], ids=["configuration", "power", "both"])
def test_the_first_frame_holds_the_parts_the_user_may_read(user, permissions, parts):
    user.permissions = permissions

    async def scenario():
        stream = await _stream()
        first = await anext(stream)
        await stream.aclose()
        return first

    assert _frames([asyncio.run(scenario())]) == [
        {"type": "banner_state", "data": {part: {"part": part} for part in parts}},
    ]
    assert user.read == parts


def test_the_router_is_asked_once_for_a_row_it_has_not_answered_yet(user, monkeypatch):
    """After a backend restart: without that the page's own pending changes stay hidden from it. The answer is not sent."""
    monkeypatch.setattr(events.device_keys, "key_for", lambda instance_id: instance_id)

    async def scenario():
        stream = await _stream()
        first = await anext(stream)
        await stream.aclose()
        return first

    assert _frames([asyncio.run(scenario())]) == [{"type": "banner_state", "data": {}}]
    assert user.read == ["config_diff"]


@pytest.mark.parametrize("before, after, holds", [
    ({FeatureGroup.CONFIGURATION: READ}, {FeatureGroup.CONFIGURATION: WRITE}, True),
    ({FeatureGroup.CONFIGURATION: READ}, {}, False),
    ({}, {FeatureGroup.CONFIGURATION: READ}, False),
    ({}, {FeatureGroup.POWER: READ}, False),
], ids=["same-events", "read-lost", "read-gained", "power-gained"])
def test_a_stream_ends_when_what_its_user_may_hear_changes(user, before, after, holds):
    """The client connects again, and its new stream starts with what the user may read by then."""
    async def scenario():
        user.permissions = before
        hears = await events.heard_events(CONN, _request())
        user.permissions = after
        return await events.stream_access_holds(CONN, _request(), "user", "inst", hears)

    assert asyncio.run(scenario()) is holds


@pytest.mark.parametrize("after, sent", [
    ({FeatureGroup.CONFIGURATION: READ}, [": keepalive"]), ({}, []),
    ({FeatureGroup.CONFIGURATION: READ, FeatureGroup.POWER: READ}, []),
], ids=["unchanged", "read-lost", "power-gained"])
def test_the_recheck_of_an_open_stream_compares_with_what_it_was_opened_for(user, monkeypatch, after, sent):
    monkeypatch.setattr(events, "RecheckClock", lambda: SimpleNamespace(remaining=lambda: 0.0, due=lambda: True))
    user.permissions = {FeatureGroup.CONFIGURATION: READ}

    async def scenario():
        stream = await _stream()
        await anext(stream)
        user.permissions = after
        chunk = await anext(stream, None)
        await stream.aclose()
        return [chunk.strip()] if chunk else []

    assert asyncio.run(scenario()) == sent
    assert user.manager.get_subscribed_instance_ids() == []


def test_a_revocation_that_leaves_the_user_the_same_events_leaves_the_stream_open(user):
    user.permissions = {FeatureGroup.CONFIGURATION: READ}

    async def scenario():
        stream = await _stream()
        await anext(stream)
        revocation_bus._on_notify(None, 0, revocation_bus.CHANNEL, "user:user")
        user.manager.emit_to_instance("inst", hub.EVENT_PENDING_CHANGES, None)
        async with asyncio.timeout(5):
            chunk = await anext(stream, "ended")
        await stream.aclose()
        return chunk

    assert _frames([asyncio.run(scenario())]) == [{"type": "pending_changes", "data": None}]


@pytest.mark.parametrize("notices, frames", [
    (["user:user"], 0), (["user:someone-else"], 1), (["user:someone-else", "user:user"], 0),
], ids=["own", "another-users", "own-after-another-users"])
def test_access_lost_while_the_first_frame_is_read_is_not_answered_with_it(user, monkeypatch, notices, frames):
    """The router can take seconds to give its config: what it gave is not for a user who lost access meanwhile."""
    user.permissions = {FeatureGroup.CONFIGURATION: READ}

    async def slow(request):
        user.permissions = {}
        for notice in notices:
            revocation_bus._on_notify(None, 0, revocation_bus.CHANNEL, notice)
        return {"added": "secret"}

    monkeypatch.setattr(events, "_get_config_diff_state", slow)

    async def scenario():
        stream = await _stream()
        first = await anext(stream, None)
        await stream.aclose()
        return [first] if first else []

    assert len(asyncio.run(scenario())) == frames
    assert user.manager.get_subscribed_instance_ids() == []


def test_an_event_from_while_the_first_frame_is_read_follows_it(user, monkeypatch):
    user.permissions = {FeatureGroup.CONFIGURATION: READ}

    async def slow(request):
        user.manager.emit_to_instance("inst", hub.EVENT_PENDING_CHANGES, None)
        return {}

    monkeypatch.setattr(events, "_get_config_diff_state", slow)

    async def scenario():
        stream = await _stream()
        async with asyncio.timeout(5):
            frames = [await anext(stream), await anext(stream)]
        await stream.aclose()
        return frames

    assert [frame["type"] for frame in _frames(asyncio.run(scenario()))] == ["banner_state", "pending_changes"]


def test_the_permissions_are_asked_once_the_stream_hears_of_revocations(user, monkeypatch):
    """A grant taken away before the question is in the answer, one after it is heard of."""
    listening = []

    async def permissions(request, conn, instance):
        listening.append(len(revocation_bus._subscribers))
        return {}

    monkeypatch.setattr(events, "instance_permissions", permissions)

    async def scenario():
        before = len(revocation_bus._subscribers)
        stream = await _stream()
        await anext(stream)
        await stream.aclose()
        return before, len(revocation_bus._subscribers)

    before, afterwards = asyncio.run(scenario())
    assert listening == [before + 1] and afterwards == before


@pytest.mark.parametrize("client", [{}, {"auth_method": "api_token"}], ids=["browser", "token"])
def test_a_stream_whose_permissions_cannot_be_read_ends_and_leaves_nothing(user, monkeypatch, caplog, client):
    async def unreachable(request, conn, instance):
        raise RuntimeError("database unavailable")

    monkeypatch.setattr(events, "instance_permissions", unreachable)
    monkeypatch.setattr(events, "_token_streams", events.Counter())
    before = len(revocation_bus._subscribers)

    async def scenario():
        return [chunk async for chunk in await _stream(**client)]

    assert asyncio.run(scenario()) == []
    assert "Permissions of a banner stream could not be read" in caplog.text
    assert user.manager.get_subscribed_instance_ids() == [] and len(revocation_bus._subscribers) == before
    assert events._token_streams == {}


def test_a_stream_with_nothing_but_the_signal_still_ends_with_the_connection(user):
    user.acts = False
    hears = frozenset({hub.EVENT_PENDING_CHANGES})
    assert asyncio.run(events.stream_access_holds(CONN, _request(), "user", "inst", hears)) is False


def test_the_stream_of_a_browser_with_no_instance_ends_so_that_it_asks_again(user, monkeypatch):
    monkeypatch.setattr(events, "RECHECK_EVERY", 0.2)

    async def scenario():
        stream = await _stream(instance=None)
        first = await anext(stream)
        ending = asyncio.ensure_future(anext(stream, "ended"))
        await asyncio.sleep(0.05)
        waited = not ending.done()  # a stream that ended at once would have the browser ask in a loop
        async with asyncio.timeout(5):
            return first, waited, await ending

    first, waited, ended = asyncio.run(scenario())
    assert (_frames([first]), waited, ended) == ([{"type": "banner_state", "data": {}}], True, "ended")


def test_a_token_that_names_no_instance_is_told_so(user):
    with pytest.raises(HTTPException) as refused:
        asyncio.run(events.banner_events(_request(instance=None, auth_method="api_token")))
    assert refused.value.status_code == 404 and "X-VyOS-Instance-Id" in refused.value.detail


# ---------------------------------------------------------------------------
# The poller reads for those who may be sent the answer
# ---------------------------------------------------------------------------


def _poll(monkeypatch, user, rows, subscribed, key_for=lambda iid: "router"):
    """One tick over ``rows`` with these subscriptions: what was read through which row, and what each queue got."""
    read = []

    async def diff_for(instance_id, service):
        read.append(("config_diff", instance_id))
        return {"has_changes": True}

    async def power(acquire, instance_id, service):
        read.append(("power_status", instance_id))
        return SimpleNamespace(model_dump=lambda mode: {"scheduled": True})

    monkeypatch.setattr(events, "_config_diff_for", diff_for)
    monkeypatch.setattr(events, "get_scheduled_power_status", power)
    monkeypatch.setattr(events, "_session_device_registry", SimpleNamespace(get=lambda iid: SimpleNamespace(_cached_config=None)))
    monkeypatch.setattr(events, "cached_session_service", lambda iid: object())
    monkeypatch.setattr(events.device_keys, "key_for", key_for)

    async def scenario():
        queues = [(row, user.manager.subscribe(row, hears)) for row, hears in subscribed]
        await events._poll_banner_state_for_device(rows, SimpleNamespace(db_pool=SimpleNamespace(acquire=None)))
        await asyncio.sleep(0)  # the events are handed to the loop
        return [(row, [json.loads(queue.get_nowait())["type"] for _ in range(queue.qsize())]) for row, queue in queues]

    return read, asyncio.run(scenario())


def test_the_poller_reads_nothing_for_a_row_whose_users_only_hear_the_signal(monkeypatch, user):
    assert _poll(monkeypatch, user, ["a"], [("a", {hub.EVENT_PENDING_CHANGES})]) == ([], [("a", [])])
    assert user.read == []


def test_the_poller_goes_on_asking_for_a_row_its_router_has_not_answered(monkeypatch, user):
    read, got = _poll(monkeypatch, user, ["a"], [("a", {hub.EVENT_PENDING_CHANGES})], key_for=lambda iid: iid)
    assert (read, got, user.read) == ([("config_diff", "a")], [("a", [])], [])


def test_the_poller_reads_nothing_for_a_row_whose_last_user_just_left(monkeypatch, user):
    assert _poll(monkeypatch, user, ["a"], []) == ([], [])
    assert user.read == []


def test_the_poller_reads_through_a_row_whose_user_may_see_the_answer(monkeypatch, user):
    read, got = _poll(monkeypatch, user, ["a", "b", "c"], [
        ("a", {hub.EVENT_PENDING_CHANGES}),
        ("b", {hub.EVENT_PENDING_CHANGES, hub.EVENT_POWER_STATUS}),
        ("c", CONFIGURATION_EVENTS),
        ("c", {hub.EVENT_PENDING_CHANGES}),
    ])
    assert read == [("config_diff", "c"), ("power_status", "b")]
    assert got == [("a", []), ("b", ["power_status"]), ("c", ["config_diff", "commit_confirm"]), ("c", [])]


def _told(scenario):
    """What one subscriber of row "a" got from ``scenario(manager)``."""
    manager = hub.EventManager()

    async def run():
        queue = manager.subscribe("a", {hub.EVENT_CONFIG_DIFF})
        scenario(manager)
        await asyncio.sleep(0)
        return [json.loads(queue.get_nowait())["data"] for _ in range(queue.qsize())]

    return asyncio.run(run())


def test_a_state_is_told_once_until_it_changes():
    def scenario(manager):
        for state in ("one", "one", "two", "one"):
            manager.emit_change("a", hub.EVENT_CONFIG_DIFF, state, state)

    assert _told(scenario) == ["one", "two", "one"]


@pytest.mark.parametrize("signal", ["emit", "emit_to_instance"])
def test_a_state_is_told_again_after_a_signal(signal):
    """A save took the pages from "one" to "two" by a signal; back at "one", the poller must not take it for told."""
    def scenario(manager):
        manager.emit_change("a", hub.EVENT_CONFIG_DIFF, "one", "one")
        getattr(manager, signal)("a", hub.EVENT_CONFIG_DIFF, None)
        manager.emit_change("a", hub.EVENT_CONFIG_DIFF, "one", "one")

    assert _told(scenario) == ["one", None, "one"]


def test_a_state_and_a_signal_are_queued_in_the_order_they_are_noted(monkeypatch):
    """Else a page takes the older state last, and the poller takes it for told: both are done under one lock."""
    manager = hub.EventManager()

    async def scenario():
        queue = manager.subscribe("a", {hub.EVENT_CONFIG_DIFF})
        loop = asyncio.get_running_loop()
        hand_over, held = loop.call_soon_threadsafe, []

        def recorded(callback, *args, **kwargs):
            if callback == queue.put_nowait:
                held.append(manager._lock.locked())
            return hand_over(callback, *args, **kwargs)

        monkeypatch.setattr(loop, "call_soon_threadsafe", recorded)
        manager.emit_change("a", hub.EVENT_CONFIG_DIFF, "one", None)
        manager.emit_to_instance("a", hub.EVENT_CONFIG_DIFF, None)
        await asyncio.sleep(0)
        return queue.qsize(), held

    assert asyncio.run(scenario()) == (2, [True, True])


def test_a_state_is_told_again_once_someone_else_listens():
    """The newcomer's first frame can hold a state the poller never told: back at the one it did, it says so."""
    manager = hub.EventManager()

    async def scenario():
        first = manager.subscribe("a", {hub.EVENT_CONFIG_DIFF})
        manager.emit_change("a", hub.EVENT_CONFIG_DIFF, "one", None)
        second = manager.subscribe("a", {hub.EVENT_CONFIG_DIFF})
        manager.emit_change("a", hub.EVENT_CONFIG_DIFF, "one", None)
        manager.emit_change("a", hub.EVENT_CONFIG_DIFF, "one", None)
        await asyncio.sleep(0)
        return first.qsize(), second.qsize()

    assert asyncio.run(scenario()) == (2, 1)


# ---------------------------------------------------------------------------
# A row that joins its router
# ---------------------------------------------------------------------------


def test_the_pages_ask_for_the_pending_changes_again_when_the_row_joins_or_leaves_its_router(monkeypatch):
    """After a backend restart the list is empty until the router has answered; a user who may not read the
    configuration has no first frame that waits for that answer."""
    told = []
    monkeypatch.setattr(vyos_service.event_manager, "emit_to_instance", lambda *event: told.append(event))
    service = vyos_service.VyOSService(
        vyos_service.VyOSDeviceConfig(hostname="joins.lab", apikey="key", version="1.5", instance_id="row-joins"),
    )
    device_keys.note("row-joins", "joins.lab", 443)
    signal = ("row-joins", hub.EVENT_PENDING_CHANGES, None)
    try:
        service._router_answered(200, False)
        assert told == []
        service._router_answered(200, True)
        service._router_answered(200, True)
        assert told == [signal]
        service._router_answered(401, True)
        service._router_answered(403, True)
        assert told == [signal] * 2  # refused, the list is empty; said once
        service._router_answered(200, True)
        assert told == [signal] * 3
    finally:
        device_keys.forget("row-joins")
