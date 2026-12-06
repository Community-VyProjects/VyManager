"""LLDP router: comma dispatch, 400s, the version gates, failed commits.

A stub service records what the handler sends. Device calls must run off the
event loop: the app middleware records the loop thread and the stub compares
its own thread against it.
"""

import threading
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

ROUTER = "routers.lldp.lldp"
BASE = ["service", "lldp"]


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

    from routers.lldp.lldp import router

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
    return c.http.post("/vyos/lldp/batch", json={"operations": operations})


def test_batch_sends_builder_paths(client):
    resp = _post(client, [
        {"op": "set_interface", "value": "eth0"},
        {"op": "set_interface_disable", "value": "eth0"},
        {"op": "set_interface_location_coordinate_latitude", "value": "eth0,37.524449N"},
        {"op": "delete_management_address", "value": "192.0.2.1"},
        {"op": "delete_all_legacy_protocols"},
    ])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "success": True,
        "data": {"message": "LLDP configuration updated"},
        "error": None,
    }
    assert client.executed == [[
        {"op": "set", "path": BASE + ["interface", "eth0"]},
        {"op": "set", "path": BASE + ["interface", "eth0", "disable"]},
        {"op": "set", "path": BASE + ["interface", "eth0", "location", "coordinate-based", "latitude", "37.524449N"]},
        {"op": "delete", "path": BASE + ["management-address", "192.0.2.1"]},
        {"op": "delete", "path": BASE + ["legacy-protocols"]},
    ]]
    assert client.permissions == [("write", "LLDP")]


def test_batch_mode_on_1_5(client, commit):
    commit["version"] = "2026.09.23-0027-rolling"
    resp = _post(client, [{"op": "set_interface_mode", "value": "eth2,rx"}])
    assert resp.status_code == 200, resp.text
    assert client.executed == [[{"op": "set", "path": BASE + ["interface", "eth2", "mode", "rx"]}]]


def test_device_calls_run_off_the_event_loop(client):
    assert client.http.get("/vyos/lldp/config").status_code == 200
    assert _post(client, [{"op": "set_lldp"}]).status_code == 200
    assert len(client.device_threads) == 2
    assert client.loop_threads
    for thread in client.device_threads:
        assert thread not in client.loop_threads


@pytest.mark.parametrize("operation", [
    {"op": "set_management_address"},
    {"op": "set_management_address", "value": ""},
    {"op": "delete_interface"},
    {"op": "set_interface_location_elin"},
])
def test_batch_missing_value_is_400(client, operation):
    resp = _post(client, [operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {operation['op']} requires a value"
    assert client.executed == []


@pytest.mark.parametrize("value", ["eth0", "eth0,", ",1234567890"])
def test_batch_short_multi_arg_value_is_400(client, value):
    resp = _post(client, [{"op": "set_interface_location_elin", "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Operation set_interface_location_elin requires 2 values"
    assert client.executed == []


@pytest.mark.parametrize("op", ["set_lldp", "delete_lldp", "delete_all_management_addresses", "set_snmp"])
def test_batch_value_on_zero_arg_op_is_400(client, op):
    resp = _post(client, [
        {"op": "set_interface", "value": "eth0"},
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


def test_batch_mode_on_1_4_is_400(client):
    resp = _post(client, [
        {"op": "set_interface", "value": "eth0"},
        {"op": "set_interface_mode", "value": "eth0,rx"},
    ])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "lldp interface mode is not supported on this device"
    assert client.executed == []
    assert client.device_threads == []


@pytest.mark.parametrize("version", ["1.5", "2026.09.23-0027-rolling"])
def test_batch_disable_on_1_5_is_400(client, commit, version):
    commit["version"] = version
    resp = _post(client, [{"op": "delete_interface_disable", "value": "eth2"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "lldp interface disable is not supported on this device"
    assert client.executed == []


def test_empty_batch_stays_500(client):
    resp = _post(client, [])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"
    assert client.executed == []


def test_batch_value_error_from_device_is_500(client, commit):
    """A ValueError from execute_batch is not a version gate; it stays a 500."""
    commit["execute_error"] = "Cannot execute empty batch"
    resp = _post(client, [{"op": "delete_lldp"}])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"


def test_failed_commit_reports_the_error(client, commit):
    commit.update(status=400, error="Commit failed: T-err")
    resp = _post(client, [{"op": "delete_lldp"}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": False, "data": None, "error": "Commit failed: T-err"}


def test_config_route_parses_through_the_mapper(client, config):
    config["service"] = {
        "lldp": {
            "management-address": ["192.0.2.1"],
            "interface": {"eth0": {"disable": {}}},
        },
    }
    resp = client.http.get("/vyos/lldp/config")
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "configured": True,
        "management_addresses": ["192.0.2.1"],
        "snmp_enabled": False,
        "legacy_protocols": {"cdp": False, "edp": False, "fdp": False, "sonmp": False},
        "interfaces": [{"name": "eth0", "mode": None, "disable": True, "location": None}],
    }
    assert client.permissions == [("read", "LLDP")]


def test_config_route_absent_node_is_unconfigured(client):
    resp = client.http.get("/vyos/lldp/config")
    assert resp.status_code == 200, resp.text
    assert resp.json()["configured"] is False


@pytest.mark.parametrize("version, mode, disable", [("1.4", False, True), ("1.5", True, False)])
def test_capabilities_route(client, commit, version, mode, disable):
    commit["version"] = version
    resp = client.http.get("/vyos/lldp/capabilities")
    assert resp.status_code == 200, resp.text
    assert resp.json()["features"] == {"interface_mode": mode, "interface_disable": disable}
    assert client.permissions == [("read", "LLDP")]


@pytest.mark.parametrize("method,path,body", [
    ("get", "/vyos/lldp/capabilities", None),
    ("get", "/vyos/lldp/config", None),
    ("post", "/vyos/lldp/batch", {"operations": []}),
])
def test_session_400_passes_through(client, monkeypatch, method, path, body):
    def no_session(_req):
        raise HTTPException(status_code=400, detail="No active session")

    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", no_session)
    resp = getattr(client.http, method)(path, **({"json": body} if body is not None else {}))
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No active session"
