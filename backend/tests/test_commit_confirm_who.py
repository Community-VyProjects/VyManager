"""Who may stop a router's rollback timer: the user who started it, or an administrator (#1067)."""

import asyncio
from types import SimpleNamespace
from typing import cast

import pytest
from fastapi import HTTPException, Request

import commit_confirm_state
import device_keys
from routers.config import config as config_router
from vyos_service import VyOSDeviceConfig, VyOSService

ROW = "inst-who"
Actor = commit_confirm_state.Actor
ALICE = Actor(user_id="u-alice", name="Alice", org_id="org-1")
CAROL = Actor(user_id="u-carol", name="Carol", org_id="org-1")


class _Reply:
    status_code = 200

    def json(self):
        return {"success": True, "data": "Reload timer stopped"}


@pytest.fixture
def armed(monkeypatch):
    """A timer Alice started on the row's router; ``sent`` lists what reached the router."""
    sent, emitted, noted, deleted = [], [], [], []
    monkeypatch.setattr("vyos_service._requests.post", lambda url, data, verify, timeout: (sent.append(url), _Reply())[1])
    monkeypatch.setattr("vyos_service.event_manager.emit", lambda *args: emitted.append(args[1]))
    monkeypatch.setattr("vyos_service.config_commits.confirmed", lambda *args, **kwargs: noted.append(kwargs.get("actor_id")))
    monkeypatch.setattr(commit_confirm_state._store, "delete", lambda session: deleted.append(session.device_key))
    service = VyOSService(VyOSDeviceConfig(hostname="lab", apikey="key", version="1.5", instance_id=ROW))
    device_keys.note(ROW, "lab", 443, "org-1")
    device_keys.verified(ROW)
    token = commit_confirm_state.current_actor.set(ALICE)
    try:
        commit_confirm_state.set_active(ROW, 3)
    finally:
        commit_confirm_state.current_actor.reset(token)
    yield SimpleNamespace(service=service, sent=sent, emitted=emitted, noted=noted, deleted=deleted)
    commit_confirm_state.clear(ROW)
    device_keys.forget(ROW)


def started_by(user_id, name="Alice"):
    return SimpleNamespace(started_by_id=user_id, starter_label=lambda: name)


def test_the_starter_and_an_administrator_may_confirm_and_nobody_else():
    session = cast(commit_confirm_state.CommitConfirmSession, started_by("u-alice"))

    assert commit_confirm_state.may_confirm(session, ALICE, False) is True
    assert commit_confirm_state.may_confirm(session, CAROL, False) is False
    assert commit_confirm_state.may_confirm(session, CAROL, True) is True
    assert commit_confirm_state.may_confirm(session, None, False) is False
    assert commit_confirm_state.may_confirm(session, Actor(None, None, None), False) is False
    assert commit_confirm_state.may_confirm(session, None, True) is True


def test_a_timer_with_no_recorded_starter_can_be_stopped_by_whoever_the_route_lets_in():
    for nobody in (None, ""):
        session = cast(commit_confirm_state.CommitConfirmSession, started_by(nobody))
        assert commit_confirm_state.may_confirm(session, CAROL, False) is True
        assert commit_confirm_state.may_confirm(session, None, False) is True


def test_the_refusal_names_the_starter_as_the_banner_does():
    named = cast(commit_confirm_state.CommitConfirmSession, started_by("u-alice", "Alice"))
    withheld = cast(commit_confirm_state.CommitConfirmSession, started_by("u-alice", None))

    assert commit_confirm_state.not_yours(named) == "Only Alice, who started this commit-confirm, or an administrator can confirm it."
    assert commit_confirm_state.not_yours(withheld) == (
        "Only the user who started this commit-confirm, or an administrator can confirm it.")


def test_a_refused_confirm_does_not_reach_the_router_and_leaves_the_timer(armed):
    seen = []

    def refuse(session):
        seen.append(session.started_by_id)
        return False

    with pytest.raises(HTTPException) as refused:
        armed.service.confirm_commit(ROW, refuse)

    assert refused.value.status_code == 403
    assert refused.value.detail == "Only Alice, who started this commit-confirm, or an administrator can confirm it."
    assert seen == ["u-alice"]  # asked about the session that would have been stopped
    # Nothing reached the router, the history, the stream or the store: the timer runs on as it was.
    assert (armed.sent, armed.noted, armed.emitted, armed.deleted) == ([], [], [], [])
    assert commit_confirm_state.get_active(ROW) is not None


def test_a_refusal_names_nobody_to_a_row_that_only_names_the_router(armed):
    """Another row with the router's address but credentials the router never answered:
    whoever typed a hostname would otherwise read who is working on that router."""
    other = "inst-who-other"
    device_keys.note(other, "lab", 443, "org-1")
    service = VyOSService(VyOSDeviceConfig(hostname="lab", apikey="wrong", version="1.5", instance_id=other))
    try:
        assert commit_confirm_state.get_active(other) is None  # it shows this row no countdown
        with pytest.raises(HTTPException) as refused:
            service.confirm_commit(other, lambda session: False)
        assert refused.value.status_code == 403
        assert refused.value.detail == "Only the user who started this commit-confirm, or an administrator can confirm it."

        device_keys.verified(other)  # once the router answered its credentials, it is told as the banner tells it
        with pytest.raises(HTTPException) as refused:
            service.confirm_commit(other, lambda session: False)
        assert refused.value.detail == "Only Alice, who started this commit-confirm, or an administrator can confirm it."
    finally:
        device_keys.forget(other)
    assert armed.sent == []
    assert commit_confirm_state.get_active(ROW) is not None


def test_an_allowed_confirm_and_one_nobody_is_asked_about_stop_the_timer(armed):
    token = commit_confirm_state.current_actor.set(CAROL)
    try:
        assert armed.service.confirm_commit(ROW, lambda session: True).status == 200
    finally:
        commit_confirm_state.current_actor.reset(token)
    assert len(armed.sent) == 1 and armed.sent[0].endswith("/config-file")
    assert commit_confirm_state.get_active(ROW) is None
    assert (armed.noted, len(armed.emitted), len(armed.deleted)) == (["u-carol"], 2, 1)

    commit_confirm_state.set_active(ROW, 3)
    assert armed.service.confirm_commit(ROW).status == 200
    assert commit_confirm_state.get_active(ROW) is None


def _route(monkeypatch, armed, actor, administrator):
    """``administrator``: the lookup's answer, or an exception it raises."""
    async def allowed(request, feature):
        return None

    async def is_administrator(request):
        asked.append(actor.user_id)
        if isinstance(administrator, Exception):
            raise administrator
        return administrator

    asked = armed.asked = []
    monkeypatch.setattr(config_router, "require_write_permission", allowed)
    monkeypatch.setattr(config_router, "require_read_permission", allowed)
    monkeypatch.setattr(config_router, "caller_is_administrator", is_administrator)
    monkeypatch.setattr(config_router, "get_live_vyos_service", lambda request: armed.service)
    monkeypatch.setattr(config_router, "require_session_instance", lambda request: {
        "id": ROW, "commit_confirm_enabled": True, "vyos_version": "1.5"})
    request = cast(Request, SimpleNamespace(state=SimpleNamespace(instance={"id": ROW})))

    def call(handler):
        token = commit_confirm_state.current_actor.set(actor)
        try:
            return asyncio.run(handler(request))
        finally:
            commit_confirm_state.current_actor.reset(token)

    return call


@pytest.mark.parametrize("actor, administrator, may", [
    (ALICE, False, True),
    (CAROL, True, True),
    (CAROL, False, False),
])
def test_the_routes_let_the_starter_and_an_administrator_confirm(monkeypatch, armed, actor, administrator, may):
    call = _route(monkeypatch, armed, actor, administrator)

    status = call(config_router.get_commit_confirm_status)
    assert (status.active, status.can_confirm, status.started_by_name) == (True, may, "Alice")

    if may:
        assert call(config_router.confirm_commit).success is True
        assert commit_confirm_state.get_active(ROW) is None
        after = call(config_router.get_commit_confirm_status)
        assert (after.active, after.can_confirm) == (False, None)
    else:
        with pytest.raises(HTTPException) as refused:
            call(config_router.confirm_commit)
        assert refused.value.status_code == 403
        assert (armed.sent, armed.noted, armed.emitted, armed.deleted) == ([], [], [], [])
        assert commit_confirm_state.get_active(ROW) is not None


def test_the_starters_own_confirm_does_not_wait_on_the_administrator_lookup(monkeypatch, armed):
    call = _route(monkeypatch, armed, ALICE, HTTPException(status_code=503, detail="Database not available"))

    assert call(config_router.get_commit_confirm_status).can_confirm is True
    assert call(config_router.confirm_commit).success is True
    assert armed.asked == []
    assert commit_confirm_state.get_active(ROW) is None


def test_another_users_confirm_fails_with_the_lookup_and_stops_nothing(monkeypatch, armed):
    call = _route(monkeypatch, armed, CAROL, HTTPException(status_code=503, detail="Database not available"))

    with pytest.raises(HTTPException) as failed:
        call(config_router.confirm_commit)

    assert failed.value.status_code == 503
    assert (armed.sent, armed.noted) == ([], [])
    assert commit_confirm_state.get_active(ROW) is not None


def test_the_status_says_who_may_confirm_about_the_timer_it_describes(monkeypatch, armed):
    """The session is read once: a timer that replaces it meanwhile cannot lend its answer."""
    call = _route(monkeypatch, armed, CAROL, False)
    reads = []
    real = commit_confirm_state.get_active

    def one_then_carols(instance_id):
        reads.append(instance_id)
        if len(reads) == 1:
            return real(instance_id)
        return SimpleNamespace(started_by_id="u-carol", to_dict=lambda: {"active": True, "started_by_name": "Carol"})

    monkeypatch.setattr(commit_confirm_state, "get_active", one_then_carols)

    status = call(config_router.get_commit_confirm_status)

    assert (status.started_by_name, status.can_confirm) == ("Alice", False)
    assert reads == [ROW]


def test_a_timer_loaded_after_a_restart_still_knows_who_started_it(monkeypatch, armed):
    """The session comes back from the store with its starter: the rule holds as before."""
    stored = commit_confirm_state.get_active(ROW)
    row = {
        "deviceKey": stored.device_key, "instanceId": ROW,
        "startedAt": stored.started_at.replace(tzinfo=None), "expiresAt": stored.expires_at.replace(tzinfo=None),
        "confirmMinutes": 3, "action": "reload", "startedById": "u-alice", "startedByName": "Alice",
        "startedByOrgId": "org-1", "unsavedBefore": False,
    }

    class _Conn:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def execute(self, *args):
            return None

        async def fetch(self, *args):
            return [row]

    async def restart():
        with commit_confirm_state._lock:
            commit_confirm_state._sessions.clear()
        try:
            return await commit_confirm_state.load_and_attach(SimpleNamespace(acquire=_Conn))
        finally:
            commit_confirm_state._store.detach()

    assert asyncio.run(restart()) == 1
    loaded = commit_confirm_state.get_active(ROW)
    assert loaded is not stored and loaded.started_by_id == "u-alice"

    with pytest.raises(HTTPException) as refused:
        _route(monkeypatch, armed, CAROL, False)(config_router.confirm_commit)
    assert refused.value.status_code == 403 and armed.sent == []

    assert _route(monkeypatch, armed, CAROL, True)(config_router.get_commit_confirm_status).can_confirm is True
    assert _route(monkeypatch, armed, ALICE, False)(config_router.confirm_commit).success is True
    assert commit_confirm_state.get_active(ROW) is None


def test_the_banner_stream_status_says_nothing_about_one_caller(armed):
    assert "can_confirm" not in commit_confirm_state.status(ROW, enabled=True)
