"""A service is retired when its instance row gets other connection settings or is deleted.

Before, the service built for the old settings went on answering whoever
still held it: a late answer verified or refused the row on its new router,
a commit in flight was recorded under the router the row named by then, and a
request that had read the row before the change built the old service again.
"""

import asyncio
import inspect
import threading
from types import SimpleNamespace
from typing import Any, List, cast

import pytest
from fastapi import HTTPException
from pyvyos.core.rest_client import ApiResponse

import commit_confirm_state
import config_commits
import config_revisions
import device_keys
import org_scope
from events.event_manager import event_manager
from routers.session import session as session_router
from session_vyos_service import (
    cached_session_service,
    clear_session_cache,
    get_session_vyos_service,
    require_session_instance,
)
from vyos_service import SETTINGS_CHANGED, VyOSService

ROW = "row-a"
OPS = [{"op": "set", "path": ["system", "host-name", "edge"]}]


class _Key:
    """As the session middleware wraps the API key."""

    def __init__(self, value: str) -> None:
        self.value = value


def _row(host="a.lab", key="k-old", read=None) -> dict:
    row = {"id": ROW, "host": host, "port": 443, "api_key": _Key(key)}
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


# ---------------------------------------------------------------------------
# What a retired service still answers
# ---------------------------------------------------------------------------


def test_clearing_the_cache_retires_the_service_and_drops_the_row(old):
    clear_session_cache(ROW)

    assert old._retired is True
    assert cached_session_service(ROW) is None
    assert device_keys.key_for(ROW) == ROW and device_keys.candidate_key(ROW) == ROW


def test_a_retired_service_reads_no_config_not_even_its_cached_one(old):
    reads = _answers(old, _config(), _config())
    old.get_full_config(refresh=True)
    clear_session_cache(ROW)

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
        clear_session_cache(ROW)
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
        clear_session_cache(ROW)
        device_keys.note(ROW, "b.lab", 443, "org-1")
        device_keys.verified(ROW)
        return {"system": {"host-name": "a"}}

    monkeypatch.setattr(old, "_read_router_config", read_then_moved)

    with pytest.raises(HTTPException) as refused:
        old.get_full_config()

    assert _settings_changed(refused) and named == []


def test_a_late_answer_does_not_verify_a_row_that_kept_its_host_and_got_another_key(old):
    def answered_late(path=None):
        clear_session_cache(ROW)
        device_keys.note(ROW, "a.lab", 443, "org-1")  # the same router, a key that has not worked yet
        return _config()

    cast(Any, old.device).show = answered_late

    with pytest.raises(HTTPException):
        old.get_full_config(refresh=True)

    assert device_keys.key_for(ROW) == ROW


@pytest.mark.parametrize("new_host", ["b.lab", "a.lab"], ids=["another-host", "same-host-new-key"])
def test_a_late_refusal_of_the_old_key_does_not_unverify_the_row(old, new_host):
    def refused_late(path=None):
        clear_session_cache(ROW)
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


def test_retiring_waits_for_a_commit_in_flight_which_is_recorded_on_its_own_router(old, monkeypatch):
    sent, release, entries = threading.Event(), threading.Event(), []
    monkeypatch.setattr(config_commits, "record", lambda **entry: entries.append(entry))
    monkeypatch.setattr(event_manager, "emit", lambda *args: None)
    _answers(old, _config(), _config())

    def configure(op_path=None):
        sent.set()
        assert release.wait(5)
        return ApiResponse(status=200, request={}, result={}, error="")

    cast(Any, old.device).configure_multiple_op = configure
    outcome = {}
    commit = threading.Thread(target=lambda: outcome.update(status=old.execute_batch(_Batch()).status))
    commit.start()
    assert sent.wait(5)

    cleared = threading.Thread(target=clear_session_cache, args=(ROW,))
    cleared.start()
    cleared.join(0.3)
    # The row is still the old router's while its commit runs.
    assert cleared.is_alive() and old._retired is False
    assert device_keys.key_for(ROW) == "a.lab:443"

    release.set()
    commit.join(5)
    cleared.join(5)

    assert outcome == {"status": 200} and not cleared.is_alive()
    assert [(entry["status"], entry["device_key"]) for entry in entries] == [("applied", "a.lab:443")]
    assert old._retired is True and device_keys.key_for(ROW) == ROW


def test_a_retired_service_starts_no_write(old):
    sent = []
    cast(Any, old.device).configure_multiple_op = lambda op_path=None: sent.append(op_path)
    clear_session_cache(ROW)

    for write in (
        lambda: old.execute_batch(_Batch()),
        lambda: old.commit_operations(OPS),
        lambda: old.commit_staged(["c1"]),
        lambda: old.confirm_commit(ROW),
        lambda: old.load_config_file("/config/archive/x"),
        lambda: old.config_file_save(),
    ):
        with pytest.raises(HTTPException) as refused:
            write()
        assert _settings_changed(refused)
    assert sent == []


# ---------------------------------------------------------------------------
# Requests around the change
# ---------------------------------------------------------------------------


def test_a_request_that_read_the_row_before_the_change_is_refused_and_notes_nothing(old):
    before = device_keys.read_time()
    clear_session_cache(ROW)

    for use in (require_session_instance, get_session_vyos_service):
        with pytest.raises(HTTPException) as refused:
            use(_request(_row(read=before)))
        assert _settings_changed(refused)
    assert device_keys.candidate_key(ROW) == ROW  # the old host is not noted again
    assert cached_session_service(ROW) is None  # and no service is built for it


def test_a_request_that_read_the_row_after_the_change_gets_a_service_for_the_new_settings(old):
    clear_session_cache(ROW)

    new = get_session_vyos_service(_request(_row(host="b.lab", key="k-new", read=device_keys.read_time())))

    assert new is not old and new._retired is False
    assert (new.config.hostname, new.config.apikey) == ("b.lab", "k-new")
    assert device_keys.candidate_key(ROW) == "b.lab:443"


@pytest.mark.parametrize(
    "changed",
    [{"host": "b.lab"}, {"key": "k-new"}],
    ids=["another-host", "same-host-new-key"],
)
def test_the_new_row_is_refused_until_the_old_service_is_retired(old, changed):
    """The change is committed; the service for the old settings is retired a moment later."""
    new_row = _row(**changed, read=device_keys.read_time())

    with pytest.raises(HTTPException) as refused:
        get_session_vyos_service(_request(new_row))

    assert _settings_changed(refused)
    assert cached_session_service(ROW) is old
    # The row still names the router the service in use talks to.
    assert device_keys.candidate_key(ROW) == "a.lab:443"

    clear_session_cache(ROW)
    assert get_session_vyos_service(_request(_row(**changed, read=device_keys.read_time()))) is not old


def test_a_row_with_the_same_settings_gets_the_service_in_use(old):
    assert get_session_vyos_service(_request(_row(read=device_keys.read_time()))) is old


def test_another_rows_change_does_not_refuse_this_row(old):
    before = device_keys.read_time()
    device_keys.forget("row-other")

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


def test_changed_instances_are_cleared_once_each_after_the_commit(monkeypatch):
    order: List[str] = []
    monkeypatch.setattr(session_router, "clear_session_cache", lambda instance_id: order.append(f"cleared {instance_id}"))

    _handle(_admin_request(order), order)

    assert order == ["changed", "committed", "released", "cleared row-1", "cleared row-2"]


def test_nothing_is_cleared_when_the_change_was_rolled_back(monkeypatch):
    order: List[str] = []
    monkeypatch.setattr(session_router, "clear_session_cache", lambda instance_id: order.append(f"cleared {instance_id}"))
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


@pytest.mark.parametrize("name", ["delete_site", "create_instance", "update_instance", "delete_instance", "restore_backup"])
def test_no_route_that_changes_instances_clears_before_its_commit(name):
    source = inspect.getsource(getattr(session_router, name))

    assert "_retire_once_committed(request, " in source
    assert "clear_session_cache(" not in source
