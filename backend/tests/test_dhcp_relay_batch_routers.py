"""DHCP relay and DHCPv6 relay routers: comma-split ops, missing and extra values, failed commits.

A stub service records what each handler sends. Device calls must run off the
event loop: the app middleware records the loop thread and the stub compares
its own thread against it.
"""

import importlib
import threading
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

V4 = SimpleNamespace(
    module="routers.dhcp_relay.dhcp_relay",
    prefix="/vyos/dhcp-relay",
    root=["service", "dhcp-relay"],
    group="DHCP_RELAY",
    message="DHCP Relay configuration updated",
    tree={"service": {"dhcp-relay": {"server": "192.0.2.1", "interface": "eth0"}}},
)
V6 = SimpleNamespace(
    module="routers.dhcpv6_relay.dhcpv6_relay",
    prefix="/vyos/dhcpv6-relay",
    root=["service", "dhcpv6-relay"],
    group="DHCPV6_RELAY",
    message="DHCPv6 Relay configuration updated",
    tree={"service": {"dhcpv6-relay": {"listen-interface": {"eth0": {}}}}},
)


@pytest.fixture
def commit():
    return {"status": 200, "error": None, "version": "1.4"}


@pytest.fixture(params=[V4, V6], ids=["dhcp-relay", "dhcpv6-relay"])
def feature(request):
    return request.param


@pytest.fixture
def client(monkeypatch, commit, feature):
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
            return feature.tree

        def execute_batch(self, batch):
            device_threads.append(threading.current_thread())
            if batch.is_empty():
                raise ValueError("Cannot execute empty batch")
            executed.append(batch.get_operations())
            return SimpleNamespace(status=commit["status"], result="", error=commit["error"])

    monkeypatch.setattr(f"{feature.module}.require_read_permission", read)
    monkeypatch.setattr(f"{feature.module}.require_write_permission", write)
    monkeypatch.setattr(f"{feature.module}.get_session_vyos_service", lambda _req: Service())

    router = importlib.import_module(feature.module).router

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


def _post(c, feature, operations):
    return c.http.post(f"{feature.prefix}/batch", json={"operations": operations})


def _ops_for(feature):
    if feature is V4:
        return (
            [
                {"op": "set_server", "value": " 192.0.2.1 "},
                {"op": "delete_server", "value": "192.0.2.2"},
                {"op": "set_listen_interface", "value": "eth0"},
                {"op": "delete_interfaces"},
                {"op": "set_hop_count", "value": "5"},
                {"op": "delete_relay_options"},
                {"op": "set_disable"},
            ],
            [
                {"op": "set", "path": V4.root + ["server", "192.0.2.1"]},
                {"op": "delete", "path": V4.root + ["server", "192.0.2.2"]},
                {"op": "set", "path": V4.root + ["listen-interface", "eth0"]},
                {"op": "delete", "path": V4.root + ["interface"]},
                {"op": "set", "path": V4.root + ["relay-options", "hop-count", "5"]},
                {"op": "delete", "path": V4.root + ["relay-options"]},
                {"op": "set", "path": V4.root + ["disable"]},
            ],
        )
    return (
        [
            {"op": "set_upstream_interface_address", "value": "eth1,2001:db8::2"},
            {"op": "delete_upstream_interface_address", "value": " eth1,2001:db8::3 "},
            {"op": "set_listen_interface_address", "value": "eth0,2001:db8::1"},
            {"op": "delete_listen_interface_address", "value": "eth2"},
            {"op": "set_max_hop_count", "value": "5"},
            {"op": "set_use_interface_id_option"},
        ],
        [
            {"op": "set", "path": V6.root + ["upstream-interface", "eth1", "address", "2001:db8::2"]},
            {"op": "delete", "path": V6.root + ["upstream-interface", "eth1", "address", "2001:db8::3"]},
            {"op": "set", "path": V6.root + ["listen-interface", "eth0", "address", "2001:db8::1"]},
            {"op": "delete", "path": V6.root + ["listen-interface", "eth2", "address"]},
            {"op": "set", "path": V6.root + ["max-hop-count", "5"]},
            {"op": "set", "path": V6.root + ["use-interface-id-option"]},
        ],
    )


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_batch_runs_the_ops(client, commit, feature, version):
    commit["version"] = version
    ops, paths = _ops_for(feature)
    resp = _post(client, feature, ops)
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": True, "data": {"message": feature.message}, "error": None}
    assert client.executed == [paths]
    assert client.permissions == [("write", feature.group)]


def test_batch_deletes_the_service_root(client, feature):
    op = "delete_dhcp_relay" if feature is V4 else "delete_dhcpv6_relay"
    resp = _post(client, feature, [{"op": op}])
    assert resp.status_code == 200, resp.text
    assert client.executed == [[{"op": "delete", "path": feature.root}]]


@pytest.mark.parametrize("side", ["listen", "upstream"])
def test_a_refused_interface_name_is_400(client, feature, side):
    ops = [{"op": "set_disable"}, {"op": f"set_{side}_interface", "value": "eth 0"}]
    resp = _post(client, feature, ops)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"{side}-interface must be an interface name"
    assert client.executed == []


def _missing_value_ops(feature):
    if feature is V4:
        return [
            {"op": "set_server"},
            {"op": "delete_listen_interface", "value": ""},
            {"op": "set_hop_count", "value": "  "},
        ]
    return [
        {"op": "set_listen_interface"},
        {"op": "set_max_hop_count", "value": " "},
    ]


def test_batch_missing_value_is_400(client, feature):
    for operation in _missing_value_ops(feature):
        resp = _post(client, feature, [operation])
        assert resp.status_code == 400, resp.text
        assert resp.json()["detail"] == f"Operation {operation['op']} requires a value"
    assert client.executed == []


@pytest.mark.parametrize("feature", [V6], ids=["dhcpv6-relay"], indirect=True)
@pytest.mark.parametrize("value", ["eth0", "eth0,", ",2001:db8::1", "eth0, ", " ,2001:db8::1"])
def test_v6_short_two_arg_value_is_400(client, feature, value):
    resp = _post(client, feature, [{"op": "set_upstream_interface_address", "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Operation set_upstream_interface_address requires 2 values"
    assert client.executed == []


@pytest.mark.parametrize("feature", [V6], ids=["dhcpv6-relay"], indirect=True)
def test_v6_two_arg_parts_are_trimmed(client, feature):
    resp = _post(client, feature, [{"op": "set_listen_interface_address", "value": " eth0 , 2001:db8::1 "}])
    assert resp.status_code == 200, resp.text
    assert client.executed == [[
        {"op": "set", "path": V6.root + ["listen-interface", "eth0", "address", "2001:db8::1"]},
    ]]


def test_batch_value_on_zero_arg_op_is_400(client, feature):
    """A value on a zero-arg op is 400, not the op run with the value dropped."""
    op = "delete_interfaces" if feature is V4 else "delete_listen_interfaces"
    resp = _post(client, feature, [{"op": op, "value": "eth0"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} takes no value"
    assert client.executed == []


@pytest.mark.parametrize("op, detail", [
    ("no_such_op", "Unknown operation: no_such_op"),
    ("add_set", "Invalid operation: add_set"),
    ("_private", "Invalid operation: _private"),
])
def test_batch_unknown_op_is_400(client, feature, op, detail):
    resp = _post(client, feature, [{"op": op}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []


def test_failed_commit_reports_the_error(client, commit, feature):
    commit.update(status=400, error="Commit failed: T-err")
    resp = _post(client, feature, [{"op": "set_disable"}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": False, "data": None, "error": "Commit failed: T-err"}


def test_batch_empty_is_500(client, feature):
    resp = _post(client, feature, [])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"
    assert client.executed == []


def test_device_calls_run_off_the_event_loop(client, feature):
    assert client.http.get(f"{feature.prefix}/config").status_code == 200
    assert _post(client, feature, [{"op": "set_disable"}]).status_code == 200
    assert len(client.device_threads) == 2
    assert client.loop_threads
    for thread in client.device_threads:
        assert thread not in client.loop_threads


def test_config_returns_the_parse(client, feature):
    resp = client.http.get(f"{feature.prefix}/config")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["configured"] is True
    if feature is V4:
        assert body["servers"] == ["192.0.2.1"]
        assert body["interfaces"] == ["eth0"]
        assert body["relay_options"]["configured"] is False
    else:
        assert body["listen_interfaces"] == [{"interface": "eth0", "address": None}]
    assert client.permissions == [("read", feature.group)]


@pytest.mark.parametrize("method,suffix,body", [
    ("get", "/capabilities", None),
    ("get", "/config", None),
    ("post", "/batch", {"operations": []}),
])
def test_session_400_passes_through(client, monkeypatch, feature, method, suffix, body):
    def no_session(_req):
        raise HTTPException(status_code=400, detail="No active session")

    monkeypatch.setattr(f"{feature.module}.get_session_vyos_service", no_session)
    kwargs = {"json": body} if body is not None else {}
    resp = getattr(client.http, method)(f"{feature.prefix}{suffix}", **kwargs)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No active session"
