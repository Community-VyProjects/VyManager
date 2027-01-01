"""NDP proxy router: group interface/prefix binding, missing and extra values, failed commits.

A stub service records what the handler sends. Device calls must run off the
event loop: the app middleware records the loop thread and the stub compares
its own thread against it.
"""

import threading
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

ROUTER = "routers.ndp_proxy.ndp_proxy"
ROOT = ["service", "ndp-proxy"]
IFACE = ROOT + ["interface", "eth0"]
PREFIX = IFACE + ["prefix", "2001:db8::/64"]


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
            return {"service": {"ndp-proxy": {"interface": {"eth0": {"prefix": {"2001:db8::/64": {}}}}}}}

        def execute_batch(self, batch):
            device_threads.append(threading.current_thread())
            if not batch.get_operations():
                raise ValueError("Cannot execute empty batch")
            executed.append(batch.get_operations())
            return SimpleNamespace(status=commit["status"], result="", error=commit["error"])

    monkeypatch.setattr(f"{ROUTER}.require_read_permission", read)
    monkeypatch.setattr(f"{ROUTER}.require_write_permission", write)
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", lambda _req: Service())

    from routers.ndp_proxy.ndp_proxy import router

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


def _post(c, groups):
    return c.http.post("/vyos/ndp-proxy/batch", json={"groups": groups})


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_batch_binds_interface_prefix_and_value(client, commit, version):
    commit["version"] = version
    resp = _post(client, [
        {"interface": None, "prefix": None, "operations": [
            {"op": "set_route_refresh", "value": " 20000 "},
        ]},
        {"interface": "eth0", "prefix": None, "operations": [
            {"op": "set_interface"},
            {"op": "set_interface_timeout", "value": "800"},
            {"op": "delete_interface_ttl"},
        ]},
        {"interface": " eth0 ", "prefix": "2001:db8::/64", "operations": [
            {"op": "set_prefix"},
            {"op": "set_prefix_mode", "value": "interface"},
            {"op": "set_prefix_interface", "value": "eth1"},
        ]},
    ])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "success": True,
        "data": {"message": "NDP proxy configuration updated"},
        "error": None,
    }
    assert client.executed == [[
        {"op": "set", "path": ROOT + ["route-refresh", "20000"]},
        {"op": "set", "path": IFACE},
        {"op": "set", "path": IFACE + ["timeout", "800"]},
        {"op": "delete", "path": IFACE + ["ttl"]},
        {"op": "set", "path": PREFIX},
        {"op": "set", "path": PREFIX + ["mode", "interface"]},
        {"op": "set", "path": PREFIX + ["interface", "eth1"]},
    ]]
    assert client.permissions == [("write", "NDP_PROXY")]


def test_batch_deletes_the_service_root(client):
    """The page's service delete removes `service ndp-proxy`, bare node included."""
    resp = _post(client, [{"operations": [{"op": "delete_ndp_proxy"}]}])
    assert resp.status_code == 200, resp.text
    assert client.executed == [[{"op": "delete", "path": ROOT}]]


@pytest.mark.parametrize("group, detail", [
    ({"interface": None, "operations": [{"op": "set_interface"}]}, "Operation set_interface requires interface"),
    ({"interface": "  ", "operations": [{"op": "delete_interface"}]}, "Operation delete_interface requires interface"),
    ({"interface": "eth0", "operations": [{"op": "set_prefix"}]}, "Operation set_prefix requires prefix"),
    ({"interface": "eth0", "prefix": "", "operations": [{"op": "delete_prefix"}]}, "Operation delete_prefix requires prefix"),
    ({"interface": "eth0", "prefix": "2001:db8::/64", "operations": [{"op": "set_interface"}]}, "Operation set_interface takes no prefix"),
    ({"interface": "eth0", "operations": [{"op": "set_route_refresh", "value": "20000"}]}, "Operation set_route_refresh takes no interface"),
    ({"prefix": "2001:db8::/64", "operations": [{"op": "delete_ndp_proxy"}]}, "Operation delete_ndp_proxy takes no prefix"),
])
def test_batch_missing_or_extra_context_is_400(client, group, detail):
    resp = _post(client, [
        {"interface": "eth9", "operations": [{"op": "set_interface"}]},
        group,
    ])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []


@pytest.mark.parametrize("group, detail", [
    ({"operations": [{"op": "set_route_refresh"}]}, "Operation set_route_refresh requires a value"),
    ({"operations": [{"op": "set_route_refresh", "value": ""}]}, "Operation set_route_refresh requires a value"),
    ({"operations": [{"op": "set_route_refresh", "value": "  "}]}, "Operation set_route_refresh requires a value"),
    ({"interface": "eth0", "operations": [{"op": "set_interface_timeout"}]}, "Operation set_interface_timeout requires a value"),
    ({"interface": "eth0", "operations": [{"op": "set_interface_ttl", "value": " "}]}, "Operation set_interface_ttl requires a value"),
    ({"interface": "eth0", "prefix": "2001:db8::/64", "operations": [{"op": "set_prefix_mode"}]}, "Operation set_prefix_mode requires a value"),
    ({"interface": "eth0", "operations": [{"op": "set_interface", "value": "x"}]}, "Operation set_interface takes no value"),
    ({"interface": "eth0", "prefix": "2001:db8::/64", "operations": [{"op": "delete_prefix_mode", "value": "auto"}]}, "Operation delete_prefix_mode takes no value"),
    ({"operations": [{"op": "delete_route_refresh", "value": "20000"}]}, "Operation delete_route_refresh takes no value"),
])
def test_batch_missing_or_extra_value_is_400(client, group, detail):
    resp = _post(client, [group])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []


@pytest.mark.parametrize("group, detail", [
    ({"interface": "eth 1", "operations": [{"op": "set_interface"}]}, "interface must be an interface name"),
    (
        {"interface": "eth0", "prefix": "2001:db8::/64", "operations": [{"op": "set_prefix_interface", "value": "eth'1"}]},
        "prefix interface must be an interface name",
    ),
    (
        {"interface": "eth0", "prefix": "2001:db8::/64", "operations": [{"op": "set_prefix_mode", "value": "other"}]},
        "prefix mode must be one of: static, auto, interface",
    ),
])
def test_a_refused_value_is_400(client, group, detail):
    resp = _post(client, [{"interface": "eth9", "operations": [{"op": "set_interface"}]}, group])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []


@pytest.mark.parametrize("op, detail", [
    ("no_such_op", "Unknown operation: no_such_op"),
    ("add_set", "Invalid operation: add_set"),
    ("_private", "Invalid operation: _private"),
])
def test_batch_unknown_op_is_400(client, op, detail):
    resp = _post(client, [{"interface": "eth0", "operations": [{"op": op}]}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []


def test_failed_commit_reports_the_error(client, commit):
    commit.update(status=400, error="Commit failed: T-err")
    resp = _post(client, [{"interface": "eth0", "operations": [{"op": "delete_interface"}]}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": False, "data": None, "error": "Commit failed: T-err"}


def test_batch_with_no_ops_skips_the_device(client):
    resp = _post(client, [{"interface": "eth0", "operations": []}])
    assert resp.status_code == 200, resp.text
    assert resp.json()["success"] is True
    assert client.executed == []
    assert client.device_threads == []


def test_execute_batch_value_error_is_500(client, monkeypatch):
    from vyos_builders.ndp_proxy import NdpProxyBatchBuilder

    monkeypatch.setattr(NdpProxyBatchBuilder, "is_empty", lambda self: False)
    resp = _post(client, [{"interface": "eth0", "operations": []}])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"


def test_device_calls_run_off_the_event_loop(client):
    assert client.http.get("/vyos/ndp-proxy/config").status_code == 200
    assert _post(client, [{"interface": "eth0", "operations": [{"op": "delete_interface"}]}]).status_code == 200
    assert len(client.device_threads) == 2
    assert client.loop_threads
    for thread in client.device_threads:
        assert thread not in client.loop_threads


def test_config_returns_the_parse(client):
    resp = client.http.get("/vyos/ndp-proxy/config")
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "configured": True,
        "route_refresh": None,
        "interfaces": [{
            "name": "eth0",
            "disabled": False,
            "enable_router_bit": False,
            "timeout": None,
            "ttl": None,
            "prefixes": [{"prefix": "2001:db8::/64", "disabled": False, "mode": None, "interface": None}],
        }],
    }
    assert client.permissions == [("read", "NDP_PROXY")]


@pytest.mark.parametrize("method,path,body", [
    ("get", "/vyos/ndp-proxy/capabilities", None),
    ("get", "/vyos/ndp-proxy/config", None),
    ("post", "/vyos/ndp-proxy/batch", {"groups": []}),
])
def test_session_400_passes_through(client, monkeypatch, method, path, body):
    def no_session(_req):
        raise HTTPException(status_code=400, detail="No active session")

    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", no_session)
    resp = getattr(client.http, method)(path, **({"json": body} if body is not None else {}))
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No active session"
