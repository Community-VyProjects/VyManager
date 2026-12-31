"""Firewall ipv4/ipv6 router: capabilities, config, batch and reorder."""

import importlib
import inspect
import pkgutil
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Literal

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from batch_dispatch import internal_builder_methods
from routers.firewall.family import build_router
from routers.operations.operations import _BUILDER_REGISTRY
from vyos_builders.firewall import __all__ as FIREWALL_BUILDER_NAMES
from vyos_builders.firewall import __path__ as FIREWALL_BUILDERS_PATH
from vyos_builders.firewall.family_batch_builder import FirewallFamilyBatchBuilder
from vyos_mappers.firewall.family import FirewallFamilyMapper
from vyos_mappers.firewall.family_versions import get_firewall_family_mapper

RULES = {
    "10": {
        "action": "accept",
        "disable": {},
        "source": {"group": {"dynamic-address-group": "SEEN"}, "mac-address-mask": "ff:00:00:00:00:00"},
        "dscp": ["10", "20"],
        "tcp": {"flags": {"not": {"ack": {}}}},
        "future-leaf": {"added": "later"},
    },
    "20": {"action": "drop"},
    "30": {"action": "reject"},
}


@pytest.fixture
def commit():
    return {"status": 200, "error": None}


@pytest.fixture
def firewall(monkeypatch, commit):
    """Client factory over a stub device; ``executed`` holds the committed operations."""
    executed, refreshed = [], []

    async def allow(*_args, **_kwargs):
        return None

    def make(family: Literal["ipv4", "ipv6"] = "ipv4", version="1.5", tree=None):
        class Service:
            def get_version(self):
                return version

            def get_full_config(self, refresh=False):
                refreshed.append(refresh)
                return {"firewall": {family: tree or {}}}

            def execute_batch(self, batch):
                if batch.is_empty():
                    raise ValueError("Cannot execute empty batch")
                executed.append([(op["op"], op["path"]) for op in batch.get_operations()])
                return SimpleNamespace(status=commit["status"], result=None, error=commit["error"])

        monkeypatch.setattr("routers.firewall.family.require_write_permission", allow)
        monkeypatch.setattr("routers.firewall.family.require_read_permission", allow)
        monkeypatch.setattr("routers.firewall.family.get_session_vyos_service", lambda _req: Service())
        app = FastAPI()
        app.include_router(build_router(family))
        return TestClient(app)

    return SimpleNamespace(client=make, executed=executed, refreshed=refreshed)


def _batch(client, operations, family="ipv4", **extra):
    return client.post(f"/vyos/firewall/{family}/batch", json={"chain": "forward", "operations": operations, **extra})


def _reorder(client, moves, family="ipv4", **extra):
    rules = [{"old_number": old, "new_number": new} for old, new in moves]
    return client.post(f"/vyos/firewall/{family}/reorder", json={"chain": "forward", "rules": rules, **extra})


# ========================================================================
# Capabilities and config
# ========================================================================


@pytest.mark.parametrize("version", ["1.4.3", "2026.09.23-0027-rolling"])
@pytest.mark.parametrize("family", ["ipv4", "ipv6"])
def test_capabilities_serve_the_mapper_tables(firewall, version, family):
    caps = firewall.client(family, version).get(f"/vyos/firewall/{family}/capabilities").json()
    mapper = get_firewall_family_mapper(version, family)
    assert caps["base_chains"] == list(mapper.base_chains())
    chains = [*caps["base_chains"], "name"]
    for table, read in (
        ("rule_nodes", lambda chain: sorted(mapper.rule_nodes(chain))),
        ("chain_nodes", lambda chain: sorted(mapper.chain_nodes(chain))),
        ("actions", lambda chain: list(mapper.action_values(chain))),
        ("default_actions", lambda chain: list(mapper.default_action_values(chain))),
    ):
        assert caps[table] == {chain: read(chain) for chain in chains}, table
    assert caps["protocols"] == list(mapper.protocol_values())
    # A bound or value list for a node no chain has is one no control reads.
    nodes = {node for chain in chains for node in caps["rule_nodes"][chain]}
    assert set(caps["values"]) | set(caps["ranges"]) - {"rule_number", "limit_rate_count"} <= nodes
    assert caps["ranges"] == mapper.ranges()
    assert caps["ranges"]["rule_number"] == {"min": 1, "max": 999999}
    assert caps["ranges"]["limit_rate_count"] == {"min": 1, "max": 4294967295}
    assert caps["timeout_ranges"] == mapper.timeout_ranges() == {
        "s": {"min": 1, "max": 99999999},
        "m": {"min": 1, "max": 99999999},
        "h": {"min": 1, "max": 5124095},
        "d": {"min": 1, "max": 213503},
    }
    assert not {"rule_number", "limit_rate_count"} & set(caps)
    assert set(caps["span_nodes"]) <= set(caps["ranges"])


def test_the_builder_checks_against_the_bounds_of_the_mapper(monkeypatch):
    mapper = FirewallFamilyMapper
    served = {"rule_number": {"min": 5, "max": 6}, "limit_rate_count": {"min": 7, "max": 8}}
    monkeypatch.setattr(mapper, "ranges", lambda self: served)
    monkeypatch.setattr(mapper, "timeout_ranges", lambda self: {"s": {"min": 2, "max": 3}})
    builder = FirewallFamilyBatchBuilder("1.4", "ipv4")
    assert builder.get_capabilities()["ranges"] == served
    assert builder.get_capabilities()["timeout_ranges"] == {"s": {"min": 2, "max": 3}}
    leaf = "set_rule_add_address_to_group_src_timeout"
    builder.set_rule_disable("forward", 5).set_rule_limit_rate("forward", 5, "8/second")
    getattr(builder, leaf)("forward", 5, "3s")
    for bad in (
        lambda: builder.set_rule_disable("forward", 7),
        lambda: builder.set_rule_limit_rate("forward", 5, "9/second"),
        lambda: getattr(builder, leaf)("forward", 5, "4s"),
        lambda: getattr(builder, leaf)("forward", 5, "2m"),
    ):
        with pytest.raises(ValueError):
            bad()


def test_a_caller_cannot_change_the_timeout_bounds():
    mapper = get_firewall_family_mapper("1.4", "ipv4")
    mapper.timeout_ranges()["s"]["min"] = -1
    assert mapper.timeout_ranges()["s"]["min"] == 1


def test_get_config_returns_the_mapper_parse(firewall):
    tree = {"forward": {"filter": {"rule": RULES}}}
    resp = firewall.client(tree=tree).get("/vyos/firewall/ipv4/config?refresh=true")
    assert resp.status_code == 200, resp.text
    assert resp.json() == get_firewall_family_mapper("1.5", "ipv4").parse_config({"firewall": {"ipv4": tree}})
    assert firewall.refreshed == [True]


# ========================================================================
# Batch
# ========================================================================


@pytest.mark.parametrize("family", ["ipv4", "ipv6"])
def test_batch_binds_chain_rule_value_and_custom(firewall, family):
    client = firewall.client(family)
    resp = _batch(
        client,
        [{"op": "set_rule_action", "value": "drop"}, {"op": "set_rule_disable"}],
        family,
        rule_number=10,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": True, "data": {"message": "Firewall configuration updated"}, "error": None}
    rule = ["firewall", family, "forward", "filter", "rule", "10"]
    assert firewall.executed.pop() == [("set", rule + ["action", "drop"]), ("set", rule + ["disable"])]

    resp = _batch(
        client,
        [{"op": "set_custom_chain_rule"}, {"op": "set_rule_log"}],
        family,
        chain="LAN_IN",
        rule_number=20,
        is_custom_chain=True,
    )
    assert resp.status_code == 200, resp.text
    chain = ["firewall", family, "name", "LAN_IN"]
    assert firewall.executed.pop() == [
        ("set", chain + ["rule", "20"]), ("set", chain + ["rule", "20", "log"]),
    ]


@pytest.mark.parametrize("operation, extra, detail", [
    ({"op": "set_rule_action"}, {"rule_number": 10}, "set_rule_action requires a value"),
    ({"op": "set_rule_action", "value": ""}, {"rule_number": 10}, "set_rule_action requires a value"),
    ({"op": "delete_rule_dscp"}, {"rule_number": 10}, "delete_rule_dscp requires a value"),
    ({"op": "set_rule_action", "value": "drop"}, {}, "set_rule_action requires a rule number"),
    ({"op": "delete_rule_source", "value": "x"}, {"rule_number": 10}, "delete_rule_source takes no value"),
    ({"op": "delete_custom_chain"}, {"rule_number": 10}, "delete_custom_chain takes no rule number"),
    ({"op": "add_set", "value": "x"}, {"rule_number": 10}, "Invalid operation: add_set"),
    ({"op": "restore_rule"}, {"rule_number": 10}, "Invalid operation: restore_rule"),
    ({"op": "no_such_op"}, {"rule_number": 10}, "Unknown operation: no_such_op"),
    (
        {"op": "set_rule_log"},
        {"rule_number": 10, "chain": "forward filter"},
        "firewall ipv4 base chain forward filter is not supported on this device",
    ),
    (
        {"op": "set_rule_offload_target", "value": "FT"},
        {"rule_number": 10, "chain": "input"},
        "firewall ipv4 chain input rule offload-target is not supported on this device",
    ),
    ({"op": "set_rule_recent_count", "value": "0"}, {"rule_number": 10}, "recent count must be a number from 1 to 255"),
])
def test_batch_refuses_a_bad_operation(firewall, operation, extra, detail):
    resp = _batch(firewall.client(), [{"op": "set_rule_log"}, operation] if extra else [operation], **extra)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert firewall.executed == []


@pytest.mark.parametrize("operation", [
    {"op": "set_rule_gre_key", "value": "1"},
    {"op": "set_rule_source_group_remote", "value": "LIST"},
    {"op": "set_rule_ipsec_match_ipsec_in"},
    {"op": "set_rule_set_dscp", "value": "10"},
])
def test_batch_refuses_a_1_5_leaf_on_1_4(firewall, operation):
    resp = _batch(firewall.client(version="1.4"), [operation], rule_number=10)
    assert resp.status_code == 400, resp.text
    assert "on this device" in resp.json()["detail"]
    assert firewall.executed == []


def test_empty_batch_is_500(firewall):
    """execute_batch raises ValueError for an empty batch; that stays a 500."""
    resp = _batch(firewall.client(), [])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"


def test_every_batch_op_binds_by_name():
    bound = {"chain", "chain_name", "rule_number", "value", "is_custom"}
    builder = FirewallFamilyBatchBuilder("1.5", "ipv4")
    internal = internal_builder_methods(builder)
    ops = [
        (name, method) for name, method in inspect.getmembers(builder, callable)
        if not name.startswith("_") and name not in internal
    ]
    assert ops
    for name, method in ops:
        assert set(inspect.signature(method).parameters) <= bound, name


# ========================================================================
# Reorder
# ========================================================================


@pytest.mark.parametrize("family", ["ipv4", "ipv6"])
def test_reorder_rebuilds_moved_rules_from_the_device(firewall, family):
    client = firewall.client(family, tree={"name": {"LAN": {"rule": RULES}}})
    resp = _reorder(client, [(20, 10), (10, 20), (30, 30)], family, chain="LAN", is_custom_chain=True)
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": True, "data": {"message": "Rules reordered successfully"}, "error": None}
    assert firewall.refreshed == [True]
    chain = ["firewall", family, "name", "LAN", "rule"]
    moved = chain + ["20"]
    assert firewall.executed == [[
        ("delete", chain + ["20"]),
        ("delete", chain + ["10"]),
        ("set", chain + ["10"]),
        ("set", chain + ["10", "action", "drop"]),
        ("set", moved),
        ("set", moved + ["action", "accept"]),
        ("set", moved + ["disable"]),
        ("set", moved + ["source", "group", "dynamic-address-group", "SEEN"]),
        ("set", moved + ["source", "mac-address-mask", "ff:00:00:00:00:00"]),
        ("set", moved + ["dscp", "10"]),
        ("set", moved + ["dscp", "20"]),
        ("set", moved + ["tcp", "flags", "not", "ack"]),
        ("set", moved + ["future-leaf", "added", "later"]),
    ]]


@pytest.mark.parametrize("moves, chain, detail", [
    ([(40, 50)], "forward", "chain forward has no rule 40"),
    ([(10, 20)], "forward", "chain forward already has a rule 20"),
    ([(10, 20)], "name", "firewall ipv4 base chain name is not supported on this device"),
])
def test_reorder_refuses_what_the_chain_does_not_hold(firewall, moves, chain, detail):
    client = firewall.client(tree={"forward": {"filter": {"rule": RULES}}})
    resp = _reorder(client, moves, chain=chain)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert firewall.executed == []


@pytest.mark.parametrize("number", [0, 1000000, "x", "", True, 10.5, -1])
def test_a_rule_number_outside_the_range_is_a_422(firewall, number):
    client = firewall.client(tree={"forward": {"filter": {"rule": RULES}}})
    for move in ((10, number), (number, 10)):
        resp = _reorder(client, [move], chain="forward")
        assert resp.status_code == 422, resp.text
        assert "rule number must be a number from 1 to 999999" in resp.text
    assert firewall.executed == []


def test_reorder_deletes_a_rule_and_shifts_the_rest(firewall):
    client = firewall.client(tree={"forward": {"filter": {"rule": {**RULES, "10": {"action": "accept"}}}}})
    resp = _reorder(client, [(10, None), (20, 19), (30, 29)])
    assert resp.status_code == 200, resp.text
    rule = ["firewall", "ipv4", "forward", "filter", "rule"]
    assert firewall.executed == [[
        ("delete", rule + ["10"]),
        ("delete", rule + ["20"]),
        ("delete", rule + ["30"]),
        ("set", rule + ["19"]),
        ("set", rule + ["19", "action", "drop"]),
        ("set", rule + ["29"]),
        ("set", rule + ["29", "action", "reject"]),
    ]]


def test_reorder_without_a_move_commits_nothing(firewall):
    client = firewall.client(tree={"forward": {"filter": {"rule": RULES}}})
    resp = _reorder(client, [(10, 10), (20, 20)])
    assert resp.status_code == 200, resp.text
    assert resp.json()["success"] is True
    assert firewall.executed == []


@pytest.mark.parametrize("moves", [[(10, 20), (30, 20)], [(10, 20), (10, 30)], []])
def test_reorder_refuses_repeated_numbers_and_an_empty_list(firewall, moves):
    assert _reorder(firewall.client(), moves).status_code == 422
    assert firewall.executed == []


# ========================================================================
# Failures
# ========================================================================


@pytest.mark.parametrize("path", ["batch", "reorder"])
def test_a_blank_chain_is_422(firewall, path):
    body = {"chain": " ", "operations": [], "rules": [{"old_number": 1, "new_number": 2}]}
    assert firewall.client().post(f"/vyos/firewall/ipv4/{path}", json=body).status_code == 422


# pyvyos can set error on an HTTP 200 reply; that is not a commit either.
@pytest.mark.parametrize("status", [400, 200])
def test_a_refused_commit_is_reported(firewall, commit, status):
    commit.update(status=status, error="Commit failed")
    client = firewall.client(tree={"forward": {"filter": {"rule": RULES}}})
    rejected = {"success": False, "data": None, "error": "Commit failed"}
    resp = _batch(client, [{"op": "set_base_chain_default_action", "value": "drop"}])
    assert (resp.status_code, resp.json()) == (200, rejected)
    resp = _reorder(client, [(10, 40)])
    assert (resp.status_code, resp.json()) == (200, rejected)


@pytest.mark.parametrize("method, path, body", [
    ("get", "capabilities", None),
    ("get", "config", None),
    ("post", "batch", {"chain": "forward", "operations": []}),
    ("post", "reorder", {"chain": "forward", "rules": [{"old_number": 1, "new_number": 2}]}),
])
def test_an_http_error_passes_through(firewall, monkeypatch, method, path, body):
    """No active instance is the session lookup's 400, not a logged 500."""
    client = firewall.client()

    def no_instance(_req):
        raise HTTPException(status_code=400, detail="No active instance")

    monkeypatch.setattr("routers.firewall.family.get_session_vyos_service", no_instance)
    resp = client.request(method, f"/vyos/firewall/ipv4/{path}", json=body)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No active instance"


def test_family_modules_do_not_reimplement_the_stack():
    root = Path(__file__).resolve().parents[1]
    for rel in ("routers/firewall/ipv4.py", "routers/firewall/ipv6.py"):
        assert len((root / rel).read_text().splitlines()) < 20, rel


def test_one_builder_class_serves_both_families():
    """Callers name the family; no per-family builder module or subclass fixes it for them."""
    root = Path(__file__).resolve().parents[1]
    for rel in ("vyos_builders/firewall/ipv4.py", "vyos_builders/firewall/ipv6.py"):
        assert not (root / rel).exists(), rel
    assert "FirewallFamilyBatchBuilder" in FIREWALL_BUILDER_NAMES
    assert not [name for name in FIREWALL_BUILDER_NAMES if "IPv" in name]
    subclasses = [
        f"{info.name}.{name}"
        for info in pkgutil.walk_packages(FIREWALL_BUILDERS_PATH, "vyos_builders.firewall.")
        for name, cls in inspect.getmembers(importlib.import_module(info.name), inspect.isclass)
        if issubclass(cls, FirewallFamilyBatchBuilder) and cls is not FirewallFamilyBatchBuilder
    ]
    assert subclasses == []
    assert {"firewall/ipv4": FirewallFamilyBatchBuilder, "firewall/ipv6": FirewallFamilyBatchBuilder}.items() <= (
        _BUILDER_REGISTRY.items()
    )


def test_the_router_refuses_a_family_outside_the_lab_list():
    family: Any = "ipv5"
    with pytest.raises(ValueError, match="^firewall family must be one of: ipv4, ipv6$"):
        build_router(family)
    assert build_router("ipv6").prefix == "/vyos/firewall/ipv6"


def test_the_router_reads_the_mapper_s_family_list(monkeypatch):
    from routers.firewall import family as router_module
    from vyos_mappers.firewall import family

    assert router_module.FAMILIES is family.FAMILIES == ("ipv4", "ipv6")
    monkeypatch.setattr(router_module, "FAMILIES", ("ipv4",))
    with pytest.raises(ValueError, match="^firewall family must be one of: ipv4$"):
        build_router("ipv6")
