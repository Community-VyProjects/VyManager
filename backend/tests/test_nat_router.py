"""NAT routes: batch arg binding, HTTP 400s, failed commits, typed reorder.

The handlers run end to end with a stub service, so the queued paths, the
400 paths, and the event-loop thread are checked.
"""

import inspect
import threading
from types import SimpleNamespace
from typing import Optional

import pytest
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient

from vyos_builders.nat import NATBatchBuilder

ROUTER = "routers.nat.nat"
V1_4 = "1.4.3"
V1_5 = "2026.09.23-0027-rolling"
S = ["nat", "source", "rule"]
D = ["nat", "destination", "rule"]
ST = ["nat", "static", "rule"]
CG = ["nat", "cgnat"]


class Service:
    def __init__(self, version=V1_5, commit=None, config=None):
        self.version = version
        self.commit = commit if commit is not None else {"status": 200, "error": None}
        self.config = config or {}
        self.executed = []
        self.device_threads = []

    def get_version(self):
        return self.version

    def get_full_config(self, refresh=False):
        self.device_threads.append(threading.current_thread())
        return self.config

    def execute_batch(self, batch):
        self.device_threads.append(threading.current_thread())
        if batch.is_empty():
            raise ValueError("Cannot execute empty batch")
        self.executed.append(batch.get_operations())
        return SimpleNamespace(status=self.commit["status"], result="", error=self.commit["error"])


def _app(monkeypatch, service, calls=None):
    calls = calls if calls is not None else []

    async def read(_request, feature):
        calls.append(("read", feature))

    async def write(_request, feature):
        calls.append(("write", feature))

    monkeypatch.setattr(f"{ROUTER}.require_read_permission", read)
    monkeypatch.setattr(f"{ROUTER}.require_write_permission", write)
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", lambda _req: service)

    from routers.nat.nat import router

    loop_threads = set()
    app = FastAPI()

    @app.middleware("http")
    async def record_loop_thread(request: Request, call_next):
        loop_threads.add(threading.current_thread())
        return await call_next(request)

    app.include_router(router)
    return TestClient(app), loop_threads


@pytest.fixture
def commit():
    return {"status": 200, "error": None}


@pytest.fixture
def service(commit):
    return Service(commit=commit)


@pytest.fixture
def client(monkeypatch, service):
    test_client, _ = _app(monkeypatch, service)
    return test_client


def _post(
    test_client: TestClient,
    operations: list,
    nat_type: str = "source",
    rule_number: Optional[int] = 100,
    item_name: Optional[str] = None,
):
    body = {"nat_type": nat_type, "operations": operations}
    if rule_number is not None:
        body["rule_number"] = rule_number
    if item_name is not None:
        body["item_name"] = item_name
    return test_client.post("/vyos/nat/batch", json=body)


# ==================== Batch ====================

def test_batch_binds_rule_number_and_splits_pipe_values(client, service):
    resp = _post(client, [
        {"op": "set_source_rule"},
        {"op": "set_source_rule_outbound_interface_name", "value": "eth0"},
        {"op": "set_source_rule_source_group", "value": "address-group|T-LAN|with|pipes"},
        {"op": "set_source_rule_destination_group", "value": "network-group|T-NET"},
        {"op": "set_source_rule_load_balance_backend", "value": "192.0.2.10"},
        {"op": "set_source_rule_load_balance_backend_weight", "value": "192.0.2.10|60"},
        {"op": "delete_source_rule_destination_group", "value": "port-group"},
        {"op": "delete_source_rule_load_balance_hash_value", "value": "random"},
    ])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": True, "data": {"message": "NAT source configuration updated"}, "error": None}
    r = S + ["100"]
    assert service.executed == [[
        {"op": "set", "path": r},
        {"op": "set", "path": r + ["outbound-interface", "name", "eth0"]},
        {"op": "set", "path": r + ["source", "group", "address-group", "T-LAN|with|pipes"]},
        {"op": "set", "path": r + ["destination", "group", "network-group", "T-NET"]},
        {"op": "set", "path": r + ["load-balance", "backend", "192.0.2.10"]},
        {"op": "set", "path": r + ["load-balance", "backend", "192.0.2.10", "weight", "60"]},
        {"op": "delete", "path": r + ["destination", "group", "port-group"]},
        {"op": "delete", "path": r + ["load-balance", "hash", "random"]},
    ]]


def test_batch_destination_weight_and_static_ops(monkeypatch):
    service = Service()
    test_client, _ = _app(monkeypatch, service)
    assert _post(test_client, [
        {"op": "set_destination_rule_load_balance_backend_weight", "value": "10.0.0.1|40"},
        {"op": "set_destination_rule_source_group", "value": "mac-group|T-MAC"},
    ], nat_type="destination", rule_number=7).status_code == 200
    assert _post(test_client, [
        {"op": "set_static_rule_inbound_interface", "value": "eth1"},
    ], nat_type="static", rule_number=5).status_code == 200
    assert service.executed == [
        [
            {"op": "set", "path": D + ["7", "load-balance", "backend", "10.0.0.1", "weight", "40"]},
            {"op": "set", "path": D + ["7", "source", "group", "mac-group", "T-MAC"]},
        ],
        [{"op": "set", "path": ST + ["5", "inbound-interface", "eth1"]}],
    ]


def test_batch_cgnat_pool_ops_bind_item_name(client, service):
    resp = _post(client, [
        {"op": "set_cgnat_pool_external", "value": None},
        {"op": "set_cgnat_pool_external_range", "value": "203.0.113.0/30"},
        {"op": "set_cgnat_pool_external_range_seq", "value": "203.0.113.0/30|1"},
    ], nat_type="cgnat", rule_number=None, item_name="EXT")
    assert resp.status_code == 200, resp.text
    pool = CG + ["pool", "external", "EXT"]
    assert service.executed == [[
        {"op": "set", "path": pool},
        {"op": "set", "path": pool + ["range", "203.0.113.0/30"]},
        {"op": "set", "path": pool + ["range", "203.0.113.0/30", "seq", "1"]},
    ]]


def test_batch_cgnat_rule_ops_bind_rule_number(client, service):
    resp = _post(client, [
        {"op": "set_cgnat_rule"},
        {"op": "set_cgnat_rule_source_pool", "value": "INT"},
    ], nat_type="cgnat", rule_number=10)
    assert resp.status_code == 200, resp.text
    assert service.executed == [[
        {"op": "set", "path": CG + ["rule", "10"]},
        {"op": "set", "path": CG + ["rule", "10", "source", "pool", "INT"]},
    ]]


@pytest.mark.parametrize("op, path", [
    ("set_cgnat_log_allocation", CG + ["log-allocation"]),
    ("delete_cgnat_log_allocation", CG + ["log-allocation"]),
    ("delete_cgnat", CG),
])
def test_batch_zero_arg_cgnat_op_runs_without_id(client, service, op, path):
    resp = _post(client, [{"op": op}], nat_type="cgnat", rule_number=None)
    assert resp.status_code == 200, resp.text
    assert service.executed == [[{"op": "set" if op.startswith("set_") else "delete", "path": path}]]


@pytest.mark.parametrize("op", ["set_cgnat_log_allocation", "delete_cgnat"])
def test_batch_zero_arg_cgnat_op_rejects_a_value(client, service, op):
    resp = _post(client, [{"op": op, "value": "x"}], nat_type="cgnat", rule_number=None)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} takes no value"
    assert service.device_threads == []


@pytest.mark.parametrize("operation", [
    {"op": "set_source_rule_description"},
    {"op": "set_source_rule_description", "value": ""},
    {"op": "set_source_rule_description", "value": "  "},
    {"op": "set_source_rule_destination_group"},
    {"op": "set_source_rule_load_balance_backend_weight", "value": ""},
])
def test_batch_missing_value_is_400(client, service, operation):
    resp = _post(client, [operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {operation['op']} requires a value"
    assert service.device_threads == []


@pytest.mark.parametrize("op, value", [
    ("set_source_rule_destination_group", "address-group"),
    ("set_source_rule_destination_group", "address-group|"),
    ("set_source_rule_destination_group", "|T-A"),
    ("set_source_rule_load_balance_backend_weight", "192.0.2.10"),
    ("set_source_rule_load_balance_backend_weight", "192.0.2.10| "),
])
def test_batch_short_multi_arg_value_is_400(client, service, op, value):
    resp = _post(client, [{"op": op, "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} requires 2 values"
    assert service.device_threads == []


def test_batch_short_cgnat_range_seq_is_400(client, service):
    resp = _post(client, [{"op": "set_cgnat_pool_external_range_seq", "value": "203.0.113.0/30"}],
                 nat_type="cgnat", rule_number=None, item_name="EXT")
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Operation set_cgnat_pool_external_range_seq requires 2 values"


@pytest.mark.parametrize("operation", [
    {"op": "delete_source_rule", "value": "description"},
    {"op": "set_source_rule_disable", "value": "x"},
])
def test_batch_rule_only_op_with_a_value_is_400(client, service, operation):
    resp = _post(client, [{"op": "set_source_rule"}, operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {operation['op']} takes no value"
    assert service.device_threads == []


@pytest.mark.parametrize("nat_type, op, body", [
    ("source", "set_source_rule", {"rule_number": None}),
    ("cgnat", "set_cgnat_rule", {"rule_number": None}),
    ("cgnat", "set_cgnat_pool_internal", {"rule_number": None}),
    ("cgnat", "set_cgnat_pool_internal", {"rule_number": None, "item_name": "  "}),
])
def test_batch_missing_id_is_400(client, service, nat_type, op, body):
    resp = _post(client, [{"op": op}], nat_type=nat_type, **body)
    assert resp.status_code == 400, resp.text
    needed = "item_name" if "pool" in op else "rule_number"
    assert resp.json()["detail"] == f"Operation {op} requires {needed}"
    assert service.device_threads == []


GROUP_TYPE = "nat group type must be one of: address-group, domain-group, mac-group, network-group, port-group"


@pytest.mark.parametrize("op, value", [
    ("set_source_rule_source_group", "interface-group|G1"),
    ("set_destination_rule_destination_group", "ipv6-network-group|G1"),
    ("delete_source_rule_destination_group", "address-group extra"),
    ("delete_destination_rule_source_group", "nope"),
])
def test_batch_unknown_group_type_is_400(client, service, op, value):
    nat_type = op.split("_")[1]
    resp = _post(client, [{"op": op, "value": value}], nat_type=nat_type)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == GROUP_TYPE
    assert service.device_threads == []


@pytest.mark.parametrize("op", ["delete_cgnat", "set_cgnat_log_allocation", "delete_cgnat_log_allocation"])
@pytest.mark.parametrize("ids, extra", [
    ({"rule_number": 10}, "rule_number"),
    ({"rule_number": None, "item_name": "EXT"}, "item_name"),
    ({"rule_number": 10, "item_name": "EXT"}, "rule_number"),
])
def test_batch_global_cgnat_op_with_an_id_is_400(client, service, op, ids, extra):
    resp = _post(client, [{"op": op}], nat_type="cgnat", **ids)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} takes no {extra}"
    assert service.device_threads == []


@pytest.mark.parametrize("nat_type, op", [
    ("source", "set_source_rule"),
    ("static", "delete_static_rule"),
    ("cgnat", "set_cgnat_rule"),
    ("cgnat", "set_cgnat_rule_source_pool"),
])
def test_batch_rule_op_with_item_name_is_400(client, service, nat_type, op):
    value = "INT" if op.endswith("pool") else None
    resp = _post(client, [{"op": op, "value": value}], nat_type=nat_type, rule_number=10, item_name="EXT")
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} takes no item_name"
    assert service.device_threads == []


@pytest.mark.parametrize("op, value", [
    ("set_cgnat_pool_external", None),
    ("set_cgnat_pool_internal_range", "100.64.0.0/24"),
])
def test_batch_pool_op_with_rule_number_is_400(client, service, op, value):
    resp = _post(client, [{"op": op, "value": value}], nat_type="cgnat", rule_number=10, item_name="EXT")
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} takes no rule_number"
    assert service.device_threads == []


def test_batch_pool_op_gets_the_stripped_item_name(client, service):
    resp = _post(client, [{"op": "set_cgnat_pool_external"}], nat_type="cgnat", rule_number=None, item_name="  EXT ")
    assert resp.status_code == 200, resp.text
    assert service.executed == [[{"op": "set", "path": CG + ["pool", "external", "EXT"]}]]


def test_batch_blank_item_name_on_a_rule_op_counts_as_absent(client, service):
    resp = _post(client, [{"op": "delete_source_rule"}], item_name="  ")
    assert resp.status_code == 200, resp.text
    assert service.executed == [[{"op": "delete", "path": S + ["100"]}]]


@pytest.mark.parametrize("body", [
    {"rule_number": 1, "nat_type": "source", "operations": [{"op": "delete_source_rule"}], "rule": 2},
    {"rule_number": 1, "nat_type": "source", "operations": [{"op": "delete_source_rule", "values": "x"}]},
])
def test_batch_unknown_fields_are_422(client, service, body):
    resp = client.post("/vyos/nat/batch", json=body)
    assert resp.status_code == 422, resp.text
    assert resp.json()["detail"][0]["type"] == "extra_forbidden"
    assert service.device_threads == []


def test_batch_unknown_op_is_400(client, service):
    resp = _post(client, [{"op": "set_source_rule_nope", "value": "x"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Unknown operation: set_source_rule_nope"
    assert service.device_threads == []


@pytest.mark.parametrize("nat_type, op", [
    ("source", "set_destination_rule"),
    ("destination", "delete_source_rule_log"),
    ("static", "set_source_rule"),
    ("source", "set_static_rule"),
    ("cgnat", "set_source_rule"),
    ("source", "set_cgnat_log_allocation"),
    ("source", "get_capabilities"),
    ("source", "add_set"),
    ("source", "_mapper"),
])
def test_batch_op_of_another_nat_type_is_400(client, service, nat_type, op):
    resp = _post(client, [{"op": op}], nat_type=nat_type)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} is not a {nat_type} NAT operation"
    assert service.device_threads == []


@pytest.mark.parametrize("body", [
    {"rule_number": 100, "nat_type": "nat66", "operations": []},
    {"rule_number": 0, "nat_type": "source", "operations": []},
    {"rule_number": 1000000, "nat_type": "source", "operations": []},
])
def test_batch_bad_nat_type_or_number_is_422(client, service, body):
    resp = client.post("/vyos/nat/batch", json=body)
    assert resp.status_code == 422, resp.text
    assert service.device_threads == []


def test_batch_empty_operations_skips_the_device(client, service):
    """As the NAT64 and NAT66 routers answer an empty batch (the client never posts one)."""
    resp = _post(client, [])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": True, "data": {"message": "No operations to execute"}, "error": None}
    assert service.device_threads == []


@pytest.mark.parametrize("nat_type, operation", [
    ("source", {"op": "set_source_rule_source_fqdn", "value": "example.com"}),
    ("destination", {"op": "delete_destination_rule_destination_fqdn"}),
    ("cgnat", {"op": "set_cgnat_log_allocation"}),
])
def test_batch_1_5_only_op_on_1_4_is_400_without_commit(monkeypatch, nat_type, operation):
    service = Service(version=V1_4)
    test_client, _ = _app(monkeypatch, service)
    rule_number = None if operation["op"] == "set_cgnat_log_allocation" else 10
    resp = _post(test_client, [operation], nat_type=nat_type, rule_number=rule_number)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"].endswith("is not supported on this device")
    assert service.device_threads == []


def test_batch_value_error_from_execute_batch_is_500(monkeypatch):
    class Failing(Service):
        def execute_batch(self, batch):
            raise ValueError("internal detail")

    test_client, _ = _app(monkeypatch, Failing())
    resp = _post(test_client, [{"op": "delete_source_rule"}])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"


def test_batch_type_error_from_builder_is_500_without_echo(monkeypatch):
    def broken(self, rule_number):
        raise TypeError("secret internals")

    monkeypatch.setattr(NATBatchBuilder, "delete_source_rule", broken)
    test_client, _ = _app(monkeypatch, Service())
    resp = _post(test_client, [{"op": "delete_source_rule"}])
    assert resp.status_code == 500, resp.text
    assert "secret" not in resp.text


def test_batch_failed_commit_returns_no_data(client, commit):
    commit.update(status=400, error="commit failed")
    resp = _post(client, [{"op": "delete_source_rule"}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": False, "data": None, "error": "commit failed"}


def test_builder_ops_with_three_or_more_parameters():
    """Every 3-parameter op takes ``a|b`` in value; none takes more."""
    builder = NATBatchBuilder(version=V1_5)
    wide = sorted(
        name for name, method in inspect.getmembers(builder, inspect.ismethod)
        if name.startswith(("set_", "delete_")) and len(inspect.signature(method).parameters) >= 3
    )
    assert wide == [
        "set_cgnat_pool_external_range_seq",
        "set_destination_rule_destination_group",
        "set_destination_rule_load_balance_backend_weight",
        "set_destination_rule_source_group",
        "set_source_rule_destination_group",
        "set_source_rule_load_balance_backend_weight",
        "set_source_rule_source_group",
    ]
    for name in wide:
        assert len(inspect.signature(getattr(builder, name)).parameters) == 3, name


# ==================== Reorder ====================

SOURCE_RULE = {
    "description": "lan out",
    "source": {"address": "!192.168.1.0/24", "port": "1024-65535",
               "group": {"address-group": "T-LAN", "port-group": "T-PORTS"}},
    "destination": {"fqdn": "example.com", "port": "25", "group": {"network-group": "T-NET"}},
    "outbound-interface": {"name": "eth0"},
    "protocol": "tcp",
    "packet-type": "host",
    "translation": {"address": "203.0.113.1", "port": "2000",
                    "options": {"address-mapping": "persistent", "port-mapping": "random"}},
    "load-balance": {"hash": ["source-address", "destination-port"],
                     "backend": {"203.0.113.2": {"weight": "60"}, "203.0.113.3": {}}},
    "disable": {},
    "exclude": {},
    "log": {},
}


def _reorder(test_client, rules, nat_type="source"):
    return test_client.post("/vyos/nat/reorder", json={"nat_type": nat_type, "rules": rules})


def _stored(nat_type, rules):
    return Service(config={"nat": {nat_type: {"rule": rules}}})


def test_reorder_source_recreates_every_leaf(monkeypatch):
    service = _stored("source", {"105": {}, "110": SOURCE_RULE})
    test_client, _ = _app(monkeypatch, service)
    resp = _reorder(test_client, [{"old_number": 105, "new_number": None}, {"old_number": 110, "new_number": 101}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": True, "data": {"message": "Reordered 2 source NAT rules"}, "error": None}
    r = S + ["101"]
    assert service.executed == [[
        {"op": "delete", "path": S + ["105"]},
        {"op": "delete", "path": S + ["110"]},
        {"op": "set", "path": r},
        {"op": "set", "path": r + ["description", "lan out"]},
        {"op": "set", "path": r + ["source", "address", "!192.168.1.0/24"]},
        {"op": "set", "path": r + ["source", "port", "1024-65535"]},
        {"op": "set", "path": r + ["source", "group", "address-group", "T-LAN"]},
        {"op": "set", "path": r + ["source", "group", "port-group", "T-PORTS"]},
        {"op": "set", "path": r + ["destination", "fqdn", "example.com"]},
        {"op": "set", "path": r + ["destination", "port", "25"]},
        {"op": "set", "path": r + ["destination", "group", "network-group", "T-NET"]},
        {"op": "set", "path": r + ["outbound-interface", "name", "eth0"]},
        {"op": "set", "path": r + ["protocol", "tcp"]},
        {"op": "set", "path": r + ["packet-type", "host"]},
        {"op": "set", "path": r + ["translation", "address", "203.0.113.1"]},
        {"op": "set", "path": r + ["translation", "port", "2000"]},
        {"op": "set", "path": r + ["translation", "options", "address-mapping", "persistent"]},
        {"op": "set", "path": r + ["translation", "options", "port-mapping", "random"]},
        {"op": "set", "path": r + ["load-balance", "hash", "source-address"]},
        {"op": "set", "path": r + ["load-balance", "hash", "destination-port"]},
        {"op": "set", "path": r + ["load-balance", "backend", "203.0.113.2", "weight", "60"]},
        {"op": "set", "path": r + ["load-balance", "backend", "203.0.113.3"]},
        {"op": "set", "path": r + ["disable"]},
        {"op": "set", "path": r + ["exclude"]},
        {"op": "set", "path": r + ["log"]},
    ]]


@pytest.mark.parametrize("nat_type, base, rule, leaves", [
    ("destination", D, {"inbound-interface": {"group": "T-WAN"}, "translation": {"redirect": {}}},
     [["inbound-interface", "group", "T-WAN"], ["translation", "redirect"]]),
    ("static", ST, {"destination": {"address": "203.0.113.50"}, "inbound-interface": "eth1", "log": {}},
     [["destination", "address", "203.0.113.50"], ["inbound-interface", "eth1"], ["log"]]),
    ("cgnat", CG + ["rule"], {"source": {"pool": "INT"}, "translation": {"pool": "EXT"}},
     [["source", "pool", "INT"], ["translation", "pool", "EXT"]]),
])
def test_reorder_moves_a_rule_of_each_type(monkeypatch, nat_type, base, rule, leaves):
    service = _stored(nat_type, {"7": rule})
    test_client, _ = _app(monkeypatch, service)
    resp = _reorder(test_client, [{"old_number": 7, "new_number": 20}], nat_type=nat_type)
    assert resp.status_code == 200, resp.text
    assert service.executed == [[
        {"op": "delete", "path": base + ["7"]},
        {"op": "set", "path": base + ["20"]},
        *({"op": "set", "path": base + ["20"] + leaf} for leaf in leaves),
    ]]


def test_batch_redirect_node_ops(client, service):
    """The redirect node is set and deleted by rule number alone; its port delete keeps the node."""
    resp = client.post("/vyos/nat/batch", json={"nat_type": "destination", "rule_number": 10, "operations": [
        {"op": "set_destination_rule_translation_redirect"},
        {"op": "delete_destination_rule_translation_redirect_port"},
        {"op": "delete_destination_rule_translation_redirect"},
    ]})
    assert resp.status_code == 200, resp.text
    r = D + ["10", "translation", "redirect"]
    assert service.executed == [[
        {"op": "set", "path": r},
        {"op": "delete", "path": r + ["port"]},
        {"op": "delete", "path": r},
    ]]


@pytest.mark.parametrize("body", [
    {"nat_type": "nat66", "rules": [{"old_number": 1, "new_number": None}]},
    {"rules": [{"old_number": 1, "new_number": None}]},
    {"nat_type": "source", "rules": [{"old_number": 1, "new_number": None}], "extra": True},
])
def test_reorder_rejects_a_bad_envelope(client, service, body):
    resp = client.post("/vyos/nat/reorder", json=body)
    assert resp.status_code == 422, resp.text
    assert service.device_threads == []


def test_reorder_of_cgnat_on_1_4_is_400(monkeypatch):
    service = Service(version=V1_4)
    test_client, _ = _app(monkeypatch, service)
    resp = _reorder(test_client, [{"old_number": 1, "new_number": None}], nat_type="cgnat")
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"].endswith("is not supported on this device")
    assert service.executed == []


def test_reorder_failed_commit_returns_no_data(monkeypatch):
    service = Service(config={"nat": {"source": {"rule": {"1": {}}}}}, commit={"status": 400, "error": "commit failed"})
    test_client, _ = _app(monkeypatch, service)
    resp = _reorder(test_client, [{"old_number": 1, "new_number": None}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": False, "data": None, "error": "commit failed"}


# ==================== Config / shared ====================

def test_config_route_returns_the_mapper_parse(monkeypatch):
    service = Service(config={"nat": {"source": {"rule": {"10": {
        "outbound-interface": {"group": "T-WAN"},
        "load-balance": {"hash": ["source-address", "destination-address"]},
    }}}}})
    test_client, _ = _app(monkeypatch, service)
    resp = test_client.get("/vyos/nat/config")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["total"] == 1
    rule = body["source_rules"][0]
    assert rule["outbound_interface"] == {"group": "T-WAN"}
    assert rule["load_balance"] == {"hash": ["source-address", "destination-address"], "backends": []}


def test_config_route_unconfigured_keeps_the_same_shape(monkeypatch):
    test_client, _ = _app(monkeypatch, Service(config={}))
    assert test_client.get("/vyos/nat/config").json() == {
        "source_rules": [],
        "destination_rules": [],
        "static_rules": [],
        "cgnat": None,
        "total": 0,
        "by_type": {"source": 0, "destination": 0, "static": 0, "cgnat": 0},
    }


def test_device_calls_run_off_the_event_loop(monkeypatch):
    service = Service(config={"nat": {"source": {"rule": {"1": {}}}}})
    calls = []
    test_client, loop_threads = _app(monkeypatch, service, calls)
    assert test_client.get("/vyos/nat/capabilities").status_code == 200
    assert test_client.get("/vyos/nat/config").status_code == 200
    assert _post(test_client, [{"op": "delete_source_rule"}]).status_code == 200
    assert _reorder(test_client, [{"old_number": 1, "new_number": None}]).status_code == 200
    assert len(service.device_threads) == 4
    assert loop_threads
    assert not set(service.device_threads) & loop_threads
    from rbac_permissions import FeatureGroup

    assert calls == [
        ("read", FeatureGroup.NAT),
        ("read", FeatureGroup.NAT),
        ("write", FeatureGroup.NAT),
        ("write", FeatureGroup.NAT),
    ]


@pytest.mark.parametrize("method, path", [
    ("get", "/vyos/nat/capabilities"),
    ("get", "/vyos/nat/config"),
    ("post", "/vyos/nat/batch"),
    ("post", "/vyos/nat/reorder"),
])
def test_session_http_exception_is_not_swallowed(monkeypatch, method, path):
    def boom(_req):
        raise HTTPException(status_code=400, detail="no active session")

    test_client, _ = _app(monkeypatch, Service())
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", boom)
    if path.endswith("/batch"):
        resp = _post(test_client, [{"op": "delete_source_rule"}])
    elif path.endswith("/reorder"):
        resp = _reorder(test_client, [{"old_number": 1, "new_number": None}])
    else:
        resp = test_client.get(path)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "no active session"
