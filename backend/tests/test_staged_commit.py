"""Committing staged changes to the router (#1067)."""

import dataclasses
from types import SimpleNamespace

import pytest
import requests
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient

import candidate_state
import commit_confirm_state
import config_state
import device_keys
import vyos_service
from pyvyos.core.rest_client import ApiResponse
from routers.config import pending
from tests import test_staged_save as staged_save
from tests.test_candidate_state import as_actor
from tests.test_staged_save import CHECKED, HOST, LIVE, SENTINEL, batch, reply, service

_master_key, stored = staged_save._master_key, staged_save.stored

ROUTER = f"{HOST}:443"
HOST_NAME = ("set", "system", "host-name", "edge")
DOMAIN = ("set", "system", "domain-name", "lab.example")
REJECTED = "HTTP Error 400: [system host-name] bad\n\nCommit failed\n"


def stage(svc, *operations, user="u-alice", name="Alice"):
    """A browser's save through the service: returns the staged change."""
    as_actor(user_id=user, name=name)
    token = candidate_state.staging_feature.set("system")
    send = svc.device.configure_multiple_op
    svc.device.configure_multiple_op = lambda op_path=None: reply(CHECKED)
    try:
        assert svc.execute_batch(batch(*operations)).status == 200
    finally:
        svc.device.configure_multiple_op = send
        candidate_state.staging_feature.reset(token)
    return candidate_state.pending("inst-stage")[-1]


def pending_ids():
    return [change.id for change in candidate_state.pending("inst-stage")]


def ops(*operations):
    return [{"op": op, "path": list(path)} for op, *path in operations]


# ---------------------------------------------------------------------------
# The commit
# ---------------------------------------------------------------------------


def test_the_staged_changes_go_to_the_router_as_one_commit_oldest_first(stored, monkeypatch):
    svc = service([reply()])
    first, second = stage(svc, HOST_NAME), stage(svc, DOMAIN, ("delete", "system", "name-server", "192.0.2.1"))
    emitted = []
    monkeypatch.setattr(vyos_service.event_manager, "emit", lambda *args: emitted.append(args))

    outcome = svc.commit_staged([second.id, first.id])

    assert svc.sent == [ops(HOST_NAME, DOMAIN, ("delete", "system", "name-server", "192.0.2.1"))]
    assert SENTINEL not in svc.sent[0]
    assert (outcome.response.status, outcome.committed, outcome.conflicts, outcome.refused) == (200, (first.id, second.id), [], None)
    assert pending_ids() == []
    assert ROUTER in config_state._managed_config_snapshots  # recorded as VyManager's commit, like any save
    assert emitted == [("inst-stage", vyos_service.EVENT_CONFIG_DIFF, None)]


def test_only_the_chosen_changes_are_committed(stored):
    svc = service([reply()])
    mine, theirs = stage(svc, HOST_NAME), stage(svc, DOMAIN, user="u-bob", name="Bob")

    outcome = svc.commit_staged([mine.id])

    assert svc.sent == [ops(HOST_NAME)]
    assert outcome.committed == (mine.id,)
    assert pending_ids() == [theirs.id]


def test_a_commit_runs_inside_a_browsers_request_and_is_not_staged_again(stored):
    svc = service([reply()])
    change = stage(svc, HOST_NAME)
    token = candidate_state.staging_feature.set("config/pending")
    try:
        outcome = svc.commit_staged([change.id])
        assert candidate_state.staging_feature.get() == "config/pending"
    finally:
        candidate_state.staging_feature.reset(token)

    # Read as the router itself: against the candidate view the change would look applied already.
    assert svc.sent == [ops(HOST_NAME)]
    assert outcome.committed == (change.id,) and pending_ids() == []


def test_an_instance_with_commit_confirm_commits_the_changes_with_a_rollback_timer(stored, monkeypatch):
    svc = service()
    change = stage(svc, HOST_NAME)
    svc.config.commit_confirm_enabled = True
    armed = []

    def with_confirm(sent, instance_id):
        armed.append((sent.get_operations(), instance_id, candidate_state.staging_feature.get()))
        return reply()

    monkeypatch.setattr(svc, "execute_batch_with_confirm", with_confirm)

    outcome = svc.commit_staged([change.id])

    assert armed == [(ops(HOST_NAME), "inst-stage", None)]
    assert outcome.committed == (change.id,) and pending_ids() == []


def test_changes_the_router_already_holds_are_dropped_without_a_commit(stored):
    svc = service()
    change = stage(svc, ("set", "system", "host-name", "lab"), ("delete", "service", "lldp"))

    outcome = svc.commit_staged([change.id])

    assert svc.sent == []
    assert (outcome.response, outcome.committed) == (None, (change.id,))
    assert pending_ids() == []


def test_the_write_lock_is_held_from_the_read_to_the_removal(stored, monkeypatch):
    svc = service([reply()])
    change = stage(svc, HOST_NAME)
    lock = device_keys.write_lock("inst-stage")
    held = []
    show, send, remove = svc.device.show, svc.device.configure_multiple_op, candidate_state.remove
    svc.device.show = lambda path=None: (held.append(lock._is_owned()), show(path))[1]
    svc.device.configure_multiple_op = lambda op_path=None: (held.append(lock._is_owned()), send(op_path))[1]
    monkeypatch.setattr(candidate_state, "remove", lambda *args: (held.append(lock._is_owned()), remove(*args))[1])

    svc.commit_staged([change.id])

    assert held and all(held) and len(held) >= 3
    assert not lock._is_owned()


# ---------------------------------------------------------------------------
# Collisions
# ---------------------------------------------------------------------------


def test_a_change_the_router_changed_under_is_not_committed_and_is_reported(stored):
    svc = service([reply()])
    clean, hit = stage(svc, DOMAIN), stage(svc, ("set", "system", "time-zone", "UTC"), HOST_NAME)
    svc.get_full_config()  # a cached read from before the other commit
    svc.live = {**LIVE, "system": {**LIVE["system"], "host-name": "renamed-on-the-cli"}}

    outcome = svc.commit_staged([clean.id, hit.id])

    assert svc.sent == []
    assert outcome.conflicts == [{"change": hit.id, "operation": 1, "path": ["system", "host-name"], "reason": "changed"}]
    assert (outcome.response, outcome.committed, outcome.refused) == (None, (), None)
    assert pending_ids() == [clean.id, hit.id]


def test_force_commits_over_a_collision(stored):
    svc = service([reply()])
    hit = stage(svc, HOST_NAME)
    svc.live = {**LIVE, "system": {**LIVE["system"], "host-name": "renamed-on-the-cli"}}

    outcome = svc.commit_staged([hit.id], force=True)

    assert svc.sent == [ops(HOST_NAME)]
    assert (outcome.committed, outcome.conflicts) == ((hit.id,), [])
    assert pending_ids() == []


def test_a_change_to_a_value_the_router_got_meanwhile_is_no_collision(stored):
    svc = service([reply()])
    change = stage(svc, HOST_NAME, DOMAIN)
    svc.live = {**LIVE, "system": {**LIVE["system"], "host-name": "edge"}}

    outcome = svc.commit_staged([change.id])

    assert outcome.conflicts == [] and outcome.committed == (change.id,)
    assert svc.sent == [ops(HOST_NAME, DOMAIN)]


# ---------------------------------------------------------------------------
# Nothing is sent
# ---------------------------------------------------------------------------


def test_with_nothing_chosen_or_nothing_pending_nothing_is_committed(stored):
    svc = service([reply()])
    stage(svc, HOST_NAME)

    for chosen in ([], ["no-such-id"]):
        outcome = svc.commit_staged(chosen)
        assert outcome.refused == "There is nothing to commit." and outcome.committed == ()
    assert svc.sent == [] and len(pending_ids()) == 1


def test_a_change_of_another_router_cannot_be_committed_from_here(stored):
    elsewhere = service([reply()], instance_id="inst-elsewhere", host="r-other.lab")
    as_actor()
    token = candidate_state.staging_feature.set("system")
    elsewhere.device.configure_multiple_op = lambda op_path=None: reply(CHECKED)
    try:
        elsewhere.execute_batch(batch(HOST_NAME))
    finally:
        candidate_state.staging_feature.reset(token)
    (theirs,) = candidate_state.pending("inst-elsewhere")
    svc = service([reply()])
    stage(svc, DOMAIN)

    outcome = svc.commit_staged([theirs.id])

    assert outcome.refused == "There is nothing to commit." and svc.sent == []
    assert [change.id for change in candidate_state.pending("inst-elsewhere")] == [theirs.id]


@pytest.mark.parametrize(
    "damage, said",
    [
        (lambda change: dataclasses.replace(change, operations=None), "another encryption key"),
        (lambda change: dataclasses.replace(change, train="sagitta"), "another VyOS release"),
        (lambda change: dataclasses.replace(change, operations=(dataclasses.replace(change.operations[0], path=("no-such-node", "x")),)), "damaged"),
        (lambda change: dataclasses.replace(change, operations=(dataclasses.replace(change.operations[0], observed={"node": ["other"]}),)), "damaged"),
    ],
    ids=["does-not-open", "other-release", "unknown-path", "observation-of-another-operation"],
)
def test_a_change_that_cannot_be_committed_stops_the_whole_commit_and_says_why(stored, damage, said):
    svc = service([reply()])
    good, bad = stage(svc, DOMAIN), stage(svc, HOST_NAME)
    candidate_state._candidates[ROUTER] = [good, damage(bad)]

    outcome = svc.commit_staged([good.id, bad.id])

    assert said in outcome.refused and "edge" not in outcome.refused
    assert svc.sent == [] and outcome.committed == () and len(pending_ids()) == 2


def test_a_pending_commit_confirm_refuses_the_commit(stored):
    svc = service([reply()])
    change = stage(svc, HOST_NAME)
    commit_confirm_state.set_active("inst-stage", 5)
    reads = len(svc.reads)

    with pytest.raises(HTTPException) as refused:
        svc.commit_staged([change.id])

    assert refused.value.status_code == 409
    assert svc.sent == [] and len(svc.reads) == reads  # refused before anything is asked of the router
    assert pending_ids() == [change.id]


@pytest.mark.parametrize(
    "show, status",
    [
        (lambda path=None: ApiResponse(status=401, request={}, result={}, error="HTTP Error 401: no"), 401),
        (lambda path=None: (_ for _ in ()).throw(requests.exceptions.ConnectionError("down")), 502),
    ],
    ids=["refused-key", "unreachable"],
)
def test_a_router_that_cannot_be_read_gets_no_commit(stored, show, status):
    svc = service([reply()])
    change = stage(svc, HOST_NAME)
    svc.device.show = show

    outcome = svc.commit_staged([change.id])

    assert outcome.response.status == status and outcome.committed == ()
    assert svc.sent == [] and candidate_state._candidates[ROUTER][0].id == change.id


def test_a_config_read_that_fails_commits_nothing_and_does_not_quote_the_failure(stored):
    svc = service([reply()])
    change = stage(svc, HOST_NAME)
    svc.device.show = lambda path=None: ApiResponse(status=500, request={}, result={}, error="boom")

    outcome = svc.commit_staged([change.id])

    assert "could not be read" in outcome.refused and "boom" not in outcome.refused
    assert svc.sent == [] and pending_ids() == [change.id]


def test_a_service_with_no_instance_has_nothing_to_commit_to(stored):
    svc = service([reply()], instance_id=None)

    assert "no router" in svc.commit_staged(["x"]).refused and svc.sent == []


# ---------------------------------------------------------------------------
# The router says no
# ---------------------------------------------------------------------------


def test_a_commit_the_router_rejects_leaves_every_change_staged(stored):
    svc = service([reply(REJECTED)])
    first, second = stage(svc, HOST_NAME), stage(svc, DOMAIN)

    outcome = svc.commit_staged([first.id, second.id])

    assert outcome.response.status == 400 and REJECTED in outcome.response.error
    assert outcome.committed == ()
    assert pending_ids() == [first.id, second.id]


def test_a_commit_whose_answer_is_lost_leaves_every_change_staged(stored):
    svc = service([requests.exceptions.ReadTimeout("slow")])
    change = stage(svc, HOST_NAME)

    outcome = svc.commit_staged([change.id])

    assert outcome.response.status == 504 and outcome.committed == ()
    assert pending_ids() == [change.id]


# ---------------------------------------------------------------------------
# The endpoint
# ---------------------------------------------------------------------------


@pytest.fixture
def api(monkeypatch, stored):
    svc = service([reply()])
    refused, read_only = set(), set()

    async def write(request, feature):
        assert feature == pending.FeatureGroup.CONFIGURATION
        if "write" in refused:
            raise HTTPException(status_code=403, detail="no write")

    monkeypatch.setattr(pending, "require_write_permission", write)
    monkeypatch.setattr(pending, "get_live_vyos_service", lambda request: (pending.require_session_instance(request), svc)[1])

    app = FastAPI()

    @app.middleware("http")
    async def session(request: Request, call_next):
        who = request.headers.get("x-test-user", "alice")
        request.state.user = {"id": f"u-{who}", "name": who.title()}
        request.state.org = {"id": "org-2" if who == "carol" else "org-1"}
        request.state.auth_method = "session"
        if who in read_only:
            request.state.api_token_scopes = ["read"]
        request.state.instance = {"id": "inst-stage", "host": HOST, "api_key": "k", "vyos_version": "1.5"}
        return await call_next(request)

    app.include_router(pending.router)
    return SimpleNamespace(http=TestClient(app), svc=svc, refused=refused, read_only=read_only)


def commit(api, body=None, user="alice"):
    kwargs = {"json": body} if body is not None else {}
    return api.http.post("/vyos/config/pending/commit", headers={"x-test-user": user}, **kwargs)


def test_commit_with_no_body_commits_everyones_changes(api):
    stage(api.svc, HOST_NAME)
    stage(api.svc, DOMAIN, user="u-bob", name="Bob")

    answer = commit(api)

    assert (answer.status_code, answer.json()) == (200, {"success": True, "committed": 2, "error": None, "conflicts": []})
    assert api.svc.sent == [ops(HOST_NAME, DOMAIN)] and pending_ids() == []


def test_commit_mine_commits_only_the_callers_own(api):
    stage(api.svc, HOST_NAME, user="u-bob", name="Bob")
    mine = stage(api.svc, DOMAIN)
    theirs = pending_ids()[0]

    answer = commit(api, {"scope": "mine"})

    assert answer.json()["committed"] == 1 and mine.id not in pending_ids()
    assert api.svc.sent == [ops(DOMAIN)] and pending_ids() == [theirs]


def test_committing_everyones_changes_needs_write_on_the_configuration_ones_own_does_not(api):
    stage(api.svc, HOST_NAME)
    api.refused.add("write")

    assert commit(api, {"scope": "all"}).status_code == 403
    assert commit(api).status_code == 403
    assert api.svc.sent == [] and len(pending_ids()) == 1

    assert commit(api, {"scope": "mine"}).json()["success"] is True


def test_a_read_only_token_commits_nothing(api):
    stage(api.svc, HOST_NAME)
    api.read_only.add("alice")

    assert commit(api, {"scope": "mine"}).status_code == 403
    assert api.svc.sent == [] and len(pending_ids()) == 1


def test_commit_mine_with_nothing_of_ones_own_says_so(api):
    stage(api.svc, HOST_NAME, user="u-bob", name="Bob")

    answer = commit(api, {"scope": "mine"})

    assert answer.json() == {"success": False, "committed": 0, "error": "There is nothing to commit.", "conflicts": []}
    assert api.svc.sent == []


def test_collisions_come_back_with_whose_change_it_is_and_nothing_is_committed(api):
    stage(api.svc, ("set", "service", "snmp", "community", "s3cret", "authorization", "ro"), user="u-carol", name="Carol")
    theirs = stage(api.svc, HOST_NAME, user="u-bob", name="Bob")
    api.svc.live = {**LIVE, "system": {**LIVE["system"], "host-name": "renamed"}, "service": {"snmp": {"community": {"s3cret": {}}}}}
    candidate_state._candidates[ROUTER][0] = dataclasses.replace(
        candidate_state._candidates[ROUTER][0],
        author=dataclasses.replace(candidate_state._candidates[ROUTER][0].author, org_id="org-2"),
    )
    carols = pending_ids()[0]

    answer = commit(api).json()

    assert answer["success"] is False and answer["committed"] == 0 and "changed under" in answer["error"]
    assert answer["conflicts"] == [
        {"change_id": carols, "author": {"name": None, "mine": False, "other_organization": True}, "feature": "system",
         "path": ["service", "snmp", "community", pending.MASK], "reason": "created"},
        {"change_id": theirs.id, "author": {"name": "Bob", "mine": False, "other_organization": False}, "feature": "system",
         "path": ["system", "host-name"], "reason": "changed"},
    ]
    assert api.svc.sent == [] and len(pending_ids()) == 2

    forced = commit(api, {"force": True}).json()
    assert forced == {"success": True, "committed": 2, "error": None, "conflicts": []}


def test_the_routers_rejection_comes_back_as_the_error(api):
    stage(api.svc, HOST_NAME)
    api.svc.device.configure_multiple_op = lambda op_path=None: reply(REJECTED)

    answer = commit(api).json()

    assert answer["success"] is False and REJECTED in answer["error"] and answer["committed"] == 0
    assert len(pending_ids()) == 1


def test_the_count_is_what_left_the_candidate_not_what_was_asked_for(api, monkeypatch):
    first = stage(api.svc, HOST_NAME)
    stage(api.svc, DOMAIN)
    monkeypatch.setattr(api.svc, "commit_staged", lambda ids, force: vyos_service.StagedCommit(committed=(first.id,)))

    assert commit(api).json()["committed"] == 1


def test_a_pending_commit_confirm_is_a_409(api):
    stage(api.svc, HOST_NAME)
    commit_confirm_state.set_active("inst-stage", 5)

    answer = commit(api)

    assert answer.status_code == 409 and "commit-confirm" in answer.json()["detail"]


def test_an_unknown_scope_is_refused(api):
    stage(api.svc, HOST_NAME)

    assert commit(api, {"scope": "theirs"}).status_code == 422
    assert api.svc.sent == []


def test_the_commit_route_is_part_of_the_application():
    from app import app

    assert "post" in app.openapi()["paths"]["/vyos/config/pending/commit"]
