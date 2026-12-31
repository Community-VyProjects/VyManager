"""mDNS repeater router: comma dispatch, 400s, value checks, failed commits.

A stub service records what the handler sends. Device calls must run off the
event loop: the app middleware records the loop thread and the stub compares
its own thread against it.
"""

import threading
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from tests.kept_separator_detail import kept_separator_detail

ROUTER = "routers.mdns.mdns"
REPEATER = ["service", "mdns", "repeater"]
ROLLING = "2026.09.23-0027-rolling"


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

    from routers.mdns.mdns import router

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
    return c.http.post("/vyos/mdns/batch", json={"operations": operations})


@pytest.mark.parametrize("version", ["1.4", "1.5", ROLLING])
def test_batch_sends_builder_paths(client, commit, version):
    commit["version"] = version
    resp = _post(client, [
        {"op": "set_interface", "value": "eth0"},
        {"op": "set_interface", "value": "eth1.100"},
        {"op": "set_allow_service", "value": "_airplay._tcp"},
        {"op": "set_browse_domain", "value": "example.com"},
        {"op": "set_cache_entries", "value": "0"},
        {"op": "set_ip_version", "value": "ipv6"},
        {"op": "set_vrrp_disable"},
        {"op": "delete_disable"},
        {"op": "delete_interface", "value": "eth2"},
        {"op": "delete_allow_services"},
    ])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "success": True,
        "data": {"message": "mDNS repeater configuration updated"},
        "error": None,
    }
    assert client.executed == [[
        {"op": "set", "path": REPEATER + ["interface", "eth0"]},
        {"op": "set", "path": REPEATER + ["interface", "eth1.100"]},
        {"op": "set", "path": REPEATER + ["allow-service", "_airplay._tcp"]},
        {"op": "set", "path": REPEATER + ["browse-domain", "example.com"]},
        {"op": "set", "path": REPEATER + ["cache-entries", "0"]},
        {"op": "set", "path": REPEATER + ["ip-version", "ipv6"]},
        {"op": "set", "path": REPEATER + ["vrrp-disable"]},
        {"op": "delete", "path": REPEATER + ["disable"]},
        {"op": "delete", "path": REPEATER + ["interface", "eth2"]},
        {"op": "delete", "path": REPEATER + ["allow-service"]},
    ]]
    assert client.permissions == [("write", "MDNS")]


def test_device_calls_run_off_the_event_loop(client):
    assert client.http.get("/vyos/mdns/config").status_code == 200
    assert _post(client, [{"op": "delete_mdns"}]).status_code == 200
    assert len(client.device_threads) == 2
    assert client.loop_threads
    for thread in client.device_threads:
        assert thread not in client.loop_threads


@pytest.mark.parametrize("operation", [
    {"op": "set_interface"},
    {"op": "set_interface", "value": ""},
    {"op": "delete_interface"},
    {"op": "set_allow_service"},
    {"op": "delete_browse_domain", "value": ""},
    {"op": "set_cache_entries"},
    {"op": "set_ip_version"},
])
def test_batch_missing_value_is_400(client, operation):
    resp = _post(client, [operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {operation['op']} requires a value"
    assert client.executed == []


@pytest.mark.parametrize("op", [
    "delete_mdns", "set_disable", "delete_disable", "set_vrrp_disable", "delete_vrrp_disable",
    "delete_interfaces", "delete_allow_services", "delete_browse_domains", "delete_cache_entries",
    "delete_ip_version",
])
def test_batch_value_on_zero_arg_op_is_400(client, op):
    """A zero-argument op given a value is refused: dropping the value would run the wider delete."""
    resp = _post(client, [
        {"op": "set_interface", "value": "eth0"},
        {"op": op, "value": "x"},
    ])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} takes no value"
    assert client.executed == []


@pytest.mark.parametrize("op", ["no_such_op", "get_capabilities", "add_set", "_ops", "set_repeater"])
def test_batch_unknown_or_internal_op_is_400(client, op):
    resp = _post(client, [{"op": op, "value": "x"}])
    assert resp.status_code == 400, resp.text
    assert client.executed == []


@pytest.mark.parametrize("operation, detail", [
    (
        {"op": "set_interface", "value": "eth0,eth1"},
        kept_separator_detail("set_interface", 1, "interface must be an interface name"),
    ),
    ({"op": "delete_interface", "value": "eth 0"}, "interface must be an interface name"),
    (
        {"op": "set_allow_service", "value": "bad/name"},
        "allow-service must contain only letters, digits, hyphens, underscores and dots",
    ),
    (
        {"op": "set_browse_domain", "value": "-bad"},
        "browse-domain must be a domain name: letters, digits, hyphens and dots, starting with a letter or digit",
    ),
    ({"op": "set_cache_entries", "value": "65536"}, "cache-entries must be a number from 0 to 65535"),
    ({"op": "set_ip_version", "value": "ipv5"}, "ip-version must be one of: ipv4, ipv6, both"),
])
def test_batch_refused_value_is_400(client, operation, detail):
    resp = _post(client, [
        {"op": "set_vrrp_disable"},
        operation,
    ])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []
    assert client.device_threads == []


def test_empty_batch_stays_500(client):
    resp = _post(client, [])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"
    assert client.executed == []


def test_batch_value_error_from_device_is_500(client, commit):
    """A ValueError from execute_batch is not a refused value; it stays a 500."""
    commit["execute_error"] = "Cannot execute empty batch"
    resp = _post(client, [{"op": "delete_mdns"}])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"


def test_failed_commit_reports_the_error(client, commit):
    commit.update(status=400, error="mDNS repeater requires at least 2 configured interfaces!")
    resp = _post(client, [{"op": "delete_disable"}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "success": False,
        "data": None,
        "error": "mDNS repeater requires at least 2 configured interfaces!",
    }


def test_config_route_parses_through_the_mapper(client, config):
    config["service"] = {
        "mdns": {
            "repeater": {
                "interface": ["eth0", "eth1"],
                "ip-version": "ipv4",
                "vrrp-disable": {},
            },
        },
    }
    resp = client.http.get("/vyos/mdns/config")
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "configured": True,
        "repeater_configured": True,
        "disable": False,
        "vrrp_disable": True,
        "interfaces": ["eth0", "eth1"],
        "allow_services": [],
        "browse_domains": [],
        "cache_entries": None,
        "ip_version": "ipv4",
    }
    assert client.permissions == [("read", "MDNS")]


def test_config_route_absent_node_is_unconfigured(client):
    resp = client.http.get("/vyos/mdns/config")
    assert resp.status_code == 200, resp.text
    assert resp.json()["configured"] is False
    assert resp.json()["repeater_configured"] is False


@pytest.mark.parametrize("version", ["1.4", "1.5", ROLLING])
def test_capabilities_route(client, commit, version):
    commit["version"] = version
    resp = client.http.get("/vyos/mdns/capabilities")
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "values": {"ip_versions": ["ipv4", "ipv6", "both"]},
        "ranges": {"cache_entries": {"min": 0, "max": 65535}},
        "defaults": {"cache_entries": "4096", "ip_version": "both"},
    }
    assert client.permissions == [("read", "MDNS")]
    assert client.device_threads == []


def test_only_the_three_routes_exist():
    from routers.mdns.mdns import router

    assert all(isinstance(route, APIRoute) for route in router.routes)
    assert sorted((route.path, sorted(route.methods)) for route in router.routes if isinstance(route, APIRoute)) == [
        ("/vyos/mdns/batch", ["POST"]),
        ("/vyos/mdns/capabilities", ["GET"]),
        ("/vyos/mdns/config", ["GET"]),
    ]


@pytest.mark.parametrize("method,path,body", [
    ("get", "/vyos/mdns/capabilities", None),
    ("get", "/vyos/mdns/config", None),
    ("post", "/vyos/mdns/batch", {"operations": []}),
])
def test_session_400_passes_through(client, monkeypatch, method, path, body):
    def no_session(_req):
        raise HTTPException(status_code=400, detail="No active session")

    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", no_session)
    resp = getattr(client.http, method)(path, **({"json": body} if body is not None else {}))
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No active session"
