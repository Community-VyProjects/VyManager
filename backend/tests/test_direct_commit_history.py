"""Commits that do not go through staging are in the router's history too.

An API token's save, a page that acts on the router itself, a loaded config
archive and a discard of the unsaved changes each change the router at once.
"""

from types import SimpleNamespace

import pytest
import requests
from fastapi import HTTPException
from pyvyos.core.rest_client import ApiResponse

import candidate_state
import commit_confirm_state
import config_commits
import config_state
import device_keys
import vyos_service
from config_candidate import masking
from routers.config import config as config_router
from tests import test_staged_save as staged_save
from tests.test_candidate_state import as_actor
from tests.test_staged_save import HOST, batch, reply, service

_master_key, stored = staged_save._master_key, staged_save.stored

ROUTER = f"{HOST}:443"
HOST_NAME = ("set", "system", "host-name", "edge")
SECRET = ("set", "service", "snmp", "community", "s3cret", "authorization", "ro")
ALICE = {"actor_id": "u-alice", "actor_name": "Alice", "actor_org_id": "org-1"}


def answer(status, error="no"):
    return ApiResponse(status=status, request={}, result={}, error=error)


@pytest.fixture
def svc(stored, monkeypatch):
    """A service whose row is verified on its router, called by Alice outside staging (as an API token is)."""
    made = service()
    device_keys.note("inst-stage", HOST, 443, "org-1")
    device_keys.verified("inst-stage")
    as_actor(user_id="u-alice", name="Alice")
    made.noted = []
    lock = device_keys.write_lock("inst-stage")
    monkeypatch.setattr(
        vyos_service.config_commits, "record",
        lambda **entry: made.noted.append({**entry, "under_the_lock": lock._is_owned()}),
    )
    return made


def answers(svc, *replies):
    queue = list(replies)

    def configure_multiple_op(op_path=None):
        svc.sent.append(op_path)
        reply_ = queue.pop(0)
        if isinstance(reply_, Exception):
            raise reply_
        return reply_

    svc.device.configure_multiple_op = configure_multiple_op


def test_a_commit_made_at_once_is_noted_with_who_made_it_and_its_operations_masked(svc):
    answers(svc, reply())

    assert svc.execute_batch(batch(SECRET, HOST_NAME)).status == 200

    (entry,) = svc.noted
    (change,) = entry.pop("changes")
    assert entry == {
        "device_key": ROUTER, "instance_id": "inst-stage", **ALICE,
        "scope": "direct", "status": "applied", "confirm_until": None,
        "under_the_lock": True,  # before the router is let go: a confirmation cannot be noted first
    }
    assert len(change.pop("id")) == 32
    assert change == {
        "feature": None, "train": "rolling",
        "author_id": "u-alice", "author_name": "Alice", "author_org_id": "org-1",
        "operations": [
            {"op": "set", "path": ["service", "snmp", "community", masking.MASK, masking.MASK, masking.MASK]},
            {"op": "set", "path": ["system", "host-name", "edge"]},
        ],
    }
    assert "s3cret" not in str(svc.noted)


def test_a_password_inside_a_url_does_not_reach_the_history(svc):
    answers(svc, reply())
    location = ("set", "system", "config-management", "commit-archive", "location", "sftp://admin:hunter2@backup.lab/cfg")

    assert svc.execute_batch(batch(location)).status == 200

    assert svc.noted[0]["changes"][0]["operations"][0]["path"][-1] == f"sftp://admin:{masking.MASK}@backup.lab/cfg"
    assert "hunter2" not in str(svc.noted)


@pytest.mark.parametrize("given, status", [
    (answer(400, "HTTP Error 400: no"), "rejected"),  # nothing takes it back: part of it can have stayed
    (requests.exceptions.ReadTimeout("slow"), "unknown"),  # 504: it may still be landing
    (requests.exceptions.ConnectionError("gone"), "unknown"),  # 502
])
def test_a_commit_made_at_once_that_failed_is_noted_with_how(svc, given, status):
    answers(svc, given)

    assert svc.execute_batch(batch(HOST_NAME)).status != 200

    (entry,) = svc.noted
    assert (entry["scope"], entry["status"], entry["device_key"]) == ("direct", status, ROUTER)
    assert [operation["path"] for operation in entry["changes"][0]["operations"]] == [list(HOST_NAME[1:])]


@pytest.mark.parametrize("given", [requests.exceptions.ReadTimeout("slow"), requests.exceptions.ConnectionError("gone")], ids=["504", "502"])
def test_a_lost_answer_to_a_row_never_verified_on_the_router_is_not_history(svc, given):
    device_keys.rejected("inst-stage")  # the row only names the router: nothing shows the request reached it
    answers(svc, given)

    assert svc.execute_batch(batch(HOST_NAME)).status in (502, 504)

    assert svc.noted == []  # or every organization on that router would be told of it


@pytest.mark.parametrize("given, status", [(reply(), "applied"), (answer(400, "HTTP Error 400: no"), "rejected")])
def test_what_the_router_itself_answered_a_row_not_verified_before_is_history(svc, given, status):
    device_keys.rejected("inst-stage")
    answers(svc, given)

    svc.execute_batch(batch(HOST_NAME))

    # Verified before it is noted: by the 200 itself; after a 400, by the config read that looks at what landed.
    assert device_keys.key_for("inst-stage") == ROUTER
    assert [(entry["status"], entry["device_key"]) for entry in svc.noted] == [(status, ROUTER)]


def _times_out(path=None):
    raise requests.exceptions.ReadTimeout("slow")


def _counted(svc, read):
    """Put this read in place of the router's config read; gives the list its calls are counted in."""
    calls = []

    def show(path=None):
        calls.append(path)
        return read(path)

    svc.device.show = show
    return calls


def _odd(path=None):
    raise RuntimeError("neither a failed request nor a reply that cannot be read")


NO_ANSWER = {
    "refused": lambda path=None: answer(401, "HTTP Error 401: no"),
    "unanswered": _times_out,
    "down": lambda path=None: answer(502, "HTTP Error 502: <html>"),
    "odd": _odd,
}


@pytest.mark.parametrize("given", [answer(413, "HTTP Error 413: <html>"), answer(400, "HTTP Error 400: <html>")], ids=["413", "400"])
@pytest.mark.parametrize("read", NO_ANSWER.values(), ids=NO_ANSWER.keys())
def test_a_rejection_to_a_row_the_router_never_answers_is_not_history(svc, given, read):
    device_keys.rejected("inst-stage")
    answers(svc, given)
    reads = _counted(svc, read)  # nor does the router answer a read after it: nothing shows the request got there

    assert svc.execute_batch(batch(HOST_NAME)).status == given.status

    assert device_keys.key_for("inst-stage") != ROUTER
    assert svc.noted == []
    # What a failed batch reads anyway (after a 400 also for the secrets its error may quote): the
    # router is not asked again for the history.
    assert len(reads) == (2 if given.status == 400 else 1)


def test_vyos_s_own_rejection_of_a_load_or_a_discard_from_a_row_not_verified_before_is_history(svc):
    """Its error reply verifies no row, and these do not read the config first: the router is asked once."""
    device_keys.rejected("inst-stage")
    svc.device.config_file_load = lambda file=None: answer(400, "HTTP Error 400: Commit failed")
    answers(svc, answer(400, "HTTP Error 400: Commit failed"))
    reads = _counted(svc, svc.device.show)

    assert svc.load_config_file("/config/archive").status == 400
    assert device_keys.key_for("inst-stage") == ROUTER  # the read that answered verifies the row, like any other
    assert len(reads) == 1
    assert svc.commit_operations([{"op": "set", "path": list(HOST_NAME[1:])}], history=config_commits.DISCARD).status == 400
    assert len(reads) == 2  # verified now: not asked again; the read is for the secrets the error may quote

    assert [(entry["scope"], entry["status"], entry["device_key"]) for entry in svc.noted] == [
        ("restore", "rejected", ROUTER), ("discard", "rejected", ROUTER),
    ]


@pytest.mark.parametrize("read", NO_ANSWER.values(), ids=NO_ANSWER.keys())
def test_a_rejected_load_from_a_row_the_router_never_answers_is_not_history(svc, read):
    device_keys.rejected("inst-stage")
    svc.device.config_file_load = lambda file=None: answer(500, "HTTP Error 500: <html>")
    svc._cached_config = {"system": {}}  # a config read earlier proves nothing now: the router is asked afresh
    reads = _counted(svc, read)

    assert svc.load_config_file("/config/archive").status == 500  # and the reply is the load's own, whatever the read did

    assert svc.noted == [] and len(reads) == 1


def test_a_rejection_to_a_verified_row_is_noted_without_asking_the_router_again(svc):
    answers(svc, answer(400, "HTTP Error 400: Commit failed"))
    svc.device.show = _times_out

    assert svc.commit_operations([{"op": "set", "path": list(HOST_NAME[1:])}], history=config_commits.DISCARD).status == 400

    assert [entry["status"] for entry in svc.noted] == ["rejected"]


def test_vyos_s_own_rejection_of_a_discard_from_a_row_not_verified_before_is_history_after_one_read(svc):
    device_keys.rejected("inst-stage")
    answers(svc, answer(400, "HTTP Error 400: Commit failed"))
    reads = _counted(svc, svc.device.show)

    assert svc.commit_operations([{"op": "set", "path": list(HOST_NAME[1:])}], history=config_commits.DISCARD).status == 400

    assert [(entry["scope"], entry["status"], entry["device_key"]) for entry in svc.noted] == [("discard", "rejected", ROUTER)]
    assert len(reads) == 1


def test_a_lost_answer_to_a_discard_or_a_load_is_history_for_a_row_verified_before_it_though_refused_meanwhile(svc):
    def lost(*args, **more):
        device_keys.rejected("inst-stage")
        raise requests.exceptions.ReadTimeout("slow")

    svc.device.configure_multiple_op = lost
    assert svc.commit_operations([{"op": "set", "path": list(HOST_NAME[1:])}], history=config_commits.DISCARD).status == 504

    device_keys.verified("inst-stage")
    svc.device.config_file_load = lost
    assert svc.load_config_file("/config/archive").status == 504

    assert [(entry["scope"], entry["status"], entry["device_key"]) for entry in svc.noted] == [
        ("discard", "unknown", ROUTER), ("restore", "unknown", ROUTER),
    ]


def test_an_answer_from_before_the_commit_does_not_count_for_a_row_refused_since(svc):
    svc._router_answered(200, True)   # a read VyOS answered: the row is verified
    svc._router_answered(401, False)  # and refused again
    answers(svc, requests.exceptions.ReadTimeout("slow"))

    assert svc.execute_batch(batch(HOST_NAME)).status == 504

    assert svc.noted == []


def test_a_lost_answer_to_a_discard_from_a_row_not_verified_is_not_history(svc):
    device_keys.rejected("inst-stage")
    answers(svc, requests.exceptions.ReadTimeout("slow"))

    assert svc.commit_operations([{"op": "set", "path": list(HOST_NAME[1:])}], history=config_commits.DISCARD).status == 504

    assert svc.noted == []


@pytest.mark.parametrize("meanwhile", [
    lambda: device_keys.note("inst-stage", "other.lab", 443, "org-1"),  # the row is given another host
    lambda: device_keys.forget("inst-stage"),  # its settings are edited
    lambda: device_keys.rejected("inst-stage"),
], ids=["re-pointed", "forgotten", "refused"])
def test_a_lost_answer_is_history_for_a_row_verified_before_the_commit_whatever_became_of_it_meanwhile(svc, meanwhile):
    def configure_multiple_op(op_path=None):
        meanwhile()
        raise requests.exceptions.ReadTimeout("slow")

    svc.device.configure_multiple_op = configure_multiple_op

    assert svc.execute_batch(batch(HOST_NAME)).status == 504

    assert [(entry["status"], entry["device_key"]) for entry in svc.noted] == [("unknown", ROUTER)]


@pytest.mark.parametrize("verified_before", [True, False])
def test_a_commit_vyos_answered_and_then_was_not_seen_to_end_is_history(svc, monkeypatch, verified_before):
    """A commit the router runs after its reply: the reply shows it got there, though the key is refused since."""
    if not verified_before:
        device_keys.rejected("inst-stage")
    answers(svc, reply())

    def not_seen_to_end(operations, before, response):
        svc._router_answered(401, False)  # a read while waiting: the commit took the key away
        response.status = 504
        return 0.0

    monkeypatch.setattr(svc, "_finish_background_commit", not_seen_to_end)

    assert svc.execute_batch(batch(HOST_NAME)).status == 504

    assert device_keys.key_for("inst-stage") != ROUTER
    assert [(entry["status"], entry["device_key"]) for entry in svc.noted] == [("unknown", ROUTER)]


def test_a_lost_answer_that_may_have_armed_a_rollback_timer_is_history_also_for_a_row_not_verified(svc, monkeypatch):
    """Everyone on the router is shown that timer and is held up by it: its entry goes with it."""
    device_keys.rejected("inst-stage")
    svc.config.commit_confirm_enabled = True

    def lost(sent, instance_id):
        unanswered = answer(504, "no answer")
        svc._note_failed_commit(instance_id, sent.get_operations(), unanswered, commit_confirm=True)
        return unanswered

    monkeypatch.setattr(svc, "execute_batch_with_confirm", lost)
    svc.execute_batch(batch(HOST_NAME))
    session = commit_confirm_state.blocking("inst-stage")
    commit_confirm_state.clear("inst-stage")

    assert session is not None
    assert [(entry["status"], entry["confirm_until"]) for entry in svc.noted] == [("unknown", session.expires_at)]


def test_a_lost_answer_to_a_loaded_file_from_a_row_not_verified_is_not_history(svc):
    device_keys.rejected("inst-stage")

    def lost(file=None):
        raise requests.exceptions.ReadTimeout("slow")

    svc.device.config_file_load = lost

    assert svc.load_config_file("/config/archive").status == 504

    assert svc.noted == []


@pytest.mark.parametrize("given", [
    answer(401, "HTTP Error 401: no"), answer(403, "HTTP Error 403: no"),
    requests.exceptions.ConnectTimeout("no route"),  # 503: it never left
], ids=["401", "403", "503"])
def test_a_commit_that_was_never_sent_or_refused_before_anything_ran_is_not_history(svc, given):
    answers(svc, given)

    assert svc.execute_batch(batch(HOST_NAME)).status in (401, 403, 503)

    assert svc.noted == []


def test_an_empty_batch_is_refused_as_before_and_is_not_history(svc):
    with pytest.raises(ValueError, match="empty batch"):
        svc.execute_batch(batch())

    assert svc.noted == [] and svc.sent == []


def test_a_service_with_no_instance_has_no_history_to_write_to(stored, monkeypatch):
    made = service(instance_id="")  # nothing says whose router this is
    noted = []
    monkeypatch.setattr(vyos_service.config_commits, "record", lambda **entry: noted.append(entry))
    made.device.configure_multiple_op = lambda op_path=None: reply()

    assert made.execute_batch(batch(HOST_NAME)).status == 200

    assert noted == []


def test_a_retired_service_commits_nothing_and_writes_no_history(svc):
    """The row was given other settings (or deleted): its old service is done."""
    answers(svc, reply())
    svc.retire()
    device_keys.forget("inst-stage")

    with pytest.raises(HTTPException) as refused:
        svc.execute_batch(batch(HOST_NAME))

    assert (refused.value.status_code, refused.value.detail) == (409, vyos_service.SETTINGS_CHANGED)
    assert svc.sent == [] and svc.noted == []


def test_a_commit_is_written_into_the_history_of_the_router_it_was_sent_to(svc):
    answers(svc, reply())
    device_keys.note("inst-stage", "other.lab", 443, "org-1")

    assert svc.execute_batch(batch(HOST_NAME)).status == 200

    assert [(entry["status"], entry["device_key"]) for entry in svc.noted] == [("applied", ROUTER)]


def test_a_commit_made_at_once_with_a_rollback_timer_says_when_it_runs_out(svc, monkeypatch):
    svc.config.commit_confirm_enabled = True
    set_active, sessions = commit_confirm_state.set_active, []
    monkeypatch.setattr(
        commit_confirm_state, "set_active", lambda *args, **more: (sessions.append(set_active(*args, **more)), sessions[-1])[1],
    )

    def armed(sent, instance_id):
        commit_confirm_state.set_active(instance_id, 1, armed_seconds_ago=61)  # run out already
        return reply()

    def lost(sent, instance_id):
        unanswered = answer(504, "no answer")
        svc._note_failed_commit(instance_id, sent.get_operations(), unanswered, commit_confirm=True)
        return unanswered

    for with_confirm, status in ((armed, "applied"), (lost, "unknown")):
        monkeypatch.setattr(svc, "execute_batch_with_confirm", with_confirm)
        svc.execute_batch(batch(HOST_NAME))
        commit_confirm_state.clear("inst-stage")

        entry = svc.noted.pop()
        assert (entry["status"], entry["confirm_until"]) == (status, sessions[-1].expires_at)
        assert entry["under_the_lock"] is True


def test_a_staged_save_and_the_commit_of_staged_changes_are_not_noted_as_made_at_once(svc):
    answers(svc, reply(staged_save.CHECKED), reply())
    token = candidate_state.staging_feature.set("system")
    try:
        assert svc.execute_batch(batch(HOST_NAME)).status == 200  # staged, not committed
    finally:
        candidate_state.staging_feature.reset(token)
    (change,) = candidate_state.pending("inst-stage")

    outcome = svc.commit_staged([change.id])  # its entry is the caller's (``note``), with the staged changes

    assert outcome.committed == (change.id,) and len(svc.sent) == 2
    assert svc.noted == []


def test_what_takes_back_a_rejected_staged_commit_is_part_of_that_commit_not_an_entry_of_its_own(svc):
    answers(svc, reply())

    assert svc.commit_operations([{"op": "delete", "path": ["system", "host-name"]}]).status == 200

    assert svc.noted == []


def test_a_commit_that_is_an_action_of_its_own_is_noted_as_what_it_is(svc):
    answers(svc, reply(), answer(400, "HTTP Error 400: no"))
    operations = [{"op": "delete", "path": list(SECRET[1:5])}, {"op": "set", "path": list(HOST_NAME[1:])}]

    assert svc.commit_operations(operations, history=config_commits.DISCARD).status == 200
    assert svc.commit_operations(operations, history=config_commits.DISCARD).status == 400

    assert [(entry["scope"], entry["status"], entry["under_the_lock"]) for entry in svc.noted] == [
        ("discard", "applied", True), ("discard", "rejected", True),
    ]
    assert [operation for operation in svc.noted[0]["changes"][0]["operations"]] == [
        {"op": "delete", "path": ["service", "snmp", "community", masking.MASK]},
        {"op": "set", "path": ["system", "host-name", "edge"]},
    ]


def test_discarding_the_unsaved_changes_is_noted_as_a_discard(monkeypatch):
    asked = []
    saved, running = {"system": {"host-name": "lab"}}, {"system": {"host-name": "edited"}}
    device_keys.note("inst-discard", "r-discard.lab", 443, "org-1")
    device_keys.verified("inst-discard")
    config_state.set_saved_config("inst-discard", saved)
    config_state.set_managed_config("inst-discard", running)

    def commit_operations(operations, history=None):
        asked.append((operations, history))
        return SimpleNamespace(status=400, error="rejected")

    router = SimpleNamespace(
        get_version=lambda: "1.5", get_full_config=lambda refresh=False: running, commit_operations=commit_operations,
    )

    assert config_router._discard_unsaved(router, "inst-discard").status == 400

    assert asked == [([
        {"op": "delete", "path": ["system", "host-name", "edited"]},
        {"op": "set", "path": ["system", "host-name", "lab"]},
    ], "discard")]


@pytest.mark.parametrize("given, noted", [
    (reply(), [("restore", "applied")]),
    (answer(400, "bad file"), [("restore", "rejected")]),  # a failed load may have changed anything
    (requests.exceptions.ReadTimeout("slow"), [("restore", "unknown")]),
    (answer(401, "HTTP Error 401: no"), []),
], ids=["200", "400", "504", "401"])
def test_a_loaded_config_archive_is_noted_without_changes_to_list(svc, given, noted):
    def config_file_load(file=None):
        if isinstance(given, Exception):
            raise given
        return given

    svc.device.config_file_load = config_file_load

    svc.load_config_file("/config/archive/config.boot.1")

    assert [(entry["scope"], entry["status"]) for entry in svc.noted] == noted
    for entry in svc.noted:
        assert (entry["changes"], entry["device_key"], entry["actor_name"]) == ([], ROUTER, "Alice")
        assert entry["under_the_lock"] is True
