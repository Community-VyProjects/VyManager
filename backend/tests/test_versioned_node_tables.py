"""Version allowlists are tables of path methods, never a hand-written set.

A mapper that gates version-only nodes keeps ``_VERSIONED_NODES`` (node ->
every path method under it) on the shared class, and ``versioned_nodes()``
reports a node only when all of those methods are on the mapper. A subclass
that returned its own set could report a node whose path method is missing,
and the op would then fail with ``AttributeError`` (a 500) instead of the
``ValueError`` the routers turn into a 400.
"""

import ast
from pathlib import Path
from typing import Dict, Set, Tuple, Type

import pytest

from vyos_builders.base import BatchBuilder
from vyos_builders.firewall.bridge_batch_builder import BridgeFirewallBatchBuilder
from vyos_builders.firewall.groups_batch_builder import FirewallGroupsBatchBuilder
from vyos_builders.ipsec.ipsec_batch_builder import IPSecBatchBuilder
from vyos_mappers.base import BaseFeatureMapper
from vyos_mappers.firewall.bridge import BridgeFirewallMapper
from vyos_mappers.firewall.bridge_versions.v1_5 import BridgeFirewallMapperV1_5
from vyos_mappers.firewall.groups import FirewallGroupsMapper
from vyos_mappers.firewall.groups_versions.v1_5 import FirewallGroupsMapperV1_5
from vyos_mappers.ipsec.ipsec import IPSecMapper
from vyos_mappers.ipsec.ipsec_versions.v1_5 import IPSecMapperV1_5
from vyos_mappers.vrf.vrf import VrfMapper
from vyos_mappers.vrf.vrf_versions.v1_5 import VrfMapperV1_5

BACKEND = Path(__file__).resolve().parent.parent
MAPPERS = BACKEND / "vyos_mappers"
BUILDERS = BACKEND / "vyos_builders"

# Classes that define ``versioned_nodes`` without a path-method table. The
# VRF nodes are whole feature trees run through the global builders, so they
# have no path method of their own; ``_VERSIONED_FEATURES`` names them.
EXEMPT = {
    ("vrf/vrf.py", "VrfMapper"),
    ("vrf/vrf_versions/v1_5.py", "VrfMapperV1_5"),
}


def _class_members(cls: ast.ClassDef) -> Set[str]:
    names: Set[str] = set()
    for stmt in cls.body:
        if isinstance(stmt, ast.FunctionDef):
            names.add(stmt.name)
        elif isinstance(stmt, ast.AnnAssign) and isinstance(stmt.target, ast.Name):
            names.add(stmt.target.id)
        elif isinstance(stmt, ast.Assign):
            names.update(target.id for target in stmt.targets if isinstance(target, ast.Name))
    return names


def _mapper_classes():
    for path in sorted(MAPPERS.rglob("*.py")):
        tree = ast.parse(path.read_text())
        for node in ast.walk(tree):
            if isinstance(node, ast.ClassDef):
                yield path.relative_to(MAPPERS).as_posix(), node.name, _class_members(node)


def test_every_versioned_nodes_method_reads_a_table():
    hand_written = sorted(
        (path, name)
        for path, name, members in _mapper_classes()
        if "versioned_nodes" in members and "_VERSIONED_NODES" not in members
    )
    assert hand_written == sorted(EXEMPT)


def test_no_mapper_keeps_a_private_require_node():
    private = sorted((path, name) for path, name, members in _mapper_classes() if "_require_node" in members)
    assert private == []
    callers = sorted(
        path.relative_to(BACKEND).as_posix()
        for root in (MAPPERS, BUILDERS, BACKEND / "routers")
        for path in root.rglob("*.py")
        if "._require_node(" in path.read_text()
    )
    assert callers == []


def test_the_exempt_vrf_allowlist_has_no_path_methods():
    assert VrfMapper("1.4").versioned_nodes() == frozenset()
    assert VrfMapperV1_5("1.5").versioned_nodes() == frozenset(VrfMapper._VERSIONED_FEATURES.values())


CASES: Tuple[Tuple[Type[BaseFeatureMapper], Type[BaseFeatureMapper], Type[BatchBuilder], str, str], ...] = (
    (IPSecMapper, IPSecMapperV1_5, IPSecBatchBuilder, "ipsec/ipsec_batch_builder.py", "ipsec"),
    (
        BridgeFirewallMapper,
        BridgeFirewallMapperV1_5,
        BridgeFirewallBatchBuilder,
        "firewall/bridge_batch_builder.py",
        "firewall_bridge",
    ),
    (
        FirewallGroupsMapper,
        FirewallGroupsMapperV1_5,
        FirewallGroupsBatchBuilder,
        "firewall/groups_batch_builder.py",
        "firewall_groups",
    ),
)
IDS = [case[4] for case in CASES]


def _table(shared: Type[BaseFeatureMapper]) -> Dict[str, Tuple[str, ...]]:
    return getattr(shared, "_VERSIONED_NODES")


def _builder_pairs(builder_file: str) -> Set[Tuple[str, str]]:
    """Every ``(node, path method)`` the builder reads through its gate.

    The bridge builder's ``_group_path(method, ...)`` is the ``group`` node.
    """
    pairs: Set[Tuple[str, str]] = set()
    tree = ast.parse((BUILDERS / builder_file).read_text())
    for call in ast.walk(tree):
        if not (isinstance(call, ast.Call) and isinstance(call.func, ast.Attribute)):
            continue
        if call.func.attr == "_group_path":
            node, method = ast.Constant("group"), call.args[0]
        elif call.func.attr == "_versioned_path":
            node, method = call.args[0], call.args[1]
        else:
            continue
        if not (isinstance(node, ast.Constant) and isinstance(method, ast.Constant)):
            continue
        if isinstance(node.value, str) and isinstance(method.value, str):
            pairs.add((node.value, method.value))
    return pairs


@pytest.mark.parametrize("shared, subclass, _builder, _builder_file, _key", CASES, ids=IDS)
def test_versioned_nodes_follow_the_table(shared, subclass, _builder, _builder_file, _key):
    table = _table(shared)
    assert table
    assert "versioned_nodes" not in vars(subclass)
    assert shared("1.4").versioned_nodes() == frozenset()
    assert subclass("1.5").versioned_nodes() == frozenset(table)
    for node, methods in table.items():
        assert methods, node
        for method in methods:
            assert method in vars(subclass), (node, method)
            assert not hasattr(shared, method), (node, method)


@pytest.mark.parametrize("shared, _subclass, _builder, builder_file, _key", CASES, ids=IDS)
def test_table_names_every_path_method_the_builder_gates(shared, _subclass, _builder, builder_file, _key):
    listed = {(node, method) for node, methods in _table(shared).items() for method in methods}
    assert _builder_pairs(builder_file) == listed


@pytest.mark.parametrize("shared, subclass, _builder, _builder_file, _key", CASES, ids=IDS)
def test_a_missing_path_method_takes_its_node_off_the_allowlist(shared, subclass, _builder, _builder_file, _key, monkeypatch):
    for node, methods in _table(shared).items():
        for method in methods:
            with monkeypatch.context() as patch:
                patch.delattr(subclass, method)
                mapper = subclass("1.5")
                assert node not in mapper.versioned_nodes(), (node, method)
                with pytest.raises(ValueError, match=f" {node} is not supported on this device$"):
                    getattr(mapper, "require_node")(node)


def test_ipsec_op_with_a_missing_path_method_is_a_value_error(monkeypatch):
    monkeypatch.delattr(IPSecMapperV1_5, "get_s2s_peer_childless_path")
    builder = IPSecBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match="^ipsec childless is not supported on this device$"):
        builder.delete_s2s_peer_childless("P1")
    assert builder.get_capabilities()["features"]["site_to_site"]["childless"] is False


def test_bridge_firewall_op_with_a_missing_path_method_is_a_value_error(monkeypatch):
    monkeypatch.delattr(BridgeFirewallMapperV1_5, "get_rule_state")
    builder = BridgeFirewallBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match="^Bridge firewall rule state is not supported on this device$"):
        builder.delete_rule_state("forward", 10, "new")


def test_firewall_groups_op_with_a_missing_path_method_is_a_value_error(monkeypatch):
    monkeypatch.delattr(FirewallGroupsMapperV1_5, "get_remote_group_url_path")
    builder = FirewallGroupsBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match="^firewall group remote-group is not supported on this device$"):
        builder.delete_remote_group_url("G1")
    assert "remote-group" not in FirewallGroupsMapperV1_5("1.5").supported_group_types()
