"""SNMP router: comma-split ops, object-name checks, missing values, failed commits.

A stub service records what each handler sends. Device calls must run off the
event loop: the app middleware records the loop thread and the stub compares
its own thread against it.
"""

import threading
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from tests.kept_separator_detail import kept_separator_detail

MODULE = "routers.snmp.snmp"
S = ["service", "snmp"]
COMMUNITY_REFUSAL = "community name must be 1-100 letters, digits or any of - _ ! @ * #"
EXTENSION_REFUSAL = "extension name may only contain lowercase letters, digits, dot, hyphen and underscore"
USER_REFUSAL = "v3 user name must not be empty or contain a parenthesis, comma, hyphen or |"
VIEW_REFUSAL = USER_REFUSAL.replace("user", "view")
GROUP_REFUSAL = "v3 group name must not be empty or contain a comma"
TREE = {
    "service": {
        "snmp": {
            "community": {"public": {"authorization": "ro"}},
            "trap-target": {"192.0.2.5": {"community": "T-secret"}},
            "v3": {
                "engineid": "0123456789ab",
                "user": {"Tu": {"group": "Tg", "auth": {"encrypted-password": "T-hash"}}},
            },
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

    monkeypatch.setattr(f"{MODULE}.require_read_permission", read)
    monkeypatch.setattr(f"{MODULE}.require_write_permission", write)
    monkeypatch.setattr(f"{MODULE}.get_session_vyos_service", lambda _req: Service())

    from routers.snmp.snmp import router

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
    return c.http.post("/vyos/snmp/batch", json={"operations": operations})


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_batch_runs_the_ops(client, commit, version):
    commit["version"] = version
    resp = _post(client, [
        {"op": "set_contact", "value": "noc, ops"},
        {"op": "delete_snmp"},
        {"op": "set_community_client", "value": "T-a_b!c,192.0.2.5"},
        {"op": "set_v3_user_auth_plaintext_password", "value": "Tu,pass, with comma"},
        {"op": "set_v3_view_oid_mask", "value": "Tv,1.3.6,ff.ff"},
        {"op": "set_script_extension_script", "value": "t1,disk.sh"},
        {"op": "set_v3_group_view", "value": "my group,Tv"},
        {"op": "delete_mib"},
    ])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": True, "data": {"message": "SNMP configuration updated"}, "error": None}
    assert client.executed == [[
        {"op": "set", "path": S + ["contact", "noc, ops"]},
        {"op": "delete", "path": S},
        {"op": "set", "path": S + ["community", "T-a_b!c", "client", "192.0.2.5"]},
        {"op": "set", "path": S + ["v3", "user", "Tu", "auth", "plaintext-password", "pass, with comma"]},
        {"op": "set", "path": S + ["v3", "view", "Tv", "oid", "1.3.6", "mask", "ff.ff"]},
        {"op": "set", "path": S + ["script-extensions", "extension-name", "t1", "script", "disk.sh"]},
        {"op": "set", "path": S + ["v3", "group", "my group", "view", "Tv"]},
        {"op": "delete", "path": S + ["mib"]},
    ]]
    assert client.permissions == [("write", "SNMP")]


@pytest.mark.parametrize("op", ["set_contact", "delete_community", "set_v3_view", "set_trap_target_port"])
@pytest.mark.parametrize("value", [None, ""])
def test_batch_missing_value_is_400(client, op, value):
    operation = {"op": op} if value is None else {"op": op, "value": value}
    resp = _post(client, [operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} requires a value"
    assert client.executed == []


@pytest.mark.parametrize("value", ["192.0.2.5", "192.0.2.5,", ",1162"])
def test_short_two_arg_value_is_400(client, value):
    resp = _post(client, [{"op": "set_trap_target_port", "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Operation set_trap_target_port requires 2 values"
    assert client.executed == []


def test_value_on_zero_arg_op_is_400(client):
    resp = _post(client, [{"op": "delete_v3", "value": "x"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Operation delete_v3 takes no value"
    assert client.executed == []


@pytest.mark.parametrize("op, value, refusal", [
    ("set_community", "pub lic", COMMUNITY_REFUSAL),
    ("delete_community", "a" * 101, COMMUNITY_REFUSAL),
    ("delete_all_community_clients", "pub.lic", COMMUNITY_REFUSAL),
    ("set_script_extension", "Disk", EXTENSION_REFUSAL),
    ("set_v3_user", "T-u", USER_REFUSAL),
    ("delete_v3_user", "a(b", USER_REFUSAL),
    ("set_v3_view", "a|b", VIEW_REFUSAL),
    ("delete_all_v3_view_oid_excludes", "T-v,1.3.6", VIEW_REFUSAL),
])
def test_object_name_outside_the_lab_regex_is_400(client, op, value, refusal):
    resp = _post(client, [{"op": op, "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == refusal
    assert client.executed == []


@pytest.mark.parametrize("op, value, refusal", [
    ("set_community", "public,", COMMUNITY_REFUSAL),
    ("delete_script_extension", "t1,", EXTENSION_REFUSAL),
    ("set_v3_user", "Tu,", USER_REFUSAL),
    ("set_v3_group", "Tg,", GROUP_REFUSAL),
])
def test_extra_part_on_an_object_name_names_the_value_count(client, op, value, refusal):
    resp = _post(client, [{"op": op, "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == kept_separator_detail(op, 1, refusal)
    assert client.executed == []


@pytest.mark.parametrize("op, value", [
    ("set_community", "T-a_b!c@*#9"),
    ("set_community", "a" * 100),
    ("set_script_extension", "disk-1.x_y"),
    ("set_v3_user", "Tu 1"),
    ("set_v3_view", "Tv"),
    ("set_v3_group", "T-g"),
    ("set_trap_target_community", "192.0.2.5,T-c,x"),
])
def test_lab_valid_names_pass(client, op, value):
    resp = _post(client, [{"op": op, "value": value}])
    assert resp.status_code == 200, resp.text
    assert len(client.executed) == 1


@pytest.mark.parametrize("script", ["/etc/shadow", "../x", "a/b", ".hidden", "..", "Disk.sh", "x y"])
def test_script_outside_user_data_is_400(client, script):
    resp = _post(client, [{"op": "set_script_extension_script", "value": f"t1,{script}"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Script must be a file name in /config/user-data"
    assert client.executed == []


@pytest.mark.parametrize("op, detail", [
    ("no_such_op", "Unknown operation: no_such_op"),
    ("add_set", "Invalid operation: add_set"),
    ("_private", "Invalid operation: _private"),
])
def test_unknown_op_is_400(client, op, detail):
    resp = _post(client, [{"op": op}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []


def test_failed_commit_reports_the_error(client, commit):
    commit.update(status=400, error="Commit failed: T-err")
    resp = _post(client, [{"op": "delete_snmp"}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": False, "data": None, "error": "Commit failed: T-err"}


def test_empty_batch_is_500(client):
    resp = _post(client, [])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"
    assert client.executed == []


def test_device_calls_run_off_the_event_loop(client):
    assert client.http.get("/vyos/snmp/config").status_code == 200
    assert _post(client, [{"op": "delete_snmp"}]).status_code == 200
    assert len(client.device_threads) == 2
    assert client.loop_threads
    for thread in client.device_threads:
        assert thread not in client.loop_threads


def test_config_returns_the_masked_parse(client):
    resp = client.http.get("/vyos/snmp/config")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["configured"] is True
    assert body["communities"][0]["name"] == "public"
    assert body["trap_targets"][0]["community"] == "***"
    assert body["v3"]["configured"] is True
    assert body["v3"]["users"][0]["auth"]["encrypted_password"] == "***"
    assert "T-secret" not in resp.text
    assert "T-hash" not in resp.text
    assert client.permissions == [("read", "SNMP")]


def test_capabilities_have_no_version_info(client):
    resp = client.http.get("/vyos/snmp/capabilities")
    assert resp.status_code == 200, resp.text
    assert "version_info" not in resp.json()
    assert client.permissions == [("read", "SNMP")]


@pytest.mark.parametrize("method,suffix,body", [
    ("get", "/capabilities", None),
    ("get", "/config", None),
    ("post", "/batch", {"operations": []}),
])
def test_session_400_passes_through(client, monkeypatch, method, suffix, body):
    def no_session(_req):
        raise HTTPException(status_code=400, detail="No active session")

    monkeypatch.setattr(f"{MODULE}.get_session_vyos_service", no_session)
    kwargs = {"json": body} if body is not None else {}
    resp = getattr(client.http, method)(f"/vyos/snmp{suffix}", **kwargs)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No active session"
