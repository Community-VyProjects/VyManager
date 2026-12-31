"""Committing staged changes to the router (#1067)."""

import asyncio
import contextlib
import dataclasses
import logging
import threading
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
import requests
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient

import candidate_state
import commit_confirm_state
import config_commits
from config_candidate import conflicts, kinds, masking, restore, tree
from config_candidate.store import StagedOperation
import config_state
import device_keys
import fastapi_permissions
import ordered_writes
import vyos_service
from pyvyos.core.rest_client import ApiResponse
from routers.config import pending
from tests import test_staged_save as staged_save
from tests.test_candidate_state import as_actor
from tests.test_staged_save import CHECKED, HOST, LIVE, SENTINEL, batch, reply, service

_master_key, stored = staged_save._master_key, staged_save.stored

ROUTER = f"{HOST}:443"
KNOWN = kinds.kinds_of("rolling")
HOST_NAME = ("set", "system", "host-name", "edge")
DOMAIN = ("set", "system", "domain-name", "lab.example")
REJECTED = "HTTP Error 400: [system host-name] bad\n\nCommit failed\n"


def stage(svc, *operations, user="u-alice", name="Alice", groups=()):
    """A browser's save through the service: returns the staged change."""
    as_actor(user_id=user, name=name)
    token = candidate_state.staging_feature.set("system")
    allowed = candidate_state.write_checked.set(frozenset(groups))
    send = svc.device.configure_multiple_op
    svc.device.configure_multiple_op = lambda op_path=None: reply(CHECKED)
    try:
        assert svc.execute_batch(batch(*operations)).status == 200
    finally:
        svc.device.configure_multiple_op = send
        candidate_state.staging_feature.reset(token)
        candidate_state.write_checked.reset(allowed)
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


def test_a_commit_says_when_the_rollback_timer_it_armed_runs_out(stored, monkeypatch):
    svc = service([reply()])
    plain = stage(svc, DOMAIN)
    assert svc.commit_staged([plain.id]).confirm_until is None  # no commit-confirm: no timer

    svc.config.commit_confirm_enabled = True

    def armed(sent, instance_id):
        commit_confirm_state.set_active(instance_id, 10)
        return reply()

    def lost(sent, instance_id):
        answer = ApiResponse(status=504, request={}, result={}, error="no answer")
        svc._note_failed_commit(instance_id, sent.get_operations(), answer, commit_confirm=True)
        return answer

    for with_confirm, status, unknown in ((armed, 200, False), (lost, 504, True)):
        change = stage(svc, HOST_NAME)
        monkeypatch.setattr(svc, "execute_batch_with_confirm", with_confirm)
        try:
            outcome = svc.commit_staged([change.id])
            timer = commit_confirm_state.blocking("inst-stage")
            assert (outcome.response.status, outcome.unknown) == (status, unknown)
            assert outcome.confirm_until == timer.expires_at  # a lost answer may have armed it too
        finally:
            commit_confirm_state.clear("inst-stage")
            candidate_state.remove_on(ROUTER, [change.id])


def test_a_timer_that_has_run_out_when_the_commit_is_done_is_still_the_commits(stored, monkeypatch):
    # The router finished the commit long after its reply (a change to its own HTTPS service),
    # longer than the timer runs: it has undone the commit already. Not a commit that stayed.
    svc = service([reply()])
    change = stage(svc, HOST_NAME)
    svc.config.commit_confirm_enabled = True

    def armed_long_ago(sent, instance_id):
        commit_confirm_state.set_active(instance_id, 1, armed_seconds_ago=61)
        return reply()

    monkeypatch.setattr(svc, "execute_batch_with_confirm", armed_long_ago)
    before = datetime.now(timezone.utc)

    outcome = svc.commit_staged([change.id])

    assert outcome.response.status == 200 and commit_confirm_state.blocking("inst-stage") is None
    assert outcome.confirm_until is not None and outcome.confirm_until < before


def test_a_commit_is_noted_before_it_lets_go_of_the_router(stored):
    svc = service([reply(), reply("HTTP Error 400: no"), reply(), reply()])
    lock = device_keys.write_lock("inst-stage")
    seen = []

    def note(outcome):
        seen.append((outcome.response.status if outcome.response else None, outcome.refused, lock._is_owned()))

    first = stage(svc, HOST_NAME)
    done = svc.commit_staged([first.id], note=note)
    second = stage(svc, DOMAIN)
    rejected = svc.commit_staged([second.id], note=note)
    nothing = svc.commit_staged(["no-such-change"], note=note)

    assert seen == [(200, None, True), (400, None, True), (None, "There is nothing to commit.", True)]
    assert (done.committed, rejected.sent, nothing.sent) == ((first.id,), (second.id,), ())
    assert not lock._is_owned()


def test_a_confirmation_after_a_restart_still_names_the_timer_as_its_entry_stored_it(stored, monkeypatch):
    svc = service([reply()])
    change = stage(svc, HOST_NAME)
    svc.config.commit_confirm_enabled = True
    saved = []

    def armed(sent, instance_id):
        session = commit_confirm_state.set_active(instance_id, 10)
        # Finer than the columns hold, and what a database would round up.
        session.expires_at = session.expires_at.replace(microsecond=123999)
        saved.append(session)
        return reply()

    monkeypatch.setattr(svc, "execute_batch_with_confirm", armed)
    in_the_entry = config_commits._stored(svc.commit_staged([change.id]).confirm_until)
    assert in_the_entry.microsecond == 123000

    # The backend restarts: the session comes back from its row, as the session store wrote it.
    (session,) = saved
    written = []

    class Conn:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def execute(self, sql, *args):
            if "INSERT INTO commit_confirm_sessions" in sql:
                written.append(args)

        async def fetch(self, *args):
            return [row]

    async def save():
        commit_confirm_state._store.attach(SimpleNamespace(acquire=Conn), asyncio.get_running_loop())
        assert commit_confirm_state._store.save(session) is None
        await commit_confirm_state._store.flush_and_detach()

    asyncio.run(save())
    ((*_, expires_at, _minutes, _action, _by, _name, _org, _unsaved),) = written
    # A finer time would be rounded by the column (here: up), and the entry would not be found again.
    assert expires_at.microsecond % 1000 == 0 and expires_at.tzinfo is None
    row = dict(zip(
        ("deviceKey", "instanceId", "startedAt", "expiresAt", "confirmMinutes", "action", "startedById",
         "startedByName", "startedByOrgId", "unsavedBefore"),
        written[0],
    ))

    async def load():
        try:
            return await commit_confirm_state.load_and_attach(SimpleNamespace(acquire=Conn))
        finally:
            commit_confirm_state._store.detach()

    with commit_confirm_state._lock:
        commit_confirm_state._sessions.clear()
    assert asyncio.run(load()) == 1

    noted = []
    monkeypatch.setattr(vyos_service.config_commits, "confirmed", lambda router, until, **who: noted.append(until))
    monkeypatch.setattr(svc, "_post_api", lambda endpoint, data, **_: reply())
    assert svc.confirm_commit("inst-stage").status == 200

    ((until),) = noted
    assert config_commits._stored(until) == in_the_entry == row["expiresAt"]
    # One rule cuts a time for both tables, so the two cannot drift apart.
    assert commit_confirm_state.column_time is ordered_writes.column_time is config_commits.column_time


def test_confirming_is_noted_on_the_router_whose_timer_it_was_with_who_confirmed(stored, monkeypatch):
    svc = service()
    noted = []
    monkeypatch.setattr(
        vyos_service.config_commits, "confirmed", lambda router, until, **who: noted.append((router, until, who)),
    )
    answers = iter([ApiResponse(status=400, request={}, result={}, error="no"), reply()])
    monkeypatch.setattr(svc, "_post_api", lambda endpoint, data, **_: next(answers))
    until = commit_confirm_state.set_active("inst-stage", 10).expires_at
    token = commit_confirm_state.current_actor.set(commit_confirm_state.Actor("u-bob", "Bob", "org-1"))
    try:
        assert svc.confirm_commit("inst-stage").status == 400
        assert noted == []  # the router did not take the confirmation: the timer still runs
        assert svc.confirm_commit("inst-stage").status == 200
    finally:
        commit_confirm_state.current_actor.reset(token)
        commit_confirm_state.clear("inst-stage")

    assert noted == [(ROUTER, until, {"actor_id": "u-bob", "actor_name": "Bob", "actor_org_id": "org-1"})]


def test_changes_the_router_already_holds_are_dropped_without_a_commit(stored):
    svc = service()
    change = stage(svc, HOST_NAME, ("delete", "system", "name-server", "192.0.2.1"))
    not_chosen = stage(svc, DOMAIN, user="u-bob", name="Bob")
    # Made on the router meanwhile (a save that changes nothing is not staged at all).
    svc.live = {"system": {"host-name": "edge"}, "interfaces": LIVE["interfaces"]}

    outcome = svc.commit_staged([change.id])

    assert svc.sent == []
    assert (outcome.response, outcome.committed) == (None, (change.id,))
    assert pending_ids() == [not_chosen.id]


def test_an_operation_the_router_already_holds_is_not_sent_again(stored):
    svc = service([reply()])
    change = stage(svc, HOST_NAME, ("delete", "system", "name-server", "192.0.2.1"), DOMAIN)
    svc.live = {"system": {"host-name": "edge"}, "interfaces": LIVE["interfaces"]}

    outcome = svc.commit_staged([change.id])

    assert svc.sent == [ops(DOMAIN)]
    assert outcome.committed == (change.id,) and outcome.conflicts == []


def test_whether_the_router_holds_a_value_is_judged_after_the_operations_before_it(stored):
    svc = service([reply()])
    there_and_back = stage(svc, HOST_NAME, ("set", "system", "host-name", "lab"), HOST_NAME)

    svc.commit_staged([there_and_back.id])

    # The second is no "already there" (the first changed it); a repeat of what the first set is.
    assert svc.sent == [ops(HOST_NAME, ("set", "system", "host-name", "lab"), HOST_NAME)]


DUMMY = ("set", "interfaces", "dummy", "dum5", "description", "x")


def test_a_commit_again_after_one_that_failed_half_way_sends_only_what_is_missing(stored):
    svc = service([reply(REJECTED), reply()])
    change = stage(svc, DOMAIN, HOST_NAME)
    assert svc.commit_staged([change.id]).response.status == 400
    # VyOS commits feature by feature: one landed, the other did not.
    svc.live = {**LIVE, "system": {**LIVE["system"], "domain-name": "lab.example"}}

    outcome = svc.commit_staged([change.id])

    assert (outcome.conflicts, outcome.committed) == ([], (change.id,))
    assert svc.sent[1] == ops(HOST_NAME)


def test_an_object_an_earlier_attempt_created_collides_and_is_finished_with_force(stored):
    svc = service([requests.exceptions.ReadTimeout("slow"), reply()])
    change = stage(svc, DUMMY, HOST_NAME)
    assert svc.commit_staged([change.id]).response.status == 504
    # The answer was lost, the dummy landed. Whose dum5 it is cannot be told from its content.
    svc.live = {**LIVE, "interfaces": {"dummy": {"dum0": {}, "dum5": {"description": "x"}}}}

    assert [found["reason"] for found in svc.commit_staged([change.id]).conflicts] == ["created"]
    forced = svc.commit_staged([change.id], force=True)

    assert forced.committed == (change.id,) and svc.sent[1] == ops(HOST_NAME)


def test_a_commit_again_after_one_whose_lost_answer_hid_a_success_just_clears_the_change(stored):
    svc = service([requests.exceptions.ReadTimeout("slow")])
    change = stage(svc, DOMAIN, HOST_NAME)
    assert svc.commit_staged([change.id]).response.status == 504
    svc.live = {**LIVE, "system": {**LIVE["system"], "host-name": "edge", "domain-name": "lab.example"}}

    outcome = svc.commit_staged([change.id])

    assert (outcome.conflicts, outcome.committed, outcome.response) == ([], (change.id,), None)
    assert len(svc.sent) == 1 and pending_ids() == []


def test_a_forced_commit_of_what_the_router_already_holds_in_full_sends_nothing(stored):
    svc = service([requests.exceptions.ReadTimeout("slow")])
    change = stage(svc, DUMMY, HOST_NAME)
    assert svc.commit_staged([change.id]).response.status == 504
    # The answer was lost and all of it landed, the new dummy included.
    svc.live = {"system": {**LIVE["system"], "host-name": "edge"}, "interfaces": {"dummy": {"dum0": {}, "dum5": {"description": "x"}}}}

    assert [found["reason"] for found in svc.commit_staged([change.id]).conflicts] == ["created"]
    assert pending_ids() == [change.id]
    forced = svc.commit_staged([change.id], force=True)

    assert (forced.committed, forced.response, forced.conflicts) == ((change.id,), None, [])
    assert len(svc.sent) == 1 and pending_ids() == []


def test_operations_that_together_change_nothing_are_not_sent(stored):
    svc = service()
    stage(svc, DOMAIN)  # the row is on its router
    # A change staged before saves were cut down to what they change (#1859): stored as it was sent.
    sent = ops(("delete", "system", "name-server"), ("set", "system", "name-server", "192.0.2.1"))
    change = candidate_state.stage("inst-stage", [
        StagedOperation(op=operation["op"], path=tuple(operation["path"]), observed=conflicts.observe(LIVE, KNOWN, operation))
        for operation in sent
    ], "rolling", "system")

    outcome = svc.commit_staged([change.id])

    assert svc.sent == [] and outcome.committed == (change.id,) and outcome.response is None


@pytest.mark.parametrize(
    "theirs",
    [{"description": "x"}, {"description": "theirs"}, {"description": "x", "address": ["192.0.2.5/32"]}, {"description": "x", "disable": {}}],
    ids=["the-same-content", "another-value", "an-extra-leaf", "an-extra-flag"],
)
def test_an_object_that_appeared_since_the_change_was_staged_is_a_collision_whatever_it_holds(stored, theirs):
    svc = service([reply()])
    change = stage(svc, DUMMY)
    svc.live = {**LIVE, "interfaces": {"dummy": {"dum0": {}, "dum5": theirs}}}

    outcome = svc.commit_staged([change.id])

    assert outcome.conflicts == [{"change": change.id, "operation": 0, "path": ["interfaces", "dummy", "dum5"], "reason": "created"}]
    assert svc.sent == [] and pending_ids() == [change.id]


def test_a_change_far_down_a_large_config_is_judged_by_its_own_node(stored, monkeypatch):
    svc = service([reply()])
    change = stage(svc, HOST_NAME, DOMAIN)
    copied = []
    deepcopy = vyos_service.copy.deepcopy
    monkeypatch.setattr(vyos_service.copy, "deepcopy", lambda value: (copied.append(value), deepcopy(value))[1])

    svc.commit_staged([change.id])

    # The whole config once; after that only each operation's own node (here: a leaf or nothing).
    assert sum(isinstance(value, dict) for value in copied) == 1


def test_a_row_the_router_refuses_right_after_the_commit_still_loses_the_committed_changes(stored):
    svc = service([reply()])
    change = stage(svc, HOST_NAME)
    show, reads = svc.device.show, []

    def refused_after_the_commit(path=None):
        reads.append(path)
        if svc.sent:
            return ApiResponse(status=403, request={}, result={}, error="HTTP Error 403: no")
        return show(path)

    svc.device.show = refused_after_the_commit

    outcome = svc.commit_staged([change.id])

    assert outcome.response.status == 200 and outcome.committed == (change.id,)
    assert candidate_state.router_of("inst-stage") is None  # the row no longer shares the router
    # The outcome still names the router the commit went to: it was looked up once, before the commit.
    assert (outcome.router, outcome.sent) == (ROUTER, (change.id,))
    assert candidate_state.pending_on(ROUTER) == ()


def test_committed_is_what_left_the_candidate(stored, monkeypatch):
    svc = service([reply()])
    first, second = stage(svc, HOST_NAME), stage(svc, DOMAIN)
    monkeypatch.setattr(candidate_state, "remove_on", lambda router, ids: [first.id] if (router, list(ids)) == (ROUTER, [first.id, second.id]) else None)

    assert svc.commit_staged([first.id, second.id]).committed == (first.id,)


def test_a_change_removed_while_its_commit_runs_waits_and_finds_it_gone(stored):
    svc = service()
    change, other = stage(svc, HOST_NAME), stage(svc, DOMAIN)
    sending, go = threading.Event(), threading.Event()

    def send(op_path=None):
        svc.sent.append(op_path)
        sending.set()
        assert go.wait(5)
        return reply()

    svc.device.configure_multiple_op = send
    results = {}
    committing = threading.Thread(target=lambda: results.update(commit=svc.commit_staged([change.id])))
    removing = threading.Thread(
        target=lambda: results.update(removed=pending._remove_between_commits("inst-stage", [change, other], None))
    )
    committing.start()
    assert sending.wait(5)
    removing.start()
    removing.join(0.3)
    waited = removing.is_alive()
    go.set()
    committing.join(5)
    removing.join(5)

    assert waited
    assert results["commit"].committed == (change.id,)
    assert results["removed"] == [other.id]  # not the one that is on the router now


def test_the_write_lock_is_held_from_the_read_to_the_removal(stored, monkeypatch):
    svc = service([reply()])
    change = stage(svc, HOST_NAME)
    lock = device_keys.write_lock("inst-stage")
    held = []
    show, send, remove = svc.device.show, svc.device.configure_multiple_op, candidate_state.remove_on
    svc.device.show = lambda path=None: (held.append(("read", lock._is_owned())), show(path))[1]
    svc.device.configure_multiple_op = lambda op_path=None: (held.append(("send", lock._is_owned())), send(op_path))[1]
    monkeypatch.setattr(
        candidate_state, "remove_on", lambda *args: (held.append(("remove", lock._is_owned())), remove(*args))[1],
    )

    svc.commit_staged([change.id])

    assert {step for step, _ in held} == {"read", "send", "remove"}
    assert all(owned for _, owned in held), held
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


def test_a_change_inside_an_object_that_was_deleted_is_a_collision(stored):
    svc = service([reply()])
    change = stage(svc, ("set", "interfaces", "dummy", "dum0", "description", "x"))
    svc.live = {**LIVE, "interfaces": {"dummy": {"dum9": {}}}}

    outcome = svc.commit_staged([change.id])

    assert outcome.conflicts == [{"change": change.id, "operation": 0, "path": ["interfaces", "dummy", "dum0"], "reason": "removed"}]
    assert svc.sent == []


def test_force_commits_over_a_collision(stored):
    svc = service([reply()])
    hit = stage(svc, HOST_NAME)
    svc.live = {**LIVE, "system": {**LIVE["system"], "host-name": "renamed-on-the-cli"}}

    outcome = svc.commit_staged([hit.id], force=True)

    assert svc.sent == [ops(HOST_NAME)]
    assert (outcome.committed, outcome.conflicts) == ((hit.id,), [])
    assert pending_ids() == []


def renamed(name):
    return {**LIVE, "system": {**LIVE["system"], "host-name": name}}


def test_force_with_the_report_that_was_shown_commits_over_those_collisions(stored):
    svc = service([reply()])
    hit = stage(svc, HOST_NAME)
    svc.live = renamed("renamed-on-the-cli")
    shown = svc.commit_staged([hit.id])
    assert shown.conflicts and len(shown.report) == 32 and svc.sent == []

    again = svc.commit_staged([hit.id])
    assert again.report == shown.report  # the same router and changes: the same report

    outcome = svc.commit_staged([hit.id], force=True, seen=shown.report)

    assert svc.sent == [ops(HOST_NAME)] and outcome.committed == (hit.id,)


def test_force_with_a_report_the_router_has_moved_on_from_reports_afresh_and_commits_nothing(stored):
    svc = service([reply()])
    hit = stage(svc, HOST_NAME)
    svc.live = renamed("renamed-on-the-cli")
    shown = svc.commit_staged([hit.id])
    svc.live = {**renamed("renamed-on-the-cli"), "interfaces": {"dummy": {"dum0": {}, "dum7": {}}}}  # anything, anywhere

    outcome = svc.commit_staged([hit.id], force=True, seen=shown.report)

    assert svc.sent == [] and pending_ids() == [hit.id]
    assert outcome.conflicts == shown.conflicts and outcome.report != shown.report
    assert svc.commit_staged([hit.id], force=True, seen=outcome.report).committed == (hit.id,)


def test_force_with_a_report_made_for_other_changes_reports_afresh(stored):
    svc = service([reply()])
    hit = stage(svc, HOST_NAME)
    svc.live = renamed("renamed-on-the-cli")
    shown = svc.commit_staged([hit.id])
    later = stage(svc, DOMAIN)

    outcome = svc.commit_staged([hit.id, later.id], force=True, seen=shown.report)

    assert svc.sent == [] and outcome.conflicts and outcome.report != shown.report
    assert svc.commit_staged([hit.id], force=True, seen="0" * 32).report == shown.report
    assert svc.commit_staged([hit.id], force=True, seen="").conflicts  # an empty report is a report, not none


def test_a_change_to_a_value_the_router_got_meanwhile_is_no_collision(stored):
    svc = service([reply()])
    change = stage(svc, HOST_NAME, DOMAIN)
    svc.live = {**LIVE, "system": {**LIVE["system"], "host-name": "edge"}}

    outcome = svc.commit_staged([change.id])

    assert outcome.conflicts == [] and outcome.committed == (change.id,)
    assert svc.sent == [ops(DOMAIN)]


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
        (lambda change: dataclasses.replace(change, operations=(dataclasses.replace(
            change.operations[0], path=("system", "host-name", "lab"), observed={"node": ["other"]}),)), "damaged"),
    ],
    ids=["does-not-open", "other-release", "unknown-path", "observation-of-another-operation",
         "observation-of-another-operation-on-a-value-already-there"],
)
def test_a_change_that_cannot_be_committed_stops_the_whole_commit_and_says_which_and_why(stored, damage, said, caplog):
    svc = service([reply()])
    good, bad = stage(svc, DOMAIN), stage(svc, ("set", "service", "snmp", "community", "s3cret", "authorization", "ro"))
    candidate_state._candidates[ROUTER] = [good, damage(bad)]

    with caplog.at_level(logging.DEBUG):
        outcome = svc.commit_staged([good.id, bad.id])

    assert said in outcome.refused and "s3cret" not in outcome.refused
    assert outcome.change == bad.id
    assert "s3cret" not in caplog.text and "no-such-node" not in caplog.text
    if said == "damaged":
        assert bad.id in caplog.text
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
    assert (outcome.sent, outcome.unknown) == ((change.id,), True)  # it may still be landing


# ---------------------------------------------------------------------------
# All or nothing: what a rejected commit applied is taken back
# ---------------------------------------------------------------------------

LANDED = {**LIVE, "interfaces": {"dummy": {"dum0": {}, "dum5": {"description": "x"}}}}


def router(svc, *answers):
    """A router that holds a config: each answer is (what it holds after the request, its reply).

    ``None`` for the config applies the request's operations, as a commit that works does.
    """
    queue = list(answers)

    def configure(op_path=None):
        svc.sent.append(op_path)
        holds, answer = queue.pop(0)
        svc.live = tree.apply_operations(svc.live, kinds.kinds_for("1.5"), op_path) if holds is None else holds
        if isinstance(answer, Exception):
            raise answer
        return answer

    svc.device.configure_multiple_op = configure
    return svc


def recorded_inside_a_write(svc, monkeypatch):
    """For each time the service records what it produced: whether a write was running, as another thread sees it."""
    seen = []
    record = svc._record_managed_config

    def watched(instance_id):
        def banner():
            seen.append(not device_keys.undisturbed(device_keys.read_mark(instance_id)))

        reader = threading.Thread(target=banner)
        reader.start()
        reader.join(10)
        return record(instance_id)

    monkeypatch.setattr(svc, "_record_managed_config", watched)
    return seen


def test_what_a_rejected_commit_applied_is_taken_back(stored, monkeypatch):
    svc = service()
    change = stage(svc, DUMMY, HOST_NAME)
    router(svc, (LANDED, reply(REJECTED)), (None, reply()))
    in_a_write = recorded_inside_a_write(svc, monkeypatch)
    config_state.set_saved_config("inst-stage", LIVE)  # with a baseline the failed commit is noted as partly applied
    emitted = []
    monkeypatch.setattr(vyos_service.event_manager, "emit", lambda *args: emitted.append((args[1], len(svc.sent))))

    outcome = svc.commit_staged([change.id])

    assert svc.sent[1] == ops(("delete", "interfaces", "dummy", "dum5"))
    assert svc.live == LIVE
    assert (outcome.reverted, outcome.left, outcome.committed) == (True, [], ())
    assert outcome.response.status == 400
    assert outcome.response.error == vyos_service.REVERTED_COMMIT_NOTICE + "\n" + REJECTED
    assert pending_ids() == [change.id]
    # The banner's record is the router as it is again; and it is told to look.
    assert config_state._managed_config_snapshots[ROUTER] == LIVE
    assert emitted[-1] == (vyos_service.EVENT_CONFIG_DIFF, 2)  # once more after the undo
    # The commit, the undo and the record are one write: a banner read in between is not reconciled (#1710).
    assert in_a_write and all(in_a_write)

    # Nothing of it is left, so the same commit can be tried again without a collision.
    router(svc, (None, reply()))
    assert svc.commit_staged([change.id]).committed == (change.id,)


def test_a_first_value_the_commit_removed_is_put_back_first(stored):
    live = {**LIVE, "system": {"host-name": "lab", "name-server": ["192.0.2.1", "192.0.2.2", "192.0.2.3"]}}
    svc = service(live=live)
    change = stage(svc, ("delete", "system", "name-server", "192.0.2.1"), DUMMY)
    landed = {**live, "system": {"host-name": "lab", "name-server": ["192.0.2.2", "192.0.2.3"]}}
    router(svc, (landed, reply(REJECTED)), (None, reply()))
    # The router adds a value at the end, as this fake one does.
    assert tree.apply_operations(landed, kinds.kinds_for("1.5"), ops(("set", "system", "name-server", "192.0.2.1")))[
        "system"]["name-server"] == ["192.0.2.2", "192.0.2.3", "192.0.2.1"]

    outcome = svc.commit_staged([change.id])

    assert svc.live["system"]["name-server"] == ["192.0.2.1", "192.0.2.2", "192.0.2.3"]
    assert (outcome.reverted, outcome.left) == (True, [])


@pytest.mark.parametrize("lost", [requests.exceptions.ReadTimeout("slow"), requests.exceptions.ConnectionError("gone")], ids=["504", "502"])
def test_a_take_back_whose_answer_is_lost_claims_nothing(stored, monkeypatch, lost):
    svc = service()
    change = stage(svc, DUMMY, HOST_NAME)
    router(svc, (LANDED, reply(REJECTED)), (LANDED, lost))
    config_state.set_saved_config("inst-stage", LIVE)
    reads, emitted = [], []
    show = svc.device.show
    svc.device.show = lambda path=None: (reads.append(len(svc.sent)), show(path))[1]
    monkeypatch.setattr(vyos_service.event_manager, "emit", lambda *args: emitted.append((args[1], len(svc.sent))))

    outcome = svc.commit_staged([change.id])

    assert emitted[-1] == (vyos_service.EVENT_CONFIG_DIFF, 2)

    assert (outcome.reverted, outcome.left, outcome.unknown) == (False, [], True)
    assert outcome.response.error == vyos_service.TAKE_BACK_UNANSWERED_NOTICE + "\n" + REJECTED
    assert ROUTER not in config_state._managed_config_snapshots  # whatever lands shows as unsaved
    assert 2 not in reads  # not read while it may still be landing
    assert pending_ids() == [change.id]


def test_taking_back_a_rejected_commit_is_no_history_entry_of_its_own(stored, monkeypatch):
    svc = service()
    change = stage(svc, DUMMY, HOST_NAME)
    router(svc, (LANDED, reply(REJECTED)), (None, reply()))
    noted = []
    monkeypatch.setattr(config_commits, "record", lambda **entry: noted.append(entry))

    outcome = svc.commit_staged([change.id])  # no ``note``: the caller's entry is not this test's

    assert outcome.reverted is True and len(svc.sent) == 2  # the commit, then what took it back
    assert noted == []


def test_a_rejected_commit_that_applied_nothing_takes_nothing_back(stored):
    svc = service()
    change = stage(svc, DUMMY, HOST_NAME)
    router(svc, (LIVE, reply(REJECTED)))

    outcome = svc.commit_staged([change.id])

    assert len(svc.sent) == 1
    assert (outcome.reverted, outcome.left) == (False, [])
    assert outcome.unknown is False  # read afterwards: nothing of it is on the router
    assert outcome.response.error == REJECTED


def test_a_rejection_with_no_text_of_its_own_says_only_what_became_of_it(stored):
    svc = service()
    change = stage(svc, DUMMY, HOST_NAME)
    no_text = ApiResponse(status=400, request={}, result={}, error="")
    router(svc, (LANDED, no_text), (None, reply()))
    config_state.set_saved_config("inst-stage", LIVE)

    outcome = svc.commit_staged([change.id])

    assert outcome.response.status == 400
    assert outcome.response.error == vyos_service.REVERTED_COMMIT_NOTICE


def test_a_leaf_the_router_turned_into_the_one_next_to_it_is_put_back_too(stored):
    user = ("system", "login", "user", "ops", "authentication")
    live = {**LIVE, "system": {**LIVE["system"], "login": {"user": {"ops": {
        "authentication": {"encrypted-password": "$6$old", "plaintext-password": ""}, "full-name": "Ops"}}}}}
    svc = service(live=live)
    change = stage(svc, ("set", *user, "plaintext-password", "new"), DUMMY)
    # The router hashed the new password into the leaf beside it, and someone renamed the user meanwhile.
    landed = {**live, "system": {**live["system"], "login": {"user": {"ops": {
        "authentication": {"encrypted-password": "$6$new", "plaintext-password": ""}, "full-name": "Renamed"}}}}}
    router(svc, (landed, reply(REJECTED)), (None, reply()))

    outcome = svc.commit_staged([change.id])

    assert svc.sent[1] == ops(("delete", *user, "encrypted-password", "$6$new"), ("set", *user, "encrypted-password", "$6$old"))
    assert (outcome.reverted, outcome.left) == (True, [])
    assert svc.live["system"]["login"]["user"]["ops"]["full-name"] == "Renamed"  # not the commit's: left alone


def test_a_commit_wrongly_noted_as_partly_applied_loses_that_notice(stored):
    svc = service()
    change = stage(svc, DUMMY, HOST_NAME)
    router(svc, (LIVE, reply(REJECTED)))
    # The banner's record is behind (someone renamed the router on its CLI): the rename looks like this commit's.
    config_state.set_saved_config("inst-stage", {**LIVE, "system": {**LIVE["system"], "host-name": "old"}})

    outcome = svc.commit_staged([change.id])

    assert outcome.response.error == REJECTED and outcome.reverted is False


def test_a_router_unread_right_after_the_rejection_but_read_for_the_take_back_says_one_thing(stored):
    svc = service()
    change = stage(svc, DUMMY, HOST_NAME)
    router(svc, (LANDED, reply(REJECTED)), (None, reply()))
    show, failed = svc.device.show, []

    def one_failed_read(path=None):
        if svc.sent and not failed:
            failed.append(1)
            raise requests.exceptions.ConnectionError("blip")
        return show(path)

    svc.device.show = one_failed_read

    outcome = svc.commit_staged([change.id])

    assert outcome.reverted is True
    assert outcome.response.error == vyos_service.REVERTED_COMMIT_NOTICE + "\n" + REJECTED


def test_only_what_the_commit_named_is_taken_back(stored):
    svc = service()
    change = stage(svc, DUMMY, HOST_NAME)
    # Someone on the router's own CLI changed the time zone and made a dummy while the commit ran.
    # (and the router holds a node the reference tree does not know)
    meanwhile = {"interfaces": {"dummy": {**LANDED["interfaces"]["dummy"], "dum8": {}}}, "system": {**LIVE["system"], "time-zone": "UTC"},
                 "not-in-the-tree": {"x": "1"}}
    router(svc, (meanwhile, reply(REJECTED)), (None, reply()))

    outcome = svc.commit_staged([change.id])

    assert svc.sent[1] == ops(("delete", "interfaces", "dummy", "dum5"))
    assert svc.live["system"]["time-zone"] == "UTC" and "dum8" in svc.live["interfaces"]["dummy"]
    assert svc.live["not-in-the-tree"] == {"x": "1"}
    assert outcome.reverted is True


def test_an_object_inside_an_object_is_taken_back_without_its_neighbours(stored):
    live = {**LIVE, "interfaces": {"ethernet": {"eth0": {"vif": {"5": {}}}}}}
    svc = service(live=live)
    change = stage(svc, ("set", "interfaces", "ethernet", "eth0", "vif", "10"), HOST_NAME)
    # The commit's vif landed; someone made another one meanwhile.
    landed = {**LIVE, "interfaces": {"ethernet": {"eth0": {"vif": {"5": {}, "10": {}, "20": {}}}}}}
    router(svc, (landed, reply(REJECTED)), (None, reply()))

    outcome = svc.commit_staged([change.id])

    assert svc.sent[1] == ops(("delete", "interfaces", "ethernet", "eth0", "vif", "10"))
    assert sorted(svc.live["interfaces"]["ethernet"]["eth0"]["vif"]) == ["20", "5"] and outcome.reverted is True


def test_a_node_of_an_object_is_taken_back_without_the_leaves_beside_it(stored):
    live = {**LIVE, "interfaces": {"ethernet": {"eth0": {"description": "a"}}}}
    svc = service(live=live)
    change = stage(svc, ("set", "interfaces", "ethernet", "eth0", "ip"), HOST_NAME)
    landed = {**LIVE, "interfaces": {"ethernet": {"eth0": {"description": "theirs", "ip": {}}}}}
    router(svc, (landed, reply(REJECTED)), (None, reply()))

    outcome = svc.commit_staged([change.id])

    assert svc.sent[1] == ops(("delete", "interfaces", "ethernet", "eth0", "ip"))
    assert svc.live["interfaces"]["ethernet"]["eth0"] == {"description": "theirs"} and outcome.reverted is True


def test_a_leaf_of_an_object_is_taken_back_without_the_objects_inside_it(stored):
    live = {**LIVE, "interfaces": {"ethernet": {"eth0": {"description": "a", "vif": {"5": {}}}}}}
    svc = service(live=live)
    change = stage(svc, ("set", "interfaces", "ethernet", "eth0", "description", "b"), HOST_NAME)
    # The description landed; someone made a vif, changed one and set the MTU meanwhile.
    landed = {**LIVE, "interfaces": {"ethernet": {"eth0": {
        "description": "b", "mtu": "9000", "vif": {"5": {"description": "theirs"}, "20": {}}}}}}
    router(svc, (landed, reply(REJECTED)), (None, reply()))

    outcome = svc.commit_staged([change.id])

    eth0 = svc.live["interfaces"]["ethernet"]["eth0"]
    assert eth0["vif"] == {"5": {"description": "theirs"}, "20": {}}
    # The leaves beside the commit's own are put back with it: the router may have written them.
    assert (eth0["description"], "mtu" in eth0, outcome.reverted) == ("a", False, True)


def test_nodes_that_appeared_or_went_beside_the_commits_leaf_are_left_alone(stored):
    live = {**LIVE, "interfaces": {"ethernet": {"eth0": {"description": "a", "vrrp": {}, "vif-s": {"7": {}}}}}}
    svc = service(live=live)
    change = stage(svc, ("set", "interfaces", "ethernet", "eth0", "description", "b"), HOST_NAME)
    # Meanwhile someone made the first vif and an ip node, and removed a node and the only vif-s.
    theirs = {"vif": {"20": {}}, "ip": {"arp-cache-timeout": "30"}}
    landed = {**LIVE, "interfaces": {"ethernet": {"eth0": {"description": "b", **theirs}}}}
    router(svc, (landed, reply(REJECTED)), (None, reply()))

    outcome = svc.commit_staged([change.id])

    assert svc.sent[1] == ops(("delete", "interfaces", "ethernet", "eth0", "description", "b"),
                              ("set", "interfaces", "ethernet", "eth0", "description", "a"))
    assert svc.live["interfaces"]["ethernet"]["eth0"] == {"description": "a", **theirs} and outcome.reverted is True


def test_a_leaf_beside_the_commits_that_the_take_back_did_not_restore_is_named(stored):
    user = ("system", "login", "user", "ops", "authentication")
    live = {**LIVE, "system": {**LIVE["system"], "login": {"user": {"ops": {
        "authentication": {"encrypted-password": "$6$old", "plaintext-password": ""}}}}}}
    svc = service(live=live)
    change = stage(svc, ("set", *user, "plaintext-password", "new"), DUMMY)
    landed = {**live, "system": {**LIVE["system"], "login": {"user": {"ops": {
        "authentication": {"encrypted-password": "$6$new", "plaintext-password": ""}}}}}}
    router(svc, (landed, reply(REJECTED)), (landed, reply("HTTP Error 400: no\n")))

    outcome = svc.commit_staged([change.id])

    assert outcome.reverted is False
    assert outcome.left == ops(("delete", *user, "encrypted-password", "$6$new"), ("set", *user, "encrypted-password", "$6$old"))
    assert outcome.response.error.startswith(vyos_service.NOT_REVERTED_COMMIT_NOTICE)


def test_a_changed_leaf_a_removed_value_and_a_deleted_object_are_put_back(stored):
    live = {"system": {"host-name": "lab", "name-server": ["192.0.2.1", "192.0.2.2"]},
            "interfaces": {"dummy": {"dum0": {"description": "keep", "disable": {}}}}}
    svc = service(live=live)
    change = stage(svc, HOST_NAME, ("delete", "system", "name-server", "192.0.2.2"),
                   ("delete", "interfaces", "dummy", "dum0"), DOMAIN)
    landed = {"system": {"host-name": "edge", "name-server": "192.0.2.1"}}
    router(svc, (landed, reply(REJECTED)), (None, reply()))

    outcome = svc.commit_staged([change.id])

    assert sorted(map(str, svc.sent[1])) == sorted(map(str, ops(
        ("delete", "system", "host-name", "edge"), ("set", "system", "host-name", "lab"), ("set", "system", "name-server", "192.0.2.2"),
        ("set", "interfaces", "dummy", "dum0", "description", "keep"), ("set", "interfaces", "dummy", "dum0", "disable"),
    )))
    assert outcome.reverted is True
    assert svc.live["interfaces"] == live["interfaces"] and svc.live["system"]["host-name"] == "lab"


@pytest.mark.parametrize(
    "undo",
    [(LANDED, reply("HTTP Error 400: no\n\nCommit failed\n")), (LANDED, reply()),
     ({**LANDED, "interfaces": {"dummy": {"dum0": {}, "dum5": {}}}}, reply("HTTP Error 400: half\n"))],
    ids=["rejected", "accepted-without-effect", "half-done"],
)
def test_what_could_not_be_taken_back_is_named_and_stays_in_the_banner(stored, undo):
    svc = service()
    change = stage(svc, DUMMY, HOST_NAME)
    router(svc, (LANDED, reply(REJECTED)), undo)
    config_state.set_saved_config("inst-stage", LIVE)

    outcome = svc.commit_staged([change.id])

    assert (outcome.reverted, outcome.unknown) == (False, False)  # what stayed is known, and named
    assert outcome.left == ops(("delete", "interfaces", "dummy", "dum5"))
    assert outcome.response.error == vyos_service.NOT_REVERTED_COMMIT_NOTICE + "\n" + REJECTED
    assert config_state._managed_config_snapshots[ROUTER] == svc.live
    assert pending_ids() == [change.id]


@pytest.mark.parametrize("status, answer", [(504, requests.exceptions.ReadTimeout("slow")), (502, requests.exceptions.ConnectionError("gone"))])
def test_nothing_is_taken_back_after_a_lost_answer(stored, status, answer):
    svc = service()
    change = stage(svc, DUMMY, HOST_NAME)
    router(svc, (LANDED, answer))  # it landed, or may still be landing

    outcome = svc.commit_staged([change.id])

    assert outcome.response.status == status and len(svc.sent) == 1
    assert (outcome.reverted, outcome.left, outcome.unknown) == (False, [], True) and svc.live == LANDED


def test_a_router_that_cannot_be_read_after_the_rejection_is_left_alone(stored, caplog):
    svc = service()
    change = stage(svc, ("set", "service", "snmp", "community", "s3cret", "authorization", "ro"), HOST_NAME)
    router(svc, (LANDED, reply(REJECTED)))
    show = svc.device.show

    def unreadable_after_the_commit(path=None):
        if svc.sent:
            raise requests.exceptions.ConnectionError("down s3cret")
        return show(path)

    svc.device.show = unreadable_after_the_commit

    outcome = svc.commit_staged([change.id])

    assert len(svc.sent) == 1 and (outcome.reverted, outcome.left) == (False, [])
    assert outcome.response.error == vyos_service.UNREAD_COMMIT_NOTICE + "\n" + REJECTED
    assert "take back" in caplog.text and "s3cret" not in caplog.text.split("take back")[1]


@pytest.mark.parametrize("fails_at", [3, 4], ids=["before-the-undo", "after-the-undo"])
def test_a_take_back_that_cannot_read_the_router_leaves_all_of_it_for_the_banner(stored, monkeypatch, fails_at):
    svc = service()
    change = stage(svc, DUMMY, HOST_NAME)
    router(svc, (LANDED, reply(REJECTED)), (None, reply()))
    config_state.set_saved_config("inst-stage", LIVE)
    show, after_the_commit, emitted = svc.device.show, [], []

    def read(path=None):
        # After the commit: 1 is for the secrets its error may quote, 2 the failed commit's own note,
        # 3 and 4 are the take-back's.
        if svc.sent:
            after_the_commit.append(1)
            if len(after_the_commit) == fails_at:
                raise requests.exceptions.ConnectionError("down")
        return show(path)

    svc.device.show = read
    monkeypatch.setattr(vyos_service.event_manager, "emit", lambda *args: emitted.append((args[1], len(after_the_commit))))

    outcome = svc.commit_staged([change.id])

    assert (outcome.reverted, outcome.left, outcome.unknown) == (False, [], True)
    assert outcome.response.error == vyos_service.UNREAD_COMMIT_NOTICE + "\n" + REJECTED
    assert ROUTER not in config_state._managed_config_snapshots
    assert emitted[-1] == (vyos_service.EVENT_CONFIG_DIFF, fails_at)
    assert pending_ids() == [change.id]


def test_a_commit_with_a_rollback_timer_that_is_rejected_is_taken_back_with_a_plain_commit(stored, monkeypatch):
    svc = service()
    change = stage(svc, DUMMY, HOST_NAME)
    svc.config.commit_confirm_enabled = True
    router(svc, (None, reply()))

    def with_confirm(sent, instance_id):
        svc.live = LANDED
        rejected = reply(REJECTED)
        svc._note_failed_commit(instance_id, sent.get_operations(), rejected, commit_confirm=True)
        return rejected

    def plain(endpoint, data, patient=False):
        # Undoing takes the router as long as the commit did, so its answer is waited for as long.
        assert (endpoint, patient) == ("configure", True)
        return svc.device.configure_multiple_op(op_path=data)

    monkeypatch.setattr(svc, "execute_batch_with_confirm", with_confirm)
    monkeypatch.setattr(svc, "_post_api", plain)

    outcome = svc.commit_staged([change.id])

    assert svc.sent == [ops(("delete", "interfaces", "dummy", "dum5"))]
    assert outcome.reverted is True and svc.live == LIVE
    assert commit_confirm_state.blocking("inst-stage") is None
    assert (outcome.unknown, outcome.confirm_until) == (False, None)  # a rejected commit arms no timer


# ---------------------------------------------------------------------------
# The operations between two configs
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "current, wanted, expected",
    [
        ({"a": "1"}, {"a": "1"}, []),
        ({"a": "1"}, {"a": "2"}, [("delete", "a", "1"), ("set", "a", "2")]),
        ({"a": "1", "b": {"c": "2"}}, {"a": "1"}, [("delete", "b")]),
        ({}, {"b": {"c": "2", "d": {}, "e": ["x", "y"], "f": {"t": {}}}},
         [("set", "b", "c", "2"), ("set", "b", "d"), ("set", "b", "e", "x"), ("set", "b", "e", "y"), ("set", "b", "f", "t")]),
        ({"m": ["a", "b"]}, {"m": ["b", "c"]}, [("delete", "m", "a"), ("delete", "m", "b"), ("set", "m", "b"), ("set", "m", "c")]),
        ({"m": ["b"]}, {"m": ["a", "b"]}, [("delete", "m", "b"), ("set", "m", "a"), ("set", "m", "b")]),
        ({"m": ["a", "b", "c"]}, {"m": ["a", "c"]}, [("delete", "m", "b"), ("delete", "m", "c"), ("set", "m", "c")]),
        ({"m": ["a", "b"]}, {"m": ["a", "b", "c"]}, [("set", "m", "c")]),
        ({"m": ["a", "b"]}, {"m": ["a", "b"]}, []),
        ({"m": "a"}, {"m": ["a", "b"]}, [("set", "m", "b")]),
        ({"m": ["a", "b"]}, {"m": "a"}, [("delete", "m", "b")]),
        ({"m": ["a"]}, {"m": "a"}, []),
        ({"n": {"x": {"k": "1"}}}, {"n": {"x": {"k": "2"}, "y": {}}},
         [("delete", "n", "x", "k", "1"), ("set", "n", "x", "k", "2"), ("set", "n", "y")]),
        ({"n": "leaf"}, {"n": {"k": "1"}}, [("delete", "n"), ("set", "n", "k", "1")]),
        ({"n": {"k": "1"}}, {"n": "leaf"}, [("delete", "n"), ("set", "n", "leaf")]),
        ({"gone": {}, "kept": {"gone": "1", "new": "0"}}, {"kept": {"new": "1"}},
         [("delete", "gone"), ("delete", "kept", "gone"), ("delete", "kept", "new", "0"), ("set", "kept", "new", "1")]),
        ({"a": 1}, {"a": "1"}, []),
    ],
)
def test_the_operations_between_two_configs(current, wanted, expected):
    assert restore.operations_between(current, wanted) == ops(*expected)


def test_the_operations_between_two_configs_make_one_the_other():
    known = kinds.kinds_for("1.5")
    wanted = {"system": {"host-name": "lab", "name-server": ["192.0.2.1", "192.0.2.2"]},
              "interfaces": {"dummy": {"dum0": {"description": "keep", "disable": {}}, "dum1": {}}}}
    current = {"system": {"host-name": "edge", "name-server": "192.0.2.9", "domain-name": "x.example"},
               "interfaces": {"dummy": {"dum0": {"mtu": "1400"}, "dum7": {"address": ["192.0.2.7/32"]}}}}

    assert tree.apply_operations(current, known, restore.operations_between(current, wanted)) == wanted


def test_touching_keeps_the_operations_at_above_or_below_a_node():
    operations = ops(("delete", "a", "b"), ("set", "a", "b", "c", "d"), ("set", "a", "x"), ("delete", "a"), ("set", "z", "1"))

    assert restore.touching(operations, [["a", "b", "c"]]) == ops(("delete", "a", "b"), ("set", "a", "b", "c", "d"), ("delete", "a"))
    assert restore.touching(operations, []) == []
    assert restore.touching(operations, [["z"], ["a", "x"]]) == ops(("set", "a", "x"), ("delete", "a"), ("set", "z", "1"))


# ---------------------------------------------------------------------------
# The endpoint
# ---------------------------------------------------------------------------


@pytest.fixture
def api(monkeypatch, stored):
    svc = service([reply()])
    refused, checked = set(), []

    async def write(request, feature):
        checked.append(feature.value)
        if feature.value in refused or ("write" in refused and feature == pending.FeatureGroup.CONFIGURATION):
            raise HTTPException(status_code=403, detail=f"no write on {feature.value}")

    async def any_write(request):
        if "any" in refused:
            raise HTTPException(status_code=403, detail="no write at all")

    async def read(request, feature):
        if "read" in refused:
            raise HTTPException(status_code=403, detail="no read")

    noted = []
    monkeypatch.setattr(pending.config_commits, "record", lambda **entry: noted.append(entry))
    monkeypatch.setattr(pending, "require_read_permission", read)
    monkeypatch.setattr(pending, "require_write_permission", write)
    monkeypatch.setattr(pending, "require_any_write_permission", any_write)
    monkeypatch.setattr(pending, "get_live_vyos_service", lambda request: (pending.require_session_instance(request), svc)[1])

    app = FastAPI()

    @app.middleware("http")
    async def session(request: Request, call_next):
        who = request.headers.get("x-test-user", "alice")
        request.state.user = {"id": f"u-{who}", "name": who.title()}
        request.state.org = {"id": "org-2" if who == "carol" else "org-1"}
        request.state.auth_method = "session"
        request.state.instance = {"id": "inst-stage", "host": HOST, "api_key": "k", "vyos_version": "1.5"}
        return await call_next(request)

    app.include_router(pending.router)
    return SimpleNamespace(http=TestClient(app), svc=svc, refused=refused, checked=checked, noted=noted)


def commit(api, body=None, user="alice"):
    kwargs = {"json": body} if body is not None else {}
    return api.http.post("/vyos/config/pending/commit", headers={"x-test-user": user}, **kwargs)


def test_commit_with_no_body_commits_everyones_changes(api):
    stage(api.svc, HOST_NAME)
    stage(api.svc, DOMAIN, user="u-bob", name="Bob")

    answer = commit(api)

    assert (answer.status_code, answer.json()) == (200, {"success": True, "committed": 2, "error": None, "change_id": None, "reverted": False, "left_on_router": [], "conflicts": [], "conflicts_token": None})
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


def test_a_user_who_can_no_longer_write_anything_commits_nothing_of_their_own(api):
    stage(api.svc, HOST_NAME)
    api.refused.add("any")

    assert commit(api, {"scope": "mine"}).status_code == 403
    assert api.svc.sent == [] and len(pending_ids()) == 1

    assert commit(api, {"scope": "all"}).json()["success"] is True  # that one is the configuration check


def test_ones_own_changes_need_the_writes_they_were_staged_under_again(api):
    first = stage(api.svc, HOST_NAME, groups=["SYSTEM", "NAT"])
    stage(api.svc, DOMAIN, groups=["SYSTEM"])
    stage(api.svc, DUMMY, user="u-bob", name="Bob", groups=["INTERFACES"])
    assert first.groups == ("NAT", "SYSTEM")

    api.refused.add("NAT")
    refused = commit(api, {"scope": "mine"})

    assert refused.status_code == 403
    assert refused.json()["detail"] == (
        f"Your pending change {first.id} (page system) was staged with write access to Nat, "
        "which you no longer have. Remove that change, then commit."
    )
    assert api.svc.sent == [] and len(pending_ids()) == 3

    api.refused.clear()
    del api.checked[:]
    assert commit(api, {"scope": "mine"}).json()["committed"] == 2
    assert api.checked == ["NAT", "SYSTEM"]  # each once, and not another user's


def test_every_group_of_every_one_of_ones_changes_is_asked_for(api):
    stage(api.svc, HOST_NAME, groups=["SYSTEM"])
    later = stage(api.svc, DOMAIN, groups=["NAT", "SYSTEM", "VPN"])
    api.refused.add("VPN")  # only in the later change, and not its first group

    refused = commit(api, {"scope": "mine"})

    assert refused.status_code == 403 and later.id in refused.json()["detail"] and "Vpn" in refused.json()["detail"]
    assert api.svc.sent == [] and api.checked == ["SYSTEM", "NAT", "VPN"]

    api.refused.clear()
    api.refused.add("NAT")  # nor only a later group of one change
    assert later.id in commit(api, {"scope": "mine"}).json()["detail"]


def test_every_change_a_lost_permission_holds_back_is_named_at_once(api):
    first = stage(api.svc, HOST_NAME, groups=["NAT", "SYSTEM"])
    fine = stage(api.svc, DOMAIN, groups=["SYSTEM"])
    second = stage(api.svc, DUMMY, groups=["NAT"])
    third = stage(api.svc, ("set", "system", "time-zone", "UTC"), groups=["GONE"])
    api.refused.add("NAT")

    detail = commit(api, {"scope": "mine"}).json()["detail"]

    assert detail == (
        f"Your pending change {first.id} (page system) was staged with write access to Nat, which you no longer have. "
        f"Your pending change {second.id} (page system) was staged with write access to Nat, which you no longer have. "
        f"Your pending change {third.id} (page system) was staged with a permission that no longer exists. "
        "Remove those changes, then commit."
    )
    assert fine.id not in detail and api.checked == ["NAT", "SYSTEM"] and api.svc.sent == []


def test_a_change_that_lost_two_permissions_is_named_once(api):
    change = stage(api.svc, HOST_NAME, groups=["NAT", "VPN"])
    api.refused.update({"NAT", "VPN"})

    detail = commit(api, {"scope": "mine"}).json()["detail"]

    assert detail.count(change.id) == 1 and detail.endswith("Remove that change, then commit.")


def test_a_permission_check_that_breaks_is_not_taken_for_a_lost_permission(api, monkeypatch):
    stage(api.svc, HOST_NAME, groups=["SYSTEM"])

    async def broken(request, feature):
        raise ValueError("the database said something odd")

    monkeypatch.setattr(pending, "require_write_permission", broken)

    with pytest.raises(ValueError):
        commit(api, {"scope": "mine"})
    assert api.svc.sent == []


def test_a_check_that_fails_for_another_reason_is_passed_on_as_it_is(api, monkeypatch):
    stage(api.svc, HOST_NAME, groups=["SYSTEM"])

    async def no_instance(request, feature):
        raise HTTPException(status_code=404, detail="No active VyOS instance.")

    monkeypatch.setattr(pending, "require_write_permission", no_instance)

    answer = commit(api, {"scope": "mine"})

    assert (answer.status_code, answer.json()["detail"]) == (404, "No active VyOS instance.")


def test_committing_everyones_changes_does_not_ask_for_each_changes_own_writes(api):
    stage(api.svc, HOST_NAME, groups=["SYSTEM"])
    api.refused.add("SYSTEM")

    assert commit(api, {"scope": "all"}).json()["committed"] == 1
    assert api.checked == ["CONFIGURATION"]


def test_a_change_staged_under_a_permission_that_is_gone_is_not_committed_as_ones_own(api):
    stage(api.svc, HOST_NAME, groups=["NO_SUCH_GROUP"])

    refused = commit(api, {"scope": "mine"})

    assert refused.status_code == 403 and "no longer exists" in refused.json()["detail"]
    assert pending_ids()[0] in refused.json()["detail"]
    assert api.svc.sent == [] and api.checked == []


def test_a_change_with_no_writes_noted_rests_on_writing_anything(api):
    stage(api.svc, HOST_NAME)

    assert commit(api, {"scope": "mine"}).json()["committed"] == 1
    assert api.checked == []


def test_a_refusal_names_the_change_it_is_about(api):
    change = stage(api.svc, HOST_NAME)
    candidate_state._candidates[ROUTER] = [dataclasses.replace(change, operations=None)]

    answer = commit(api).json()

    assert answer["success"] is False and answer["change_id"] == change.id and "encryption key" in answer["error"]


# ---------------------------------------------------------------------------
# Write on anything
# ---------------------------------------------------------------------------


def any_write(monkeypatch, permissions, super_admin=False, scopes=None, user=True, instance=True):
    @contextlib.asynccontextmanager
    async def conn(request):
        yield object()

    async def is_super_admin(conn, user_id):
        return super_admin

    async def get_user_permissions(conn, user_id, instance_id, org_id=None):
        assert (user_id, instance_id, org_id) == ("u-1", "i-1", "org-1")
        return permissions

    monkeypatch.setattr(fastapi_permissions, "request_scoped_conn", conn)
    monkeypatch.setattr(fastapi_permissions, "is_super_admin", is_super_admin)
    monkeypatch.setattr(fastapi_permissions, "get_user_permissions", get_user_permissions)
    state = SimpleNamespace(
        user={"id": "u-1"} if user else None, instance={"id": "i-1"} if instance else None, org={"id": "org-1"},
        auth_method="api_token" if scopes else "session", api_token_scopes=scopes,
    )
    try:
        asyncio.run(fastapi_permissions.require_any_write_permission(SimpleNamespace(state=state)))
    except HTTPException as refused:
        return refused.status_code
    return 200


def test_write_on_anything_is_write_on_at_least_one_feature(monkeypatch):
    group, level = fastapi_permissions.FeatureGroup, fastapi_permissions.PermissionLevel

    assert any_write(monkeypatch, {group.FIREWALL: level.READ, group.NAT: level.WRITE}) == 200
    assert any_write(monkeypatch, {group.FIREWALL: level.READ, group.NAT: level.NONE}) == 403
    assert any_write(monkeypatch, {}) == 403
    assert any_write(monkeypatch, {}, super_admin=True) == 200
    assert any_write(monkeypatch, {}, instance=False) == 404
    assert any_write(monkeypatch, {}, super_admin=True, instance=False) == 200
    assert any_write(monkeypatch, {group.NAT: level.WRITE}, user=False) == 401
    assert any_write(monkeypatch, {group.NAT: level.WRITE}, super_admin=True, scopes=["read"]) == 403


def test_commit_mine_with_nothing_of_ones_own_says_so(api):
    stage(api.svc, HOST_NAME, user="u-bob", name="Bob")

    answer = commit(api, {"scope": "mine"})

    assert answer.json() == {"success": False, "committed": 0, "error": "There is nothing to commit.", "change_id": None, "reverted": False, "left_on_router": [], "conflicts": [], "conflicts_token": None}
    assert api.svc.sent == []


def test_collisions_come_back_with_whose_change_it_is_and_nothing_is_committed(api):
    stage(api.svc, ("set", "service", "snmp", "community", "s3cret", "authorization", "ro"), user="u-carol", name="Carol")
    theirs = stage(api.svc, HOST_NAME, user="u-bob", name="Bob")
    api.svc.live = {**LIVE, "system": {**LIVE["system"], "host-name": "renamed"}, "service": {"snmp": {"community": {"s3cret": {"authorization": "rw"}}}}}
    candidate_state._candidates[ROUTER][0] = dataclasses.replace(
        candidate_state._candidates[ROUTER][0],
        author=dataclasses.replace(candidate_state._candidates[ROUTER][0].author, org_id="org-2"),
    )
    carols = pending_ids()[0]

    answer = commit(api).json()

    assert answer["success"] is False and answer["committed"] == 0 and "changed under" in answer["error"]
    assert answer["conflicts"] == [
        {"change_id": carols, "author": {"name": None, "mine": False, "other_organization": True}, "feature": "system",
         "path": ["service", "snmp", "community", masking.MASK], "reason": "created"},
        {"change_id": theirs.id, "author": {"name": "Bob", "mine": False, "other_organization": False}, "feature": "system",
         "path": ["system", "host-name"], "reason": "changed"},
    ]
    assert api.svc.sent == [] and len(pending_ids()) == 2
    token = answer["conflicts_token"]
    assert len(token) == 32

    # "Commit anyway" names the report it is about: for another report the collisions come back, nothing is sent.
    stale = commit(api, {"force": True, "acknowledged": "0" * 32}).json()
    assert (stale["success"], stale["conflicts"], stale["conflicts_token"]) == (False, answer["conflicts"], token)
    assert api.svc.sent == []

    # Whatever is sent as the report is only ever compared.
    odd = commit(api, {"force": True, "acknowledged": "é" * 32})
    assert (odd.status_code, odd.json()["conflicts_token"]) == (200, token)
    assert commit(api, {"force": True, "acknowledged": "0" * 65}).status_code == 422
    assert api.svc.sent == []

    forced = commit(api, {"force": True, "acknowledged": token}).json()
    assert forced == {"success": True, "committed": 2, "error": None, "change_id": None, "reverted": False, "left_on_router": [], "conflicts": [], "conflicts_token": None}


def test_the_routers_rejection_comes_back_as_the_error(api):
    stage(api.svc, HOST_NAME)
    api.svc.device.configure_multiple_op = lambda op_path=None: reply(REJECTED)

    answer = commit(api).json()

    assert answer["success"] is False and REJECTED in answer["error"] and answer["committed"] == 0
    assert len(pending_ids()) == 1


def test_the_count_is_what_left_the_candidate_not_what_was_asked_for(api, monkeypatch):
    first = stage(api.svc, HOST_NAME)
    stage(api.svc, DOMAIN)
    monkeypatch.setattr(api.svc, "commit_staged", lambda ids, force, seen, note: noted(note, vyos_service.StagedCommit(committed=(first.id,))))

    assert commit(api).json()["committed"] == 1


def test_the_answer_says_what_was_taken_back_and_what_is_left_with_secrets_hidden(api, monkeypatch):
    stage(api.svc, HOST_NAME)
    left = ops(("delete", "service", "snmp", "community", "s3cret"), ("set", "system", "host-name", "lab"))
    rejected = reply(REJECTED)
    monkeypatch.setattr(api.svc, "commit_staged", lambda ids, force, seen, note: noted(note, vyos_service.StagedCommit(response=rejected, left=left)))

    answer = commit(api).json()

    assert (answer["success"], answer["reverted"], answer["committed"]) == (False, False, 0)
    assert answer["left_on_router"] == [
        {"op": "delete", "path": ["service", "snmp", "community", masking.MASK]},
        {"op": "set", "path": ["system", "host-name", "lab"]},
    ]

    monkeypatch.setattr(api.svc, "commit_staged", lambda ids, force, seen, note: noted(note, vyos_service.StagedCommit(response=rejected, reverted=True)))
    answer = commit(api).json()
    assert (answer["success"], answer["reverted"], answer["left_on_router"]) == (False, True, [])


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


# ---------------------------------------------------------------------------
# History
# ---------------------------------------------------------------------------


def test_a_commit_that_went_through_is_noted_with_who_committed_and_what(api):
    stage(api.svc, ("set", "service", "snmp", "community", "s3cret", "authorization", "ro"), user="u-bob", name="Bob")
    mine = stage(api.svc, HOST_NAME)
    bobs = pending_ids()[0]

    assert commit(api).json()["success"] is True

    assert api.noted == [{
        "device_key": ROUTER, "instance_id": "inst-stage",
        "actor_id": "u-alice", "actor_name": "Alice", "actor_org_id": "org-1",
        "scope": "all", "status": "applied",
        "changes": [
            {"id": bobs, "feature": "system", "train": "rolling", "author_id": "u-bob", "author_name": "Bob", "author_org_id": "org-1",
             "operations": [{"op": "set", "path": ["service", "snmp", "community", masking.MASK, masking.MASK, masking.MASK]}]},
            {"id": mine.id, "feature": "system", "train": "rolling", "author_id": "u-alice", "author_name": "Alice", "author_org_id": "org-1",
             "operations": [{"op": "set", "path": list(HOST_NAME[1:])}]},
        ],
        "confirm_until": None,
    }]
    assert "s3cret" not in str(api.noted)


def test_a_commit_that_armed_a_rollback_timer_is_noted_with_when_it_runs_out(api, monkeypatch):
    change = stage(api.svc, HOST_NAME)
    until = datetime(2026, 12, 1, 12, 10, tzinfo=timezone.utc)
    monkeypatch.setattr(api.svc, "commit_staged", lambda ids, force, seen, note: noted(note, vyos_service.StagedCommit(
        response=reply(), committed=(change.id,), router=ROUTER, sent=(change.id,), confirm_until=until, changes=(change,),
    )))

    assert commit(api).json()["success"] is True

    (entry,) = api.noted
    assert (entry["status"], entry["confirm_until"]) == ("applied", until)


def test_commit_mine_notes_only_the_changes_that_went(api):
    stage(api.svc, HOST_NAME, user="u-bob", name="Bob")
    mine = stage(api.svc, DOMAIN)

    assert commit(api, {"scope": "mine"}).json()["success"] is True

    (entry,) = api.noted
    assert (entry["scope"], [change["id"] for change in entry["changes"]]) == ("mine", [mine.id])


def test_a_commit_that_never_reached_the_router_is_not_history(api):
    assert commit(api).json()["success"] is False  # nothing to commit
    stage(api.svc, HOST_NAME)
    api.svc.live = {**LIVE, "system": {**LIVE["system"], "host-name": "renamed"}}
    assert commit(api).json()["conflicts"]  # stopped by a collision

    assert api.noted == [] and api.svc.sent == []


@pytest.mark.parametrize("outcome, status", [
    (dict(reverted=True), "reverted"),
    (dict(left=[{"op": "delete", "path": ["system", "host-name"]}]), "partial"),
    (dict(), "failed"),
    (dict(unknown=True), "unknown"),
    # What is known comes first: taken back, or named as left, whatever else could not be told.
    (dict(reverted=True, unknown=True), "reverted"),
    (dict(left=[{"op": "delete", "path": ["system", "host-name"]}], unknown=True), "partial"),
])
def test_a_commit_the_router_rejected_is_noted_with_how_it_ended(api, monkeypatch, outcome, status):
    first = stage(api.svc, HOST_NAME)
    second = stage(api.svc, DOMAIN, user="u-bob", name="Bob")
    rejected = ApiResponse(status=400, request={}, result={}, error="no")
    third = stage(api.svc, ("set", "system", "name-server", "192.0.2.1"))
    monkeypatch.setattr(api.svc, "commit_staged", lambda ids, force, seen, note: noted(note, vyos_service.StagedCommit(
        response=rejected, router=ROUTER, sent=(first.id, second.id), changes=(first, second), **outcome,  # the third was withdrawn meanwhile
    )))

    assert commit(api).json()["success"] is False

    (entry,) = api.noted
    assert (entry["status"], entry["device_key"]) == (status, ROUTER)
    assert [change["id"] for change in entry["changes"]] == [first.id, second.id]  # what was sent, no more
    assert third.id in pending_ids()


def test_a_commit_is_noted_for_the_router_it_was_sent_to_whatever_the_row_names_afterwards(api, monkeypatch):
    change = stage(api.svc, HOST_NAME)
    rejected = ApiResponse(status=400, request={}, result={}, error="no")

    def commit_staged(ids, force, seen, note):
        pending.device_keys.note("inst-stage", "elsewhere.lab", 443, "org-1")  # the row was pointed elsewhere meanwhile
        return noted(note, vyos_service.StagedCommit(response=rejected, router=ROUTER, sent=tuple(ids), changes=(change,)))

    monkeypatch.setattr(api.svc, "commit_staged", commit_staged)

    assert commit(api).json()["success"] is False

    assert pending.device_keys.key_for("inst-stage") != ROUTER
    (entry,) = api.noted
    assert (entry["device_key"], entry["status"], [c["id"] for c in entry["changes"]]) == (ROUTER, "failed", [change.id])


@pytest.mark.parametrize("status", [401, 403])
def test_a_commit_the_router_refused_before_running_anything_is_not_history(api, status):
    stage(api.svc, HOST_NAME)
    api.svc.device.configure_multiple_op = lambda op_path=None: ApiResponse(
        status=status, request={}, result={}, error=f"HTTP Error {status}: no",
    )

    assert commit(api).json()["success"] is False

    assert api.noted == []


def test_a_commit_confirm_refused_before_its_timer_is_armed_is_not_history(api, monkeypatch):
    posted = []
    monkeypatch.setattr(vyos_service._requests, "post", lambda *args, **kwargs: posted.append(args) or 1 / 0)
    stage(api.svc, HOST_NAME)
    api.svc.config.commit_confirm_enabled = True
    answers = iter([None, ApiResponse(status=401, request={}, result={}, error="HTTP Error 401: no")])
    read = api.svc.device.show

    def show(path=None):
        refused = next(answers, None)  # the commit's own read goes through; the read before arming is refused
        return refused or read(path=path)

    api.svc.device.show = show

    assert commit(api).json()["success"] is False

    assert api.noted == [] and api.svc.sent == [] and posted == []


def test_a_commit_whose_request_never_left_is_not_history(api):
    stage(api.svc, HOST_NAME)

    api.svc.device.show = lambda path=None: ApiResponse(status=401, request={}, result={}, error="HTTP Error 401: no")
    assert commit(api).json()["success"] is False  # the router could not be read

    def unreachable(path=None):
        raise requests.exceptions.ConnectionError("down")

    api.svc.device.show = unreachable
    assert commit(api).json()["success"] is False

    assert api.noted == [] and api.svc.sent == []


def test_the_service_says_which_router_and_which_changes_a_commit_was_sent_for(stored):
    svc = service([reply(), reply("HTTP Error 400: no"), reply(), reply()])
    first = stage(svc, HOST_NAME)
    done = svc.commit_staged([first.id])
    assert (done.router, done.sent, done.committed) == (ROUTER, (first.id,), (first.id,))

    second = stage(svc, DOMAIN)
    rejected = svc.commit_staged([second.id, "withdrawn-meanwhile"])
    assert (rejected.response.status, rejected.router, rejected.sent) == (400, ROUTER, (second.id,))

    def never_sent(op_path=None):
        raise requests.exceptions.ConnectTimeout("no route")

    svc.device.configure_multiple_op = never_sent
    unsent = svc.commit_staged([second.id])
    assert (unsent.response.status, unsent.sent, unsent.unknown) == (503, (), False)  # nothing went: nothing to know
    for refused in (401, 403):
        svc.device.configure_multiple_op = lambda op_path=None, status=refused: ApiResponse(
            status=status, request={}, result={}, error=f"HTTP Error {status}: no",
        )
        device_keys.verified("inst-stage")  # a 401 un-verifies the row
        assert svc.commit_staged([second.id]).sent == ()
    device_keys.verified("inst-stage")

    svc.live = {**LIVE, "system": {**LIVE["system"], "domain-name": DOMAIN[-1]}}
    held = svc.commit_staged([second.id])  # the router already holds it: nothing sent, the change is committed
    assert (held.response, held.router, held.sent, held.committed) == (None, ROUTER, (), (second.id,))


def test_changes_the_router_already_held_are_noted_as_applied(api, monkeypatch):
    first = stage(api.svc, HOST_NAME)
    stage(api.svc, DOMAIN)
    monkeypatch.setattr(api.svc, "commit_staged", lambda ids, force, seen, note: noted(note, vyos_service.StagedCommit(committed=(first.id,), router=ROUTER, changes=(first,))))

    assert commit(api).json() == {**commit_answer(), "success": True, "committed": 1}

    (entry,) = api.noted
    assert (entry["status"], [change["id"] for change in entry["changes"]]) == ("applied", [first.id])


def test_the_entry_holds_a_change_as_the_commit_read_it_not_as_the_route_did(api, monkeypatch):
    # A later save of its author cut the change down between the route's read and the commit's lock.
    first = stage(api.svc, HOST_NAME, DOMAIN)
    cut = dataclasses.replace(first, operations=first.operations[1:])
    monkeypatch.setattr(api.svc, "commit_staged", lambda ids, force, seen, note: noted(note, vyos_service.StagedCommit(
        response=reply(), committed=(first.id,), router=ROUTER, sent=(first.id,), changes=(cut,),
    )))

    assert commit(api).json()["success"] is True

    (entry,) = api.noted
    assert [change["operations"] for change in entry["changes"]] == [[{"op": "set", "path": list(DOMAIN[1:])}]]


def noted(note, outcome):
    """What the service does with a commit's outcome: notes it, then returns it."""
    note(outcome)
    return outcome


def commit_answer():
    return {"success": False, "committed": 0, "error": None, "change_id": None, "reverted": False, "left_on_router": [], "conflicts": [], "conflicts_token": None}


def history(api, user="alice", query=""):
    return api.http.get(f"/vyos/config/pending/history{query}", headers={"x-test-user": user})


def test_the_history_shows_the_routers_commits_with_names_only_inside_ones_organization(api, monkeypatch):
    when = datetime(2026, 12, 1, 12, 0, 0, tzinfo=timezone.utc)
    asked = []

    async def none_yet(device_key, limit):
        raise AssertionError("a row that has not reached its router has no router to ask about")

    monkeypatch.setattr(pending.config_commits, "recent", none_yet)
    assert history(api).json() == {"commits": []}
    stage(api.svc, HOST_NAME)  # the row has reached its router: the history is the router's

    async def recent(device_key, limit):
        asked.append((device_key, limit))
        return [pending.config_commits.Entry(
            id="e1", device_key=ROUTER, instance_id="inst-stage", actor_id="u-alice", actor_name="Alice",
            actor_org_id="org-1", scope="all", status="applied", created_at=when,
            changes=[
                {"id": "c1", "feature": "system", "train": "rolling", "author_id": "u-bob", "author_name": "Bob", "author_org_id": "org-1",
                 "operations": [
                     {"op": "set", "path": ["system", "host-name", "edge"]},
                     # stored before this node's name was known as a secret: masked when shown
                     {"op": "set", "path": ["service", "snmp", "community", "s3cret", "authorization", "ro"]},
                 ]},
                {"id": "c2", "feature": "nat", "train": "rolling", "author_id": "u-carol", "author_name": "Carol", "author_org_id": "org-2",
                 "operations": None},
            ],
        )]

    monkeypatch.setattr(pending.config_commits, "recent", recent)

    answer = history(api)

    assert (answer.status_code, asked) == (200, [(ROUTER, 50)])
    assert answer.json() == {"commits": [{
        "id": "e1", "created_at": "2026-12-01T12:00:00+00:00", "scope": "all", "status": "applied",
        "confirmation": None,
        "actor": {"name": "Alice", "mine": True, "other_organization": False},
        "changes": [
            {"id": "c1", "feature": "system", "author": {"name": "Bob", "mine": False, "other_organization": False},
             "operations": [
                 {"op": "set", "path": ["system", "host-name", "edge"]},
                 {"op": "set", "path": ["service", "snmp", "community", masking.MASK, masking.MASK, masking.MASK]},
             ]},
            {"id": "c2", "feature": "nat", "author": {"name": None, "mine": False, "other_organization": True},
             "operations": None},
        ],
    }]}

    theirs = history(api, user="carol", query="?limit=5").json()["commits"][0]
    assert asked[-1] == (ROUTER, 5)
    assert theirs["actor"] == {"name": None, "mine": False, "other_organization": True}
    assert [change["author"] for change in theirs["changes"]] == [
        {"name": None, "mine": False, "other_organization": True},
        {"name": "Carol", "mine": True, "other_organization": False},
    ]


def test_the_history_says_what_became_of_a_commits_rollback_timer(api, monkeypatch):
    stage(api.svc, HOST_NAME)
    now = datetime.now(timezone.utc)
    soon, earlier = now + timedelta(minutes=5), now - timedelta(minutes=5)

    def entry(name, **confirm):
        return pending.config_commits.Entry(
            id=name, device_key=ROUTER, instance_id="inst-stage", actor_id="u-alice", actor_name="Alice",
            actor_org_id="org-1", scope="all", status="applied", created_at=now - timedelta(minutes=10), changes=[],
            **confirm,
        )

    async def recent(device_key, limit):
        return [
            entry("running", confirm_until=soon),
            entry("ran-out", confirm_until=earlier),
            entry("confirmed", confirm_until=earlier, confirmed_at=earlier - timedelta(minutes=1),
                  confirmer_id="u-bob", confirmer_name="Bob", confirmer_org_id="org-1"),
            entry("no-timer"),
        ]

    monkeypatch.setattr(pending.config_commits, "recent", recent)

    shown = {commit["id"]: commit["confirmation"] for commit in history(api).json()["commits"]}

    assert shown == {
        "running": {"state": "pending", "until": soon.isoformat(), "at": None, "by": None},
        "ran-out": {"state": "unconfirmed", "until": earlier.isoformat(), "at": None, "by": None},
        "confirmed": {
            "state": "confirmed", "until": earlier.isoformat(), "at": (earlier - timedelta(minutes=1)).isoformat(),
            "by": {"name": "Bob", "mine": False, "other_organization": False},
        },
        "no-timer": None,
    }
    # Who confirmed is named only inside their organization.
    theirs = {commit["id"]: commit["confirmation"] for commit in history(api, user="carol").json()["commits"]}
    assert theirs["confirmed"]["by"] == {"name": None, "mine": False, "other_organization": True}


def test_the_history_shows_commits_that_did_not_go_through_staging(api, monkeypatch):
    stage(api.svc, HOST_NAME)
    when = datetime(2026, 12, 1, 12, 0, 0, tzinfo=timezone.utc)

    def entry(name, scope, status, changes):
        return pending.config_commits.Entry(
            id=name, device_key=ROUTER, instance_id="inst-stage", actor_id="u-bob", actor_name="Bob",
            actor_org_id="org-1", scope=scope, status=status, created_at=when, changes=changes,
        )

    async def recent(device_key, limit):
        return [
            entry("d", "direct", "rejected", [{
                "id": "c1", "feature": None, "train": "rolling", "author_id": "u-bob", "author_name": "Bob",
                "author_org_id": "org-1", "operations": [{"op": "set", "path": ["system", "host-name", "edge"]}],
            }]),
            entry("r", "restore", "applied", []),
        ]

    monkeypatch.setattr(pending.config_commits, "recent", recent)

    made_at_once, restore = history(api).json()["commits"]

    assert (made_at_once["scope"], made_at_once["status"]) == ("direct", "rejected")
    assert made_at_once["changes"] == [{
        "id": "c1", "feature": None, "author": {"name": "Bob", "mine": False, "other_organization": False},
        "operations": [{"op": "set", "path": ["system", "host-name", "edge"]}],
    }]
    assert (restore["scope"], restore["status"], restore["changes"]) == ("restore", "applied", [])


def test_a_commit_with_no_recorded_user_is_not_put_in_another_organization(api, monkeypatch):
    stage(api.svc, HOST_NAME)
    when = datetime(2026, 12, 1, 12, 0, 0, tzinfo=timezone.utc)

    async def recent(device_key, limit):
        return [pending.config_commits.Entry(
            id="e1", device_key=ROUTER, instance_id="inst-stage", actor_id=None, actor_name=None, actor_org_id=None,
            scope="direct", status="applied", created_at=when, confirm_until=when, confirmed_at=when,
            changes=[{
                "id": "c1", "feature": None, "train": "rolling", "author_id": None, "author_name": None,
                "author_org_id": None, "operations": [],
            }],
        )]

    monkeypatch.setattr(pending.config_commits, "recent", recent)

    commit = history(api).json()["commits"][0]

    nobody = {"name": None, "mine": False, "other_organization": False}
    assert commit["actor"] == commit["changes"][0]["author"] == commit["confirmation"]["by"] == nobody


def test_the_history_needs_read_on_the_configuration(api, monkeypatch):
    async def recent(device_key, limit):
        raise AssertionError("not asked")

    monkeypatch.setattr(pending.config_commits, "recent", recent)
    api.refused.add("read")

    assert history(api).status_code == 403
