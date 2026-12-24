"""Firewall groups routes: batch dispatch, HTTP 400 paths, empty batch.

execute_batch runs through run_in_threadpool (locked in
test_batch_off_event_loop.py). These tests drive the handler end to end with a
stub service so the emitted ops and the 400 paths are checked.
"""

import inspect
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from dispatchable_ops import dispatchable_ops
from vyos_builders.firewall.groups_batch_builder import FirewallGroupsBatchBuilder

ROUTER = "routers.firewall.groups"
BASE = ["firewall", "group"]


def _client(monkeypatch, version):
    executed = []

    async def allow(*_args, **_kwargs):
        return None

    class Service:
        def get_version(self):
            return version

        def execute_batch(self, batch):
            if batch.is_empty():
                raise ValueError("Cannot execute empty batch")
            executed.append(batch.get_operations())
            return SimpleNamespace(status=200, result="", error=None)

    monkeypatch.setattr(f"{ROUTER}.require_read_permission", allow)
    monkeypatch.setattr(f"{ROUTER}.require_write_permission", allow)
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", lambda _req: Service())

    from routers.firewall.groups import router

    app = FastAPI()
    app.include_router(router)
    return TestClient(app), executed


@pytest.fixture
def client(monkeypatch):
    return _client(monkeypatch, "1.5")


@pytest.fixture
def client_1_4(monkeypatch):
    return _client(monkeypatch, "1.4")


def _post(test_client, operations, group_name="G1"):
    return test_client.post(
        "/vyos/firewall/groups/batch",
        json={"group_name": group_name, "operations": operations},
    )


def test_batch_binds_group_name_and_value(client):
    test_client, executed = client
    resp = _post(test_client, [
        {"op": "set_address_group"},
        {"op": "set_address_group_description", "value": "Internal hosts"},
        {"op": "set_address_group_address", "value": "10.0.0.1-10.0.0.9"},
        {"op": "set_address_group_include", "value": "G2"},
        {"op": "delete_address_group_address", "value": "10.0.0.20"},
        {"op": "delete_address_group_description"},
        {"op": "set_remote_group_url", "value": "https://example.com/list.txt"},
    ])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": True, "data": None, "error": None}
    assert executed == [[
        {"op": "set", "path": BASE + ["address-group", "G1"]},
        {"op": "set", "path": BASE + ["address-group", "G1", "description", "Internal hosts"]},
        {"op": "set", "path": BASE + ["address-group", "G1", "address", "10.0.0.1-10.0.0.9"]},
        {"op": "set", "path": BASE + ["address-group", "G1", "include", "G2"]},
        {"op": "delete", "path": BASE + ["address-group", "G1", "address", "10.0.0.20"]},
        {"op": "delete", "path": BASE + ["address-group", "G1", "description"]},
        {"op": "set", "path": BASE + ["remote-group", "G1", "url", "https://example.com/list.txt"]},
    ]]


def test_batch_refuses_a_value_on_a_name_only_op(client):
    """A member delete that lost its leaf would otherwise delete the group."""
    test_client, executed = client
    resp = _post(test_client, [{"op": "delete_port_group", "value": "80"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Operation delete_port_group takes no value"
    assert executed == []


def test_batch_reports_a_value_the_lab_refuses(client):
    test_client, executed = client
    resp = _post(test_client, [
        {"op": "set_address_group"},
        {"op": "set_address_group_address", "value": "10.0.0.0/24"},
    ])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "address must be an IPv4 address or range"
    assert executed == []


def test_batch_keeps_a_separator_inside_the_value(client):
    test_client, executed = client
    resp = _post(test_client, [{"op": "set_address_group_description", "value": "a|b, c"}])
    assert resp.status_code == 200, resp.text
    assert executed[0][0]["path"][-1] == "a|b, c"


def test_every_builder_op_takes_the_group_name_then_at_most_one_value():
    """The handler binds group_name first and value second; nothing else fits."""
    for version in ("1.4", "1.5"):
        builder = FirewallGroupsBatchBuilder(version=version)
        ops = dispatchable_ops(builder)
        assert ops, "builder exposes no dispatchable op"
        for name in sorted(ops):
            params = list(inspect.signature(getattr(builder, name)).parameters)
            assert params[0] == "group_name", name
            assert len(params) in (1, 2), name


@pytest.mark.parametrize("operation", [
    {"op": "set_address_group_address"},
    {"op": "set_address_group_address", "value": ""},
    {"op": "delete_mac_group_mac"},
    {"op": "set_port_group_description", "value": ""},
    {"op": "set_remote_group_interval", "value": " "},
])
def test_batch_missing_value_is_400(client, operation):
    test_client, executed = client
    resp = _post(test_client, [operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {operation['op']} requires a value"
    assert executed == []


@pytest.mark.parametrize("op,detail", [
    ("no_such_op", "Unknown operation: no_such_op"),
    ("mapper_key", "Unknown operation: mapper_key"),
    ("add_set", "Invalid operation: add_set"),
    ("clear", "Invalid operation: clear"),
    ("get_capabilities", "Invalid operation: get_capabilities"),
    ("_operations", "Invalid operation: _operations"),
    ("", "Invalid operation: "),
])
def test_batch_rejects_names_that_are_not_group_ops(client, op, detail):
    test_client, executed = client
    resp = _post(test_client, [{"op": op, "value": "x"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert executed == []


def test_batch_group_type_missing_on_version_is_400(client_1_4):
    """The mapper raises ValueError for remote-group on 1.4; the op loop turns it into 400."""
    test_client, executed = client_1_4
    resp = _post(test_client, [{"op": "set_remote_group"}])
    assert resp.status_code == 400, resp.text
    assert "remote-group" in resp.json()["detail"]
    assert executed == []


def test_batch_empty_is_500(client):
    """execute_batch raises ValueError for an empty batch; that stays a 500."""
    test_client, executed = client
    resp = _post(test_client, [])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"
    assert executed == []


@pytest.mark.parametrize("method,path,json", [
    ("get", "/vyos/firewall/groups/capabilities", None),
    ("get", "/vyos/firewall/groups/config", None),
    ("post", "/vyos/firewall/groups/batch", {"group_name": "G1", "operations": [{"op": "set_address_group"}]}),
])
def test_routes_pass_an_http_error_through(monkeypatch, method, path, json):
    """No active instance is the session lookup's 400, not a logged 500."""
    test_client, executed = _client(monkeypatch, "1.5")

    def no_instance(_req):
        raise HTTPException(status_code=400, detail="No active instance")

    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", no_instance)
    resp = test_client.request(method, path, json=json)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No active instance"
    assert executed == []


def test_batch_reports_a_rejected_commit(monkeypatch):
    """A rejected VyOS commit is HTTP 200 with success false and the error."""
    test_client, _executed = _client(monkeypatch, "1.5")

    class Rejecting:
        def get_version(self):
            return "1.5"

        def execute_batch(self, _batch):
            return SimpleNamespace(status=400, result=None, error="Commit failed")

    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", lambda _req: Rejecting())
    resp = _post(test_client, [{"op": "set_address_group"}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": False, "data": None, "error": "Commit failed"}


def test_batch_error_on_http_200_is_a_failure(monkeypatch):
    """pyvyos can set error on an HTTP 200 reply; that is not a success."""
    test_client, _executed = _client(monkeypatch, "1.5")

    class ErrorOn200:
        def get_version(self):
            return "1.5"

        def execute_batch(self, _batch):
            return SimpleNamespace(status=200, result="", error="Commit failed")

    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", lambda _req: ErrorOn200())
    resp = _post(test_client, [{"op": "set_address_group"}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": False, "data": None, "error": "Commit failed"}


@pytest.mark.parametrize("name", ["", "  "])
def test_batch_rejects_a_blank_group_name(client, name):
    test_client, executed = client
    resp = _post(test_client, [{"op": "set_address_group"}], group_name=name)
    assert resp.status_code == 422, resp.text
    assert executed == []


_EMPTY_GROUPS = {
    "address_groups": [],
    "ipv6_address_groups": [],
    "network_groups": [],
    "ipv6_network_groups": [],
    "port_groups": [],
    "interface_groups": [],
    "mac_groups": [],
    "domain_groups": [],
    "remote_groups": [],
    "dynamic_address_groups": [],
    "dynamic_ipv6_address_groups": [],
    "total": 0,
    "by_type": {
        "address-group": 0,
        "ipv6-address-group": 0,
        "network-group": 0,
        "ipv6-network-group": 0,
        "port-group": 0,
        "interface-group": 0,
        "mac-group": 0,
        "domain-group": 0,
        "remote-group": 0,
        "dynamic-address-group": 0,
        "dynamic-ipv6-address-group": 0,
    },
}


def _config_client(monkeypatch, version, full_config):
    async def allow(*_args, **_kwargs):
        return None

    class Service:
        def get_version(self):
            return version

        def get_full_config(self, refresh=False):
            return full_config

    monkeypatch.setattr(f"{ROUTER}.require_read_permission", allow)
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", lambda _req: Service())
    from routers.firewall.groups import router

    app = FastAPI()
    app.include_router(router)
    return TestClient(app)


@pytest.mark.parametrize("full_config", [None, {}, {"firewall": {}}, {"firewall": {"group": {}}}])
def test_config_without_groups_returns_the_same_shape(monkeypatch, full_config):
    resp = _config_client(monkeypatch, "1.4", full_config).get("/vyos/firewall/groups/config")
    assert resp.status_code == 200, resp.text
    assert resp.json() == _EMPTY_GROUPS


def test_config_reads_the_mapper_parse(monkeypatch):
    """The handler returns parse_config through the response model; it does not walk the tree."""
    tree = {"firewall": {"group": {
        "address-group": {
            "A1": {"address": "10.0.0.1", "include": "A2", "description": "hosts"},
            "A2": {"address": ["10.0.0.2", "10.0.0.3"]},
        },
        "ipv6-network-group": {"N6": {"network": ["2001:db8::/32"], "include": ["N7", "N8"]}},
        "port-group": {"P1": {"port": ["22", "443"]}},
        "interface-group": {"I1": {"interface": "eth1"}},
        "mac-group": {"M1": {"mac-address": "00:11:22:33:44:55"}},
        "domain-group": {"D1": {"address": ["example.com"]}},
        "remote-group": {"R1": {"url": "https://example.com/list.txt", "description": "feed", "interval": "4h"}},
        "dynamic-group": {
            "address-group": {"Y1": {}, "Y2": {"description": "blocked"}},
            "ipv6-address-group": {"Y6": {}},
        },
    }}}
    resp = _config_client(monkeypatch, "2026.09.23-0027-rolling", tree).get(
        "/vyos/firewall/groups/config"
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["address_groups"] == [
        {"name": "A1", "type": "address-group", "description": "hosts",
         "members": ["10.0.0.1"], "included_groups": ["A2"], "interval": None},
        {"name": "A2", "type": "address-group", "description": None,
         "members": ["10.0.0.2", "10.0.0.3"], "included_groups": [], "interval": None},
    ]
    assert body["ipv6_network_groups"][0]["included_groups"] == ["N7", "N8"]
    assert body["port_groups"][0]["members"] == ["22", "443"]
    assert body["interface_groups"][0]["members"] == ["eth1"]
    assert body["mac_groups"][0]["members"] == ["00:11:22:33:44:55"]
    assert body["domain_groups"][0]["members"] == ["example.com"]
    assert body["remote_groups"] == [
        {"name": "R1", "type": "remote-group", "description": "feed",
         "members": ["https://example.com/list.txt"], "included_groups": [], "interval": "4h"},
    ]
    assert [(row["name"], row["type"], row["description"], row["members"]) for row in body["dynamic_address_groups"]] == [
        ("Y1", "dynamic-address-group", None, []),
        ("Y2", "dynamic-address-group", "blocked", []),
    ]
    assert [row["type"] for row in body["dynamic_ipv6_address_groups"]] == ["dynamic-ipv6-address-group"]
    assert body["by_type"]["dynamic-address-group"] == 2
    assert body["total"] == 11
    assert body["by_type"]["address-group"] == 2
    assert body["by_type"]["remote-group"] == 1
    assert body["by_type"]["network-group"] == 0


@pytest.mark.parametrize("url, shown", [
    ("https://user:s3cret@example.com/list.txt", "https://user:***@example.com/list.txt"),
    ("https://user:a@b:c@example.com/list.txt", "https://user:***@example.com/list.txt"),
    ("https://t0ken@example.com", "https://***@example.com"),
    ("HTTP://user:@example.com/x", "HTTP://user:***@example.com/x"),
    # A password may hold `/`, `?` or `#`, so whatever stands before the last `@` is hidden.
    ("https://user:pa/ss@example.com/x", "https://user:***@example.com/x"),
    ("https://user:pa?ss@example.com/x", "https://user:***@example.com/x"),
    ("https://user:pa#ss@example.com/x", "https://user:***@example.com/x"),
    ("https://tok/en@example.com/x", "https://***@example.com/x"),
    ("https://example.com/list.txt?a=1", "https://example.com/list.txt?a=1"),
])
def test_config_masks_the_credentials_of_a_remote_url(monkeypatch, url, shown):
    tree = {"firewall": {"group": {"remote-group": {"R1": {"url": url}}}}}
    resp = _config_client(monkeypatch, "1.5", tree).get("/vyos/firewall/groups/config")
    assert resp.status_code == 200, resp.text
    assert resp.json()["remote_groups"][0]["members"] == [shown]


def test_config_handler_does_not_walk_the_tree():
    from routers.firewall.groups import get_groups_config

    source = inspect.getsource(get_groups_config)
    assert "parse_config" in source
    assert "full_config[" not in source
