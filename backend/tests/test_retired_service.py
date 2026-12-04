"""A service is retired when its instance row gets other connection settings or is deleted.

Before, the service built for the old settings went on answering whoever
still held it: a late answer verified or refused the row on its new router,
a commit in flight was recorded under the router the row named by then, and a
request that had read the row before the change built the old service again.
"""

import asyncio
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
import session_vyos_service
import vyos_service
from events.event_manager import event_manager
from routers.session import session as session_router
from tests import test_commit_confirm_version as instance_routes
from middleware.session import SessionMiddleware

cached_session_service = session_vyos_service.cached_session_service
get_session_vyos_service = session_vyos_service.get_session_vyos_service
require_session_instance = session_vyos_service.require_session_instance
retire_session_service = session_vyos_service.retire_session_service
SETTINGS_CHANGED = vyos_service.SETTINGS_CHANGED
VyOSDeviceConfig, VyOSService = vyos_service.VyOSDeviceConfig, vyos_service.VyOSService

ROW = "row-a"
OPS = [{"op": "set", "path": ["system", "host-name", "edge"]}]


class _Key:
    """As the session middleware wraps the API key."""

    def __init__(self, value: str) -> None:
        self.value = value


def _row(host="a.lab", key="k-old", read=None, **settings) -> dict:
    row = {"id": ROW, "host": host, "port": 443, "api_key": _Key(key), **settings}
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
    """The retires a request started because nobody had retired a changed row's service; not run."""
    started: List[str] = []
    monkeypatch.setattr(session_vyos_service, "_in_background", lambda work, instance_id: started.append(instance_id))
    return started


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


def test_clearing_the_cache_retires_the_service_and_drops_the_row(old):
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


def test_retiring_waits_for_a_commit_in_flight_and_the_row_stays_on_its_router_meanwhile(old, monkeypatch):
    entries = []
    monkeypatch.setattr(config_commits, "record", lambda **entry: entries.append(entry))
    monkeypatch.setattr(event_manager, "emit", lambda *args: None)
    _answers(old, _config(), _config())
    before = device_keys.read_time()
    held = _Held(_ok())
    cast(Any, old.device).configure_multiple_op = held
    commit = _thread(lambda: old.execute_batch(_Batch()).status)
    assert held.begun.wait(5)
    retired = _thread(lambda: retire_session_service(ROW))
    try:
        retired.join(0.3)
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
    finally:
        held.let_go.set()
        commit.join(5)
        retired.join(5)

    assert commit.outcome == 200 and not retired.is_alive()
    assert [(entry["status"], entry["device_key"]) for entry in entries] == [("applied", "a.lab:443")]
    assert old.retired is True and cached_session_service(ROW) is None
    assert device_keys.key_for(ROW) == ROW and device_keys.candidate_key(ROW) == ROW
    new = get_session_vyos_service(_request(_row(host="b.lab", key="k-new", read=device_keys.read_time())))
    assert new is not old and device_keys.candidate_key(ROW) == "b.lab:443"


def test_a_rollback_timer_armed_while_the_row_is_changed_is_the_old_routers(old, monkeypatch):
    """The commit-confirm was sent to a.lab; its session and its history entry are a.lab's."""
    entries = []
    monkeypatch.setattr(config_commits, "record", lambda **entry: entries.append(entry))
    monkeypatch.setattr(event_manager, "emit", lambda *args: None)
    monkeypatch.setattr(vyos_service.saved_config, "read_saved_config", lambda service, running: None)
    old.config.commit_confirm_enabled = True
    cast(Any, old.device).show = lambda path=None: _config()

    class _Posted:
        status_code = 200

        @staticmethod
        def json():
            return {"success": True, "data": "", "error": None}

    held = _Held(_Posted())
    monkeypatch.setattr(vyos_service._requests, "post", held)
    commit = _thread(lambda: old.execute_batch(_Batch()).status)
    assert held.begun.wait(5)
    retired = _thread(lambda: retire_session_service(ROW))
    try:
        retired.join(0.3)
        assert retired.is_alive()
    finally:
        held.let_go.set()
        commit.join(5)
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
    assert held.begun.wait(5)
    retired = _thread(lambda: retire_session_service(ROW))
    try:
        retired.join(0.3)
        assert retired.is_alive() and old.retired is False
    finally:
        held.let_go.set()
        read.join(5)
        retired.join(5)

    assert read.outcome == {"system": {"host-name": "a"}}
    assert old.retired is True and not retired.is_alive()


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


@pytest.mark.parametrize(
    "changed",
    [{"host": "b.lab"}, {"key": "k-new"}, {"commit_confirm_enabled": True}, {"vyos_version": "1.4"}, {"timeout": 30}],
    ids=["another-host", "same-host-new-key", "commit-confirm", "version", "timeout"],
)
def test_a_row_that_differs_from_the_service_in_use_has_it_retired_and_is_served_next_time(old, unasked, changed):
    """The change is committed and nobody retired the old service: a request with the new row sees to it."""
    for use in (require_session_instance, get_session_vyos_service, get_session_vyos_service):
        with pytest.raises(HTTPException) as refused:
            use(_request(_row(**changed, read=device_keys.read_time())))
        assert _settings_changed(refused)
    assert unasked == [ROW]  # once, however many requests come meanwhile
    assert cached_session_service(ROW) is old and old.retired is False
    # The row still names the router the service in use talks to.
    assert device_keys.candidate_key(ROW) == "a.lab:443"

    session_vyos_service._retire_unasked(ROW)

    assert old.retired is True and session_vyos_service._retiring == set()
    new = get_session_vyos_service(_request(_row(**changed, read=device_keys.read_time())))
    assert new is not old and new.retired is False


def test_the_unasked_retire_runs_on_a_thread_of_its_own(old):
    with pytest.raises(HTTPException):
        get_session_vyos_service(_request(_row(host="b.lab", read=device_keys.read_time())))

    for _ in range(500):
        if cached_session_service(ROW) is None and not session_vyos_service._retiring:
            break
        threading.Event().wait(0.01)
    assert old.retired is True and cached_session_service(ROW) is None
    assert session_vyos_service._retiring == set()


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

    monkeypatch.setattr(vyos_service.VyOSService, "__init__", broken)

    with pytest.raises(HTTPException) as failed:
        get_session_vyos_service(_request(_row()))

    assert (failed.value.status_code, failed.value.detail) == (500, "Internal server error")


def test_the_middleware_takes_the_read_time_before_it_reads_the_row(old):
    """A row read while its change is being committed is told from one read after it."""

    class _Scope:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        def transaction(self):
            return _Scope()

        async def execute(self, query, *args):
            return None

        async def fetchval(self, query, *args):
            return "ADMIN"

    class _Pool:
        def acquire(self):
            return _Scope()

    async def resolve(self, conn, user_id, user_site_role, instance_id):
        retire_session_service(ROW)  # the row is changed while this request reads it
        return {
            "instance_id": ROW, "instance_name": "edge", "host": "a.lab", "port": 443, "api_key": "k-old",
            "is_active": True, "site_id": "site-1", "site_name": "lab", "user_role": "ADMIN", "org_id": None,
        }

    async def handler(request):
        seen.append(request.state.instance)
        return "answered"

    seen: List[dict] = []
    middleware = SessionMiddleware(app=None)
    middleware._resolve_instance_for_user = resolve.__get__(middleware)
    middleware._token_allows_instance = lambda request, instance_id, site_id: True
    request = SimpleNamespace(
        url=SimpleNamespace(path="/vyos/ntp/config"), headers={"X-VyOS-Instance-Id": ROW},
        app=SimpleNamespace(state=SimpleNamespace(db_pool=_Pool())),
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
    monkeypatch.setattr(session_router, "retire_session_service", lambda instance_id: order.append(f"cleared {instance_id}"))

    _handle(_admin_request(order), order)

    assert order == ["changed", "committed", "released", "cleared row-1", "cleared row-2"]


def test_nothing_is_cleared_when_the_change_was_rolled_back(monkeypatch):
    order: List[str] = []
    monkeypatch.setattr(session_router, "retire_session_service", lambda instance_id: order.append(f"cleared {instance_id}"))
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


@pytest.fixture
def routes(monkeypatch):
    """The instance routes on a fake connection, with the row's service registered."""

    async def allowed(*args, **kwargs):
        return None

    monkeypatch.setattr(session_router, "assert_row_in_acting_org", allowed)
    monkeypatch.setattr(session_router, "forget_replaced_router_pin", allowed)
    conn = instance_routes._Conn("1.5", False)
    # The stored row as the update's answer has it: an edit then changes what its body names.
    conn.stored.update(port=443, protocol="https", verifySsl=False, timeout=10, commitConfirmMinutes=5)
    service = session_vyos_service._session_device_registry.register(
        INSTANCE, VyOSDeviceConfig(hostname="192.0.2.1", apikey="k", version="1.5", instance_id=INSTANCE),
    )
    device_keys.verified(INSTANCE)
    request = cast(Any, SimpleNamespace(state=SimpleNamespace(user={"id": "admin"})))
    return SimpleNamespace(conn=conn, service=service, request=request)


def _committed(request: Any) -> None:
    """What the handler's unit of work does once it has committed (org_scope.after_commit)."""
    for done in org_scope._take_after_commit(request):
        asyncio.run(done())


def _update(routes, **fields) -> None:
    body = session_router.InstanceUpdateRequest(**fields)
    asyncio.run(session_router.update_instance(routes.request, INSTANCE, body, cast(Any, routes.conn)))


@pytest.mark.parametrize(
    "stored, fields",
    [
        ({"host": "192.0.2.9"}, {"host": "192.0.2.1"}),
        ({"port": 8443}, {"port": 443}),
        ({"protocol": "http"}, {"protocol": "https"}),
        ({"verifySsl": True}, {"verify_ssl": False}),
        ({"timeout": 30}, {"timeout": 10}),
        ({"commitConfirmMinutes": 9}, {"commit_confirm_minutes": 5}),
        ({}, {"api_key": "k-new"}),
    ],
    ids=["host", "port", "protocol", "verify-ssl", "timeout", "commit-confirm-minutes", "api-key"],
)
def test_an_update_of_what_the_service_is_built_from_retires_it_once_committed(routes, stored, fields):
    routes.conn.stored.update(stored)

    _update(routes, **fields)

    # Not before the commit: every request still reads the old row.
    assert routes.service.retired is False and cached_session_service(INSTANCE) is routes.service
    assert device_keys.key_for(INSTANCE) == "192.0.2.1:443"
    _committed(routes.request)
    assert routes.service.retired is True and cached_session_service(INSTANCE) is None
    assert device_keys.key_for(INSTANCE) == INSTANCE


def test_an_update_of_anything_else_leaves_the_service_in_use(routes):
    _update(routes, name="edge-renamed", description="the edge", ssh_port=2222, is_active=True)

    _committed(routes.request)
    assert routes.service.retired is False and cached_session_service(INSTANCE) is routes.service
    assert device_keys.key_for(INSTANCE) == "192.0.2.1:443"


def test_a_deleted_instance_has_its_service_retired_once_committed(routes):
    class _Deleting:
        async def fetchval(self, query, *args):
            return "ADMIN" if "FROM users" in query else "org-1"

        async def execute(self, query, *args):
            return "DELETE 1"

    asyncio.run(session_router.delete_instance(routes.request, INSTANCE, cast(Any, _Deleting())))

    assert routes.service.retired is False and device_keys.key_for(INSTANCE) == "192.0.2.1:443"
    _committed(routes.request)
    assert routes.service.retired is True and cached_session_service(INSTANCE) is None
    assert device_keys.key_for(INSTANCE) == INSTANCE


def test_one_instance_that_cannot_be_retired_does_not_keep_the_others(monkeypatch):
    retired: List[str] = []

    def retire(instance_id):
        if instance_id == "row-1":
            raise RuntimeError("no")
        retired.append(instance_id)

    monkeypatch.setattr(session_router, "retire_session_service", retire)
    request = cast(Any, SimpleNamespace(state=SimpleNamespace()))

    session_router._retire_once_committed(request, ["row-1", "row-2"])
    _committed(request)

    assert retired == ["row-2"]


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
        while "first" not in order:
            await asyncio.sleep(0)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        assert order[-1] == "first"  # the request is gone; the rest goes on without it
        await asyncio.sleep(0.2)

    asyncio.run(cancelled_after_the_commit())

    assert order == ["committed", "released", "first", "second"]
