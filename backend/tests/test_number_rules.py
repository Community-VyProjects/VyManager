"""Project-wide locks for the two number rules of ``vyos_builders.value_checks`` (#2310).

``number`` is the rule of a number an op writes: a plain decimal, no leading
zero. ``stored_number`` is the rule of a number that names what may already be
on the router (a numeric tag in a path, a leaf that picks such a tag, the value
a delete of a ``multi:`` leaf names): the CLI stores ``010`` as its own node
beside ``10``, so leading zeros are taken. Which rule a value gets is a
decision per value, so the lenient one is locked by hand-kept tables.

1. Static. Every function of ``vyos_builders`` and ``vyos_mappers`` that reads
   the name ``stored_number`` is a row of ``STORED`` with the tag or stored
   value it names, and the table holds no other row. A reader that only binds
   a table or a label to the rule (its body is one ``return stored_number(...)``)
   is a binder, and every function of its module that reads the binder's name
   is a row of ``BOUND``. No module imports ``stored_number`` under another
   name, and none reads the removed name ``padded_number``.
2. Dynamic. No ``delete_*`` op of any builder puts an argument through
   ``number``: a delete names what is stored, so it must take ``010``.
3. ``number`` and ``stored_number`` are the only whole-number rules of the shared
   module beside ``number_or_span`` (``decimal_number`` is the rule of a leaf
   that takes a fraction), and every function of the shared module
   that reads digits (``int(``, ``\\d``, ``isdigit``, ``isdecimal``, or a
   compiled regex with ``\\d``) is a row of ``DIGIT_READERS`` with what it
   reads; the ones that write a number with parts (a span, a port range, a
   time with units) refuse a padded part.

The blind spot of 1 and 2 together: a stored tag, or a leaf that picks one, that
a ``set_*`` op has put through ``number`` from the start, so that it never had a
row. The static scan lists the callers of ``stored_number`` only, and the
dynamic test calls the ``delete_*`` ops only, so such an op, which refuses the
tag's stored spelling (``010``), passes both. An op that has a row in ``STORED``
or ``BOUND`` and is moved to ``number`` is seen: its row then matches nothing.
Which rule a set op without a row gives a value is read in review and held by
the behaviour tests of the feature.

Limit of 3: a digit is marked by ``int(``, ``\\d``, ``isdigit`` or
``isdecimal``. A character class written ``[0-9]`` is not a mark (the name and
MAC address checks hold digits in their classes), so a number check written
with one is not seen here; the regex scan of ``test_value_checks_shared.py``
reads the shared patterns and the retired ones.

What the static scan reads: every ``*.py`` below the two packages, the shared
module and the config readers included (``project_modules`` of
``test_value_checks_shared.py`` leaves those two out, and ``ospf_area_id`` of
the shared module is a reader). A read is the name ``stored_number`` loaded, or
an attribute of that name (``value_checks.stored_number``), and it belongs to
the innermost ``def`` around it (``Class.method``, ``outer.inner``); a read
outside every function is the row ``<module>``.

Limits of the static scan: a caller of a binder is looked for by the binder's
bare name (a name or an attribute, ``self._rule``) in the binder's own module
only, so a binder called from another module through an instance is not
seen (a module-level binder imported elsewhere by name, ``from ... import
_binder``, absolute or relative, is refused; one reached as an attribute of an
imported module, ``module._binder(...)``, is not seen); one level is read,
so the callers of a function that calls a binder (``BgpMapper._vni``) are not
rows; a function that reads ``stored_number`` and does more than return it
(``PrefixListBatchBuilder._rule``) is a reader, not a binder, and its callers
are not listed; ``getattr(module, "stored_number")`` and a rule reached
through a table of functions are not seen.

What the dynamic test does: it imports every module of the two packages,
builds every ``BatchBuilder`` subclass they define for the versions ``1.4`` and
``1.5`` (the firewall family builder for each family, the policy list base for
each kind), calls every ``delete_*`` method with ``010`` for every parameter
and reports the op when ``number`` was called with ``010``. ``number`` is
spied by swapping its code, so a reference a module imported, kept in a class
attribute or bound in a partial is seen too.

Limits of the dynamic test: what an op raises is ignored, so an op that
refuses another ``010`` argument first (a name, an address, a family) never
reaches its number and is not seen; an op that splits its value, or builds the
checked text from it, hands ``number`` something other than ``010``; a delete
that is not a ``delete_*`` method of a builder (a reorder, a restore, a router
that builds its own path) is not called.
"""

import ast
import importlib
import inspect
import pkgutil
import re
import sys
import types
from typing import Callable, Dict, Iterator, List, Set, Tuple

import pytest

from tests.test_value_checks_shared import BACKEND, PACKAGES
from vyos_builders.base import BatchBuilder
from vyos_builders.firewall.family_batch_builder import FirewallFamilyBatchBuilder
from vyos_builders.pim.pim_batch_builder import PimBatchBuilder
from vyos_builders.policy_list import PolicyListBatchBuilder
from vyos_builders.value_checks import number, stored_number
from vyos_mappers.firewall.family import FAMILIES
from vyos_mappers.policy_list import POLICY_LIST_KINDS

# The shared module itself: the spy keeps its state there, and `_own_functions` lists its functions.
value_checks = sys.modules[number.__module__]

LENIENT = "stored_number"
REMOVED = "padded_number"
PADDED = "010"
VERSIONS = ("1.4", "1.5")

# ---------------------------------------------------------------------------
# 1. Every reader of stored_number is a known tag or stored value
# ---------------------------------------------------------------------------

# (path relative to backend/, function) -> the tag or stored value the number names.
STORED: Dict[Tuple[str, str], str] = {
    ("vyos_builders/value_checks.py", "ospf_area_id"): "OSPF and OSPFv3 area: a tag, and the interface leaf that picks one",
    ("vyos_builders/access_list/access_list_batch_builder.py", "_stored_number"): (
        "binder: the access-list number and the rule number, both tags"
    ),
    ("vyos_builders/firewall/family_batch_builder.py", "FirewallFamilyBatchBuilder._set_rule"): "firewall rule number: a tag",
    ("vyos_builders/firewall/family_batch_builder.py", "FirewallFamilyBatchBuilder._delete_rule"): "firewall rule number: a tag",
    ("vyos_builders/firewall/family_batch_builder.py", "FirewallFamilyBatchBuilder.restore_rule"): (
        "firewall rule number: the tag a reorder writes the rule back under"
    ),
    ("vyos_builders/ospf/ospf_batch_builder.py", "_key_id"): "binder: MD5 key id, a tag",
    ("vyos_builders/ospf/ospf_batch_builder.py", "_access_list"): (
        "binder: access-list number, a tag of `protocols ospf access-list` and what export-list / import-list pick"
    ),
    ("vyos_builders/ospf/ospf_batch_builder.py", "_table"): (
        "binder: the `redistribute table` tag a set works below (the deletes take any stored word)"
    ),
    ("vyos_builders/policy_list/policy_list_batch_builder.py", "PolicyListBatchBuilder._rule"): (
        "binder: rule number of an as-path, community, extcommunity or large-community list, a tag"
    ),
    ("vyos_builders/prefix_list/prefix_list_batch_builder.py", "PrefixListBatchBuilder._rule"): "prefix-list rule number: a tag",
    ("vyos_builders/rip/rip_batch_builder.py", "RipBatchBuilder._key_id"): "binder: MD5 key id, a tag",
    ("vyos_builders/rip/rip_batch_builder.py", "RipBatchBuilder._access_list"): (
        "binder: distribute-list and network-distance access-list, leaves that pick an access-list by its number (a tag)"
    ),
    ("vyos_builders/route_map/route_map_batch_builder.py", "_ip_access_list"): (
        "binder: `match ip ... access-list`, a leaf that picks an access-list by its number (a tag)"
    ),
    ("vyos_builders/route_map/route_map_batch_builder.py", "RouteMapBatchBuilder._rule"): "route-map rule number: a tag",
    ("vyos_builders/system/system_batch_builder.py", "SystemBatchBuilder._rule"): "conntrack ignore / timeout custom rule number: a tag",
    ("vyos_mappers/babel/babel.py", "BabelMapper._require_access_list_ipv4"): (
        "`distribute-list ipv4 ... access-list`: a leaf that picks an access-list by its number (a tag)"
    ),
    ("vyos_mappers/bgp/bgp.py", "BgpMapper._stored_number"): (
        "binder: a tag an op works below (vni, redistribute table, local-as), a leaf that picks an access-list by "
        "its number, or a stored value a delete names"
    ),
    ("vyos_mappers/dns_forwarding/dns_forwarding.py", "_tag"): "binder: NAPTR rule and SRV entry numbers, both tags",
    ("vyos_mappers/load_balancing/load_balancing.py", "LoadBalancingMapper._stored_number"): (
        "binder: HAProxy and WAN rule numbers and the WAN test number, all tags"
    ),
    ("vyos_mappers/qos/qos.py", "QoSMapper._class_table"): "QoS class number: a tag",
    ("vyos_mappers/qos/qos.py", "QoSMapper.get_precedence"): "QoS precedence number: a tag",
    ("vyos_mappers/suricata/suricata_versions/v1_5.py", "SuricataMapperV1_5.get_port_delete"): (
        "the value a delete of the `multi:` port list names"
    ),
}

# (path, binder) -> {function of that module that calls the binder: what it names}
BOUND: Dict[Tuple[str, str], Dict[str, str]] = {
    ("vyos_builders/access_list/access_list_batch_builder.py", "_stored_number"): {
        "_name": "the number of an IPv4 access-list: a tag",
        "AccessListBatchBuilder._rule": "rule number: a tag",
    },
    ("vyos_builders/ospf/ospf_batch_builder.py", "_key_id"): {
        "OspfBatchBuilder.set_interface_authentication_md5_key_id": "interface MD5 key id: a tag",
        "OspfBatchBuilder.set_interface_authentication_md5_key_id_md5_key": "a leaf below the interface MD5 key id tag",
        "OspfBatchBuilder.set_area_virtual_link_authentication_md5_key_id_md5_key": "a leaf below the virtual-link MD5 key id tag",
    },
    ("vyos_builders/ospf/ospf_batch_builder.py", "_access_list"): {
        "OspfBatchBuilder.set_access_list": "`access-list <number>`: a tag",
        "OspfBatchBuilder.set_access_list_export": "a leaf below the access-list tag",
        "OspfBatchBuilder.set_area_export_list": "export-list: picks an access-list by its number",
        "OspfBatchBuilder.set_area_import_list": "import-list: picks an access-list by its number",
    },
    ("vyos_builders/ospf/ospf_batch_builder.py", "_table"): {
        "OspfBatchBuilder.set_redistribute_table_metric": "a leaf below the redistribute table tag",
        "OspfBatchBuilder.set_redistribute_table_metric_type": "a leaf below the redistribute table tag",
        "OspfBatchBuilder.set_redistribute_table_route_map": "a leaf below the redistribute table tag",
    },
    ("vyos_builders/rip/rip_batch_builder.py", "RipBatchBuilder._key_id"): {
        "RipBatchBuilder.set_interface_authentication_md5_key": "a leaf below the interface MD5 key id tag",
        "RipBatchBuilder.delete_interface_authentication_md5": "interface MD5 key id: a tag",
    },
    ("vyos_builders/rip/rip_batch_builder.py", "RipBatchBuilder._access_list"): {
        "RipBatchBuilder.set_distribute_list_access_list_in": "picks an access-list by its number",
        "RipBatchBuilder.set_distribute_list_access_list_out": "picks an access-list by its number",
        "RipBatchBuilder.set_distribute_list_interface_access_list_in": "picks an access-list by its number",
        "RipBatchBuilder.set_distribute_list_interface_access_list_out": "picks an access-list by its number",
        "RipBatchBuilder.set_network_distance_access_list": "picks an access-list by its number",
    },
    ("vyos_builders/policy_list/policy_list_batch_builder.py", "PolicyListBatchBuilder._rule"): {
        "PolicyListBatchBuilder.set_rule": "rule number: a tag",
        "PolicyListBatchBuilder.delete_rule": "rule number: a tag",
        "PolicyListBatchBuilder.restore_rule": "rule number: a tag",
        "PolicyListBatchBuilder.set_rule_action": "a leaf below the rule tag",
        "PolicyListBatchBuilder.set_rule_description": "a leaf below the rule tag",
        "PolicyListBatchBuilder.delete_rule_description": "a leaf below the rule tag",
        "PolicyListBatchBuilder.set_rule_regex": "a leaf below the rule tag",
        "PolicyListBatchBuilder.delete_rule_regex": "a leaf below the rule tag",
    },
    ("vyos_builders/route_map/route_map_batch_builder.py", "_ip_access_list"): {
        "RouteMapBatchBuilder.set_match_ip_address_access_list": "picks an access-list by its number",
        "RouteMapBatchBuilder.set_match_ip_nexthop_access_list": "picks an access-list by its number",
        "RouteMapBatchBuilder.set_match_ip_route_source_access_list": "picks an access-list by its number",
    },
    ("vyos_mappers/bgp/bgp.py", "BgpMapper._stored_number"): {
        "BgpMapper._vni": "the vni tag of every op but the one that creates it",
        "BgpMapper.get_af_redistribute_table_delete": "the redistribute table tag a delete or a leaf op names",
        "BgpMapper.get_neighbor_local_as_no_prepend": "a leaf below the neighbor local-as tag",
        "BgpMapper.get_peer_group_local_as_no_prepend": "a leaf below the peer-group local-as tag",
        "BgpMapper.get_neighbor_path_attribute_discard_delete": "the value a delete of the `multi:` discard list names",
        "BgpMapper.get_peer_group_path_attribute_discard_delete": "the value a delete of the `multi:` discard list names",
        "BgpMapper.get_neighbor_af_distribute_list_export": "distribute-list export: picks an access-list by its number",
        "BgpMapper.get_neighbor_af_distribute_list_import": "distribute-list import: picks an access-list by its number",
        "BgpMapper.get_peer_group_af_distribute_list_export": "distribute-list export: picks an access-list by its number",
        "BgpMapper.get_peer_group_af_distribute_list_import": "distribute-list import: picks an access-list by its number",
    },
    ("vyos_mappers/dns_forwarding/dns_forwarding.py", "_tag"): {
        "DNSForwardingMapper.get_auth_naptr_rule": "NAPTR rule number: a tag",
        "DNSForwardingMapper.get_auth_srv_entry": "SRV entry number: a tag",
    },
    ("vyos_mappers/load_balancing/load_balancing.py", "LoadBalancingMapper._stored_number"): {
        "LoadBalancingMapper.get_rp_backend_rule_path": "HAProxy backend rule number: a tag",
        "LoadBalancingMapper.get_rp_service_rule_path": "HAProxy service rule number: a tag",
        "LoadBalancingMapper.get_wan_interface_health_test_path": "WAN health test number: a tag",
        "LoadBalancingMapper.get_wan_rule_path": "WAN rule number: a tag",
    },
}


def all_modules() -> List[str]:
    """Every ``*.py`` below the builder and mapper packages, as a path relative to backend/."""
    return [
        path.relative_to(BACKEND).as_posix() for package in PACKAGES for path in sorted((BACKEND / package).rglob("*.py"))
    ]


SCOPES = (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)
FUNCTIONS = (ast.FunctionDef, ast.AsyncFunctionDef)


def _is_read(node: ast.AST, name: str) -> bool:
    return (isinstance(node, ast.Name) and node.id == name and isinstance(node.ctx, ast.Load)) or (
        isinstance(node, ast.Attribute) and node.attr == name
    )


def readers(tree: ast.AST, name: str) -> Set[str]:
    """Qualified name of each function that reads ``name``; ``<module>`` for a read outside every function."""
    found: Set[str] = set()

    def visit(node: ast.AST, scope: Tuple[str, ...], function: str) -> None:
        for child in ast.iter_child_nodes(node):
            if _is_read(child, name):
                found.add(function)
            if isinstance(child, SCOPES):
                inner = (*scope, child.name)
                visit(child, inner, ".".join(inner) if isinstance(child, FUNCTIONS) else function)
            else:
                visit(child, scope, function)

    visit(tree, (), "<module>")
    return found


def _defined(tree: ast.AST) -> Iterator[Tuple[str, ast.FunctionDef | ast.AsyncFunctionDef]]:
    def visit(node: ast.AST, scope: Tuple[str, ...]) -> Iterator[Tuple[str, ast.FunctionDef | ast.AsyncFunctionDef]]:
        for child in ast.iter_child_nodes(node):
            if isinstance(child, SCOPES):
                if isinstance(child, FUNCTIONS):
                    yield ".".join((*scope, child.name)), child
                yield from visit(child, (*scope, child.name))
            else:
                yield from visit(child, scope)

    return visit(tree, ())


def binders(tree: ast.AST, name: str) -> Set[str]:
    """Each function whose whole body, after its docstring, is ``return <name>(...)``."""
    found = set()
    for qualified, function in _defined(tree):
        body = function.body
        if isinstance(body[0], ast.Expr) and isinstance(body[0].value, ast.Constant) and isinstance(body[0].value.value, str):
            body = body[1:]
        if (
            len(body) == 1
            and isinstance(body[0], ast.Return)
            and isinstance(body[0].value, ast.Call)
            and isinstance(body[0].value.func, ast.Name)
            and body[0].value.func.id == name
        ):
            found.add(qualified)
    return found


def renamed_imports(tree: ast.AST, name: str) -> List[int]:
    """Line of each ``from ... import <name> as <other>``."""
    return [
        node.lineno
        for node in ast.walk(tree)
        if isinstance(node, ast.ImportFrom)
        for alias in node.names
        if alias.name == name and alias.asname not in (None, name)
    ]


def mentions(tree: ast.AST, name: str) -> List[int]:
    """Line of each read, import or definition of ``name``."""
    lines = []
    for node in ast.walk(tree):
        if isinstance(node, (ast.Name, ast.Attribute)) and _is_read(node, name):
            lines.append(node.lineno)
        elif isinstance(node, SCOPES) and node.name == name:
            lines.append(node.lineno)
        elif isinstance(node, (ast.Import, ast.ImportFrom)) and any(name in (alias.name, alias.asname) for alias in node.names):
            lines.append(node.lineno)
    return lines


def _parsed(module: str) -> ast.Module:
    return ast.parse((BACKEND / module).read_text())


SAMPLE = f"""
from vyos_builders.value_checks import number, {LENIENT}

TABLE = {{"rule": {LENIENT}}}

def _tag(value):
    '''A tag.'''
    return {LENIENT}("tag", value, BOUNDS)

def _checked(value):
    value = value.strip()
    return {LENIENT}("tag", value, BOUNDS)

def _leaf(value):
    return number("leaf", value, BOUNDS)

class Builder:
    def _rule(self, rule):
        return {LENIENT}("rule", rule, BOUNDS)

    def set_rule(self, rule):
        def path():
            return ["rule", checks.{LENIENT}("rule", rule, BOUNDS)]
        return self.add_set(path())

    def delete_rule(self, rule):
        return self.add_delete(["rule", self._rule(rule), _tag(rule)])
"""


def test_the_scan_names_each_reader_by_its_innermost_function():
    tree = ast.parse(SAMPLE)
    assert readers(tree, LENIENT) == {"<module>", "_tag", "_checked", "Builder._rule", "Builder.set_rule.path"}
    assert readers(tree, "number") == {"_leaf"}
    # The parameter of ``_rule`` is no read of the method ``_rule``; an attribute and a call are.
    assert readers(tree, "_rule") == {"Builder.delete_rule"}
    assert readers(tree, "_tag") == {"Builder.delete_rule"}


def test_a_binder_does_nothing_but_return_the_rule():
    assert binders(ast.parse(SAMPLE), LENIENT) == {"_tag", "Builder._rule"}
    assert binders(ast.parse(SAMPLE), "number") == {"_leaf"}


def test_the_scan_sees_a_renamed_import_and_a_removed_name():
    assert renamed_imports(ast.parse(f"from x import {LENIENT} as lenient\nfrom x import {LENIENT}\n"), LENIENT) == [1]
    removed = f"from x import {REMOVED}\nfrom x import number as {REMOVED}\n\ndef {REMOVED}(v):\n    return x.{REMOVED}(v)\n"
    assert mentions(ast.parse(removed), REMOVED) == [1, 2, 4, 5]
    assert mentions(ast.parse(SAMPLE), REMOVED) == []


def project_readers() -> Set[Tuple[str, str]]:
    return {(module, function) for module in all_modules() for function in readers(_parsed(module), LENIENT)}


def test_the_scan_reads_the_shared_module_and_both_packages():
    modules = all_modules()
    assert "vyos_builders/value_checks.py" in modules
    assert {module.split("/")[0] for module in modules} == set(PACKAGES)
    assert len(modules) > 300


def test_every_reader_of_stored_number_is_a_listed_tag_or_stored_value():
    found = project_readers()
    assert sorted(found - set(STORED)) == [], (
        "a new caller of stored_number: a number an op writes takes `number`; if this one names a tag or a stored "
        "value, add the row with what it names"
    )
    assert sorted(set(STORED) - found) == [], "rows of STORED that match nothing"
    assert all(reason for reason in STORED.values())


def test_every_caller_of_a_binder_is_listed():
    found: Dict[Tuple[str, str], Set[str]] = {}
    for module in sorted({module for module, _function in STORED}):
        tree = _parsed(module)
        for binder in binders(tree, LENIENT):
            # The binder's own definition does not read its name.
            found[(module, binder)] = readers(tree, binder.rsplit(".", 1)[-1])
    assert set(found) == set(BOUND), "the binders of stored_number and the keys of BOUND differ"
    for key, callers in found.items():
        assert sorted(callers - set(BOUND[key])) == [], f"a new caller of the binder {key}: add the row with what it names"
        assert sorted(set(BOUND[key]) - callers) == [], f"rows of BOUND[{key}] that match nothing"
        assert all(BOUND[key].values())


def imported_from(module: str, node: ast.ImportFrom) -> str:
    """The dotted module a ``from ... import`` of ``module`` (a path below the backend root) names,
    a relative one resolved against the importing module's package."""
    if not node.level:
        return node.module or ""
    package = module.removesuffix(".py").split("/")[:-1]
    base = package[: len(package) - (node.level - 1)]
    return ".".join([*base, *(node.module.split(".") if node.module else [])])


def binder_imports(module: str, tree: ast.AST, module_level: Set[Tuple[str, str]]) -> List[str]:
    """``line name`` of each import in the module of a module-level binder, absolute or relative."""
    return [
        f"{node.lineno} {alias.name}"
        for node in ast.walk(tree)
        if isinstance(node, ast.ImportFrom)
        for alias in node.names
        if (imported_from(module, node), alias.name) in module_level
    ]


def test_no_module_imports_a_module_level_binder():
    """The callers of a binder are read in its own module only, so no other module may import one."""
    module_level = {
        (module.removesuffix(".py").replace("/", "."), binder) for module, binder in BOUND if "." not in binder
    }
    assert ("vyos_mappers.dns_forwarding.dns_forwarding", "_tag") in module_level
    offenders = [
        f"{module}:{found}" for module in all_modules() for found in binder_imports(module, _parsed(module), module_level)
    ]
    assert offenders == []
    # An absolute import and each relative spelling of it are read as the same module.
    importer = "vyos_mappers/dns_forwarding/dns_forwarding_versions/v1_5.py"
    for source in (
        "from vyos_mappers.dns_forwarding.dns_forwarding import _tag\n",
        "from ..dns_forwarding import _tag\n",
        "from ...dns_forwarding.dns_forwarding import _tag\n",
        "def late():\n    from ..dns_forwarding import _tag\n    return _tag\n",
    ):
        assert [found.split()[1] for found in binder_imports(importer, ast.parse(source), module_level)] == ["_tag"], source
    for source in ("from ..dns_forwarding import RANGES\n", "from .dns_forwarding import _tag\n", "from ..config_parse import _tag\n"):
        assert binder_imports(importer, ast.parse(source), module_level) == [], source


def test_stored_number_keeps_its_name_and_padded_number_is_gone():
    renamed = [f"{module}:{line}" for module in all_modules() for line in renamed_imports(_parsed(module), LENIENT)]
    assert renamed == [], "import stored_number under its own name, or the reader table does not see the caller"
    stale = [f"{module}:{line}" for module in all_modules() for line in mentions(_parsed(module), REMOVED)]
    assert stale == [], "padded_number was renamed to stored_number"
    assert not hasattr(value_checks, REMOVED)


# ---------------------------------------------------------------------------
# 2. No delete op puts its argument through the written-number rule
# ---------------------------------------------------------------------------


# ``_spied`` runs as the code of ``value_checks.number``, so it reads these two names from that module, where
# the fixture puts them; the ones here only name them for a reader and a type checker.
_number_rule_seen: List[str] = []
_number_rule_as_written = number


def _spied(label, value, bounds):
    _number_rule_seen.append(value)
    return _number_rule_as_written(label, value, bounds)


def spy_on_number(monkeypatch: pytest.MonkeyPatch) -> List[str]:
    """Swap the code of ``number`` for the spy until the patch is undone; the list takes every value it is called with."""
    values: List[str] = []
    as_written = types.FunctionType(number.__code__, number.__globals__, "number")
    monkeypatch.setattr(value_checks, "_number_rule_seen", values, raising=False)
    monkeypatch.setattr(value_checks, "_number_rule_as_written", as_written, raising=False)
    monkeypatch.setattr(number, "__code__", _spied.__code__)
    return values


@pytest.fixture
def seen(monkeypatch) -> List[str]:
    """Every value ``number`` is called with, whoever holds the reference to it."""
    return spy_on_number(monkeypatch)


def builder_classes() -> List[type]:
    """Every ``BatchBuilder`` subclass a module of the two packages defines; every module is imported."""
    classes: Set[type] = set()
    for package in PACKAGES:
        root = importlib.import_module(package)
        for info in pkgutil.walk_packages(root.__path__, f"{package}."):
            module = importlib.import_module(info.name)
            classes.update(
                value
                for value in vars(module).values()
                if inspect.isclass(value)
                and issubclass(value, BatchBuilder)
                and value is not BatchBuilder
                and value.__module__ == module.__name__
            )
    return sorted(classes, key=lambda cls: (cls.__module__, cls.__name__))


def instances(cls: type, version: str) -> List[BatchBuilder]:
    """The builder for one version: one per family or kind where the class takes one."""
    if cls is FirewallFamilyBatchBuilder:
        return [cls(version, family) for family in FAMILIES]
    if cls is PolicyListBatchBuilder:
        # The base class reads ``kind`` from the subclass; an instance attribute stands in for one.
        built = []
        for kind in POLICY_LIST_KINDS:
            builder = cls.__new__(cls)
            builder.kind = kind
            cls.__init__(builder, version)
            built.append(builder)
        return built
    return [cls(version)]


def delete_ops(builder: BatchBuilder) -> List[Tuple[str, Callable[..., object], List[object]]]:
    """Each ``delete_*`` method with its arguments: ``010`` for every parameter."""
    return [
        (
            name,
            method,
            [PADDED] * len(inspect.signature(method).parameters),
        )
        for name, method in inspect.getmembers(builder, inspect.ismethod)
        if name.startswith("delete_")
    ]


def deletes_through_number(builders: List[BatchBuilder], seen: List[str]) -> Tuple[List[str], int]:
    """``Class.op`` of each delete op that called ``number`` with ``010``, and how many ops were called."""
    reported, called = set(), 0
    for builder in builders:
        for name, method, arguments in delete_ops(builder):
            seen.clear()
            called += 1
            try:
                method(*arguments)
            except Exception:
                # What the op refuses is not what is asked here.
                pass
            if PADDED in seen:
                reported.add(f"{type(builder).__name__}.{name}")
    return sorted(reported), called


class WritesItsDeletes(BatchBuilder):
    """A builder with the defect: its deletes take the written-number rule."""

    def delete_rule(self, rule: str) -> "WritesItsDeletes":
        return self.add_delete(["rule", number("rule", rule, {"min": 1, "max": 65535})])

    # A reference to the rule taken when the class was made.
    _check = staticmethod(number)

    def delete_port(self, name: str, port: str) -> "WritesItsDeletes":
        return self.add_delete(["group", name, "port", self._check("port", port, value_checks.PORT)])

    def delete_tag(self, tag: str) -> "WritesItsDeletes":
        return self.add_delete(["tag", stored_number("tag", tag, {"min": 1, "max": 65535})])

    def delete_all(self) -> "WritesItsDeletes":
        return self.add_delete(["rule"])

    def set_rule(self, rule: str) -> "WritesItsDeletes":
        return self.add_set(["rule", number("rule", rule, {"min": 1, "max": 65535})])


def test_a_delete_that_calls_number_is_reported(seen):
    """Also through a reference kept in a class attribute, which a patched module global would not reach."""
    builder = WritesItsDeletes("1.5")
    assert deletes_through_number([builder], seen) == (["WritesItsDeletes.delete_port", "WritesItsDeletes.delete_rule"], 4)
    # The spy answers as ``number`` does: the padded deletes queued nothing; the bare one and the stored one did.
    assert builder.get_operations() == [
        {"op": "delete", "path": ["rule"]},
        {"op": "delete", "path": ["tag", PADDED]},
    ]


def test_the_spy_sees_number_in_a_project_builder_and_is_taken_off_again(seen):
    with pytest.raises(ValueError, match="^packets must be a number from 1 to 255$"):
        PimBatchBuilder("1.5").set_packets(PADDED)
    assert seen == [PADDED]
    assert PimBatchBuilder("1.5").set_packets("10").get_operations()[0]["path"][-1] == "10"
    assert seen == [PADDED, "10"]


def test_number_is_itself_again_after_the_spy():
    bounds = {"min": 1, "max": 65535}
    as_written = number.__code__
    assert as_written is not _spied.__code__
    with pytest.MonkeyPatch.context() as patch:
        values = spy_on_number(patch)
        assert number.__code__ is _spied.__code__
        assert number("rule", "10", bounds) == "10"
        assert values == ["10"]
    # Undone: the code is the one the module was written with, the spy's two names are gone from the
    # shared module, and a call reaches the list no more.
    assert number.__code__ is as_written
    assert not hasattr(value_checks, "_number_rule_seen")
    assert not hasattr(value_checks, "_number_rule_as_written")
    assert number("rule", "11", bounds) == "11"
    assert values == ["10"]


def test_every_builder_is_built_for_both_versions():
    classes = builder_classes()
    assert {FirewallFamilyBatchBuilder, PolicyListBatchBuilder, PimBatchBuilder} <= set(classes)
    # A floor, not the count: the enumeration found the project's builders.
    assert len(classes) >= 90
    for cls in classes:
        for version in VERSIONS:
            built = instances(cls, version)
            assert built and all(type(builder) is cls for builder in built)
    assert len(instances(FirewallFamilyBatchBuilder, "1.5")) == len(FAMILIES)
    assert [vars(builder)["kind"] for builder in instances(PolicyListBatchBuilder, "1.5")] == list(POLICY_LIST_KINDS)


def test_no_delete_op_puts_its_argument_through_the_written_number_rule(seen):
    builders = [builder for cls in builder_classes() for version in VERSIONS for builder in instances(cls, version)]
    reported, called = deletes_through_number(builders, seen)
    assert reported == [], (
        "a delete names what is stored, and the CLI stores `010` beside `10`: check the number with stored_number "
        "(and add the row to STORED), not with number"
    )
    # A floor: the delete ops were found and called.
    assert called > 5000


# ---------------------------------------------------------------------------
# 3. Two whole-number rules, one decimal rule
# ---------------------------------------------------------------------------


def _own_functions() -> Dict[str, Callable[..., object]]:
    return {
        name: value
        for name, value in vars(value_checks).items()
        if inspect.isfunction(value) and value.__module__ == value_checks.__name__
    }


def test_the_shared_module_has_two_whole_number_rules_and_one_decimal_rule():
    named = {name for name in _own_functions() if "number" in name}
    assert named == {"number", "stored_number", "number_or_span", "decimal_number"}


# Every function of the shared module that reads digits -> what it reads, and through what.
DIGIT_READERS: Dict[str, str] = {
    "number": "the rule of a written number: `_PLAIN_DECIMAL`, then `_in_bounds`",
    "stored_number": "the rule of a stored number: ASCII digits with leading zeros, then `_in_bounds` of the number",
    "_in_bounds": "the bounds compare of both rules; no other function calls it",
    "number_or_span": "each end through `number`; `int()` only orders the two ends it has checked",
    "match_protocol": "`isdecimal` tells a protocol number from a name; the number goes through `number`",
    "port_or_range": "`_PLAIN_DECIMAL` tells two numbers from a service name; each number goes through `number`",
    "seconds_or_units": "a count before a time unit is `_PLAIN_DECIMAL` (via `_TIME_PART`); bare seconds go through `number`",
    "address_or_prefix": "prefix length: `_PREFIX_LENGTH`, a plain decimal of three digits at most; the address library bounds it",
    "host_address": "prefix length: `_PREFIX_LENGTH`; the address library bounds it",
    "decimal_number": "the rule of a `--float` leaf: digits with an optional fraction (`_DECIMAL`), compared as a float",
    "address_or_range": "`int()` of two parsed addresses, to order them: no digits of the value are read",
    "vrf_name": "`isdecimal` of the first character: a name must not start with a digit",
    "iso_date": "a `YYYY-MM-DD` date: fixed-width fields, padded by the format",
    "clock_time": "an `HH:MM[:SS]` time: fixed-width fields, padded by the format",
}
DIGIT_MARKS = ("int(", "\\d", "isdigit", "isdecimal")


def digit_readers() -> Set[str]:
    """Each function of the shared module whose source holds a digit mark or reads a compiled regex with ``\\d``."""
    patterns = {
        name
        for name, value in vars(value_checks).items()
        if isinstance(value, re.Pattern) and "\\d" in value.pattern
    }
    found = set()
    for name, function in _own_functions().items():
        source = inspect.getsource(function)
        names = {node.id for node in ast.walk(ast.parse(source)) if isinstance(node, ast.Name)}
        if any(mark in source for mark in DIGIT_MARKS) or names & patterns:
            found.add(name)
    return found


def test_every_digit_reader_of_the_shared_module_is_listed():
    found = digit_readers()
    assert sorted(found - set(DIGIT_READERS)) == [], (
        "a function of value_checks reads digits: a number goes through number or stored_number; if this one "
        "reads something else, add the row with what it reads"
    )
    assert sorted(set(DIGIT_READERS) - found) == [], "rows of DIGIT_READERS that match nothing"
    assert all(DIGIT_READERS.values())
    # The regexes the scan follows: the plain decimal, and the two built on the same rule.
    assert {"_PLAIN_DECIMAL", "_PREFIX_LENGTH", "_TIME_PART"} <= {
        name for name, value in vars(value_checks).items() if isinstance(value, re.Pattern) and "\\d" in value.pattern
    }
    assert value_checks._PLAIN_DECIMAL.pattern in value_checks._TIME_PART.pattern
    # Only the two rules compare a number with its bounds.
    callers = {
        name
        for name, function in _own_functions().items()
        if "_in_bounds" in {node.id for node in ast.walk(ast.parse(inspect.getsource(function))) if isinstance(node, ast.Name)}
    }
    assert callers == {"number", "stored_number"}


WIDE = {"min": 0, "max": 4294967295}


@pytest.mark.parametrize(
    "check, padded, plain",
    [
        (lambda value: value_checks.number_or_span("span", value, WIDE), ["010", "010-20", "10-020", "00"], ["10", "10-20", "0"]),
        (lambda value: value_checks.port_or_range("port", value), ["080", "080-90", "80-090"], ["80", "80-90", "http"]),
        (lambda value: value_checks.port_list("port", value), ["80,0443", "080-90,443"], ["80,443", "80-90,http"]),
        (
            lambda value: value_checks.seconds_or_units("interval", value, WIDE),
            ["060", "04h", "1d02h", "03600", "00001d012h", "00s"],
            ["60", "4h", "1d2h", "0s", "10m30s"],
        ),
    ],
    ids=["number_or_span", "port_or_range", "port_list", "seconds_or_units"],
)
def test_a_written_number_with_parts_refuses_a_padded_part(check, padded, plain):
    for value in plain:
        assert check(value) == value
    for value in padded:
        with pytest.raises(ValueError):
            check(value)
