"""A commit the router runs after it has answered: one that changes its own HTTPS service (#1751)."""

import copy
import json

import pytest
import requests
from pyvyos.core.rest_client import ApiResponse

import candidate_state
import commit_confirm_state
import config_state
import device_keys
import vyos_service
from config_candidate import kinds, landed, tree
from tests import test_staged_save as staged_save
from tests.test_staged_commit import stage
from tests.test_staged_save import LIVE, batch, reply, service

_master_key, stored = staged_save._master_key, staged_save.stored

KNOWN = kinds.kinds_for("1.5")
KEY = ("set", "service", "https", "api", "keys", "id", "T-1", "key", "s3cret")
DUMMY = ("set", "interfaces", "dummy", "dum5", "description", "x")
BEFORE = {**LIVE, "service": {"https": {"api": {"keys": {"id": {"main": {"key": "k"}}}}}}}
DOWN = "down"


def ops(*operations):
    return [{"op": op, "path": list(path)} for op, *path in operations]


def after(*operations, base=BEFORE):
    return tree.apply_operations(base, KNOWN, ops(*operations))


BOTH = after(KEY, DUMMY)
ONLY_DUMMY = after(DUMMY)
ONLY_KEY = after(KEY)


def background():
    return ApiResponse(
        status=200, request={}, error=False,
        result="Requested HTTP API server configuration change; commit will be called in the background",
    )


@pytest.fixture
def clock(monkeypatch):
    """Time that only passes in sleeps."""
    state = {"now": 1000.0, "slept": []}

    def sleep(seconds):
        state["slept"].append(seconds)
        state["now"] += seconds

    monkeypatch.setattr(vyos_service._time, "sleep", sleep)
    monkeypatch.setattr(vyos_service._time, "monotonic", lambda: state["now"])
    return state


def router(reads, answers=(), **kwargs):
    """A router whose reads follow a script (the last one repeats): a config, DOWN, a status or an exception."""
    svc = service(list(answers) or [background()], live=BEFORE, **kwargs)
    script = list(reads)

    def show(path=None):
        item = script.pop(0) if len(script) > 1 else script[0]
        svc.reads.append(item)
        if isinstance(item, Exception):
            raise item
        if item == DOWN:
            return ApiResponse(status=502, request={}, result={}, error="HTTP Error 502: Bad Gateway")
        if isinstance(item, int):
            return ApiResponse(status=item, request={}, result={}, error=f"HTTP Error {item}")
        return ApiResponse(status=200, request={}, result=json.dumps(item), error=False)

    svc.device.show = show
    return svc


# ---------------------------------------------------------------------------
# Judging a commit by the config before and after it
# ---------------------------------------------------------------------------


def test_a_commit_that_shows_in_full_has_nothing_missing():
    assert landed.not_applied(BEFORE, BOTH, KNOWN, ops(KEY, DUMMY)) == []


def test_what_does_not_show_is_named():
    assert landed.not_applied(BEFORE, ONLY_DUMMY, KNOWN, ops(KEY, DUMMY)) == ops(KEY)
    assert landed.not_applied(BEFORE, ONLY_KEY, KNOWN, ops(KEY, DUMMY)) == ops(DUMMY)
    assert landed.not_applied(BEFORE, BEFORE, KNOWN, ops(KEY, DUMMY)) == ops(DUMMY, KEY)  # in the config's order


def test_an_operation_that_changes_nothing_is_never_missing():
    there = ("set", "system", "host-name", "lab")

    assert landed.not_applied(BEFORE, BEFORE, KNOWN, ops(there)) == []
    assert landed.not_applied(BEFORE, BEFORE, KNOWN, ops(("delete", "interfaces", "dummy", "dum9"))) == []


def test_a_delete_that_did_not_happen_is_missing():
    gone = ("delete", "interfaces", "dummy", "dum0")

    # The only dummy: its emptied parent goes with it.
    assert landed.not_applied(BEFORE, BEFORE, KNOWN, ops(gone)) == ops(("delete", "interfaces", "dummy"))
    assert landed.not_applied(BEFORE, after(gone), KNOWN, ops(gone)) == []


def test_a_value_the_router_stores_in_another_form_counts_as_applied():
    wanted = ("set", "system", "host-name", "EDGE")
    stored_as = after(("set", "system", "host-name", "edge"))

    assert landed.not_applied(BEFORE, stored_as, KNOWN, ops(wanted)) == []


def test_a_leaf_of_an_object_the_router_turned_into_the_leaf_beside_it_counts_as_applied():
    user = {"system": {**LIVE["system"], "login": {"user": {"ann": {"authentication": {"encrypted-password": "$6$old"}}}}}}
    base = {**BEFORE, **user}
    password = ("set", "system", "login", "user", "ann", "authentication", "plaintext-password", "new")
    hashed = after(("set", "system", "login", "user", "ann", "authentication", "encrypted-password", "$6$new"), base=base)

    assert landed.not_applied(base, hashed, KNOWN, ops(password)) == []
    assert landed.not_applied(base, base, KNOWN, ops(password)) == ops(password)


def test_a_leaf_outside_an_object_is_not_excused_by_the_leaf_beside_it():
    name, domain = ("set", "system", "host-name", "edge"), ("set", "system", "domain-name", "lab.example")

    assert landed.not_applied(BEFORE, after(domain), KNOWN, ops(name, domain)) == ops(("delete", "system", "host-name", "lab"), name)


def test_a_change_elsewhere_in_the_same_object_does_not_excuse_a_node_of_it():
    address = ("set", "interfaces", "dummy", "dum0", "address", "192.0.2.9/32")
    vrf = ("set", "interfaces", "dummy", "dum0", "ip", "source-validation", "strict")

    # A leaf beside a leaf of an object does (the router may have rewritten one into the other) ...
    assert landed.not_applied(BEFORE, after(address), KNOWN, ops(address, ("set", "interfaces", "dummy", "dum0", "description", "d"))) == []
    # ... a leaf further down does not.
    assert landed.not_applied(BEFORE, after(address), KNOWN, ops(address, vrf)) == ops(vrf)


def test_a_node_that_changed_beside_a_leaf_of_an_object_does_not_excuse_the_leaf():
    base = after(("set", "interfaces", "dummy", "dum0", "ip", "source-validation", "strict"))
    drop = ("delete", "interfaces", "dummy", "dum0", "ip")
    describe = ("set", "interfaces", "dummy", "dum0", "description", "d")

    assert landed.not_applied(base, after(drop, base=base), KNOWN, ops(drop, describe)) == ops(describe)


def test_an_operation_the_reference_tree_does_not_know_cannot_be_judged():
    with pytest.raises(tree.PathError):
        landed.not_applied(BEFORE, BEFORE, KNOWN, ops(("set", "no-such-node", "x")))


def test_something_on_the_router_the_reference_tree_does_not_know_is_no_obstacle():
    odd = {**BOTH, "no-such-node": {"x": "1"}}

    assert landed.not_applied(BEFORE, odd, KNOWN, ops(KEY, DUMMY)) == []


# ---------------------------------------------------------------------------
# Waiting for it
# ---------------------------------------------------------------------------


def test_a_commit_outside_the_https_service_reads_nothing_and_waits_for_nothing(clock):
    svc = router([BEFORE], answers=[reply()])

    assert svc.commit_operations(ops(DUMMY)).status == 200
    assert svc.reads == [] and clock["slept"] == []


def test_an_https_commit_the_router_ran_before_answering_is_read_once_before_and_not_waited_for(clock):
    svc = router([BEFORE], answers=[reply()])

    assert svc.commit_operations(ops(KEY)).status == 200
    assert svc.reads == [BEFORE] and clock["slept"] == []


def test_the_reply_is_not_the_outcome_the_router_is_read_until_the_api_is_back_and_steady(clock):
    svc = router([BEFORE, BOTH, BOTH, DOWN, DOWN, BOTH, BOTH, BOTH, ONLY_KEY])

    response = svc.commit_operations(ops(KEY, DUMMY))

    assert (response.status, response.error) == (200, False)
    assert svc.reads == [BEFORE, BOTH, BOTH, DOWN, DOWN, BOTH, BOTH, BOTH]
    assert clock["slept"] == [vyos_service.BACKGROUND_COMMIT_POLL_SECONDS] * 7
    assert svc._cached_config == BOTH


def test_what_is_read_while_the_commit_runs_is_not_taken_for_its_outcome(clock):
    # The router shows the request's changes from the start, committed or not.
    svc = router([BEFORE] + [BOTH] * 20 + [DOWN, ONLY_DUMMY])

    response = svc.commit_operations(ops(KEY, DUMMY))

    assert (response.status, response.error) == (400, vyos_service.BACKGROUND_COMMIT_FAILED)
    assert svc.reads[-3:] == [ONLY_DUMMY] * 3


def test_a_commit_that_fails_without_restarting_the_api_ends_when_the_reads_move_and_hold(clock):
    # As measured on rolling: the reads flip back once before they settle.
    half = after(DUMMY, ("set", "system", "domain-name", "half"))
    svc = router([BEFORE, BOTH, BOTH, half, BOTH, ONLY_DUMMY, ONLY_DUMMY, ONLY_DUMMY, BOTH])

    response = svc.commit_operations(ops(KEY, DUMMY))

    assert (response.status, response.error) == (400, vyos_service.BACKGROUND_COMMIT_FAILED)
    assert len(svc.reads) == 8 and svc._cached_config == ONLY_DUMMY


def test_two_reads_that_agree_are_not_yet_steady(clock):
    half = after(DUMMY, ("set", "system", "domain-name", "half"))
    svc = router([BEFORE, BOTH, half, half, BOTH, BOTH, BOTH])

    assert svc.commit_operations(ops(KEY, DUMMY)).status == 200
    assert len(svc.reads) == 7


def test_a_commit_that_applied_nothing_is_a_rejected_commit(clock):
    svc = router([BEFORE, BOTH, BEFORE])

    response = svc.commit_operations(ops(KEY, DUMMY))

    assert (response.status, response.error) == (400, vyos_service.BACKGROUND_COMMIT_FAILED)


def test_a_read_that_fails_while_the_router_is_busy_is_not_the_api_restarting(clock):
    busy = requests.exceptions.ReadTimeout("busy")
    slow = requests.exceptions.ConnectTimeout("slow")
    svc = router([BEFORE, BOTH, busy, BOTH, slow, 500, BOTH, BOTH, BOTH, BOTH, DOWN, ONLY_DUMMY])

    response = svc.commit_operations(ops(KEY, DUMMY))

    assert response.status == 400  # judged by what came after the restart, not by the steady reads before it
    assert svc.reads[-3:] == [ONLY_DUMMY] * 3


def test_a_refused_connection_is_the_api_restarting(clock):
    refused = requests.exceptions.ConnectionError("refused")
    svc = router([BEFORE, BOTH, refused, 503, BOTH])

    assert svc.commit_operations(ops(KEY, DUMMY)).status == 200
    assert len(svc.reads) == 7


def test_a_read_that_fails_after_the_restart_starts_the_count_of_steady_reads_again(clock):
    busy = requests.exceptions.ReadTimeout("busy")
    svc = router([BEFORE, BOTH, DOWN, BOTH, BOTH, busy, BOTH, BOTH, BOTH, ONLY_KEY])

    assert svc.commit_operations(ops(KEY, DUMMY)).status == 200
    assert len(svc.reads) == 9


def test_a_commit_that_is_not_seen_to_finish_is_an_unknown_outcome(clock):
    svc = router([BEFORE, BOTH])

    response = svc.commit_operations(ops(KEY, DUMMY))

    assert (response.status, response.error) == (504, vyos_service.BACKGROUND_COMMIT_UNFINISHED)
    assert sum(clock["slept"]) == vyos_service.BACKGROUND_COMMIT_SECONDS
    assert svc._cached_config == BEFORE  # nothing read meanwhile is kept as the router's config


def test_an_api_that_does_not_come_back_is_an_unknown_outcome(clock):
    svc = router([BEFORE, BOTH, DOWN])

    assert svc.commit_operations(ops(KEY, DUMMY)).status == 504


def test_a_key_the_router_stops_taking_ends_the_wait_as_an_unknown_outcome(clock):
    svc = router([BEFORE, BOTH, 401])
    device_keys.verified("inst-stage")

    response = svc.commit_operations(ops(KEY, DUMMY))

    assert response.status == 504 and len(svc.reads) == 3
    assert "inst-stage" not in device_keys.instances_on(device_keys.device_key(staged_save.HOST, 443))


def test_without_a_read_before_it_the_commit_is_sent_and_its_outcome_unknown(clock, caplog):
    svc = router([requests.exceptions.ReadTimeout("slow"), BOTH, DOWN, BOTH])

    response = svc.commit_operations(ops(KEY, DUMMY))

    assert svc.sent == [ops(KEY, DUMMY)] and response.status == 504
    assert svc._cached_config == BOTH and not caplog.records  # waited for all the same; no fault in it


def test_a_commit_with_an_operation_the_reference_tree_does_not_know_is_waited_for_and_unknown(clock):
    odd = ("set", "service", "https", "no-such-leaf", "x")
    svc = router([BEFORE, BOTH, DOWN, BOTH])

    response = svc.commit_operations(ops(KEY, odd))

    assert response.status == 504 and svc.reads[-3:] == [BOTH] * 3


def test_a_fault_while_waiting_is_an_unknown_outcome_not_an_error(clock, monkeypatch):
    svc = router([BEFORE, BOTH])
    monkeypatch.setattr(svc, "_settled_after_background_commit", lambda: 1 / 0)

    assert svc.commit_operations(ops(KEY)).status == 504


def test_a_rejected_request_is_not_waited_for(clock):
    svc = router([BEFORE], answers=[reply("HTTP Error 400: no\n\nCommit failed\n")])

    assert svc.commit_operations(ops(KEY)).status == 400
    assert svc.reads == [BEFORE] and clock["slept"] == []


# ---------------------------------------------------------------------------
# What the callers make of it
# ---------------------------------------------------------------------------


def test_a_save_that_committed_at_once_is_recorded_from_the_settled_router(clock):
    svc = router([BEFORE, BOTH, DOWN, BOTH])

    assert svc.execute_batch(batch(KEY, DUMMY)).status == 200
    assert config_state.get_managed_config("inst-stage") == BOTH


def test_a_save_whose_background_commit_failed_in_part_is_noted_like_any_partly_applied_commit(clock):
    svc = router([BEFORE, BOTH, DOWN, ONLY_KEY])
    device_keys.verified("inst-stage")  # the banner's record is the router's, as after any read
    config_state.set_managed_config("inst-stage", copy.deepcopy(BEFORE))

    response = svc.execute_batch(batch(KEY, DUMMY))

    assert response.status == 400
    assert response.error == f"{vyos_service.PARTIAL_COMMIT_NOTICE}\n{vyos_service.BACKGROUND_COMMIT_FAILED}"


def test_a_save_whose_background_commit_was_not_seen_to_finish_is_noted_as_unanswered(clock):
    svc = router([BEFORE, BOTH])
    device_keys.verified("inst-stage")  # the banner's record is the router's, as after any read
    config_state.set_managed_config("inst-stage", copy.deepcopy(BEFORE))

    response = svc.execute_batch(batch(KEY))

    assert response.status == 504
    assert response.error == f"{vyos_service.UNANSWERED_COMMIT_NOTICE}\n{vyos_service.BACKGROUND_COMMIT_UNFINISHED}"
    assert config_state.get_managed_config("inst-stage") is None


def confirming(svc, monkeypatch, answer):
    svc.config.commit_confirm_enabled, svc.config.commit_confirm_minutes = True, 5
    monkeypatch.setattr(commit_confirm_state, "supports_commit_confirm", lambda version: True)
    monkeypatch.setattr(svc, "_before_arming", lambda instance_id: ("reload", False, None))
    posted = []
    monkeypatch.setattr(svc, "_post_api", lambda endpoint, data: posted.append(data) or answer)
    return posted


def test_a_commit_confirm_the_router_runs_in_the_background_is_armed_once_it_is_seen_applied(clock, monkeypatch):
    svc = router([BEFORE, BOTH, DOWN, BOTH])
    posted = confirming(svc, monkeypatch, background())

    assert svc.execute_batch(batch(KEY, DUMMY)).status == 200
    assert posted == [{"commands": ops(KEY, DUMMY), "confirm_time": 5}]
    assert commit_confirm_state.blocking("inst-stage") is not None
    assert len(svc.reads) > 4  # armed after the wait, not on the reply


def test_a_commit_confirm_whose_background_commit_failed_arms_nothing(clock, monkeypatch):
    svc = router([BEFORE, BOTH, DOWN, ONLY_KEY])
    confirming(svc, monkeypatch, background())

    response = svc.execute_batch(batch(KEY, DUMMY))

    assert response.status == 400 and commit_confirm_state.blocking("inst-stage") is None


def test_staged_changes_whose_background_commit_applied_are_committed(stored, clock):
    svc = router([BEFORE])
    change = stage(svc, KEY, DUMMY)
    svc.device.configure_multiple_op = lambda op_path=None: svc.sent.append(op_path) or background()
    svc.device.show = router([BEFORE, BEFORE, BOTH, DOWN, BOTH]).device.show

    result = svc.commit_staged([change.id])

    assert result.response.status == 200 and result.committed == (change.id,)
    assert not candidate_state.pending("inst-stage")


def test_staged_changes_whose_background_commit_failed_in_part_are_taken_back_and_stay(stored, clock):
    svc = router([BEFORE])
    change = stage(svc, KEY, DUMMY)
    sent = []

    def configure(op_path=None):
        sent.append(op_path)
        return background() if len(sent) == 1 else reply()

    svc.device.configure_multiple_op = configure
    # read for the commit, read before sending, the commit's run, then the reads of the take-back
    svc.device.show = router([BEFORE, BEFORE, BOTH, DOWN] + [ONLY_DUMMY] * 5 + [BEFORE]).device.show

    result = svc.commit_staged([change.id])

    assert result.response.status == 400 and result.reverted is True
    assert sent[1] == ops(("delete", "interfaces", "dummy", "dum5"))
    assert result.response.error == f"{vyos_service.REVERTED_COMMIT_NOTICE}\n{vyos_service.BACKGROUND_COMMIT_FAILED}"
    assert [pending.id for pending in candidate_state.pending("inst-stage")] == [change.id]


def test_a_config_file_load_the_router_commits_in_the_background_is_waited_for(clock):
    svc = router([BOTH, DOWN, BOTH])
    svc.device.config_file_load = lambda file=None: background()

    assert svc.load_config_file("/config/archive/x").status == 200
    assert svc.reads == [BOTH, DOWN, BOTH, BOTH, BOTH, BOTH]  # the last one is the banner's record
    assert config_state.get_managed_config("inst-stage") == BOTH


def test_a_config_file_load_not_seen_to_finish_is_an_unknown_outcome(clock):
    svc = router([BOTH])
    svc.device.config_file_load = lambda file=None: background()
    device_keys.verified("inst-stage")
    config_state.set_managed_config("inst-stage", copy.deepcopy(BEFORE))

    assert svc.load_config_file("/config/archive/x").status == 504
    assert config_state.get_managed_config("inst-stage") is None
