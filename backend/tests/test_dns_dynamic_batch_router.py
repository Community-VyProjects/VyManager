"""DNS dynamic router: comma-split ops, missing and extra values, failed commits.

A stub service records what each handler sends. Device calls must run off the
event loop: the app middleware records the loop thread and the stub compares
its own thread against it.
"""

import threading
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

import routers.dns_dynamic.dns_dynamic as mod

from tests.kept_separator_detail import kept_separator_detail

PREFIX = "/vyos/dns-dynamic"
ROOT = ["service", "dns", "dynamic"]
NAME = ROOT + ["name", "home"]
TREE = {
    "service": {
        "dns": {
            "dynamic": {
                "interval": "300",
                "name": {"home": {"protocol": "dyndns2", "password": "hunter2", "host-name": "a.example"}},
            }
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

    monkeypatch.setattr(mod, "require_read_permission", read)
    monkeypatch.setattr(mod, "require_write_permission", write)
    monkeypatch.setattr(mod, "get_session_vyos_service", lambda _req: Service())

    app = FastAPI()

    @app.middleware("http")
    async def record_loop(request, call_next):
        loop_threads.add(threading.current_thread())
        return await call_next(request)

    app.include_router(mod.router)
    with TestClient(app) as test_client:
        yield SimpleNamespace(
            http=test_client,
            executed=executed,
            loop_threads=loop_threads,
            device_threads=device_threads,
            permissions=permissions,
        )


def _post(c, operations):
    return c.http.post(f"{PREFIX}/batch", json={"operations": operations})


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_batch_splits_onto_builder_paths(client, commit, version):
    commit["version"] = version
    resp = _post(client, [
        {"op": "set_interval", "value": "600"},
        {"op": "set_vrf", "value": "default"},
        {"op": "set_name_protocol", "value": "home,dyndns2"},
        {"op": "set_name_password", "value": "home,pa ss,word,with commas"},
        {"op": "set_name_description", "value": "home, a description "},
        {"op": "delete_name_hostname", "value": "home,a.example"},
        {"op": "set_name_hostname", "value": "home,b.example"},
        {"op": "delete_name_address_interface", "value": "home"},
        {"op": "delete_name_address_web", "value": "home"},
        {"op": "set_name_address_web", "value": "home"},
        {"op": "set_name_address_web_url", "value": "home,https://checkip.example/?a=1,2"},
        {"op": "delete_name_expiry_time", "value": "home"},
        {"op": "delete_dynamic"},
    ])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "success": True,
        "data": {"message": "DNS dynamic configuration updated"},
        "error": None,
    }
    assert client.executed == [[
        {"op": "set", "path": ROOT + ["interval", "600"]},
        {"op": "set", "path": ROOT + ["vrf", "default"]},
        {"op": "set", "path": NAME + ["protocol", "dyndns2"]},
        {"op": "set", "path": NAME + ["password", "pa ss,word,with commas"]},
        {"op": "set", "path": NAME + ["description", " a description "]},
        {"op": "delete", "path": NAME + ["host-name", "a.example"]},
        {"op": "set", "path": NAME + ["host-name", "b.example"]},
        {"op": "delete", "path": NAME + ["address", "interface"]},
        {"op": "delete", "path": NAME + ["address", "web"]},
        {"op": "set", "path": NAME + ["address", "web"]},
        {"op": "set", "path": NAME + ["address", "web", "url", "https://checkip.example/?a=1,2"]},
        {"op": "delete", "path": NAME + ["expiry-time"]},
        {"op": "delete", "path": ROOT},
    ]]
    assert client.permissions == [("write", "DNS_DYNAMIC")]


@pytest.mark.parametrize("operation", [
    {"op": "set_interval"},
    {"op": "set_interval", "value": ""},
    {"op": "delete_name", "value": ""},
    {"op": "set_name_protocol"},
])
def test_batch_missing_value_is_400(client, operation):
    resp = _post(client, [operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {operation['op']} requires a value"
    assert client.executed == []


NAME_REFUSAL = "name may only contain letters, digits, hyphen and underscore"


@pytest.mark.parametrize("op, value", [
    ("delete_name", " "),
    ("set_name_hostname", " ,a.example.com"),
    ("set_name_protocol", " home,dyndns2"),
    ("set_name_description", "home.x,desc"),
    ("delete_name_password", "home x"),
    ("set_name_server", "ho'me,ddns.example"),
    ("set_name_ttl", "h\u00f4me,300"),
    ("delete_name_hostname", "home\n,a.example"),
])
def test_batch_entry_name_must_match_the_lab_name_regex(client, op, value):
    """The mapper checks the tag with the shared check; a set and a delete op alike."""
    resp = _post(client, [{"op": "set_interval", "value": "600"}, {"op": op, "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == NAME_REFUSAL
    assert client.executed == []
    assert client.device_threads == []


@pytest.mark.parametrize("op, value", [
    ("delete_name", "home,extra"),
    ("delete_name_zone", "home,"),
    ("set_name_address_web", "home,x"),
])
def test_batch_extra_part_on_an_entry_name_names_the_value_count(client, op, value):
    """A single-argument op receives the whole value: the mapper refuses the comma."""
    resp = _post(client, [{"op": op, "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == kept_separator_detail(op, 1, NAME_REFUSAL)
    assert client.executed == []


@pytest.mark.parametrize("name", ["a", "-", "_", "9", "a-b_C9", "x" * 64])
def test_batch_entry_name_the_lab_regex_takes_reaches_the_path(client, name):
    resp = _post(client, [
        {"op": "set_name_protocol", "value": f"{name},dyndns2"},
        {"op": "delete_name_zone", "value": name},
        {"op": "delete_name", "value": name},
    ])
    assert resp.status_code == 200, resp.text
    entry = ROOT + ["name", name]
    assert client.executed == [[
        {"op": "set", "path": entry + ["protocol", "dyndns2"]},
        {"op": "delete", "path": entry + ["zone"]},
        {"op": "delete", "path": entry},
    ]]


def test_router_keeps_no_name_regex():
    source = open(mod.__file__).read()
    assert "name_pattern" not in source and "NAME_PATTERN" not in source
    assert not hasattr(mod, "re") and not hasattr(mod, "ENTRY_OP_PREFIXES")


def test_batch_global_ops_skip_the_entry_name_regex(client):
    # A VRF name follows the lab vrf-name validator, not the entry regex.
    resp = _post(client, [{"op": "set_interval", "value": "120"}, {"op": "set_vrf", "value": "red.1"}])
    assert resp.status_code == 200, resp.text
    assert client.executed == [[
        {"op": "set", "path": ROOT + ["interval", "120"]},
        {"op": "set", "path": ROOT + ["vrf", "red.1"]},
    ]]


@pytest.mark.parametrize("op, value", [
    ("set_name_protocol", "home"),
    ("set_name_password", "home,"),
    ("set_name_hostname", ",a.example"),
    ("delete_name_hostname", "home"),
])
def test_batch_short_multi_arg_value_is_400(client, op, value):
    resp = _post(client, [{"op": op, "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} requires 2 values"
    assert client.executed == []


@pytest.mark.parametrize("op", ["delete_dynamic", "delete_interval", "delete_vrf"])
def test_batch_value_on_zero_arg_op_is_400(client, op):
    resp = _post(client, [{"op": op, "value": "home"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} takes no value"
    assert client.executed == []


@pytest.mark.parametrize("op, detail", [
    ("no_such_op", "Unknown operation: no_such_op"),
    ("delete_name_hostname_delete", "Unknown operation: delete_name_hostname_delete"),
    ("add_set", "Invalid operation: add_set"),
    ("_private", "Invalid operation: _private"),
    ("get_capabilities", "Invalid operation: get_capabilities"),
])
def test_batch_unknown_op_is_400(client, op, detail):
    resp = _post(client, [{"op": op}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []


def test_failed_commit_reports_the_error(client, commit):
    commit.update(status=400, error="Commit failed: \"expiry-time\" must be greater than \"wait-time\"")
    resp = _post(client, [{"op": "set_name_wait_time", "value": "home,600"}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "success": False,
        "data": None,
        "error": "Commit failed: \"expiry-time\" must be greater than \"wait-time\"",
    }


def test_batch_empty_is_500(client):
    resp = _post(client, [])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"
    assert client.executed == []


def test_device_calls_run_off_the_event_loop(client):
    assert client.http.get(f"{PREFIX}/config").status_code == 200
    assert _post(client, [{"op": "delete_interval"}]).status_code == 200
    assert len(client.device_threads) == 2
    assert client.loop_threads
    for thread in client.device_threads:
        assert thread not in client.loop_threads


def test_config_masks_the_password(client):
    resp = client.http.get(f"{PREFIX}/config")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["configured"] is True
    assert body["interval"] == 300
    assert body["entries"][0]["password"] == "***"
    assert body["entries"][0]["hostnames"] == ["a.example"]
    assert "hunter2" not in resp.text
    assert client.permissions == [("read", "DNS_DYNAMIC")]


@pytest.mark.parametrize("version, password_max, has", [
    ("1.4", 128, "woima"),
    ("1.5", 512, "porkbun"),
])
def test_capabilities_read_the_mapper(client, commit, version, password_max, has):
    commit["version"] = version
    resp = client.http.get(f"{PREFIX}/capabilities")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["values"]["password_max_length"] == password_max
    assert has in body["values"]["protocols"]
    assert "version_info" not in body
    assert client.permissions == [("read", "DNS_DYNAMIC")]


def test_status_requires_read(client, monkeypatch):
    async def empty(_service):
        return {"available": False, "hosts": []}

    monkeypatch.setattr(mod, "fetch_dynamic_dns_status", empty)
    resp = client.http.get(f"{PREFIX}/status")
    assert resp.status_code == 200, resp.text
    assert client.permissions == [("read", "DNS_DYNAMIC")]


@pytest.mark.parametrize("method,suffix,body", [
    ("get", "/capabilities", None),
    ("get", "/config", None),
    ("get", "/status", None),
    ("post", "/batch", {"operations": [{"op": "delete_interval"}]}),
])
def test_session_400_passes_through(client, monkeypatch, method, suffix, body):
    def no_session(_req):
        raise HTTPException(status_code=400, detail="No active session")

    monkeypatch.setattr(mod, "get_session_vyos_service", no_session)
    kwargs = {"json": body} if body is not None else {}
    resp = getattr(client.http, method)(f"{PREFIX}{suffix}", **kwargs)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No active session"
