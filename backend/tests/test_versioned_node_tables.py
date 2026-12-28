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
from vyos_mappers.interfaces.vxlan import VxlanInterfaceMapper
from vyos_mappers.ipsec.ipsec import IPSecMapper
from vyos_mappers.ipsec.ipsec_versions.v1_5 import IPSecMapperV1_5
from vyos_mappers.vrf.vrf import VrfMapper
from vyos_mappers.vrf.vrf_versions.v1_5 import VrfMapperV1_5

BACKEND = Path(__file__).resolve().parent.parent
MAPPERS = BACKEND / "vyos_mappers"
BUILDERS = BACKEND / "vyos_builders"
ROUTERS = BACKEND / "routers"

ALLOWLIST = "versioned_nodes"
GATE = "require_node"
TABLE = "_VERSIONED_NODES"
ALLOWLIST_NAMES = re.compile(r"_?versioned_\w*nodes")
GATE_NAMES = re.compile(r"_?require_\w*node")
BUILDER_GATE = "_versioned_path"

# Classes that define ``versioned_nodes`` without a path-method table. The
# VRF nodes are whole feature trees run through the global builders, so VRF
# has no path method under them; ``_VERSIONED_FEATURES`` names the trees and
# the builder gates them with ``require_feature``.
EXEMPT = {
    ("vrf/vrf.py", "VrfMapper"),
    ("vrf/vrf_versions/v1_5.py", "VrfMapperV1_5"),
}

# Public methods a version subclass has, the shared class lacks and the table
# does not name (#2321). Remove a name when its row, or the shared class, has it.
INCOMPLETE_TABLES: Dict[str, Tuple[str, ...]] = {
    "BgpMapperV1_5": (
        "get_bmp_target_source_interface_delete",
        "get_neighbor_bfd_strict_hold_time_delete",
        "get_parameters_as_notation_delete",
        "get_parameters_input_queue_limit_delete",
        "get_parameters_output_queue_limit_delete",
        "get_parameters_update_delay_establish_wait_delete",
        "get_parameters_update_delay_max_delay_delete",
        "get_peer_group_bfd_strict_hold_time_delete",
    ),
    "DHCPServerMapperV1_4": (
        "get_host_decl_name_path",
        "get_subnet_enable_failover_path",
    ),
    "DHCPServerMapperV1_5": (
        "get_client_class_circuit_id",
        "get_client_class_circuit_id_path",
        "get_client_class_disable",
        "get_client_class_disable_path",
        "get_client_class_path",
        "get_client_class_remote_id",
        "get_client_class_remote_id_path",
        "get_ddns_domain_dns_server_address",
        "get_ddns_domain_dns_server_path",
        "get_ddns_domain_dns_server_port",
        "get_ddns_domain_dns_server_port_path",
        "get_ddns_domain_key_name",
        "get_ddns_domain_key_name_path",
        "get_ddns_domain_path",
        "get_ddns_scalar_path",
        "get_ddns_send_updates_path",
        "get_ddns_tsig_key_algorithm",
        "get_ddns_tsig_key_path",
        "get_ddns_tsig_key_secret",
        "get_failover_ca_certificate_path",
        "get_failover_certificate_path",
        "get_listen_interface_path",
        "get_static_mapping_description_path",
        "get_static_mapping_duid_path",
        "get_subnet_disable_path",
    ),
    "L2TPMapperV1_5": (
        "get_ppp_ipv6_peer_interface_id_secret_delete_path",
    ),
    "LoadBalancingMapperV1_5": (
        "get_rp_backend_server_check_port_delete_path",
        "get_rp_service_http_compression_algorithm_delete_path",
        "get_rp_service_http_compression_algorithm_path",
        "get_rp_service_http_compression_mime_type_path",
        "get_rp_service_rule_wildcard_domain_path",
        "get_rp_service_timeout_client_path",
        "get_rp_timeout_check_delete_path",
        "get_rp_timeout_check_path",
        "get_rp_timeout_client_delete_path",
        "get_rp_timeout_client_path",
        "get_rp_timeout_connect_delete_path",
        "get_rp_timeout_connect_path",
        "get_rp_timeout_server_delete_path",
        "get_rp_timeout_server_path",
        "get_wan_rule_destination_group_address_path",
        "get_wan_rule_destination_group_delete_path",
        "get_wan_rule_destination_group_domain_path",
        "get_wan_rule_destination_group_network_path",
        "get_wan_rule_destination_group_port_path",
        "get_wan_rule_source_group_delete_path",
        "get_wan_rule_source_group_domain_path",
        "get_wan_rule_source_group_network_path",
        "get_wan_rule_source_group_port_path",
    ),
    "NAT66MapperV1_5": (
        "get_destination_rule_destination_group_path",
        "get_destination_rule_source_group_path",
        "get_source_rule_destination_group_path",
        "get_source_rule_source_group_path",
    ),
    "OspfMapperV1_5": (
        "get_area_virtual_link_retransmit_window_delete",
        "get_interface_retransmit_window_delete",
    ),
    "RouteMapMapperV1_5": (
        "get_match_rpki_extcommunity",
        "get_match_source_peer",
    ),
    "ServiceMonitoringMapperV1_5": (
        "get_network_event_all_events_delete",
        "get_network_event_event",
        "get_network_event_log_level",
        "get_network_event_log_level_delete",
        "get_network_event_queue_size",
        "get_network_event_queue_size_delete",
        "get_prometheus_blackbox_dns_query_name",
        "get_prometheus_blackbox_dns_query_name_delete",
        "get_prometheus_blackbox_dns_query_type",
        "get_prometheus_blackbox_dns_query_type_delete",
        "get_prometheus_blackbox_exporter",
        "get_prometheus_blackbox_exporter_all_listen_addresses_delete",
        "get_prometheus_blackbox_exporter_listen_address",
        "get_prometheus_blackbox_exporter_port",
        "get_prometheus_blackbox_exporter_port_delete",
        "get_prometheus_blackbox_exporter_vrf",
        "get_prometheus_blackbox_exporter_vrf_delete",
        "get_prometheus_blackbox_module",
        "get_prometheus_blackbox_module_ip_protocol_fallback",
        "get_prometheus_blackbox_module_preferred_ip_protocol",
        "get_prometheus_blackbox_module_preferred_ip_protocol_delete",
        "get_prometheus_blackbox_module_timeout",
        "get_prometheus_blackbox_module_timeout_delete",
        "get_prometheus_frr_exporter",
        "get_prometheus_frr_exporter_all_listen_addresses_delete",
        "get_prometheus_frr_exporter_all_ospf_instances_delete",
        "get_prometheus_frr_exporter_bgp_option",
        "get_prometheus_frr_exporter_bgp_peer_description",
        "get_prometheus_frr_exporter_bgp_peer_description_delete",
        "get_prometheus_frr_exporter_collector",
        "get_prometheus_frr_exporter_listen_address",
        "get_prometheus_frr_exporter_ospf_instance",
        "get_prometheus_frr_exporter_port",
        "get_prometheus_frr_exporter_port_delete",
        "get_prometheus_frr_exporter_vrf",
        "get_prometheus_frr_exporter_vrf_delete",
        "get_prometheus_node_exporter",
        "get_prometheus_node_exporter_all_listen_addresses_delete",
        "get_prometheus_node_exporter_listen_address",
        "get_prometheus_node_exporter_port",
        "get_prometheus_node_exporter_port_delete",
        "get_prometheus_node_exporter_textfile_collector",
        "get_prometheus_node_exporter_vrf",
        "get_prometheus_node_exporter_vrf_delete",
        "get_telegraf_all_global_tags_delete",
        "get_telegraf_global_tag",
        "get_zabbix_auth_mode",
        "get_zabbix_auth_mode_delete",
        "get_zabbix_auth_psk_id",
        "get_zabbix_auth_psk_id_delete",
        "get_zabbix_auth_psk_secret",
        "get_zabbix_auth_psk_secret_delete",
        "get_zabbix_vrf",
    ),
    "StaticRoutesMapperV1_4": (
        "get_route_next_hop_bfd_multi_hop_source_profile_delete",
    ),
    "StaticRoutesMapperV1_5": (
        "get_mroute_interface_disable",
        "get_mroute_next_hop_disable",
        "get_route_interface_segments",
        "get_route_interface_segments_delete",
        "get_route_next_hop_segments_delete",
    ),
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
    """No ``versioned_interface_nodes``, ``require_cache_node``, private gate or module-level table."""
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
            if (ALLOWLIST_NAMES.fullmatch(name) and name != ALLOWLIST) or (GATE_NAMES.fullmatch(name) and name != GATE):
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


@pytest.mark.parametrize("owner, subclasses", FAMILIES, ids=FAMILY_IDS)
def test_only_the_shared_class_defines_the_allowlist(owner, subclasses):
    assert ALLOWLIST in vars(owner)
    assert GATE in vars(owner)
    for entry in getattr(owner, TABLE).values():
        for method in _methods(entry):
            assert method not in vars(owner), f"{method} is on the shared class: its node is not version-only"
    for sub in subclasses:
        for name in (ALLOWLIST, GATE, TABLE):
            assert name not in vars(sub), (sub.__name__, name)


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
        assert unlisted == sorted(INCOMPLETE_TABLES.get(sub.__name__, ())), sub.__name__


def test_incomplete_tables_names_real_classes():
    known = {sub.__name__ for _owner, subs in FAMILIES for sub in subs}
    assert set(INCOMPLETE_TABLES) <= known
    assert all(INCOMPLETE_TABLES.values())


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
# Builder ops whose gate call builds the node name; each one is read below so
# the list cannot grow unseen. DHCP server gates ``dynamic-dns-update <kind>``
# and its scalar leaves by an f-string node.
COMPUTED_GATES: Dict[str, Tuple[str, ...]] = {
    "dhcp_server/dhcp_server_batch_builder.py": tuple(
        f"dhcp_server/dhcp_server_batch_builder.py:{op}"
        for op in (
            "delete_ddns_domain",
            "delete_ddns_domain_dns_server",
            "delete_ddns_domain_dns_server_port",
            "delete_ddns_domain_key_name",
            "delete_ddns_scalar",
            "set_ddns_domain",
            "set_ddns_domain_dns_server_address",
            "set_ddns_domain_dns_server_port",
            "set_ddns_domain_key_name",
            "set_ddns_scalar",
        )
    ),
}

# Gated reads of a shared method the table does not name (#2324), beside the #2321 names.
UNLISTED_GATED: Dict[str, Tuple[Tuple[str, str], ...]] = {
    "high_availability/high_availability_batch_builder.py": (
        ("vrrp group health-check timeout", "get_vrrp_group_health_check_path"),
        ("vrrp sync-group health-check timeout", "get_vrrp_sync_group_health_check_path"),
    ),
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


def _gated_reads(builder_file: str) -> Tuple[Set[Tuple[str, str]], List[str]]:
    """Every ``(node, path method)`` the builder reads through its gate, and
    the gate calls whose node or method is computed (``file:function``)."""
    module = importlib.import_module("vyos_builders." + builder_file.removesuffix(".py").replace("/", "."))
    pairs: Set[Tuple[str, str]] = set()
    computed: List[str] = []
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
                computed.append(f"{builder_file}:{function.name}")
            else:
                pairs.add((found[0], found[1]))
    return pairs, sorted(set(computed))


def _builder_pairs(builder_file: str) -> Set[Tuple[str, str]]:
    pairs, computed = _gated_reads(builder_file)
    assert computed == [], "a gate call with a computed name"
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
    known = set(UNLISTED_GATED.get(builder_file, ()))
    for sub in _subclasses(owner):
        known |= {(node, method) for node in table for method in INCOMPLETE_TABLES.get(sub.__name__, ())}
    gated, computed = _gated_reads(builder_file)
    assert computed == sorted(COMPUTED_GATES.get(builder_file, ())), builder_file
    assert {node for node, _method in gated} <= set(table)
    assert sorted(gated - listed - known) == []
    assert set(UNLISTED_GATED.get(builder_file, ())) <= gated - listed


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
