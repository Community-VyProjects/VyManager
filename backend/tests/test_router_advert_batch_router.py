"""Router advertisement router: group interface/prefix/nat64prefix/route binding,
missing and extra values, version gates, failed commits.

A stub service records what the handler sends. Device calls must run off the
event loop: the app middleware records the loop thread and the stub compares
its own thread against it.
"""

import threading
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

ROUTER = "routers.router_advert.router_advert"
ROOT = ["service", "router-advert"]
IFACE = ROOT + ["interface", "eth0"]
P = "2001:db8:1::/64"
N64 = "64:ff9b::/96"
RT = "2001:db8:2::/64"


@pytest.fixture
def commit():
    return {"status": 200, "error": None, "version": "1.5"}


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
            return {"service": {"router-advert": {"interface": {"eth0": {"managed-flag": {}}}}}}

        def execute_batch(self, batch):
            device_threads.append(threading.current_thread())
            if not batch.get_operations():
                raise ValueError("Cannot execute empty batch")
            executed.append(batch.get_operations())
            return SimpleNamespace(status=commit["status"], result="", error=commit["error"])

    monkeypatch.setattr(f"{ROUTER}.require_read_permission", read)
    monkeypatch.setattr(f"{ROUTER}.require_write_permission", write)
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", lambda _req: Service())

    from routers.router_advert.router_advert import router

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
    return c.http.post("/vyos/router-advert/batch", json={"groups": groups})


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_batch_binds_interface_context_and_value(client, commit, version):
    commit["version"] = version
    resp = _post(client, [
        {"interface": " eth0 ", "operations": [
            {"op": "set_interface"},
            {"op": "set_interface_hop_limit", "value": " 64 "},
            {"op": "set_interface_auto_ignore", "value": "2001:db8:9::/64"},
            {"op": "delete_interface_interval"},
        ]},
        {"interface": "eth0", "prefix": P, "operations": [
            {"op": "set_prefix"},
            {"op": "set_prefix_valid_lifetime", "value": "infinity"},
            {"op": "delete_prefix_no_on_link_flag"},
        ]},
        {"interface": "eth0", "nat64prefix": N64, "operations": [
            {"op": "set_nat64prefix_valid_lifetime", "value": "1800"},
        ]},
        {"interface": "eth0", "route": RT, "operations": [
            {"op": "set_route_preference", "value": "low"},
        ]},
    ])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "success": True,
        "data": {"message": "Router advertisement configuration updated"},
        "error": None,
    }
    assert client.executed == [[
        {"op": "set", "path": IFACE},
        {"op": "set", "path": IFACE + ["hop-limit", "64"]},
        {"op": "set", "path": IFACE + ["auto-ignore", "2001:db8:9::/64"]},
        {"op": "delete", "path": IFACE + ["interval"]},
        {"op": "set", "path": IFACE + ["prefix", P]},
        {"op": "set", "path": IFACE + ["prefix", P, "valid-lifetime", "infinity"]},
        {"op": "delete", "path": IFACE + ["prefix", P, "no-on-link-flag"]},
        {"op": "set", "path": IFACE + ["nat64prefix", N64, "valid-lifetime", "1800"]},
        {"op": "set", "path": IFACE + ["route", RT, "route-preference", "low"]},
    ]]
    assert client.permissions == [("write", "ROUTER_ADVERT")]


def test_batch_deletes_the_service_root(client):
    """The last interface delete removes `service router-advert`, bare node included."""
    resp = _post(client, [{"operations": [{"op": "delete_router_advert"}]}])
    assert resp.status_code == 200, resp.text
    assert client.executed == [[{"op": "delete", "path": ROOT}]]


def test_batch_writes_1_5_leaves_on_1_5(client):
    resp = _post(client, [
        {"interface": "eth0", "operations": [
            {"op": "set_interface_captive_portal", "value": "https://portal.example/api"},
        ]},
        {"interface": "eth0", "prefix": "::/64", "operations": [
            {"op": "set_prefix_base_interface", "value": "eth1"},
        ]},
    ])
    assert resp.status_code == 200, resp.text
    assert client.executed == [[
        {"op": "set", "path": IFACE + ["captive-portal", "https://portal.example/api"]},
        {"op": "set", "path": IFACE + ["prefix", "::/64", "base-interface", "eth1"]},
    ]]


@pytest.mark.parametrize("group, detail", [
    ({"interface": "eth0", "operations": [{"op": "set_interface_captive_portal", "value": "https://p"}]},
     "router-advert captive-portal is not supported on this device"),
    ({"interface": "eth0", "prefix": "::/64", "operations": [{"op": "delete_prefix_base_interface"}]},
     "router-advert prefix base-interface is not supported on this device"),
])
def test_batch_rejects_1_5_leaves_on_1_4_without_commit(client, commit, group, detail):
    commit["version"] = "1.4"
    resp = _post(client, [
        {"interface": "eth0", "operations": [{"op": "set_interface_managed_flag"}]},
        group,
    ])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []
    assert client.device_threads == []


@pytest.mark.parametrize("group, detail", [
    ({"interface": None, "operations": [{"op": "set_interface"}]}, "Operation set_interface requires interface"),
    ({"interface": "  ", "operations": [{"op": "delete_interface"}]}, "Operation delete_interface requires interface"),
    ({"interface": "eth0", "operations": [{"op": "set_prefix"}]}, "Operation set_prefix requires prefix"),
    ({"interface": "eth0", "prefix": "", "operations": [{"op": "delete_prefix"}]}, "Operation delete_prefix requires prefix"),
    ({"interface": "eth0", "operations": [{"op": "set_nat64prefix"}]}, "Operation set_nat64prefix requires nat64prefix"),
    ({"interface": "eth0", "operations": [{"op": "delete_route"}]}, "Operation delete_route requires route"),
    ({"interface": "eth0", "prefix": P, "operations": [{"op": "set_interface"}]}, "Operation set_interface takes no prefix"),
    ({"interface": "eth0", "prefix": P, "operations": [{"op": "set_interface_auto_ignore", "value": P}]},
     "Operation set_interface_auto_ignore takes no prefix"),
    ({"interface": "eth0", "route": RT, "operations": [{"op": "set_prefix"}]}, "Operation set_prefix requires prefix"),
    ({"interface": "eth0", "prefix": P, "route": RT, "operations": [{"op": "set_prefix"}]}, "Operation set_prefix takes no route"),
    ({"interface": "eth0", "operations": [{"op": "delete_router_advert"}]}, "Operation delete_router_advert takes no interface"),
    ({"route": RT, "operations": [{"op": "delete_router_advert"}]}, "Operation delete_router_advert takes no route"),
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
    ({"interface": "eth0", "operations": [{"op": "set_interface_hop_limit"}]}, "Operation set_interface_hop_limit requires a value"),
    ({"interface": "eth0", "operations": [{"op": "set_interface_hop_limit", "value": ""}]}, "Operation set_interface_hop_limit requires a value"),
    ({"interface": "eth0", "operations": [{"op": "set_interface_dnssl", "value": "  "}]}, "Operation set_interface_dnssl requires a value"),
    ({"interface": "eth0", "prefix": P, "operations": [{"op": "set_prefix_valid_lifetime"}]}, "Operation set_prefix_valid_lifetime requires a value"),
    ({"interface": "eth0", "operations": [{"op": "set_interface_managed_flag", "value": "x"}]}, "Operation set_interface_managed_flag takes no value"),
    ({"interface": "eth0", "operations": [{"op": "delete_interface_hop_limit", "value": "64"}]}, "Operation delete_interface_hop_limit takes no value"),
    ({"interface": "eth0", "route": RT, "operations": [{"op": "delete_route", "value": RT}]}, "Operation delete_route takes no value"),
    ({"operations": [{"op": "delete_router_advert", "value": "x"}]}, "Operation delete_router_advert takes no value"),
])
def test_batch_missing_or_extra_value_is_400(client, group, detail):
    resp = _post(client, [group])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []


def test_batch_keeps_a_comma_inside_a_value(client):
    resp = _post(client, [{"interface": "eth0", "operations": [
        {"op": "set_interface_captive_portal", "value": "https://p.example/api?a=1,2"},
    ]}])
    assert resp.status_code == 200, resp.text
    assert client.executed == [[{"op": "set", "path": IFACE + ["captive-portal", "https://p.example/api?a=1,2"]}]]


@pytest.mark.parametrize("op, detail", [
    ("no_such_op", "Unknown operation: no_such_op"),
    ("add_set", "Invalid operation: add_set"),
    ("_versioned_path", "Invalid operation: _versioned_path"),
    ("get_capabilities", "Invalid operation: get_capabilities"),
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
    assert resp.json() == {"success": True, "data": {"message": "No operations to execute"}, "error": None}
    assert client.executed == []
    assert client.device_threads == []


def test_execute_batch_value_error_is_500(client, monkeypatch):
    from vyos_builders.router_advert import RouterAdvertBatchBuilder

    monkeypatch.setattr(RouterAdvertBatchBuilder, "is_empty", lambda self: False)
    resp = _post(client, [{"interface": "eth0", "operations": []}])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"


def test_device_calls_run_off_the_event_loop(client):
    assert client.http.get("/vyos/router-advert/config").status_code == 200
    assert _post(client, [{"interface": "eth0", "operations": [{"op": "delete_interface"}]}]).status_code == 200
    assert len(client.device_threads) == 2
    assert client.loop_threads
    for thread in client.device_threads:
        assert thread not in client.loop_threads


def test_config_returns_the_parse(client):
    resp = client.http.get("/vyos/router-advert/config")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["configured"] is True
    assert [item["name"] for item in body["interfaces"]] == ["eth0"]
    assert body["interfaces"][0]["managed_flag"] is True
    assert client.permissions == [("read", "ROUTER_ADVERT")]


def test_capabilities_route(client, commit):
    commit["version"] = "1.4"
    resp = client.http.get("/vyos/router-advert/capabilities")
    assert resp.status_code == 200, resp.text
    assert resp.json()["features"] == {"captive_portal": False, "prefix_base_interface": False}
    assert client.permissions == [("read", "ROUTER_ADVERT")]


@pytest.mark.parametrize("method,path,body", [
    ("get", "/vyos/router-advert/capabilities", None),
    ("get", "/vyos/router-advert/config", None),
    ("post", "/vyos/router-advert/batch", {"groups": []}),
])
def test_session_400_passes_through(client, monkeypatch, method, path, body):
    def no_session(_req):
        raise HTTPException(status_code=400, detail="No active session")

    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", no_session)
    resp = getattr(client.http, method)(path, **({"json": body} if body is not None else {}))
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No active session"
