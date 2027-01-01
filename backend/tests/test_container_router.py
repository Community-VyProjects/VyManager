"""Container router: batch dispatch, config masks, show and SSH file handlers.

A stub service records what the handler sends, and a stub SSH connection what
the file handlers run. Device calls must run off the event loop: the app
middleware records the loop thread and the stub compares its own thread
against it.
"""

import asyncio
import threading
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from requests.exceptions import ConnectionError as RequestsConnectionError

import appliance_mode
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.container.container import ContainerMapper
from tests.kept_separator_detail import kept_separator_detail

ROUTER = "routers.container.container"
NAME = ["container", "name"]
REGISTRY = ["container", "registry"]
CONTAINER_REFUSAL = "container name must be 1-63 letters, digits or hyphens and start with a letter or digit"
NETWORK_REFUSAL = "network name must be 1-11 letters, digits, hyphens or underscores"
REGISTRY_REFUSAL = "registry name must be a host name with an optional port"


@pytest.fixture
def commit():
    return {"status": 200, "error": None, "version": "1.5"}


@pytest.fixture
def show():
    """What the stub device's show returns per path, and the paths it was asked for."""
    return {
        "replies": {
            ("container", "image"): SimpleNamespace(
                status=200,
                result="REPOSITORY TAG\ndocker.io/library/nginx 1.27\n",
                error=None,
            ),
        },
        "default": SimpleNamespace(status=200, result="T-log\n", error=None),
        "paths": [],
    }


@pytest.fixture
def shell():
    """What the stub SSH connection returns, and the commands it ran."""
    return {"stdout": "", "stderr": "", "exit_status": 0, "raise": None, "commands": []}


@pytest.fixture
def client(monkeypatch, commit, show, shell):
    executed = []
    loop_threads = set()
    device_threads = []
    permissions = []

    async def read(_req, feature):
        permissions.append(("read", feature))

    async def write(_req, feature):
        permissions.append(("write", feature))

    class Device:
        def show(self, path):
            device_threads.append(threading.current_thread())
            show["paths"].append(path)
            reply = show["replies"].get(tuple(path), show["default"])
            if isinstance(reply, Exception):
                raise reply
            return reply

    class Service:
        device = Device()

        def get_version(self):
            return commit["version"]

        def get_full_config(self, refresh=False):
            device_threads.append(threading.current_thread())
            return {"container": {
                "registry": {"docker.io": {
                    "authentication": {"username": "T-user", "password": "T-secret"},
                }},
                "name": {
                    "vymanager-backend": {"image": "ghcr.io/x/vymanager-backend:beta", "environment": {
                        "BETTER_AUTH_SECRET": {"value": "T-stack-secret"},
                    }},
                    "web": {"image": "nginx:1.27", "environment": {"TZ": {"value": "UTC"}}},
                },
            }}

        def execute_batch(self, batch):
            device_threads.append(threading.current_thread())
            if batch.is_empty():
                raise ValueError("Cannot execute empty batch")
            executed.append(batch.get_operations())
            return SimpleNamespace(status=commit["status"], result="", error=commit["error"])

    class Conn:
        async def run(self, command, check=False, input=None):
            shell["commands"].append(command)
            if shell["raise"] is not None:
                raise shell["raise"]
            return SimpleNamespace(
                stdout=shell["stdout"], stderr=shell["stderr"], exit_status=shell["exit_status"]
            )

        def close(self):
            pass

    async def ssh_connection(_req):
        return Conn()

    monkeypatch.setattr(f"{ROUTER}.require_read_permission", read)
    monkeypatch.setattr(f"{ROUTER}.require_write_permission", write)
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", lambda _req: Service())
    monkeypatch.setattr(f"{ROUTER}._get_ssh_connection", ssh_connection)

    from routers.container.container import router

    app = FastAPI()

    @app.middleware("http")
    async def record_loop(request, call_next):
        loop_threads.add(threading.current_thread())
        request.state.instance = {"id": "i1", "name": "lab", "vyos_version": commit["version"]}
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
    return c.http.post("/vyos/container/batch", json={"operations": operations})


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_batch_splits_values_onto_builder_args(client, commit, version):
    commit["version"] = version
    resp = _post(client, [
        {"op": "set_name", "value": "web"},
        {"op": "set_name_arguments", "value": "web,--a=1,--b=2"},
        {"op": "set_name_environment_value", "value": "web,TZ,UTC"},
        {"op": "set_name_environment_value", "value": "web,EMPTY,"},
        {"op": "set_name_sysctl_parameter_value", "value": "web,kernel.msgmax,"},
        {"op": "delete_name_disable", "value": "web"},
        {"op": "set_registry_auth_password", "value": "docker.io,p,w"},
        {"op": "delete_container_root"},
    ])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "success": True,
        "data": {"message": "Container configuration updated"},
        "error": None,
    }
    assert client.executed == [[
        {"op": "set", "path": NAME + ["web"]},
        {"op": "set", "path": NAME + ["web", "arguments", "--a=1,--b=2"]},
        {"op": "set", "path": NAME + ["web", "environment", "TZ", "value", "UTC"]},
        {"op": "set", "path": NAME + ["web", "environment", "EMPTY", "value", ""]},
        {"op": "set", "path": NAME + ["web", "sysctl", "parameter", "kernel.msgmax", "value", ""]},
        {"op": "delete", "path": NAME + ["web", "disable"]},
        {"op": "set", "path": REGISTRY + ["docker.io", "authentication", "password", "p,w"]},
        {"op": "delete", "path": ["container"]},
    ]]
    assert client.permissions == [("write", "CONTAINER")]


def test_device_calls_run_off_the_event_loop(client):
    assert client.http.get("/vyos/container/config").status_code == 200
    assert client.http.get("/vyos/container/images").json() == {"images": ["docker.io/library/nginx:1.27"]}
    assert client.http.post("/vyos/container/log", json={"container_name": "web"}).status_code == 200
    assert _post(client, [{"op": "delete_name", "value": "web"}]).status_code == 200
    assert len(client.device_threads) == 4
    assert client.loop_threads
    for thread in client.device_threads:
        assert thread not in client.loop_threads


def test_config_masks_the_registry_password(client):
    resp = client.http.get("/vyos/container/config")
    assert resp.status_code == 200, resp.text
    assert resp.json()["registries"][0]["authentication"] == {"username": "T-user", "password": "***"}
    assert "T-secret" not in resp.text
    assert client.permissions == [("read", "CONTAINER")]


@pytest.mark.parametrize("operation, detail", [
    ({"op": "set_name_image"}, "Operation set_name_image requires a value"),
    ({"op": "set_registry_insecure", "value": ""}, "Operation set_registry_insecure requires a value"),
    ({"op": "set_name_image", "value": "web,"}, "Operation set_name_image requires 2 values"),
    ({"op": "set_name_label_value", "value": "web,app,"}, "Operation set_name_label_value requires 3 values"),
    (
        {"op": "set_name_disable", "value": "web,"},
        kept_separator_detail("set_name_disable", 1, CONTAINER_REFUSAL),
    ),
])
def test_batch_missing_value_is_400(client, operation, detail):
    """A missing value is 400, and a single-arg name cannot carry a trailing part."""
    resp = _post(client, [operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []


@pytest.mark.parametrize("value", ["x", "web"])
def test_batch_value_on_zero_arg_op_is_400(client, value):
    """A value on delete_container_root is 400, not the whole container tree deleted."""
    resp = _post(client, [
        {"op": "delete_name", "value": "web"},
        {"op": "delete_container_root", "value": value},
    ])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Operation delete_container_root takes no value"
    assert client.executed == []


@pytest.mark.parametrize("op, value, count", [
    ("set_name_image", "web", 2),
    ("set_name_environment_value", "web,TZ", 3),
    ("set_name_device_source", "web,,/dev/x", 3),
    ("set_registry_auth_username", "docker.io", 2),
])
def test_batch_short_value_is_400(client, op, value, count):
    """A short value is 400, not a TypeError 500 or a one-arg call."""
    resp = _post(client, [{"op": op, "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} requires {count} values"
    assert client.executed == []


@pytest.mark.parametrize("op, value, refusal", [
    ("set_name", " web", CONTAINER_REFUSAL),
    ("set_name", "web\n", CONTAINER_REFUSAL),
    ("set_name_image", "-rm,nginx", CONTAINER_REFUSAL),
    ("set_network", "net;id", NETWORK_REFUSAL),
    ("set_registry", "docker.io\n", REGISTRY_REFUSAL),
])
def test_batch_invalid_name_is_400(client, op, value, refusal):
    """The mapper refuses the name, whole, and its text is the answer."""
    resp = _post(client, [{"op": op, "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == refusal
    assert client.executed == []


def test_batch_version_gate_is_400(client, commit):
    """A 1.5-only leaf on 1.4 is the mapper's 400, and nothing is committed."""
    commit["version"] = "1.4"
    resp = _post(client, [
        {"op": "set_name", "value": "web"},
        {"op": "set_name_log_driver", "value": "web,journald"},
    ])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "container log_driver is not supported on this device"
    assert client.executed == []


@pytest.mark.parametrize("op, value, node", [
    ("set_name_allow_host_cgroups", "web", "allow_host_cgroups"),
    ("set_name_stop_timeout", "web,30", "stop_timeout"),
    ("set_name_health_check_command", "web,true", "health_check"),
    ("delete_name_health_check", "web", "health_check"),
    ("set_name_network_mac", "web,lan,00:53:00:00:00:01", "network_mac"),
    ("delete_name_tmpfs", "web,cache", "tmpfs"),
    ("delete_network_gateway", "lan,192.0.2.1", "network_gateway"),
    ("delete_registry_mirror", "ghcr.io", "registry_mirror"),
])
def test_batch_15_only_ops_are_400_on_14(client, commit, op, value, node):
    """Deletes of 1.5-only leaves are gated as well as sets."""
    commit["version"] = "1.4.3"
    resp = _post(client, [{"op": "set_name", "value": "web"}, {"op": op, "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"container {node} is not supported on this device"
    assert client.executed == []


def test_batch_15_only_ops_reach_the_device_on_15(client, commit):
    commit["version"] = "2026.09.23-0027-rolling"
    resp = _post(client, [
        {"op": "set_name_allow_host_cgroups", "value": "web"},
        {"op": "set_name_stop_timeout", "value": "web,30"},
        {"op": "set_name_health_check_interval", "value": "web,disable"},
        {"op": "set_name_network_mac", "value": "web,lan,00:53:00:00:00:01"},
        {"op": "delete_name_network_mac", "value": "web,lan"},
    ])
    assert resp.status_code == 200, resp.text
    assert client.executed == [[
        {"op": "set", "path": NAME + ["web", "allow-host-cgroups"]},
        {"op": "set", "path": NAME + ["web", "stop-timeout", "30"]},
        {"op": "set", "path": NAME + ["web", "health-check", "interval", "disable"]},
        {"op": "set", "path": NAME + ["web", "network", "lan", "mac", "00:53:00:00:00:01"]},
        {"op": "delete", "path": NAME + ["web", "network", "lan", "mac"]},
    ]]


@pytest.mark.parametrize("op, detail", [
    ("no_such_op", "Unknown operation: no_such_op"),
    ("add_set", "Invalid operation: add_set"),
    ("_private", "Invalid operation: _private"),
])
def test_batch_unknown_op_is_400(client, op, detail):
    """The detail names the op, never raw exception text."""
    resp = _post(client, [{"op": op, "value": "x"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []


@pytest.mark.parametrize("status, error", [(400, "Commit failed: T-err"), (200, "Commit failed: T-err")])
def test_failed_commit_reports_the_error(client, commit, status, error):
    """A refused commit is a failure even when the device answers HTTP 200 with an error."""
    commit.update(status=status, error=error)
    resp = _post(client, [{"op": "delete_name", "value": "web"}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": False, "data": None, "error": "Commit failed: T-err"}


def test_batch_empty_is_500(client):
    resp = _post(client, [])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"
    assert client.executed == []


@pytest.mark.parametrize("method,path,body", [
    ("get", "/vyos/container/capabilities", None),
    ("get", "/vyos/container/config", None),
    ("post", "/vyos/container/batch", {"operations": []}),
    ("get", "/vyos/container/images", None),
    ("get", "/vyos/container/image/running?container_name=web", None),
    ("post", "/vyos/container/log", {"container_name": "web"}),
])
def test_session_400_passes_through(client, monkeypatch, method, path, body):
    def no_session(_req):
        raise HTTPException(status_code=400, detail="No active session")

    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", no_session)
    resp = getattr(client.http, method)(path, **({"json": body} if body is not None else {}))
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No active session"


@pytest.mark.parametrize("method, path, body", [
    ("get", "/vyos/container/capabilities", None),
    ("get", "/vyos/container/config", None),
    ("get", "/vyos/container/images", None),
    ("get", "/vyos/container/image/running?container_name=web", None),
    ("post", "/vyos/container/log", {"container_name": "web"}),
])
def test_unexpected_error_is_500(client, monkeypatch, method, path, body):
    """A backend fault is a 500, not an empty images list or log that reads as nothing there."""
    def boom(*_a, **_k):
        raise RuntimeError("T-boom")

    service = SimpleNamespace(get_version=lambda: "1.5", get_full_config=boom, device=SimpleNamespace(show=boom))
    if path.endswith("capabilities"):
        service.get_version = boom
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", lambda _req: service)
    resp = getattr(client.http, method)(path, **({"json": body} if body is not None else {}))
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"
    assert "T-boom" not in resp.text


@pytest.mark.parametrize("version", ["1.4.3", "2026.09.23-0027-rolling"])
def test_show_routes_send_the_mapper_paths(client, commit, show, version):
    commit["version"] = version
    assert client.http.get("/vyos/container/images").json() == {"images": ["docker.io/library/nginx:1.27"]}
    resp = client.http.post("/vyos/container/log", json={"container_name": "web"})
    assert resp.json() == {"success": True, "output": "T-log", "error": None}
    assert show["paths"] == [["container", "image"], ["container", "log", "web"]]
    assert client.permissions == [("read", "CONTAINER"), ("read", "CONTAINER")]


def test_show_paths_come_from_the_registry_mapper(client, monkeypatch, show):
    class Tagged(ContainerMapper):
        def get_image_show_path(self):
            return ["tagged", "image"]

        def get_log_show_path(self, name):
            return ["tagged", "log", name]

    monkeypatch.setitem(CommandMapperRegistry._features, "container", Tagged)
    client.http.get("/vyos/container/images")
    client.http.post("/vyos/container/log", json={"container_name": "web"})
    assert show["paths"] == [["tagged", "image"], ["tagged", "log", "web"]]


@pytest.mark.parametrize("reply, shown", [
    (SimpleNamespace(status=400, result="", error=None), None),
    (SimpleNamespace(status=200, result="", error="T-device-error"), "T-device-error"),
    (SimpleNamespace(status=500, result="", error="T-device-error"), "T-device-error"),
    (RequestsConnectionError("T-unreachable"), None),
])
@pytest.mark.parametrize("method, path, body, detail", [
    ("get", "/vyos/container/images", None, "Failed to list container images"),
    ("post", "/vyos/container/log", {"container_name": "web"}, "Failed to retrieve container log"),
])
def test_failed_show_is_502(client, show, reply, shown, method, path, body, detail):
    """A failed show is a 502 with the device's error, not an empty image list or log.

    A transport failure keeps the fixed detail; its exception text is only logged.
    """
    show["replies"].clear()
    show["default"] = reply
    resp = getattr(client.http, method)(path, **({"json": body} if body is not None else {}))
    assert resp.status_code == 502, resp.text
    assert resp.json()["detail"] == (shown or detail)
    assert "T-unreachable" not in resp.text


@pytest.mark.parametrize("op, value", [
    ("set_network", "my_net"),
    ("set_network", "_net"),
    ("set_network", "n-12345678x"),
    ("set_network_mtu", "my_net,1500"),
])
def test_network_names_follow_the_lab(client, op, value):
    """The lab allows [-_a-zA-Z0-9]{1,11} for a network name."""
    assert _post(client, [{"op": op, "value": value}]).status_code == 200


@pytest.mark.parametrize("value", ["n-123456789x", "my.net", "net\n"])
def test_network_name_outside_the_lab_is_400(client, value):
    resp = _post(client, [{"op": "delete_network", "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == NETWORK_REFUSAL


def test_stack_env_values_are_masked_on_the_appliance(client, monkeypatch):
    monkeypatch.setenv("VYMANAGER_MODE", "appliance")
    body = client.http.get("/vyos/container/config").json()
    envs = {c["name"]: c["environments"] for c in body["containers"]}
    assert envs["vymanager-backend"] == [{"name": "BETTER_AUTH_SECRET", "value": "***"}]
    assert envs["web"] == [{"name": "TZ", "value": "UTC"}]
    monkeypatch.delenv("VYMANAGER_MODE")
    body = client.http.get("/vyos/container/config").json()
    envs = {c["name"]: c["environments"] for c in body["containers"]}
    assert envs["vymanager-backend"] == [{"name": "BETTER_AUTH_SECRET", "value": "T-stack-secret"}]


def test_base_dir_check_reports_a_failed_command(client, shell):
    """A failed SSH check is a 502, not exists=false that offers to create the directory."""
    shell["stdout"] = "exists\n"
    assert client.http.get("/vyos/container/base-dir").json() == {"exists": True}
    shell["stdout"] = "missing\n"
    assert client.http.get("/vyos/container/base-dir").json() == {"exists": False}
    shell["stdout"] = ""
    shell["raise"] = asyncio.TimeoutError()
    resp = client.http.get("/vyos/container/base-dir")
    assert resp.status_code == 502, resp.text
    assert resp.json()["detail"] == "Command timed out"


def test_file_read_keeps_the_content_byte_for_byte(client, shell):
    shell["stdout"] = "  indented: 1\n\n"
    resp = client.http.get("/vyos/container/file", params={"path": "/config/containers/web/app.yml"})
    assert resp.json() == {"success": True, "content": "  indented: 1\n\n", "error": None}
    assert shell["commands"] == ["sudo cat /config/containers/web/app.yml"]


def test_shell_output_bytes_are_decoded(client, shell):
    shell.update(stdout=b"exists\n", stderr=b"", exit_status=0)
    assert client.http.get("/vyos/container/base-dir").json() == {"exists": True}
    shell.update(stdout=b"", stderr=b"T-denied\n", exit_status=1)
    resp = client.http.post("/vyos/container/file", json={"path": "/config/containers/web/a", "content": "x"})
    assert resp.json() == {"success": False, "output": None, "error": "T-denied"}


@pytest.mark.parametrize("method,path,kwargs", [
    ("get", "/vyos/container/file", {"params": {"path": "/config/containers/vymanager-postgres/pg_hba.conf"}}),
    ("post", "/vyos/container/file", {"json": {"path": "/config/containers/vymanager-backend/x", "content": "x"}}),
    ("post", "/vyos/container/mkdir", {"json": {"paths": ["/config/containers/web", "/config/containers/vymanager-x"]}}),
    ("post", "/vyos/container/touch", {"json": {"paths": ["/config/containers/vymanager-backend/x"]}}),
    ("post", "/vyos/container/rmdir", {"json": {"path": "/config/containers/vymanager-postgres"}}),
])
def test_stack_volumes_are_refused_on_the_appliance(client, monkeypatch, shell, method, path, kwargs):
    monkeypatch.setenv("VYMANAGER_MODE", "appliance")
    resp = getattr(client.http, method)(path, **kwargs)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == appliance_mode.STACK_GUARD_DETAIL
    assert shell["commands"] == []
    monkeypatch.delenv("VYMANAGER_MODE")
    assert getattr(client.http, method)(path, **kwargs).status_code == 200
    assert shell["commands"]


@pytest.mark.parametrize("path", ["/config/containers/web\n", "/config/containers/../etc", "/etc/passwd"])
def test_file_path_outside_the_base_is_400(client, shell, path):
    resp = client.http.get("/vyos/container/file", params={"path": path})
    assert resp.status_code == 400, resp.text
    assert shell["commands"] == []


@pytest.mark.parametrize("method, path, body", [
    ("post", "/vyos/container/image/pull", {"image": "nginx:1.27"}),
    ("post", "/vyos/container/image/delete-ref", {"image": "nginx:1.27"}),
    ("post", "/vyos/container/image/update", {"container_name": "web"}),
    ("post", "/vyos/container/image/delete", {"container_name": "web"}),
    ("post", "/vyos/container/restart", {"container_name": "web"}),
    ("get", "/vyos/container/base-dir", None),
    ("post", "/vyos/container/base-dir", None),
    ("post", "/vyos/container/mkdir", {"paths": ["/config/containers/web"]}),
    ("post", "/vyos/container/touch", {"paths": ["/config/containers/web/a"]}),
    ("get", "/vyos/container/file?path=/config/containers/web/a", None),
    ("post", "/vyos/container/file", {"path": "/config/containers/web/a", "content": "x"}),
    ("post", "/vyos/container/rmdir", {"path": "/config/containers/web"}),
])
def test_an_unexpected_error_of_a_command_is_a_500_with_a_detail(client, monkeypatch, method, path, body):
    """Without a detail the screens take a 500 for an answer that was lost on the way."""
    async def boom(*_args, **_kwargs):
        raise RuntimeError("T-boom")

    monkeypatch.setattr(f"{ROUTER}._run_container_gql_command", boom)
    monkeypatch.setattr(f"{ROUTER}._get_ssh_connection", boom)
    resp = getattr(client.http, method)(path, **({"json": body} if body is not None else {}))
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"


@pytest.mark.parametrize("version", ["1.4.3", "1.5", None])
def test_file_handlers_answer_whatever_version_the_instance_has(client, commit, shell, version):
    """The stored version is nullable; the handlers read it from the instance, not from the API service."""
    commit["version"] = version
    shell["stdout"] = "exists\n"
    path = "/config/containers/web"
    assert client.http.get("/vyos/container/base-dir").json() == {"exists": True}
    for resp in (
        client.http.post("/vyos/container/base-dir"),
        client.http.post("/vyos/container/mkdir", json={"paths": [path]}),
        client.http.post("/vyos/container/touch", json={"paths": [f"{path}/a"]}),
        client.http.get("/vyos/container/file", params={"path": f"{path}/a"}),
        client.http.post("/vyos/container/file", json={"path": f"{path}/a", "content": "x"}),
        client.http.post("/vyos/container/rmdir", json={"path": path}),
    ):
        assert resp.status_code == 200, resp.text
        assert resp.json()["success"] is True
    assert shell["commands"] == [
        "test -d /config/containers && echo exists || echo missing",
        "sudo mkdir -p /config/containers",
        f"sudo mkdir -p {path}",
        f"sudo touch {path}/a",
        f"sudo cat {path}/a",
        f"sudo cp {path}/a {path}/a.bak 2>/dev/null || true",
        f"sudo tee {path}/a > /dev/null",
        f"sudo rm -rf {path}",
    ]
