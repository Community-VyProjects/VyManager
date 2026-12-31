"""Every router with numbered rules names a rule by the text the router stores.

Both labs keep ``rule 010`` as written, beside a ``rule 10``, and answer
``delete ... rule 10`` with "Nothing to delete" when only ``010`` is there. So
the number has to reach the client, an edit, a delete and a reorder unchanged.
"""

import copy
import importlib
from dataclasses import dataclass, field
from types import SimpleNamespace
from typing import Any, Dict, List, Optional, Sequence, Tuple

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from rule_number_field import RuleMove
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
    #: POST /reorder without the rules, and the field that lists them; "moves" for old/new pairs.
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
        ["custom_chains", 0, "rules"], {"chain": "P"}, "delete_rule", {"chain": "P"}, order="moves",
    ),
    **{
        f"nat {kind}": Feature(
            "routers.nat.nat", "/vyos/nat", ["nat", kind, "rule"], shown,
            {"nat_type": kind}, f"delete_{kind}_rule", {"nat_type": kind}, order="moves",
        )
        for kind, shown in {
            "source": ["source_rules"], "destination": ["destination_rules"], "static": ["static_rules"],
            "cgnat": ["cgnat", "rules"],
        }.items()
    },
    "nat64": Feature(
        "routers.nat64.nat64", "/vyos/nat64", ["nat64", "source", "rule"], ["source_rules"],
        {}, "delete_source_rule", {}, order="moves",
    ),
    **{
        f"nat66 {kind}": Feature(
            "routers.nat66.nat66", "/vyos/nat66", ["nat66", kind, "rule"], [f"{kind}_rules"],
            {"rule_type": kind}, f"delete_{kind}_rule", {"rule_type": kind}, order="moves",
        )
        for kind in ("source", "destination")
    },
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


def _client(
    monkeypatch, feature: Feature, numbers: Sequence[str] = (), config: Optional[Dict[str, Any]] = None,
) -> Tuple[TestClient, List[Any]]:
    """A client on a router that holds ``config``, or empty rules of those numbers."""
    config = config or {}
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


def _reorder_request(feature: Feature, order: List[Tuple[Any, Any]]) -> Dict[str, Any]:
    """The request that runs the rules in the order of ``order``, its ``(old, new)`` pairs."""
    if feature.order == "moves":
        return {**feature.reorder, "rules": [{"old_number": old, "new_number": new} for old, new in order]}
    return {**feature.reorder, feature.order: [old for old, _ in order]}


def _reorder_url(feature: Feature) -> str:
    return f"{feature.url}/{'conntrack/reorder' if feature.number == 'rule_id' else 'reorder'}"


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
    response = client.post(_reorder_url(feature), json=_reorder_request(feature, order))
    assert response.status_code == 200, response.text
    assert response.json()["success"] is True
    (operations,) = executed
    moved = [("delete", feature.rules + ["20"]), ("delete", feature.rules + ["010"])]
    assert operations[:2] == moved
    assert ("set", feature.rules + ["010"]) in operations and ("set", feature.rules + ["20"]) in operations
    assert all(op == "set" for op, _ in operations[2:])
    assert not any(path[len(feature.rules)] in ("10", "30") for _, path in operations)


def test_a_reorder_takes_json_numbers(monkeypatch, feature):
    client, executed = _client(monkeypatch, feature, ["10", "20"])
    body = _reorder_request(feature, [(20, 10), (10, 20)])
    response = client.post(_reorder_url(feature), json=body)
    assert response.status_code == 200, response.text
    assert executed[0][:2] == [("delete", feature.rules + ["20"]), ("delete", feature.rules + ["10"])]


MOVES = [name for name, feature in FEATURES.items() if feature.order == "moves"]


def _move(client: TestClient, feature: Feature, rules: List[Dict[str, Any]]) -> Any:
    return client.post(_reorder_url(feature), json={**feature.reorder, "rules": rules})


@pytest.mark.parametrize("name", MOVES)
def test_a_moved_rule_keeps_every_leaf_the_router_holds(monkeypatch, name):
    """The request holds numbers only, so a leaf no screen shows moves with its rule."""
    feature = FEATURES[name]
    config: Dict[str, Any] = {}
    node = config
    for part in feature.rules:
        node = node.setdefault(part, {})
    node["10"] = {"new-leaf": "x", "new-node": {"flag": {}, "list": ["a", "b"]}}
    node["20"] = {}
    client, executed = _client(monkeypatch, feature, config=config)
    response = _move(client, feature, [{"old_number": "10", "new_number": "30"}, {"old_number": "20", "new_number": None}])
    assert response.status_code == 200, response.text
    rule = feature.rules + ["30"]
    assert executed == [[
        ("delete", feature.rules + ["10"]),
        ("delete", feature.rules + ["20"]),
        ("set", rule),
        ("set", rule + ["new-leaf", "x"]),
        ("set", rule + ["new-node", "flag"]),
        ("set", rule + ["new-node", "list", "a"]),
        ("set", rule + ["new-node", "list", "b"]),
    ]]


@pytest.mark.parametrize("name", MOVES)
@pytest.mark.parametrize("old, new, problem", [
    ("10", "20", "already has a rule 20"), ("40", "50", "has no rule 40"), ("40", None, "has no rule 40"),
])
def test_a_move_the_router_does_not_allow_is_a_400(monkeypatch, name, old, new, problem):
    client, executed = _client(monkeypatch, FEATURES[name], ["10", "20"])
    response = _move(client, FEATURES[name], [{"old_number": old, "new_number": new}])
    assert response.status_code == 400, response.text
    assert response.json()["detail"].endswith(problem)
    assert executed == []


@pytest.mark.parametrize("name", MOVES)
def test_moves_that_change_nothing_commit_nothing(monkeypatch, name):
    client, executed = _client(monkeypatch, FEATURES[name], ["10"])
    response = _move(client, FEATURES[name], [{"old_number": "10", "new_number": "10"}])
    assert response.status_code == 200, response.text
    assert response.json()["success"] is True
    assert executed == []


@pytest.mark.parametrize("name", MOVES)
@pytest.mark.parametrize("rules", [
    [],
    [{"old_number": "10"}],
    [{"new_number": "30"}],
    [{"old_number": "10", "new_number": "30", "rule_data": {}}],
    [{"old_number": "10", "new_number": "30"}, {"old_number": "10", "new_number": "40"}],
    [{"old_number": "10", "new_number": "30"}, {"old_number": "20", "new_number": "30"}],
], ids=["no rules", "no new number", "no old number", "rule data", "old number twice", "new number twice"])
def test_a_list_of_moves_that_is_none_is_a_422(monkeypatch, name, rules):
    client, executed = _client(monkeypatch, FEATURES[name], ["10", "20"])
    assert _move(client, FEATURES[name], rules).status_code == 422
    assert executed == []


@pytest.mark.parametrize("name", MOVES)
def test_a_reorder_with_an_unknown_field_is_a_422(monkeypatch, name):
    client, executed = _client(monkeypatch, FEATURES[name], ["10"])
    body = {**FEATURES[name].reorder, "rules": [{"old_number": "10", "new_number": "30"}], "extra": True}
    assert client.post(_reorder_url(FEATURES[name]), json=body).status_code == 422
    assert executed == []


def test_a_nat64_pool_keeps_its_stored_number(monkeypatch):
    feature = FEATURES["nat64"]
    config = {"nat64": {"source": {"rule": {"010": {"translation": {"pool": {"3": {}, "02": {"address": "192.0.2.1"}}}}}}}}
    client, executed = _client(monkeypatch, feature, config=config)
    (rule,) = _shown(client, feature)
    assert [pool["pool_number"] for pool in rule["translation_pools"]] == ["02", "3"]

    body = {"rule_number": "010", "pool_number": "02", "operations": [{"op": "delete_source_rule_translation_pool"}]}
    response = client.post("/vyos/nat64/batch", json=body)
    assert response.status_code == 200, response.text
    assert executed.pop() == [("delete", feature.rules + ["010", "translation", "pool", "02"])]

    response = client.post("/vyos/nat64/reorder", json=_reorder_request(feature, [("010", "20")]))
    assert response.status_code == 200, response.text
    assert ("set", feature.rules + ["20", "translation", "pool", "02", "address", "192.0.2.1"]) in executed.pop()


def test_the_rules_without_a_reorder_run_by_number_too():
    from vyos_mappers.dns_forwarding.config_parse import parse_naptr_records, parse_srv_records
    from vyos_mappers.load_balancing.config_parse import _parse_rules, _parse_wan_rules
    from vyos_mappers.webproxy.config_parse import _parse_squidguard_rules

    node = {"rule": {number: {} for number in ("100", "20", "10", "010", "9")}}
    in_order = ["9", "010", "10", "20", "100"]
    assert [rule["rule"] for rule in parse_naptr_records({"example.org": node})[0]["rules"]] == in_order
    srv = {"example.org": {"entry": node["rule"]}}
    assert [entry["entry"] for entry in parse_srv_records(srv)[0]["entries"]] == in_order
    assert [rule["rule_id"] for rule in _parse_rules(node, is_service=True)] == in_order
    assert [rule["rule_id"] for rule in _parse_wan_rules(node)] == in_order
    assert [rule["number"] for rule in _parse_squidguard_rules(node)] == in_order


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


@pytest.mark.parametrize("number", NOT_NUMBERS)
def test_what_is_no_rule_number_is_no_place_in_an_order(monkeypatch, feature, number):
    client, executed = _client(monkeypatch, feature, ["010", "20"])
    response = client.post(_reorder_url(feature), json=_reorder_request(feature, [("010", "20"), (number, "010")]))
    assert response.status_code == 422, response.text
    assert executed == []


def test_the_schema_publishes_the_bounds():
    from app import app

    number = app.openapi()["components"]["schemas"]["RouteBatchRequest"]["properties"]["rule_number"]
    assert {"type": "integer", "minimum": 1, "maximum": 999999} in number["anyOf"]
    assert {"type": "string", "pattern": "^[0-9]+$"} in number["anyOf"]


def test_the_schema_publishes_one_move():
    from app import app

    schema = app.openapi()
    schemas = schema["components"]["schemas"]
    assert [name for name in schemas if "RuleMove" in name] == ["RuleMove"]
    assert schemas["RuleMove"]["required"] == ["old_number", "new_number"]
    assert schemas["RuleMove"]["description"] == RuleMove.__doc__
    for url in {_reorder_url(FEATURES[name]) for name in MOVES}:
        body = schema["paths"][url]["post"]["requestBody"]["content"]["application/json"]["schema"]["$ref"]
        rules = schemas[body.rsplit("/", 1)[1]]["properties"]["rules"]
        assert rules["items"] == {"$ref": "#/components/schemas/RuleMove"}, url


def test_a_number_padded_past_what_int_reads_names_a_rule(monkeypatch):
    client, executed = _client(monkeypatch, FEATURES["policy list"], ["1"])
    response = client.post("/vyos/as-path-list/batch", json=_delete_request(FEATURES["policy list"], "0" * 5000 + "1"))
    assert response.status_code == 200, response.text
    assert len(executed) == 1


def test_every_reorder_route_is_covered():
    """A new numbered feature adds its row above."""
    urls = {path for _method, path in backend_routes() if path.endswith("/reorder")}
    covered = {_reorder_url(feature) for feature in FEATURES.values()}
    same_module = {f"/vyos/{kind}/reorder" for kind in ("community-list", "extcommunity-list", "large-community-list")}
    assert urls == covered | same_module | {"/vyos/firewall/ipv6/reorder"}
