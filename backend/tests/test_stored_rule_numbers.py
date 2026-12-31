"""Every router with numbered rules names a rule by the text the router stores.

Both labs keep ``rule 010`` as written, beside a ``rule 10``, and answer
``delete ... rule 10`` with "Nothing to delete" when only ``010`` is there. So
the number has to reach the client, an edit, a delete and a reorder unchanged.
"""

import copy
import importlib
from dataclasses import dataclass, field
from types import SimpleNamespace
from typing import Any, Dict, List, Tuple

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from tests.backend_routes import backend_routes


@dataclass
class Feature:
    module: str
    url: str
    #: The ``rule`` node, in the config and in every op.
    rules: List[str]
    #: Where GET /config lists the rules, and the key of the number.
    shown: List[Any]
    #: POST /batch without the number and the op, and an op that deletes the rule.
    batch: Dict[str, Any]
    delete_op: str
    #: POST /reorder without the rules, and the field that lists them; "moves" and "data" for old/new pairs.
    reorder: Dict[str, Any] = field(default_factory=dict)
    order: str = "rule_numbers"
    number: str = "rule_number"
    router: str = "router"


LIST = {"list_type": "ipv4", "name": "7"}
FEATURES: Dict[str, Feature] = {
    "route": Feature(
        "routers.route.route", "/vyos/route", ["policy", "route", "P", "rule"], ["ipv4_policies", 0, "rules"],
        {"policy_type": "route", "name": "P"}, "delete_rule", {"policy_type": "route", "policy_name": "P"},
    ),
    "route-map": Feature(
        "routers.route_map.route_map", "/vyos/route-map", ["policy", "route-map", "P", "rule"], ["route_maps", 0, "rules"],
        {"name": "P"}, "delete_rule", {"name": "P"},
    ),
    "access-list": Feature(
        "routers.access_list.access_list", "/vyos/access-list", ["policy", "access-list", "7", "rule"],
        ["ipv4_lists", 0, "rules"], LIST, "delete_rule", LIST,
    ),
    "prefix-list": Feature(
        "routers.prefix_list.prefix_list", "/vyos/prefix-list", ["policy", "prefix-list", "7", "rule"],
        ["ipv4_lists", 0, "rules"], LIST, "delete_rule", LIST,
    ),
    "policy list": Feature(
        "routers.policy_list.policy_list", "/vyos/as-path-list", ["policy", "as-path-list", "P", "rule"],
        ["as_path_lists", 0, "rules"], {"name": "P"}, "delete_rule", {"name": "P"}, router="as-path-list",
    ),
    "local route": Feature(
        "routers.local_route.local_route", "/vyos/local-route", ["policy", "local-route", "rule"], ["ipv4_rules"],
        {"rule_type": "ipv4"}, "delete_local_route_rule", {"rule_type": "ipv4"},
    ),
    "firewall family": Feature(
        "routers.firewall.family", "/vyos/firewall/ipv4", ["firewall", "ipv4", "name", "P", "rule"],
        ["custom_chains", 0, "rules"], {"chain": "P", "is_custom_chain": True}, "delete_custom_chain_rule",
        {"chain": "P", "is_custom_chain": True}, order="moves", router="ipv4",
    ),
    "firewall bridge": Feature(
        "routers.firewall.bridge", "/vyos/firewall/bridge", ["firewall", "bridge", "name", "P", "rule"],
        ["custom_chains", 0, "rules"], {"chain": "P"}, "delete_rule", {"chain": "P"}, order="data",
    ),
    "nat": Feature(
        "routers.nat.nat", "/vyos/nat", ["nat", "source", "rule"], ["source_rules"],
        {"nat_type": "source"}, "delete_source_rule", {"nat_type": "source"}, order="data",
    ),
    "nat64": Feature(
        "routers.nat64.nat64", "/vyos/nat64", ["nat64", "source", "rule"], ["source_rules"],
        {}, "delete_source_rule", {}, order="data",
    ),
    "nat66": Feature(
        "routers.nat66.nat66", "/vyos/nat66", ["nat66", "source", "rule"], ["source_rules"],
        {"rule_type": "source"}, "delete_source_rule", {"rule_type": "source"}, order="data",
    ),
    "conntrack ignore": Feature(
        "routers.system.system", "/vyos/system", ["system", "conntrack", "ignore", "ipv4", "rule"], ["conntrack_ignore"],
        {}, "delete_conntrack_ignore_rule", {"table": "ignore", "family": "ipv4"}, order="order", number="rule_id",
    ),
    "conntrack timeout": Feature(
        "routers.system.system", "/vyos/system", ["system", "conntrack", "timeout", "custom", "ipv4", "rule"],
        ["conntrack_timeout_custom"], {}, "delete_conntrack_timeout_custom_rule", {"table": "timeout", "family": "ipv4"},
        order="order", number="rule_id",
    ),
}


def _client(monkeypatch, feature: Feature, numbers: List[str]) -> Tuple[TestClient, List[Any]]:
    config: Dict[str, Any] = {}
    node = config
    for name in feature.rules:
        node = node.setdefault(name, {})
    node.update({number: {} for number in numbers})
    executed: List[Any] = []

    async def allow(*_args, **_kwargs):
        return None

    def execute_batch(batch):
        executed.append([(op["op"], op["path"]) for op in batch.get_operations()])
        return SimpleNamespace(status=200, result="", error=None)

    service = SimpleNamespace(
        get_version=lambda: "1.5",
        get_full_config=lambda refresh=False: copy.deepcopy(config),
        execute_batch=execute_batch,
        config=SimpleNamespace(hostname="192.0.2.1"),
    )
    module = importlib.import_module(feature.module)
    monkeypatch.setattr(module, "require_read_permission", allow)
    monkeypatch.setattr(module, "require_write_permission", allow)
    monkeypatch.setattr(module, "get_session_vyos_service", lambda _request: service)
    app = FastAPI()
    app.include_router(module.router if feature.router == "router" else module.build_router(feature.router))
    return TestClient(app), executed


def _delete_request(feature: Feature, number: Any) -> Dict[str, Any]:
    if feature.number == "rule_id":
        return {"item_name": "ipv4", "operations": [{"op": feature.delete_op, "value": str(number)}]}
    return {**feature.batch, "rule_number": number, "operations": [{"op": feature.delete_op}]}


def _reorder_request(feature: Feature, order: List[Tuple[str, str]], shown: List[Dict[str, Any]]) -> Dict[str, Any]:
    """The request that runs the rules in the order of ``order``, its ``(old, new)`` pairs."""
    if feature.order == "moves":
        return {**feature.reorder, "rules": [{"old_number": old, "new_number": new} for old, new in order]}
    if feature.order != "data":
        return {**feature.reorder, feature.order: [old for old, _ in order]}
    data = {rule[feature.number]: dict(rule) for rule in shown}
    if feature.module != "routers.firewall.bridge":
        for rule in data.values():
            del rule["rule_number"]
    return {**feature.reorder, "rules": [{"old_number": o, "new_number": n, "rule_data": data[o]} for o, n in order]}


@pytest.fixture(params=FEATURES.values(), ids=FEATURES.keys())
def feature(request) -> Feature:
    return request.param


def _shown(client: TestClient, feature: Feature) -> List[Dict[str, Any]]:
    response = client.get(f"{feature.url}/config")
    assert response.status_code == 200, response.text
    found = response.json()
    for key in feature.shown:
        found = found[key]
    return found


def test_the_config_shows_each_rule_as_stored_lowest_number_first(monkeypatch, feature):
    client, _ = _client(monkeypatch, feature, ["100", "20", "10", "010"])
    assert [rule[feature.number] for rule in _shown(client, feature)] == ["010", "10", "20", "100"]


@pytest.mark.parametrize("sent, named", [("010", "010"), ("10", "10"), (10, "10")])
def test_a_delete_names_the_rule_as_it_was_sent(monkeypatch, feature, sent, named):
    client, executed = _client(monkeypatch, feature, ["010", "10"])
    response = client.post(f"{feature.url}/batch", json=_delete_request(feature, sent))
    assert response.status_code == 200, response.text
    assert executed == [[("delete", feature.rules + [named])]]


def test_a_reorder_deletes_a_moved_rule_by_its_stored_number(monkeypatch, feature):
    client, executed = _client(monkeypatch, feature, ["010", "20", "30"])
    order = [("20", "010"), ("010", "20"), ("30", "30")]
    if feature.order == "data":
        order = order[:2]  # recreates what it is sent, moved or not
    path = "conntrack/reorder" if feature.number == "rule_id" else "reorder"
    response = client.post(f"{feature.url}/{path}", json=_reorder_request(feature, order, _shown(client, feature)))
    assert response.status_code == 200, response.text
    assert response.json()["success"] is True
    (operations,) = executed
    moved = [("delete", feature.rules + ["20"]), ("delete", feature.rules + ["010"])]
    assert operations[:2] == moved
    assert ("set", feature.rules + ["010"]) in operations and ("set", feature.rules + ["20"]) in operations
    assert all(op == "set" for op, _ in operations[2:])
    assert not any(path[len(feature.rules)] in ("10", "30") for _, path in operations)


def test_a_nat64_pool_keeps_its_stored_number(monkeypatch):
    feature = FEATURES["nat64"]
    client, executed = _client(monkeypatch, feature, ["010"])
    body = {"rule_number": "010", "pool_number": "02", "operations": [{"op": "delete_source_rule_translation_pool"}]}
    response = client.post("/vyos/nat64/batch", json=body)
    assert response.status_code == 200, response.text
    assert executed == [[("delete", feature.rules + ["010", "translation", "pool", "02"])]]


NOT_NUMBERS = ["0", "", "x", "1 ", "\u0661", True, 1.5, -1, [1], 100000000]
# A conntrack rule is a value of its op, which the builder checks; 0 is what a list op of a policy list sends.
REFUSED = [
    (name, number) for name, feature in FEATURES.items() if feature.number != "rule_id"
    for number in NOT_NUMBERS if (name, number) != ("policy list", "0")
]


@pytest.mark.parametrize("name, number", REFUSED)
def test_what_is_no_rule_number_is_a_422(monkeypatch, name, number):
    client, executed = _client(monkeypatch, FEATURES[name], ["010"])
    response = client.post(f"{FEATURES[name].url}/batch", json=_delete_request(FEATURES[name], number))
    assert response.status_code == 422, response.text
    assert executed == []


def test_every_reorder_route_is_covered():
    """A new numbered feature adds its row above."""
    urls = {path for _method, path in backend_routes() if path.endswith("/reorder")}
    covered = {f"{f.url}/conntrack/reorder" if f.number == "rule_id" else f"{f.url}/reorder" for f in FEATURES.values()}
    same_module = {f"/vyos/{kind}/reorder" for kind in ("community-list", "extcommunity-list", "large-community-list")}
    assert urls == covered | same_module | {"/vyos/firewall/ipv6/reorder"}
