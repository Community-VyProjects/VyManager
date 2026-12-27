"""GET /vyos/operations/<feature>: the batch vocabulary a generic client reads."""

import ast
import asyncio
import inspect
from pathlib import Path
from typing import cast

import pytest
from fastapi import Request

import batch_dispatch
from batch_dispatch import internal_builder_methods, resolve_batch_method
from routers.operations import operations
from routers.operations.operations import (
    _BUILDER_REGISTRY,
    _INTERFACE_BUILDERS,
    _SUBJECT_FIELDS,
    _public_operations,
    get_feature_operations,
    list_discoverable_features,
)
from vyos_builders.interfaces import BondingInterfaceBuilderMixin

ROUTERS = Path(__file__).resolve().parents[1] / "routers"

# A subject the source scan below cannot read off the handler, with the reason.
PINNED_SUBJECTS = {
    # The handler passes ``op.item_name`` when the op carries one, else ``request.item_name``.
    "load-balancing": "item_name",
}


def _vocabulary(feature: str) -> dict:
    return asyncio.run(get_feature_operations(feature, cast(Request, None)))


def _builder_ops(builder_cls: type) -> set[str]:
    """Every public function of the builder that is not one of its internal names."""
    internal = internal_builder_methods(builder_cls)
    return {
        name
        for name, _ in inspect.getmembers(builder_cls, inspect.isfunction)
        if not name.startswith("_") and name not in internal
    }


def _posts_batch(func: ast.AST) -> bool:
    """True for a handler whose route decorator is a POST naming ``/batch``."""
    for decorator in getattr(func, "decorator_list", []):
        if not (isinstance(decorator, ast.Call) and isinstance(decorator.func, ast.Attribute)):
            continue
        if decorator.func.attr != "post":
            continue
        values = [*decorator.args, *(keyword.value for keyword in decorator.keywords)]
        if any(isinstance(value, ast.Constant) and value.value == "/batch" for value in values):
            return True
    return False


def _slug(tree: ast.AST, path: Path) -> str:
    prefixes: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == "APIRouter":
            for keyword in node.keywords:
                value = keyword.value
                if keyword.arg == "prefix" and isinstance(value, ast.Constant) and isinstance(value.value, str):
                    prefixes.append(value.value)
    assert len(prefixes) == 1 and prefixes[0].startswith("/vyos/"), path
    return prefixes[0].removeprefix("/vyos/")


def _calls(tree: ast.AST, name: str) -> list[ast.Call]:
    return [
        node
        for node in ast.walk(tree)
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == name
    ]


def _references(tree: ast.AST, name: str) -> bool:
    return any(isinstance(node, ast.Name) and node.id == name for node in ast.walk(tree))


def _interface_batch_routers() -> dict[str, str]:
    """slug -> builder class name, for every router that uses ``run_interface_batch``.

    Read from the router source: the POST /batch handler builds
    ``batch = <Builder>(...)`` and hands it to ``run_interface_batch``. A file
    that uses the helper in another shape fails here, so a new interface
    router cannot skip the vocabulary.
    """
    found: dict[str, str] = {}
    for path in sorted(ROUTERS.rglob("*.py")):
        tree = ast.parse(path.read_text())
        if not _references(tree, "run_interface_batch"):
            continue
        handlers = [node for node in ast.walk(tree) if _posts_batch(node)]
        assert len(handlers) == 1, path
        handler = handlers[0]
        assert _references(handler, "run_interface_batch"), path
        builders: list[str] = []
        for node in ast.walk(handler):
            if not isinstance(node, ast.Assign):
                continue
            targets = [target.id for target in node.targets if isinstance(target, ast.Name)]
            call = node.value
            if targets == ["batch"] and isinstance(call, ast.Call) and isinstance(call.func, ast.Name):
                builders.append(call.func.id)
        assert len(builders) == 1, path
        found[_slug(tree, path)] = builders[0]
    return found


def _single_subject_routers() -> tuple[dict[str, str], set[str]]:
    """Routers whose only dispatch is one item call with no ``bound``: (slug -> body field, unread slugs).

    Read from the router source: the file calls ``call_item_batch_op`` once,
    with no ``bound``, and uses no other dispatch helper, so the item is the
    first argument of every op. When the POST /batch handler passes
    ``<body parameter>.<field>`` as the item, that field is the subject; any
    other item expression cannot be read here and the slug is returned as
    unread.
    """
    found: dict[str, str] = {}
    unread: set[str] = set()
    for path in sorted(ROUTERS.rglob("*.py")):
        tree = ast.parse(path.read_text())
        calls = _calls(tree, "call_item_batch_op")
        if len(calls) != 1 or _references(tree, "call_comma_batch_op"):
            continue
        call = calls[0]
        if any(keyword.arg == "bound" for keyword in call.keywords):
            continue
        slug = _slug(tree, path)
        handlers = [node for node in ast.walk(tree) if _posts_batch(node)]
        item = call.args[2] if len(call.args) > 2 else None
        if (
            len(handlers) == 1
            and isinstance(handlers[0], ast.AsyncFunctionDef)
            and any(node is call for node in ast.walk(handlers[0]))
            and isinstance(item, ast.Attribute)
            and isinstance(item.value, ast.Name)
            and item.value.id in {arg.arg for arg in handlers[0].args.args}
        ):
            found[slug] = item.attr
        else:
            unread.add(slug)
    return found, unread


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


@pytest.mark.parametrize("feature", sorted(_SUBJECT_FIELDS))
def test_subject_feature_binds_a_first_parameter_of_every_op(feature):
    """The subject is passed by position, so an op with no parameter could not take it."""
    assert [name for name, _, params in _public_operations(_BUILDER_REGISTRY[feature]) if not params] == []


@pytest.mark.parametrize("feature", sorted(_BUILDER_REGISTRY))
def test_vocabulary_reads_only_ops_the_dispatch_resolves(feature):
    """Before the argument cap: a builder's own internal names (restore_rule) are a 400 in the batch route."""
    builder_cls = _BUILDER_REGISTRY[feature]
    for name, method, _ in _public_operations(builder_cls):
        assert resolve_batch_method(builder_cls, name) is method


def test_vocabulary_leaves_out_a_builders_internal_methods(monkeypatch):
    def names(feature: str) -> set[str]:
        return {name for name, _, _ in _public_operations(_BUILDER_REGISTRY[feature])}

    assert "restore_rule" not in names("firewall/ipv4")
    assert "restore_rule" not in names("as-path-list")
    assert "reorder_conntrack_rules" not in names("system")
    assert "reorder_conntrack_rules" not in {row["op"] for row in _vocabulary("system")["operations"]}

    # The shared denylist alone would list them: the builder's own names are what hides them.
    monkeypatch.setattr(operations, "internal_builder_methods", lambda _builder: batch_dispatch.INTERNAL_BUILDER_METHODS)
    assert "restore_rule" in names("firewall/ipv4")
    assert "reorder_conntrack_rules" in {row["op"] for row in _vocabulary("system")["operations"]}


def test_every_interface_batch_router_is_discoverable():
    routers = _interface_batch_routers()
    assert len(routers) >= 19
    assert {slug: builder.__name__ for slug, builder in _INTERFACE_BUILDERS.items()} == routers
    features = asyncio.run(list_discoverable_features(cast(Request, None)))["features"]
    assert set(routers) <= set(features)


@pytest.mark.parametrize("feature", sorted(_INTERFACE_BUILDERS))
def test_interface_vocabulary_binds_the_interface_first(feature):
    body = _vocabulary(feature)
    assert body["subject_field"] == "interface"
    assert body["operations"]
    # VPP names the interface ``name``; run_interface_batch binds it by position.
    first = "name" if feature == "vpp" else "interface"
    assert [row["op"] for row in body["operations"] if row["args"][:1] != [first]] == []


def test_subject_fields_are_the_fields_the_handlers_bind():
    """Every registered single-subject router names its field, and no entry lacks a handler that binds it."""
    scanned, unread = _single_subject_routers()
    assert scanned["vpn/l2tp"] == "item_name" and scanned["failover"] == "destination"
    registered = {slug: field for slug, field in scanned.items() if slug in _BUILDER_REGISTRY}
    assert len(registered) >= 11
    # A registered router whose item the scan cannot read is pinned by hand, and only those are.
    assert {slug for slug in unread if slug in _BUILDER_REGISTRY} == set(PINNED_SUBJECTS)
    assert _SUBJECT_FIELDS == {
        **registered,
        **PINNED_SUBJECTS,
        **dict.fromkeys(_interface_batch_routers(), "interface"),
    }


def test_only_vrf_resolves_ops_the_vocabulary_cannot_list():
    """``_public_operations`` reads class functions, so ops a builder resolves in ``__getattr__`` are not served.

    VRF is the one registered builder that does (its per-protocol ops); a
    second one must be listed here, not found missing by a client.
    """
    dynamic = {
        slug
        for slug, builder_cls in _BUILDER_REGISTRY.items()
        if any("__getattr__" in vars(base) for base in builder_cls.__mro__)
    }
    assert dynamic == {"vrf"}
    assert "set_vrf_description" in {row["op"] for row in _vocabulary("vrf")["operations"]}


@pytest.mark.parametrize(
    ("feature", "op", "args"),
    [
        ("failover", "delete_dhcp_interface_check_target_interface", ["destination", "dhcp_interface", "target"]),
        ("firewall/zones", "set_zone_from_firewall_name", ["zone_name", "from_zone", "ruleset"]),
        ("high-availability", "set_virtual_server_real_server_health_check_script", ["name", "real_server", "script"]),
        ("nat66", "set_destination_rule_source_group", ["rule_number", "group_type", "value"]),
        ("pppoe-server", "set_ipv6_pool_prefix_mask", ["name", "prefix", "mask"]),
        ("system", "delete_conntrack_log_event", ["scope", "event", "protocol"]),
        ("vpn/l2tp", "set_client_ipv6_pool_prefix_mask", ["pool", "prefix", "mask"]),
    ],
)
def test_subject_feature_lists_ops_past_two_arguments(feature, op, args):
    rows = {row["op"]: row for row in _vocabulary(feature)["operations"]}
    assert rows[op]["args"] == args
    assert rows[op]["arg_count"] == 3
