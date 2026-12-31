"""SSH router: comma dispatch, 400s, the version gates, failed commits.

A stub service records what the handler sends. Device calls must run off the
event loop: the app middleware records the loop thread and the stub compares
its own thread against it.
"""

import threading
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

ROUTER = "routers.ssh.ssh"
BASE = ["service", "ssh"]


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

    from routers.ssh.ssh import router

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
    return c.http.post("/vyos/ssh/batch", json={"operations": operations})


def test_batch_sends_builder_paths(client):
    resp = _post(client, [
        {"op": "set_port", "value": "2222"},
        {"op": "set_cipher", "value": "aes256-ctr"},
        {"op": "delete_access_control"},
        {"op": "set_rekey_data", "value": "100"},
    ])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "success": True,
        "data": {"message": "SSH configuration updated"},
        "error": None,
    }
    assert client.executed == [[
        {"op": "set", "path": BASE + ["port", "2222"]},
        {"op": "set", "path": BASE + ["ciphers", "aes256-ctr"]},
        {"op": "delete", "path": BASE + ["access-control"]},
        {"op": "set", "path": BASE + ["rekey", "data", "100"]},
    ]]
    assert client.permissions == [("write", "SSH")]


def test_batch_1_5_leaves_on_1_5(client, commit):
    commit["version"] = "2026.09.23-0027-rolling"
    resp = _post(client, [
        {"op": "set_cipher", "value": "aes256-ctr"},
        {"op": "set_trusted_user_ca", "value": "T-ca"},
        {"op": "delete_fido"},
    ])
    assert resp.status_code == 200, resp.text
    assert client.executed == [[
        {"op": "set", "path": BASE + ["cipher", "aes256-ctr"]},
        {"op": "set", "path": BASE + ["trusted-user-ca", "T-ca"]},
        {"op": "delete", "path": BASE + ["fido"]},
    ]]


def test_device_calls_run_off_the_event_loop(client):
    assert client.http.get("/vyos/ssh/config").status_code == 200
    assert _post(client, [{"op": "set_ssh"}]).status_code == 200
    assert len(client.device_threads) == 2
    assert client.loop_threads
    for thread in client.device_threads:
        assert thread not in client.loop_threads


@pytest.mark.parametrize("operation", [
    {"op": "set_port"},
    {"op": "set_port", "value": ""},
    {"op": "delete_cipher"},
    {"op": "set_loglevel", "value": ""},
])
def test_batch_missing_value_is_400(client, operation):
    resp = _post(client, [operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {operation['op']} requires a value"
    assert client.executed == []


@pytest.mark.parametrize("op", ["set_ssh", "delete_ssh", "delete_all_ports", "delete_loglevel", "delete_rekey"])
def test_batch_value_on_zero_arg_op_is_400(client, op):
    resp = _post(client, [
        {"op": "set_port", "value": "22"},
        {"op": op, "value": "x"},
    ])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} takes no value"
    assert client.executed == []


@pytest.mark.parametrize("op", ["no_such_op", "get_capabilities", "_versioned_path"])
def test_batch_unknown_or_internal_op_is_400(client, op):
    resp = _post(client, [{"op": op, "value": "x"}])
    assert resp.status_code == 400, resp.text
    assert client.executed == []


@pytest.mark.parametrize("operation, node", [
    ({"op": "set_trusted_user_ca", "value": "T-ca"}, "trusted-user-ca"),
    ({"op": "set_fido_pin_required"}, "fido"),
    ({"op": "delete_fido"}, "fido"),
])
def test_batch_1_5_leaf_on_1_4_is_400(client, operation, node):
    resp = _post(client, [{"op": "set_port", "value": "22"}, operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"ssh {node} is not supported on this device"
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
    resp = _post(client, [{"op": "delete_ssh"}])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"


def test_failed_commit_reports_the_error(client, commit):
    commit.update(status=400, error="Commit failed: T-err")
    resp = _post(client, [{"op": "delete_ssh"}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": False, "data": None, "error": "Commit failed: T-err"}


def test_config_route_parses_through_the_mapper(client, config):
    config["service"] = {"ssh": {"port": ["2222"], "ciphers": ["aes256-ctr"], "rekey": {"data": "100"}}}
    resp = client.http.get("/vyos/ssh/config")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["configured"] is True
    assert body["ports"] == ["2222"]
    assert body["ciphers"] == ["aes256-ctr"]
    assert body["rekey"] == {"data": "100", "time": None}
    assert body["dynamic_protection"]["enabled"] is False
    assert client.permissions == [("read", "SSH")]


def test_config_route_absent_node_is_unconfigured(client):
    resp = client.http.get("/vyos/ssh/config")
    assert resp.status_code == 200, resp.text
    assert resp.json()["configured"] is False


@pytest.mark.parametrize("version, supported", [("1.4", False), ("1.5", True)])
def test_capabilities_route(client, commit, version, supported):
    commit["version"] = version
    resp = client.http.get("/vyos/ssh/capabilities")
    assert resp.status_code == 200, resp.text
    assert resp.json()["features"] == {"fido": supported, "trusted_user_ca": supported}
    assert client.permissions == [("read", "SSH")]


@pytest.mark.parametrize("method,path,body", [
    ("get", "/vyos/ssh/capabilities", None),
    ("get", "/vyos/ssh/config", None),
    ("post", "/vyos/ssh/batch", {"operations": []}),
])
def test_session_400_passes_through(client, monkeypatch, method, path, body):
    def no_session(_req):
        raise HTTPException(status_code=400, detail="No active session")

    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", no_session)
    resp = getattr(client.http, method)(path, **({"json": body} if body is not None else {}))
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No active session"
