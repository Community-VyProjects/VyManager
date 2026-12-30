"""Who may open the banner stream, and which of its events each user is sent (#1772).

The stream used to need read on the configuration. A user without it, who still sees and
commits their own pending changes, never heard that somebody committed or removed them.
"""

import asyncio
import contextlib
import json
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

import device_keys
from events import event_manager as hub
from rbac_permissions import FeatureGroup, PermissionLevel
from routers import events

CONFIGURATION_EVENTS = {hub.EVENT_CONFIG_DIFF, hub.EVENT_COMMIT_CONFIRM, hub.EVENT_CONFIG_COMMITTED}
READ, WRITE, NONE = PermissionLevel.READ, PermissionLevel.WRITE, PermissionLevel.NONE


def _request(instance="inst", **state):
    return SimpleNamespace(
        state=SimpleNamespace(user={"id": "user"}, instance={"id": instance} if instance else None, **state), headers={},
    )


@pytest.fixture
def user(monkeypatch):
    """The user's permissions on the instance, a manager of its own, and what the banner parts answer."""
    held = SimpleNamespace(permissions={FeatureGroup.INTERFACES: WRITE}, acts=True, manager=hub.EventManager(), read=[])

    async def permissions(request, conn, instance):
        assert instance == {"id": "inst"}
        return dict(held.permissions)

    async def acts(conn, request, user_id, instance_id):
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
    monkeypatch.setattr(events, "request_scoped_conn", lambda request: contextlib.nullcontext())
    monkeypatch.setattr(events, "event_manager", held.manager)
    monkeypatch.setattr(events, "_get_config_diff_state", part("config_diff"))
    monkeypatch.setattr(events, "_get_commit_confirm_state", commit_confirm)
    monkeypatch.setattr(events, "_get_power_status_state", part("power_status"))
    return held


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
    assert asyncio.run(events.heard_events(object(), _request())) == {hub.EVENT_PENDING_CHANGES} | more


def test_a_user_without_read_on_the_configuration_hears_the_pending_signal_and_nothing_else(user):
    device_keys.forget("inst")

    async def scenario():
        stream = (await events.banner_events(_request())).body_iterator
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
        stream = (await events.banner_events(_request())).body_iterator
        first = await anext(stream)
        await stream.aclose()
        return first

    assert _frames([asyncio.run(scenario())]) == [
        {"type": "banner_state", "data": {part: {"part": part} for part in parts}},
    ]
    assert user.read == parts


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
        hears = await events.heard_events(object(), _request())
        user.permissions = after
        return await events.stream_access_holds(object(), _request(), "user", "inst", hears)

    assert asyncio.run(scenario()) is holds


def test_a_stream_with_nothing_but_the_signal_still_ends_with_the_connection(user):
    user.acts = False
    hears = frozenset({hub.EVENT_PENDING_CHANGES})
    assert asyncio.run(events.stream_access_holds(object(), _request(), "user", "inst", hears)) is False


def test_the_stream_of_a_browser_with_no_instance_ends_so_that_it_asks_again(user, monkeypatch):
    monkeypatch.setattr(events, "RECHECK_EVERY", 0)

    async def scenario():
        response = await events.banner_events(_request(instance=None))
        async with asyncio.timeout(5):
            return [chunk async for chunk in response.body_iterator]

    assert _frames(asyncio.run(scenario())) == [{"type": "banner_state", "data": {}}]


def test_a_token_that_names_no_instance_is_told_so(user):
    with pytest.raises(HTTPException) as refused:
        asyncio.run(events.banner_events(_request(instance=None, auth_method="api_token")))
    assert refused.value.status_code == 404 and "X-VyOS-Instance-Id" in refused.value.detail


# ---------------------------------------------------------------------------
# The poller reads for those who may be sent the answer
# ---------------------------------------------------------------------------


def _poll(monkeypatch, user, rows, subscribed):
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
    monkeypatch.setattr(events.device_keys, "key_for", lambda iid: "router")

    async def scenario():
        queues = [(row, user.manager.subscribe(row, hears)) for row, hears in subscribed]
        await events._poll_banner_state_for_device(rows, SimpleNamespace(db_pool=SimpleNamespace(acquire=None)))
        return [(row, [json.loads(queue.get_nowait())["type"] for _ in range(queue.qsize())]) for row, queue in queues]

    return read, asyncio.run(scenario())


def test_the_poller_reads_nothing_for_a_row_whose_users_only_hear_the_signal(monkeypatch, user):
    assert _poll(monkeypatch, user, ["a"], [("a", {hub.EVENT_PENDING_CHANGES})]) == ([], [("a", [])])


def test_the_poller_reads_through_a_row_whose_user_may_see_the_answer(monkeypatch, user):
    read, got = _poll(monkeypatch, user, ["a", "b", "c"], [
        ("a", {hub.EVENT_PENDING_CHANGES}),
        ("b", {hub.EVENT_PENDING_CHANGES, hub.EVENT_POWER_STATUS}),
        ("c", CONFIGURATION_EVENTS),
        ("c", {hub.EVENT_PENDING_CHANGES}),
    ])
    assert read == [("config_diff", "c"), ("power_status", "b")]
    assert got == [("a", []), ("b", ["power_status"]), ("c", ["config_diff", "commit_confirm"]), ("c", [])]


def test_what_nobody_hears_any_more_is_not_remembered_for_the_next_who_does():
    """A state kept from before would hide a change that led back to it."""
    manager = hub.EventManager()

    async def scenario():
        reader = manager.subscribe("a", {hub.EVENT_CONFIG_DIFF, hub.EVENT_POWER_STATUS})
        manager.subscribe("a", {hub.EVENT_POWER_STATUS})
        told = [manager.update_last_state("a", kind, 1) for kind in (hub.EVENT_CONFIG_DIFF, hub.EVENT_POWER_STATUS)]
        manager.unsubscribe("a", reader)
        told.append(manager.update_last_state("a", hub.EVENT_CONFIG_DIFF, 1))
        manager.subscribe("a", {hub.EVENT_CONFIG_DIFF})
        return told + [manager.update_last_state("a", kind, 1) for kind in (hub.EVENT_CONFIG_DIFF, hub.EVENT_POWER_STATUS)]

    assert asyncio.run(scenario()) == [True, True, False, True, False]
