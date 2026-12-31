"""OpenFabric router: comma dispatch, 400s, the 1.4 gate, failed commits.

A stub service records what the handler sends. Device calls must run off the
event loop: the app middleware records the loop thread and the stub compares
its own thread against it.
"""

import threading
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

ROUTER = "routers.openfabric.openfabric"
BASE = ["protocols", "openfabric"]
DOM = BASE + ["domain", "fab1"]
IF = DOM + ["interface", "eth1"]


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

    from routers.openfabric.openfabric import router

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
    return c.http.post("/vyos/openfabric/batch", json={"operations": operations})


def test_batch_sends_builder_paths(client):
    resp = _post(client, [
        {"op": "set_net", "value": "49.0001.1921.6800.1001.00"},
        {"op": "set_domain", "value": "fab1"},
        {"op": "set_domain_fabric_tier", "value": "fab1,3"},
        {"op": "delete_domain_lsp_gen_interval", "value": "fab1"},
        {"op": "delete_domain_password", "value": "fab1"},
        {"op": "set_domain_password_plaintext", "value": "fab1,a,b"},
        {"op": "set_domain_interface_metric", "value": "fab1,eth1,100"},
        {"op": "delete_domain_interface_hello_interval", "value": "fab1,eth1"},
        {"op": "set_domain_interface_password_md5", "value": "fab1,eth1,x,y,z"},
    ])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "success": True,
        "data": {"message": "OpenFabric configuration updated"},
        "error": None,
    }
    assert client.executed == [[
        {"op": "set", "path": BASE + ["net", "49.0001.1921.6800.1001.00"]},
        {"op": "set", "path": DOM},
        {"op": "set", "path": DOM + ["fabric-tier", "3"]},
        {"op": "delete", "path": DOM + ["lsp-gen-interval"]},
        {"op": "delete", "path": DOM + ["domain-password"]},
        {"op": "set", "path": DOM + ["domain-password", "plaintext-password", "a,b"]},
        {"op": "set", "path": IF + ["metric", "100"]},
        {"op": "delete", "path": IF + ["hello-interval"]},
        {"op": "set", "path": IF + ["password", "md5", "x,y,z"]},
    ]]
    assert client.permissions == [("write", "OPENFABRIC")]


def test_delete_openfabric_and_net_take_no_value(client):
    resp = _post(client, [{"op": "delete_net"}, {"op": "delete_openfabric"}])
    assert resp.status_code == 200, resp.text
    assert client.executed == [[
        {"op": "delete", "path": BASE + ["net"]},
        {"op": "delete", "path": BASE},
    ]]


def test_device_calls_run_off_the_event_loop(client):
    assert client.http.get("/vyos/openfabric/config").status_code == 200
    assert _post(client, [{"op": "set_domain", "value": "fab1"}]).status_code == 200
    assert len(client.device_threads) == 2
    assert client.loop_threads
    for thread in client.device_threads:
        assert thread not in client.loop_threads


@pytest.mark.parametrize("operation", [
    {"op": "set_domain"},
    {"op": "set_domain", "value": ""},
    {"op": "delete_domain_interface"},
    {"op": "set_domain_interface_metric", "value": ""},
])
def test_batch_missing_value_is_400(client, operation):
    resp = _post(client, [operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {operation['op']} requires a value"
    assert client.executed == []


@pytest.mark.parametrize("op, value, count", [
    ("set_domain_fabric_tier", "fab1", 2),
    ("set_domain_fabric_tier", "fab1,", 2),
    ("set_domain_interface", "fab1", 2),
    ("set_domain_interface_metric", "fab1,eth1", 3),
    ("set_domain_interface_metric", "fab1,,100", 3),
    ("set_domain_interface_password_md5", "fab1,eth1,", 3),
])
def test_batch_short_multi_arg_value_is_400(client, op, value, count):
    resp = _post(client, [{"op": op, "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} requires {count} values"
    assert client.executed == []


@pytest.mark.parametrize("op", ["delete_openfabric", "delete_net"])
def test_batch_value_on_zero_arg_op_is_400(client, op):
    resp = _post(client, [
        {"op": "set_domain", "value": "fab1"},
        {"op": op, "value": "49.0001.1921.6800.1001.00"},
    ])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} takes no value"
    assert client.executed == []


@pytest.mark.parametrize("op, detail", [
    ("no_such_op", "Unknown operation: no_such_op"),
    ("_versioned_path", "Invalid operation: _versioned_path"),
    ("get_capabilities", "Invalid operation: get_capabilities"),
])
def test_batch_unknown_op_is_400(client, op, detail):
    resp = _post(client, [{"op": op, "value": "x"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []


def test_batch_value_the_builder_rejects_is_400(client):
    resp = _post(client, [
        {"op": "set_domain", "value": "fab1"},
        {"op": "set_domain_max_lsp_lifetime", "value": "fab1,300"},
    ])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "max-lsp-lifetime must be a number from 360 to 65535"
    assert client.executed == []


@pytest.mark.parametrize("version", ["1.4", "1.4.3"])
def test_batch_on_1_4_is_400(client, commit, version):
    commit["version"] = version
    resp = _post(client, [{"op": "set_domain", "value": "fab1"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "OpenFabric is not supported on this device"
    assert client.executed == []
    assert client.device_threads == []


LONE_PASSWORD_DELETE = (
    "A domain password cannot be removed on its own: set a new one or delete the domain"
)


@pytest.mark.parametrize("operations", [
    [{"op": "delete_domain_password", "value": "fab1"}],
    # A password set for another domain does not cover fab1.
    [
        {"op": "delete_domain_password", "value": "fab1"},
        {"op": "set_domain_password_md5", "value": "fab2,pw"},
    ],
    # Deleting another domain does not cover fab1.
    [
        {"op": "delete_domain_password", "value": "fab1"},
        {"op": "delete_domain", "value": "fab2"},
    ],
    # Ops apply in order: a set before the delete does not cover it.
    [
        {"op": "set_domain_password_md5", "value": "fab1,x"},
        {"op": "delete_domain_password", "value": "fab1"},
    ],
    # The domain is created again after its delete, without the password.
    [
        {"op": "delete_domain_password", "value": "fab1"},
        {"op": "delete_domain", "value": "fab1"},
        {"op": "set_domain", "value": "fab1"},
    ],
    [
        {"op": "delete_domain_password", "value": "fab1"},
        {"op": "delete_openfabric"},
        {"op": "set_domain_interface", "value": "fab1,eth1"},
    ],
    # A password set before a later domain or protocol delete does not cover
    # the domain created again after it.
    [
        {"op": "delete_domain_password", "value": "fab1"},
        {"op": "set_domain_password_md5", "value": "fab1,x"},
        {"op": "delete_domain", "value": "fab1"},
        {"op": "set_domain", "value": "fab1"},
    ],
    [
        {"op": "delete_domain_password", "value": "fab1"},
        {"op": "set_domain_password_md5", "value": "fab1,x"},
        {"op": "delete_openfabric"},
        {"op": "set_domain_interface", "value": "fab1,eth1"},
    ],
])
def test_lone_domain_password_delete_is_400(client, operations):
    """FRR on 1.5 fails to apply it and echoes the stored password: never send it."""
    resp = _post(client, operations)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == LONE_PASSWORD_DELETE
    assert client.executed == []
    assert client.device_threads == []


@pytest.mark.parametrize("operations, path", [
    (
        [
            {"op": "delete_domain_password", "value": "fab1"},
            {"op": "set_domain_password_md5", "value": "fab1,p,w"},
        ],
        DOM + ["domain-password", "md5", "p,w"],
    ),
    (
        [
            {"op": "delete_domain_password", "value": "fab1"},
            {"op": "set_domain_password_plaintext", "value": "fab1,pw"},
        ],
        DOM + ["domain-password", "plaintext-password", "pw"],
    ),
    ([{"op": "delete_domain_password", "value": "fab1"}, {"op": "delete_domain", "value": "fab1"}], DOM),
    ([{"op": "delete_domain_password", "value": "fab1"}, {"op": "delete_openfabric"}], BASE),
])
def test_domain_password_delete_with_a_set_or_removal_is_sent(client, operations, path):
    resp = _post(client, operations)
    assert resp.status_code == 200, resp.text
    assert client.executed[0][0] == {"op": "delete", "path": DOM + ["domain-password"]}
    assert client.executed[0][1]["path"] == path


def test_empty_batch_stays_500(client):
    resp = _post(client, [])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"
    assert client.executed == []


def test_batch_value_error_from_device_is_500(client, commit):
    """A ValueError from execute_batch is not a version gate; it stays a 500."""
    commit["execute_error"] = "Cannot execute empty batch"
    resp = _post(client, [{"op": "delete_openfabric"}])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"


def test_failed_commit_reports_the_error(client, commit):
    commit.update(status=400, error="Commit failed: T-err")
    resp = _post(client, [{"op": "delete_domain_interface_password", "value": "fab1,eth1"}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": False, "data": None, "error": "Commit failed: T-err"}


def test_config_route_parses_through_the_mapper(client, config):
    config["protocols"] = {
        "openfabric": {
            "net": "49.0001.1921.6800.1001.00",
            "domain": {
                "fab1": {
                    "domain-password": {"md5": "secret"},
                    "interface": {
                        "eth1": {
                            "address-family": {"ipv4": {}},
                            "password": {"plaintext-password": "other"},
                        }
                    },
                }
            },
        }
    }
    resp = client.http.get("/vyos/openfabric/config")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["enabled"] is True
    assert body["net"] == "49.0001.1921.6800.1001.00"
    domain = body["domains"][0]
    assert (domain["domain_password_type"], domain["domain_password_value"]) == ("md5", "***")
    iface = domain["interfaces"][0]
    assert (iface["password_type"], iface["password_value"]) == ("plaintext", "***")
    assert "secret" not in resp.text and "other" not in resp.text
    assert client.permissions == [("read", "OPENFABRIC")]


def test_config_route_bare_node_is_enabled(client, config):
    config["protocols"] = {"openfabric": {}}
    resp = client.http.get("/vyos/openfabric/config")
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"enabled": True, "net": None, "domains": []}


def test_config_route_absent_node_is_disabled(client):
    resp = client.http.get("/vyos/openfabric/config")
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"enabled": False, "net": None, "domains": []}


@pytest.mark.parametrize("version, supported", [("1.4", False), ("1.5", True)])
def test_capabilities_route(client, commit, version, supported):
    commit["version"] = version
    resp = client.http.get("/vyos/openfabric/capabilities")
    assert resp.status_code == 200, resp.text
    assert resp.json()["features"]["openfabric"]["supported"] is supported
    assert resp.json()["ranges"].get("metric") == ({"min": 0, "max": 16777215} if supported else None)
    assert client.permissions == [("read", "OPENFABRIC")]


@pytest.mark.parametrize("method,path,body", [
    ("get", "/vyos/openfabric/capabilities", None),
    ("get", "/vyos/openfabric/config", None),
    ("post", "/vyos/openfabric/batch", {"operations": []}),
])
def test_session_400_passes_through(client, monkeypatch, method, path, body):
    def no_session(_req):
        raise HTTPException(status_code=400, detail="No active session")

    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", no_session)
    resp = getattr(client.http, method)(path, **({"json": body} if body is not None else {}))
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No active session"
