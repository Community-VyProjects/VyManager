"""A service is retired when its instance row gets other connection settings or is deleted.

Before, the service built for the old settings went on answering whoever
still held it: a late answer verified or refused the row on its new router,
a commit in flight was recorded under the router the row named by then, and a
request that had read the row before the change built the old service again.
"""

import asyncio
import re
import threading
from types import SimpleNamespace
from typing import Any, List, cast

import pytest
from fastapi import HTTPException
from pyvyos.core.rest_client import ApiResponse

import candidate_state
import commit_confirm_state
import config_commits
import config_revisions
import device_keys
import org_scope
from events.event_manager import event_manager
from middleware.session import SessionMiddleware, _SecureStr
from routers.session import session as session_router
from session_vyos_service import (
    UNRETIRED_SECONDS,
    _device_config,
    _differing,
    _lock,
    _retire_unasked,
    _retiring,
    _session_device_registry,
    cached_session_service,
    get_session_vyos_service,
    mark_changed,
    require_session_instance,
    retire_marked,
    retire_session_service,
)
from vyos_service import SETTINGS_CHANGED, VyOSDeviceConfig, VyOSService

ROW = "row-a"
OPS = [{"op": "set", "path": ["system", "host-name", "edge"]}]


def _row(host="a.lab", key="k-old", read=None, **settings) -> dict:
    row = {"id": ROW, "host": host, "port": 443, "api_key": _SecureStr(key), **settings}
    if read is not None:
        row[device_keys.ROW_READ] = read
    return row


def _request(row: dict) -> Any:
    return SimpleNamespace(state=SimpleNamespace(instance=row, org={"id": "org-1", "name": "org-1"}, user=None))


def _answers(service: VyOSService, *replies: ApiResponse) -> List[Any]:
    """The router answers its config reads with these, in order; returns the reads it got."""
    queue, reads = list(replies), []

    def show(path=None):
        reads.append(path)
        return queue.pop(0)

    cast(Any, service.device).show = show
    return reads


def _config(text="{}") -> ApiResponse:
    return ApiResponse(status=200, request={}, result=cast(Any, text), error="")


def _refusal() -> ApiResponse:
    return ApiResponse(status=401, request={}, result={}, error="HTTP Error 401: Valid API key is required")


def _settings_changed(raised) -> bool:
    return (raised.value.status_code, raised.value.detail) == (409, SETTINGS_CHANGED)


class _Batch:
    def is_empty(self):
        return False

    def get_operations(self):
        return OPS


@pytest.fixture
def old():
    """The row's service on a.lab, in use and verified there."""
    service = get_session_vyos_service(_request(_row()))
    device_keys.verified(ROW)
    return service


@pytest.fixture
def unasked(monkeypatch):
    """The retires a request started because a changed row's service was not retired; kept, not run.

    ``unasked.clock`` is the time ``_admit`` goes by: add to it to let rows differ for longer.
    """
    started = _Started()
    monkeypatch.setattr("session_vyos_service._in_background", started.append)
    monkeypatch.setattr("session_vyos_service._clock", lambda: started.clock[0])
    return started


class _Started(list):
    def __init__(self) -> None:
        super().__init__()
        self.clock = [1000.0]


class _Held:
    """A call of the old router that does not answer until it is let go."""

    def __init__(self, answer: Any) -> None:
        self.answer, self.begun, self.let_go = answer, threading.Event(), threading.Event()

    def __call__(self, *args, **kwargs):
        self.begun.set()
        assert self.let_go.wait(5)
        return self.answer


def _thread(work) -> Any:
    """Run ``work`` on a thread; ``.outcome`` holds what it returned or raised."""
    made = threading.Thread(target=lambda: _run(made, work))
    made.outcome = None
    made.start()
    return made


def _run(thread: Any, work) -> None:
    try:
        thread.outcome = work()
    except BaseException as raised:  # noqa: BLE001 - handed to the test
        thread.outcome = raised


# ---------------------------------------------------------------------------
# What a retired service still answers
# ---------------------------------------------------------------------------


def test_retiring_the_rows_service_unregisters_it_and_drops_the_row(old):
    retire_session_service(ROW)

    assert old.retired is True
    assert cached_session_service(ROW) is None
    assert device_keys.key_for(ROW) == ROW and device_keys.candidate_key(ROW) == ROW


def test_a_retired_service_reads_no_config_not_even_its_cached_one(old):
    reads = _answers(old, _config(), _config())
    old.get_full_config(refresh=True)
    retire_session_service(ROW)

    for refresh in (False, True):
        with pytest.raises(HTTPException) as refused:
            old.get_full_config(refresh=refresh)
        assert _settings_changed(refused)
    assert len(reads) == 1  # the one from before


def test_an_answer_that_comes_after_the_row_moved_does_not_verify_it_on_its_new_router(old, monkeypatch):
    """The read was on its way to a.lab when the row was pointed at victim.lab."""
    noted = []
    monkeypatch.setattr(commit_confirm_state, "note_router_config", lambda *args: noted.append(args))

    def answered_late(path=None):
        retire_session_service(ROW)
        device_keys.note(ROW, "victim.lab", 443, "org-2")
        return _config('{"system": {"host-name": "a"}}')

    cast(Any, old.device).show = answered_late

    with pytest.raises(HTTPException) as refused:
        old.get_full_config(refresh=True)

    assert _settings_changed(refused)
    assert device_keys.key_for(ROW) == ROW
    assert ROW not in device_keys.instances_on("victim.lab:443")
    assert old._cached_config is None and noted == []


def test_a_config_read_just_before_the_row_moved_is_not_named_for_its_new_router(old, monkeypatch):
    """Retired between the read and the naming of what a page was built from."""
    named = []
    monkeypatch.setattr(config_revisions, "in_request", lambda: True)
    monkeypatch.setattr(config_revisions, "note_read", lambda *args: named.append(args))

    def read_then_moved(refresh=False):
        retire_session_service(ROW)
        device_keys.note(ROW, "b.lab", 443, "org-1")
        device_keys.verified(ROW)
        return {"system": {"host-name": "a"}}

    monkeypatch.setattr(old, "_read_router_config", read_then_moved)

    with pytest.raises(HTTPException) as refused:
        old.get_full_config()

    assert _settings_changed(refused) and named == []


def test_a_late_answer_does_not_verify_a_row_that_kept_its_host_and_got_another_key(old):
    def answered_late(path=None):
        retire_session_service(ROW)
        device_keys.note(ROW, "a.lab", 443, "org-1")  # the same router, a key that has not worked yet
        return _config()

    cast(Any, old.device).show = answered_late

    with pytest.raises(HTTPException):
        old.get_full_config(refresh=True)

    assert device_keys.key_for(ROW) == ROW


@pytest.mark.parametrize("new_host", ["b.lab", "a.lab"], ids=["another-host", "same-host-new-key"])
def test_a_late_refusal_of_the_old_key_does_not_unverify_the_row(old, new_host):
    def refused_late(path=None):
        retire_session_service(ROW)
        device_keys.note(ROW, new_host, 443, "org-1")
        device_keys.verified(ROW)  # the row's new settings have worked meanwhile
        return _refusal()

    cast(Any, old.device).show = refused_late

    with pytest.raises(ValueError):
        old.get_full_config(refresh=True)

    assert device_keys.key_for(ROW) == f"{new_host}:443"


def test_a_refusal_still_unverifies_the_row_of_a_service_in_use(old):
    _answers(old, _refusal())

    with pytest.raises(ValueError):
        old.get_full_config(refresh=True)

    assert device_keys.key_for(ROW) == ROW


# ---------------------------------------------------------------------------
# A write in flight
# ---------------------------------------------------------------------------


def _ok() -> ApiResponse:
    return ApiResponse(status=200, request={}, result={}, error="")


def _until(condition) -> bool:
    for _ in range(500):
        if condition():
            return True
        threading.Event().wait(0.01)
    return False


def test_retiring_waits_for_a_commit_in_flight_and_the_row_stays_on_its_router_meanwhile(old, unasked, monkeypatch):
    entries = []
    monkeypatch.setattr(config_commits, "record", lambda **entry: entries.append(entry))
    monkeypatch.setattr(event_manager, "emit", lambda *args: None)
    _answers(old, _config(), _config())
    before = device_keys.read_time()
    held = _Held(_ok())
    cast(Any, old.device).configure_multiple_op = held
    commit = _thread(lambda: old.execute_batch(_Batch()).status)
    retired = None
    try:
        assert held.begun.wait(5)
        retired = _thread(lambda: retire_session_service(ROW))
        assert _until(lambda: device_keys.changed_since(ROW, before))  # the retire has begun
        retired.join(0.2)
        assert retired.is_alive() and old.retired is False
        # The row is still the old router's while its commit runs, and stays so:
        assert device_keys.key_for(ROW) == "a.lab:443"
        # a request with the row as it was builds no second service for the old settings,
        with pytest.raises(HTTPException) as stale:
            get_session_vyos_service(_request(_row(read=before)))
        assert _settings_changed(stale) and cached_session_service(ROW) is old
        # and one with the new row does not point the row at its new router yet.
        with pytest.raises(HTTPException) as early:
            get_session_vyos_service(_request(_row(host="b.lab", key="k-new", read=device_keys.read_time())))
        assert _settings_changed(early) and cached_session_service(ROW) is old
        assert device_keys.candidate_key(ROW) == "a.lab:443"
        assert unasked == []  # the retire that is waiting is the one there is
    finally:
        held.let_go.set()
        commit.join(5)
        if retired is not None:
            retired.join(5)

    assert commit.outcome == 200 and not retired.is_alive()
    assert [(entry["status"], entry["device_key"]) for entry in entries] == [("applied", "a.lab:443")]
    assert old.retired is True and cached_session_service(ROW) is None
    assert device_keys.key_for(ROW) == ROW and device_keys.candidate_key(ROW) == ROW
    new = get_session_vyos_service(_request(_row(host="b.lab", key="k-new", read=device_keys.read_time())))
    assert new is not old and device_keys.candidate_key(ROW) == "b.lab:443"


def test_retiring_waits_for_the_writes_of_the_services_own_router(old):
    """Whatever the row names: the write the service has in flight holds its own router's lock."""
    retired = None
    with device_keys.router_write_lock("a.lab:443"):
        device_keys.note(ROW, "elsewhere.lab", 443, "org-1")
        try:
            retired = _thread(old.retire)
            retired.join(0.3)
            assert retired.is_alive() and old.retired is False
        finally:
            device_keys.note(ROW, "a.lab", 443, "org-1")
    retired.join(5)
    assert old.retired is True


def test_a_rollback_timer_armed_while_the_row_is_changed_is_the_old_routers(old, monkeypatch):
    """The commit-confirm was sent to a.lab; its session and its history entry are a.lab's."""
    entries = []
    monkeypatch.setattr(config_commits, "record", lambda **entry: entries.append(entry))
    monkeypatch.setattr(event_manager, "emit", lambda *args: None)
    monkeypatch.setattr("vyos_service.saved_config.read_saved_config", lambda service, running: None)
    old.config.commit_confirm_enabled = True
    cast(Any, old.device).show = lambda path=None: _config()

    class _Posted:
        status_code = 200

        @staticmethod
        def json():
            return {"success": True, "data": "", "error": None}

    held = _Held(_Posted())
    monkeypatch.setattr("vyos_service.api_cert.post", held)
    commit = _thread(lambda: old.execute_batch(_Batch()).status)
    retired = None
    try:
        assert held.begun.wait(5)
        retired = _thread(lambda: retire_session_service(ROW))
        retired.join(0.3)
        assert retired.is_alive()
    finally:
        held.let_go.set()
        commit.join(5)
        if retired is not None:
            retired.join(5)

    assert commit.outcome == 200 and old.retired is True
    session = commit_confirm_state._active_on("a.lab:443")
    assert session is not None and session.device_key == "a.lab:443"
    assert [(entry["device_key"], entry["confirm_until"]) for entry in entries] == [("a.lab:443", session.expires_at)]


def test_retiring_waits_while_an_answer_is_being_recorded(old, monkeypatch):
    """A read that the router answered in time is recorded whole before the service is retired."""
    held = _Held(None)
    monkeypatch.setattr(commit_confirm_state, "note_router_config", held)
    _answers(old, _config('{"system": {"host-name": "a"}}'))
    read = _thread(lambda: old.get_full_config(refresh=True))
    retired = None
    try:
        assert held.begun.wait(5)
        retired = _thread(lambda: retire_session_service(ROW))
        retired.join(0.3)
        assert retired.is_alive() and old.retired is False
    finally:
        held.let_go.set()
        read.join(5)
        if retired is not None:
            retired.join(5)

    assert read.outcome == {"system": {"host-name": "a"}}
    assert old.retired is True and not retired.is_alive()


def test_retiring_waits_while_a_refusal_is_being_recorded(old, monkeypatch):
    """A 401 that came in time un-verifies the row before the service is retired, not after."""
    held = _Held(None)
    monkeypatch.setattr(device_keys, "rejected", held)
    _answers(old, _refusal())
    read = _thread(lambda: old.get_full_config(refresh=True))
    retired = None
    try:
        assert held.begun.wait(5)
        retired = _thread(lambda: retire_session_service(ROW))
        retired.join(0.3)
        assert retired.is_alive() and old.retired is False
    finally:
        held.let_go.set()
        read.join(5)
        if retired is not None:
            retired.join(5)

    assert old.retired is True and not retired.is_alive()


def test_a_retire_waits_for_a_request_that_is_getting_its_service(monkeypatch):
    """The request's check and its registration are one step: the service it builds is retired too."""
    held = _Held(None)
    build = _device_config
    monkeypatch.setattr("session_vyos_service._device_config", lambda row: (held(), build(row))[1])
    request = _thread(lambda: get_session_vyos_service(_request(_row(read=device_keys.read_time()))))
    retired = None
    try:
        assert held.begun.wait(5)
        retired = _thread(lambda: retire_session_service(ROW))
        retired.join(0.3)
        assert retired.is_alive()
    finally:
        held.let_go.set()
        request.join(5)
        if retired is not None:
            retired.join(5)

    assert request.outcome.retired is True and cached_session_service(ROW) is None


def test_a_retire_waits_for_a_request_that_is_noting_the_rows_router(monkeypatch):
    """The request's check and its note are one step: the row is dropped after the note, not before."""
    held = _Held(None)
    note = device_keys.note
    monkeypatch.setattr(device_keys, "note", lambda *args: (held(), note(*args))[1])
    request = _thread(lambda: require_session_instance(_request(_row(read=device_keys.read_time()))))
    retired = None
    try:
        assert held.begun.wait(5)
        retired = _thread(lambda: retire_session_service(ROW))
        retired.join(0.3)
        assert retired.is_alive()
    finally:
        held.let_go.set()
        request.join(5)
        if retired is not None:
            retired.join(5)

    assert device_keys.candidate_key(ROW) == ROW


def test_dropping_a_row_does_not_disturb_the_other_rows_of_its_router(old):
    """Another row's write on the same router judges its own read as before."""
    get = _other("row-q", "a.lab")
    assert device_keys.candidate_key("row-q") == "a.lab:443"
    with device_keys.writing("row-q"):
        mark = device_keys.read_mark("row-q")
        retire_session_service(ROW)
        assert device_keys.undisturbed(mark)
    assert get.retired is False


def test_a_read_through_a_row_that_was_dropped_before_is_judged_as_any_other(old):
    retire_session_service(ROW)
    get_session_vyos_service(_request(_row(host="b.lab", key="k-new", read=device_keys.read_time())))
    require_session_instance(_request(_row(host="b.lab", key="k-new", read=device_keys.read_time())))
    device_keys.verified(ROW)

    mark = device_keys.read_mark(ROW)

    assert device_keys.undisturbed(mark)
    retire_session_service(ROW)
    assert not device_keys.undisturbed(mark)  # and dropped again, it is no longer the row's


def test_a_retire_that_another_overtook_leaves_the_new_service_alone(old, monkeypatch):
    """Two retires of one row: the second to end finds a new service in place, for the new settings."""
    retire = old.retire

    def overtaken():
        retire()
        # The other retire ends first,
        device_keys.forget(ROW)
        _session_device_registry.unregister(ROW)
        # and a request with the new row gets its service.
        made.append(get_session_vyos_service(_request(_row(host="b.lab", key="k-new", read=device_keys.read_time()))))

    made: List[VyOSService] = []
    monkeypatch.setattr(old, "retire", overtaken)

    retire_session_service(ROW)

    (new,) = made
    assert cached_session_service(ROW) is new and new.retired is False
    assert device_keys.candidate_key(ROW) == "b.lab:443"


@pytest.mark.parametrize(
    "write",
    [
        lambda old: old.commit_operations(OPS),
        lambda old: old.load_config_file("/config/archive/x"),
        lambda old: old.config_file_save(),
    ],
    ids=["commit", "load", "save"],
)
def test_a_write_that_waited_for_the_router_while_the_service_was_retired_is_not_sent(old, write):
    """Retired or not is decided once the write has the router, not before it waits for it."""
    sent = []
    cast(Any, old.device).configure_multiple_op = lambda op_path=None: sent.append(op_path)
    cast(Any, old.device).config_file_save = lambda file=None: sent.append(file)
    cast(Any, old.device).config_file_load = lambda file=None: sent.append(file)
    with device_keys.router_write_lock("a.lab:443"):
        waiting = _thread(lambda: write(old))
        waiting.join(0.3)
        assert waiting.is_alive()
        old.retire()
    waiting.join(5)

    assert isinstance(waiting.outcome, HTTPException)
    assert (waiting.outcome.status_code, waiting.outcome.detail) == (409, SETTINGS_CHANGED)
    assert sent == []


def test_the_check_and_the_drop_that_end_a_retire_are_one_step(old):
    """Under the lock of the requests: what is registered is looked at and dropped in one go."""
    with _lock:
        retiring = _thread(lambda: retire_marked([(ROW, old)]))
        assert _until(lambda: old.retired)
        retiring.join(0.3)
        assert retiring.is_alive() and cached_session_service(ROW) is old
        # Another service takes the place meanwhile: the retire, which looks only now, leaves it.
        _session_device_registry.unregister(ROW)
        new = _session_device_registry.register(
            ROW, VyOSDeviceConfig(hostname="b.lab", apikey="k-new", version="1.5", instance_id=ROW),
        )
    retiring.join(5)

    assert not retiring.is_alive() and cached_session_service(ROW) is new


def test_a_retired_service_starts_no_write(old):
    sent = []
    cast(Any, old.device).configure_multiple_op = lambda op_path=None: sent.append(op_path)
    cast(Any, old.device).config_file_save = lambda file=None: sent.append(file)
    cast(Any, old.device).config_file_load = lambda file=None: sent.append(file)
    retire_session_service(ROW)

    def staged_save():
        token = candidate_state.staging_feature.set("system")
        try:
            return old.execute_batch(_Batch())
        finally:
            candidate_state.staging_feature.reset(token)

    for write in (
        lambda: old.execute_batch(_Batch()),
        staged_save,
        lambda: old.execute_batch_with_confirm(_Batch(), ROW),
        lambda: old.commit_operations(OPS),
        lambda: old.commit_staged(["c1"]),
        lambda: old.confirm_commit(ROW),
        lambda: old.load_config_file("/config/archive/x"),
        lambda: old.config_file_save(),
        lambda: old.config_file_save(file="/config/other.boot"),
    ):
        with pytest.raises(HTTPException) as refused:
            write()
        assert _settings_changed(refused)
    assert sent == []


def test_a_config_read_before_the_row_was_dropped_is_not_judged_as_the_rows_afterwards(old):
    """The banner reads the router, then reconciles under the row: not across a change of the row."""
    mark = device_keys.read_mark(ROW)
    assert device_keys.undisturbed(mark)

    retire_session_service(ROW)

    assert not device_keys.undisturbed(mark)


# ---------------------------------------------------------------------------
# Requests around the change
# ---------------------------------------------------------------------------


def test_a_request_that_read_the_row_before_the_change_is_refused_and_notes_nothing(old):
    before = device_keys.read_time()
    retire_session_service(ROW)

    for use in (require_session_instance, get_session_vyos_service):
        with pytest.raises(HTTPException) as refused:
            use(_request(_row(read=before)))
        assert _settings_changed(refused)
    assert device_keys.candidate_key(ROW) == ROW  # the old host is not noted again
    assert cached_session_service(ROW) is None  # and no service is built for it


def test_a_request_that_read_the_row_after_the_change_gets_a_service_for_the_new_settings(old):
    retire_session_service(ROW)

    new = get_session_vyos_service(_request(_row(host="b.lab", key="k-new", read=device_keys.read_time())))

    assert new is not old and new.retired is False
    assert (new.config.hostname, new.config.apikey) == ("b.lab", "k-new")
    assert device_keys.candidate_key(ROW) == "b.lab:443"


def test_a_row_retired_while_its_request_is_admitted_gets_no_service(old, monkeypatch):
    """Retired between the request's two checks: the lookup and the registration have their own."""
    before = device_keys.read_time()
    monkeypatch.setattr(config_revisions, "begin_request", lambda request: retire_session_service(ROW))

    with pytest.raises(HTTPException) as refused:
        get_session_vyos_service(_request(_row(read=before)))

    assert _settings_changed(refused)
    assert cached_session_service(ROW) is None and device_keys.candidate_key(ROW) == ROW


DIFFERING = {
    "another-host": {"host": "b.lab"}, "same-host-new-key": {"key": "k-new"}, "port": {"port": 8443},
    "protocol": {"protocol": "http"}, "verify-ssl": {"verify_ssl": True}, "version": {"vyos_version": "1.4"},
    "timeout": {"timeout": 30}, "commit-confirm": {"commit_confirm_enabled": True},
    "commit-confirm-minutes": {"commit_confirm_minutes": 9},
}


@pytest.mark.parametrize("changed", list(DIFFERING.values()), ids=list(DIFFERING))
def test_a_row_that_differs_from_the_service_in_use_is_refused_and_the_service_stays(old, unasked, changed):
    """A change just committed, its service about to be retired; or a row from before a change."""
    for use in (require_session_instance, get_session_vyos_service):
        with pytest.raises(HTTPException) as refused:
            use(_request(_row(**changed, read=device_keys.read_time())))
        assert _settings_changed(refused)
    unasked.clock[0] += UNRETIRED_SECONDS - 0.1

    with pytest.raises(HTTPException):
        get_session_vyos_service(_request(_row(**changed, read=device_keys.read_time())))

    assert unasked == []  # which of the two is the newer is not known: nothing is retired for it
    assert cached_session_service(ROW) is old and old.retired is False
    # The row still names the router the service in use talks to.
    assert device_keys.candidate_key(ROW) == "a.lab:443"
    # And a row with the service's settings is served as before, which ends the count.
    assert get_session_vyos_service(_request(_row(read=device_keys.read_time()))) is old
    assert _differing == {}


def test_rows_that_keep_differing_have_the_service_retired_as_its_retire_was_lost(old, unasked):
    new_row = lambda: _row(host="b.lab", key="k-new", read=device_keys.read_time())  # noqa: E731
    with pytest.raises(HTTPException):
        get_session_vyos_service(_request(new_row()))
    unasked.clock[0] += UNRETIRED_SECONDS

    for _ in range(3):
        with pytest.raises(HTTPException) as refused:
            get_session_vyos_service(_request(new_row()))
        assert _settings_changed(refused)

    assert len(unasked) == 1 and _retiring == {ROW}  # once, however many requests come meanwhile
    assert cached_session_service(ROW) is old and old.retired is False
    unasked[0]()
    assert old.retired is True and _retiring == set() and _differing == {}
    new = get_session_vyos_service(_request(new_row()))
    assert new is not old and (new.config.hostname, new.retired) == ("b.lab", False)


def test_the_time_rows_differed_from_one_service_does_not_count_against_the_next(old, unasked):
    with pytest.raises(HTTPException):
        get_session_vyos_service(_request(_row(host="b.lab", read=device_keys.read_time())))
    unasked.clock[0] += UNRETIRED_SECONDS
    _session_device_registry.unregister(ROW)
    _session_device_registry.register(ROW, VyOSDeviceConfig(hostname="b.lab", apikey="k", version="1.5", instance_id=ROW))

    with pytest.raises(HTTPException):
        get_session_vyos_service(_request(_row(host="c.lab", read=device_keys.read_time())))

    assert unasked == []


@pytest.mark.parametrize("gone", [retire_session_service, _session_device_registry.unregister], ids=["retired", "no-service"])
def test_what_was_seen_to_differ_is_forgotten_with_the_service(old, unasked, gone):
    with pytest.raises(HTTPException):
        get_session_vyos_service(_request(_row(host="b.lab", read=device_keys.read_time())))
    assert ROW in _differing

    gone(ROW)
    if gone is retire_session_service:
        assert _differing == {}  # at once: a deleted row has no later request
    get_session_vyos_service(_request(_row(host="b.lab", read=device_keys.read_time())))

    assert _differing == {}


def test_the_unasked_retire_is_of_the_service_that_differed_and_no_other(old):
    retire_session_service(ROW)
    new = get_session_vyos_service(_request(_row(host="b.lab", key="k-new", read=device_keys.read_time())))
    changes = device_keys.read_time()

    _retire_unasked(ROW, old)  # late: the service it was started for is gone already

    assert cached_session_service(ROW) is new and new.retired is False
    assert device_keys.read_time() == changes  # and no request in flight is refused for it


def test_an_unasked_retire_that_failed_is_tried_again_when_rows_have_differed_that_long_again(old, unasked, monkeypatch):
    def differing():
        with pytest.raises(HTTPException):
            get_session_vyos_service(_request(_row(host="b.lab", read=device_keys.read_time())))

    def broken():
        raise RuntimeError("no")

    monkeypatch.setattr(old, "retire", broken)
    differing()
    unasked.clock[0] += UNRETIRED_SECONDS
    differing()
    unasked.pop()()

    differing()
    assert unasked == [] and _retiring == set()
    unasked.clock[0] += UNRETIRED_SECONDS
    differing()
    assert len(unasked) == 1


def test_an_unasked_retire_leaves_the_count_of_another_service(old, unasked):
    with pytest.raises(HTTPException):
        get_session_vyos_service(_request(_row(host="b.lab", read=device_keys.read_time())))
    seen = dict(_differing)

    _retire_unasked(ROW, VyOSService(VyOSDeviceConfig(hostname="z.lab", apikey="k", version="1.5")))

    assert _differing == seen and seen


def test_the_unasked_retire_does_not_run_on_the_requests_thread(old, monkeypatch):
    monkeypatch.setattr("session_vyos_service.UNRETIRED_SECONDS", 0.0)
    ran: List[int] = []
    retire = old.retire
    monkeypatch.setattr(old, "retire", lambda: (ran.append(threading.get_ident()), retire())[1])

    with pytest.raises(HTTPException):
        get_session_vyos_service(_request(_row(host="b.lab", read=device_keys.read_time())))

    assert _until(lambda: cached_session_service(ROW) is None and not _retiring)
    assert old.retired is True and ran and ran[0] != threading.get_ident()


def test_a_retire_that_cannot_be_started_is_started_by_a_later_request(old, monkeypatch):
    monkeypatch.setattr("session_vyos_service.UNRETIRED_SECONDS", 0.0)
    started: List[Any] = []

    def no_thread(work):
        raise RuntimeError("can't start new thread")

    monkeypatch.setattr("session_vyos_service._in_background", no_thread)
    with pytest.raises(HTTPException) as refused:
        get_session_vyos_service(_request(_row(host="b.lab", read=device_keys.read_time())))
    assert _settings_changed(refused) and _retiring == set()

    monkeypatch.setattr("session_vyos_service._in_background", started.append)
    with pytest.raises(HTTPException):
        get_session_vyos_service(_request(_row(host="b.lab", read=device_keys.read_time())))
    assert len(started) == 1


def test_a_service_being_retired_is_given_to_nobody(old):
    old.retire()  # retired, and its unregistering is a moment away

    with pytest.raises(HTTPException) as refused:
        get_session_vyos_service(_request(_row(read=device_keys.read_time())))

    assert _settings_changed(refused)


def test_a_row_that_cannot_make_a_service_is_compared_by_its_router(old, unasked):
    plain = {"id": ROW, "host": "A.LAB", "port": 443, "api_key": "not-wrapped"}
    assert require_session_instance(_request(plain)) is plain

    with pytest.raises(HTTPException) as refused:
        require_session_instance(_request({**plain, "host": "b.lab"}))
    assert _settings_changed(refused) and device_keys.candidate_key(ROW) == "a.lab:443"


def test_building_a_service_that_cannot_be_built_is_a_500(monkeypatch):
    def broken(self, config):
        raise ValueError("hostname must be at least 3 characters")

    monkeypatch.setattr(VyOSService, "__init__", broken)

    with pytest.raises(HTTPException) as failed:
        get_session_vyos_service(_request(_row()))

    assert (failed.value.status_code, failed.value.detail) == (500, "Internal server error")


def test_the_middleware_takes_the_read_time_before_it_reads_the_row(old):
    """A row read while its change is being committed is told from one read after it."""

    async def resolve(self, conn, user_id, user_site_role, instance_id):
        retire_session_service(ROW)  # the row is changed while this request reads it
        return {
            "instance_id": ROW, "instance_name": "edge", "host": "a.lab", "port": 443, "api_key": "k-old",
            "is_active": True, "site_id": "site-1", "site_name": "lab", "org_id": None,
            "vyos_version": "1.5", "protocol": "https", "verify_ssl": False, "commit_confirm_enabled": False,
            "commit_confirm_minutes": 5, "timeout": 10,
        }

    async def handler(request):
        seen.append(request.state.instance)
        return "answered"

    seen: List[dict] = []
    middleware = SessionMiddleware(app=None)
    middleware._resolve_instance_for_user = resolve.__get__(middleware)
    request = SimpleNamespace(
        url=SimpleNamespace(path="/vyos/ntp/config"), headers={"X-VyOS-Instance-Id": ROW},
        app=SimpleNamespace(state=SimpleNamespace(db_pool=_Pool([]))),
        state=SimpleNamespace(user={"id": "u1"}, auth_method="api_token"),
    )
    before = device_keys.read_time()

    assert asyncio.run(middleware.dispatch(cast(Any, request), handler)) == "answered"

    (instance,) = seen
    assert instance[device_keys.ROW_READ] == before
    with pytest.raises(HTTPException) as refused:
        require_session_instance(_request(instance))
    assert _settings_changed(refused)


def test_a_row_with_the_same_settings_gets_the_service_in_use(old):
    assert get_session_vyos_service(_request(_row(read=device_keys.read_time()))) is old


def test_another_rows_change_does_not_refuse_this_row(old):
    before = device_keys.read_time()
    device_keys.row_changed("row-other")

    assert get_session_vyos_service(_request(_row(read=before))) is old


# ---------------------------------------------------------------------------
# The instance routes retire after their change is committed
# ---------------------------------------------------------------------------


class _Pool:
    """A pool whose one connection says when its transaction ends and when it is given back."""

    def __init__(self, order: List[str]) -> None:
        self.order = order

    def acquire(self):
        return self._Scope(self.order, "released")

    class _Scope:
        def __init__(self, order: List[str], ended: str, failed: str = "") -> None:
            self.order, self.ended, self.failed = order, ended, failed or ended

        async def __aenter__(self):
            return self

        async def __aexit__(self, kind, *exc):
            self.order.append(self.ended if kind is None else self.failed)
            return False

        def transaction(self):
            return _Pool._Scope(self.order, "committed", "rolled back")

        async def execute(self, query, *args):
            return None

        async def fetchval(self, query, *args):
            return "ADMIN"


def _admin_request(order: List[str]) -> Any:
    return SimpleNamespace(
        app=SimpleNamespace(state=SimpleNamespace(db_pool=_Pool(order))),
        state=SimpleNamespace(user=None, org=None, user_role="ADMIN"),
    )


def _handle(request: Any, order: List[str], fail: bool = False) -> None:
    async def handler():
        async with org_scope._handler_conn(request, None):
            session_router._retire_once_committed(request, ["row-1", "row-2", "row-1"])
            order.append("changed")
            if fail:
                raise HTTPException(status_code=400, detail="no")

    asyncio.run(handler())


def _marking(monkeypatch, order: List[str]) -> None:
    def mark(instance_ids):
        order.append("marked " + " ".join(instance_ids))
        return list(instance_ids)

    monkeypatch.setattr(session_router, "mark_changed", mark)
    monkeypatch.setattr(session_router, "retire_marked", lambda marked: order.append("retired " + " ".join(marked)))


def test_changed_instances_are_retired_together_after_the_commit(monkeypatch):
    order: List[str] = []
    _marking(monkeypatch, order)

    _handle(_admin_request(order), order)

    # All the rows in one go, the moment the change is committed; the waiting comes after.
    assert order == ["changed", "committed", "released", "marked row-1 row-2 row-1", "retired row-1 row-2 row-1"]


def test_nothing_is_retired_when_the_change_was_rolled_back(monkeypatch):
    order: List[str] = []
    _marking(monkeypatch, order)
    request = _admin_request(order)

    with pytest.raises(HTTPException):
        _handle(request, order, fail=True)

    assert order == ["changed", "rolled back", "released"]
    # And it does not wait for the request's next unit of work either.
    order.clear()
    asyncio.run(_nothing(request))
    assert order == ["committed", "released"]


async def _nothing(request: Any) -> None:
    async with org_scope._handler_conn(request, None):
        pass


INSTANCE = "inst-1"  # the row the instance routes' fake connection holds


STORED = {
    "id": INSTANCE, "siteId": "site-1", "name": "edge", "description": None, "host": "192.0.2.1", "port": 443,
    "protocol": "https", "verifySsl": False, "vyosVersion": "1.5", "isActive": True, "sshPort": 22,
    "sshUsername": None, "sshKeyConfigured": False, "commitConfirmEnabled": False, "commitConfirmMinutes": 5,
    "timeout": 10, "createdAt": "2026-01-01T00:00:00Z", "updatedAt": "2026-01-01T00:00:00Z",
}
COLUMN_OF = {
    "host": "host", "port": "port", "protocol": "protocol", "verify_ssl": "verifySsl", "vyos_version": "vyosVersion",
    "timeout": "timeout", "commit_confirm_enabled": "commitConfirmEnabled",
    "commit_confirm_minutes": "commitConfirmMinutes", "name": "name", "description": "description",
    "ssh_port": "sshPort", "is_active": "isActive",
}


class _Instances:
    """The one stored instance row; an update answers with the row as edited."""

    def __init__(self) -> None:
        self.edit: dict = {}

    async def fetchval(self, query, *args):
        return "ADMIN" if "FROM users" in query else "org-1"

    async def fetchrow(self, query, *args):
        if query.lstrip().startswith("UPDATE"):
            return {**STORED, **{COLUMN_OF[field]: value for field, value in self.edit.items() if field in COLUMN_OF}}
        # Only the columns the query names: the route compares what it selected.
        named = re.findall(r'i\."?(\w+)"?', query.split(" FROM ")[0])
        return {**{column: STORED[column] for column in named}, "org_id": "org-1"}

    async def execute(self, query, *args):
        return "DELETE 1"


@pytest.fixture
def routes(monkeypatch):
    """The instance routes on a fake connection, with the row's service registered."""

    async def allowed(*args, **kwargs):
        return None

    monkeypatch.setattr(session_router, "assert_row_in_acting_org", allowed)
    monkeypatch.setattr(session_router, "forget_replaced_router_pin", allowed)
    service = _session_device_registry.register(
        INSTANCE, VyOSDeviceConfig(hostname="192.0.2.1", apikey="k", version="1.5", instance_id=INSTANCE),
    )
    device_keys.verified(INSTANCE)
    request = cast(Any, SimpleNamespace(state=SimpleNamespace(user={"id": "admin"})))
    return SimpleNamespace(conn=_Instances(), service=service, request=request)


def run_after_commit(request: Any) -> None:
    """What the handler's unit of work does once it has committed (org_scope.after_commit)."""
    for done in org_scope._take_after_commit(request):
        asyncio.run(done())


def _update(routes, **fields) -> None:
    routes.conn.edit = fields
    body = session_router.InstanceUpdateRequest(**fields)
    asyncio.run(session_router.update_instance(routes.request, INSTANCE, body, cast(Any, routes.conn)))


@pytest.mark.parametrize(
    "fields",
    [
        {"host": "192.0.2.9", "api_key": "k"}, {"port": 8443, "api_key": "k"}, {"protocol": "http", "api_key": "k"},
        {"verify_ssl": True}, {"vyos_version": "1.4"}, {"timeout": 30}, {"commit_confirm_enabled": True},
        {"commit_confirm_minutes": 9}, {"api_key": "k-new"},
    ],
    ids=[
        "host", "port", "protocol", "verify-ssl", "version", "timeout", "commit-confirm",
        "commit-confirm-minutes", "api-key",
    ],
)
def test_an_update_of_what_the_service_is_built_from_retires_it_once_committed(routes, fields):
    _update(routes, **fields)

    # Not before the commit: every request still reads the old row.
    assert routes.service.retired is False and cached_session_service(INSTANCE) is routes.service
    assert device_keys.key_for(INSTANCE) == "192.0.2.1:443"
    run_after_commit(routes.request)
    assert routes.service.retired is True and cached_session_service(INSTANCE) is None
    assert device_keys.key_for(INSTANCE) == INSTANCE


def test_an_update_of_anything_else_leaves_the_service_in_use(routes):
    _update(routes, name="edge-renamed", description="the edge", ssh_port=2222, is_active=True)

    run_after_commit(routes.request)
    assert routes.service.retired is False and cached_session_service(INSTANCE) is routes.service
    assert device_keys.key_for(INSTANCE) == "192.0.2.1:443"


def test_a_deleted_instance_has_its_service_retired_once_committed(routes):
    asyncio.run(session_router.delete_instance(routes.request, INSTANCE, cast(Any, routes.conn)))

    assert routes.service.retired is False and device_keys.key_for(INSTANCE) == "192.0.2.1:443"
    run_after_commit(routes.request)
    assert routes.service.retired is True and cached_session_service(INSTANCE) is None
    assert device_keys.key_for(INSTANCE) == INSTANCE


def _other(instance_id: str, host: str = "c.lab") -> VyOSService:
    """Another row with its service, in use and verified on ``host``."""
    service = _session_device_registry.register(
        instance_id, VyOSDeviceConfig(hostname=host, apikey="k", version="1.5", instance_id=instance_id),
    )
    device_keys.verified(instance_id)
    return service


def test_one_instance_that_cannot_be_retired_does_not_keep_the_others(old, monkeypatch):
    def broken():
        raise RuntimeError("no")

    monkeypatch.setattr(_other("row-0"), "retire", broken)

    before = device_keys.read_time()

    retire_marked(mark_changed(["row-0", ROW, ROW]))

    assert old.retired is True and cached_session_service(ROW) is None
    assert device_keys.read_time() == before + 2  # each row once
    assert cached_session_service("row-0") is not None  # and that one stays as it was


def test_the_services_to_retire_are_taken_before_a_thread_is_waited_for(old, monkeypatch):
    """However late the retire gets a thread, a service built from the new row meanwhile is not its."""
    made: List[Any] = []

    async def late(work, *args):
        retire_session_service(ROW, only=old)  # rows differed for long enough (_admit)
        read = device_keys.read_time()
        made.append((get_session_vyos_service(_request(_row(host="b.lab", key="k-new", read=read))), read))
        return work(*args)

    monkeypatch.setattr(session_router, "run_in_threadpool", late)
    request = cast(Any, SimpleNamespace(state=SimpleNamespace()))

    session_router._retire_once_committed(request, [ROW])
    run_after_commit(request)

    ((new, read),) = made
    assert old.retired is True and cached_session_service(ROW) is new and new.retired is False
    assert get_session_vyos_service(_request(_row(host="b.lab", key="k-new", read=read))) is new


def test_a_service_that_took_the_place_while_another_instance_was_waited_for_is_left_alone(old, monkeypatch):
    """The retire of several rows is of the services from before the change, however long it takes."""
    first = _other("row-0")
    retire = first.retire
    made: List[Any] = []

    def slow():
        # While this one waits for its write, the row after it is retired for differing (_admit),
        retire_session_service(ROW, only=old)
        # and a request with the new row gets its service.
        read = device_keys.read_time()
        made.append((get_session_vyos_service(_request(_row(host="b.lab", key="k-new", read=read))), read))
        retire()

    monkeypatch.setattr(first, "retire", slow)

    retire_marked(mark_changed(["row-0", ROW]))

    ((new, read),) = made
    assert first.retired is True and old.retired is True
    assert cached_session_service(ROW) is new and new.retired is False
    assert device_keys.candidate_key(ROW) == "b.lab:443"
    # A request that read the new row meanwhile is not refused either.
    assert get_session_vyos_service(_request(_row(host="b.lab", key="k-new", read=read))) is new


def test_what_waits_for_the_commit_runs_each_though_one_fails_and_though_the_request_is_cancelled():
    order: List[str] = []
    request = _admin_request(order)

    async def failing():
        order.append("first")
        raise RuntimeError("no")

    async def slow():
        await asyncio.sleep(0.05)
        order.append("second")

    async def handler():
        async with org_scope._handler_conn(request, None):
            org_scope.after_commit(request, failing)
            org_scope.after_commit(request, slow)

    async def cancelled_after_the_commit():
        task = asyncio.ensure_future(handler())
        for _ in range(1000):
            if "first" in order:
                break
            await asyncio.sleep(0)
        assert "first" in order
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        assert order[-1] == "first"  # the request is gone; the rest goes on without it
        await asyncio.sleep(0.2)

    asyncio.run(cancelled_after_the_commit())

    assert order == ["committed", "released", "first", "second"]
