"""A browser's page save is staged, and its pages read the router's config with the candidate on top (#1067)."""

import dataclasses
import json
from types import SimpleNamespace

import pytest
import requests

import candidate_state
import config_state
import device_keys
import session_vyos_service
import vyos_service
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


def test_a_router_that_cannot_be_reached_stages_nothing(stored, staging):
    svc = service([requests.exceptions.ConnectionError("down")])

    response = svc.execute_batch(batch(*SAVE))

    assert response.status == 502 and response.error
    assert candidate_state.pending("inst-stage") == ()


def test_a_check_the_router_committed_is_reported_as_live_not_staged(stored, staging):
    svc = service([reply()])

    response = svc.execute_batch(batch(*SAVE))

    assert response.status == 400 and "is live, not staged" in response.error
    assert candidate_state.pending("inst-stage") == ()
    assert config_state._managed_config_snapshots[device_keys.key_for("inst-stage")] == LIVE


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

    second = candidate_state.pending("inst-stage")[1]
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
    real = vyos_service.tree.apply_operations

    def apply(config, known, operations):
        if operations[0]["path"][1] == "host-name":
            raise vyos_service.tree.PathError("gone")
        return real(config, known, operations)

    monkeypatch.setattr(vyos_service.tree, "apply_operations", apply)

    assert svc.get_full_config()["system"] == {**LIVE["system"], "domain-name": "lab.example"}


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
    made.state.instance = {"id": "inst-stage", "host": HOST, "api_key": "k", "organization_id": "org-1"}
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
        self._subscribers.clear()
        raise asyncio.CancelledError

    monkeypatch.setattr(dashboard_broadcaster.DeviceDataBroadcaster, "_refresh_config_state", refresh)

    async def subscribe():
        broadcaster = dashboard_broadcaster.DeviceDataBroadcaster("inst-stage", service=service())
        broadcaster.subscribe()
        await asyncio.wait([broadcaster._task])

    asyncio.run(subscribe())

    assert seen == [None]
    assert candidate_state.staging_feature.get() == "system"  # the request's own mark is untouched
