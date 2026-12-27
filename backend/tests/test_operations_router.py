"""GET /vyos/operations/<feature>: the batch vocabulary a generic client reads."""

import ast
import asyncio
import inspect
from pathlib import Path
from typing import cast

import pytest
from fastapi import Request

from batch_dispatch import INTERNAL_BUILDER_METHODS, resolve_batch_method
from routers.operations.operations import (
    _BUILDER_REGISTRY,
    _INTERFACE_BUILDERS,
    _SUBJECT_FIELDS,
    get_feature_operations,
    list_discoverable_features,
)
from vyos_builders.interfaces import BondingInterfaceBuilderMixin

INTERFACE_ROUTERS = Path(__file__).resolve().parents[1] / "routers" / "interfaces"


def _vocabulary(feature: str) -> dict:
    return asyncio.run(get_feature_operations(feature, cast(Request, None)))


def _builder_ops(builder_cls: type) -> set[str]:
    return {
        name
        for name, _ in inspect.getmembers(builder_cls, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_")) and name not in INTERNAL_BUILDER_METHODS
    }


def _posts_batch(func: ast.AST) -> bool:
    """True for a handler decorated ``@router.post("/batch", ...)``."""
    return any(
        isinstance(decorator, ast.Call)
        and isinstance(decorator.func, ast.Attribute)
        and decorator.func.attr == "post"
        and bool(decorator.args)
        and isinstance(decorator.args[0], ast.Constant)
        and decorator.args[0].value == "/batch"
        for decorator in getattr(func, "decorator_list", [])
    )


def _interface_batch_routers() -> dict[str, str]:
    """slug -> builder class name, for each interface router's POST /batch handler.

    Read from the router source: the handler builds ``batch = <Builder>(...)``
    and hands it to ``run_interface_batch``. A batch handler of another shape
    fails here, so a new interface router cannot skip the vocabulary.
    """
    found: dict[str, str] = {}
    for path in sorted(INTERFACE_ROUTERS.glob("*.py")):
        tree = ast.parse(path.read_text())
        handlers = [node for node in ast.walk(tree) if _posts_batch(node)]
        if not handlers:
            continue
        assert len(handlers) == 1, path.name
        handler = handlers[0]
        names = {node.id for node in ast.walk(handler) if isinstance(node, ast.Name)}
        assert "run_interface_batch" in names, path.name
        prefixes: list[str] = []
        for node in ast.walk(tree):
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == "APIRouter":
                for keyword in node.keywords:
                    value = keyword.value
                    if keyword.arg == "prefix" and isinstance(value, ast.Constant) and isinstance(value.value, str):
                        prefixes.append(value.value)
        assert len(prefixes) == 1 and prefixes[0].startswith("/vyos/"), path.name
        builders: list[str] = []
        for node in ast.walk(handler):
            if not isinstance(node, ast.Assign):
                continue
            targets = [target.id for target in node.targets if isinstance(target, ast.Name)]
            call = node.value
            if targets == ["batch"] and isinstance(call, ast.Call) and isinstance(call.func, ast.Name):
                builders.append(call.func.id)
        assert len(builders) == 1, path.name
        found[prefixes[0].removeprefix("/vyos/")] = builders[0]
    return found


def test_bonding_vocabulary_lists_every_builder_op():
    body = _vocabulary("bonding")
    assert body["subject_field"] == "interface"
    listed = {row["op"] for row in body["operations"]}
    assert _builder_ops(BondingInterfaceBuilderMixin) <= listed
    pd = {row["op"]: row for row in body["operations"]}["set_vif_c_dhcpv6_options_pd_interface_address"]
    assert pd["arg_count"] == 6


def test_firewall_groups_vocabulary_names_the_subject():
    body = _vocabulary("firewall/groups")
    assert body["subject_field"] == "group_name"
    rows = {row["op"]: row for row in body["operations"]}
    assert rows["set_address_group_address"]["args"] == ["group_name", "address"]


@pytest.mark.parametrize("feature", sorted(_SUBJECT_FIELDS))
def test_subject_feature_vocabulary_lists_every_builder_op(feature):
    listed = {row["op"] for row in _vocabulary(feature)["operations"]}
    assert _builder_ops(_BUILDER_REGISTRY[feature]) <= listed


@pytest.mark.parametrize("feature", sorted(_BUILDER_REGISTRY))
def test_vocabulary_lists_only_ops_the_dispatch_resolves(feature):
    """A builder's own internal names (restore_rule) are a 400 in the batch route."""
    builder_cls = _BUILDER_REGISTRY[feature]
    for row in _vocabulary(feature)["operations"]:
        assert resolve_batch_method(builder_cls, row["op"]) is getattr(builder_cls, row["op"])


def test_vocabulary_leaves_out_a_builders_internal_methods():
    assert callable(getattr(_BUILDER_REGISTRY["firewall/ipv4"], "restore_rule"))
    assert "restore_rule" not in {row["op"] for row in _vocabulary("firewall/ipv4")["operations"]}
    assert "reorder_conntrack_rules" not in {row["op"] for row in _vocabulary("system")["operations"]}


def test_every_interface_batch_router_is_discoverable():
    routers = _interface_batch_routers()
    assert len(routers) >= 19
    assert {slug: builder.__name__ for slug, builder in _INTERFACE_BUILDERS.items()} == routers
    features = asyncio.run(list_discoverable_features(cast(Request, None)))["features"]
    assert set(routers) <= set(features)


@pytest.mark.parametrize("feature", sorted(_INTERFACE_BUILDERS))
def test_interface_vocabulary_binds_the_interface_first(feature):
    """run_interface_batch passes the interface by position, so every op needs a first parameter."""
    body = _vocabulary(feature)
    assert body["subject_field"] == "interface"
    assert body["operations"]
    assert [row["op"] for row in body["operations"] if row["arg_count"] < 1] == []
