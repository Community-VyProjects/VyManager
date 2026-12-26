"""Project-wide locks for the shared lab value checks (``vyos_builders.value_checks``).

1. No builder or mapper module keeps its own copy of a regex the shared module
   compiles.
2. No builder or mapper module keeps a private copy of a shared check under the
   check's name or under a name the removed copies had, or of a shared constant.
3. Every routing mapper path method that takes an interface name refuses a
   name that cannot be one CLI word, with the shared ``interface_name`` text.

The tests enumerate the project; the only hand-kept lists are the exemptions
(each with its reason), the private names of removed copies and the sample
arguments by parameter name.

Limits of the regex scan: it reads a pattern written as a string literal in a ``re`` call, or as a module- or
class-level string constant whose name a ``re`` call of a builder or mapper module is given. It does not read a
pattern built at run time, or one that reaches the ``re`` call under another name (a local variable, an alias).
"""

import ast
import functools
import inspect
from pathlib import Path
from typing import Any, Callable, Dict, FrozenSet, Iterator, List, Optional, Set, Tuple

import pytest

from tests.interface_name_ops import BAD_NAMES, INTERFACE_PARAMETERS, VERSIONS, names_an_interface
from vyos_builders.value_checks import interface_name
from vyos_mappers import CommandMapperRegistry

BACKEND = Path(__file__).resolve().parents[1]
SHARED = BACKEND / "vyos_builders" / "value_checks.py"
PACKAGES = ("vyos_builders", "vyos_mappers")
SHARED_MODULE = "vyos_builders.value_checks"

# ---------------------------------------------------------------------------
# 1. No copied regex
# ---------------------------------------------------------------------------

REGEX_CALLS = ("compile", "fullmatch", "match", "search")
# Each module is read by several scans; parse it once.
_parsed = functools.cache(ast.parse)

# (path relative to backend/, pattern as written, why the module keeps it)
REGEX_EXEMPTIONS: List[Tuple[str, str, str]] = [
    (
        "vyos_mappers/dhcpv6_server/dhcpv6_server_versions/v1_5.py",
        "[A-Za-z0-9][-.A-Za-z0-9]*",
        "MAPPING_PATTERN is the per-version static-mapping name regex capabilities serve to the screen "
        "(1.4 has another); on 1.5 the lab regex is spelled like the fqdn one",
    ),
]


def _closes_at_the_end(pattern: str) -> bool:
    """Whether the group that opens the pattern closes at its last character."""
    depth, in_class, index = 0, False, 0
    while index < len(pattern):
        char = pattern[index]
        if char == "\\":
            index += 2
            continue
        if in_class:
            in_class = char != "]"
        elif char == "[":
            in_class = True
        elif char == "(":
            depth += 1
        elif char == ")":
            depth -= 1
            if depth == 0:
                return index == len(pattern) - 1
        index += 1
    return False


def _without_anchors(pattern: str) -> str:
    for head in ("^", "\\A"):
        if pattern.startswith(head):
            pattern = pattern[len(head) :]
            break
    for tail in ("\\Z", "$"):
        if pattern.endswith(tail) and not pattern.endswith("\\" + tail):
            return pattern[: -len(tail)]
    return pattern


def normalised(pattern: str) -> str:
    r"""One spelling for patterns that match the same text under ``fullmatch``.

    ``[0-9]`` reads as ``\d``; a leading ``^`` or ``\A``, a trailing ``$`` or
    ``\Z`` and one group around the whole pattern go.
    """
    pattern = _without_anchors(pattern.replace("[0-9]", "\\d"))
    if pattern.startswith("(?:"):
        opening = 3
    elif pattern.startswith("(") and not pattern.startswith("(?"):
        opening = 1
    else:
        opening = 0
    if opening and _closes_at_the_end(pattern):
        pattern = pattern[opening:-1]
    return _without_anchors(pattern)


def _regex_calls(tree: ast.AST) -> Iterator[ast.Call]:
    """Every ``re.compile`` / ``fullmatch`` / ``match`` / ``search`` call that has a first argument."""
    for node in ast.walk(tree):
        if (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and node.func.attr in REGEX_CALLS
            and isinstance(node.func.value, ast.Name)
            and node.func.value.id == "re"
            and node.args
        ):
            yield node


def _string_constants(tree: ast.Module) -> Iterator[Tuple[str, int, str]]:
    """Name, line and value of every module- or class-level string constant."""
    scopes: List[ast.AST] = [tree] + [node for node in ast.walk(tree) if isinstance(node, ast.ClassDef)]
    for scope in scopes:
        for node in getattr(scope, "body"):
            if not isinstance(node, (ast.Assign, ast.AnnAssign)):
                continue
            value = node.value
            if not (isinstance(value, ast.Constant) and isinstance(value.value, str)):
                continue
            for target in node.targets if isinstance(node, ast.Assign) else [node.target]:
                if isinstance(target, ast.Name):
                    yield target.id, node.lineno, value.value


def regex_names(source: str) -> Set[str]:
    """Names (a bare name, or the attribute of ``x.NAME``) some ``re`` call of the module is given as its pattern."""
    names: Set[str] = set()
    for call in _regex_calls(_parsed(source)):
        first = call.args[0]
        if isinstance(first, ast.Name):
            names.add(first.id)
        elif isinstance(first, ast.Attribute):
            names.add(first.attr)
    return names


def regex_patterns(source: str, names: FrozenSet[str] = frozenset()) -> Iterator[Tuple[int, str]]:
    """Line and pattern of every regex the module spells out (see the limits in the file header).

    ``names`` are the pattern names the ``re`` calls of other modules are given.
    """
    tree = _parsed(source)
    for call in _regex_calls(tree):
        first = call.args[0]
        if isinstance(first, ast.Constant) and isinstance(first.value, str):
            yield call.lineno, first.value
    named = regex_names(source) | names
    for name, line, value in _string_constants(tree):
        if name in named:
            yield line, value


@functools.cache
def shared_patterns() -> FrozenSet[str]:
    return frozenset(normalised(pattern) for _, pattern in regex_patterns(SHARED.read_text()))


def copies_in(source: str, names: FrozenSet[str] = frozenset()) -> List[Tuple[int, str]]:
    """Line and pattern of every regex in the source that the shared module compiles too."""
    shared = shared_patterns()
    return [(line, pattern) for line, pattern in regex_patterns(source, names) if normalised(pattern) in shared]


def project_modules() -> List[Path]:
    """Every builder and mapper module but the shared one and the config readers."""
    return [
        path
        for package in PACKAGES
        for path in sorted((BACKEND / package).rglob("*.py"))
        if path != SHARED and not path.name.endswith("config_parse.py")
    ]


def copied_patterns() -> List[Tuple[str, int, str]]:
    sources = {path: path.read_text() for path in project_modules()}
    names = frozenset(name for source in sources.values() for name in regex_names(source))
    return [
        (path.relative_to(BACKEND).as_posix(), line, pattern)
        for path, source in sources.items()
        for line, pattern in copies_in(source, names)
    ]


def test_normalised_reads_every_spelling_as_one():
    assert normalised("^[a-z]+$") == "[a-z]+"
    assert normalised(r"\A[a-z]+\Z") == "[a-z]+"
    assert normalised("(?:[a-z]+)") == normalised("([a-z]+)") == normalised("^(?:[a-z]+)$") == "[a-z]+"
    assert normalised("[0-9]{1,10}") == r"\d{1,10}"
    # Kept: an anchor inside, an escaped dollar, a group that does not span the pattern, a lookahead.
    assert normalised("a^b$c") == "a^b$c"
    assert normalised(r"a\$") == r"a\$"
    assert normalised("(?:a)|(?:b)") == "(?:a)|(?:b)"
    assert normalised("(?:a)+") == "(?:a)+"
    assert normalised("(?=a)b") == "(?=a)b"
    assert normalised(r"[)]\)(a)") == r"[)]\)(a)"


# The copies this branch removed, in the spellings they had on beta.
REMOVED_COPIES = [
    ('import re\nX = re.compile(r"\\d{1,10}", re.ASCII)\n', r"\d{1,10}"),
    ('import re\nX = re.compile(r"[0-9]{1,10}")\n', "[0-9]{1,10}"),
    ('import re\nX = re.compile(r"[-_a-zA-Z0-9]+\\Z")\n', r"[-_a-zA-Z0-9]+\Z"),
    ('import re\nX = re.compile(r"^[-_a-zA-Z0-9][\\w\\-\\.\\+]*$")\n', r"^[-_a-zA-Z0-9][\w\-\.\+]*$"),
    ('import re\nX = re.compile(r"(?:(?![,\'\\"])[\\x21-\\x7e])+\\Z")\n', "(?:(?![,'\\\"])[\\x21-\\x7e])+\\Z"),
    (
        'import re\nNAME = r"[-_a-zA-Z0-9][\\w\\-\\.\\+]*"\n\ndef check(v):\n    return re.fullmatch(NAME, v, re.ASCII)\n',
        r"[-_a-zA-Z0-9][\w\-\.\+]*",
    ),
    (
        'import re\n\nclass M:\n    NAME: str = "[-_a-zA-Z0-9]{1,32}"\n\ndef check(m, v):\n    return re.fullmatch(m.NAME, v)\n',
        "[-_a-zA-Z0-9]{1,32}",
    ),
    ('import re\n\ndef check(v):\n    return re.fullmatch(r"[A-Za-z0-9][-.A-Za-z0-9]*", v)\n', "[A-Za-z0-9][-.A-Za-z0-9]*"),
    ('import re\n\ndef check(v):\n    return re.match(r"(?:0|[1-9][0-9]{0,9})$", v)\n', "(?:0|[1-9][0-9]{0,9})$"),
    ('import re\n\ndef check(v):\n    return re.search(r"\\A([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}\\Z", v)\n', r"\A([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}\Z"),
]
# Not a copy: another pattern, a pattern nothing matches with, another module's ``compile``.
NOT_COPIES = [
    'import re\nX = re.compile(r"tun[0-9]+")\n',
    'import re\nX = re.compile(r"\\d{1,5}")\n',
    'import re\nX = re.compile(r"[-_a-zA-Z0-9]+\\.[a-z]+")\n',
    'import re\n\ndef check(v):\n    return re.fullmatch(r"[a-z0-9-]+", v)\n',
    'import re\nNAME = "[-_a-zA-Z0-9]+"\nOTHER = "x+"\n\ndef check(v):\n    return re.fullmatch(OTHER, v)\n',
    'import re\n\ndef check(v):\n    NAME = "[-_a-zA-Z0-9]+"\n    return re.fullmatch(NAME + "x", v)\n',
    'import re\nX = re.compile(PATTERN)\nY = other.compile(r"\\d{1,10}")\n',
]


@pytest.mark.parametrize("source, pattern", REMOVED_COPIES, ids=[pattern for _source, pattern in REMOVED_COPIES])
def test_the_scan_catches_a_removed_copy(tmp_path, source, pattern):
    module = tmp_path / "copy.py"
    module.write_text(source)
    assert [found for _line, found in copies_in(module.read_text())] == [pattern]


@pytest.mark.parametrize("source", NOT_COPIES)
def test_the_scan_leaves_another_pattern_alone(tmp_path, source):
    module = tmp_path / "other.py"
    module.write_text(source)
    assert copies_in(module.read_text()) == []


def test_shared_module_patterns_and_names_are_found():
    assert len(shared_patterns()) >= 8
    checks, constants = shared_names()
    assert {"choice", "description", "number", "padded_number", "interface_name", "fqdn"} <= checks
    assert {"DESCRIPTION_MAX_LENGTH", "PORT"} <= constants


def test_no_module_keeps_a_copy_of_a_shared_regex():
    exempt = {(path, pattern) for path, pattern, _reason in REGEX_EXEMPTIONS}
    copies = copied_patterns()
    offenders = [f"{path}:{line} {pattern!r}" for path, line, pattern in copies if (path, pattern) not in exempt]
    assert offenders == [], "use the function in vyos_builders/value_checks.py instead of a private regex"
    stale = exempt - {(path, pattern) for path, _line, pattern in copies}
    assert stale == set(), "exemption rows that match nothing"


# ---------------------------------------------------------------------------
# 2. No private copy of a shared check or constant
# ---------------------------------------------------------------------------

# Private names the copies this branch removed had, beside the shared names themselves.
REMOVED_COPY_NAMES = frozenset({
    "_one_of", "_member", "_require_choice", "_require_value", "_known", "_in_range", "_n", "_interface",
    "_is_ip_address", "_ip", "_ipv4", "_ipv6", "_ipv6_prefix",
})  # fmt: skip

# (path relative to backend/, function or constant name, why the module keeps it)
COPY_EXEMPTIONS: List[Tuple[str, str, str]] = [
    (
        "vyos_builders/system/system_batch_builder.py",
        "_in_range",
        "the lab numeric validator takes any count of leading zeros and beta accepts them; "
        "padded_number stops at ten digits or the digit count of the bound",
    ),
    (
        "vyos_builders/route/route_batch_builder.py",
        "DESCRIPTION_MAX_LENGTH",
        "a real copy in a builder outside this change, with its own description check: #2312",
    ),
]


def _public_names(tree: ast.Module) -> Tuple[Set[str], Set[str]]:
    """Public function names and public constant names a module defines at its top level."""
    functions = {node.name for node in tree.body if isinstance(node, ast.FunctionDef) and not node.name.startswith("_")}
    constants = {
        target.id
        for node in tree.body
        if isinstance(node, (ast.Assign, ast.AnnAssign))
        for target in (node.targets if isinstance(node, ast.Assign) else [node.target])
        if isinstance(target, ast.Name) and not target.id.startswith("_")
    }
    return functions, constants


@functools.cache
def shared_names() -> Tuple[FrozenSet[str], FrozenSet[str]]:
    """The public checks and the public constants of the shared module."""
    checks, constants = _public_names(_parsed(SHARED.read_text()))
    return frozenset(checks), frozenset(constants)


def private_copies(source: str) -> List[Tuple[int, str]]:
    """Line and name of each function or constant that stands in for a shared one.

    A function named after a shared check (with or without a leading
    underscore), or after a removed copy, has to be a thin binder: its body
    uses a function imported from the shared module. A module does not assign
    a constant the shared module defines.
    """
    checks, constants = shared_names()
    watched = checks | {f"_{name}" for name in checks} | REMOVED_COPY_NAMES
    tree = _parsed(source)
    imported = {
        alias.asname or alias.name
        for node in ast.walk(tree)
        if isinstance(node, ast.ImportFrom) and node.module == SHARED_MODULE
        for alias in node.names
    }
    found = []
    for node in ast.walk(tree):
        if isinstance(node, ast.FunctionDef) and node.name in watched:
            used = {inner.id for inner in ast.walk(node) if isinstance(inner, ast.Name)}
            if not used & imported:
                found.append((node.lineno, node.name))
    _functions, assigned = _public_names(tree)
    found += [(0, name) for name in sorted(assigned & constants)]
    return found


def test_private_copies_reports_a_copy_and_passes_a_thin_binder():
    copy = "def _choice(label, value, allowed):\n    if value not in allowed:\n        raise ValueError(label)\n    return value\n"
    member = "class M:\n    def _one_of(self, value, allowed):\n        if value not in allowed:\n            raise ValueError(value)\n"
    binder = (
        f"from {SHARED_MODULE} import number\n\nRANGES = {{}}\n\n"
        "def _number(key, value):\n    return number(key, value, RANGES[key])\n"
    )
    aliased = f"from {SHARED_MODULE} import description as _text\n\ndef _description(value):\n    return _text(value)\n"
    assert private_copies(copy) == [(1, "_choice")]
    assert private_copies(member) == [(2, "_one_of")]
    assert private_copies("DESCRIPTION_MAX_LENGTH = 255\nPORT = {}\n") == [(0, "DESCRIPTION_MAX_LENGTH"), (0, "PORT")]
    assert private_copies(binder) == private_copies(aliased) == []
    assert private_copies("def _other(value, allowed):\n    return value in allowed\n") == []


def test_no_module_keeps_a_private_copy_of_a_shared_check():
    exempt = {(path, name) for path, name, _reason in COPY_EXEMPTIONS}
    copies = [
        (path.relative_to(BACKEND).as_posix(), line, name)
        for path in project_modules()
        for line, name in private_copies(path.read_text())
    ]
    offenders = [f"{path}:{line} {name}" for path, line, name in copies if (path, name) not in exempt]
    assert offenders == [], "call the function in vyos_builders/value_checks.py; a helper may only bind a table or label to it"
    stale = exempt - {(path, name) for path, _line, name in copies}
    assert stale == set(), "exemption rows that match nothing"


# ---------------------------------------------------------------------------
# 3. Routing interface names are checked
# ---------------------------------------------------------------------------

ROUTING_ROOT = "protocols"
GOOD_NAME = "eth0"
REFUSAL = "must be an interface name"
ROUTING_FEATURES = {
    "babel", "bfd", "bgp", "failover", "igmp_proxy", "isis", "mpls", "openfabric", "ospf", "ospfv3", "pim", "pim6",
    "rip", "ripng", "segment_routing", "static_routes", "traffic_engineering",
}  # fmt: skip
# Routing features whose interface path methods only one version has.
ONLY_1_5 = {"openfabric", "traffic_engineering"}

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
    ("BgpMapper", "get_af_local_install_interface_delete"): {"afi": "ipv4-flowspec"},
    ("BgpMapperV1_5", "get_af_local_install_interface_delete"): {"afi": "ipv4-flowspec"},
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
# (mapper class, why it has interface path methods outside ``protocols`` beside the routing ones)
MIXED_ROOT_EXEMPTIONS: List[Tuple[str, str]] = []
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


def interface_parameters(name: str, parameters: List[str]) -> List[str]:
    return [parameter for parameter in parameters if names_an_interface(name, parameter)]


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


def unchecked(method: Callable[..., Any], values: Dict[str, str], takes: List[str]) -> List[Tuple[str, str]]:
    """(parameter, bad name) pairs the method does not refuse with the shared interface text."""
    passed = []
    for parameter in takes:
        for bad in BAD_NAMES:
            try:
                method(**{**values, parameter: bad})
            except ValueError as error:
                if REFUSAL in str(error):
                    continue
            passed.append((parameter, bad))
    return passed


def _root(mapper: Any, name: str) -> Optional[str]:
    """First path word of an interface method, or None when the samples do not reach a path."""
    method = getattr(mapper, name)
    parameters = list(inspect.signature(method).parameters)
    values, missing = arguments(type(mapper).__name__, name, parameters, interface_parameters(name, parameters))
    if missing:
        return None
    try:
        path = path_of(method, values)
    except ValueError:
        return None
    return path[0] if path else None


def routing_interface_cases() -> Tuple[List[Tuple[str, str, str, str]], List[str], Set[str]]:
    """(feature, version, mapper class, method) of every interface path method of a routing mapper
    that is not exempt and whose path is not known to start elsewhere; the mappers with such methods
    whose root no sample call could tell; and the mapper classes with interface methods under both
    ``protocols`` and another root."""
    exempt = {(cls, name) for cls, name, _reason in INTERFACE_EXEMPTIONS}
    cases, unknown, mixed = [], [], set()
    for version in VERSIONS:
        for feature, mapper in sorted(CommandMapperRegistry.get_all_mappers(version).items()):
            cls = type(mapper).__name__
            names = [name for name, *_ in interface_methods(mapper)]
            roots = mapper_roots(mapper)
            if names and not roots:
                unknown.append(f"{feature} {version} ({cls})")
            if ROUTING_ROOT not in roots:
                continue
            for name in names:
                if _root(mapper, name) not in (None, ROUTING_ROOT):
                    mixed.add(cls)
                elif (cls, name) not in exempt:
                    cases.append((feature, version, cls, name))
    return cases, unknown, mixed


CASES, UNKNOWN_ROOT, MIXED_ROOT = routing_interface_cases()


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
    for version in VERSIONS:
        found = {feature for feature, case_version, _cls, _name in CASES if case_version == version}
        expected = ROUTING_FEATURES - (ONLY_1_5 if version == VERSIONS[0] else set())
        assert expected <= found, f"{version}: no interface path method found for {sorted(expected - found)}"
        assert not {"suricata", "interface_ethernet", "firewall_zones", "nat"} & found
    assert len(ROUTING_FEATURES) == 17


def test_a_value_of_an_interface_leaf_method_is_enumerated():
    """``..._interface_delete(value)`` and ``..._interface_path(value)`` name an interface as ``..._interface`` does."""
    names = {name for feature, _version, _cls, name in CASES if feature == "bgp"}
    assert {"get_af_local_install_interface", "get_af_local_install_interface_delete"} <= names
    assert interface_parameters("get_x_interface_delete", ["afi", "value"]) == ["value"]
    assert interface_parameters("get_x_interface_delete_path", ["value"]) == ["value"]
    assert interface_parameters("get_x_interface_path", ["value"]) == ["value"]
    # The value of a further leaf below an interface is that leaf's, not a name.
    assert interface_parameters("get_route_interface_distance", ["interface", "value"]) == ["interface"]
    assert interface_parameters("get_interface_cost", ["value"]) == []


class StubMapper:
    """A mapper with a checked and an unchecked interface leaf, for the self-test below."""

    def get_source_interface_path(self, value: str) -> List[str]:
        return [ROUTING_ROOT, "stub", "source-interface", interface_name("source-interface", value)]

    def get_source_interface_delete(self, value: str) -> List[str]:
        return [ROUTING_ROOT, "stub", "source-interface", value]

    def get_member(self, iface: str) -> List[str]:
        return [ROUTING_ROOT, "stub", "member", iface]


def test_an_interface_method_without_the_check_is_reported():
    stub = StubMapper()
    found = {name: (method, takes) for name, method, _parameters, takes in interface_methods(stub)}
    assert sorted(found) == ["get_member", "get_source_interface_delete", "get_source_interface_path"]
    passed = {name: unchecked(method, {takes[0]: GOOD_NAME}, takes) for name, (method, takes) in found.items()}
    assert passed["get_source_interface_path"] == []
    assert passed["get_source_interface_delete"] == [("value", bad) for bad in BAD_NAMES]
    assert passed["get_member"] == [("iface", bad) for bad in BAD_NAMES]


def test_every_mapper_with_an_interface_method_has_a_known_root():
    assert UNKNOWN_ROOT == [], "no method of these mappers returns a path with the samples: add samples"


def test_every_interface_exemption_still_exists():
    known = {
        (type(mapper).__name__, name)
        for version in VERSIONS
        for mapper in CommandMapperRegistry.get_all_mappers(version).values()
        for name, *_ in interface_methods(mapper)
    }
    exempt = {(cls, name) for cls, name, _reason in INTERFACE_EXEMPTIONS}
    assert exempt - known == set(), "exemption rows that match no mapper method"
    assert all(reason for _cls, _name, reason in INTERFACE_EXEMPTIONS)


def test_a_routing_mapper_with_interface_methods_under_another_root_is_listed():
    assert MIXED_ROOT == {cls for cls, _reason in MIXED_ROOT_EXEMPTIONS}, (
        "a routing mapper with interface path methods outside protocols needs a row with the reason, "
        "and a row whose mapper no longer has one goes"
    )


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
        methods = [
            method
            for name, method in inspect.getmembers(mapper, inspect.ismethod)
            if not name.startswith("_") and list(inspect.signature(method).parameters) == [parameter]
        ]
        assert methods, f"{cls} has no path method that takes only {parameter}"
        for method in methods:
            assert path_of(method, {parameter: taken})
            with pytest.raises(ValueError) as refusal:
                method(**{parameter: GOOD_NAME})
            assert REFUSAL not in str(refusal.value)


@pytest.mark.parametrize(
    "feature, version, cls, name", CASES, ids=[f"{feature}-{version}-{name}" for feature, version, _cls, name in CASES]
)
def test_routing_interface_name_is_checked(feature, version, cls, name):
    method, values, missing, takes = _call(feature, version, name)
    assert not missing, f"add a sample for the parameter(s) {missing} of {cls}.{name} to SAMPLES or METHOD_SAMPLES"
    try:
        path = path_of(method, values)
    except ValueError as error:
        # A leaf only 1.5 has: the 1.4 mapper refuses it whatever the value.
        assert version == VERSIONS[0] and _accepts(feature, VERSIONS[1], name), (
            f"{cls}.{name} refuses the sample arguments {values}: {error}"
        )
        return
    assert path is not None, f"{cls}.{name} takes an interface but returns no path"
    assert path[0] == ROUTING_ROOT and GOOD_NAME in path
    assert unchecked(method, values, takes) == [], f"{cls}.{name} does not refuse these names with the shared text"


def test_a_constant_another_module_matches_with_is_read():
    """The DHCPv6 copy: the mapper module held the pattern, the builder module gave it to ``re.fullmatch``."""
    holder = 'NAME_PATTERN = r"[-_a-zA-Z0-9][\\w\\-\\.\\+]*"\n'
    user = "import re\nfrom holder import NAME_PATTERN\n\ndef check(v):\n    return re.fullmatch(NAME_PATTERN, v, re.ASCII)\n"
    assert copies_in(holder) == []
    assert copies_in(holder, frozenset(regex_names(user))) == [(1, r"[-_a-zA-Z0-9][\w\-\.\+]*")]
