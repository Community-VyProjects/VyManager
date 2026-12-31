"""POST /vyos/system/conntrack/reorder: renumber from the raw subtree in one commit (round 1, B11)."""

import copy
from typing import Any, Dict

import pytest

from tests.system_router_client import SystemService, system_client

# Rules with children the config parse ignores (groups, tcp flags, interface names).
IGNORE_V4: Dict[str, Any] = {
    "10": {
        "description": "ssh",
        "protocol": "tcp",
        "destination": {"port": "22", "group": {"port-group": "MGMT"}},
        "tcp": {"flags": {"syn": {}, "not": {"ack": {}}}},
    },
    "20": {"description": "dns", "source": {"group": {"address-group": ["LAN", "DMZ"]}}},
    "30": {"inbound-interface": {"name": "eth0"}},
}
CUSTOM_V6: Dict[str, Any] = {
    "5": {"protocol": {"tcp": {"established": "600", "close": "10"}}},
    "50": {},
}
TREE = {
    "system": {
        "conntrack": {
            "ignore": {"ipv4": {"rule": IGNORE_V4}},
            "timeout": {"custom": {"ipv6": {"rule": CUSTOM_V6}}},
        }
    }
}
IGNORE = ["system", "conntrack", "ignore", "ipv4", "rule"]
CUSTOM = ["system", "conntrack", "timeout", "custom", "ipv6", "rule"]


class ReorderService(SystemService):
    def __init__(self, version="1.5", status=200, error=None):
        super().__init__(version=version, status=status, error=error, config=copy.deepcopy(TREE))
        self.reads = []

    def get_full_config(self, refresh=False):
        self.reads.append(refresh)
        return self.config


def _reorder(client, table, family, order):
    return client.post("/vyos/system/conntrack/reorder", json={"table": table, "family": family, "order": order})


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_rules_are_recreated_from_the_raw_subtree_in_one_commit(monkeypatch, version):
    service = ReorderService(version)
    response = _reorder(system_client(monkeypatch, service), "ignore", "ipv4", [30, 10, 20])
    assert response.status_code == 200, response.text
    assert response.json() == {"success": True, "data": {"message": "Conntrack rules reordered"}, "error": None}
    assert service.reads == [True]
    assert service.batches == [
        [
            {"op": "delete", "path": IGNORE + ["30"]},
            {"op": "delete", "path": IGNORE + ["10"]},
            {"op": "delete", "path": IGNORE + ["20"]},
            {"op": "set", "path": IGNORE + ["10"]},
            {"op": "set", "path": IGNORE + ["10", "inbound-interface", "name", "eth0"]},
            {"op": "set", "path": IGNORE + ["20"]},
            {"op": "set", "path": IGNORE + ["20", "description", "ssh"]},
            {"op": "set", "path": IGNORE + ["20", "protocol", "tcp"]},
            {"op": "set", "path": IGNORE + ["20", "destination", "port", "22"]},
            {"op": "set", "path": IGNORE + ["20", "destination", "group", "port-group", "MGMT"]},
            {"op": "set", "path": IGNORE + ["20", "tcp", "flags", "syn"]},
            {"op": "set", "path": IGNORE + ["20", "tcp", "flags", "not", "ack"]},
            {"op": "set", "path": IGNORE + ["30"]},
            {"op": "set", "path": IGNORE + ["30", "description", "dns"]},
            {"op": "set", "path": IGNORE + ["30", "source", "group", "address-group", "LAN"]},
            {"op": "set", "path": IGNORE + ["30", "source", "group", "address-group", "DMZ"]},
        ]
    ]


def test_custom_timeout_rules_keep_the_numbering_scheme(monkeypatch):
    service = ReorderService()
    response = _reorder(system_client(monkeypatch, service), "timeout", "ipv6", [50, 5])
    assert response.status_code == 200, response.text
    assert service.batches == [
        [
            {"op": "delete", "path": CUSTOM + ["50"]},
            {"op": "delete", "path": CUSTOM + ["5"]},
            {"op": "set", "path": CUSTOM + ["5"]},
            {"op": "set", "path": CUSTOM + ["50"]},
            {"op": "set", "path": CUSTOM + ["50", "protocol", "tcp", "established", "600"]},
            {"op": "set", "path": CUSTOM + ["50", "protocol", "tcp", "close", "10"]},
        ]
    ]


def test_a_zero_padded_rule_is_deleted_and_recreated_under_its_stored_number(monkeypatch):
    service = ReorderService()
    service.config["system"]["conntrack"]["ignore"]["ipv6"] = {"rule": {"010": {"description": "ten"}, "20": {}}}
    response = _reorder(system_client(monkeypatch, service), "ignore", "ipv6", ["20", "010"])
    assert response.status_code == 200, response.text
    root = ["system", "conntrack", "ignore", "ipv6", "rule"]
    assert service.batches == [
        [
            {"op": "delete", "path": root + ["20"]},
            {"op": "delete", "path": root + ["010"]},
            {"op": "set", "path": root + ["010"]},
            {"op": "set", "path": root + ["20"]},
            {"op": "set", "path": root + ["20", "description", "ten"]},
        ]
    ]


def test_an_unchanged_order_commits_nothing(monkeypatch):
    service = ReorderService()
    response = _reorder(system_client(monkeypatch, service), "ignore", "ipv4", [10, 20, 30])
    assert response.status_code == 200, response.text
    assert response.json() == {"success": True, "data": {"message": "Rule order unchanged"}, "error": None}
    assert service.batches == []


@pytest.mark.parametrize(
    "table, family, order",
    [
        ("ignore", "ipv4", [10, 20]),
        ("ignore", "ipv4", [10, 20, 30, 40]),
        ("ignore", "ipv4", ["010", "20", "30"]),
        ("ignore", "ipv6", [10]),
        ("timeout", "ipv4", [1]),
    ],
)
def test_an_order_that_is_not_the_configured_numbers_is_a_400(monkeypatch, table, family, order):
    service = ReorderService()
    response = _reorder(system_client(monkeypatch, service), table, family, order)
    assert response.status_code == 400
    assert response.json()["detail"] == "The new order must list every configured rule number exactly once"
    assert service.batches == []


@pytest.mark.parametrize("body", [{"table": "custom", "family": "ipv4", "order": [10]}, {"table": "ignore", "family": "ip", "order": [10]}, {"table": "ignore", "family": "ipv4", "order": [10, 10, 20]}])
def test_an_unknown_table_or_family_or_a_repeated_number_is_a_422(monkeypatch, body):
    service = ReorderService()
    response = system_client(monkeypatch, service).post("/vyos/system/conntrack/reorder", json=body)
    assert response.status_code == 422
    assert service.reads == []


def test_a_refused_commit_answers_no_data(monkeypatch):
    service = ReorderService(status=400, error="Commit failed")
    response = _reorder(system_client(monkeypatch, service), "ignore", "ipv4", [20, 10, 30])
    assert response.status_code == 200
    assert response.json() == {"success": False, "data": None, "error": "Commit failed"}


def test_a_pending_commit_confirm_409_passes_through(monkeypatch):
    from fastapi import HTTPException

    class Pending(ReorderService):
        def execute_batch(self, batch):
            raise HTTPException(status_code=409, detail="A commit-confirm is pending on this router.")

    response = _reorder(system_client(monkeypatch, Pending()), "ignore", "ipv4", [20, 10, 30])
    assert response.status_code == 409
    assert response.json()["detail"] == "A commit-confirm is pending on this router."


def test_the_route_needs_system_write(monkeypatch):
    from fastapi import HTTPException

    async def deny(*_args, **_kwargs):
        raise HTTPException(status_code=403, detail="Forbidden")

    service = ReorderService()
    response = _reorder(system_client(monkeypatch, service, write=deny), "ignore", "ipv4", [20, 10, 30])
    assert response.status_code == 403
    assert service.reads == [] and service.batches == []
