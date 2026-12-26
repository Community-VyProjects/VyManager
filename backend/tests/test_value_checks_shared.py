"""Project-wide locks for the shared lab value checks (``vyos_builders.value_checks``).

1. No builder or mapper module compiles its own copy of a regex the shared
   module compiles.
2. Every routing mapper path method that takes an interface name refuses a
   name that cannot be one CLI word, with the shared ``interface_name`` text.

Both tests enumerate the project; the only hand-kept lists are the exemptions
(each with its reason) and the sample arguments by parameter name.
"""

import ast
import inspect
from pathlib import Path
from typing import Any, Callable, Dict, Iterator, List, Optional, Set, Tuple

import pytest

from vyos_mappers import CommandMapperRegistry

BACKEND = Path(__file__).resolve().parents[1]
SHARED = BACKEND / "vyos_builders" / "value_checks.py"
PACKAGES = ("vyos_builders", "vyos_mappers")
VERSIONS = ("1.4", "1.5")

# ---------------------------------------------------------------------------
# 1. No copied regex
# ---------------------------------------------------------------------------

# (path relative to backend/, pattern as written, why the module keeps it)
REGEX_EXEMPTIONS: List[Tuple[str, str, str]] = []


def normalised(pattern: str) -> str:
    """A pattern without the anchors ``fullmatch`` makes redundant."""
    if pattern.startswith("^"):
        pattern = pattern[1:]
    for tail in ("\\Z", "$"):
        if pattern.endswith(tail):
            return pattern[: -len(tail)]
    return pattern


def compiled_patterns(source: str) -> Iterator[Tuple[int, str]]:
    """Line and pattern of every ``re.compile(<string literal>)``."""
    for node in ast.walk(ast.parse(source)):
        if (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and node.func.attr == "compile"
            and isinstance(node.func.value, ast.Name)
            and node.func.value.id == "re"
            and node.args
            and isinstance(node.args[0], ast.Constant)
            and isinstance(node.args[0].value, str)
        ):
            yield node.lineno, node.args[0].value


def project_modules() -> List[Path]:
    return [
        path
        for package in PACKAGES
        for path in sorted((BACKEND / package).rglob("*.py"))
        if path != SHARED
    ]


def copied_patterns() -> List[Tuple[str, int, str]]:
    shared = {normalised(pattern) for _, pattern in compiled_patterns(SHARED.read_text())}
    return [
        (path.relative_to(BACKEND).as_posix(), line, pattern)
        for path in project_modules()
        for line, pattern in compiled_patterns(path.read_text())
        if normalised(pattern) in shared
    ]


def test_normalised_strips_only_the_anchors():
    assert normalised("^[a-z]+$") == "[a-z]+"
    assert normalised(r"[a-z]+\Z") == "[a-z]+"
    assert normalised("[a-z]+") == "[a-z]+"
    assert normalised("a^b$c") == "a^b$c"


def test_compiled_patterns_reads_literals_only():
    source = 'import re\nA = re.compile(r"x+", re.ASCII)\nB = re.compile(PATTERN)\nC = other.compile("y")\n'
    assert list(compiled_patterns(source)) == [(2, "x+")]


def test_shared_module_patterns_are_found():
    assert len(list(compiled_patterns(SHARED.read_text()))) >= 8


def test_no_module_compiles_a_copy_of_a_shared_regex():
    exempt = {(path, pattern) for path, pattern, _reason in REGEX_EXEMPTIONS}
    copies = copied_patterns()
    offenders = [f"{path}:{line} {pattern!r}" for path, line, pattern in copies if (path, pattern) not in exempt]
    assert offenders == [], "use the function in vyos_builders/value_checks.py instead of a private regex"
    stale = exempt - {(path, pattern) for path, _line, pattern in copies}
    assert stale == set(), "exemption rows that match nothing"


# ---------------------------------------------------------------------------
# 2. Routing interface names are checked
# ---------------------------------------------------------------------------

INTERFACE_PARAMETERS = ("iface", "interface", "dhcp_interface", "interface_name", "excl_iface")
# A leaf whose value is an interface: ``get_..._interface(..., value)``.
INTERFACE_LEAF_SUFFIX = "_interface"
ROUTING_ROOT = "protocols"
GOOD_NAME = "eth0"
BAD_NAMES = ("eth 0", "eth0,x", "eth'0", "")
REFUSAL = "must be an interface name"

# Sample argument by parameter name, for the parameters next to an interface.
SAMPLES: Dict[str, str] = {
    "family": "ipv4",
    "table": "100",
    "destination": "198.51.100.0/24",
    "prefix": "198.51.100.0/24",
    "next_hop": "192.0.2.1",
    "address": "192.0.2.1",
    "neighbor": "192.0.2.1",
    "peer": "192.0.2.1",
    "target": "192.0.2.10",
    "source": "192.0.2.2",
    "kind": "arp",
    "mac": "00:11:22:33:44:55",
    "domain": "fab1",
    "group": "gold",
    "name": "sample",
    "profile": "sample",
    "password": "s3cret",
    "pwd": "s3cret",
    "afi": "ipv4-unicast",
    "acl": "10",
    "prefix_list": "sample",
    "key_id": "1",
    "value": "10",
    "val": "10",
    "interval": "100",
    "channel": "1",
    "decay": "42",
    "penalty": "100",
    "rtt_min": "10",
    "rtt_max": "200",
    "rxcost": "100",
    "mode": "disable",
    "iface_type": "wired",
    "circuit_type": "level-1",
    "policy": "sample",
    "group_name": "sample",
    "policy_type": "route",
    "rule_number": "10",
    "rule": "10",
}
# A sample that depends on the method (the same parameter name, another type).
METHOD_SAMPLES: Dict[Tuple[str, str], Dict[str, str]] = {
    ("BgpMapper", "get_af_local_install_interface"): {"afi": "ipv4-flowspec"},
    ("BgpMapperV1_5", "get_af_local_install_interface"): {"afi": "ipv4-flowspec"},
    ("PimMapper", "get_interface_igmp_join"): {"group": "239.1.1.1"},
    ("PimMapper", "get_interface_igmp_join_source"): {"group": "239.1.1.1"},
    ("Pim6Mapper", "get_interface_mld_join"): {"group": "ff0e::1"},
    ("Pim6Mapper", "get_interface_mld_join_source"): {"group": "ff0e::1", "source": "2001:db8::2"},
    ("StaticRoutesMapperV1_4", "get_route6_interface_segments"): {"destination": "2001:db8::/32"},
    ("StaticRoutesMapperV1_5", "get_route6_interface_segments"): {"destination": "2001:db8::/32"},
    ("StaticRoutesMapperV1_4", "get_route6_interface_segments_delete"): {"destination": "2001:db8::/32"},
    ("StaticRoutesMapperV1_5", "get_route6_interface_segments_delete"): {"destination": "2001:db8::/32"},
}

# (mapper class, method, why its interface-typed parameter is not one interface name)
INTERFACE_EXEMPTIONS: List[Tuple[str, str, str]] = []
# (mapper class, method, why the empty name is not refused); every other bad name still is.
EMPTY_NAME_EXEMPTIONS: List[Tuple[str, str, str]] = [
    (
        "BfdMapper",
        "get_peer_source_interface",
        "the builder's delete op builds the leaf path with an empty value and drops it",
    ),
]


def interface_parameters(name: str, parameters: List[str]) -> List[str]:
    found = [parameter for parameter in parameters if parameter in INTERFACE_PARAMETERS]
    if name.endswith(INTERFACE_LEAF_SUFFIX) and "value" in parameters and "value" not in found:
        found.append("value")
    return found


def interface_methods(mapper: Any) -> Iterator[Tuple[str, Callable[..., Any], List[str], List[str]]]:
    """Public methods of a mapper that take an interface: name, method, parameters, interface parameters."""
    for name, method in inspect.getmembers(mapper, inspect.ismethod):
        if name.startswith("_"):
            continue
        parameters = list(inspect.signature(method).parameters)
        takes = interface_parameters(name, parameters)
        if takes:
            yield name, method, parameters, takes


def arguments(cls: str, name: str, parameters: List[str], takes: List[str]) -> Tuple[Dict[str, str], List[str]]:
    """Sample keyword arguments with every interface set to GOOD_NAME, and the parameters with no sample."""
    samples = {**SAMPLES, **METHOD_SAMPLES.get((cls, name), {})}
    values = {parameter: GOOD_NAME for parameter in takes}
    missing = [parameter for parameter in parameters if parameter not in values and parameter not in samples]
    values.update({parameter: samples[parameter] for parameter in parameters if parameter in samples and parameter not in values})
    return values, missing


def path_of(method: Callable[..., Any], values: Dict[str, str]) -> Optional[List[str]]:
    """The path a method returns, or None when it does not return a CLI path."""
    result = method(**values)
    if isinstance(result, list) and result and all(isinstance(word, str) for word in result):
        return result
    return None


def mapper_roots(mapper: Any) -> Set[str]:
    """First path word of every method that can be called with the samples alone."""
    roots: Set[str] = set()
    for name, method in inspect.getmembers(mapper, inspect.ismethod):
        if name.startswith("_") or name == "parse_config":
            continue
        parameters = list(inspect.signature(method).parameters)
        values, missing = arguments(type(mapper).__name__, name, parameters, interface_parameters(name, parameters))
        if missing:
            continue
        try:
            path = path_of(method, values)
        except (ValueError, TypeError, KeyError, AttributeError, NotImplementedError):
            continue
        if path:
            roots.add(path[0])
    return roots


def routing_interface_cases() -> Tuple[List[Tuple[str, str, str, str]], List[str]]:
    """(feature, version, mapper class, method) of every interface path method of a routing mapper,
    and the mappers with such methods whose root no sample call could tell."""
    cases, unknown = [], []
    for version in VERSIONS:
        for feature, mapper in sorted(CommandMapperRegistry.get_all_mappers(version).items()):
            names = [name for name, *_ in interface_methods(mapper)]
            roots = mapper_roots(mapper)
            if names and not roots:
                unknown.append(f"{feature} {version} ({type(mapper).__name__})")
            if ROUTING_ROOT in roots:
                cases += [(feature, version, type(mapper).__name__, name) for name in names]
    return cases, unknown


CASES, UNKNOWN_ROOT = routing_interface_cases()
EXEMPT = {(cls, name) for cls, name, _reason in INTERFACE_EXEMPTIONS}
EMPTY_EXEMPT = {(cls, name) for cls, name, _reason in EMPTY_NAME_EXEMPTIONS}


def _call(feature: str, version: str, name: str) -> Tuple[Callable[..., Any], Dict[str, str], List[str], List[str]]:
    mapper = CommandMapperRegistry.get_mapper(feature, version)
    method = getattr(mapper, name)
    parameters = list(inspect.signature(method).parameters)
    takes = interface_parameters(name, parameters)
    values, missing = arguments(type(mapper).__name__, name, parameters, takes)
    return method, values, missing, takes


def _accepts(feature: str, version: str, name: str) -> bool:
    method, values, missing, _takes = _call(feature, version, name)
    try:
        return not missing and bool(path_of(method, values))
    except ValueError:
        return False


def test_the_enumeration_finds_the_routing_mappers():
    features = {feature for feature, _version, _cls, _name in CASES}
    assert {"pim", "pim6", "static_routes", "failover", "openfabric", "traffic_engineering"} <= features
    assert not {"suricata", "interface_ethernet", "firewall_zones", "nat"} & features


def test_every_mapper_with_an_interface_method_has_a_known_root():
    assert UNKNOWN_ROOT == [], "no method of these mappers returns a path with the samples: add samples"


def test_every_interface_exemption_still_exists():
    known = {(cls, name) for _feature, _version, cls, name in CASES}
    assert (EXEMPT | EMPTY_EXEMPT) - known == set(), "exemption rows that match no mapper method"


@pytest.mark.parametrize(
    "feature, version, cls, name", CASES, ids=[f"{feature}-{version}-{name}" for feature, version, _cls, name in CASES]
)
def test_routing_interface_name_is_checked(feature, version, cls, name):
    if (cls, name) in EXEMPT:
        pytest.skip("exempt: not a single interface name")
    method, values, missing, takes = _call(feature, version, name)
    assert not missing, f"add a sample for the parameter(s) {missing} of {cls}.{name} to SAMPLES or METHOD_SAMPLES"
    try:
        path = path_of(method, values)
    except ValueError as error:
        # A leaf only 1.5 has: the 1.4 mapper refuses it whatever the value.
        assert version == VERSIONS[0] and _accepts(feature, VERSIONS[1], name), (
            f"{cls}.{name} refuses the sample arguments {values}: {error}"
        )
        pytest.skip(f"version gate on {version}: {error}")
    assert path is not None, f"{cls}.{name} takes an interface but returns no path"
    if path[0] != ROUTING_ROOT:
        pytest.skip(f"root {path[0]} is not a routing path")
    assert GOOD_NAME in path
    for parameter in takes:
        for bad in BAD_NAMES:
            if bad == "" and (cls, name) in EMPTY_EXEMPT:
                assert method(**{**values, parameter: bad}), "the exemption is stale: the empty name is refused"
                continue
            with pytest.raises(ValueError, match=REFUSAL):
                method(**{**values, parameter: bad})
