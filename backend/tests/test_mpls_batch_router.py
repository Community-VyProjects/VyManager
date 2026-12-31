"""MPLS router: comma-split ops, the mapper's object-name checks as 400s, missing values, failed commits.

A stub service records what each handler sends. Device calls must run off the
event loop: the app middleware records the loop thread and the stub compares
its own thread against it.
"""

import threading
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from tests.kept_separator_detail import kept_separator_detail

MODULE = "routers.mpls.mpls"
M = ["protocols", "mpls"]
LDP = M + ["ldp"]
TREE = {
    "protocols": {
        "mpls": {
            "interface": ["eth0"],
            "ldp": {
                "router-id": "192.0.2.1",
                "interface": {"eth0": {}},
                "neighbor": {"192.0.2.2": {"password": "T-secret"}},
                "discovery": {"transport-ipv4-address": "192.0.2.1"},
            },
        }
    }
}


@pytest.fixture
def commit():
    return {"status": 200, "error": None, "version": "1.4"}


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
            return TREE

        def execute_batch(self, batch):
            device_threads.append(threading.current_thread())
            if batch.is_empty():
                raise ValueError("Cannot execute empty batch")
            executed.append(batch.get_operations())
            return SimpleNamespace(status=commit["status"], result="", error=commit["error"])

    monkeypatch.setattr(f"{MODULE}.require_read_permission", read)
    monkeypatch.setattr(f"{MODULE}.require_write_permission", write)
    monkeypatch.setattr(f"{MODULE}.get_session_vyos_service", lambda _req: Service())

    from routers.mpls.mpls import router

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
    return c.http.post("/vyos/mpls/batch", json={"operations": operations})


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_batch_runs_the_ops(client, commit, version):
    commit["version"] = version
    resp = _post(client, [
        {"op": "set_interface", "value": "eth0.10"},
        {"op": "set_ldp_router_id", "value": "192.0.2.1"},
        {"op": "set_ldp_interface_disable_hello", "value": "eth0"},
        {"op": "set_ldp_neighbor_password", "value": "192.0.2.2,pass,with#!comma"},
        {"op": "set_ldp_neighbor_ttl_security", "value": "192.0.2.2,254"},
        {"op": "delete_ldp_neighbor_session_holdtime", "value": "192.0.2.2"},
        {"op": "delete_ldp_export_ipv4_filter_access_list"},
        {"op": "set_ldp_targeted_neighbor_ipv6_address", "value": "2001:db8::2"},
        {"op": "delete_ldp_targeted_neighbor"},
    ])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": True, "data": {"message": "MPLS configuration updated"}, "error": None}
    assert client.executed == [[
        {"op": "set", "path": M + ["interface", "eth0.10"]},
        {"op": "set", "path": LDP + ["router-id", "192.0.2.1"]},
        {"op": "set", "path": LDP + ["interface", "eth0", "disable-establish-hello"]},
        {"op": "set", "path": LDP + ["neighbor", "192.0.2.2", "password", "pass,with#!comma"]},
        {"op": "set", "path": LDP + ["neighbor", "192.0.2.2", "ttl-security", "254"]},
        {"op": "delete", "path": LDP + ["neighbor", "192.0.2.2", "session-holdtime"]},
        {"op": "delete", "path": LDP + ["export", "ipv4", "export-filter", "filter-access-list"]},
        {"op": "set", "path": LDP + ["targeted-neighbor", "ipv6", "address", "2001:db8::2"]},
        {"op": "delete", "path": LDP + ["targeted-neighbor"]},
    ]]
    assert client.permissions == [("write", "MPLS")]


@pytest.mark.parametrize("op", ["set_interface", "delete_ldp_neighbor", "set_ldp_router_id", "set_ldp_neighbor_password"])
@pytest.mark.parametrize("value", [None, ""])
def test_batch_missing_value_is_400(client, op, value):
    operation = {"op": op} if value is None else {"op": op, "value": value}
    resp = _post(client, [operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} requires a value"
    assert client.executed == []


@pytest.mark.parametrize("value", ["192.0.2.2", "192.0.2.2,", ",30"])
def test_short_two_arg_value_is_400(client, value):
    resp = _post(client, [{"op": "set_ldp_neighbor_session_holdtime", "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Operation set_ldp_neighbor_session_holdtime requires 2 values"
    assert client.executed == []


def test_value_on_zero_arg_op_is_400(client):
    resp = _post(client, [{"op": "delete_ldp", "value": "x"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Operation delete_ldp takes no value"
    assert client.executed == []


NEIGHBOR = "neighbor must be an IPv4 address"
INTERFACE = "interface must be an interface name"
LDP_INTERFACE = "ldp interface must be an interface name"


@pytest.mark.parametrize("op, value, detail", [
    ("set_ldp_neighbor", "192.0.2.256", NEIGHBOR),
    ("set_ldp_neighbor", "192.0.2.01", NEIGHBOR),
    ("set_ldp_neighbor", "192.0.2.2,", kept_separator_detail("set_ldp_neighbor", 1, NEIGHBOR)),
    ("set_ldp_neighbor", "192.0.2", NEIGHBOR),
    ("set_ldp_neighbor", "\u0661\u0669\u0662.0.2.2", NEIGHBOR),
    ("delete_ldp_neighbor", "2001:db8::1", NEIGHBOR),
    ("delete_ldp_neighbor", "192.0.2.2,192.0.2.3", kept_separator_detail("delete_ldp_neighbor", 1, NEIGHBOR)),
    ("set_ldp_neighbor_password", "host,secret", NEIGHBOR),
    ("delete_ldp_neighbor_password", "host", NEIGHBOR),
    ("set_ldp_neighbor_session_holdtime", "192.0.2.2/32,30", NEIGHBOR),
    ("delete_ldp_neighbor_session_holdtime", " 192.0.2.2", NEIGHBOR),
    ("set_ldp_neighbor_ttl_security", "192.0.2.2 ,254", NEIGHBOR),
    ("delete_ldp_neighbor_ttl_security", "192.0.2.2 ", NEIGHBOR),
    ("set_interface", "eth0 ", INTERFACE),
    ("set_interface", "eth0,eth1", kept_separator_detail("set_interface", 1, INTERFACE)),
    ("set_interface", "eth\u00e9", INTERFACE),
    ("delete_interface", "eth'0", INTERFACE),
    ("delete_interface", "eth0,eth1", kept_separator_detail("delete_interface", 1, INTERFACE)),
    ("set_ldp_interface", "eth0,", kept_separator_detail("set_ldp_interface", 1, LDP_INTERFACE)),
    ("delete_ldp_interface", "eth 0", LDP_INTERFACE),
    ("set_ldp_interface_disable_hello", "eth'0", LDP_INTERFACE),
    ("delete_ldp_interface_disable_hello", 'eth"0', LDP_INTERFACE),
])
def test_object_name_outside_the_lab_rule_is_400(client, op, value, detail):
    """The mapper checks the name; its ValueError is a 400 and nothing is committed."""
    resp = _post(client, [{"op": "set_ldp_router_id", "value": "192.0.2.1"}, {"op": op, "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []


@pytest.mark.parametrize("op, value", [
    ("set_ldp_neighbor", "10.0.0.255"),
    ("set_ldp_neighbor_session_holdtime", "192.0.2.2,15"),
    ("set_interface", "eth0.10.20"),
    ("set_ldp_interface", "tailscale0"),
    ("delete_ldp_interface", "pim6reg"),
    ("delete_ldp_neighbor", "10.0.0.255"),
    ("delete_interface", "pod-test"),
    ("set_ldp_router_id", "192.0.2.9"),
])
def test_lab_valid_names_pass(client, op, value):
    resp = _post(client, [{"op": op, "value": value}])
    assert resp.status_code == 200, resp.text
    assert len(client.executed) == 1


@pytest.mark.parametrize("op, detail", [
    ("no_such_op", "Unknown operation: no_such_op"),
    ("add_set", "Invalid operation: add_set"),
    ("get_capabilities", "Invalid operation: get_capabilities"),
    ("_private", "Invalid operation: _private"),
])
def test_unknown_op_is_400(client, op, detail):
    resp = _post(client, [{"op": op}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []


def test_failed_commit_reports_the_error(client, commit):
    commit.update(status=400, error="Commit failed: T-err")
    resp = _post(client, [{"op": "delete_mpls"}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": False, "data": None, "error": "Commit failed: T-err"}


def test_empty_batch_is_500(client):
    resp = _post(client, [])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"
    assert client.executed == []


def test_device_calls_run_off_the_event_loop(client):
    assert client.http.get("/vyos/mpls/config").status_code == 200
    assert _post(client, [{"op": "delete_mpls"}]).status_code == 200
    assert len(client.device_threads) == 2
    assert client.loop_threads
    for thread in client.device_threads:
        assert thread not in client.loop_threads


def test_config_returns_the_masked_parse(client):
    resp = client.http.get("/vyos/mpls/config")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["enabled"] is True
    assert body["ldp"]["neighbors"] == [
        {"address": "192.0.2.2", "password": "***", "session_holdtime": None, "ttl_security": None},
    ]
    assert "T-secret" not in resp.text
    assert client.permissions == [("read", "MPLS")]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_capabilities_serve_ranges_without_version_info(client, commit, version):
    commit["version"] = version
    resp = client.http.get("/vyos/mpls/capabilities")
    assert resp.status_code == 200, resp.text
    caps = resp.json()
    assert "version_info" not in caps
    assert caps["ranges"] == {
        "maximum_ttl": {"min": 1, "max": 255},
        "hello_timer": {"min": 1, "max": 65535},
        "session_holdtime": {"min": 15, "max": 65535},
        "ttl_security_hops": {"min": 1, "max": 254},
        "access_list": {"min": 1, "max": 2699},
    }
    assert client.permissions == [("read", "MPLS")]


@pytest.mark.parametrize("method,suffix,body", [
    ("get", "/capabilities", None),
    ("get", "/config", None),
    ("post", "/batch", {"operations": []}),
])
def test_session_400_passes_through(client, monkeypatch, method, suffix, body):
    def no_session(_req):
        raise HTTPException(status_code=400, detail="No active session")

    monkeypatch.setattr(f"{MODULE}.get_session_vyos_service", no_session)
    kwargs = {"json": body} if body is not None else {}
    resp = getattr(client.http, method)(f"/vyos/mpls{suffix}", **kwargs)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No active session"
