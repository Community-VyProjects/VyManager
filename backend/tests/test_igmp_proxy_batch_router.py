"""IGMP proxy batch route: group interface binding, HTTP 400 on a bad op or value.

execute_batch and get_full_config run through run_in_threadpool (locked in
test_batch_off_event_loop.py). These tests drive the handlers with a stub
service so the emitted ops and the 400/500 paths are checked.
"""

from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

ROUTER = "routers.igmp_proxy.igmp_proxy"
BASE = ["protocols", "igmp-proxy"]
URL = "/vyos/igmp-proxy/batch"


class Service:
    def __init__(self, version="1.5", status=200, error=None):
        self.version = version
        self.status = status
        self.error = error
        self.executed = []

    def get_version(self):
        return self.version

    def get_full_config(self, refresh=False):
        return {}

    def execute_batch(self, batch):
        if batch.is_empty():
            raise ValueError("Cannot execute empty batch")
        self.executed.append(batch.get_operations())
        return SimpleNamespace(status=self.status, result="", error=self.error)


def _client(monkeypatch, service):
    async def allow(*_args, **_kwargs):
        return None

    monkeypatch.setattr(f"{ROUTER}.require_write_permission", allow)
    monkeypatch.setattr(f"{ROUTER}.require_read_permission", allow)
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", lambda _req: service)

    from routers.igmp_proxy.igmp_proxy import router

    app = FastAPI()
    app.include_router(router)
    return TestClient(app, raise_server_exceptions=False)


@pytest.fixture
def client(monkeypatch):
    service = Service()
    return _client(monkeypatch, service), service


def _post(test_client, groups):
    return test_client.post(URL, json={"groups": groups})


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_batch_ops_are_exact(monkeypatch, version):
    service = Service(version=version)
    test_client = _client(monkeypatch, service)
    resp = _post(test_client, [
        {"operations": [{"op": "set_disable"}, {"op": "delete_disable_quickleave"}]},
        {"interface": "eth0", "operations": [
            {"op": "set_interface"},
            {"op": "set_interface_role", "value": "upstream"},
            {"op": "set_interface_threshold", "value": "5"},
            {"op": "set_interface_alt_subnet", "value": "10.0.0.0/24"},
            {"op": "delete_interface_all_whitelists"},
        ]},
        {"interface": "eth1", "operations": [
            {"op": "delete_interface_role"},
            {"op": "delete_interface_whitelist", "value": "239.1.0.0/16"},
            {"op": "delete_interface_all_alt_subnets"},
        ]},
    ])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": True, "data": {"message": "IGMP proxy configuration updated"}, "error": None}
    eth0 = BASE + ["interface", "eth0"]
    eth1 = BASE + ["interface", "eth1"]
    assert service.executed == [[
        {"op": "set", "path": BASE + ["disable"]},
        {"op": "delete", "path": BASE + ["disable-quickleave"]},
        {"op": "set", "path": eth0},
        {"op": "set", "path": eth0 + ["role", "upstream"]},
        {"op": "set", "path": eth0 + ["threshold", "5"]},
        {"op": "set", "path": eth0 + ["alt-subnet", "10.0.0.0/24"]},
        {"op": "delete", "path": eth0 + ["whitelist"]},
        {"op": "delete", "path": eth1 + ["role"]},
        {"op": "delete", "path": eth1 + ["whitelist", "239.1.0.0/16"]},
        {"op": "delete", "path": eth1 + ["alt-subnet"]},
    ]]


def test_delete_igmp_proxy_is_one_global_op(client):
    test_client, service = client
    resp = _post(test_client, [{"operations": [{"op": "delete_igmp_proxy"}]}])
    assert resp.status_code == 200, resp.text
    assert service.executed == [[{"op": "delete", "path": BASE}]]


@pytest.mark.parametrize("group, detail", [
    ({"operations": [{"op": "not_an_op"}]}, "Unknown operation: not_an_op"),
    ({"interface": "eth0", "operations": [{"op": "not_an_op"}]}, "Unknown operation: not_an_op"),
    ({"operations": [{"op": "get_capabilities"}]}, "Invalid operation: get_capabilities"),
    ({"interface": "eth0", "operations": [{"op": "add_set", "value": "x"}]}, "Invalid operation: add_set"),
    ({"operations": [{"op": "_base"}]}, "Invalid operation: _base"),
])
def test_bad_op_is_400(client, group, detail):
    test_client, service = client
    resp = _post(test_client, [group])
    assert resp.status_code == 400
    assert resp.json()["detail"] == detail
    assert service.executed == []


@pytest.mark.parametrize("operation", [
    {"op": "delete_interface"},
    {"op": "set_interface_role", "value": "upstream"},
    {"op": "delete_interface_all_whitelists"},
])
def test_interface_op_without_interface_is_400(client, operation):
    test_client, service = client
    resp = _post(test_client, [{"operations": [{"op": "set_disable"}, operation]}])
    assert resp.status_code == 400
    assert resp.json()["detail"] == f"Operation {operation['op']} requires an interface"
    assert service.executed == []


@pytest.mark.parametrize("group", [
    {"operations": [{"op": "set_disable", "value": "x"}]},
    {"operations": [{"op": "delete_igmp_proxy", "value": "eth0"}]},
    {"interface": "eth0", "operations": [{"op": "delete_interface", "value": "eth1"}]},
    {"interface": "eth0", "operations": [{"op": "delete_interface_all_alt_subnets", "value": "10.0.0.0/24"}]},
])
def test_value_on_valueless_op_is_400(client, group):
    test_client, service = client
    resp = _post(test_client, [group])
    assert resp.status_code == 400
    assert resp.json()["detail"] == f"Operation {group['operations'][0]['op']} takes no value"
    assert service.executed == []


@pytest.mark.parametrize("op", ["set_disable", "delete_igmp_proxy"])
def test_global_op_in_an_interface_group_is_400(client, op):
    test_client, service = client
    resp = _post(test_client, [{"interface": "eth0", "operations": [{"op": op}]}])
    assert resp.status_code == 400
    assert resp.json()["detail"] == f"Operation {op} takes no interface"
    assert service.executed == []


@pytest.mark.parametrize("operation", [
    {"op": "set_interface_role"},
    {"op": "set_interface_threshold", "value": ""},
    {"op": "delete_interface_whitelist", "value": "  "},
])
def test_missing_value_is_400(client, operation):
    test_client, service = client
    resp = _post(test_client, [{"interface": "eth0", "operations": [operation]}])
    assert resp.status_code == 400
    assert resp.json()["detail"] == f"Operation {operation['op']} requires a value"
    assert service.executed == []


def test_an_unknown_role_is_400(client):
    test_client, service = client
    resp = _post(test_client, [{"interface": "eth0", "operations": [{"op": "set_interface_role", "value": "other"}]}])
    assert resp.status_code == 400
    assert resp.json()["detail"] == "role must be one of: upstream, downstream, disabled"
    assert service.executed == []


@pytest.mark.parametrize("interface", ["", " ", "eth 0"])
def test_blank_interface_is_rejected(client, interface):
    test_client, service = client
    resp = _post(test_client, [{"interface": interface, "operations": [{"op": "delete_interface"}]}])
    assert resp.status_code == 422
    assert service.executed == []


def test_empty_batch_returns_success_without_the_device(client):
    test_client, service = client
    for body in ([], [{"operations": []}]):
        resp = _post(test_client, body)
        assert resp.status_code == 200
        assert resp.json() == {"success": True, "data": {"message": "No operations to execute"}, "error": None}
    assert service.executed == []


class BrokenService(Service):
    def execute_batch(self, batch):
        raise ValueError("boom")


def test_execute_batch_value_error_stays_500(monkeypatch):
    test_client = _client(monkeypatch, BrokenService())
    resp = _post(test_client, [{"operations": [{"op": "set_disable"}]}])
    assert resp.status_code == 500
    assert resp.json()["detail"] == "Internal server error"


def test_failed_commit_returns_success_false(monkeypatch):
    service = Service(status=400, error="Commit failed")
    test_client = _client(monkeypatch, service)
    resp = _post(test_client, [{"interface": "eth0", "operations": [{"op": "delete_interface"}]}])
    assert resp.status_code == 200
    assert resp.json() == {"success": False, "data": None, "error": "Commit failed"}


def test_capabilities_route_has_no_version_info(client):
    test_client, _service = client
    resp = test_client.get("/vyos/igmp-proxy/capabilities")
    assert resp.status_code == 200
    body = resp.json()
    assert "version_info" not in body
    assert body["version"] == "1.5"


@pytest.mark.parametrize("method,path", [
    ("get", "/vyos/igmp-proxy/capabilities"),
    ("get", "/vyos/igmp-proxy/config"),
    ("post", URL),
])
@pytest.mark.parametrize("status", [400, 409])
def test_session_http_error_passes_through(monkeypatch, method, path, status):
    async def allow(*_args, **_kwargs):
        return None

    def no_session(_req):
        raise HTTPException(status_code=status, detail="No active session")

    monkeypatch.setattr(f"{ROUTER}.require_write_permission", allow)
    monkeypatch.setattr(f"{ROUTER}.require_read_permission", allow)
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", no_session)

    from routers.igmp_proxy.igmp_proxy import router

    app = FastAPI()
    app.include_router(router)
    kwargs = {"json": {"groups": [{"operations": [{"op": "set_disable"}]}]}} if method == "post" else {}
    resp = getattr(TestClient(app), method)(path, **kwargs)
    assert resp.status_code == status
    assert resp.json()["detail"] == "No active session"


@pytest.mark.parametrize("method,path,kind", [
    ("get", "/vyos/igmp-proxy/capabilities", "read"),
    ("get", "/vyos/igmp-proxy/config", "read"),
    ("post", URL, "write"),
])
def test_routes_check_the_igmp_proxy_permission(monkeypatch, method, path, kind):
    from rbac_permissions import FeatureGroup

    seen = []

    def recorder(name):
        async def check(_request, feature):
            seen.append((name, feature))
            raise HTTPException(status_code=403, detail="Forbidden")
        return check

    monkeypatch.setattr(f"{ROUTER}.require_read_permission", recorder("read"))
    monkeypatch.setattr(f"{ROUTER}.require_write_permission", recorder("write"))

    from routers.igmp_proxy.igmp_proxy import router

    app = FastAPI()
    app.include_router(router)
    kwargs = {"json": {"groups": []}} if method == "post" else {}
    resp = getattr(TestClient(app), method)(path, **kwargs)
    assert resp.status_code == 403, resp.text
    assert seen == [(kind, FeatureGroup.IGMP_PROXY)]


@pytest.mark.parametrize("interface", ["eth0,x", "eth'0", 'eth"0', "eth\u00e9"])
@pytest.mark.parametrize("operation", [
    {"op": "set_interface"},
    {"op": "delete_interface"},
    {"op": "set_interface_role", "value": "upstream"},
    {"op": "delete_interface_role"},
])
def test_bad_interface_name_is_400(client, interface, operation):
    """The mapper's ValueError is a 400 with its text, and nothing is committed."""
    test_client, service = client
    resp = _post(test_client, [
        {"operations": [{"op": "set_disable"}]},
        {"interface": interface, "operations": [operation]},
    ])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "interface must be an interface name"
    assert service.executed == []
