"""NHRP router: comma-split args, version gates, missing values, failed commits.

A stub service records what the handler sends. Device calls must run off the
event loop: the app middleware records the loop thread and the stub compares
its own thread against it.
"""

import threading
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

ROUTER = "routers.nhrp.nhrp"
TUN = ["protocols", "nhrp", "tunnel", "tun0"]

CONFIG_1_4 = {"protocols": {"nhrp": {"tunnel": {
    "tun0": {
        "cisco-authentication": "s3cr,t14",
        "holding-time": "600",
        "map": {"10.0.0.1": {"nbma-address": "192.0.2.1", "cisco": {}, "register": {}}},
        "multicast": "nhs",
        "non-caching": {},
    },
    "tun1": {},
}}}}

CONFIG_1_5 = {"protocols": {"nhrp": {"tunnel": {
    "tun0": {
        "authentication": "s3cr,t15",
        "holdtime": "700",
        "map": {"tunnel-ip": {"10.0.0.2": {"nbma": "192.0.2.2"}}},
        "nhs": {"tunnel-ip": {"10.0.0.3": {"nbma": "192.0.2.3"}}},
        "multicast": ["dynamic", "192.0.2.9"],
        "shortcut": {},
    },
    "tun1": {},
}}}}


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
            return CONFIG_1_4 if "1.4" in commit["version"] else CONFIG_1_5

        def execute_batch(self, batch):
            device_threads.append(threading.current_thread())
            if batch.is_empty():
                raise ValueError("Cannot execute empty batch")
            executed.append(batch.get_operations())
            return SimpleNamespace(status=commit["status"], result="", error=commit["error"])

    monkeypatch.setattr(f"{ROUTER}.require_read_permission", read)
    monkeypatch.setattr(f"{ROUTER}.require_write_permission", write)
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", lambda _req: Service())

    from routers.nhrp.nhrp import router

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
    return c.http.post("/vyos/nhrp/batch", json={"operations": operations})


@pytest.mark.parametrize("version", ["1.5", "2026.09.23-0027-rolling"])
def test_batch_splits_values_onto_builder_args_1_5(client, commit, version):
    commit["version"] = version
    resp = _post(client, [
        {"op": "set_tunnel", "value": "tun0"},
        {"op": "set_authentication", "value": "tun0,pa,ss"},
        {"op": "set_holding_time", "value": "tun0,600"},
        {"op": "set_map_nbma", "value": "tun0,10.0.0.2,local"},
        {"op": "set_nhs_nbma", "value": "tun0,10.0.0.3,192.0.2.3"},
        {"op": "delete_nhs_nbma", "value": "tun0,10.0.0.3,192.0.2.4"},
        {"op": "delete_map", "value": "tun0,10.0.0.9"},
        {"op": "set_mtu", "value": "tun0,1400"},
        {"op": "set_registration_no_unique", "value": "tun0"},
        {"op": "set_multicast", "value": "tun0,dynamic"},
        {"op": "delete_authentication", "value": "tun0"},
        {"op": "delete_nhrp"},
    ])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "success": True,
        "data": {"message": "NHRP configuration updated"},
        "error": None,
    }
    assert client.executed == [[
        {"op": "set", "path": TUN},
        {"op": "set", "path": TUN + ["authentication", "pa,ss"]},
        {"op": "set", "path": TUN + ["holdtime", "600"]},
        {"op": "set", "path": TUN + ["map", "tunnel-ip", "10.0.0.2", "nbma", "local"]},
        {"op": "set", "path": TUN + ["nhs", "tunnel-ip", "10.0.0.3", "nbma", "192.0.2.3"]},
        {"op": "delete", "path": TUN + ["nhs", "tunnel-ip", "10.0.0.3", "nbma", "192.0.2.4"]},
        {"op": "delete", "path": TUN + ["map", "tunnel-ip", "10.0.0.9"]},
        {"op": "set", "path": TUN + ["mtu", "1400"]},
        {"op": "set", "path": TUN + ["registration-no-unique"]},
        {"op": "set", "path": TUN + ["multicast", "dynamic"]},
        {"op": "delete", "path": TUN + ["authentication"]},
        {"op": "delete", "path": ["protocols", "nhrp"]},
    ]]
    assert client.permissions == [("write", "NHRP")]


def test_batch_splits_values_onto_builder_args_1_4(client, commit):
    commit["version"] = "1.4.3"
    resp = _post(client, [
        {"op": "set_authentication", "value": "tun0,pa,ss"},
        {"op": "set_holding_time", "value": "tun0,600"},
        {"op": "set_map_nbma", "value": "tun0,10.0.0.2,192.0.2.2"},
        {"op": "set_map_cisco", "value": "tun0,10.0.0.2"},
        {"op": "set_dynamic_map_nbma_domain", "value": "tun0,10.1.0.0/24,hub.example.com"},
        {"op": "set_shortcut_target_holding_time", "value": "tun0,10.2.0.0/24,300"},
        {"op": "delete_shortcut_target", "value": "tun0,10.3.0.0/24"},
        {"op": "set_non_caching", "value": "tun0"},
        {"op": "set_multicast", "value": "tun0,nhs"},
    ])
    assert resp.status_code == 200, resp.text
    assert client.executed == [[
        {"op": "set", "path": TUN + ["cisco-authentication", "pa,ss"]},
        {"op": "set", "path": TUN + ["holding-time", "600"]},
        {"op": "set", "path": TUN + ["map", "10.0.0.2", "nbma-address", "192.0.2.2"]},
        {"op": "set", "path": TUN + ["map", "10.0.0.2", "cisco"]},
        {"op": "set", "path": TUN + ["dynamic-map", "10.1.0.0/24", "nbma-domain-name", "hub.example.com"]},
        {"op": "set", "path": TUN + ["shortcut-target", "10.2.0.0/24", "holding-time", "300"]},
        {"op": "delete", "path": TUN + ["shortcut-target", "10.3.0.0/24"]},
        {"op": "set", "path": TUN + ["non-caching"]},
        {"op": "set", "path": TUN + ["multicast", "nhs"]},
    ]]


@pytest.mark.parametrize("version, op, value, node", [
    ("1.4", "set_nhs", "tun0,10.0.0.3", "nhs"),
    ("1.4", "delete_all_nhs", "tun0", "nhs"),
    ("1.4.3", "set_mtu", "tun0,1400", "mtu"),
    ("1.4", "delete_network_id", "tun0", "network-id"),
    ("1.4", "set_registration_no_unique", "tun0", "registration-no-unique"),
    ("1.5", "set_dynamic_map", "tun0,10.1.0.0/24", "dynamic-map"),
    ("1.5", "set_map_cisco", "tun0,10.0.0.2", "map cisco"),
    ("1.5", "delete_map_register", "tun0,10.0.0.2", "map register"),
    ("1.5", "set_non_caching", "tun0", "non-caching"),
    ("2026.09.23-0027-rolling", "set_shortcut_destination", "tun0", "shortcut-destination"),
    ("2026.09.23-0027-rolling", "delete_shortcut_target", "tun0,10.2.0.0/24", "shortcut-target"),
])
def test_batch_op_of_the_other_version_is_400(client, commit, version, op, value, node):
    """The mapper gate answers, not an AttributeError: 400, and nothing commits."""
    commit["version"] = version
    resp = _post(client, [
        {"op": "set_tunnel", "value": "tun0"},
        {"op": op, "value": value},
    ])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"nhrp {node} is not supported on this device"
    assert client.executed == []


@pytest.mark.parametrize("version, op, value, detail", [
    ("1.5", "set_tunnel", "eth0", "Invalid tunnel name"),
    ("1.4", "delete_tunnel", "tun0 x", "Invalid tunnel name"),
    ("1.5", "set_authentication", "tun0,ninechars", "Pass phrase must be 1-8 bytes (8 ASCII characters) without whitespace"),
    ("1.4", "set_authentication", "tun0,a b", "Pass phrase must be 1-8 bytes (8 ASCII characters) without whitespace"),
    ("1.5", "set_holding_time", "tun0,0", "Holding time must be a number from 1 to 65000"),
    ("1.5", "set_mtu", "tun0,9", "MTU must be a number from 68 to 16000"),
    ("1.5", "set_multicast", "tun0,nhs", "multicast must be an IPv4 or IPv6 address or one of: dynamic"),
    ("1.5", "set_multicast", "tun0,192.0.2.0/24", "multicast must be an IPv4 or IPv6 address or one of: dynamic"),
    ("1.4", "set_multicast", "tun0,192.0.2.9", "multicast 192.0.2.9 is not supported on this device"),
    ("1.5", "set_map_nbma", "tun0,10.0.0.2,hub.example.com", "Map NBMA address must be an IPv4 address"),
    ("1.5", "set_map_nbma", "tun0,10.0.0.2,2001:db8::2", "Map NBMA address must be an IPv4 address"),
    ("1.5", "set_map", "tun0,2001:db8::1", "Map tunnel IP must be an IPv4 address"),
    ("1.5", "set_nhs", "tun0,local", "NHS tunnel IP must be an IPv4 address"),
    ("1.5", "set_nhs", "tun0,2001:db8::3", "NHS tunnel IP must be an IPv4 address"),
    ("1.5", "set_network_id", "tun0,0", "Network ID must be a number from 1 to 4294967295"),
    ("1.5", "set_network_id", "tun0,abc", "Network ID must be a number from 1 to 4294967295"),
])
def test_batch_value_the_lab_rejects_is_400(client, commit, version, op, value, detail):
    commit["version"] = version
    resp = _post(client, [
        {"op": "set_redirect", "value": "tun0"},
        {"op": op, "value": value},
    ])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []


def test_rejected_pass_phrase_is_not_echoed(client):
    resp = _post(client, [{"op": "set_authentication", "value": "tun0,topsecret1"}])
    assert resp.status_code == 400, resp.text
    assert "topsecret1" not in resp.text


def test_device_calls_run_off_the_event_loop(client):
    assert client.http.get("/vyos/nhrp/config").status_code == 200
    assert _post(client, [{"op": "delete_shortcut", "value": "tun0"}]).status_code == 200
    assert len(client.device_threads) == 2
    assert client.loop_threads
    for thread in client.device_threads:
        assert thread not in client.loop_threads


@pytest.mark.parametrize("version, holding_time", [("1.4", "600"), ("1.5", "700")])
def test_config_masks_the_pass_phrase(client, commit, version, holding_time):
    commit["version"] = version
    resp = client.http.get("/vyos/nhrp/config")
    assert resp.status_code == 200, resp.text
    assert "s3cr" not in resp.text
    body = resp.json()
    assert body["configured"] is True
    assert set(body) == {"configured", "tunnels"}
    tunnel, tun1 = body["tunnels"]
    assert tunnel["name"] == "tun0"
    assert tunnel["authentication"] == "***"
    assert tunnel["holding_time"] == holding_time
    assert tun1["authentication"] is None
    assert client.permissions == [("read", "NHRP")]


def test_config_1_5_returns_the_parse(client):
    tunnel, tun1 = client.http.get("/vyos/nhrp/config").json()["tunnels"]
    assert tunnel["maps"] == [
        {"tunnel_ip": "10.0.0.2", "nbma_address": "192.0.2.2", "cisco": False, "register": False},
    ]
    assert tunnel["nhs_entries"] == [{"tunnel_ip": "10.0.0.3", "nbma_addresses": ["192.0.2.3"]}]
    assert tunnel["multicast"] == ["dynamic", "192.0.2.9"]
    assert tunnel["shortcut"] is True
    assert tunnel["non_caching"] is False
    assert tun1["maps"] == []


def test_config_1_4_returns_the_flat_map_flags(client, commit):
    """The 1.4 cisco and register flags survive the response model (alias `register`)."""
    commit["version"] = "1.4.3"
    tun0, _tun1 = client.http.get("/vyos/nhrp/config").json()["tunnels"]
    assert tun0["nhs_entries"] == []
    assert tun0["multicast"] == ["nhs"]
    assert tun0["non_caching"] is True
    assert tun0["maps"] == [
        {"tunnel_ip": "10.0.0.1", "nbma_address": "192.0.2.1", "cisco": True, "register": True},
    ]


@pytest.mark.parametrize("route", ["/vyos/nhrp/config", "/vyos/nhrp/capabilities"])
@pytest.mark.parametrize("failing", ["get_version", "get_session_vyos_service"])
def test_read_routes_answer_500_without_the_error_text(client, monkeypatch, route, failing):
    """An unexpected failure is logged and answered as a plain 500."""
    class Broken:
        def get_version(self):
            raise RuntimeError("device password hunter2")

    def service(_req):
        if failing == "get_session_vyos_service":
            raise RuntimeError("device password hunter2")
        return Broken()

    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", service)
    resp = client.http.get(route)
    assert resp.status_code == 500
    assert resp.json() == {"detail": "Internal server error"}
    assert "hunter2" not in resp.text


def test_config_answers_500_when_the_device_read_fails(client, monkeypatch):
    class Broken:
        def get_version(self):
            return "1.5"

        def get_full_config(self, refresh=False):
            raise RuntimeError("device password hunter2")

    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", lambda _req: Broken())
    resp = client.http.get("/vyos/nhrp/config")
    assert resp.status_code == 500
    assert resp.json() == {"detail": "Internal server error"}


@pytest.mark.parametrize("version, nhs, dynamic_map, multi", [
    ("1.4.3", False, True, False),
    ("1.5", True, False, True),
])
def test_capabilities_require_read(client, commit, version, nhs, dynamic_map, multi):
    commit["version"] = version
    resp = client.http.get("/vyos/nhrp/capabilities")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["version"] == version
    assert "version_info" not in body
    assert body["features"]["nhrp"] == {
        "supported": True, "description": "Next Hop Resolution Protocol (NHRP)",
    }
    assert body["features"]["nhs"]["supported"] is nhs
    assert body["features"]["dynamic_map"]["supported"] is dynamic_map
    assert body["multicast_multi"] is multi
    assert client.permissions == [("read", "NHRP")]


@pytest.mark.parametrize("operation", [
    {"op": "set_tunnel"},
    {"op": "delete_tunnel", "value": ""},
    {"op": "set_shortcut"},
    {"op": "delete_redirect", "value": ""},
    {"op": "delete_authentication"},
    {"op": "set_authentication"},
    {"op": "set_map_nbma", "value": ""},
])
def test_batch_missing_value_is_400(client, operation):
    """A missing value is 400, not a TypeError 500 or a skipped op that still reports success."""
    resp = _post(client, [operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {operation['op']} requires a value"
    assert client.executed == []


def test_batch_value_on_zero_arg_op_is_400(client):
    """A value on delete_nhrp is 400, not the value dropped and all of NHRP deleted."""
    resp = _post(client, [
        {"op": "set_tunnel", "value": "tun0"},
        {"op": "delete_nhrp", "value": "tun0"},
    ])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Operation delete_nhrp takes no value"
    assert client.executed == []


@pytest.mark.parametrize("op, value, count", [
    ("set_authentication", "tun0", 2),
    ("set_authentication", "tun0,", 2),
    ("set_authentication", ",pass", 2),
    ("delete_map", "tun0", 2),
    ("set_map_nbma", "tun0,10.0.0.2", 3),
    ("set_map_nbma", "tun0,,192.0.2.2", 3),
    ("set_nhs_nbma", "tun0,10.0.0.3,", 3),
])
def test_batch_short_value_is_400(client, op, value, count):
    """A short value is 400, not a TypeError 500 or a call with fewer args."""
    resp = _post(client, [{"op": op, "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} requires {count} values"
    assert client.executed == []


@pytest.mark.parametrize("op, detail", [
    ("no_such_op", "Unknown operation: no_such_op"),
    ("add_set", "Invalid operation: add_set"),
    ("get_capabilities", "Invalid operation: get_capabilities"),
    ("_private", "Invalid operation: _private"),
    ("_versioned_path", "Invalid operation: _versioned_path"),
])
def test_batch_unknown_op_is_400(client, op, detail):
    """The detail names the op, never raw exception text."""
    resp = _post(client, [{"op": op, "value": "x"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []


def test_failed_commit_reports_the_error(client, commit):
    commit.update(status=400, error="Commit failed: T-err")
    resp = _post(client, [{"op": "delete_tunnel", "value": "tun0"}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": False, "data": None, "error": "Commit failed: T-err"}


def test_batch_empty_is_500(client):
    resp = _post(client, [])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"
    assert client.executed == []


@pytest.mark.parametrize("method,path,body", [
    ("get", "/vyos/nhrp/capabilities", None),
    ("get", "/vyos/nhrp/config", None),
    ("post", "/vyos/nhrp/batch", {"operations": []}),
])
def test_session_400_passes_through(client, monkeypatch, method, path, body):
    def no_session(_req):
        raise HTTPException(status_code=400, detail="No active session")

    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", no_session)
    resp = getattr(client.http, method)(path, **({"json": body} if body is not None else {}))
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No active session"
