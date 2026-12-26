"""Version allowlists are tables of path methods, never a hand-written set.

A mapper that gates version-only nodes keeps ``_VERSIONED_NODES`` (node ->
the path methods under it) on the shared class, ``versioned_nodes()`` reports
a node only when those methods are on the mapper, and the builder calls the
public ``require_node`` before it reads one. An allowlist written by hand on
a subclass, or one that checks only the set getter, still reports a node
whose delete getter is missing, and the op then fails with ``AttributeError``
(a 500) instead of the ``ValueError`` the routers turn into a 400.

The checks walk every mapper in the project, so a new one cannot skip the
structure.
"""

import ast
import importlib
import inspect
import pkgutil
import re
from pathlib import Path
from typing import Any, Callable, Dict, Iterator, List, Set, Tuple

import pytest

from vyos_builders.firewall.bridge_batch_builder import BridgeFirewallBatchBuilder
from vyos_builders.firewall.groups_batch_builder import FirewallGroupsBatchBuilder
from vyos_builders.interfaces.dummy import DummyInterfaceBuilderMixin
from vyos_builders.ipsec.ipsec_batch_builder import IPSecBatchBuilder
from vyos_mappers.base import BaseFeatureMapper
from vyos_mappers.firewall.bridge import BridgeFirewallMapper
from vyos_mappers.firewall.bridge_versions.v1_5 import BridgeFirewallMapperV1_5
from vyos_mappers.firewall.groups import FirewallGroupsMapper
from vyos_mappers.firewall.groups_versions.v1_5 import FirewallGroupsMapperV1_5
from vyos_mappers.interfaces.dummy import DummyInterfaceMapper
from vyos_mappers.interfaces.dummy_versions.v1_5 import DummyMapper_v1_5
from vyos_mappers.interfaces.geneve import GeneveInterfaceMapper
from vyos_mappers.interfaces.l2tpv3 import L2TPv3InterfaceMapper
from vyos_mappers.interfaces.macsec import MacsecInterfaceMapper
from vyos_mappers.ipsec.ipsec import IPSecMapper
from vyos_mappers.ipsec.ipsec_versions.v1_5 import IPSecMapperV1_5
from vyos_mappers.vrf.vrf import VrfMapper
from vyos_mappers.vrf.vrf_versions.v1_5 import VrfMapperV1_5
from vyos_mappers.vxlan import VxlanMapper

BACKEND = Path(__file__).resolve().parent.parent
MAPPERS = BACKEND / "vyos_mappers"
BUILDERS = BACKEND / "vyos_builders"
ROUTERS = BACKEND / "routers"

ALLOWLIST = "versioned_nodes"
TABLE = "_VERSIONED_NODES"

# Classes that define ``versioned_nodes`` without a path-method table. The
# VRF nodes are whole feature trees run through the global builders, so VRF
# has no path method under them; ``_VERSIONED_FEATURES`` names the trees and
# the builder gates them with ``require_feature``.
EXEMPT = {
    ("vrf/vrf.py", "VrfMapper"),
    ("vrf/vrf_versions/v1_5.py", "VrfMapperV1_5"),
}

# Version subclasses with a public method the shared class lacks and the
# table does not name (#2321). Remove a class here when its table is complete.
INCOMPLETE_TABLES = {
    "BgpMapperV1_5",
    "DHCPServerMapperV1_4",
    "DHCPServerMapperV1_5",
    "L2TPMapperV1_5",
    "LoadBalancingMapperV1_5",
    "LocalRouteMapperV1_5",
    "NAT66MapperV1_5",
    "OspfMapperV1_5",
    "RouteMapMapperV1_5",
    "ServiceMonitoringMapperV1_5",
    "StaticRoutesMapperV1_4",
    "StaticRoutesMapperV1_5",
}


# ----------------------------------------------------------------------------
# Source scan: one set of names in every mapper, builder and router
# ----------------------------------------------------------------------------


def _python_files(*roots: Path) -> Iterator[Path]:
    for root in roots:
        yield from sorted(root.rglob("*.py"))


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


def _mapper_classes() -> Iterator[Tuple[str, str, Set[str]]]:
    for path in _python_files(MAPPERS):
        for node in ast.walk(ast.parse(path.read_text())):
            if isinstance(node, ast.ClassDef):
                yield path.relative_to(MAPPERS).as_posix(), node.name, _class_members(node)


def test_every_allowlist_method_reads_a_table():
    hand_written = sorted(
        (path, name) for path, name, members in _mapper_classes() if ALLOWLIST in members and TABLE not in members
    )
    assert hand_written == sorted(EXEMPT)


def test_the_allowlist_has_one_set_of_names():
    """No ``versioned_interface_nodes``, private ``_require_*node`` or module-level table."""
    other_names = []
    for path in _python_files(MAPPERS, BUILDERS, ROUTERS):
        tree = ast.parse(path.read_text())
        where = path.relative_to(BACKEND).as_posix()
        for node in ast.walk(tree):
            if isinstance(node, ast.FunctionDef) and (
                (re.fullmatch(r"_?versioned_\w*nodes", node.name) and node.name != ALLOWLIST)
                or re.fullmatch(r"_require_\w*node", node.name)
            ):
                other_names.append((where, node.name))
            elif isinstance(node, ast.Attribute) and (
                (re.fullmatch(r"_?versioned_\w*nodes", node.attr) and node.attr != ALLOWLIST)
                or re.fullmatch(r"_require_\w*node", node.attr)
            ):
                other_names.append((where, node.attr))
        for stmt in tree.body:
            targets = stmt.targets if isinstance(stmt, ast.Assign) else [stmt.target] if isinstance(stmt, ast.AnnAssign) else []
            for target in targets:
                if isinstance(target, ast.Name) and re.fullmatch(r"_VERSIONED_\w*NODES", target.id):
                    other_names.append((where, target.id))
    assert other_names == []


def test_the_exempt_vrf_allowlist_has_no_path_methods():
    assert VrfMapper("1.4").versioned_nodes() == frozenset()
    assert VrfMapperV1_5("1.5").versioned_nodes() == frozenset(VrfMapper._VERSIONED_FEATURES.values())
    only_1_5 = [
        name for name, member in vars(VrfMapperV1_5).items() if inspect.isfunction(member) and not hasattr(VrfMapper, name)
    ]
    assert only_1_5 == []
    assert not hasattr(VrfMapper, "require_node")
    assert "mappers[\"vrf\"].require_feature(" in (BUILDERS / "vrf" / "vrf_protocol.py").read_text()


# ----------------------------------------------------------------------------
# Every mapper family: the allowlist follows the table
# ----------------------------------------------------------------------------


def _subclasses(cls: type) -> Iterator[type]:
    for sub in cls.__subclasses__():
        yield sub
        yield from _subclasses(sub)


def _families() -> List[Tuple[Any, List[Any]]]:
    """Every mapper class that owns a table, with its version subclasses."""
    for module in pkgutil.walk_packages([str(MAPPERS)], "vyos_mappers."):
        importlib.import_module(module.name)
    owners = sorted(
        (cls for cls in set(_subclasses(BaseFeatureMapper)) if TABLE in vars(cls)),
        key=lambda cls: (cls.__module__, cls.__name__),
    )
    return [(owner, sorted(set(_subclasses(owner)), key=lambda cls: cls.__name__)) for owner in owners]


FAMILIES = _families()
FAMILY_IDS = [owner.__name__ for owner, _subs in FAMILIES]


def _methods(entry: Any) -> Tuple[str, ...]:
    return (entry,) if isinstance(entry, str) else tuple(entry)


def test_the_walk_finds_the_mapper_families():
    names = set(FAMILY_IDS)
    assert len(names) >= 50
    for cls in (
        IPSecMapper,
        BridgeFirewallMapper,
        FirewallGroupsMapper,
        DummyInterfaceMapper,
        GeneveInterfaceMapper,
        L2TPv3InterfaceMapper,
        MacsecInterfaceMapper,
        VxlanMapper,
    ):
        assert cls.__name__ in names


@pytest.mark.parametrize("owner, subclasses", FAMILIES, ids=FAMILY_IDS)
def test_only_the_shared_class_defines_the_allowlist(owner, subclasses):
    assert ALLOWLIST in vars(owner)
    for sub in subclasses:
        assert ALLOWLIST not in vars(sub), sub.__name__
        assert TABLE not in vars(sub), sub.__name__


@pytest.mark.parametrize("owner, subclasses", FAMILIES, ids=FAMILY_IDS)
def test_a_missing_path_method_takes_its_node_off_the_allowlist(owner, subclasses, monkeypatch):
    table = getattr(owner, TABLE)
    reported: Set[str] = set()
    for cls in [owner, *subclasses]:
        if inspect.isabstract(cls):
            continue
        for node in cls("1.5").versioned_nodes():
            reported.add(node)
            for method in _methods(table[node]):
                with monkeypatch.context() as patch:
                    for holder in cls.__mro__:
                        if method in vars(holder):
                            patch.delattr(holder, method)
                    mapper = cls("1.5")
                    assert node not in mapper.versioned_nodes(), (cls.__name__, node, method)
                    if hasattr(mapper, "require_node"):
                        with pytest.raises(ValueError):
                            mapper.require_node(node)
    assert reported == set(table), "a table row no version reports"


@pytest.mark.parametrize("owner, subclasses", FAMILIES, ids=FAMILY_IDS)
def test_the_table_names_every_method_only_a_version_subclass_has(owner, subclasses):
    listed = {method for entry in getattr(owner, TABLE).values() for method in _methods(entry)}
    for sub in subclasses:
        unlisted = sorted(
            name
            for name, member in vars(sub).items()
            if inspect.isfunction(member) and not name.startswith("_") and not hasattr(owner, name) and name not in listed
        )
        if sub.__name__ in INCOMPLETE_TABLES:
            assert unlisted, f"{sub.__name__} is complete: take it out of INCOMPLETE_TABLES"
        else:
            assert unlisted == [], sub.__name__


def test_incomplete_tables_names_real_classes():
    known = {sub.__name__ for _owner, subs in FAMILIES for sub in subs}
    assert INCOMPLETE_TABLES <= known


# ----------------------------------------------------------------------------
# Builders: every gated path method is a table row
# ----------------------------------------------------------------------------

GATED_BUILDERS: Tuple[Tuple[Any, str], ...] = (
    (IPSecMapper, "ipsec/ipsec_batch_builder.py"),
    (BridgeFirewallMapper, "firewall/bridge_batch_builder.py"),
    (FirewallGroupsMapper, "firewall/groups_batch_builder.py"),
    (DummyInterfaceMapper, "interfaces/dummy.py"),
    (GeneveInterfaceMapper, "interfaces/geneve.py"),
    (L2TPv3InterfaceMapper, "interfaces/l2tpv3.py"),
    (MacsecInterfaceMapper, "interfaces/macsec.py"),
    (VxlanMapper, "vxlan/vxlan_batch_builder.py"),
)
GATES = ("_versioned_path", "_group_path")


def _builder_pairs(builder_file: str) -> Set[Tuple[str, str]]:
    """Every ``(node, path method)`` the builder reads through its gate.

    The bridge builder's ``_group_path(method, ...)`` is the ``group`` node.
    A call whose node or method is not a string literal fails, except the
    forwarding call inside a gate helper itself.
    """
    pairs: Set[Tuple[str, str]] = set()
    tree = ast.parse((BUILDERS / builder_file).read_text())
    functions = [node for node in ast.walk(tree) if isinstance(node, ast.FunctionDef)]
    for function in functions:
        for call in ast.walk(function):
            if not (isinstance(call, ast.Call) and isinstance(call.func, ast.Attribute)):
                continue
            if call.func.attr == "_group_path":
                node, method = ast.Constant("group"), call.args[0]
            elif call.func.attr == "_versioned_path":
                node, method = call.args[0], call.args[1]
            else:
                continue
            literal = (
                isinstance(node, ast.Constant)
                and isinstance(method, ast.Constant)
                and isinstance(node.value, str)
                and isinstance(method.value, str)
            )
            if not literal:
                assert function.name in GATES, f"{builder_file}:{call.lineno} gates a computed name"
                continue
            assert isinstance(node, ast.Constant) and isinstance(method, ast.Constant)
            pairs.add((str(node.value), str(method.value)))
    return pairs


@pytest.mark.parametrize("shared, builder_file", GATED_BUILDERS, ids=[case[1] for case in GATED_BUILDERS])
def test_table_names_every_path_method_the_builder_gates(shared, builder_file):
    listed = {(node, method) for node, entry in getattr(shared, TABLE).items() for method in _methods(entry)}
    assert _builder_pairs(builder_file) == listed
    source = (BUILDERS / builder_file).read_text()
    assert "getattr(self._mapper()" not in source


# ----------------------------------------------------------------------------
# IPsec: each table key reaches the capabilities
# ----------------------------------------------------------------------------

IPSEC_CAPABILITIES: Dict[str, Callable[[Dict[str, Any]], List[Any]]] = {
    "retransmission": lambda f: [f["retransmission_options"]["supported"]],
    "ppk": lambda f: [f["ipsec"]["ppk"], f["site_to_site"]["ppk"], f["remote_access"]["ppk"]],
    "proposal_esn": lambda f: [f["ike_groups"]["esn"], f["esp_groups"]["esn"]],
    "childless": lambda f: [f["site_to_site"]["childless"]],
    "s2s_unique": lambda f: [f["site_to_site"]["unique"]],
    "always_send_cert": lambda f: [f["always_send_cert"]["supported"]],
    "ra_bind": lambda f: [f["remote_access"]["bind"]],
    "ra_childless": lambda f: [f["remote_access"]["childless"]],
    "pool_range": lambda f: [f["pool_range"]["supported"]],
}


def _ipsec_features(version: str) -> Dict[str, Any]:
    return IPSecBatchBuilder(version=version).get_capabilities()["features"]


def test_ipsec_capabilities_read_every_table_key(monkeypatch):
    table = IPSecMapper._VERSIONED_NODES
    assert set(IPSEC_CAPABILITIES) == set(table)
    for node, read in IPSEC_CAPABILITIES.items():
        assert all(read(_ipsec_features("1.5"))), node
        assert not any(read(_ipsec_features("1.4.3"))), node
        with monkeypatch.context() as patch:
            patch.delattr(IPSecMapperV1_5, table[node][0])
            assert not any(read(_ipsec_features("1.5"))), node


# ----------------------------------------------------------------------------
# Ops: a missing path method is a ValueError, not an AttributeError
# ----------------------------------------------------------------------------


def test_ipsec_op_with_a_missing_path_method_is_a_value_error(monkeypatch):
    monkeypatch.delattr(IPSecMapperV1_5, "get_s2s_peer_childless_path")
    builder = IPSecBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match="^ipsec childless is not supported on this device$"):
        builder.delete_s2s_peer_childless("P1")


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


def test_dummy_op_with_a_missing_delete_getter_is_a_value_error(monkeypatch):
    monkeypatch.delattr(DummyMapper_v1_5, "get_mac_path")
    builder = DummyInterfaceBuilderMixin(version="1.5")
    with pytest.raises(ValueError, match="^dummy mac is not supported on this device$"):
        builder.delete_mac("dum0")
    assert builder.get_capabilities()["features"]["mac"]["supported"] is False
