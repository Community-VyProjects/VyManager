"""QoS router: comma-split ops, leaf and version gates, failed commits.

A stub service records what each handler sends. Device calls must run off the
event loop: the app middleware records the loop thread and the stub compares
its own thread against it.
"""

import threading
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

MODULE = "routers.qos.qos"
SH = ["qos", "policy", "shaper", "SH1"]


@pytest.fixture
def commit():
    return {"status": 200, "error": None, "version": "1.4.3"}


@pytest.fixture
def client(monkeypatch, commit):
    executed = []
    loop_threads = set()
    device_threads = []
    permissions = []

    async def read(_req, group):
        permissions.append(("read", group))

    async def write(_req, group):
        permissions.append(("write", group))

    class Service:
        def get_version(self):
            return commit["version"]

        def get_full_config(self, refresh=False):
            device_threads.append(threading.current_thread())
            return {"qos": {"policy": {"shaper": {"SH1": {"bandwidth": "1gbit"}}}}}

        def execute_batch(self, batch):
            device_threads.append(threading.current_thread())
            if batch.is_empty():
                raise ValueError("Cannot execute empty batch")
            executed.append(batch.get_operations())
            return SimpleNamespace(status=commit["status"], result="", error=commit["error"])

    monkeypatch.setattr(f"{MODULE}.require_read_permission", read)
    monkeypatch.setattr(f"{MODULE}.require_write_permission", write)
    monkeypatch.setattr(f"{MODULE}.get_session_vyos_service", lambda _req: Service())

    from routers.qos.qos import router

    app = FastAPI()

    @app.middleware("http")
    async def record_loop(request, call_next):
        loop_threads.add(threading.current_thread())
        return await call_next(request)

    app.include_router(router)
    with TestClient(app, raise_server_exceptions=False) as test_client:
        yield SimpleNamespace(
            http=test_client,
            executed=executed,
            loop_threads=loop_threads,
            device_threads=device_threads,
            permissions=permissions,
        )


def _post(c, operations):
    return c.http.post("/vyos/qos/batch", json={"operations": operations})


@pytest.mark.parametrize("version", ["1.4.3", "1.5-rolling-202512010000"])
def test_batch_runs_the_ops(client, commit, version):
    commit["version"] = version
    resp = _post(client, [
        {"op": "set_policy", "value": "shaper,SH1"},
        {"op": "set_policy_field", "value": "shaper,SH1,description,a, b, c"},
        {"op": "set_class_match_field", "value": "shaper,SH1,10,M1,ip/destination/port,443"},
        {"op": "delete_class_field", "value": "shaper,SH1,default,queue-type"},
        {"op": "delete_qos"},
    ])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": True, "data": {"message": "QoS configuration updated"}, "error": None}
    assert client.executed == [[
        {"op": "set", "path": SH},
        {"op": "set", "path": SH + ["description", "a, b, c"]},
        {"op": "set", "path": SH + ["class", "10", "match", "M1", "ip", "destination", "port", "443"]},
        {"op": "delete", "path": SH + ["default", "queue-type"]},
        {"op": "delete", "path": ["qos"]},
    ]]
    assert client.permissions == [("write", "QOS")]
    assert client.device_threads and not set(client.device_threads) & client.loop_threads


@pytest.mark.parametrize("op", ["set_policy", "delete_interface", "set_tmg"])
@pytest.mark.parametrize("value", [None, ""])
def test_batch_missing_value_is_400(client, op, value):
    operation = {"op": op} if value is None else {"op": op, "value": value}
    resp = _post(client, [{"op": "set_policy", "value": "shaper,SH1"}, operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} requires a value"
    assert client.executed == []


@pytest.mark.parametrize("value", ["shaper", "shaper,SH1,bandwidth", "shaper,,bandwidth,1mbit", "shaper,SH1,bandwidth,"])
def test_short_multi_arg_value_is_400(client, value):
    resp = _post(client, [{"op": "set_policy_field", "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Operation set_policy_field requires 4 values"
    assert client.executed == []


def test_value_on_zero_arg_op_is_400(client):
    resp = _post(client, [{"op": "delete_qos", "value": "x"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Operation delete_qos takes no value"
    assert client.executed == []


@pytest.mark.parametrize("op, detail", [
    ("no_such_op", "Unknown operation: no_such_op"),
    ("add_set", "Invalid operation: add_set"),
    ("get_capabilities", "Invalid operation: get_capabilities"),
    ("_versioned_path", "Invalid operation: _versioned_path"),
])
def test_unknown_op_is_400(client, op, detail):
    resp = _post(client, [{"op": op}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []


@pytest.mark.parametrize("op, value, detail", [
    ("set_tmg", "TG1", "qos traffic-match-group is not supported on this device"),
    ("set_class_match_group", "shaper,SH1,10,TG1", "qos class match-group is not supported on this device"),
    ("set_policy_flag", "cake,CK1,no-split-gso", "qos policy cake leaf no-split-gso is not supported on this device"),
])
def test_v15_only_op_on_v14_is_400(client, op, value, detail):
    resp = _post(client, [{"op": "set_policy", "value": "shaper,SH1"}, {"op": op, "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []


def test_leaf_outside_the_lab_table_is_400(client, commit):
    commit["version"] = "1.5-rolling-202512010000"
    resp = _post(client, [{"op": "set_policy_field", "value": "shaper,SH1,../../system/host-name,x"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "qos policy shaper leaf ../../system/host-name is not supported on this device"
    assert client.executed == []


def test_failed_commit_reports_the_error(client, commit):
    commit.update(status=400, error="Commit failed: T-err")
    resp = _post(client, [{"op": "delete_qos"}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": False, "data": None, "error": "Commit failed: T-err"}


def test_empty_batch_stays_500(client):
    resp = _post(client, [])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"


def test_config_reads_off_the_loop_with_read_permission(client):
    resp = client.http.get("/vyos/qos/config")
    assert resp.status_code == 200, resp.text
    assert resp.json()["configured"] is True
    assert client.permissions == [("read", "QOS")]
    assert client.device_threads and not set(client.device_threads) & client.loop_threads


def test_capabilities_use_read_permission(client):
    resp = client.http.get("/vyos/qos/capabilities")
    assert resp.status_code == 200, resp.text
    assert resp.json()["features"]["traffic_match_group"] is False
    assert client.permissions == [("read", "QOS")]


@pytest.mark.parametrize("method, path", [
    ("get", "/vyos/qos/capabilities"),
    ("get", "/vyos/qos/config"),
    ("post", "/vyos/qos/batch"),
])
def test_session_http_exception_passes_through(client, monkeypatch, method, path):
    def no_session(_req):
        raise HTTPException(status_code=400, detail="No VyOS instance selected")

    monkeypatch.setattr(f"{MODULE}.get_session_vyos_service", no_session)
    kwargs = {"json": {"operations": [{"op": "delete_qos"}]}} if method == "post" else {}
    resp = getattr(client.http, method)(path, **kwargs)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No VyOS instance selected"
