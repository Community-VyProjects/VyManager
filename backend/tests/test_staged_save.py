"""A browser's page save is staged, and its pages read the router's config with the candidate on top (#1067)."""

import dataclasses
import json
from types import SimpleNamespace

import pytest
import requests

import candidate_state
import config_revisions
import config_state
import device_keys
import session_vyos_service
import vyos_service
from middleware.session import _SecureStr
from pyvyos.core.rest_client import ApiResponse
from tests.test_candidate_state import StoreThread, as_actor

KEY_A = "11" * 32
HOST = "r-stage.lab"
SENTINEL = {"op": "set", "path": ["vymanager-validate-sentinel"]}
CHECKED = "HTTP Error 400: Configuration path: [vymanager-validate-sentinel] is not valid\n\nSet failed\n"
LIVE = {"system": {"host-name": "lab", "name-server": ["192.0.2.1"]}, "interfaces": {"dummy": {"dum0": {}}}}


@pytest.fixture(autouse=True)
def _master_key(monkeypatch):
    monkeypatch.setenv("SSH_ENCRYPTION_KEY", KEY_A)


@pytest.fixture
def stored():
    thread = StoreThread()
    yield thread
    thread.close()


@pytest.fixture
def staging():
    """The request is a browser's, on the system page."""
    token = candidate_state.staging_feature.set("system")
    as_actor()
    yield
    candidate_state.staging_feature.reset(token)


def reply(error=""):
    return ApiResponse(status=400 if error else 200, request={}, result={}, error=error or False)


def service(answers=(), live=LIVE, instance_id="inst-stage", version="1.5", host=HOST):
    svc = vyos_service.VyOSService(
        vyos_service.VyOSDeviceConfig(hostname=host, apikey="k", version=version, instance_id=instance_id)
    )
    queue, sent, reads = list(answers), [], []

    def configure_multiple_op(op_path=None):
        sent.append(op_path)
        answer = queue.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer

    def show(path=None):
        reads.append(path)
        return ApiResponse(status=200, request={}, result=json.dumps(svc.live), error=False)

    svc.device = SimpleNamespace(configure_multiple_op=configure_multiple_op, show=show, hostname=host)
    svc.sent, svc.reads, svc.live = sent, reads, live
    return svc


class Batch:
    """What a page's builder hands to execute_batch."""

    def __init__(self, operations):
        self.operations = operations

    def is_empty(self):
        return not self.operations

    def get_operations(self):
        return [dict(operation) for operation in self.operations]


def batch(*operations):
    return Batch([{"op": op, "path": list(path)} for op, *path in operations])


SAVE = (("set", "system", "host-name", "edge"), ("delete", "system", "name-server", "192.0.2.1"))
SAVE_OPS = [{"op": "set", "path": ["system", "host-name", "edge"]}, {"op": "delete", "path": ["system", "name-server", "192.0.2.1"]}]


# ---------------------------------------------------------------------------
# A save
# ---------------------------------------------------------------------------


def test_a_browser_save_is_checked_by_the_router_and_staged_not_committed(stored, staging):
    svc = service([reply(CHECKED)])

    response = svc.execute_batch(batch(*SAVE))

    assert svc.sent == [SAVE_OPS + [SENTINEL]]  # one request, which the router drops at the sentinel
    (change,) = candidate_state.pending("inst-stage")
    assert (response.status, response.error, response.result) == (200, False, {"staged": change.id})
    assert [operation.as_operation() for operation in change.operations] == SAVE_OPS
    assert (change.feature, change.train, change.author.name) == ("system", "rolling", "Alice")
    assert change.operations[0].observed["value"] == "lab"  # what the page saw, compared again at commit
    assert config_state._managed_config_snapshots == {}  # the router did not change


def test_a_save_on_a_1_4_router_is_staged_for_that_train(stored, staging):
    svc = service([reply(CHECKED)], version="1.4.3")

    assert svc.execute_batch(batch(SAVE[0])).status == 200

    assert candidate_state.pending("inst-stage")[0].train == "sagitta"


def test_a_save_outside_a_staging_request_is_committed_as_before(stored):
    svc = service([reply()])

    response = svc.execute_batch(batch(*SAVE))

    assert (response.status, svc.sent) == (200, [SAVE_OPS])
    assert candidate_state.pending("inst-stage") == ()


def test_a_save_the_router_does_not_take_comes_back_with_the_routers_reason(stored, staging):
    reason = "HTTP Error 400: Configuration path: [system host-nam] is not valid\n\nSet failed\n"
    svc = service([reply(reason)])

    response = svc.execute_batch(batch(*SAVE))

    assert (response.status, response.error) == (400, reason)
    assert candidate_state.pending("inst-stage") == ()
    assert svc.reads == []


def test_an_error_that_only_mentions_the_sentinel_later_is_not_a_pass(stored, staging):
    reason = "HTTP Error 400: bad value\nConfiguration path: [vymanager-validate-sentinel] is not valid\n"
    svc = service([reply(reason)])

    assert svc.execute_batch(batch(*SAVE)).error == reason
    assert candidate_state.pending("inst-stage") == ()


@pytest.mark.parametrize(
    "answer",
    [
        ApiResponse(status=401, request={}, result={}, error="HTTP Error 401: " + CHECKED[16:]),
        ApiResponse(status=502, request={}, result={}, error=CHECKED),
    ],
    ids=["refused-key", "bad-gateway"],
)
def test_only_the_routers_own_400_passes_the_check(stored, staging, answer):
    device_keys.note("inst-stage", HOST, 443, "org-1")
    device_keys.verified("inst-stage")
    svc = service([answer])

    assert svc.execute_batch(batch(*SAVE)).status == answer.status
    assert candidate_state._candidates == {}


def test_a_save_is_staged_also_when_the_instance_commits_with_a_rollback_timer(stored, staging):
    svc = service([reply(CHECKED)])
    svc.config.commit_confirm_enabled = True

    response = svc.execute_batch(batch(*SAVE))

    assert response.result == {"staged": candidate_state.pending("inst-stage")[0].id}
    assert svc.sent == [SAVE_OPS + [SENTINEL]]


def test_the_older_reply_shape_of_the_sentinel_error_passes_the_check_too(stored, staging):
    older = ApiResponse(status=200, request={}, result={}, error="API Error 200: " + CHECKED[16:])
    svc = service([older])

    assert svc.execute_batch(batch(*SAVE)).status == 200
    assert len(candidate_state.pending("inst-stage")) == 1
    assert config_state._managed_config_snapshots == {}


def test_a_key_the_router_refuses_on_the_check_takes_the_row_off_the_router(stored, staging):
    svc = service([reply(CHECKED)])
    svc.execute_batch(batch(SAVE[0]))
    assert len(candidate_state.pending("inst-stage")) == 1
    svc.device.configure_multiple_op = lambda op_path=None: ApiResponse(status=401, request={}, result={}, error="HTTP Error 401: no")

    assert svc.execute_batch(batch(SAVE[0])).status == 401

    assert candidate_state.pending("inst-stage") == ()  # not verified any more: it shares nothing
    assert len(candidate_state._candidates[f"{HOST}:443"]) == 1


def test_the_router_going_away_between_the_check_and_the_read_stages_nothing(stored, staging):
    svc = service([reply(CHECKED)])

    def show(path=None):
        raise requests.exceptions.ConnectionError("down")

    svc.device.show = show

    response = svc.execute_batch(batch(*SAVE))

    assert response.status == 502 and response.error
    assert candidate_state.pending("inst-stage") == ()


def test_a_router_that_cannot_be_reached_stages_nothing(stored, staging):
    svc = service([requests.exceptions.ConnectionError("down")])

    response = svc.execute_batch(batch(*SAVE))

    assert response.status == 502 and response.error
    assert candidate_state.pending("inst-stage") == ()


def test_a_check_the_router_committed_is_reported_as_live_not_staged(stored, staging, monkeypatch):
    svc = service()
    staged(svc, ("set", "system", "domain-name", "lab.example"))
    svc.device.configure_multiple_op = lambda op_path=None: reply()
    emitted = []
    monkeypatch.setattr(vyos_service.event_manager, "emit", lambda *args: emitted.append(args))
    import threading

    in_a_write = []
    record = svc._record_managed_config

    def watched(instance_id):
        def banner():
            in_a_write.append(not device_keys.undisturbed(device_keys.read_mark(instance_id)))

        reader = threading.Thread(target=banner)
        reader.start()
        reader.join(10)
        return record(instance_id)

    monkeypatch.setattr(svc, "_record_managed_config", watched)

    response = svc.execute_batch(batch(*SAVE))

    assert response.status == 400 and "is live, not staged" in response.error
    # The check reached the router inside a write: a banner read meanwhile is not reconciled (#1710).
    assert in_a_write == [True]
    assert len(candidate_state.pending("inst-stage")) == 1
    # What VyManager produced is the router's own config, without what is only staged.
    assert config_state._managed_config_snapshots[device_keys.key_for("inst-stage")] == LIVE
    assert emitted == [("inst-stage", vyos_service.EVENT_CONFIG_DIFF, None)]


def test_a_path_vymanager_does_not_know_is_not_staged(stored, staging):
    svc = service([reply(CHECKED)])

    response = svc.execute_batch(batch(("set", "no-such-node", "x")))

    assert response.status == 400 and "does not know one of its configuration paths" in response.error
    assert "no-such-node" not in response.error
    assert candidate_state.pending("inst-stage") == ()


def test_a_save_is_recorded_against_the_router_as_it_is_now_not_a_cached_read_or_the_candidate(stored, staging):
    svc = service([reply(CHECKED), reply(CHECKED)])
    svc.get_full_config()
    svc.execute_batch(batch(("set", "system", "host-name", "edge")))
    svc.live = {**LIVE, "system": {"host-name": "renamed-on-the-cli"}}

    svc.execute_batch(batch(("set", "system", "host-name", "core")))

    (second,) = candidate_state.pending("inst-stage")  # it replaced the first save's host name
    assert second.operations[0].observed["value"] == "renamed-on-the-cli"


def test_a_save_that_cannot_be_stored_is_refused_with_the_reason(staging):
    svc = service([reply(CHECKED)])  # no store attached

    response = svc.execute_batch(batch(*SAVE))

    assert response.status == 400 and response.error
    assert candidate_state.pending("inst-stage") == ()


def test_a_config_read_that_fails_stages_nothing(stored, staging):
    svc = service([reply(CHECKED)])
    svc.device.show = lambda path=None: ApiResponse(status=500, request={}, result={}, error="boom")

    response = svc.execute_batch(batch(*SAVE))

    assert response.status == 400 and "could not be read" in response.error and "boom" not in response.error
    assert candidate_state.pending("inst-stage") == ()


def test_a_refused_key_on_the_config_read_is_answered_as_refused(stored, staging):
    svc = service([reply(CHECKED)])
    svc.device.show = lambda path=None: ApiResponse(status=401, request={}, result={}, error="HTTP Error 401: no")

    assert svc.execute_batch(batch(*SAVE)).status == 401
    assert candidate_state._candidates == {}


def test_an_empty_save_is_refused_as_before(staging):
    with pytest.raises(ValueError, match="empty batch"):
        service().execute_batch(batch())


def test_the_check_and_the_staging_hold_the_routers_write_lock(stored, staging, monkeypatch):
    svc = service([reply(CHECKED)])
    lock = device_keys.write_lock("inst-stage")
    held = []
    real_stage = candidate_state.stage
    send = svc.device.configure_multiple_op

    def owned():
        return lock._is_owned()

    svc.device.configure_multiple_op = lambda op_path=None: (held.append(owned()), send(op_path))[1]
    monkeypatch.setattr(candidate_state, "stage", lambda *args: (held.append(owned()), real_stage(*args))[1])

    svc.execute_batch(batch(*SAVE))

    assert held == [True, True]


# ---------------------------------------------------------------------------
# A read
# ---------------------------------------------------------------------------


def staged(svc, *operations):
    svc.sent.clear()
    svc.device.configure_multiple_op = lambda op_path=None: reply(CHECKED)
    assert svc.execute_batch(batch(*operations)).status == 200


def test_a_staging_request_reads_the_router_with_the_candidate_on_top(stored, staging):
    svc = service()
    staged(svc, *SAVE)
    staged(svc, ("set", "interfaces", "dummy", "dum1", "description", "new"))

    seen = svc.get_full_config()

    assert seen["system"] == {"host-name": "edge"}
    assert seen["interfaces"]["dummy"] == {"dum0": {}, "dum1": {"description": "new"}}
    assert svc._cached_config == LIVE  # the router's own config is kept as read


def test_any_other_request_reads_the_router_itself(stored, staging):
    svc = service()
    staged(svc, *SAVE)

    with candidate_state.live_reads():
        assert svc.get_full_config() == LIVE
        assert svc.get_full_config(refresh=True) == LIVE
    assert svc.get_full_config()["system"] == {"host-name": "edge"}  # and the marker is back afterwards


def test_with_nothing_staged_a_staging_request_gets_the_routers_own_object(stored, staging):
    svc = service()

    assert svc.get_full_config() is svc._cached_config


def test_the_view_is_built_once_until_the_router_or_the_candidate_changes(stored, staging):
    svc = service()
    staged(svc, SAVE[0])

    first = svc.get_full_config()
    assert svc.get_full_config() is first

    staged(svc, ("set", "system", "domain-name", "lab.example"))
    second = svc.get_full_config()
    assert second is not first and second["system"]["domain-name"] == "lab.example"

    svc.live = {**LIVE, "service": {"lldp": {}}}
    third = svc.get_full_config(refresh=True)
    assert third is not second and "lldp" in third["service"] and third["system"]["host-name"] == "edge"


def test_a_change_staged_through_another_row_shows_without_a_new_read_of_the_router(stored, staging):
    svc, sibling = service(), service(instance_id="inst-sibling")
    staged(svc, SAVE[0])
    assert "domain-name" not in svc.get_full_config()["system"]
    reads = len(svc.reads)

    staged(sibling, ("set", "system", "domain-name", "lab.example"))

    assert svc.get_full_config()["system"]["domain-name"] == "lab.example"
    assert len(svc.reads) == reads


def test_every_row_on_the_router_sees_the_candidate(stored, staging):
    first = service()
    staged(first, SAVE[0])
    sibling = service(instance_id="inst-sibling")
    elsewhere = service(instance_id="inst-elsewhere", host="r-other.lab")

    assert sibling.get_full_config()["system"]["host-name"] == "edge"
    assert elsewhere.get_full_config() == LIVE


def test_a_change_that_no_longer_applies_or_is_for_another_train_is_left_out_of_the_view(stored, staging):
    svc = service()
    staged(svc, ("set", "system", "host-name", "edge"))
    staged(svc, ("set", "interfaces", "dummy", "dum0", "description", "kept"))
    staged(svc, ("set", "system", "domain-name", "lab.example"))
    key = device_keys.key_for("inst-stage")
    first, second, third = candidate_state._candidates[key]
    candidate_state._candidates[key] = [
        dataclasses.replace(first, train="sagitta"),
        second,
        dataclasses.replace(third, operations=None),
    ]

    seen = svc.get_full_config()

    assert seen["system"] == LIVE["system"]
    assert seen["interfaces"]["dummy"]["dum0"] == {"description": "kept"}


def test_a_staged_path_the_tree_refuses_now_is_skipped_and_the_rest_still_shows(stored, staging, monkeypatch):
    svc = service()
    staged(svc, ("set", "system", "host-name", "edge"))
    staged(svc, ("set", "system", "domain-name", "lab.example"))
    real = vyos_service.tree.parse_operation

    def parse(known, operation):
        if operation["path"][1] == "host-name":
            raise vyos_service.tree.PathError("gone")
        return real(known, operation)

    monkeypatch.setattr(vyos_service.tree, "parse_operation", parse)

    assert svc.get_full_config()["system"] == {**LIVE["system"], "domain-name": "lab.example"}


def test_a_change_with_one_path_that_no_longer_applies_is_left_out_whole(stored, staging, monkeypatch):
    svc = service()
    staged(svc, ("set", "system", "domain-name", "lab.example"), ("set", "system", "host-name", "edge"))
    real = vyos_service.tree.parse_operation

    def parse(known, operation):
        if operation["path"][1] == "host-name":
            raise vyos_service.tree.PathError("gone")
        return real(known, operation)

    monkeypatch.setattr(vyos_service.tree, "parse_operation", parse)

    assert svc.get_full_config() == LIVE


def test_the_view_never_changes_the_routers_own_config_object(stored, staging):
    svc = service()
    staged(svc, *SAVE)
    staged(svc, ("set", "interfaces", "dummy", "dum0", "description", "x"))

    svc.get_full_config()

    assert svc._cached_config == LIVE


# ---------------------------------------------------------------------------
# Which requests stage
# ---------------------------------------------------------------------------


def request(path="/vyos/firewall/groups/batch", auth_method="session", headers=None):
    return SimpleNamespace(
        url=SimpleNamespace(path=path),
        headers=headers or {},
        state=SimpleNamespace(auth_method=auth_method),
    )


@pytest.mark.parametrize(
    "path, feature",
    [
        ("/vyos/firewall/groups/batch", "firewall/groups"),
        ("/vyos/system/config", "system"),
        ("/vyos/ntp", "ntp"),
        ("/other/thing", "other"),
    ],
)
def test_a_browser_request_stages_under_the_page_it_came_from(path, feature):
    assert session_vyos_service._staged_feature(request(path)) == feature


@pytest.mark.parametrize(
    "headers, feature",
    [({}, None), ({"X-VyManager-Stage": "0"}, None), ({"X-VyManager-Stage": "true"}, None), ({"X-VyManager-Stage": "1"}, "firewall/groups")],
)
def test_an_api_token_commits_at_once_unless_it_asks_to_stage(headers, feature):
    assert session_vyos_service._staged_feature(request(auth_method="api_token", headers=headers)) == feature


def test_a_caller_that_is_not_an_http_request_does_not_stage():
    assert session_vyos_service._staged_feature(SimpleNamespace(state=SimpleNamespace())) is None


def session_request(**kwargs):
    made = request(**kwargs)
    made.state.instance = {"id": "inst-stage", "host": HOST, "api_key": _SecureStr("k"), "organization_id": "org-1"}
    made.state.user = {"id": "u-alice", "name": "Alice"}
    return made


def test_the_session_service_marks_the_request_and_the_live_one_clears_the_mark(monkeypatch):
    svc = service()
    monkeypatch.setattr(session_vyos_service._session_device_registry, "get", lambda instance_id: svc)
    token = candidate_state.staging_feature.set(None)
    try:
        assert session_vyos_service.get_session_vyos_service(session_request()) is svc
        assert candidate_state.staging_feature.get() == "firewall/groups"

        assert session_vyos_service.get_live_vyos_service(session_request()) is svc
        assert candidate_state.staging_feature.get() is None

        session_vyos_service.get_session_vyos_service(session_request())
        session_vyos_service.get_session_vyos_service(session_request(auth_method="api_token"))
        assert candidate_state.staging_feature.get() is None
    finally:
        candidate_state.staging_feature.reset(token)


def test_the_dashboard_task_reads_the_router_itself_whichever_request_started_it(staging, monkeypatch):
    import asyncio
    import dashboard_broadcaster

    seen = []

    async def refresh(self):
        seen.append(candidate_state.staging_feature.get())
        seen.append(config_revisions.in_request())
        seen.append(config_revisions.base.get())
        self._subscribers.clear()
        raise asyncio.CancelledError

    monkeypatch.setattr(dashboard_broadcaster.DeviceDataBroadcaster, "_refresh_config_state", refresh)

    async def subscribe():
        # The subscribing request: a browser's, naming the page it was built from.
        config_revisions.begin_request(SimpleNamespace(state=SimpleNamespace(), headers={"X-VyManager-Base-Revision": "b" * 32}))
        broadcaster = dashboard_broadcaster.DeviceDataBroadcaster("inst-stage", service=service())
        broadcaster.subscribe()
        await asyncio.wait([broadcaster._task])
        return config_revisions.in_request(), config_revisions.base.get()

    request_after = asyncio.run(subscribe())

    assert seen == [None, False, None]
    assert candidate_state.staging_feature.get() == "system"  # the request's own marks are untouched
    assert request_after == (True, "b" * 32)


# ---------------------------------------------------------------------------
# Reads that are about the router itself, inside a staging request
# ---------------------------------------------------------------------------

STAGED_ONLY = ("set", "system", "domain-name", "lab.example")


def with_a_staged_change():
    svc = service()
    staged(svc, STAGED_ONLY)
    assert "domain-name" in svc.get_full_config()["system"]
    return svc


def test_a_failed_commit_is_judged_against_the_router_itself(stored, staging, monkeypatch):
    svc = with_a_staged_change()
    config_state.set_saved_config("inst-stage", LIVE)
    config_state.set_managed_config("inst-stage", LIVE)
    rejected = reply("HTTP Error 400: nope\n\nCommit failed\n")

    # The node the rejected commit named is the one a staged change sets. (No
    # commit runs inside a staging request yet; the commit step will.)
    svc._note_failed_commit("inst-stage", [{"op": "set", "path": ["system", "domain-name", "rejected.example"]}], rejected)

    assert rejected.error == "HTTP Error 400: nope\n\nCommit failed\n"  # nothing of it reached the router

    key = device_keys.key_for("inst-stage")
    assert config_state._managed_config_snapshots[key] == LIVE
    assert config_state._saved_config_snapshots[key] == LIVE


def test_the_warning_before_a_rollback_timer_is_judged_against_the_router_itself(stored, staging, monkeypatch):
    svc = with_a_staged_change()
    read = []
    monkeypatch.setattr(vyos_service.saved_config, "read_saved_config", lambda _svc, running: read.append(running))
    config_state.set_saved_config("inst-stage", LIVE)

    _action, unsaved, refused = svc._before_arming("inst-stage")

    assert read == [LIVE]
    assert (unsaved, refused) == (False, None)


def test_the_first_baseline_is_the_router_itself(stored, staging):
    import saved_config

    svc = with_a_staged_change()

    mark = device_keys.read_mark("inst-stage")
    running, baseline = saved_config.seed_baseline(svc, "inst-stage")
    shown_running, shown = saved_config.seed_shown_baseline(svc, "inst-stage", running, mark)

    assert running == baseline == shown_running == shown == LIVE


@pytest.mark.parametrize("during_a_write", ["known", "raise"])
def test_the_banner_reads_the_router_itself_not_the_candidate(stored, staging, during_a_write):
    import saved_config

    svc = with_a_staged_change()

    first = saved_config.banner_trees(svc, "inst-stage", during_a_write=during_a_write)  # seeds
    again = saved_config.banner_trees(svc, "inst-stage", during_a_write=during_a_write)

    assert first == again == (LIVE, LIVE)


def test_save_takes_the_router_itself_as_the_new_baseline(stored, staging):
    from routers.config import config as config_router

    svc = with_a_staged_change()
    svc.config_file_save = lambda: reply()

    assert config_router._save_boot_config(svc, "inst-stage").status == 200

    assert config_state.get_saved_config("inst-stage") == LIVE


def test_discard_does_not_take_a_staged_change_for_an_unsaved_one(stored, staging):
    from routers.config import config as config_router

    svc = with_a_staged_change()
    config_state.set_saved_config("inst-stage", LIVE)
    config_state.set_managed_config("inst-stage", LIVE)
    svc.sent.clear()
    svc.device.configure_multiple_op = lambda op_path=None: (svc.sent.append(op_path), reply())[1]

    assert config_router._discard_unsaved(svc, "inst-stage") is None
    assert svc.sent == []
    assert len(candidate_state.pending("inst-stage")) == 1
    # Nor for a change made on the CLI, which would join the saved baseline.
    assert config_state.get_saved_config("inst-stage") == LIVE


# ---------------------------------------------------------------------------
# Real requests: where the mark is set, where it is cleared, and that it stays in its request
# ---------------------------------------------------------------------------


class Watched:
    """A service that notes the request's mark every time a handler touches it."""

    def __init__(self, svc, marks):
        self.__dict__.update(_svc=svc, _marks=marks)

    def __getattr__(self, name):
        self._marks.append(candidate_state.staging_feature.get())
        return getattr(self._svc, name)

    def __setattr__(self, name, value):
        setattr(self._svc, name, value)


@pytest.fixture
def app(monkeypatch, stored):
    """The real routers and the real session getters, a fake router behind them."""
    from fastapi import FastAPI, Request
    from fastapi.testclient import TestClient
    from starlette.concurrency import run_in_threadpool

    from routers import events, show
    from routers.config import config as config_router
    from routers.config import pending as pending_router
    from routers.ntp import ntp
    from routers.power import power
    from routers.system import system

    async def allow(*_args, **_kwargs):
        return None

    async def yes(*_args, **_kwargs):
        return True

    for module in (config_router, pending_router, ntp, power, show, system, events):
        for name, stub in (
            ("require_read_permission", allow), ("require_write_permission", allow),
            ("require_any_read_permission", allow), ("has_permission", yes),
        ):
            if hasattr(module, name):
                monkeypatch.setattr(module, name, stub)

    async def power_status(_conn, _instance_id, get_service):
        get_service().config  # the real one reads the stored schedule first, from a database
        return SimpleNamespace(model_dump=lambda mode=None: {"scheduled": False})

    monkeypatch.setattr(power, "get_scheduled_power_status", power_status)
    monkeypatch.setattr(events, "get_scheduled_power_status", power_status)
    monkeypatch.setattr(config_router, "caller_is_administrator", yes)  # the real one asks a database

    svc = service()
    svc.device.configure_multiple_op = lambda op_path=None: (svc.sent.append(op_path), reply(CHECKED))[1]
    marks = []
    watched = Watched(svc, marks)
    monkeypatch.setattr(session_vyos_service._session_device_registry, "get", lambda instance_id: watched)

    application = FastAPI()
    application.add_middleware(config_revisions.ConfigRevisionMiddleware)

    @application.middleware("http")
    async def session(request: Request, call_next):
        request.state.auth_method = request.headers.get("x-test-auth", "session")
        if request.headers.get("x-test-session") != "none":
            request.state.instance = {"id": "inst-stage", "host": HOST, "api_key": _SecureStr("k"), "organization_id": "org-1"}
            request.state.user = {"id": "u-alice", "name": "Alice"}
        return await call_next(request)

    @application.get("/probe")
    async def probe():
        return {"loop": candidate_state.staging_feature.get(),
                "worker": await run_in_threadpool(candidate_state.staging_feature.get)}

    @application.get("/probe-sync")
    def probe_sync(request: Request):
        session_vyos_service.get_session_vyos_service(request)
        return {"worker": candidate_state.staging_feature.get()}

    @application.get("/probe-sync-read")
    def probe_sync_read(request: Request):
        # A sync handler runs on a worker thread, and so does everything it sets in its context.
        return {"host-name": session_vyos_service.get_live_vyos_service(request).get_full_config()["system"]["host-name"]}

    for module in (config_router, pending_router, ntp, power, show, system):
        application.include_router(module.router)
    client = TestClient(application, raise_server_exceptions=False)
    return SimpleNamespace(client=client, svc=svc, marks=marks, events=events, power=power)


NTP_SAVE = {"operations": [{"op": "set_server", "value": "192.0.2.123"}]}
TOKEN = {"x-test-auth": "api_token"}


def ntp_save(app, headers=None):
    return app.client.post("/vyos/ntp/batch", json=NTP_SAVE, headers=headers or {})


def test_a_browsers_save_through_a_real_handler_is_staged_under_its_page(app):
    response = ntp_save(app)

    assert response.status_code == 200, response.text
    (change,) = candidate_state.pending("inst-stage")
    assert (change.feature, change.author.name) == ("ntp", "Alice")
    assert app.svc.sent[-1][-1] == SENTINEL  # the mark reached the worker thread that ran the save


def test_a_tokens_save_through_a_real_handler_is_committed_unless_it_asks_to_stage(app):
    app.svc.device.configure_multiple_op = lambda op_path=None: (app.svc.sent.append(op_path), reply())[1]

    assert ntp_save(app, TOKEN).status_code == 200
    assert candidate_state.pending("inst-stage") == ()
    assert SENTINEL not in app.svc.sent[-1]

    app.svc.device.configure_multiple_op = lambda op_path=None: (app.svc.sent.append(op_path), reply(CHECKED))[1]
    assert ntp_save(app, {**TOKEN, "X-VyManager-Stage": "1"}).status_code == 200
    assert len(candidate_state.pending("inst-stage")) == 1


def test_the_mark_does_not_carry_over_to_the_next_request(app):
    ntp_save(app)
    assert app.client.get("/probe").json() == {"loop": None, "worker": None}

    assert app.client.get("/probe-sync").json() == {"worker": "probe-sync"}
    assert app.client.get("/probe").json() == {"loop": None, "worker": None}

    app.client.get("/vyos/config/diff")
    assert app.client.get("/probe").json() == {"loop": None, "worker": None}


@pytest.mark.parametrize(
    "method, path, body",
    [
        ("get", "/vyos/config/diff", None),
        ("get", "/vyos/config/pending/diff", None),
        ("post", "/vyos/config/save", None),
        ("post", "/vyos/config/discard", None),
        ("post", "/vyos/config/refresh", None),
        ("post", "/vyos/config/commit-confirm/confirm", None),
        ("get", "/vyos/show/hardware-sensors", None),
        ("get", "/vyos/show/firewall-statistics", None),
        ("get", "/vyos/show/interface-counters", None),
        ("get", "/vyos/show/system-updates", None),
        ("get", "/vyos/power/status", None),
        ("post", "/vyos/power/reboot", {"action": "now"}),
        ("post", "/vyos/power/poweroff", {"action": "cancel"}),
        ("get", "/vyos/system/config/archive-files?archive_location=sftp://backup.lab/x", None),
        ("get", "/vyos/system/config/archive-diff?archive_location=sftp://backup.lab/x&filename=config.boot-edge.20260101_000000", None),
        ("post", "/vyos/system/config/restore", {"archive_location": "sftp://backup.lab/x", "filename": "config.boot-edge.20260101_000000"}),
        ("get", "/vyos/system/info", None),
    ],
)
def test_a_handler_about_the_router_itself_never_touches_the_service_with_the_mark_set(app, method, path, body):
    ntp_save(app)
    del app.marks[:]

    getattr(app.client, method)(path, **({"json": body} if body else {}))

    assert app.marks and set(app.marks) == {None}, app.marks


@pytest.mark.parametrize(
    "path, feature",
    [
        ("/vyos/show/all-interfaces", "show"),
        ("/vyos/show/available-ethernet-interfaces", "show"),
        ("/vyos/ntp/config", "ntp"),
    ],
)
def test_a_handler_that_feeds_a_page_reads_with_the_mark_set(app, path, feature):
    app.client.get(path)

    assert app.marks and set(app.marks) == {feature}, app.marks


def test_the_interface_picker_offers_a_staged_interface(app):
    app.svc.config.version = "1.4.3"  # the picker's list comes from the config alone there
    token = candidate_state.staging_feature.set("lab")
    try:
        assert app.svc.execute_batch(batch(("set", "interfaces", "dummy", "dum7", "description", "new"))).status == 200
    finally:
        candidate_state.staging_feature.reset(token)

    listed = app.client.get("/vyos/show/all-interfaces")

    assert listed.status_code == 200, listed.text
    assert "dum7" in listed.text


def test_the_banner_stream_reads_the_router_itself(app):
    import asyncio

    ntp_save(app)
    del app.marks[:]
    made = session_request()

    async def both():
        await app.events._get_config_diff_state(made)
        seen = list(app.marks)
        del app.marks[:]
        await app.events._get_power_status_state(made)
        return seen, list(app.marks)

    token = candidate_state.staging_feature.set(None)
    try:
        banner, power_status = asyncio.run(both())
    finally:
        candidate_state.staging_feature.reset(token)

    assert banner and set(banner) == {None}
    assert power_status and set(power_status) == {None}


def test_the_dashboard_stream_is_opened_on_the_router_itself(app, monkeypatch):
    import asyncio

    from routers import show

    async def nothing(*_args, **_kwargs):
        return False, False, False

    monkeypatch.setattr(show, "firewall_statistics_access", nothing)
    ntp_save(app)
    del app.marks[:]
    made = session_request(path="/vyos/show/stream")

    async def open_stream():
        await show.dashboard_stream(made, interest=None)
        return candidate_state.staging_feature.get()

    token = candidate_state.staging_feature.set(None)
    try:
        assert asyncio.run(open_stream()) is None
    finally:
        candidate_state.staging_feature.reset(token)


# ---------------------------------------------------------------------------
# A large save: the router checks its operations one by one
# ---------------------------------------------------------------------------


class _Answer:
    """An HTTP answer of the router's API."""

    def __init__(self, error=None):
        self.status_code, self.error = (400 if error else 200), error

    def json(self):
        return {"success": self.error is None, "data": None, "error": self.error}


def _name_servers(count):
    return batch(*(("set", "system", "name-server", f"192.0.2.{number}") for number in range(10, 10 + count)))


@pytest.fixture
def posted(monkeypatch):
    """The requests that do not go through pyvyos: how many operations each had, and how long it waits."""
    calls = []

    def post(url, data, verify, timeout):
        calls.append((len(json.loads(data["data"])), timeout))
        return _Answer(CHECKED.removeprefix("HTTP Error 400: "))

    monkeypatch.setattr("vyos_service.api_cert.post", post)
    return calls


def test_a_large_save_is_given_the_time_its_check_takes(stored, staging, posted):
    svc = service()

    assert svc.execute_batch(_name_servers(vyos_service.LARGE_SAVE + 1)).status == 200

    # The sentinel is the last operation; the connection itself is not waited for any longer.
    assert posted == [(vyos_service.LARGE_SAVE + 2, (10, vyos_service.PATIENT_COMMIT_SECONDS))]
    assert svc.sent == [] and len(candidate_state.pending("inst-stage")) == 1


def test_a_very_large_one_waits_longer_with_each_operation(stored, staging, posted):
    assert service().execute_batch(_name_servers(200)).status == 200

    assert posted == [(201, (10, 201))]


def test_a_small_save_is_checked_as_before(stored, staging, posted):
    svc = service([reply(CHECKED)])

    assert svc.execute_batch(_name_servers(vyos_service.LARGE_SAVE)).status == 200

    assert posted == [] and len(svc.sent) == 1


def test_a_large_save_the_router_refuses_is_not_staged(stored, staging, monkeypatch):
    monkeypatch.setattr("vyos_service.api_cert.post", lambda *args, **kwargs: _Answer("Value validation failed"))

    response = service().execute_batch(_name_servers(50))

    assert response.status == 400 and "Value validation failed" in str(response.error)
    assert candidate_state.pending("inst-stage") == ()


def test_a_large_commit_is_given_that_time_too(stored, posted, monkeypatch):
    """Without a rollback timer as well: giving up on it would leave the outcome unknown."""
    monkeypatch.setattr("vyos_service.api_cert.post", lambda url, data, verify, timeout: (posted.append(timeout), _Answer())[1])

    assert service().execute_batch(_name_servers(200)).status == 200

    assert posted == [(10, 200)]
