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
    sent = []
    monkeypatch.setattr("vyos_service._requests.post", lambda url, data, verify, timeout: (sent.append(url), _Reply())[1])
    monkeypatch.setattr("vyos_service.event_manager.emit", lambda *args: None)
    monkeypatch.setattr("vyos_service.config_commits.confirmed", lambda *args, **kwargs: None)
    service = VyOSService(VyOSDeviceConfig(hostname="lab", apikey="key", version="1.5", instance_id=ROW))
    device_keys.note(ROW, "lab", 443, "org-1")
    device_keys.verified(ROW)
    token = commit_confirm_state.current_actor.set(ALICE)
    try:
        commit_confirm_state.set_active(ROW, 3)
    finally:
        commit_confirm_state.current_actor.reset(token)
    yield SimpleNamespace(service=service, sent=sent)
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
    assert armed.sent == []
    assert commit_confirm_state.get_active(ROW) is not None


def test_an_allowed_confirm_and_one_nobody_is_asked_about_stop_the_timer(armed):
    assert armed.service.confirm_commit(ROW, lambda session: True).status == 200
    assert len(armed.sent) == 1 and armed.sent[0].endswith("/config-file")
    assert commit_confirm_state.get_active(ROW) is None

    commit_confirm_state.set_active(ROW, 3)
    assert armed.service.confirm_commit(ROW).status == 200
    assert commit_confirm_state.get_active(ROW) is None


def _route(monkeypatch, armed, actor, administrator):
    async def allowed(request, feature):
        return None

    async def is_administrator(request):
        return administrator

    monkeypatch.setattr(config_router, "require_write_permission", allowed)
    monkeypatch.setattr(config_router, "require_read_permission", allowed)
    monkeypatch.setattr(config_router, "_is_administrator", is_administrator)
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
        assert armed.sent == []
        assert commit_confirm_state.get_active(ROW) is not None


def test_the_banner_stream_status_says_nothing_about_one_caller(armed):
    assert "can_confirm" not in commit_confirm_state.status(ROW, enabled=True)
