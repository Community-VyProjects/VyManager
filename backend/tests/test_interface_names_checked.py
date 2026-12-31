"""Project-wide lock: a mapper refuses an interface name that is not one CLI word.

Every public method of every registered mapper is called, on 1.4 and 1.5, and
each argument that is an interface name has to be refused with the shared text
of ``value_checks`` when it holds a space, a quote, a control character and the
other names of ``BAD_NAMES``. An argument is an interface name when

* its parameter is named as one (``names_an_interface``), or
* the value it holds lands in the returned path where a VyOS interface name
  goes (``INTERFACE_TAILS``: the leaves whose lab template completes with the
  router's interfaces, and the tag of an ``interfaces <type>``), or where an
  address or an interface name goes (``ADDRESS_OR_INTERFACE_TAILS``).

The second rule needs a call that returns a path. ``sample_call`` finds one from
the samples below and the value lists the mapper itself serves;
``test_every_method_can_be_called`` fails for a method it finds none for, so a
new method cannot be skipped in silence.

Limits: a method that takes the node name as an argument (``leaf``, ``node``) is
read for the nodes its samples name; an argument that lands inside a longer
word of the path (``eth0.10`` built from two) is not an interface name here; a
path a builder writes without a mapper is not read.
"""

import datetime
import functools
import inspect
import itertools
import re
from types import MappingProxyType
from typing import Any, Callable, Dict, Iterator, List, Mapping, Optional, Sequence, Set, Tuple, Union

import pytest

from tests.interface_name_ops import BAD_NAMES, GOOD_NAMES, INTERFACE_PARAMETERS, VERSIONS, names_an_interface
from vyos_builders.value_checks import interface_name, interface_names
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.firewall.family import INTERFACE_NAME_NODES

GOOD_NAME = "eth0"
# A name no sample holds, to see where an argument lands.
MARKER = "eth97"
REFUSAL = "must be an interface name"
ADDRESS_REFUSAL = "must be an IP address or an interface name"

# ---------------------------------------------------------------------------
# Where an interface name goes in a path
# ---------------------------------------------------------------------------

# The words before the name. A leaf called ``interface`` or ``<x>-interface`` always takes one.
INTERFACE_LEAF = re.compile(r"(?:.+-)?interface\Z")
INTERFACE_TAILS: Set[Tuple[str, ...]] = {
    ("inbound-interface", "name"),
    ("outbound-interface", "name"),
    ("interface-health",),
    ("mirror", "ingress"),
    ("mirror", "egress"),
    ("primary",),
    ("peer-name",),
    ("dns", "forwarding", "dhcp"),
    ("macvlan", "parent"),
    ("vti", "bind"),
    ("bind", "tunnel"),
}
# Leaves whose word means something else elsewhere: the first words of the path, and the last one.
INTERFACE_LEAVES_UNDER: Set[Tuple[str, str]] = {("interfaces", "redirect"), ("vpn", "bind")}
# Leaves that take one of the router's addresses or an interface (the shared ``address_or_interface``).
ADDRESS_OR_INTERFACE_TAILS: Set[Tuple[str, ...]] = {("system", "name-server"), ("update-source",)}


def _ends_with(words: List[str], tails: Set[Tuple[str, ...]]) -> bool:
    return any(tuple(words[-len(tail) :]) == tail for tail in tails)


def takes_an_address_or_interface(before: Sequence[str]) -> bool:
    return _ends_with(list(before), ADDRESS_OR_INTERFACE_TAILS)


def takes_an_interface(before: Sequence[str]) -> bool:
    """Whether the word after these ones is an interface name."""
    words = list(before)
    if not words:
        return False
    if words[0] == "interfaces" and len(words) == (3 if words[1:2] == ["vpp"] else 2):
        return True
    return (
        INTERFACE_LEAF.match(words[-1]) is not None
        or (words[0], words[-1]) in INTERFACE_LEAVES_UNDER
        or _ends_with(words, INTERFACE_TAILS)
    )


# ---------------------------------------------------------------------------
# Exemptions
# ---------------------------------------------------------------------------

# (mapper class, method, parameter, why the argument is not an interface name)
EXEMPTIONS: List[Tuple[str, str, str, str]] = [
    (
        "SNMPMapper",
        "get_mib_interface",
        "prefix",
        "service snmp mib interface takes one of a fixed list of interface type prefixes (eth, bond), no name",
    ),
    (
        "FirewallZonesMapper",
        "get_zone_vrf",
        "vrf",
        "1.4 keeps a VRF of a zone in the zone's own interface leaf; the value is a VRF name",
    ),
]

# (mapper class, method, why it takes an interface name and returns no path)
NO_PATH: List[Tuple[str, str, str]] = [
    (
        "OpenvpnInterfaceMapper",
        "parse_client_export_source",
        "looks the name up in the config it is given; nothing is sent to the router",
    ),
    ("QoSMapper", "get_shaper_stats_op", "the name is a JSON argument of an op-mode call, no word of a command"),
    ("QoSMapper", "get_cake_stats_op", "the name is a JSON argument of an op-mode call, no word of a command"),
]

# Leaves the router turns into an interface match: they also take several names joined by commas
# (the shared ``interface_names``, whose docstring has what each version does with the list). One
# grammar for all of them: what a leaf's own template refuses beyond it (``eth*`` for lldp, a list in
# a group on some versions) is left to the device.
MATCH_METHODS: Set[Tuple[str, str]] = {
    ("firewall_bridge", "get_rule_inbound_interface_name"),
    ("firewall_bridge", "get_rule_outbound_interface_name"),
    ("firewall_groups", "get_interface_group_interface"),
    ("firewall_ipv4", "rule_path"),
    ("firewall_ipv6", "rule_path"),
    ("firewall_zones", "get_zone_interface"),
    ("nat", "get_destination_rule_inbound_interface_name"),
    ("nat", "get_source_rule_outbound_interface_name"),
    ("nat66", "get_destination_rule_inbound_interface_name"),
    ("nat66", "get_source_rule_outbound_interface_name"),
    ("route", "get_interface_policy"),
}
# Every interface leaf of these features is such a match.
MATCH_FEATURES = {"lldp"}
MATCHES = (
    "eth0,eth1", "eth0, eth1", "eth0 ,eth1", "eth0,", "eth0, ", "eth0,,eth1", "eth*", "!eth0", "!eth0,eth1", "eth0,!eth1",
)  # fmt: skip
NO_MATCHES = ("!", ",", ",eth0", "eth0,!", "eth0,eth 1", "eth0 ", " eth0,eth1", "eth0,eth'1", "eth0\t,eth1")

# (mapper class, parameter, name the rule takes, why the parameter is not an interface-name leaf)
FEATURE_RULE_PARAMETERS: List[Tuple[str, str, str, str]] = [
    (
        "NhrpMapper",
        "tunnel",
        "tun0",
        "the lab tag regex of protocols nhrp tunnel is tun[0-9]+ alone, with no existing-interface "
        "alternative (1.4 and 1.5): a feature rule, not an interface-name leaf",
    ),
]

# ---------------------------------------------------------------------------
# Calling every method
# ---------------------------------------------------------------------------

# Argument by parameter name, tried first.
SAMPLES: Dict[str, Any] = {
    "afi": "ipv4-unicast",
    "full_config": {},
    "policy_type": "route",
    "prefix": "198.51.100.0/24",
    "system_config": {},
}
# Arguments of one method (mapper class or a base of it, method), where no combination of the pool fits
# or where the method takes the node name. Several rows: the method is read once with each.
METHOD_SAMPLES: Dict[Tuple[str, str], Union[Dict[str, Any], Tuple[Dict[str, Any], ...]]] = {
    ("AccessListMapper", "get_rule_endpoint_leaf"): {"list_type": "ipv4", "endpoint": "source", "leaf": "host"},
    ("AccessListMapper", "get_rule_endpoint_leaf_path"): {"list_type": "ipv4", "endpoint": "source", "leaf": "any"},
    ("AccessListMapper", "get_rule_endpoint_path"): {"list_type": "ipv4", "endpoint": "source"},
    ("BgpMapper", "get_af_local_install_delete"): {"afi": "ipv4-flowspec"},
    ("BgpMapper", "get_af_local_install_interface"): {"afi": "ipv4-flowspec"},
    ("BgpMapper", "get_af_local_install_interface_delete"): {"afi": "ipv4-flowspec"},
    ("BgpMapper", "get_af_network_path_limit"): {"afi": "ipv6-unicast"},
    ("ConfigSyncMapper", "get_section"): {"section_name": "firewall"},
    ("ConfigSyncMapper", "get_section_sub"): {"section_name": "service", "sub_name": "lldp"},
    ("DHCPServerMapper", "catalog_delete"): {"token": "pop-server", "scope": "subnet", "anchors": ("T", "10"), "values": ("10",)},
    ("DHCPServerMapper", "catalog_set"): {"token": "pop-server", "scope": "subnet", "anchors": ("T", "10"), "values": ("10",)},
    ("DHCPServerMapperV1_5", "get_ddns_domain"): {"kind": "forward-domain"},
    ("DHCPServerMapperV1_5", "get_ddns_domain_dns_server_address"): {"kind": "forward-domain"},
    ("DHCPServerMapperV1_5", "get_ddns_domain_dns_server_path"): {"kind": "forward-domain"},
    ("DHCPServerMapperV1_5", "get_ddns_domain_dns_server_port"): {"kind": "forward-domain"},
    ("DHCPServerMapperV1_5", "get_ddns_domain_dns_server_port_path"): {"kind": "forward-domain"},
    ("DHCPServerMapperV1_5", "get_ddns_domain_key_name"): {"kind": "forward-domain"},
    ("DHCPServerMapperV1_5", "get_ddns_domain_key_name_path"): {"kind": "forward-domain"},
    ("DHCPServerMapperV1_5", "get_ddns_domain_path"): {"kind": "forward-domain"},
    ("DHCPServerMapperV1_5", "get_ddns_scalar"): {"field": "ttl-percent"},
    ("DHCPServerMapperV1_5", "get_ddns_scalar_path"): {"field": "ttl-percent"},
    ("DHCPv6ServerMapper", "option_path"): {"scope": "shared_network", "anchors": ("T",), "leaf": "domain-search"},
    ("DNSForwardingMapper", "get_auth_record_delete"): {"kind": "a"},
    ("DNSForwardingMapper", "get_auth_record_disable"): {"kind": "a"},
    ("DNSForwardingMapper", "get_auth_record_ttl"): {"kind": "a"},
    ("DNSForwardingMapper", "get_auth_record_ttl_delete"): {"kind": "a"},
    ("DefaultRouteMapper", "answered"): {"gql": None},
    ("DefaultRouteMapper", "interface"): {"gql": None},
    ("FirewallFamilyMapper", "chain_path"): {"chain": "forward", "node": "description"},
    ("FirewallFamilyMapper", "rule_path"): (
        {"chain": "forward", "node": "inbound-interface name"},
        {"chain": "forward", "node": "outbound-interface name"},
    ),
    ("FirewallGlobalOptionsMapperV1_5", "get_timeout"): {"leaf": ["icmp"]},
    ("FirewallGlobalOptionsMapperV1_5", "get_timeout_leaf_path"): {"leaf": ["icmp"]},
    ("FirewallZonesMapper", "zone_members"): {"zone": {}, "vrf_names": set()},
    ("HighAvailabilityMapper", "enabled_vrrp_addresses"): {"section": {}},
    ("IsisMapper", "get_frr_lfa_tiebreaker_index_path"): {"level": "level-1"},
    ("IsisMapper", "get_redistribute_metric_path"): {"af": "ipv4", "protocol": "static", "level": "level-1"},
    ("IsisMapper", "get_redistribute_route_map_path"): {"af": "ipv4", "protocol": "static", "level": "level-1"},
    ("LoadBalancingMapper", "get_rp_backend_http_check_expect_status_path"): {"value": "200"},
    ("LoadBalancingMapper", "get_rp_backend_http_check_uri_path"): {"value": "/a"},
    ("LoadBalancingMapper", "get_rp_backend_rule_set_redirect_location_path"): {"url": "/a"},
    ("LoadBalancingMapper", "get_rp_backend_rule_url_path_begin_path"): {"path": "/a"},
    ("LoadBalancingMapper", "get_rp_backend_rule_url_path_end_path"): {"path": "/a"},
    ("LoadBalancingMapper", "get_rp_backend_rule_url_path_exact_path"): {"path": "/a"},
    ("LoadBalancingMapper", "get_rp_service_rule_set_redirect_location_path"): {"url": "/a"},
    ("LoadBalancingMapper", "get_rp_service_rule_url_path_begin_path"): {"path": "/a"},
    ("LoadBalancingMapper", "get_rp_service_rule_url_path_end_path"): {"path": "/a"},
    ("LoadBalancingMapper", "get_rp_service_rule_url_path_exact_path"): {"path": "/a"},
    ("LoadBalancingMapperV1_5", "get_rp_service_http_compression_mime_type_path"): {"value": "text/html"},
    ("OpenfabricMapperV1_5", "get_net_path"): {"value": "49.0001.1921.6800.1002.00"},
    ("QoSMapper", "get_class_field"): {"ptype": "shaper", "leaf": "bandwidth"},
    ("QoSMapper", "get_class_field_delete"): {"ptype": "shaper", "leaf": "bandwidth"},
    ("QoSMapper", "get_class_match_field"): {"ptype": "shaper", "leaf": "interface"},
    ("QoSMapper", "get_class_match_field_delete"): {"ptype": "shaper", "leaf": "interface"},
    ("PowerMapper", "get_at_path"): {"time": "19:30", "on": datetime.date(2030, 1, 31)},
    ("QoSMapper", "get_class_match_flag"): {"ptype": "shaper", "leaf": "ip/tcp/ack"},
    ("QoSMapper", "get_policy_field"): {"ptype": "shaper", "leaf": "bandwidth"},
    ("QoSMapper", "get_policy_field_delete"): {"ptype": "shaper", "leaf": "bandwidth"},
    ("QoSMapper", "get_policy_flag"): {"ptype": "cake", "leaf": "ack-filter"},
    ("QoSMapper", "get_precedence_field"): {"leaf": "queue-limit"},
    ("QoSMapper", "get_precedence_field_delete"): {"leaf": "queue-limit"},
    ("QoSMapperV1_5", "get_tmg_match_field"): {"leaf": "description"},
    ("RouteMapMapper", "moved_targets"): {"rules": ["10", "20"], "moves": [("10", "20")]},
    ("RouteMapper", "get_match_hop_limit"): {"policy_type": "route6", "op": "eq"},
    ("RouteMapper", "get_match_hop_limit_node_path"): {"policy_type": "route6"},
    ("RouteMapper", "get_match_hop_limit_path"): {"policy_type": "route6", "op": "eq"},
    ("RouteMapper", "get_match_icmpv6_path"): {"policy_type": "route6"},
    ("RouteMapper", "get_match_icmpv6_type"): {"policy_type": "route6"},
    ("RouteMapper", "get_match_icmpv6_type_path"): {"policy_type": "route6"},
    ("SystemMapper", "conntrack_rule_path"): {"table": "ignore"},
    ("SystemMapper", "conntrack_rule_table_path"): {"table": "ignore"},
    ("SystemMapper", "conntrack_rule_tree_paths"): {"table": "ignore"},
    ("SystemMapper", "conntrack_rules"): {"table": "ignore"},
}
# Tried for every parameter after its own sample, before the value lists the mapper serves.
POOL: Tuple[Any, ...] = (
    "10", "1", GOOD_NAME, "ipv4", "ipv6", "192.0.2.1", "sample", "in", "input", "forward", "2001:db8::1",
    "198.51.100.0/24", "2001:db8::/64", "00:11:22:33:44:55", "ingress", "source", "enable", "tcp", "tun0",
    "ttyS0", "strict", "576", "1400", "v0", "A" * 43 + "=",
)  # fmt: skip
# Of one value list of the mapper, and of the combinations of one method.
LIST_VALUES = 6
MAX_CALLS = 20000


def public_methods(mapper: Any) -> Iterator[Tuple[str, Callable[..., Any], List[str]]]:
    for name, method in inspect.getmembers(mapper, inspect.ismethod):
        parameters = list(inspect.signature(method).parameters)
        if parameters and not name.startswith(("_", "require_")):
            yield name, method, parameters


def served_values(mapper: Any) -> List[str]:
    """The first values of every list a method without arguments returns (``protocols()``, ``modes()``)."""
    values: List[str] = []
    for name, method in inspect.getmembers(mapper, inspect.ismethod):
        if name.startswith(("_", "get_")) or inspect.signature(method).parameters:
            continue
        served = method()
        if isinstance(served, (list, tuple, set, frozenset)) and all(isinstance(value, str) for value in served):
            values += sorted(served)[:LIST_VALUES] if isinstance(served, (set, frozenset)) else list(served)[:LIST_VALUES]
    return values


def _method_samples(mapper: Any, name: str) -> Tuple[Mapping[str, Any], ...]:
    for base in type(mapper).__mro__:
        if (base.__name__, name) in METHOD_SAMPLES:
            samples = METHOD_SAMPLES[(base.__name__, name)]
            return samples if isinstance(samples, tuple) else (samples,)
    return ({},)


def sample_call(
    mapper: Any, name: str, pool: Sequence[Any], fixed: Mapping[str, Any] = MappingProxyType({})
) -> Optional[Tuple[Any, ...]]:
    """Arguments the method takes, the fixed ones among them; None when no combination is taken."""
    method = getattr(mapper, name)
    choices = [
        [fixed[parameter]]
        if parameter in fixed
        else [*([SAMPLES[parameter]] if parameter in SAMPLES else []), *pool]
        for parameter in inspect.signature(method).parameters
    ]
    first = [options[0] for options in choices]
    one_changed = (
        (*first[:index], option, *first[index + 1 :]) for index, options in enumerate(choices) for option in options
    )
    for arguments in itertools.islice(itertools.chain(one_changed, itertools.product(*choices)), MAX_CALLS):
        try:
            method(*arguments)
        except (ValueError, TypeError, KeyError, AttributeError, NotImplementedError):
            continue
        return arguments
    return None


def _path(result: Any) -> Optional[List[str]]:
    """The result when it is a CLI path: a list of words."""
    if isinstance(result, list) and result and all(isinstance(word, str) for word in result):
        return result
    return None


def _with(arguments: Tuple[Any, ...], index: int, value: str) -> Tuple[Any, ...]:
    return (*arguments[:index], value, *arguments[index + 1 :])


def lands_where(
    method: Callable[..., Any], arguments: Tuple[Any, ...], index: int, takes: Callable[[Sequence[str]], bool]
) -> bool:
    """Whether the argument is a word of the path that ``takes`` accepts, given the words before it."""
    try:
        path = _path(method(*_with(arguments, index, MARKER)))
    except (ValueError, TypeError, KeyError, AttributeError, NotImplementedError):
        return False
    return path is not None and any(word == MARKER and takes(path[:at]) for at, word in enumerate(path))


def interface_arguments(
    name: str, method: Callable[..., Any], parameters: List[str], arguments: Tuple[Any, ...]
) -> List[int]:
    """Index of every argument of a call that is an interface name (see the file header)."""
    return [
        index
        for index, parameter in enumerate(parameters)
        if names_an_interface(name, parameter) or lands_where(method, arguments, index, takes_an_interface)
    ]


def is_exempt(mapper: Any, name: str, parameter: str) -> bool:
    bases = {base.__name__ for base in type(mapper).__mro__}
    return any(cls in bases and (method, taken) == (name, parameter) for cls, method, taken, _reason in EXEMPTIONS)


def refuses(method: Callable[..., Any], arguments: Tuple[Any, ...], index: int, value: str, refusal: str) -> bool:
    """Whether the call is refused with the shared text."""
    try:
        method(*_with(arguments, index, value))
    except ValueError as error:
        return str(error).endswith(refusal)
    return False


def is_match(feature: str, name: str) -> bool:
    return feature in MATCH_FEATURES or (feature, name) in MATCH_METHODS


def problems(
    method: Callable[..., Any], arguments: Tuple[Any, ...], index: int, match: bool, refusal: str = REFUSAL
) -> List[str]:
    """What is wrong with the check of one interface argument."""
    bad = [name for name in BAD_NAMES if not (match and name in MATCHES)] + list(NO_MATCHES if match else ())
    found = [f"takes {name!r}" for name in bad if not refuses(method, arguments, index, name, refusal)]
    for name in (GOOD_NAME, *GOOD_NAMES, *(MATCHES if match else ())):
        try:
            path = _path(method(*_with(arguments, index, name)))
        except ValueError as error:
            found.append(f"refuses {name!r}: {error}")
            continue
        if path is None or name not in path:
            found.append(f"does not put {name!r} in the path")
    return found


@functools.cache
def calls(version: str) -> Dict[str, Dict[str, List[Tuple[Any, ...]]]]:
    """feature -> method -> the calls it is read with (none when no arguments fit), of every registered mapper."""
    found: Dict[str, Dict[str, List[Tuple[Any, ...]]]] = {}
    for feature, mapper in sorted(CommandMapperRegistry.get_all_mappers(version).items()):
        pool = list(dict.fromkeys([*POOL, *served_values(mapper)]))
        found[feature] = {}
        for name, _method, _parameters in public_methods(mapper):
            samples = [sample_call(mapper, name, pool, fixed) for fixed in _method_samples(mapper, name)]
            found[feature][name] = [arguments for arguments in samples if arguments is not None]
    return found


def path_calls(version: str, feature: str) -> Iterator[Tuple[str, Callable[..., Any], List[str], Tuple[Any, ...]]]:
    """(name, method, parameters, arguments) of every call of a feature's mapper that returns a path."""
    for name, method, parameters in public_methods(CommandMapperRegistry.get_mapper(feature, version)):
        for arguments in calls(version)[feature][name]:
            if _path(method(*arguments)) is not None:
                yield name, method, parameters, arguments


FEATURES = [
    (feature, version) for version in VERSIONS for feature in sorted(CommandMapperRegistry.get_all_mappers(version))
]


@pytest.mark.parametrize("feature, version", FEATURES)
def test_every_method_can_be_called(feature, version):
    mapper = CommandMapperRegistry.get_mapper(feature, version)
    uncalled = {
        name for name, found in calls(version)[feature].items() if len(found) < len(_method_samples(mapper, name))
    }
    if version == VERSIONS[0]:
        # A leaf only 1.5 has: the 1.4 mapper refuses it whatever the arguments.
        uncalled -= {name for name, found in calls(VERSIONS[1])[feature].items() if found}
    assert uncalled == set(), "no sample call: add the arguments these methods take to METHOD_SAMPLES"


@pytest.mark.parametrize("feature, version", FEATURES)
def test_a_method_that_takes_an_interface_returns_a_path(feature, version):
    """A call the check test cannot read is named in NO_PATH, and no sample spoils a path."""
    mapper = CommandMapperRegistry.get_mapper(feature, version)
    bases = {base.__name__ for base in type(mapper).__mro__}
    unread = set()
    for name, method, parameters in public_methods(mapper):
        for arguments in calls(version)[feature][name]:
            result = method(*arguments)
            if _path(result) is not None:
                continue
            spoiled = isinstance(result, list) and any(isinstance(word, str) for word in result)
            # ``ifname`` is qos's name for an interface; its paths are found by where the value lands.
            if spoiled or any(
                parameter == "ifname" or names_an_interface(name, parameter) for parameter in parameters
            ):
                unread.add(name)
    assert unread == {name for cls, name, _reason in NO_PATH if cls in bases and hasattr(mapper, name)}


@pytest.mark.parametrize("feature, version", FEATURES)
def test_every_interface_name_is_checked(feature, version):
    mapper = CommandMapperRegistry.get_mapper(feature, version)
    found = []
    for name, method, parameters, arguments in path_calls(version, feature):
        wrong = {
            index: problems(method, arguments, index, is_match(feature, name))
            for index in interface_arguments(name, method, parameters, arguments)
            if not is_exempt(mapper, name, parameters[index])
        }
        for index in range(len(parameters)):
            if lands_where(method, arguments, index, takes_an_address_or_interface):
                wrong[index] = problems(method, arguments, index, match=False, refusal=ADDRESS_REFUSAL)
        found += [f"{name}({parameters[index]}) {problem}" for index, those in wrong.items() for problem in those]
    assert found == [], "check the name with the interface checks of value_checks.py"


# ---------------------------------------------------------------------------
# The enumeration and its tables
# ---------------------------------------------------------------------------


def found_arguments(version: str) -> Set[Tuple[str, str, str]]:
    """(feature, method, parameter) of every interface argument, the exempt ones too."""
    return {
        (feature, name, parameters[index])
        for feature in CommandMapperRegistry.get_all_mappers(version)
        for name, method, parameters, arguments in path_calls(version, feature)
        for index in interface_arguments(name, method, parameters, arguments)
    }


# One row per way an interface argument is found: by its name, as the value of an interface leaf, by the
# leaf it lands under, by the tag of an interface type, and through a method that takes the node name.
KNOWN = {
    ("bgp", "get_af_local_install_interface_delete", "value"),
    ("dhcp_relay", "get_listen_interface", "interface"),
    ("firewall_ipv6", "rule_path", "value"),
    ("interface_bonding", "get_vif_c_dhcpv6_options_pd_interface_sla_id", "pd_interface"),
    ("interface_bonding", "get_primary", "primary"),
    ("interface_ethernet", "get_vif_s_mirror_ingress", "target"),
    ("interface_ethernet", "get_vif_s_mirror_egress", "target"),
    ("interface_virtual_ethernet", "get_peer_name", "peer"),
    ("ipsec", "get_profile_bind_tunnel_path", "tunnel"),
    ("lldp", "get_interface_location_elin", "name"),
    ("nat66", "get_source_rule_outbound_interface_name", "name"),
    ("ospf", "get_interface_cost", "iface"),
    ("qos", "get_class_match_field", "value"),
    ("qos", "get_interface_ingress", "ifname"),
}
KNOWN_1_5 = {
    ("container", "get_network_type_macvlan_parent", "parent"),
    ("interface_vpp", "get_bridge_member", "member"),
    ("interface_vpp", "get_gre", "name"),
    ("ipsec", "get_ra_connection_bind_path", "value"),
    ("router_advert", "get_prefix_base_interface", "value"),
}


@pytest.mark.parametrize("version", VERSIONS)
def test_the_enumeration_finds_the_known_arguments(version):
    known = KNOWN | (KNOWN_1_5 if version == VERSIONS[1] else set())
    assert known - found_arguments(version) == set()


@pytest.mark.parametrize("version", VERSIONS)
def test_the_enumeration_finds_both_interface_nodes_of_a_firewall_rule(version):
    nodes = {node for name, _method, _parameters, (_chain, _rule, _custom, node, *_rest) in _rule_paths(version)}
    assert nodes == INTERFACE_NAME_NODES


def _rule_paths(version):
    return [call for call in path_calls(version, "firewall_ipv4") if call[0] == "rule_path"]


@pytest.mark.parametrize("version", VERSIONS)
def test_the_enumeration_finds_the_address_or_interface_leaves(version):
    found = {
        (feature, name)
        for feature in CommandMapperRegistry.get_all_mappers(version)
        for name, method, parameters, arguments in path_calls(version, feature)
        for index in range(len(parameters))
        if lands_where(method, arguments, index, takes_an_address_or_interface)
    }
    assert found == {
        ("bgp", "get_neighbor_update_source"),
        ("bgp", "get_peer_group_update_source"),
        ("system", "get_name_server_path"),
    }


def test_a_value_of_an_interface_leaf_method_is_an_interface_name():
    """``..._interface_delete(value)`` and ``..._interface_path(value)`` name an interface as ``..._interface`` does."""
    assert names_an_interface("get_x_interface_delete", "value")
    assert names_an_interface("get_x_interface_delete_path", "value")
    # The value of a further leaf below an interface is that leaf's, not a name.
    assert not names_an_interface("get_route_interface_distance", "value")
    assert not names_an_interface("get_interface_cost", "value")


def test_every_table_row_is_live():
    """An exemption or a match row that names no interface argument of any mapper goes."""
    found = set().union(*(found_arguments(version) for version in VERSIONS))
    methods = {(feature, name) for feature, name, _parameter in found}
    assert MATCH_METHODS - methods == set()
    assert MATCH_FEATURES - {feature for feature, _name in methods} == set()
    mappers = [mapper for version in VERSIONS for mapper in CommandMapperRegistry.get_all_mappers(version).items()]
    for cls, name, parameter, reason in EXEMPTIONS:
        features = {
            feature for feature, mapper in mappers if cls in {base.__name__ for base in type(mapper).__mro__}
        }
        assert reason and any((feature, name, parameter) in found for feature in features), (cls, name, parameter)
    known = {(base.__name__, name) for _feature, mapper in mappers for base in type(mapper).__mro__ for name in dir(base)}
    assert set(METHOD_SAMPLES) - known == set()
    assert {(cls, name) for cls, name, _reason in NO_PATH} - known == set()
    assert all(reason for _cls, _name, reason in NO_PATH)


@pytest.mark.parametrize("cls, parameter, taken, reason", FEATURE_RULE_PARAMETERS)
def test_a_feature_rule_parameter_is_not_an_interface_name(cls, parameter, taken, reason):
    """The row is live: methods take the parameter, and the rule refuses an interface name
    the shared check takes, with its own text."""
    assert reason and parameter not in INTERFACE_PARAMETERS
    mappers = [
        mapper
        for version in VERSIONS
        for mapper in CommandMapperRegistry.get_all_mappers(version).values()
        if cls in {base.__name__ for base in type(mapper).__mro__}
    ]
    assert mappers, f"no registered mapper is a {cls}"
    for mapper in mappers:
        methods = [method for _name, method, parameters in public_methods(mapper) if parameters == [parameter]]
        assert methods, f"{cls} has no path method that takes only {parameter}"
        for method in methods:
            assert _path(method(taken))
            with pytest.raises(ValueError) as refusal:
                method(GOOD_NAME)
            assert REFUSAL not in str(refusal.value)


class StubMapper:
    """Checked and unchecked interface leaves, for the self-tests below."""

    def get_source_interface(self, value: str) -> List[str]:
        return ["service", "stub", "source-interface", interface_name("source-interface", value)]

    def get_source_interface_delete(self, value: str) -> List[str]:
        return ["service", "stub", "source-interface", value]

    def get_member(self, member: str) -> List[str]:
        return ["service", "stub", "interface", member]

    def get_match(self, name: str) -> List[str]:
        return ["service", "stub", "interface", interface_names("interface", name)]

    def get_mirror(self, interface: str, target: str) -> List[str]:
        return ["interfaces", "stub", interface_name("interface", interface), "mirror", "ingress", target]

    def get_description(self, text: str) -> List[str]:
        return ["service", "stub", "description", text]


def test_an_interface_argument_without_the_check_is_reported():
    stub = StubMapper()
    found = {}
    for name, method, parameters in public_methods(stub):
        arguments = sample_call(stub, name, POOL)
        assert arguments is not None
        for index in interface_arguments(name, method, parameters, arguments):
            found[name, parameters[index]] = problems(method, arguments, index, match=False)
    unchecked = [f"takes {bad!r}" for bad in BAD_NAMES]
    assert found == {
        ("get_source_interface", "value"): [],
        ("get_source_interface_delete", "value"): unchecked,
        ("get_member", "member"): unchecked,
        ("get_match", "name"): ["takes 'eth0,eth1'"],
        ("get_mirror", "interface"): [],
        ("get_mirror", "target"): unchecked,
    }
    assert problems(stub.get_match, (GOOD_NAME,), 0, match=True) == []
    assert "refuses 'eth0,eth1': source-interface must be an interface name" in problems(
        stub.get_source_interface, (GOOD_NAME,), 0, match=True
    )


@pytest.mark.parametrize(
    "before, taken",
    [
        ("interfaces ethernet", True),
        ("interfaces vpp bridge", True),
        ("interfaces vpp", False),
        ("interfaces", False),
        ("", False),
        ("service snmp mib interface-max", False),
        ("firewall group interface-group", False),
        ("interfaces dummy dum0 ipv6 address interface-identifier", False),
        ("nat source rule 10 outbound-interface name", True),
        ("nat source rule 10 outbound-interface group", False),
        ("interfaces dummy dum0 redirect", True),
        ("nat destination rule 10 translation redirect", False),
        ("vpn ipsec site-to-site peer P tunnel", False),
    ],
)
def test_where_an_interface_name_goes(before, taken):
    assert takes_an_interface(before.split()) is taken
