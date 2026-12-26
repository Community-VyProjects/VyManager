"""DNS forwarding router: comma dispatch, 400s, the 1.5 gate, failed commits.

A stub service records what the handler sends. Device calls must run off the
event loop: the app middleware records the loop thread and the stub compares
its own thread against it.
"""

import threading
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

ROUTER = "routers.dns_forwarding.dns_forwarding"
BASE = ["service", "dns", "forwarding"]
REC = BASE + ["authoritative-domain", "example.com", "records"]


@pytest.fixture
def commit():
    return {"status": 200, "error": None, "version": "1.5", "execute_error": None}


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

    from routers.dns_forwarding.dns_forwarding import router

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
    return c.http.post("/vyos/dns-forwarding/batch", json={"operations": operations})


def test_batch_sends_builder_paths(client):
    resp = _post(client, [
        {"op": "set_listen_address", "value": "127.0.0.1"},
        {"op": "set_auth_txt_value", "value": "example.com,t1,v=a,b"},
        {"op": "delete_auth_a_address", "value": "example.com,www,192.0.2.10"},
        {"op": "set_auth_mx_server_priority", "value": "example.com,@,mail.example.com,10"},
        {"op": "set_zone_cache_url", "value": "example.net,https://x.example/z?a=1,2"},
        {"op": "set_recursion_exclude_address", "value": "!10.1.0.0/16"},
        {"op": "delete_options"},
    ])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "success": True,
        "data": {"message": "DNS forwarding configuration updated"},
        "error": None,
    }
    assert client.executed == [[
        {"op": "set", "path": BASE + ["listen-address", "127.0.0.1"]},
        {"op": "set", "path": REC + ["txt", "t1", "value", "v=a,b"]},
        {"op": "delete", "path": REC + ["a", "www", "address", "192.0.2.10"]},
        {"op": "set", "path": REC + ["mx", "@", "server", "mail.example.com", "priority", "10"]},
        {"op": "set", "path": BASE + ["zone-cache", "example.net", "source", "url", "https://x.example/z?a=1,2"]},
        {"op": "set", "path": BASE + ["recursion-exclude-address", "!10.1.0.0/16"]},
        {"op": "delete", "path": BASE + ["options"]},
    ]]
    assert client.permissions == [("write", "DNS_FORWARDING")]


def test_device_calls_run_off_the_event_loop(client):
    assert client.http.get("/vyos/dns-forwarding/config").status_code == 200
    assert _post(client, [{"op": "set_port", "value": "53"}]).status_code == 200
    assert len(client.device_threads) == 2
    assert client.loop_threads
    for thread in client.device_threads:
        assert thread not in client.loop_threads


@pytest.mark.parametrize("operation", [
    {"op": "set_listen_address"},
    {"op": "set_listen_address", "value": ""},
    {"op": "delete_listen_address"},
    {"op": "set_auth_a_address"},
    {"op": "set_auth_txt_value", "value": ""},
])
def test_batch_missing_value_is_400(client, operation):
    resp = _post(client, [operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {operation['op']} requires a value"
    assert client.executed == []


@pytest.mark.parametrize("op, value, count", [
    ("set_auth_a_address", "example.com,www", 3),
    ("set_auth_a_address", "example.com,,192.0.2.10", 3),
    ("set_auth_mx_server_priority", "example.com,@,mail.example.com", 4),
    ("set_domain_name_server", "example.com", 2),
    ("set_zone_cache_url", "example.net", 2),
])
def test_batch_short_multi_arg_value_is_400(client, op, value, count):
    resp = _post(client, [{"op": op, "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} requires {count} values"
    assert client.executed == []


@pytest.mark.parametrize("op", ["delete_forwarding", "delete_listen_addresses", "set_system", "delete_options"])
def test_batch_value_on_zero_arg_op_is_400(client, op):
    resp = _post(client, [
        {"op": "set_port", "value": "53"},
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


@pytest.mark.parametrize("op", ["get_capabilities", "add_set", "_versioned_path"])
def test_batch_non_op_builder_member_is_400(client, op):
    resp = _post(client, [{"op": op, "value": "x"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Invalid operation: {op}"
    assert client.executed == []


def test_batch_value_the_mapper_rejects_is_400(client):
    resp = _post(client, [
        {"op": "set_port", "value": "53"},
        {"op": "set_ttl_percent", "value": "101"},
    ])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "TTL percent must be a number from 0 to 100"
    assert client.executed == []


@pytest.mark.parametrize("op, value, node", [
    ("set_zone_cache_url", "example.net,https://x.example/z", "zone-cache"),
    ("delete_zone_caches", None, "zone-cache"),
    ("set_minimum_ttl_override", "10", "minimum-ttl-override"),
    ("set_nothing_below_nxdomain", "yes", "nothing-below-nxdomain"),
    ("delete_recursion_exclude_address", "10.0.0.0/8", "recursion-exclude-address"),
    ("set_ttl_percent", "10", "ttl-percent"),
])
def test_batch_1_5_node_on_1_4_is_400(client, commit, op, value, node):
    commit["version"] = "1.4"
    operation = {"op": op} if value is None else {"op": op, "value": value}
    resp = _post(client, [{"op": "set_port", "value": "53"}, operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"dns forwarding {node} is not supported on this device"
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
    resp = _post(client, [{"op": "delete_forwarding"}])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"


def test_failed_commit_reports_the_error(client, commit):
    commit.update(status=400, error="Commit failed: DNS forwarding requires a listen-address")
    resp = _post(client, [{"op": "set_cache_size", "value": "100"}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "success": False,
        "data": None,
        "error": "Commit failed: DNS forwarding requires a listen-address",
    }


def test_config_route_parses_through_the_mapper(client, config):
    config["service"] = {
        "dns": {
            "forwarding": {
                "listen-address": "127.0.0.1",
                "allow-from": ["10.0.0.0/8"],
                "ttl-percent": "10",
                "authoritative-domain": {
                    "auth.example": {
                        "records": {
                            "a": {"www": {"address": ["192.0.2.10", "192.0.2.11"]}},
                            "txt": {"t1": {"value": "v=a,b"}},
                            "ns": {"sub": {"target": "ns1.auth.example"}},
                        }
                    }
                },
            }
        }
    }
    resp = client.http.get("/vyos/dns-forwarding/config")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["configured"] is True
    assert body["listen_addresses"] == ["127.0.0.1"]
    assert body["ttl_percent"] == 10
    records = body["authoritative_domains"][0]["records"]
    assert records["a"][0]["addresses"] == ["192.0.2.10", "192.0.2.11"]
    assert records["txt"][0]["values"] == ["v=a,b"]
    assert records["ns"][0]["targets"] == ["ns1.auth.example"]
    assert client.permissions == [("read", "DNS_FORWARDING")]


def test_config_route_absent_node_is_unconfigured(client):
    resp = client.http.get("/vyos/dns-forwarding/config")
    assert resp.status_code == 200, resp.text
    assert resp.json()["configured"] is False
    assert resp.json()["listen_addresses"] == []


@pytest.mark.parametrize("version, supported", [("1.4", False), ("1.5", True)])
def test_capabilities_route(client, commit, version, supported):
    commit["version"] = version
    resp = client.http.get("/vyos/dns-forwarding/capabilities")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["features"]["zone_cache"]["supported"] is supported
    assert body["features"]["ttl_percent"]["supported"] is supported
    assert "version_info" not in body
    assert client.permissions == [("read", "DNS_FORWARDING")]


@pytest.mark.parametrize("method,path,body", [
    ("get", "/vyos/dns-forwarding/capabilities", None),
    ("get", "/vyos/dns-forwarding/config", None),
    ("post", "/vyos/dns-forwarding/batch", {"operations": []}),
])
def test_session_400_passes_through(client, monkeypatch, method, path, body):
    def no_session(_req):
        raise HTTPException(status_code=400, detail="No active session")

    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", no_session)
    resp = getattr(client.http, method)(path, **({"json": body} if body is not None else {}))
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No active session"
