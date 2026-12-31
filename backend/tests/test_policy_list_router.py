"""Policy list routes: name plus rule_number binding, HTTP 400 on a bad op.

execute_batch and get_full_config run through run_in_threadpool (locked in
test_batch_off_event_loop.py). These tests drive the shared handlers end to
end with a stub service for every policy list family (as-path and community lists), so the emitted ops,
the 400 paths and the config response are checked.
"""

import inspect
from types import SimpleNamespace
from typing import cast

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from routers.policy_list.policy_list import KIND_BUILDER
from rbac_permissions import FeatureGroup
from vyos_mappers.base import CommandMapperRegistry
from vyos_mappers.policy_list import KIND_SPEC, POLICY_LIST_KINDS, PolicyListMapper

ROUTER = "routers.policy_list.policy_list"
KINDS = list(POLICY_LIST_KINDS)

SAMPLE = {
    "LIST-B": {
        "description": "second",
        "rule": {
            "20": {"action": "deny", "regex": "65000:2"},
            "5": {"action": "permit", "description": "first", "regex": "65000:1"},
        },
    },
    "LIST-A": {},
}


class Service:
    def __init__(self, version="1.5", status=200, error=None, config=None):
        self.version = version
        self.status = status
        self.error = error
        self.config = config or {}
        self.executed = []

    def get_version(self):
        return self.version

    def get_full_config(self, refresh=False):
        return self.config

    def execute_batch(self, batch):
        if batch.is_empty():
            raise ValueError("Cannot execute empty batch")
        self.executed.append(batch.get_operations())
        return SimpleNamespace(status=self.status, result="", error=self.error)


def _app(monkeypatch, kind, service=None, lookup=None):
    async def allow(*_args, **_kwargs):
        return None

    monkeypatch.setattr(f"{ROUTER}.require_write_permission", allow)
    monkeypatch.setattr(f"{ROUTER}.require_read_permission", allow)
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", lookup or (lambda _req: service))

    from routers.policy_list.policy_list import build_router

    app = FastAPI()
    app.include_router(build_router(kind))
    return TestClient(app)


def _batch(client, kind, operations, name="L1", rule_number=None):
    body = {"name": name, "operations": operations}
    if rule_number is not None:
        body["rule_number"] = rule_number
    return client.post(f"/vyos/{kind}/batch", json=body)


def _reorder(client, kind, rule_numbers, name="LIST-B"):
    return client.post(f"/vyos/{kind}/reorder", json={"name": name, "rule_numbers": rule_numbers})


def _configured(kind, **kwargs):
    """A service whose device holds SAMPLE under the family's node."""
    return Service(config={"policy": {kind: SAMPLE}}, **kwargs)


@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_every_builder_op_takes_the_name_then_rule_then_at_most_one_value(kind, version):
    builder = KIND_BUILDER[kind](version)
    shapes = {}
    for name, method in inspect.getmembers(builder, inspect.ismethod):
        if not name.startswith(("set_", "delete_", "create_")):
            continue
        params = list(inspect.signature(method).parameters)
        shapes[name] = params
    assert shapes
    bad = {
        name: params
        for name, params in shapes.items()
        if params[0] != "name"
        or len(params) > 3
        or (len(params) == 3 and params[1] != "rule")
    }
    assert bad == {}


@pytest.mark.parametrize("kind", KINDS)
def test_batch_binds_name_rule_and_value_onto_builder_paths(monkeypatch, kind):
    service = Service()
    client = _app(monkeypatch, kind, service)
    ident = KIND_SPEC[kind]["ident"]

    response = _batch(
        client,
        kind,
        [
            {"op": f"set_{ident}"},
            {"op": f"set_{ident}_description", "value": "a, b"},
            {"op": "set_rule"},
            {"op": "set_rule_action", "value": "deny"},
            {"op": "set_rule_regex", "value": "65000:.*:1"},
            {"op": "delete_rule_description"},
        ],
        rule_number=10,
    )

    assert response.status_code == 200, response.text
    assert response.json()["success"] is True
    assert response.json()["data"] == {"message": "Configuration updated"}
    base = ["policy", kind, "L1"]
    assert service.executed == [
        [
            {"op": "set", "path": base},
            {"op": "set", "path": base + ["description", "a, b"]},
            {"op": "set", "path": base + ["rule", "10"]},
            {"op": "set", "path": base + ["rule", "10", "action", "deny"]},
            {"op": "set", "path": base + ["rule", "10", "regex", "65000:.*:1"]},
            {"op": "delete", "path": base + ["rule", "10", "description"]},
        ]
    ]


@pytest.mark.parametrize("kind", KINDS)
def test_list_op_ignores_the_zero_rule_number_the_client_sends(monkeypatch, kind):
    service = Service()
    client = _app(monkeypatch, kind, service)
    ident = KIND_SPEC[kind]["ident"]

    response = _batch(client, kind, [{"op": f"delete_{ident}"}], rule_number=0)

    assert response.status_code == 200, response.text
    assert service.executed == [[{"op": "delete", "path": ["policy", kind, "L1"]}]]


@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize("value", [None, "", "   "])
def test_missing_or_empty_value_is_400(monkeypatch, kind, value):
    service = Service()
    client = _app(monkeypatch, kind, service)
    op = {"op": "set_rule_regex"}
    if value is not None:
        op["value"] = value

    response = _batch(client, kind, [op], rule_number=10)

    assert response.status_code == 400
    assert response.json()["detail"] == "Operation set_rule_regex requires a value"
    assert service.executed == []


@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize("rule_number", [None, 0])
def test_rule_op_without_rule_number_is_400(monkeypatch, kind, rule_number):
    service = Service()
    client = _app(monkeypatch, kind, service)

    response = _batch(client, kind, [{"op": "delete_rule"}], rule_number=rule_number)

    assert response.status_code == 400
    assert response.json()["detail"] == "Operation delete_rule requires rule_number"
    assert service.executed == []


@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize("op", ["set_list_op", "delete_list_op", "set_rule", "delete_rule", "delete_rule_regex", "delete_rule_description"])
def test_value_on_an_op_that_takes_none_is_400(monkeypatch, kind, op):
    service = Service()
    client = _app(monkeypatch, kind, service)
    ident = KIND_SPEC[kind]["ident"]
    op = {"set_list_op": f"set_{ident}", "delete_list_op": f"delete_{ident}"}.get(op, op)

    response = _batch(client, kind, [{"op": op, "value": "x"}], rule_number=10)

    assert response.status_code == 400
    assert response.json()["detail"] == f"Operation {op} takes no value"
    assert service.executed == []


@pytest.mark.parametrize("kind", KINDS)
def test_reorder_validation_error_is_422_on_the_body(monkeypatch, kind):
    service = Service()
    client = _app(monkeypatch, kind, service)

    response = client.post(f"/vyos/{kind}/reorder", json={"rule_numbers": []})

    assert response.status_code == 422
    locs = [tuple(error["loc"]) for error in response.json()["detail"]]
    assert ("body", "name") in locs
    assert ("body", "rule_numbers") in locs
    assert service.executed == []


@pytest.mark.parametrize("kind", KINDS)
def test_openapi_schema_builds(monkeypatch, kind):
    client = _app(monkeypatch, kind, Service())

    response = client.get("/openapi.json")

    assert response.status_code == 200
    body = response.json()["paths"][f"/vyos/{kind}/reorder"]["post"]["requestBody"]
    assert body["content"]["application/json"]["schema"] == {"$ref": "#/components/schemas/PolicyListReorderRequest"}
    schema = response.json()["components"]["schemas"]["PolicyListReorderRequest"]
    assert set(schema["required"]) == {"name", "rule_numbers"}


@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize("op", ["set_list", "_set_list", "get_capabilities", "bogus"])
def test_unknown_or_internal_op_is_400(monkeypatch, kind, op):
    service = Service()
    client = _app(monkeypatch, kind, service)

    response = _batch(client, kind, [{"op": op}])

    assert response.status_code == 400
    assert service.executed == []


@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize("name", ["", "   ", None])
def test_blank_list_name_is_rejected(monkeypatch, kind, name):
    service = Service()
    client = _app(monkeypatch, kind, service)
    ident = KIND_SPEC[kind]["ident"]

    response = client.post(
        f"/vyos/{kind}/batch",
        json={"name": name, "operations": [{"op": f"set_{ident}"}]},
    )

    assert response.status_code == 422
    assert service.executed == []


@pytest.mark.parametrize("kind", KINDS)
def test_empty_batch_stays_500(monkeypatch, kind):
    service = Service()
    client = _app(monkeypatch, kind, service)

    response = _batch(client, kind, [])

    assert response.status_code == 500
    assert response.json()["detail"] == "Internal server error"


@pytest.mark.parametrize("kind", KINDS)
def test_rejected_commit_is_success_false(monkeypatch, kind):
    service = Service(status=400, error="Commit failed")
    client = _app(monkeypatch, kind, service)
    ident = KIND_SPEC[kind]["ident"]

    response = _batch(client, kind, [{"op": f"set_{ident}"}])

    assert response.status_code == 200
    assert response.json()["success"] is False
    assert response.json()["error"] == "Commit failed"
    assert response.json()["data"] is None


@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize("rule_number", [-1, 65536])
def test_out_of_range_rule_number_is_rejected(monkeypatch, kind, rule_number):
    service = Service()
    client = _app(monkeypatch, kind, service)

    response = _batch(client, kind, [{"op": "delete_rule"}], rule_number=rule_number)

    assert response.status_code == 422
    assert service.executed == []


@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize(
    "method,path,body",
    [
        ("get", "capabilities", None),
        ("get", "config", None),
        ("post", "batch", {"name": "L1", "operations": [{"op": "delete_rule"}], "rule_number": "1"}),
        ("post", "reorder", "reorder"),
    ],
)
def test_session_lookup_400_is_not_turned_into_500(monkeypatch, kind, method, path, body):
    def lookup(_req):
        raise HTTPException(status_code=400, detail="No active session")

    client = _app(monkeypatch, kind, lookup=lookup)
    if body == "reorder":
        body = {"name": "L1", "rule_numbers": [1]}
    url = f"/vyos/{kind}/{path}"
    response = client.get(url) if method == "get" else client.post(url, json=body)

    assert response.status_code == 400
    assert response.json()["detail"] == "No active session"


FEATURE_FOR_KIND = {
    "as-path-list": FeatureGroup.BGP_AS_PATH,
    "community-list": FeatureGroup.BGP_COMMUNITY,
    "extcommunity-list": FeatureGroup.BGP_EXTENDED_COMMUNITY,
    "large-community-list": FeatureGroup.BGP_LARGE_COMMUNITY,
}


@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize(
    "method,path,check",
    [
        ("get", "capabilities", "read"),
        ("get", "config", "read"),
        ("post", "batch", "write"),
        ("post", "reorder", "write"),
    ],
)
def test_each_route_checks_its_family_feature_group(monkeypatch, kind, method, path, check):
    seen = []

    def recorder(level):
        async def record(_request, feature):
            seen.append((level, feature))
            raise HTTPException(status_code=403, detail="denied")

        return record

    client = _app(monkeypatch, kind, service=Service())
    monkeypatch.setattr(f"{ROUTER}.require_read_permission", recorder("read"))
    monkeypatch.setattr(f"{ROUTER}.require_write_permission", recorder("write"))
    body = {
        "batch": {"name": "L1", "operations": [{"op": "delete_rule"}], "rule_number": "1"},
        "reorder": {"name": "L1", "rule_numbers": [1]},
    }.get(path)
    url = f"/vyos/{kind}/{path}"
    response = client.get(url) if method == "get" else client.post(url, json=body)

    assert response.status_code == 403
    assert seen == [(check, FEATURE_FOR_KIND[kind])]


@pytest.mark.parametrize("kind", KINDS)
def test_reorder_moves_every_leaf_in_one_commit(monkeypatch, kind):
    service = _configured(kind)
    refreshes = []
    read = service.get_full_config

    def get_full_config(refresh=False):
        refreshes.append(refresh)
        return read(refresh=refresh)

    service.get_full_config = get_full_config
    client = _app(monkeypatch, kind, service)

    response = _reorder(client, kind, [20, 5])

    assert response.status_code == 200, response.text
    assert response.json() == {"success": True, "data": {"message": "Rules reordered"}, "error": None}
    # The trees come from the device, read fresh.
    assert refreshes == [True]
    base = ["policy", kind, "LIST-B", "rule"]
    assert service.executed == [
        [
            {"op": "delete", "path": base + ["20"]},
            {"op": "delete", "path": base + ["5"]},
            {"op": "set", "path": base + ["5"]},
            {"op": "set", "path": base + ["5", "action", "deny"]},
            {"op": "set", "path": base + ["5", "regex", "65000:2"]},
            {"op": "set", "path": base + ["20"]},
            {"op": "set", "path": base + ["20", "action", "permit"]},
            {"op": "set", "path": base + ["20", "description", "first"]},
            {"op": "set", "path": base + ["20", "regex", "65000:1"]},
        ]
    ]


@pytest.mark.parametrize("kind", KINDS)
def test_reorder_leaves_a_rule_that_keeps_its_number_alone(monkeypatch, kind):
    rules = {str(number): {"action": "permit", "regex": f"65000:{number}:1"} for number in (5, 10, 20)}
    service = Service(config={"policy": {kind: {"LIST-B": {"rule": rules}}}})
    client = _app(monkeypatch, kind, service)

    response = _reorder(client, kind, [5, 20, 10])

    assert response.status_code == 200, response.text
    base = ["policy", kind, "LIST-B", "rule"]
    assert service.executed == [
        [
            {"op": "delete", "path": base + ["20"]},
            {"op": "delete", "path": base + ["10"]},
            {"op": "set", "path": base + ["10"]},
            {"op": "set", "path": base + ["10", "action", "permit"]},
            {"op": "set", "path": base + ["10", "regex", "65000:20:1"]},
            {"op": "set", "path": base + ["20"]},
            {"op": "set", "path": base + ["20", "action", "permit"]},
            {"op": "set", "path": base + ["20", "regex", "65000:10:1"]},
        ]
    ]


@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize(
    "config",
    [{"policy": None}, {"policy": {"as-path-list": "x"}}, {"policy": []}, None],
    ids=["no-policy", "scalar-family", "list-policy", "none"],
)
def test_reorder_on_an_unexpected_tree_is_404(monkeypatch, kind, config):
    service = Service()
    service.get_full_config = lambda refresh=False: config
    client = _app(monkeypatch, kind, service)

    assert _reorder(client, kind, [5, 20]).status_code == 404
    assert service.executed == []


def test_rule_trees_skips_a_rule_key_that_is_not_a_number():
    mapper = cast(PolicyListMapper, CommandMapperRegistry.get_mapper("as_path_list", "1.5"))
    config = {"policy": {"as-path-list": {"L1": {"rule": {"10": {"action": "permit"}, "x": {}}}, "L2": "bare"}}}

    assert mapper.rule_trees(config, "L1") == {"10": {"action": "permit"}}
    assert mapper.rule_trees(config, "L2") == {}


@pytest.mark.parametrize("kind", KINDS)
def test_reorder_same_order_commits_nothing(monkeypatch, kind):
    service = _configured(kind)
    client = _app(monkeypatch, kind, service)

    response = _reorder(client, kind, [5, 20])

    assert response.status_code == 200
    assert response.json() == {"success": True, "data": {"message": "Rules reordered"}, "error": None}
    assert service.executed == []


@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize("rule_numbers", [[20], [20, 5, 7], [5, 7]], ids=["missing", "extra", "other"])
def test_reorder_rejects_a_list_that_is_not_every_rule(monkeypatch, kind, rule_numbers):
    service = _configured(kind)
    client = _app(monkeypatch, kind, service)

    response = _reorder(client, kind, rule_numbers)

    assert response.status_code == 400
    assert response.json() == {"detail": "The new order must list every configured rule number exactly once"}
    assert service.executed == []


@pytest.mark.parametrize("kind", KINDS)
def test_reorder_missing_list_is_404(monkeypatch, kind):
    service = _configured(kind)
    client = _app(monkeypatch, kind, service)

    response = _reorder(client, kind, [5, 20], name="NOPE")

    assert response.status_code == 404
    assert response.json() == {"detail": f"{KIND_SPEC[kind]['label']} NOPE not found"}
    assert service.executed == []


@pytest.mark.parametrize("kind", KINDS)
def test_reorder_reads_only_the_family_of_the_route(monkeypatch, kind):
    other = next(k for k in KINDS if k != kind)
    service = Service(config={"policy": {other: SAMPLE}})
    client = _app(monkeypatch, kind, service)

    assert _reorder(client, kind, [20, 5]).status_code == 404
    assert service.executed == []


@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize("rule_numbers", [[], [5, 5]], ids=["empty", "repeated"])
def test_reorder_rejects_a_bad_rule_list(monkeypatch, kind, rule_numbers):
    service = _configured(kind)
    client = _app(monkeypatch, kind, service)

    response = _reorder(client, kind, rule_numbers)

    assert response.status_code == 422
    assert service.executed == []


def test_rule_trees_and_tree_paths_keep_every_leaf():
    mapper = cast(PolicyListMapper, CommandMapperRegistry.get_mapper("as_path_list", "1.5"))
    config = {"policy": {"as-path-list": SAMPLE}}

    assert mapper.rule_trees(config, "NOPE") is None
    assert mapper.rule_trees({}, "LIST-B") is None
    assert mapper.rule_trees(config, "LIST-A") == {}
    trees = mapper.rule_trees(config, "LIST-B")
    assert trees == {"20": SAMPLE["LIST-B"]["rule"]["20"], "5": SAMPLE["LIST-B"]["rule"]["5"]}
    base = ["policy", "as-path-list", "LIST-B", "rule", "7"]
    assert mapper.rule_tree_paths("LIST-B", "7", trees["5"]) == [
        base,
        base + ["action", "permit"],
        base + ["description", "first"],
        base + ["regex", "65000:1"],
    ]
    # A rule the device holds bare still recreates its node.
    assert mapper.rule_tree_paths("LIST-B", "7", None) == [base]


@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_registry_returns_the_family_mapper(kind, version):
    mapper = CommandMapperRegistry.get_mapper(KIND_SPEC[kind]["ident"], version)
    assert isinstance(mapper, PolicyListMapper)
    assert mapper.kind == kind
    assert mapper.version == version


@pytest.mark.parametrize("kind", KINDS)
def test_parse_config_returns_the_client_shape(kind):
    mapper = cast(PolicyListMapper, CommandMapperRegistry.get_mapper(KIND_SPEC[kind]["ident"], "1.5"))
    lists_field = KIND_SPEC[kind]["lists_field"]

    parsed = mapper.parse_config({"policy": {kind: SAMPLE}})

    assert parsed == {
        lists_field: [
            {
                "name": "LIST-B",
                "description": "second",
                "rules": [
                    {"rule_number": "5", "description": "first", "action": "permit", "regex": "65000:1"},
                    {"rule_number": "20", "description": None, "action": "deny", "regex": "65000:2"},
                ],
            },
            {"name": "LIST-A", "description": None, "rules": []},
        ],
        "total": 2,
    }


@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize(
    "config",
    [{}, {"policy": {}}, {"policy": {"route-map": {"X": {}}}}, {"policy": None}, {"policy": []}, {"policy": "x"}],
)
def test_unconfigured_parse_has_the_same_shape(kind, config):
    mapper = cast(PolicyListMapper, CommandMapperRegistry.get_mapper(KIND_SPEC[kind]["ident"], "1.4"))

    assert mapper.parse_config(config) == {KIND_SPEC[kind]["lists_field"]: [], "total": 0}


@pytest.mark.parametrize("kind", KINDS)
def test_parse_reads_an_unexpected_node_as_empty_and_invents_no_leaf(monkeypatch, kind):
    lists_field = KIND_SPEC[kind]["lists_field"]
    config = {
        "policy": {
            kind: {
                "BARE": "x",
                "ODD": {"rule": {"10": {"regex": "65000:1:1"}, "x": {"action": "deny"}, "20": "y"}},
                "FLAT": {"rule": []},
            }
        }
    }
    mapper = cast(PolicyListMapper, CommandMapperRegistry.get_mapper(KIND_SPEC[kind]["ident"], "1.5"))

    parsed = mapper.parse_config(config)

    assert parsed == {
        lists_field: [
            {"name": "BARE", "description": None, "rules": []},
            {
                "name": "ODD",
                "description": None,
                "rules": [
                    # No action leaf on the device: none is shown, not a made-up permit.
                    {"rule_number": "10", "description": None, "action": None, "regex": "65000:1:1"},
                    {"rule_number": "20", "description": None, "action": None, "regex": None},
                ],
            },
            {"name": "FLAT", "description": None, "rules": []},
        ],
        "total": 3,
    }
    # The same tree through the route and its response model.
    service = Service(config=config)
    response = _app(monkeypatch, kind, service).get(f"/vyos/{kind}/config")
    assert response.status_code == 200, response.text
    assert response.json() == parsed


@pytest.mark.parametrize("kind", KINDS)
def test_config_route_returns_parse_config_through_the_response_model(monkeypatch, kind):
    other = [k for k in KINDS if k != kind][0]
    service = Service(config={"policy": {kind: SAMPLE, other: {"OTHER": {}}}})
    client = _app(monkeypatch, kind, service)
    lists_field = KIND_SPEC[kind]["lists_field"]

    response = client.get(f"/vyos/{kind}/config")

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 2
    assert [item["name"] for item in body[lists_field]] == ["LIST-B", "LIST-A"]
    assert body[lists_field][0]["rules"][0] == {
        "rule_number": "5",
        "description": "first",
        "action": "permit",
        "regex": "65000:1",
    }
    assert body[lists_field][1]["rules"] == []


@pytest.mark.parametrize("kind", KINDS)
def test_reorder_rejected_commit_is_success_false(monkeypatch, kind):
    service = _configured(kind, status=400, error="Commit failed")
    client = _app(monkeypatch, kind, service)

    response = _reorder(client, kind, [20, 5])

    assert response.status_code == 200
    assert response.json() == {"success": False, "data": None, "error": "Commit failed"}


@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize("name", ["", "   "])
def test_reorder_blank_list_name_is_rejected(monkeypatch, kind, name):
    service = _configured(kind)
    client = _app(monkeypatch, kind, service)

    response = _reorder(client, kind, [20, 5], name=name)

    assert response.status_code == 422
    assert service.executed == []


def test_the_router_refuses_a_kind_outside_the_families():
    from routers.policy_list.policy_list import build_router

    with pytest.raises(ValueError, match=f"^policy list kind must be one of: {', '.join(POLICY_LIST_KINDS)}$"):
        build_router("bogus-list")
    assert build_router(POLICY_LIST_KINDS[0]).prefix.endswith(POLICY_LIST_KINDS[0])
