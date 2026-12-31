"""DHCPv6 server router: comma dispatch, 400s, version gates, failed commits.

A stub service records what the handler sends. Device calls must run off the
event loop: the app middleware records the loop thread and the stub compares
its own thread against it.
"""

import threading
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from tests.kept_separator_detail import kept_separator_detail

ROUTER = "routers.dhcpv6_server.dhcpv6_server"
BASE = ["service", "dhcpv6-server"]
LAN = BASE + ["shared-network-name", "LAN"]
SUB = LAN + ["subnet", "2001:db8::/64"]
MAP = SUB + ["static-mapping", "h1"]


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

    from routers.dhcpv6_server.dhcpv6_server import router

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
    return c.http.post("/vyos/dhcpv6-server/batch", json={"operations": operations})


def test_batch_sends_builder_paths(client):
    resp = _post(client, [
        {"op": "set_shared_network", "value": "LAN"},
        {"op": "set_network_description", "value": "LAN,lan, upstairs"},
        {"op": "set_network_interface", "value": "LAN,eth1"},
        {"op": "set_subnet_id", "value": "LAN,2001:db8::/64,1"},
        {"op": "set_subnet_captive_portal", "value": "LAN,2001:db8::/64,https://p.example/a,b"},
        {"op": "set_subnet_range_name_server", "value": "LAN,2001:db8::/64,r1,2001:db8::53"},
        {"op": "delete_static_mapping_ipv6_address_value", "value": "LAN,2001:db8::/64,h1,2001:db8::11"},
        {"op": "delete_subnet_interface", "value": "LAN,2001:db8::/64"},
        {"op": "set_log_level", "value": "debug"},
        {"op": "set_disable"},
    ])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "success": True,
        "data": {"message": "DHCPv6 server configuration updated"},
        "error": None,
    }
    assert client.executed == [[
        {"op": "set", "path": LAN},
        {"op": "set", "path": LAN + ["description", "lan, upstairs"]},
        {"op": "set", "path": LAN + ["interface", "eth1"]},
        {"op": "set", "path": SUB + ["subnet-id", "1"]},
        {"op": "set", "path": SUB + ["option", "captive-portal", "https://p.example/a,b"]},
        {"op": "set", "path": SUB + ["range", "r1", "option", "name-server", "2001:db8::53"]},
        {"op": "delete", "path": MAP + ["ipv6-address", "2001:db8::11"]},
        {"op": "delete", "path": SUB + ["interface"]},
        {"op": "set", "path": BASE + ["log-level", "debug"]},
        {"op": "set", "path": BASE + ["disable"]},
    ]]
    assert client.permissions == [("write", "DHCPV6_SERVER")]


def test_batch_on_1_4_uses_the_1_4_containers(client, commit):
    commit["version"] = "1.4"
    resp = _post(client, [
        {"op": "set_network_name_server", "value": "LAN,2001:db8::53"},
        {"op": "set_subnet_sip_server", "value": "LAN,2001:db8::/64,sip.example.com"},
        {"op": "set_static_mapping_duid", "value": "LAN,2001:db8::/64,h1,0:1"},
    ])
    assert resp.status_code == 200, resp.text
    assert client.executed == [[
        {"op": "set", "path": LAN + ["common-options", "name-server", "2001:db8::53"]},
        {"op": "set", "path": SUB + ["sip-server", "sip.example.com"]},
        {"op": "set", "path": MAP + ["identifier", "0:1"]},
    ]]


def test_device_calls_run_off_the_event_loop(client):
    assert client.http.get("/vyos/dhcpv6-server/config").status_code == 200
    assert _post(client, [{"op": "set_preference", "value": "10"}]).status_code == 200
    assert len(client.device_threads) == 2
    assert client.loop_threads
    for thread in client.device_threads:
        assert thread not in client.loop_threads


@pytest.mark.parametrize("operation", [
    {"op": "set_preference"},
    {"op": "set_preference", "value": ""},
    {"op": "set_shared_network"},
    {"op": "delete_network_interface", "value": ""},
    {"op": "set_subnet_name_server"},
])
def test_batch_missing_value_is_400(client, operation):
    resp = _post(client, [operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {operation['op']} requires a value"
    assert client.executed == []


@pytest.mark.parametrize("op, value, count", [
    ("set_subnet", "LAN", 2),
    ("set_subnet_name_server", "LAN,2001:db8::/64", 3),
    ("set_subnet_name_server", "LAN,,2001:db8::53", 3),
    ("set_static_mapping_ipv6_address", "LAN,2001:db8::/64,h1", 4),
    ("set_subnet_range_start", "LAN,2001:db8::/64,r1", 4),
])
def test_batch_short_multi_arg_value_is_400(client, op, value, count):
    resp = _post(client, [{"op": op, "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} requires {count} values"
    assert client.executed == []


@pytest.mark.parametrize("op", ["delete_dhcpv6_server", "set_disable", "delete_log_level"])
def test_batch_value_on_zero_arg_op_is_400(client, op):
    resp = _post(client, [
        {"op": "set_preference", "value": "10"},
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


@pytest.mark.parametrize("op", ["get_capabilities", "add_set", "_versioned_path", "_option"])
def test_batch_non_op_builder_member_is_400(client, op):
    resp = _post(client, [{"op": op, "value": "x"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Invalid operation: {op}"
    assert client.executed == []


def test_batch_value_the_builder_rejects_is_400(client):
    resp = _post(client, [
        {"op": "set_preference", "value": "10"},
        {"op": "set_subnet_id", "value": "LAN,2001:db8::/64,0"},
    ])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Subnet ID must be a number from 1 to 4294967294"
    assert client.executed == []


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("op, value, detail", [
    ("set_static_mapping", "LAN,2001:db8::/64,h 1", "Invalid static mapping name"),
    (
        "set_static_mapping", "LAN,2001:db8::/64,a,b",
        kept_separator_detail("set_static_mapping", 3, "Invalid static mapping name"),
    ),
    ("delete_static_mapping_duid", "LAN,2001:db8::/64,a b", "Invalid static mapping name"),
    ("set_subnet", "LAN,2001:db8::", "Subnet must be an IPv6 prefix with no host bits set"),
    ("set_subnet", "LAN,a,b", "Subnet must be an IPv6 prefix with no host bits set"),
    (
        "set_subnet", "LAN,2001:db8::/64,b",
        kept_separator_detail("set_subnet", 2, "Subnet must be an IPv6 prefix with no host bits set"),
    ),
    ("set_subnet_name_server", "LAN,x,2001:db8::53", "Subnet must be an IPv6 prefix with no host bits set"),
])
def test_batch_bad_mapping_or_subnet_is_400(client, commit, version, op, value, detail):
    commit["version"] = version
    resp = _post(client, [{"op": "set_preference", "value": "10"}, {"op": op, "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []
    assert client.device_threads == []


@pytest.mark.parametrize("op, value, detail", [
    ("set_listen_interface", "eth0", "dhcpv6-server listen-interface is not supported on this device"),
    ("delete_network_interface", "LAN", "dhcpv6-server shared-network-name interface is not supported on this device"),
    ("set_subnet_range", "LAN,2001:db8::/64,r1", "dhcpv6-server subnet range is not supported on this device"),
    ("set_static_mapping_mac", "LAN,2001:db8::/64,h1,00:11:22:33:44:55",
     "dhcpv6-server static-mapping mac is not supported on this device"),
    ("set_subnet_info_refresh_time", "LAN,2001:db8::/64,3600",
     "dhcpv6-server subnet option info-refresh-time is not supported on this device"),
    ("set_network_time_zone", "LAN,UTC", "dhcpv6-server shared-network option time-zone is not supported on this device"),
])
def test_batch_1_5_leaf_on_1_4_is_400(client, commit, op, value, detail):
    commit["version"] = "1.4"
    resp = _post(client, [{"op": "set_preference", "value": "10"}, {"op": op, "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []
    assert client.device_threads == []


def test_batch_1_4_leaf_on_1_5_is_400(client):
    resp = _post(client, [
        {"op": "set_preference", "value": "10"},
        {"op": "set_subnet_addr_range_prefix", "value": "LAN,2001:db8::/64,2001:db8::/80"},
    ])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "dhcpv6-server subnet address-range is not supported on this device"
    assert client.executed == []


def test_empty_batch_stays_500(client):
    resp = _post(client, [])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"
    assert client.executed == []


def test_batch_value_error_from_device_is_500(client, commit):
    """A ValueError from execute_batch is not a version gate; it stays a 500."""
    commit["execute_error"] = "Cannot execute empty batch"
    resp = _post(client, [{"op": "delete_dhcpv6_server"}])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"


def test_failed_commit_reports_the_error(client, commit):
    commit.update(status=400, error='Unique subnet ID not specified for subnet "2001:db8::/64"')
    resp = _post(client, [{"op": "delete_subnet_id", "value": "LAN,2001:db8::/64"}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "success": False,
        "data": None,
        "error": 'Unique subnet ID not specified for subnet "2001:db8::/64"',
    }


def test_config_route_parses_through_the_mapper(client, config):
    config["service"] = {
        "dhcpv6-server": {
            "log-level": "info",
            "shared-network-name": {
                "LAN": {
                    "interface": "eth1",
                    "option": {"name-server": ["2001:db8::53", "2001:db8::54"]},
                    "subnet": {
                        "2001:db8::/64": {
                            "subnet-id": "1",
                            "static-mapping": {
                                "h1": {"mac": "00:11:22:33:44:55", "ipv6-address": ["2001:db8::10", "2001:db8::11"]}
                            },
                        }
                    },
                }
            },
        }
    }
    resp = client.http.get("/vyos/dhcpv6-server/config")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["configured"] is True
    assert body["log_level"] == "info"
    network = body["shared_networks"][0]
    assert network["interface"] == "eth1"
    assert network["options"]["name_servers"] == ["2001:db8::53", "2001:db8::54"]
    mapping = network["subnets"][0]["static_mappings"][0]
    assert mapping["ipv6_addresses"] == ["2001:db8::10", "2001:db8::11"]
    assert body["total_static_mappings"] == 1
    assert client.permissions == [("read", "DHCPV6_SERVER")]


def test_config_route_absent_node_is_unconfigured(client):
    resp = client.http.get("/vyos/dhcpv6-server/config")
    assert resp.status_code == 200, resp.text
    assert resp.json()["configured"] is False
    assert resp.json()["shared_networks"] == []


@pytest.mark.parametrize("version, supported", [("1.4", False), ("1.5", True)])
def test_capabilities_route(client, commit, version, supported):
    commit["version"] = version
    resp = client.http.get("/vyos/dhcpv6-server/capabilities")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["features"]["subnet_id"]["supported"] is supported
    assert body["features"]["address_ranges_classic"]["supported"] is not supported
    assert "version_info" not in body
    assert client.permissions == [("read", "DHCPV6_SERVER")]


@pytest.mark.parametrize("method,path,body", [
    ("get", "/vyos/dhcpv6-server/capabilities", None),
    ("get", "/vyos/dhcpv6-server/config", None),
    ("post", "/vyos/dhcpv6-server/batch", {"operations": []}),
])
def test_session_400_passes_through(client, monkeypatch, method, path, body):
    def no_session(_req):
        raise HTTPException(status_code=400, detail="No active session")

    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", no_session)
    resp = getattr(client.http, method)(path, **({"json": body} if body is not None else {}))
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No active session"
