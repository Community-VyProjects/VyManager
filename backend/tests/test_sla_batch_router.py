"""SLA router: zero-arg and port ops, missing and extra values, failed commits.

A stub service records what the handler sends. Device calls must run off the
event loop: the app middleware records the loop thread and the stub compares
its own thread against it.
"""

import threading
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

ROUTER = "routers.sla.sla"
ROOT = ["service", "sla"]


@pytest.fixture
def commit():
    return {"status": 200, "error": None, "version": "1.4"}


@pytest.fixture
def client(monkeypatch, commit):
    executed = []
    loop_threads = set()
    device_threads = []
    permissions = []

    async def read(_req, feature):
        permissions.append(("read", feature))

    async def write(_req, feature):
        permissions.append(("write", feature))

    class Service:
        def get_version(self):
            return commit["version"]

        def get_full_config(self, refresh=False):
            device_threads.append(threading.current_thread())
            return {"service": {"sla": {"owamp-server": {"port": "8610"}}}}

        def execute_batch(self, batch):
            device_threads.append(threading.current_thread())
            if batch.is_empty():
                raise ValueError("Cannot execute empty batch")
            executed.append(batch.get_operations())
            return SimpleNamespace(status=commit["status"], result="", error=commit["error"])

    monkeypatch.setattr(f"{ROUTER}.require_read_permission", read)
    monkeypatch.setattr(f"{ROUTER}.require_write_permission", write)
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", lambda _req: Service())

    from routers.sla.sla import router

    app = FastAPI()

    @app.middleware("http")
    async def record_loop(request, call_next):
        loop_threads.add(threading.current_thread())
        return await call_next(request)

    app.include_router(router)
    with TestClient(app) as test_client:
        yield SimpleNamespace(
            http=test_client,
            executed=executed,
            loop_threads=loop_threads,
            device_threads=device_threads,
            permissions=permissions,
        )


def _post(c, operations):
    return c.http.post("/vyos/sla/batch", json={"operations": operations})


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_batch_runs_zero_arg_and_port_ops(client, commit, version):
    commit["version"] = version
    resp = _post(client, [
        {"op": "set_owamp_server"},
        {"op": "set_owamp_server_port", "value": " 8610 "},
        {"op": "delete_twamp_server_port"},
        {"op": "delete_twamp_server"},
    ])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "success": True,
        "data": {"message": "SLA configuration updated"},
        "error": None,
    }
    assert client.executed == [[
        {"op": "set", "path": ROOT + ["owamp-server"]},
        {"op": "set", "path": ROOT + ["owamp-server", "port", "8610"]},
        {"op": "delete", "path": ROOT + ["twamp-server", "port"]},
        {"op": "delete", "path": ROOT + ["twamp-server"]},
    ]]
    assert client.permissions == [("write", "SLA")]


def test_batch_deletes_the_service_root(client):
    """The page's service delete removes `service sla`, bare node included."""
    resp = _post(client, [{"op": "delete_sla"}])
    assert resp.status_code == 200, resp.text
    assert client.executed == [[{"op": "delete", "path": ROOT}]]


@pytest.mark.parametrize("operation", [
    {"op": "set_owamp_server_port"},
    {"op": "set_twamp_server_port", "value": ""},
    {"op": "set_twamp_server_port", "value": "  "},
])
def test_batch_missing_value_is_400(client, operation):
    resp = _post(client, [{"op": "set_owamp_server"}, operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {operation['op']} requires a value"
    assert client.executed == []


@pytest.mark.parametrize("op", ["delete_sla", "set_owamp_server", "delete_twamp_server_port"])
def test_batch_value_on_zero_arg_op_is_400(client, op):
    """A value on a zero-arg op is 400, not the op run with the value dropped."""
    resp = _post(client, [{"op": op, "value": "862"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} takes no value"
    assert client.executed == []


@pytest.mark.parametrize("op, detail", [
    ("no_such_op", "Unknown operation: no_such_op"),
    ("add_set", "Invalid operation: add_set"),
    ("_private", "Invalid operation: _private"),
])
def test_batch_unknown_op_is_400(client, op, detail):
    resp = _post(client, [{"op": op}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []


def test_failed_commit_reports_the_error(client, commit):
    commit.update(status=400, error="Commit failed: T-err")
    resp = _post(client, [{"op": "delete_sla"}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": False, "data": None, "error": "Commit failed: T-err"}


def test_batch_empty_is_500(client):
    resp = _post(client, [])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"
    assert client.executed == []


def test_device_calls_run_off_the_event_loop(client):
    assert client.http.get("/vyos/sla/config").status_code == 200
    assert _post(client, [{"op": "delete_sla"}]).status_code == 200
    assert len(client.device_threads) == 2
    assert client.loop_threads
    for thread in client.device_threads:
        assert thread not in client.loop_threads


def test_config_returns_the_parse(client):
    resp = client.http.get("/vyos/sla/config")
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "configured": True,
        "owamp_server": {"enabled": True, "port": 8610},
        "twamp_server": {"enabled": False, "port": None},
    }
    assert client.permissions == [("read", "SLA")]


@pytest.mark.parametrize("method,path,body", [
    ("get", "/vyos/sla/capabilities", None),
    ("get", "/vyos/sla/config", None),
    ("post", "/vyos/sla/batch", {"operations": []}),
])
def test_session_400_passes_through(client, monkeypatch, method, path, body):
    def no_session(_req):
        raise HTTPException(status_code=400, detail="No active session")

    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", no_session)
    resp = getattr(client.http, method)(path, **({"json": body} if body is not None else {}))
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No active session"
