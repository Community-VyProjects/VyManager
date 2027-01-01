"""DHCP server router: request-level binding, 400s, failed commits, lease reads.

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

ROUTER = "routers.dhcp_server.dhcp_server"
BASE = ["service", "dhcp-server"]
LAN = BASE + ["shared-network-name", "LAN"]
SUB = LAN + ["subnet", "192.0.2.0/24"]


@pytest.fixture
def commit():
    return {"status": 200, "error": None, "version": "1.5", "execute_error": None}


@pytest.fixture
def show():
    """What the REST lease read answers; GraphQL is stubbed to fail unless a test says otherwise."""
    return {"status": 200, "result": "", "error": None, "graphql": None}


@pytest.fixture
def client(monkeypatch, commit, show):
    executed = []
    loop_threads = set()
    device_threads = []
    permissions = []

    async def read(_req, feature):
        permissions.append(("read", feature))

    async def write(_req, feature):
        permissions.append(("write", feature))

    def device_show(path):
        device_threads.append(threading.current_thread())
        return SimpleNamespace(status=show["status"], result=show["result"], error=show["error"])

    class Service:
        device = SimpleNamespace(show=device_show)

        def get_version(self):
            return commit["version"]

        def get_full_config(self, refresh=False):
            device_threads.append(threading.current_thread())
            return {}

        def execute_batch(self, batch):
            device_threads.append(threading.current_thread())
            if commit["execute_error"]:
                raise ValueError(commit["execute_error"])
            if batch.is_empty():
                raise ValueError("Cannot execute empty batch")
            executed.append(batch.get_operations())
            return SimpleNamespace(status=commit["status"], result="", error=commit["error"])

    from routers.dhcp_server import dhcp_server as router_module

    async def graphql(_service, _mapper):
        if show["graphql"] is None:
            raise router_module._GraphQLUnavailable("GraphQL unreachable")
        if isinstance(show["graphql"], Exception):
            raise show["graphql"]
        return show["graphql"]

    monkeypatch.setattr(f"{ROUTER}.require_read_permission", read)
    monkeypatch.setattr(f"{ROUTER}.require_write_permission", write)
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", lambda _req: Service())
    monkeypatch.setattr(f"{ROUTER}._fetch_leases_graphql", graphql)

    from routers.dhcp_server.dhcp_server import router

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


def _post(c, operations, network_name="LAN", subnet=None):
    body = {"network_name": network_name, "operations": operations}
    if subnet is not None:
        body["subnet"] = subnet
    return c.http.post("/vyos/dhcp-server/batch", json=body)


def test_batch_binds_network_and_subnet_from_the_request(client):
    resp = _post(client, [
        {"op": "set_shared_network"},
        {"op": "set_subnet"},
        {"op": "set_subnet_range_start", "value": "0|192.0.2.100"},
        {"op": "set_static_mapping_mac_address", "value": "h1|00:11:22:33:44:55"},
        {"op": "delete_subnet_lease"},
    ], subnet="192.0.2.0/24")
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "success": True,
        "data": {"message": "DHCP configuration updated"},
        "error": None,
    }
    assert client.executed == [[
        {"op": "set", "path": LAN},
        {"op": "set", "path": SUB},
        {"op": "set", "path": SUB + ["range", "0", "start", "192.0.2.100"]},
        {"op": "set", "path": SUB + ["static-mapping", "h1", "mac", "00:11:22:33:44:55"]},
        {"op": "delete", "path": SUB + ["lease"]},
    ]]
    assert client.permissions == [("write", "DHCP")]


def test_batch_subnet_may_come_from_the_value(client):
    """A subnet-only op without a request-level subnet takes the subnet from its value."""
    resp = _post(client, [{"op": "delete_subnet", "value": "192.0.2.0/24"}])
    assert resp.status_code == 200, resp.text
    assert client.executed == [[{"op": "delete", "path": SUB}]]


def test_batch_global_ops_ignore_the_network_name(client):
    resp = _post(client, [
        {"op": "set_global_disable"},
        {"op": "set_listen_address", "value": "192.0.2.1"},
    ], network_name="_global")
    assert resp.status_code == 200, resp.text
    assert client.executed == [[
        {"op": "set", "path": BASE + ["disable"]},
        {"op": "set", "path": BASE + ["listen-address", "192.0.2.1"]},
    ]]


def test_device_calls_run_off_the_event_loop(client):
    assert client.http.get("/vyos/dhcp-server/config").status_code == 200
    assert _post(client, [{"op": "set_shared_network"}]).status_code == 200
    assert client.http.get("/vyos/dhcp-server/leases").status_code == 200
    assert len(client.device_threads) == 3
    assert client.loop_threads
    for thread in client.device_threads:
        assert thread not in client.loop_threads


@pytest.mark.parametrize("operation", [
    {"op": "set_listen_address"},
    {"op": "set_listen_address", "value": ""},
    {"op": "set_subnet_lease"},
])
def test_batch_missing_value_is_400(client, operation):
    resp = _post(client, [operation], subnet="192.0.2.0/24")
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {operation['op']} requires a value"
    assert client.executed == []


def test_batch_subnet_op_without_subnet_is_400(client):
    resp = _post(client, [{"op": "set_subnet_lease", "value": "86400"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Operation set_subnet_lease requires a subnet"
    assert client.executed == []


@pytest.mark.parametrize("op, value, count", [
    ("set_subnet_range_start", "0", 2),
    ("set_subnet_range_start", "0|", 2),
    ("set_static_mapping_mac_address", "|00:11:22:33:44:55", 2),
])
def test_batch_short_multi_arg_value_is_400(client, op, value, count):
    resp = _post(client, [{"op": op, "value": value}], subnet="192.0.2.0/24")
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} requires {count} values"
    assert client.executed == []


@pytest.mark.parametrize("op, value, count, refusal", [
    (
        "delete_client_class", "c1|x", 1,
        "client-class name must start with a letter, digit, hyphen or underscore and contain only "
        "letters, digits, hyphen, underscore, dot and plus",
    ),
    ("set_client_class_circuit_id", "c1|0xA|x", 2, "circuit-id must be hexadecimal after 0x"),
])
def test_batch_extra_part_names_the_value_count(client, op, value, count, refusal):
    resp = _post(client, [{"op": op, "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == kept_separator_detail(op, count, refusal, "|")
    assert client.executed == []


@pytest.mark.parametrize("op, value, subnet", [
    ("delete_shared_network", "192.0.2.0/24", None),
    ("delete_shared_network", "192.0.2.0/24", "192.0.2.0/24"),
    ("delete_subnet", "0", "192.0.2.0/24"),
    ("delete_subnet_lease", "86400", "192.0.2.0/24"),
    ("delete_dynamic_dns_update", "send-updates", None),
    ("set_global_disable", "false", None),
])
def test_batch_value_an_op_does_not_take_is_400(client, op, value, subnet):
    """Dropping the value would run a wider op: the whole network for one of its subnets."""
    resp = _post(client, [{"op": op, "value": value}], subnet=subnet)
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


def test_batch_1_5_leaf_on_1_4_is_400(client, commit):
    commit["version"] = "1.4"
    resp = _post(client, [
        {"op": "set_shared_network"},
        {"op": "set_client_class", "value": "c1"},
    ])
    assert resp.status_code == 400, resp.text
    assert "not supported" in resp.json()["detail"]
    assert client.executed == []
    assert client.device_threads == []


def test_empty_batch_sends_nothing(client):
    resp = _post(client, [])
    assert resp.status_code == 200, resp.text
    assert resp.json()["success"] is True
    assert client.device_threads == []


def test_batch_value_error_from_device_is_500(client, commit):
    """A ValueError from execute_batch is not a client error; it stays a 500."""
    commit["execute_error"] = "Cannot execute empty batch"
    resp = _post(client, [{"op": "set_shared_network"}])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"


def test_failed_commit_reports_the_error(client, commit):
    commit.update(status=400, error="Subnet ID is required")
    resp = _post(client, [{"op": "set_subnet"}], subnet="192.0.2.0/24")
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": False, "data": None, "error": "Subnet ID is required"}


LEASE_TEXT = (
    "IP Address    MAC address        State    Lease start          Lease expiration     Remaining    Pool   Hostname  Origin\n"
    "------------  -----------------  -------  -------------------  -------------------  -----------  -----  --------  ------\n"
    "192.0.2.100   00:11:22:33:44:55  active   2026/12/19 10:00:00  2026/12/20 10:00:00  23:59:00     LAN    host1     local\n"
)


def test_leases_fall_back_to_the_rest_read(client, show):
    show["result"] = LEASE_TEXT
    resp = client.http.get("/vyos/dhcp-server/leases")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["total"] == 1
    assert body["leases"][0]["ip_address"] == "192.0.2.100"
    assert body["leases"][0]["hostname"] == "host1"
    assert client.permissions == [("read", "DHCP")]


def test_leases_rest_table_after_a_stopped_server_warning(client, show):
    """Both labs print this warning above the table when the server is disabled."""
    show["result"] = "\nWARNING: DHCP server is configured but not started. Data may be stale.\n\n" + LEASE_TEXT
    resp = client.http.get("/vyos/dhcp-server/leases")
    assert resp.status_code == 200, resp.text
    assert [lease["ip_address"] for lease in resp.json()["leases"]] == ["192.0.2.100"]


def test_leases_unconfigured_server_reads_empty(client, show):
    """Both labs answer the REST read with this line when no server is configured."""
    show["result"] = "DHCP server is not configured\n"
    resp = client.http.get("/vyos/dhcp-server/leases")
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"leases": [], "total": 0}


@pytest.mark.parametrize("status, error, detail", [
    (400, None, "Failed to read DHCP leases"),
    (200, "op mode failed", "op mode failed"),
])
def test_leases_refused_rest_read_is_502(client, show, status, error, detail):
    show.update(status=status, error=error, result="")
    resp = client.http.get("/vyos/dhcp-server/leases")
    assert resp.status_code == 502, resp.text
    assert resp.json()["detail"] == detail


def test_leases_rest_refusal_text_is_502(client, show):
    """The REST op answers an op-mode refusal as HTTP 200 text, not the lease table."""
    show["result"] = "Cannot fetch DHCP server configuration\n"
    resp = client.http.get("/vyos/dhcp-server/leases")
    assert resp.status_code == 502, resp.text
    assert resp.json()["detail"] == "Cannot fetch DHCP server configuration"


def test_leases_graphql_refusal_does_not_read_rest(client, show):
    """A refused GraphQL read is a 502 without falling back to REST."""
    show["graphql"] = HTTPException(status_code=502, detail="Cannot fetch DHCP server configuration")
    show["result"] = LEASE_TEXT
    resp = client.http.get("/vyos/dhcp-server/leases")
    assert resp.status_code == 502, resp.text
    assert resp.json()["detail"] == "Cannot fetch DHCP server configuration"
    assert client.device_threads == []


@pytest.mark.parametrize("method,path,body", [
    ("get", "/vyos/dhcp-server/capabilities", None),
    ("get", "/vyos/dhcp-server/config", None),
    ("get", "/vyos/dhcp-server/leases", None),
    ("post", "/vyos/dhcp-server/leases/clear", {"ip_address": "192.0.2.100"}),
    ("post", "/vyos/dhcp-server/batch", {"network_name": "LAN", "operations": []}),
])
def test_session_400_passes_through(client, monkeypatch, method, path, body):
    def no_session(_req):
        raise HTTPException(status_code=400, detail="No active session")

    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", no_session)
    resp = getattr(client.http, method)(path, **({"json": body} if body is not None else {}))
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No active session"
