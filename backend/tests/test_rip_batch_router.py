"""RIP batch route: comma-split args, HTTP 400 on a bad op or value.

execute_batch runs through run_in_threadpool (locked in
test_batch_off_event_loop.py). These tests drive the handler end to end with a
stub service so the emitted ops and the 400 paths are checked.
"""

from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from tests.kept_separator_detail import kept_separator_detail

ROUTER = "routers.rip.rip"
BASE = ["protocols", "rip"]


@pytest.fixture
def commit():
    """Commit result the stub service returns; a test flips it with update()."""
    return {"status": 200, "error": None}


@pytest.fixture
def client(monkeypatch, commit):
    executed = []

    async def allow(*_args, **_kwargs):
        return None

    class Service:
        def get_version(self):
            return "1.4.3"

        def execute_batch(self, batch):
            if batch.is_empty():
                raise ValueError("Cannot execute empty batch")
            executed.append(batch.get_operations())
            return SimpleNamespace(status=commit["status"], result="", error=commit["error"])

    monkeypatch.setattr(f"{ROUTER}.require_write_permission", allow)
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", lambda _req: Service())

    from routers.rip.rip import router

    app = FastAPI()
    app.include_router(router)
    return TestClient(app), executed


def _post(test_client, operations):
    return test_client.post("/vyos/rip/batch", json={"operations": operations})


def test_batch_splits_values_onto_builder_args(client):
    test_client, executed = client
    resp = _post(test_client, [
        {"op": "set_default_information_originate"},
        {"op": "set_version", "value": "2"},
        {"op": "set_interface_send_version", "value": "eth0,2"},
        {"op": "set_interface_authentication_md5_key", "value": "eth0,1,K,1"},
        {"op": "set_interface_authentication_plaintext", "value": "eth1,a,b"},
        {"op": "delete_redistribute_metric", "value": "ospf"},
    ])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": True, "data": {"message": "RIP configuration updated"}, "error": None}
    assert executed == [[
        {"op": "set", "path": BASE + ["default-information", "originate"]},
        {"op": "set", "path": BASE + ["version", "2"]},
        {"op": "set", "path": BASE + ["interface", "eth0", "send", "version", "2"]},
        {"op": "set", "path": BASE + ["interface", "eth0", "authentication", "md5", "1", "password", "K,1"]},
        {"op": "set", "path": BASE + ["interface", "eth1", "authentication", "plaintext-password", "a,b"]},
        {"op": "delete", "path": BASE + ["redistribute", "ospf", "metric"]},
    ]]


@pytest.mark.parametrize("operation", [
    {"op": "set_version"},
    {"op": "set_version", "value": ""},
    {"op": "delete_interface"},
    {"op": "delete_interface", "value": ""},
])
def test_batch_missing_value_is_400(client, operation):
    test_client, executed = client
    resp = _post(test_client, [operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {operation['op']} requires a value"
    assert executed == []


@pytest.mark.parametrize("operation", [
    {"op": "delete_version", "value": "2"},
    {"op": "delete_rip", "value": "eth0"},
    {"op": "set_default_information_originate", "value": "true"},
    {"op": "delete_timers", "value": "update"},
])
def test_batch_value_on_zero_arg_op_is_400(client, operation):
    """A value on a zero-arg op is 400, not the op run with the value dropped."""
    test_client, executed = client
    resp = _post(test_client, [{"op": "set_network", "value": "10.0.0.0/8"}, operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {operation['op']} takes no value"
    assert executed == []


@pytest.mark.parametrize("op, value, count", [
    ("set_interface_send_version", "eth0", 2),
    ("set_interface_send_version", "eth0,", 2),
    ("set_interface_send_version", ",2", 2),
    ("set_interface_authentication_md5_key", "eth0,1", 3),
    ("set_interface_authentication_md5_key", "eth0,,K1", 3),
])
def test_batch_short_value_is_400(client, op, value, count):
    test_client, executed = client
    resp = _post(test_client, [{"op": op, "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} requires {count} values"
    assert executed == []


def test_batch_extra_part_names_the_value_count(client):
    test_client, executed = client
    resp = _post(test_client, [{"op": "delete_redistribute_metric", "value": "bgp,10"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == kept_separator_detail(
        "delete_redistribute_metric", 1, "redistribute bgp,10 is not supported on this device"
    )
    assert executed == []


@pytest.mark.parametrize("op, detail", [
    ("no_such_op", "Unknown operation: no_such_op"),
    ("m", "Unknown operation: m"),
    ("_private", "Invalid operation: _private"),
    ("get_capabilities", "Invalid operation: get_capabilities"),
])
def test_batch_unknown_op_is_400(client, op, detail):
    test_client, executed = client
    resp = _post(test_client, [{"op": op, "value": "x"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert executed == []


def test_batch_redistribute_nhrp_on_1_4_is_400(client):
    """1.4 has no ``redistribute nhrp``; the mapper gate is a 400 and nothing commits."""
    test_client, executed = client
    resp = _post(test_client, [
        {"op": "set_network", "value": "10.0.0.0/8"},
        {"op": "set_redistribute", "value": "nhrp"},
    ])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "redistribute nhrp is not supported on this device"
    assert executed == []


@pytest.mark.parametrize("op, value, detail", [
    ("set_default_distance", "256", "distance must be a number from 1 to 255"),
    ("set_default_metric", "17", "metric must be a number from 1 to 16"),
    ("set_redistribute_metric", "bgp,0", "metric must be a number from 1 to 16"),
    ("set_timers_update", "4", "timer must be a number from 5 to 2147483647"),
    ("set_timers_timeout", "2147483648", "timer must be a number from 5 to 2147483647"),
    ("set_timers_garbage_collection", "1e3", "timer must be a number from 5 to 2147483647"),
    ("set_version", "3", "version must be one of: 1, 2"),
    ("set_interface_send_version", "eth0,3", "version must be one of: 1, 2"),
    ("set_interface_receive_version", "eth0,0", "version must be one of: 1, 2"),
    ("set_network_distance_value", "10.2.0.0/16,0", "distance must be a number from 1 to 255"),
    ("set_network_distance_value", "10.2.0.1/16,50", "prefix must be an IPv4 prefix with no host bits set"),
    ("set_network_distance_access_list", "10.2.0.0/16,ACL", "access-list must be a number from 0 to 4294967295"),
    ("set_network", "10.0.0.1/8", "prefix must be an IPv4 prefix with no host bits set"),
    ("delete_route", "2001:db8::/32", "prefix must be an IPv4 prefix with no host bits set"),
    ("set_neighbor", "192.0.2.0/24", "neighbor must be an IPv4 address"),
    ("set_route_map", ".bad", "route_map name must start with a letter, digit, hyphen or underscore and contain only "
     "letters, digits, hyphen, underscore, dot and plus"),
    ("set_distribute_list_access_list_in", "ACL", "access-list must be a number from 0 to 4294967295"),
    ("set_distribute_list_interface_prefix_list_out", "eth0,PL.1",
     "prefix-list name may only contain letters, digits, hyphen and underscore"),
    ("set_interface_authentication_md5_key", "eth0,256,K1", "md5_key_id must be a number from 1 to 255"),
    ("delete_interface_authentication_md5", "eth0,0", "md5_key_id must be a number from 1 to 255"),
    ("set_interface_authentication_plaintext", "eth0,12345678901234567", "password must be at most 16 bytes"),
])
def test_batch_value_the_lab_refuses_is_400(client, op, value, detail):
    test_client, executed = client
    resp = _post(test_client, [{"op": "set_network", "value": "10.0.0.0/8"}, {"op": op, "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert executed == []


def test_batch_failed_commit_returns_error_without_data(client, commit):
    test_client, executed = client
    commit.update(status=400, error="Commit failed")
    resp = _post(test_client, [{"op": "set_default_information_originate"}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": False, "data": None, "error": "Commit failed"}
    assert len(executed) == 1


def test_batch_empty_is_500(client):
    """execute_batch raises ValueError for an empty batch; that stays a 500."""
    test_client, executed = client
    resp = _post(test_client, [])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"
    assert executed == []


@pytest.mark.parametrize("method, path", [
    ("get", "/vyos/rip/capabilities"),
    ("get", "/vyos/rip/config"),
    ("post", "/vyos/rip/batch"),
])
def test_session_lookup_http_error_is_not_a_500(monkeypatch, method, path):
    async def allow(*_args, **_kwargs):
        return None

    def no_session(_req):
        raise HTTPException(status_code=400, detail="No active instance")

    monkeypatch.setattr(f"{ROUTER}.require_read_permission", allow)
    monkeypatch.setattr(f"{ROUTER}.require_write_permission", allow)
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", no_session)

    from routers.rip.rip import router

    app = FastAPI()
    app.include_router(router)
    test_client = TestClient(app)
    kwargs = {"json": {"operations": []}} if method == "post" else {}
    resp = getattr(test_client, method)(path, **kwargs)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No active instance"


@pytest.mark.parametrize("method, path, kind", [
    ("get", "/vyos/rip/capabilities", "read"),
    ("get", "/vyos/rip/config", "read"),
    ("post", "/vyos/rip/batch", "write"),
])
def test_routes_check_the_rip_permission(monkeypatch, method, path, kind):
    from rbac_permissions import FeatureGroup

    seen = []

    def recorder(name):
        async def check(_request, feature):
            seen.append((name, feature))
            raise HTTPException(status_code=403, detail="Forbidden")
        return check

    monkeypatch.setattr(f"{ROUTER}.require_read_permission", recorder("read"))
    monkeypatch.setattr(f"{ROUTER}.require_write_permission", recorder("write"))

    from routers.rip.rip import router

    app = FastAPI()
    app.include_router(router)
    kwargs = {"json": {"operations": []}} if method == "post" else {}
    resp = getattr(TestClient(app), method)(path, **kwargs)
    assert resp.status_code == 403, resp.text
    assert seen == [(kind, FeatureGroup.RIP)]


@pytest.mark.parametrize("operation", [
    {"op": "set_interface", "value": "eth 0"},
    {"op": "delete_interface", "value": "eth'0"},
])
def test_bad_interface_name_is_400(client, operation):
    """The mapper refuses a name that cannot be one CLI word; nothing commits."""
    test_client, executed = client
    resp = _post(test_client, [{"op": "set_network", "value": "10.0.0.0/8"}, operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "interface must be an interface name"
    assert executed == []
