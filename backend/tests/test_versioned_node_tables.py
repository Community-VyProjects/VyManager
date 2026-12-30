"""Version allowlists are tables of path methods, never a hand-written set.

A mapper that gates version-only nodes extends ``VersionedNodeMapper`` and
keeps ``_VERSIONED_NODES`` (node -> the path methods under it) on the shared
class. The base's ``versioned_nodes()`` reports a node only when those methods
are on the mapper, and the builder calls its ``require_node`` before it reads
one. An allowlist written by hand on a subclass, or one that checks only the
set getter, still reports a node whose delete getter is missing, and the op
then fails with ``AttributeError`` (a 500) instead of the ``ValueError`` the
routers turn into a 400.

A mapper whose one path method takes the node as an argument (the ipv4/ipv6
firewall) has no path methods to name; ``ARGUMENT_CHECKED`` names its lists.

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
from vyos_mappers.base import BaseFeatureMapper, VersionedNodeMapper
from vyos_mappers.dhcp_server.dhcp_server import DDNS_SCALAR_FIELDS
from vyos_mappers.dhcpv6_server.dhcpv6_server import SUBNET
from vyos_mappers.dhcpv6_server.dhcpv6_server_versions.v1_5 import DHCPv6ServerMapperV1_5
from vyos_mappers.firewall.bridge import BridgeFirewallMapper
from vyos_mappers.firewall.bridge_versions.v1_5 import BridgeFirewallMapperV1_5
from vyos_mappers.firewall.family import NAMED_CHAIN, FirewallFamilyMapper
from vyos_mappers.firewall.family_versions.v1_4 import FirewallFamilyMapperV1_4
from vyos_mappers.firewall.family_versions.v1_5 import FirewallFamilyMapperV1_5
from vyos_mappers.firewall.groups import FirewallGroupsMapper
from vyos_mappers.firewall.groups_versions.v1_5 import FirewallGroupsMapperV1_5
from vyos_mappers.interfaces.dummy import DummyInterfaceMapper
from vyos_mappers.interfaces.dummy_versions.v1_5 import DummyMapper_v1_5
from vyos_mappers.interfaces.geneve import GeneveInterfaceMapper
from vyos_mappers.interfaces.l2tpv3 import L2TPv3InterfaceMapper
from vyos_mappers.interfaces.macsec import MacsecInterfaceMapper
from vyos_mappers.interfaces.vxlan import VxlanInterfaceMapper
from vyos_mappers.ipsec.ipsec import IPSecMapper
from vyos_mappers.ipsec.ipsec_versions.v1_5 import IPSecMapperV1_5
from vyos_mappers.qos.qos_versions.v1_5 import QoSMapperV1_5
from vyos_mappers.vrf.vrf import VrfMapper
from vyos_mappers.vrf.vrf_versions.v1_5 import VrfMapperV1_5

BACKEND = Path(__file__).resolve().parent.parent
MAPPERS = BACKEND / "vyos_mappers"
BUILDERS = BACKEND / "vyos_builders"
ROUTERS = BACKEND / "routers"

ALLOWLIST = "versioned_nodes"
GATE = "require_node"
TABLE = "_VERSIONED_NODES"
LABEL = "_NODE_LABEL"
ALLOWLIST_NAMES = re.compile(r"_?versioned_\w*nodes")
GATE_NAMES = re.compile(r"_?require_\w*node")
# A second name for ``node in versioned_nodes()``.
MEMBERSHIP_NAMES = re.compile(r"_?(supports|supported|has|is|allows)_\w*node")
BUILDER_GATE = "_versioned_path"

# Classes that define ``versioned_nodes`` without a path-method table. The
# VRF nodes are whole feature trees run through the global builders, so VRF
# has no path method under them; ``_VERSIONED_FEATURES`` names the trees and
# the builder gates them with ``require_feature``.
EXEMPT = {
    ("vrf/vrf.py", "VrfMapper"),
    ("vrf/vrf_versions/v1_5.py", "VrfMapperV1_5"),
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


def test_only_the_base_class_defines_the_allowlist_and_the_gate():
    own = {(path, name) for path, name, members in _mapper_classes() if members & {ALLOWLIST, GATE}}
    assert own == {("base.py", "VersionedNodeMapper")} | EXEMPT


def test_the_allowlist_has_one_set_of_names():
    """No ``versioned_interface_nodes``, ``require_cache_node``, ``supports_node``,
    private gate or module-level table."""
    other_names = []
    for path in _python_files(MAPPERS, BUILDERS, ROUTERS):
        tree = ast.parse(path.read_text())
        where = path.relative_to(BACKEND).as_posix()
        for node in ast.walk(tree):
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                name = node.name
            elif isinstance(node, ast.Attribute):
                name = node.attr
            else:
                continue
            if (
                (ALLOWLIST_NAMES.fullmatch(name) and name != ALLOWLIST)
                or (GATE_NAMES.fullmatch(name) and name != GATE)
                or MEMBERSHIP_NAMES.fullmatch(name)
            ):
                other_names.append((where, name))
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
    assert not hasattr(VrfMapper, GATE)
    with pytest.raises(ValueError, match="^vrf service dhcp-server is not supported on this device$"):
        VrfMapper("1.4").require_feature("dhcp")
    VrfMapperV1_5("1.5").require_feature("dhcp")


# Node lists a version subclass keeps outside ``_VERSIONED_NODES``. One path
# method takes the node as an argument and checks it against the list of its
# chain, scope or policy type, so there is no path method per node that a table
# row could name or that could be missing. The bridge list is the nodes a chain
# lacks; its version-only nodes are in the table. Each entry has the path call
# that reads the list and a list that refuses it; the tests below hold the reason.
Refusal = Tuple[Callable[[Any], List[str]], Any]
NODE_LISTS = re.compile(r"\w*_(nodes|leaves|flags)")
ARGUMENT_CHECKED: Dict[Any, Dict[str, Refusal]] = {
    FirewallFamilyMapperV1_4: {
        "_rule_nodes": (lambda m: m.rule_path("forward", 10, False, "log"), frozenset()),
        "_absent_rule_nodes": (lambda m: m.rule_path("forward", 10, False, "log"), frozenset({"log"})),
    },
    FirewallFamilyMapperV1_5: {
        "_rule_nodes": (lambda m: m.rule_path("forward", 10, False, "log"), frozenset()),
        "_absent_rule_nodes": (lambda m: m.rule_path("forward", 10, False, "log"), frozenset({"log"})),
        "chain_nodes": (lambda m: m.chain_path("forward", False, "description"), frozenset()),
    },
    BridgeFirewallMapperV1_5: {
        "excluded_rule_nodes": (lambda m: m.get_rule_log("forward", 10), frozenset({"log"})),
    },
    DHCPv6ServerMapperV1_5: {
        "option_leaves": (lambda m: m.option_path(SUBNET, ("N", "2001:db8::/64"), "name-server"), ()),
    },
    QoSMapperV1_5: {
        "policy_leaves": (lambda m: m.get_policy_field("cake", "P", "rtt", "10"), {"cake": {}}),
        "policy_flags": (lambda m: m.get_policy_flag("cake", "P", "no-split-gso"), {"cake": ()}),
        "tmg_match_leaves": (lambda m: m.get_tmg_match_field("G", "M", "mark", "1"), {}),
        "tmg_match_flags": (lambda m: m.get_tmg_match_flag("G", "M", "ip/tcp/syn"), ()),
    },
}
ARGUMENT_CHECKED_CASES = [(cls, name) for cls, lists in ARGUMENT_CHECKED.items() for name in lists]


def _with_version(cls: Any) -> Any:
    version = "1.4" if cls is FirewallFamilyMapperV1_4 else "1.5"
    return cls(version, "ipv4") if issubclass(cls, FirewallFamilyMapper) else cls(version)


def test_no_version_subclass_keeps_an_unnamed_node_list():
    shared = {*BaseFeatureMapper.__subclasses__(), *VersionedNodeMapper.__subclasses__()} - {VersionedNodeMapper}
    found = {
        sub: names
        for owner in shared
        for sub in _subclasses(owner)
        if (names := {name for name in vars(sub) if NODE_LISTS.fullmatch(name) and name != ALLOWLIST})
    }
    assert found == {cls: set(lists) for cls, lists in ARGUMENT_CHECKED.items()}


@pytest.mark.parametrize("cls, name", ARGUMENT_CHECKED_CASES)
def test_a_node_off_an_argument_checked_list_is_a_value_error(cls, name, monkeypatch):
    path, refusing = ARGUMENT_CHECKED[cls][name]
    assert path(_with_version(cls))
    assert hasattr(cls.__base__, name), "the shared class has the list too"
    monkeypatch.setattr(cls, name, lambda self, *scope: refusing)
    with pytest.raises(ValueError, match="on this device$"):
        path(_with_version(cls))


@pytest.mark.parametrize("family", ["ipv4", "ipv6"])
def test_the_family_firewall_has_one_path_method_for_every_rule_node(family):
    """Every node either version knows is built by ``rule_path`` where the chain has it, and refused where not."""
    mappers = [FirewallFamilyMapperV1_4("1.4", family), FirewallFamilyMapperV1_5("1.5", family)]
    known = {node for mapper in mappers for node in mapper._rule_nodes()}
    for mapper in mappers:
        added = [name for name in vars(type(mapper)) if not hasattr(FirewallFamilyMapper, name)]
        assert added == [], "a method per node belongs in _VERSIONED_NODES"
        for chain in (*mapper.base_chains(), NAMED_CHAIN):
            is_custom = chain == NAMED_CHAIN
            served = mapper.rule_nodes(chain)
            assert served < known, chain
            for node in known:
                if node in served:
                    assert mapper.rule_path(chain, 10, is_custom, node)[-len(node.split()):] == node.split()
                    continue
                with pytest.raises(ValueError, match=f"rule {node} is not supported on this device$"):
                    mapper.rule_path(chain, 10, is_custom, node)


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
        VxlanInterfaceMapper,
    ):
        assert cls.__name__ in names


def test_every_table_owner_extends_the_base_and_every_child_of_the_base_owns_a_table():
    owners = {owner for owner, _subs in FAMILIES}
    assert owners == set(VersionedNodeMapper.__subclasses__())


@pytest.mark.parametrize("owner, subclasses", FAMILIES, ids=FAMILY_IDS)
def test_only_the_shared_class_has_the_table_and_the_label(owner, subclasses):
    for entry in getattr(owner, TABLE).values():
        for method in _methods(entry):
            assert not hasattr(owner, method), f"{method} is on the shared class: its node is not version-only"
    for sub in subclasses:
        for name in (TABLE, LABEL):
            assert name not in vars(sub), (sub.__name__, name)


@pytest.mark.parametrize("owner, subclasses", FAMILIES, ids=FAMILY_IDS)
def test_every_row_is_a_tuple_of_methods(owner, subclasses):
    for node, methods in getattr(owner, TABLE).items():
        assert isinstance(methods, tuple) and methods, node
        assert len(set(methods)) == len(methods), node


# The words before each node in a refusal. A feature without a row names the node alone.
LABELS: Dict[str, str] = {
    "BondingInterfaceMapper": "bonding {node}",
    "BridgeFirewallMapper": "Bridge firewall rule {node}",
    "BridgeInterfaceMapper": "bridge {node}",
    "ConfigSyncMapper": "config-sync {node}",
    "ConntrackSyncMapper": "conntrack-sync {node}",
    "ContainerMapper": "container {node}",
    "DHCPv6ServerMapper": "dhcpv6-server {node}",
    "DNSForwardingMapper": "dns forwarding {node}",
    "DummyInterfaceMapper": "dummy {node}",
    "EthernetInterfaceMapper": "ethernet {node}",
    "FailoverMapper": "failover {node}",
    "FirewallGlobalOptionsMapper": "firewall global-options {node}",
    "FirewallGroupsMapper": "firewall group {node}",
    "FirewallZonesMapper": "firewall zone {node}",
    "GeneveInterfaceMapper": "geneve {node}",
    "IPSecMapper": "ipsec {node}",
    "IPoEServerMapper": "ipoe-server {node}",
    "InterfaceCatalogMapper": "show interfaces {node}",
    "L2TPMapper": "l2tp {node}",
    "L2TPv3InterfaceMapper": "l2tpv3 {node}",
    "LLDPMapper": "lldp {node}",
    "LocalRouteMapper": "policy local-route/local-route6 rule {node}",
    "MacsecInterfaceMapper": "macsec {node}",
    "NAT66Mapper": "nat66 {node}",
    "NTPMapper": "ntp {node}",
    "NhrpMapper": "nhrp {node}",
    "OpenfabricMapper": "OpenFabric",
    "OpenvpnInterfaceMapper": "openvpn {node}",
    "PPPoEServerMapper": "pppoe-server {node}",
    "PppoeInterfaceMapper": "pppoe {node}",
    "PseudoEthernetInterfaceMapper": "pseudo-ethernet {node}",
    "QoSMapper": "qos {node}",
    "RouteMapMapper": "route-map rule {node}",
    "RouteMapper": "policy route {node}",
    "RouterAdvertMapper": "router-advert {node}",
    "RpkiMapper": "rpki cache {node}",
    "SSHMapper": "ssh {node}",
    "SaltMinionMapper": "Salt Minion",
    "ServiceMonitoringMapper": "service monitoring {node}",
    "StaticRoutesMapper": "protocols static {node}",
    "SuricataMapper": "Suricata",
    "SystemMapper": "system {node}",
    "TrafficEngineeringMapper": "Traffic Engineering",
    "VirtualEthernetInterfaceMapper": "virtual-ethernet {node}",
    "VppInterfaceMapper": "VPP",
    "VxlanInterfaceMapper": "vxlan {node}",
    "WireGuardMapper": "wireguard {node}",
    "WirelessInterfaceMapper": "wireless {node}",
    "WwanInterfaceMapper": "wwan {node}",
}


@pytest.mark.parametrize("owner, subclasses", FAMILIES, ids=FAMILY_IDS)
def test_a_refused_node_is_named_by_the_feature_label(owner, subclasses):
    label = LABELS.get(owner.__name__, "{node}")
    mapper = next(cls for cls in (owner, *subclasses) if not inspect.isabstract(cls))("1.4")
    absent = "a {node} no version has"
    with pytest.raises(ValueError) as refused:
        mapper.require_node(absent)
    assert str(refused.value) == f"{label.replace('{node}', absent)} is not supported on this device"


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
        assert unlisted == [], sub.__name__


def test_the_pinned_rows_name_real_classes_and_builders():
    assert set(LABELS) <= set(FAMILY_IDS)
    assert set(COMPUTED_GATES) <= set(_gating_builder_files())


def test_a_mapper_without_a_table_has_no_version_only_method():
    """A path method only a version subclass has needs the table, so its shared class extends the base."""
    unlisted = [
        (sub.__name__, name)
        for shared in BaseFeatureMapper.__subclasses__()
        if shared is not VersionedNodeMapper and TABLE not in vars(shared)
        for sub in _subclasses(shared)
        for name, member in vars(sub).items()
        if inspect.isfunction(member) and not name.startswith("_") and not hasattr(shared, name)
    ]
    assert unlisted == []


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
    (VxlanInterfaceMapper, "interfaces/vxlan.py"),
)
# Builder ops whose gate call builds the node name, with every node it can
# name; each one is read below so the list cannot grow unseen. DHCP server
# gates ``dynamic-dns-update <kind>`` and its scalar leaves by an f-string node.
DDNS_DOMAINS = tuple(f"dynamic-dns-update {kind}" for kind in ("forward-domain", "reverse-domain"))
DDNS_SCALARS = tuple(f"dynamic-dns-update {field}" for field in DDNS_SCALAR_FIELDS)
COMPUTED_GATES: Dict[str, Dict[str, Tuple[str, ...]]] = {
    "dhcp_server/dhcp_server_batch_builder.py": {
        "delete_ddns_domain": DDNS_DOMAINS,
        "delete_ddns_domain_dns_server": DDNS_DOMAINS,
        "delete_ddns_domain_dns_server_port": DDNS_DOMAINS,
        "delete_ddns_domain_key_name": DDNS_DOMAINS,
        "delete_ddns_scalar": DDNS_SCALARS,
        "set_ddns_domain": DDNS_DOMAINS,
        "set_ddns_domain_dns_server_address": DDNS_DOMAINS,
        "set_ddns_domain_dns_server_port": DDNS_DOMAINS,
        "set_ddns_domain_key_name": DDNS_DOMAINS,
        "set_ddns_scalar": DDNS_SCALARS,
    },
}


Source = Tuple[str, Any]  # ("value", text) or ("parameter", position in a call)


def _text(expression: ast.expr, module: Any) -> Any:
    """The string an argument stands for: a literal, or a module constant
    (``VPP_NODE``, ``mapper_module.NODE``). None when it is computed."""
    if isinstance(expression, ast.Constant):
        value: Any = expression.value
    elif isinstance(expression, ast.Name):
        value = getattr(module, expression.id, None)
    elif isinstance(expression, ast.Attribute) and isinstance(expression.value, ast.Name):
        value = getattr(getattr(module, expression.value.id, None), expression.attr, None)
    else:
        value = None
    return value if isinstance(value, str) else None


def _forwarding_gates(functions: List[ast.FunctionDef], module: Any) -> Dict[str, Tuple[Source, Source]]:
    """Helpers that hand their own parameters on to ``_versioned_path`` as the
    node or the method (the bridge and NAT66 ``_group_path``):
    helper name -> where a call to it carries the node and the method."""
    helpers: Dict[str, Tuple[Source, Source]] = {}
    for function in functions:
        if function.name == BUILDER_GATE:
            continue
        parameters = [argument.arg for argument in function.args.args][1:]
        for call in ast.walk(function):
            if not (isinstance(call, ast.Call) and isinstance(call.func, ast.Attribute) and call.func.attr == BUILDER_GATE):
                continue
            sources: List[Source] = []
            for argument in call.args[:2]:
                if isinstance(argument, ast.Name) and argument.id in parameters:
                    sources.append(("parameter", parameters.index(argument.id)))
                elif _text(argument, module) is not None:
                    sources.append(("value", _text(argument, module)))
            if len(sources) == 2 and any(kind == "parameter" for kind, _where in sources):
                helpers[function.name] = (sources[0], sources[1])
    return helpers


def _gated_reads(builder_file: str) -> Tuple[Set[Tuple[str, str]], Dict[str, Any]]:
    """Every ``(node, path method)`` the builder reads through its gate, and
    the ops whose gate call computes the node, each with the path method it
    reads (None when that is computed too)."""
    module = importlib.import_module("vyos_builders." + builder_file.removesuffix(".py").replace("/", "."))
    pairs: Set[Tuple[str, str]] = set()
    computed: Dict[str, Any] = {}
    tree = ast.parse((BUILDERS / builder_file).read_text())
    functions = [node for node in ast.walk(tree) if isinstance(node, ast.FunctionDef)]
    helpers = _forwarding_gates(functions, module)
    for function in functions:
        if function.name == BUILDER_GATE or function.name in helpers:
            continue
        for call in ast.walk(function):
            if not (isinstance(call, ast.Call) and isinstance(call.func, ast.Attribute)):
                continue
            if call.func.attr in helpers:
                found = [
                    _text(call.args[where], module) if kind == "parameter" else where
                    for kind, where in helpers[call.func.attr]
                ]
            elif call.func.attr == BUILDER_GATE:
                found = [_text(call.args[0], module), _text(call.args[1], module)]
            else:
                continue
            if None in found:
                assert function.name not in computed, "one computed gate call per op"
                computed[function.name] = found[1]
            else:
                pairs.add((found[0], found[1]))
    return pairs, computed


def _builder_pairs(builder_file: str) -> Set[Tuple[str, str]]:
    pairs, computed = _gated_reads(builder_file)
    assert computed == {}, "a gate call with a computed name"
    return pairs


@pytest.mark.parametrize("shared, builder_file", GATED_BUILDERS, ids=[case[1] for case in GATED_BUILDERS])
def test_table_names_every_path_method_the_builder_gates(shared, builder_file):
    listed = {(node, method) for node, entry in getattr(shared, TABLE).items() for method in _methods(entry)}
    assert _builder_pairs(builder_file) == listed


def _table_owner(builder_file: str) -> Any:
    """The table owner a builder file gates on: ``x/x_batch_builder.py`` and
    ``interfaces/x.py`` read ``vyos_mappers.x.x`` and ``vyos_mappers.interfaces.x``."""
    path = Path(builder_file)
    module = ".".join(("vyos_mappers", *path.parent.parts, path.stem.removesuffix("_batch_builder")))
    owners = [owner for owner, _subs in FAMILIES if owner.__module__ == module]
    assert len(owners) == 1, f"{builder_file}: no single table owner in {module}"
    return owners[0]


def _gating_builder_files() -> List[str]:
    return [
        path.relative_to(BUILDERS).as_posix()
        for path in _python_files(BUILDERS)
        if re.search(r"self\._versioned_path\(", path.read_text())
    ]


@pytest.mark.parametrize("builder_file", _gating_builder_files())
def test_every_gated_method_of_every_builder_is_a_table_row(builder_file):
    owner = _table_owner(builder_file)
    table = getattr(owner, TABLE)
    listed = {(node, method) for node, entry in table.items() for method in _methods(entry)}
    gated, computed = _gated_reads(builder_file)
    nodes_of = COMPUTED_GATES.get(builder_file, {})
    assert set(computed) == set(nodes_of), builder_file
    gated |= {(node, method) for op, method in computed.items() for node in nodes_of[op]}
    assert {node for node, _method in gated} <= set(table)
    assert sorted(gated - listed) == []


def test_every_builder_gates_through_versioned_path():
    """``require_node`` is called only inside ``_versioned_path(self, node, method, ...)``,
    and no builder reads a mapper method by a literal name beside it."""
    offenders = []
    for path in _python_files(BUILDERS):
        where = path.relative_to(BACKEND).as_posix()
        for function in ast.walk(ast.parse(path.read_text())):
            if not isinstance(function, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            for call in ast.walk(function):
                if not isinstance(call, ast.Call):
                    continue
                if isinstance(call.func, ast.Attribute) and call.func.attr == GATE:
                    parameters = [argument.arg for argument in function.args.args]
                    if function.name != BUILDER_GATE or parameters[:3] != ["self", "node", "method"]:
                        offenders.append((where, function.name, GATE))
                elif (
                    isinstance(call.func, ast.Name)
                    and call.func.id == "getattr"
                    and len(call.args) >= 2
                    and isinstance(call.args[1], ast.Constant)
                    and str(call.args[1].value).startswith("get_")
                ):
                    offenders.append((where, function.name, f"getattr {call.args[1].value}"))
    assert offenders == []


# ----------------------------------------------------------------------------
# IPsec: each table key reaches the capabilities
# ----------------------------------------------------------------------------

IPSEC_CAPABILITIES: Dict[str, Callable[[Dict[str, Any]], List[Any]]] = {
    "retransmission": lambda f: [f["retransmission_options"]["supported"]],
    "ppk": lambda f: [f["ipsec"]["ppk"], f["site_to_site"]["ppk"], f["remote_access"]["ppk"]],
    "proposal_esn": lambda f: [f["ike_groups"]["esn"], f["esp_groups"]["esn"]],
    "childless": lambda f: [f["site_to_site"]["childless"], f["site_to_site"]["childless_values"]],
    "s2s_unique": lambda f: [f["site_to_site"]["unique"], f["site_to_site"]["unique_values"]],
    "always_send_cert": lambda f: [f["always_send_cert"]["supported"]],
    "ra_bind": lambda f: [f["remote_access"]["bind"]],
    "ra_childless": lambda f: [f["remote_access"]["childless"], f["remote_access"]["childless_values"]],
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
