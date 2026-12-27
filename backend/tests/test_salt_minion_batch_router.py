"""Salt Minion router: comma dispatch, 400s, the 1.5 gate, failed commits.

A stub service records what the handler sends. Device calls must run off the
event loop: the app middleware records the loop thread and the stub compares
its own thread against it.
"""

import threading
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

ROUTER = "routers.salt_minion.salt_minion"
BASE = ["service", "salt-minion"]


@pytest.fixture
def commit():
    return {"status": 200, "error": None, "version": "1.4", "execute_error": None}


@pytest.fixture
def config():
    return {}


@pytest.fixture
def client(monkeypatch, commit, config):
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
            return config

        def execute_batch(self, batch):
            device_threads.append(threading.current_thread())
            if commit["execute_error"]:
                raise ValueError(commit["execute_error"])
            if batch.is_empty():
                raise ValueError("Cannot execute empty batch")
            executed.append(batch.get_operations())
            return SimpleNamespace(status=commit["status"], result="", error=commit["error"])

    monkeypatch.setattr(f"{ROUTER}.require_read_permission", read)
    monkeypatch.setattr(f"{ROUTER}.require_write_permission", write)
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", lambda _req: Service())

    from routers.salt_minion.salt_minion import router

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
    return c.http.post("/vyos/salt-minion/batch", json={"operations": operations})


def test_batch_sends_builder_paths(client):
    resp = _post(client, [
        {"op": "delete_master", "value": "192.0.2.10"},
        {"op": "set_master", "value": "salt.example.com"},
        {"op": "set_hash", "value": "sha384"},
        {"op": "delete_interval"},
        {"op": "set_master_key", "value": "https://salt.example.com/k?a=1,2"},
    ])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "success": True,
        "data": {"message": "Salt Minion configuration updated"},
        "error": None,
    }
    assert client.executed == [[
        {"op": "delete", "path": BASE + ["master", "192.0.2.10"]},
        {"op": "set", "path": BASE + ["master", "salt.example.com"]},
        {"op": "set", "path": BASE + ["hash", "sha384"]},
        {"op": "delete", "path": BASE + ["interval"]},
        {"op": "set", "path": BASE + ["master-key", "https://salt.example.com/k?a=1,2"]},
    ]]
    assert client.permissions == [("write", "SALT_MINION")]


def test_device_calls_run_off_the_event_loop(client):
    assert client.http.get("/vyos/salt-minion/config").status_code == 200
    assert _post(client, [{"op": "set_id", "value": "edge-1"}]).status_code == 200
    assert len(client.device_threads) == 2
    assert client.loop_threads
    for thread in client.device_threads:
        assert thread not in client.loop_threads


@pytest.mark.parametrize("operation", [
    {"op": "set_master"},
    {"op": "set_master", "value": ""},
    {"op": "delete_master"},
    {"op": "set_id", "value": ""},
])
def test_batch_missing_value_is_400(client, operation):
    resp = _post(client, [operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {operation['op']} requires a value"
    assert client.executed == []


@pytest.mark.parametrize("op", ["delete_salt_minion", "delete_all_masters", "delete_id"])
def test_batch_value_on_zero_arg_op_is_400(client, op):
    resp = _post(client, [
        {"op": "set_id", "value": "edge-1"},
        {"op": op, "value": "x"},
    ])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} takes no value"
    assert client.executed == []


def test_batch_unknown_op_is_400(client):
    resp = _post(client, [{"op": "no_such_op", "value": "x"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Unknown operation: no_such_op"
    assert client.executed == []


def test_batch_value_the_mapper_rejects_is_400(client):
    resp = _post(client, [
        {"op": "set_id", "value": "edge-1"},
        {"op": "set_interval", "value": "1441"},
    ])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Interval in minutes must be a number from 1 to 1440"
    assert client.executed == []


@pytest.mark.parametrize("version", ["1.5", "2026.09.23-0027-rolling"])
def test_batch_on_1_5_is_400(client, commit, version):
    commit["version"] = version
    resp = _post(client, [{"op": "set_master", "value": "192.0.2.10"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Salt Minion is not supported on this device"
    assert client.executed == []
    assert client.device_threads == []


def test_empty_batch_stays_500(client):
    resp = _post(client, [])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"
    assert client.executed == []


def test_batch_value_error_from_device_is_500(client, commit):
    """A ValueError from execute_batch is not a version gate; it stays a 500."""
    commit["execute_error"] = "Cannot execute empty batch"
    resp = _post(client, [{"op": "delete_salt_minion"}])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"


def test_failed_commit_reports_the_error(client, commit):
    commit.update(status=400, error="Commit failed: T-err")
    resp = _post(client, [{"op": "delete_salt_minion"}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": False, "data": None, "error": "Commit failed: T-err"}


def test_config_route_parses_through_the_mapper(client, config):
    config["service"] = {
        "salt-minion": {
            "master": ["salt.example.com", "192.0.2.10"],
            "interval": "30",
            "hash": "sha512",
        },
    }
    resp = client.http.get("/vyos/salt-minion/config")
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "configured": True,
        "hash": "sha512",
        "id": None,
        "interval": 30,
        "master_key": None,
        "masters": ["salt.example.com", "192.0.2.10"],
        "source_interface": None,
    }
    assert client.permissions == [("read", "SALT_MINION")]


def test_config_route_bare_node_is_configured(client, config):
    config["service"] = {"salt-minion": {}}
    resp = client.http.get("/vyos/salt-minion/config")
    assert resp.status_code == 200, resp.text
    assert resp.json()["configured"] is True
    assert resp.json()["masters"] == []


def test_config_route_absent_node_is_unconfigured(client):
    resp = client.http.get("/vyos/salt-minion/config")
    assert resp.status_code == 200, resp.text
    assert resp.json()["configured"] is False


@pytest.mark.parametrize("version, supported", [("1.4", True), ("1.5", False)])
def test_capabilities_route(client, commit, version, supported):
    commit["version"] = version
    resp = client.http.get("/vyos/salt-minion/capabilities")
    assert resp.status_code == 200, resp.text
    assert resp.json()["features"]["salt_minion"]["supported"] is supported
    assert client.permissions == [("read", "SALT_MINION")]


@pytest.mark.parametrize("method,path,body", [
    ("get", "/vyos/salt-minion/capabilities", None),
    ("get", "/vyos/salt-minion/config", None),
    ("post", "/vyos/salt-minion/batch", {"operations": []}),
])
def test_session_400_passes_through(client, monkeypatch, method, path, body):
    def no_session(_req):
        raise HTTPException(status_code=400, detail="No active session")

    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", no_session)
    resp = getattr(client.http, method)(path, **({"json": body} if body is not None else {}))
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No active session"
