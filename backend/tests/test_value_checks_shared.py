r"""Project-wide locks for the shared lab value checks (``vyos_builders.value_checks``).

1. No builder, mapper or router module keeps its own copy of a regex the shared
   module compiles, or of a regex of ``RETIRED_PATTERNS``: the number
   patterns the module had before #2310 and the time-unit one it builds at
   run time, which the scan of the module cannot read.
2. No builder or mapper module keeps a private copy of a shared check under the
   check's name or under a name the removed copies had, or of a shared constant;
   a function named after a shared check binds that check and no other; no
   function writes out the description length check, a decimal range check or the
   per-version allowlist gate (``supported``); and no function of a builder,
   mapper or router module refuses a value that is not in a list with a
   ``ValueError`` of its own instead of the shared ``choice`` or ``supported``.
3. Every routing mapper path method that takes an interface name refuses a
   name that cannot be one CLI word, with the shared ``interface_name`` text.

The tests enumerate the project; the only hand-kept lists are the exemptions
(each with its reason), the retired number patterns (each with its reason),
the private names of removed copies, the sample
arguments by parameter name, and the routing features the enumeration must at
least find (``ROUTING_FEATURES``, with ``ONLY_1_5``): a floor, not the list of
what is checked.

The source scans (1 and 2) read the modules ``project_modules`` lists: all of ``vyos_builders`` and
``vyos_mappers`` (the regex scan and the inline-choice scan also all of ``routers``) but the shared module itself
and every module whose file name ends in ``config_parse.py``: no scan reads those.

Limits of the regex scan: it reads four things. The string literal that is the first positional argument of
``re.compile``, ``re.fullmatch``, ``re.match`` or ``re.search``, called on the name ``re``. The string literal a
call of any function is given as its ``pattern=`` keyword (``Field``, ``Query``, ``Path``, ``constr``,
``StringConstraints``; ``regex=``, the older spelling, too), which is also how the literal of
``re.compile(pattern="...")`` is read. Every string literal that an assignment to a name in a module body or a
class body holds (also one under an ``if``, ``try``, ``with``, loop or ``match`` of that body), given to ``re``
or not (capabilities may serve it): the string assigned, or the strings
written in the dict, tuple, list or set display assigned, however deep (the keys and the values of a dict, the
items of the others). And every string literal a ``return`` statement of a function, method or coroutine holds
in the same way: the string returned, or the strings written in the display returned. It does not read the
literal of ``re.findall``, ``re.sub``, ``re.subn``, ``re.split`` or ``re.finditer``, of a ``compile`` imported
by ``from re import compile`` or of ``re`` under another name; a name given as ``pattern=`` or returned (the
constant behind it is read where it is assigned at module or class level); a string a call is given in any other
place (``frozenset({...})``, ``dict(name=...)``, ``MappingProxyType({...})``); a string below a conditional
expression, in an f-string or in a concatenation (a pattern built at run time); an assignment to anything but a
name (``TABLE["key"] = ...``, ``self.pattern = ...``) or an augmented one (``TABLE += (...)``); a string or a
table a function keeps in a local variable and does not write out in its ``return`` statement; a string that is
the default of a parameter; what a lambda
answers or a generator yields. A string is a copy when the whole of it is a shared pattern once normalised; a
shared pattern inside a longer one is not. The order inside a character class does not matter, unless the class
holds an escape other than ``\w``, ``\d``, ``\-``, ``\.``, ``\+``, holds a ``[`` or opens with ``]``: such a class is compared
as written. ``0-9`` and ``\d`` inside a larger class are not one spelling.

Limits of the function scans: one function is read at a time, so a check split over two functions is not seen;
the scans of a private copy, a description length, a hand-written number range and an allowlist gate read
``def`` and not ``async def`` (no builder or mapper has a coroutine; the inline-choice scan reads both);
a function counts as calling a shared check only when it reads the imported name and does not bind that name
itself (a parameter of any kind, a local variable, a loop, ``with``, ``except`` or walrus target, also a walrus
inside one of its comprehensions, an inner function or class, an inner import from another module; a scope
nested in the function binds for itself and what is below it; the body of an inner class binds nothing for the
function, and a name that body assigns and then reads is read as the module's; a name a ``match`` pattern captures is not read as
bound);
a number parsed by anything but ``int()`` of a value that comes from an argument (an argument stored on an
attribute or a table item first, ``self.v = v`` then ``int(self.v)``, is not followed), or tested with ``==`` / ``in``, and
a length limit other than 255 / 256 are not copies. The allowlist-gate scan sees a membership test beside a
``raise`` only when a string of the same function holds a gate text (``is not supported``, ``on this device``)
written in one piece, and not when its list is the ``versioned_nodes()`` call itself (#2319).

The inline-choice scan (#2315) reads the refusal whatever its text: it reports a function that raises
``ValueError`` and tests a membership (``in`` / ``not in``) whose left side is no constant and whose right side
is neither a string constant (a substring test) nor the ``versioned_nodes()`` call. Its limits: one function is
read at a time, so a membership tested in one function and refused in another is not seen (a nested function is
read with the function around it, and both are reported); a function that reads the shared ``choice`` or
``supported`` is not read further, so a second, hand-written list refusal in it is not seen; a refusal raised as
another exception type (``HTTPException``, ``KeyError``) is not seen, nor is a ``ValueError`` kept in a name and
raised by that name (``error = ValueError(...)``, ``raise error``). A list tested without ``in`` is seen in
two spellings. As ``<table>.get(<value>)`` with no default, the value anything but a constant, beside a test for ``None`` or a truth test of the lookup or of the
name it was assigned to: the operand of a ``not``, or the test of an ``if``, a conditional expression or a
``while``, read through ``and`` / ``or`` (a lookup with a fallback, ``... or {}``, is not that; nor is a name the
lookup reached through a chained or unpacking assignment, ``m = n = TABLE.get(v)``; nor is the truth
of an ``and`` / ``or`` result kept in a name first, ``bool(node)``, ``assert node``, the ``if`` of a
comprehension or ``all(TABLE.get(v) for v in values)``). And as a set operation:
a ``-`` or an ordering (``<=``, ``>=``, ``<``, ``>``) with a set written out on one side (``set(...)``,
``frozenset(...)``, a set display or comprehension, or the keys of a dict, ``<x>.keys()``), a ``-=`` of such a
set, or a call of ``.difference(...)``, ``.issubset(...)`` or ``.issuperset(...)`` on anything. Not seen: a
difference or an ordering of two names that hold sets (``keys - ALLOWED``) or of ``.items()`` views,
``.difference_update``, ``^`` and ``.symmetric_difference``, ``.isdisjoint`` and ``&`` (a deny list), a table
lookup behind a helper call (``leaf.rel(...) is None``, ``not self.redistribute_protocols(afi)``), a chain of
``==``, a ``match`` and a caught ``KeyError``. It
does not read which way the test points: a function that tests a membership for another reason and raises
``ValueError`` is reported, and has a row in ``CHOICE_EXEMPTIONS`` with the reason.
"""

import ast
import functools
import inspect
from pathlib import Path
from typing import Any, Callable, Dict, FrozenSet, Iterator, List, Optional, Set, Tuple, TypeGuard

import pytest

from tests.interface_name_ops import BAD_NAMES, INTERFACE_PARAMETERS, VERSIONS, names_an_interface
from vyos_builders.value_checks import interface_name
from vyos_mappers import CommandMapperRegistry

BACKEND = Path(__file__).resolve().parents[1]
SHARED = BACKEND / "vyos_builders" / "value_checks.py"
PACKAGES = ("vyos_builders", "vyos_mappers")
# The regex scan (#2314) and the inline-choice scan (#2315) read the routers too.
WITH_ROUTERS = (*PACKAGES, "routers")
SHARED_MODULE = "vyos_builders.value_checks"

# ---------------------------------------------------------------------------
# 1. No copied regex
# ---------------------------------------------------------------------------

REGEX_CALLS = ("compile", "fullmatch", "match", "search")
# The keyword a pydantic field or a FastAPI parameter takes its regex as (``regex`` is the older spelling).
PATTERN_KEYWORDS = ("pattern", "regex")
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
    (
        "vyos_mappers/vrf_names.py",
        "[A-Za-z0-9_-]+",
        "VRF_NAME_CHARACTERS_V1_5 is the character class of the 1.5 lab vrf-name validator (1.4 has none): a "
        "per-version rule the VRF, local-route and route-map mappers hand to the shared vrf_name check (and the "
        "VRF capabilities to the screen), not a name check of its own; its characters are those of the "
        "prefix-list name regex",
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


# What a simple character class may hold beside plain characters and ranges of them, and how each is spelled
# once sorted: an escaped hyphen, dot or plus is that character.
CLASS_ESCAPES = {"\\w": "\\w", "\\d": "\\d", "\\-": "-", "\\.": ".", "\\+": "+"}


def _class_members(body: str) -> Optional[List[str]]:
    """The ranges, characters and escapes between the brackets of a character class, or None when it
    holds an escape outside ``CLASS_ESCAPES`` or a bracket."""
    members, index = [], 0
    while index < len(body):
        if body[index] == "\\":
            escape = body[index : index + 2]
            if escape not in CLASS_ESCAPES:
                return None
            members.append(CLASS_ESCAPES[escape])
            index += 2
        elif body[index] == "[":
            return None
        elif body[index + 1 : index + 2] == "-" and body[index + 2 : index + 3] not in ("", "\\", "["):
            members.append(body[index : index + 3])
            index += 3
        else:
            members.append(body[index])
            index += 1
    return members


def _class_end(pattern: str, start: int) -> int:
    """Index of the first unescaped ``]`` at or after ``start``; the length of the pattern when there is none."""
    index = start
    while index < len(pattern) and pattern[index] != "]":
        index += 2 if pattern[index] == "\\" else 1
    return min(index, len(pattern))


def _with_sorted_classes(pattern: str) -> str:
    """The pattern with the members of each simple character class in one order: a hyphen first, then
    the ranges, characters and escapes sorted. A class ``_class_members`` cannot read, one that opens
    with ``]`` and an unclosed one stay as written."""
    out, index = [], 0
    while index < len(pattern):
        if pattern[index] == "\\":
            out.append(pattern[index : index + 2])
            index += 2
            continue
        if pattern[index] != "[":
            out.append(pattern[index])
            index += 1
            continue
        negation = "^" if pattern.startswith("^", index + 1) else ""
        body = index + 1 + len(negation)
        end = _class_end(pattern, body)
        literal_bracket = end == body
        if literal_bracket:
            end = _class_end(pattern, body + 1)
        if end == len(pattern):
            out.append(pattern[index:])
            break
        members = None if literal_bracket else _class_members(pattern[body:end])
        if members is None:
            out.append(pattern[index : end + 1])
        else:
            rest = sorted(set(members) - {"-"})
            out.append("[" + negation + ("-" if "-" in members else "") + "".join(rest) + "]")
        index = end + 1
    return "".join(out)


def normalised(pattern: str) -> str:
    r"""One spelling for patterns that match the same text under ``fullmatch``.

    The members of a simple character class are sorted (``[A-Za-z0-9_-]`` is
    ``[-_a-zA-Z0-9]``); ``[0-9]`` reads as ``\d``; a leading ``^`` or ``\A``, a
    trailing ``$`` or ``\Z`` and one group around the whole pattern go.
    """
    pattern = _without_anchors(_with_sorted_classes(pattern).replace("[0-9]", "\\d"))
    if pattern.startswith("(?:"):
        opening = 3
    elif pattern.startswith("(") and not pattern.startswith("(?"):
        opening = 1
    else:
        opening = 0
    if opening and _closes_at_the_end(pattern):
        pattern = pattern[opening:-1]
    return _without_anchors(pattern)


def _is_regex_call(node: ast.AST) -> TypeGuard[ast.Call]:
    """A ``re.compile`` / ``fullmatch`` / ``match`` / ``search`` call that has a first argument."""
    return (
        isinstance(node, ast.Call)
        and isinstance(node.func, ast.Attribute)
        and node.func.attr in REGEX_CALLS
        and isinstance(node.func.value, ast.Name)
        and node.func.value.id == "re"
        and bool(node.args)
    )


def _regex_calls(tree: ast.AST) -> Iterator[ast.Call]:
    for node in ast.walk(tree):
        if _is_regex_call(node):
            yield node


def _held_strings(node: Optional[ast.expr]) -> Iterator[Tuple[int, str]]:
    """Line and value of every string literal an expression is, or holds in a dict, tuple, list or
    set display, however deep: the keys and values of a dict, the items of the others. A string
    below anything else (a call, a conditional, an f-string, a concatenation) is not read."""
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        yield node.lineno, node.value
    elif isinstance(node, ast.Dict):
        for item in (*node.keys, *node.values):
            yield from _held_strings(item)
    elif isinstance(node, (ast.Tuple, ast.List, ast.Set)):
        for item in node.elts:
            yield from _held_strings(item)


def _body_statements(scope: ast.AST) -> Iterator[ast.stmt]:
    """Every statement of a module or class body, those under an ``if``, ``try``, ``with``, loop or
    ``match`` of that body too; a function or class defined in it is yielded and not entered."""
    stack: List[ast.AST] = list(getattr(scope, "body"))
    while stack:
        node = stack.pop()
        if isinstance(node, ast.stmt):
            yield node
        if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            stack.extend(
                child
                for child in ast.iter_child_nodes(node)
                if isinstance(child, (ast.stmt, ast.ExceptHandler, ast.match_case))
            )


def _string_constants(tree: ast.Module) -> Iterator[Tuple[str, int, str]]:
    """Name, line and value of every string literal a module- or class-level assignment to a name
    holds (``_body_statements``: also one under an ``if`` or ``try`` of that body): the string
    assigned, or the strings of the display assigned (``_held_strings``)."""
    scopes: List[ast.AST] = [tree] + [node for node in ast.walk(tree) if isinstance(node, ast.ClassDef)]
    for scope in scopes:
        for node in _body_statements(scope):
            if not isinstance(node, (ast.Assign, ast.AnnAssign)):
                continue
            for target in node.targets if isinstance(node, ast.Assign) else [node.target]:
                if isinstance(target, ast.Name):
                    for line, value in _held_strings(node.value):
                        yield target.id, line, value


def _returned_strings(tree: ast.AST) -> Iterator[Tuple[int, str]]:
    """Line and value of every string literal a ``return`` statement holds: the string returned, or
    the strings of the display returned (``_held_strings``). This is how a mapper method serves a
    regex to the capabilities."""
    for node in ast.walk(tree):
        if isinstance(node, ast.Return):
            yield from _held_strings(node.value)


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


def _keyword_patterns(tree: ast.AST) -> Iterator[Tuple[int, str]]:
    """Line and pattern of every string literal some call is given as a ``pattern=`` (or ``regex=``)
    keyword: how a request model or a route parameter writes its regex (``Field``, ``Query``, ``Path``,
    ``constr``, ``StringConstraints``)."""
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call):
            continue
        for keyword in node.keywords:
            value = keyword.value
            if keyword.arg in PATTERN_KEYWORDS and isinstance(value, ast.Constant) and isinstance(value.value, str):
                yield value.lineno, value.value


def _literal_patterns(tree: ast.Module) -> Iterator[Tuple[int, str]]:
    """Line and pattern of every string literal a ``re`` call is given as its pattern, or any call as
    a ``pattern=`` keyword."""
    for call in _regex_calls(tree):
        first = call.args[0]
        if isinstance(first, ast.Constant) and isinstance(first.value, str):
            yield call.lineno, first.value
    yield from _keyword_patterns(tree)


def candidate_patterns(source: str) -> Iterator[Tuple[int, str]]:
    """Line and text of everything in a builder, mapper or router module that may be a regex: the literals its
    ``re`` calls and ``pattern=`` keywords are given, every string literal a module- or class-level assignment
    to a name holds and every string literal a ``return`` statement holds (see the limits in the file header)."""
    tree = _parsed(source)
    yield from _literal_patterns(tree)
    for _name, line, value in _string_constants(tree):
        yield line, value
    yield from _returned_strings(tree)


@functools.cache
def shared_patterns() -> FrozenSet[str]:
    """What the shared module matches with: the literals of its ``re`` calls and the constants they are given."""
    source = SHARED.read_text()
    tree, named = _parsed(source), regex_names(source)
    patterns = [pattern for _line, pattern in _literal_patterns(tree)]
    patterns += [value for name, _line, value in _string_constants(tree) if name in named]
    return frozenset(map(normalised, patterns))


# Regexes the shared module compiled on beta and no longer does, with what each was, and the one it builds at
# run time now. A private copy of one would bring a third number rule back, so the scan reads them as it reads
# a shared pattern.
RETIRED_PATTERNS: Dict[str, str] = {
    r"\d{1,10}": "padded_number on beta: ASCII digits with leading zeros, ten at most; stored_number has no digit cap (#2310)",
    "[0-9]{1,10}": "the same rule as the copies on beta spelled it (#2310)",
    r"0|[1-9]\d{0,9}": "number on beta: a plain decimal of ten digits at most; the bounds decide the length now (#2310)",
    r"(\d+)([smhdw])": "a count and its time unit in seconds_or_units on beta: the count took leading zeros (#2310)",
    r"(0|[1-9]\d*)([smhdw])": (
        "the same since #2310, with a plain count: the shared module builds it from its plain-decimal pattern in an "
        "f-string, which the scan of the shared module cannot read, so it is listed here"
    ),
}


def copies_in(source: str) -> List[Tuple[int, str]]:
    """Line and pattern of every regex in the source that the shared module compiles too, or that is a
    row of ``RETIRED_PATTERNS`` (a number pattern of beta, or one the module builds at run time)."""
    shared = shared_patterns() | frozenset(map(normalised, RETIRED_PATTERNS))
    return [(line, pattern) for line, pattern in candidate_patterns(source) if normalised(pattern) in shared]


def project_modules(packages: Tuple[str, ...] = PACKAGES, backend: Path = BACKEND) -> List[Path]:
    """Every module of the packages (the builders and mappers, unless told otherwise) below the backend
    root, but the shared one and the config readers."""
    return [
        path
        for package in packages
        for path in sorted((backend / package).rglob("*.py"))
        if path != backend / SHARED.relative_to(BACKEND) and not path.name.endswith("config_parse.py")
    ]


def copied_patterns(backend: Path = BACKEND) -> List[Tuple[str, int, str]]:
    """Path, line and pattern of every copy of a shared regex in the builders, mappers and routers below
    the backend root."""
    return [
        (path.relative_to(backend).as_posix(), line, pattern)
        for path in project_modules(WITH_ROUTERS, backend)
        for line, pattern in copies_in(path.read_text())
    ]


def test_normalised_reads_every_spelling_as_one():
    assert normalised("^[a-z]+$") == "[a-z]+"
    assert normalised(r"\A[a-z]+\Z") == "[a-z]+"
    assert normalised("(?:[a-z]+)") == normalised("([a-z]+)") == normalised("^(?:[a-z]+)$") == "[a-z]+"
    assert normalised("[0-9]{1,10}") == r"\d{1,10}"
    # The order inside a simple character class does not matter; an escaped hyphen, dot or plus is the character.
    assert normalised("^[A-Za-z0-9_-]+$") == normalised("[-_a-zA-Z0-9]+") == normalised(r"[0-9a-zA-Z_\-]+")
    assert normalised(r"[\w\-\.\+]*") == normalised(r"[-+.\w]*") == normalised(r"[.\w+-]*")
    assert normalised("[^b-da]") == normalised("[^ab-d]") == "[^ab-d]"
    assert normalised("[a-c]") != normalised("[abc]") and normalised("[^a-z]") != normalised("[a-z]")
    assert normalised("[a-z][0-9A-Z]") != normalised("[0-9A-Z][a-z]")
    # Kept as written: another escape in the class, a class that opens with ``]``, an unclosed class,
    # an escaped bracket outside a class.
    assert normalised(r"[z\sa]") == r"[z\sa]"
    assert normalised(r"[z\x21-\x7ea]") == r"[z\x21-\x7ea]"
    assert normalised("[]ba]") == "[]ba]" and normalised("[^]ba]x") == "[^]ba]x"
    assert normalised("[ba") == "[ba" and normalised("x[") == "x["
    assert normalised(r"\[ba]") == r"\[ba]"
    # Kept: an anchor inside, an escaped dollar, a group that does not span the pattern, a lookahead.
    assert normalised("a^b$c") == "a^b$c"
    assert normalised(r"a\$") == r"a\$"
    assert normalised("(?:a)|(?:b)") == "(?:a)|(?:b)"
    assert normalised("(?:a)+") == "(?:a)+"
    assert normalised("(?=a)b") == "(?=a)b"
    assert normalised(r"[)]\)(a)") == r"[)]\)(a)"


# The copies the shared module replaced, in the spellings they had on beta. The decimal rows come twice: in
# the spellings the number rules had on beta (``RETIRED_PATTERNS``, which stay refused) and in the pattern
# the shared module compiles since #2310.
REMOVED_COPIES = [
    ('import re\nX = re.compile(r"\\d{1,10}", re.ASCII)\n', r"\d{1,10}"),
    ('import re\nX = re.compile(r"[0-9]{1,10}")\n', "[0-9]{1,10}"),
    ('import re\nPART = re.compile(r"(\\d+)([smhdw])", re.ASCII)\n', r"(\d+)([smhdw])"),
    ('import re\nPART = re.compile(r"(0|[1-9]\\d*)([smhdw])", re.ASCII)\n', r"(0|[1-9]\d*)([smhdw])"),
    ('import re\n\ndef check(v):\n    return re.match(r"(?:0|[1-9][0-9]{0,9})$", v)\n', "(?:0|[1-9][0-9]{0,9})$"),
    ('import re\nX = re.compile(pattern=r"\\d{1,10}")\n', r"\d{1,10}"),
    ('NAMES = {"x+", r"\\d{1,10}"}\n', r"\d{1,10}"),
    ('async def pattern():\n    if FLAG:\n        return "x+"\n    return r"\\d{1,10}", "y+"\n', r"\d{1,10}"),
    ('class M:\n    if FLAG:\n        NAME = r"\\d{1,10}"\n', r"\d{1,10}"),
    ('import re\nX = re.compile(r"0|[1-9]\\d*", re.ASCII)\n', r"0|[1-9]\d*"),
    ('import re\nX = re.compile(r"0|[1-9][0-9]*")\n', "0|[1-9][0-9]*"),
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
    ('import re\n\ndef check(v):\n    return re.match(r"(?:0|[1-9][0-9]*)$", v)\n', "(?:0|[1-9][0-9]*)$"),
    ('import re\n\ndef check(v):\n    return re.search(r"\\A([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}\\Z", v)\n', r"\A([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}\Z"),
    # A constant no ``re`` call of the module is given: capabilities served it (policy-list ``name_pattern``),
    # or another module matched with it (the DHCPv6 mapper constant the builder gave to ``re.fullmatch``).
    ('ALPHANUMERIC_NAME = "[-_a-zA-Z0-9]+"\n', "[-_a-zA-Z0-9]+"),
    ('class M:\n    NAME_PATTERN = r"[-_a-zA-Z0-9][\\w\\-\\.\\+]*"\n', r"[-_a-zA-Z0-9][\w\-\.\+]*"),
    ('import re\nNAME = "^[-_a-zA-Z0-9]+$"\nOTHER = "x+"\n\ndef check(v):\n    return re.fullmatch(OTHER, v)\n', "^[-_a-zA-Z0-9]+$"),
    # The same class in another order.
    ('import re\nX = re.compile(r"^[A-Za-z0-9_-]+$")\n', "^[A-Za-z0-9_-]+$"),
    ('NAME = r"[0-9a-zA-Z_\\-]{1,32}"\n', r"[0-9a-zA-Z_\-]{1,32}"),
    ('import re\n\ndef check(v):\n    return re.fullmatch(r"[0-9A-Za-z_-][+.\\w-]*", v)\n', r"[0-9A-Za-z_-][+.\w-]*"),
    # The two router copies (#2314): the dynamic DNS entry name and the PKI object name.
    ('import re\nNAME_PATTERN = re.compile(r"[-_a-zA-Z0-9]+")\n', "[-_a-zA-Z0-9]+"),
    ('import re\nNAME_PATTERN = re.compile(r"[-_a-zA-Z0-9][\\w\\-\\.\\+]*", re.ASCII)\n', r"[-_a-zA-Z0-9][\w\-\.\+]*"),
    # Not on beta, but how a router writes a regex: the ``pattern=`` keyword of a request-model field, of a
    # route parameter and of a constrained string type (``regex=`` is the older spelling of the keyword).
    ('class Body(BaseModel):\n    name: str = Field(..., pattern=r"^[-_a-zA-Z0-9]+$")\n', "^[-_a-zA-Z0-9]+$"),
    (
        '@router.get("/items")\nasync def items(name: str = Query(None, pattern="[A-Za-z0-9_-]+")):\n    return name\n',
        "[A-Za-z0-9_-]+",
    ),
    (
        '@router.get("/items/{name}")\nasync def item(name: Annotated[str, Path(pattern=r"[-_a-zA-Z0-9][\\w\\-\\.\\+]*")]):\n    return name\n',
        r"[-_a-zA-Z0-9][\w\-\.\+]*",
    ),
    ('Name = constr(pattern=r"[-_a-zA-Z0-9]{1,32}")\n', "[-_a-zA-Z0-9]{1,32}"),
    ('Name = Annotated[str, StringConstraints(pattern=r"[A-Za-z0-9][-.A-Za-z0-9]*")]\n', "[A-Za-z0-9][-.A-Za-z0-9]*"),
    ('import re\nX = re.compile(pattern=r"0|[1-9]\\d*")\n', r"0|[1-9]\d*"),
    ('class Body(BaseModel):\n    name: str = Field(..., regex="^[-_a-zA-Z0-9]+$")\n', "^[-_a-zA-Z0-9]+$"),
    # A regex kept in a table or served by a method, as the firewall groups mapper (``_OTHER_NAME_PATTERNS``)
    # and the wireless mapper (``patterns()``) write theirs: in a dict, tuple, list or set display assigned at
    # module or class level (nested too, a dict key too), and in what a ``return`` statement holds.
    ('_NAME_PATTERNS = {\n    "domain-group": r"[a-zA-Z_][-_.a-zA-Z0-9]*",\n    "address-group": r"[-_a-zA-Z0-9]+",\n}\n', "[-_a-zA-Z0-9]+"),
    ('class M:\n    PATTERNS = ("tun[0-9]+", r"[-_a-zA-Z0-9]{1,32}")\n', "[-_a-zA-Z0-9]{1,32}"),
    ('class M:\n    PATTERNS: Dict[str, str] = {"name": r"^[A-Za-z0-9_-]+$"}\n', "^[A-Za-z0-9_-]+$"),
    ('NAMES = ["x+", r"[A-Za-z0-9][-.A-Za-z0-9]*"]\n', "[A-Za-z0-9][-.A-Za-z0-9]*"),
    ('NAMES = {"x+", r"0|[1-9]\\d*"}\n', r"0|[1-9]\d*"),
    ('LABELS = {r"[-_a-zA-Z0-9]+": "name", "x+": "other"}\n', "[-_a-zA-Z0-9]+"),
    ('TABLE = {"groups": [("x", "x+"), ("name", r"[-_a-zA-Z0-9][\\w\\-\\.\\+]*")]}\n', r"[-_a-zA-Z0-9][\w\-\.\+]*"),
    (
        'class M:\n    def patterns(self):\n        return {\n            "stbc": r"[1-3]+",\n            "name": r"[-_a-zA-Z0-9]+",\n        }\n',
        "[-_a-zA-Z0-9]+",
    ),
    ('class M:\n    def name_pattern(self):\n        return r"^[-_a-zA-Z0-9][\\w\\-\\.\\+]*$"\n', r"^[-_a-zA-Z0-9][\w\-\.\+]*$"),
    ('class M:\n    def patterns(self):\n        return ["x+", (r"[-_a-zA-Z0-9]{1,32}", "y+")]\n', "[-_a-zA-Z0-9]{1,32}"),
    ('async def pattern():\n    if FLAG:\n        return "x+"\n    return r"0|[1-9]\\d*", "y+"\n', r"0|[1-9]\d*"),
    # An assignment under a compound statement of the module or class body.
    ('import sys\n\nif sys.version_info >= (3, 12):\n    NAME = r"[-_a-zA-Z0-9]+"\nelse:\n    NAME = "x+"\n', "[-_a-zA-Z0-9]+"),
    ('try:\n    import fast\nexcept ImportError:\n    PATTERNS = {"name": r"[-_a-zA-Z0-9]{1,32}"}\n', "[-_a-zA-Z0-9]{1,32}"),
    ('class M:\n    if FLAG:\n        NAME = r"0|[1-9]\\d*"\n', r"0|[1-9]\d*"),
    ('match MODE:\n    case "strict":\n        NAME = r"[-_a-zA-Z0-9]+"\n    case _:\n        NAME = "x+"\n', "[-_a-zA-Z0-9]+"),
]
# Not a copy: another pattern, a constant that is no shared pattern or no string, a pattern a function
# keeps in a local variable, another module's ``compile``, a ``pattern=`` keyword with another pattern or a name,
# another pattern in a table or in what a method returns; and the spellings the header states as not read.
NOT_COPIES = [
    'import re\nX = re.compile(r"tun[0-9]+")\n',
    'import re\nX = re.compile(r"\\d{1,5}")\n',
    'import re\nX = re.compile(r"[-_a-zA-Z0-9]+\\.[a-z]+")\n',
    'import re\n\ndef check(v):\n    return re.fullmatch(r"[a-z0-9-]+", v)\n',
    'NAME = "[-_a-zA-Z0-9]+ and more"\nLABEL = "name"\nLIMIT = 10\n',
    'import re\n\ndef check(v):\n    NAME = "[-_a-zA-Z0-9]+"\n    return re.fullmatch(NAME + "x", v)\n',
    # Stated as not read: a pattern written as a parameter default.
    'def check(v, pattern="[-_a-zA-Z0-9]+"):\n    return bool(v) and bool(pattern)\n',
    'import re\nX = re.compile(PATTERN)\nY = other.compile(r"0|[1-9]\\d*")\n',
    # Another class: a member less, a member more, a negated one.
    'import re\nX = re.compile(r"[A-Za-z0-9_]+")\n',
    'import re\nX = re.compile(r"[A-Za-z0-9_.-]+")\n',
    'import re\nX = re.compile(r"[^A-Za-z0-9_-]+")\n',
    # A ``pattern=`` keyword given another pattern, a name, or a shared pattern under another keyword.
    'class Body(BaseModel):\n    name: str = Field(..., pattern=r"^[a-z][a-z0-9-]*$")\n',
    'from other import NAME_PATTERN\n\n\nclass Body(BaseModel):\n    name: str = Field(..., pattern=NAME_PATTERN)\n',
    'class Body(BaseModel):\n    name: str = Field("x", description="[-_a-zA-Z0-9]+", examples=["[-_a-zA-Z0-9]+"])\n',
    # Other patterns in a table and in what a method returns.
    '_NAME_PATTERNS = {"domain-group": r"[a-zA-Z_][-_.a-zA-Z0-9]*", "other": ("x+", ["[a-z]+"])}\n',
    'class M:\n    def patterns(self):\n        return {"stbc": r"[1-3]+", "key": r"([a-fA-F0-9]{10}|[a-fA-F0-9]{26})"}\n',
    'class M:\n    def name_pattern(self):\n        return r"[a-z][a-z0-9-]*"\n',
    # Stated limits: a table a function keeps in a local variable and does not return as written, a string a
    # call is given at module level, a string below a conditional in a return, and what a lambda answers.
    'def check(v):\n    table = {"name": "[-_a-zA-Z0-9]+"}\n    names = ("[-_a-zA-Z0-9]+",)\n    return table, names\n',
    'NAMES = frozenset({"[-_a-zA-Z0-9]+"})\nTABLE = dict(name="[-_a-zA-Z0-9]+")\n',
    'def pattern(strict):\n    return "[-_a-zA-Z0-9]+" if strict else ".+"\n',
    'pattern = lambda: "[-_a-zA-Z0-9]+"\n',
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


def test_a_retired_pattern_is_one_the_scan_of_the_shared_module_does_not_find():
    """A row is a pattern of beta the module no longer has, or one it builds at run time (the time-unit pattern
    is put together in an f-string), which the scan cannot read: either way only the table makes it refused."""
    shared = shared_patterns()
    for pattern, reason in RETIRED_PATTERNS.items():
        assert normalised(pattern) not in shared, f"{pattern!r} is a shared pattern again: drop the row"
        assert "#2310" in reason
        assert copies_in(f'import re\nX = re.compile(r"{pattern}")\n') == [(2, pattern)]
    # The pattern the rules have now is found as a shared one, not as a retired one.
    assert normalised(r"0|[1-9]\d*") in shared


def test_shared_module_patterns_and_names_are_found():
    assert len(shared_patterns()) >= 8
    checks, constants = shared_names()
    assert {"choice", "description", "number", "stored_number", "interface_name", "fqdn"} <= checks
    assert {"DESCRIPTION_MAX_LENGTH", "PORT"} <= constants


def test_the_regex_scan_reads_the_routers(tmp_path):
    """Through the function the lock calls, on a small tree: a copy in a router, in a mapper and in a
    builder is reported; the shared module, a config reader and a test are not read."""
    copy = 'import re\n\nNAME_PATTERN = re.compile(r"[-_a-zA-Z0-9]+")\n'
    field = 'from pydantic import BaseModel, Field\n\n\nclass Body(BaseModel):\n    name: str = Field(pattern=r"^[A-Za-z0-9_-]+$")\n'
    tree = {
        "routers/x/x.py": copy,
        "routers/x/models.py": field,
        "routers/x/x_config_parse.py": copy,
        "routers/loose.py": 'import re\n\nOTHER = re.compile(r"tun[0-9]+")\n',
        "vyos_mappers/y.py": 'NAME = "[-_a-zA-Z0-9]{1,32}"\n',
        "vyos_mappers/y/config_parse.py": copy,
        "vyos_builders/z/z_batch_builder.py": 'import re\n\n\ndef check(v):\n    return re.fullmatch(r"0|[1-9]\\d*", v)\n',
        "vyos_builders/value_checks.py": SHARED.read_text(),
        "tests/test_x.py": copy,
        "services/x.py": copy,
    }
    for name, source in tree.items():
        path = tmp_path / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(source)
    assert copied_patterns(tmp_path) == [
        ("vyos_builders/z/z_batch_builder.py", 5, r"0|[1-9]\d*"),
        ("vyos_mappers/y.py", 1, "[-_a-zA-Z0-9]{1,32}"),
        ("routers/x/models.py", 5, "^[A-Za-z0-9_-]+$"),
        ("routers/x/x.py", 3, "[-_a-zA-Z0-9]+"),
    ]
    scanned = {path.relative_to(BACKEND).parts[0] for path in project_modules(WITH_ROUTERS)}
    assert scanned == {"vyos_builders", "vyos_mappers", "routers"}
    assert BACKEND / "routers" / "pki" / "pki.py" in project_modules(WITH_ROUTERS)
    assert BACKEND / "routers" / "dns_dynamic" / "dns_dynamic.py" in project_modules(WITH_ROUTERS)
    assert SHARED not in project_modules(WITH_ROUTERS)
    assert {path.relative_to(BACKEND).parts[0] for path in project_modules()} == set(PACKAGES)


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
        "vyos_builders/route/route_batch_builder.py",
        "DESCRIPTION_MAX_LENGTH",
        "a real copy of the constant: the policy route builder serves it to the screen as the capability "
        "description_max_length (#2312); nothing in the builder or the mapper checks a description against "
        "it, the two description ops send the text as given (#2163)",
    ),
    (
        "vyos_builders/vrf/vrf_protocol.py",
        "_require_vrf_support",
        "its memberships are refusal lists: an op suffix found in a NOT_IN_VRF_TREE / DEFAULT_VRF_ONLY table is "
        "refused below a VRF, and one found in a VRF_AFI_LISTS row selects the family gate, which calls supported",
    ),
]


def _public_names(tree: ast.Module) -> Tuple[Set[str], Set[str]]:
    """Public function names and public constant names a module defines at its top level
    (``_body_statements``: also under an ``if`` or ``try`` of the module body)."""
    statements = list(_body_statements(tree))
    functions = {node.name for node in statements if isinstance(node, ast.FunctionDef) and not node.name.startswith("_")}
    constants = {
        target.id
        for node in statements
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


def _functions(tree: ast.AST) -> Iterator[ast.FunctionDef]:
    for node in ast.walk(tree):
        if isinstance(node, ast.FunctionDef):
            yield node


def shared_imports(tree: ast.AST) -> Dict[str, str]:
    """Local name -> shared name of everything the module imports from the shared module."""
    return {
        alias.asname or alias.name: alias.name
        for node in ast.walk(tree)
        if isinstance(node, ast.ImportFrom) and node.module == SHARED_MODULE
        for alias in node.names
    }


# What opens a scope of its own names inside a function.
NAME_SCOPES = (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda, ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp)


# The scopes among them whose walrus binds a name of the function around them, not one of their own.
COMPREHENSIONS = (ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp)


def _own_nodes(scope: ast.AST, entered: Tuple[type, ...] = (), closed: Tuple[type, ...] = ()) -> Iterator[ast.AST]:
    """Every node below a scope that is not inside a scope nested in it; a nested scope is yielded
    and not entered, unless it is of a kind in ``entered``. A node of a kind in ``closed`` is
    yielded and not entered either."""
    stack = list(ast.iter_child_nodes(scope))
    while stack:
        node = stack.pop()
        yield node
        if isinstance(node, closed):
            continue
        if not isinstance(node, NAME_SCOPES) or isinstance(node, entered):
            stack.extend(ast.iter_child_nodes(node))


def _bound_names(scope: ast.AST) -> Set[str]:
    """Names a function, lambda or comprehension binds itself, so that they are not the module's: its
    parameters (positional-only, keyword-only, ``*args`` and ``**kwargs`` too), every assigned, loop,
    ``with``, ``except`` or walrus name, a walrus name of a comprehension inside it (that one binds
    the name for the function around the comprehension), an inner function, coroutine or class and
    an inner import (not one from the shared module: that name is the shared check). What the body of
    an inner class assigns is an attribute of that class, not a name of the function (and a read of
    that attribute later in the same class body is still read as the module's name). A name a
    ``match`` pattern captures is not read as bound; ``del`` binds nothing a parameter or an
    assignment has not bound already."""
    bound: Set[str] = set()
    arguments = getattr(scope, "args", None)
    if isinstance(arguments, ast.arguments):
        every = [*arguments.posonlyargs, *arguments.args, *arguments.kwonlyargs, arguments.vararg, arguments.kwarg]
        bound |= {argument.arg for argument in every if argument is not None}
    bound |= {
        node.target.id
        for node in _own_nodes(scope, COMPREHENSIONS, closed=(ast.ClassDef,))
        if isinstance(node, ast.NamedExpr)
    }
    for node in _own_nodes(scope, closed=(ast.ClassDef,)):
        if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Store):
            bound.add(node.id)
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            bound.add(node.name)
        elif isinstance(node, ast.ExceptHandler) and node.name:
            bound.add(node.name)
        elif isinstance(node, ast.Import) or (isinstance(node, ast.ImportFrom) and node.module != SHARED_MODULE):
            bound |= {(alias.asname or alias.name).split(".")[0] for alias in node.names}
    return bound


def shared_uses(function: ast.AST, imports: Dict[str, str]) -> Set[str]:
    """Shared names the function reads. A name the function binds itself (``_bound_names``: a
    parameter, a local variable, a loop target, an inner import from another module) is its own
    value, not the shared check of that name; a scope nested in the function hides the names it
    binds from there on down, and not from the function around it."""
    found: Set[str] = set()

    def read(scope: ast.AST, hidden: FrozenSet[str]) -> None:
        hidden = hidden | _bound_names(scope)
        for node in _own_nodes(scope):
            if isinstance(node, NAME_SCOPES):
                read(node, hidden)
            elif isinstance(node, ast.Name) and node.id in imports and node.id not in hidden:
                found.add(imports[node.id])

    read(function, frozenset())
    return found


def private_copies(source: str) -> List[Tuple[int, str]]:
    """Line and name of each function or constant that stands in for a shared one.

    A function named after a shared check (with or without a leading
    underscore) has to bind that check: its body reads the shared function of
    its own name, so a ``number`` that wraps ``stored_number`` is a copy. A
    function named after a removed copy has to read some shared function. A
    module does not assign a constant the shared module defines.
    """
    checks, constants = shared_names()
    tree = _parsed(source)
    imports = shared_imports(tree)
    found = []
    for function in _functions(tree):
        uses = shared_uses(function, imports)
        named_after = function.name.removeprefix("_")
        if named_after in checks:
            bound = named_after in uses
        elif function.name in REMOVED_COPY_NAMES:
            bound = bool(uses)
        else:
            continue
        if not bound:
            found.append((function.lineno, function.name))
    _functions_defined, assigned = _public_names(tree)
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
    # A constant assigned under a condition of the module body is the module's constant too.
    assert private_copies("try:\n    import fast\nexcept ImportError:\n    PORT = {}\n") == [(0, "PORT")]
    assert private_copies("def bounds():\n    PORT = {}\n    return PORT\n") == []
    assert private_copies(binder) == private_copies(aliased) == []
    # Named after one shared check and bound to another (OpenFabric ``number`` as it was): a copy of the name.
    misnamed = (
        f"from {SHARED_MODULE} import stored_number\n\nRANGES = {{}}\n\n"
        "def number(value, key):\n    return stored_number(key, value, RANGES[key])\n"
    )
    assert private_copies(misnamed) == [(5, "number")]
    assert private_copies(misnamed.replace("def number(", "def _number(")) == [(5, "_number")]
    assert private_copies(misnamed.replace("def number(", "def ranged_number(")) == []
    assert private_copies(misnamed.replace("def number(", "def _stored_number(")) == []
    assert private_copies("def _other(value, allowed):\n    return value in allowed\n") == []


def private_checks(source: str) -> List[Tuple[int, str]]:
    """Every finding of the four function scans in one module."""
    return (
        private_copies(source)
        + inline_description_checks(source)
        + hand_written_decimal_checks(source)
        + inline_allowlist_gates(source)
    )


def test_no_module_keeps_a_private_copy_of_a_shared_check():
    exempt = {(path, name) for path, name, _reason in COPY_EXEMPTIONS}
    copies = [
        (path.relative_to(BACKEND).as_posix(), line, name)
        for path in project_modules()
        for line, name in private_checks(path.read_text())
    ]
    offenders = sorted({f"{path}:{line} {name}" for path, line, name in copies if (path, name) not in exempt})
    assert offenders == [], "call the function in vyos_builders/value_checks.py; a helper may only bind a table or label to it"
    stale = exempt - {(path, name) for path, _line, name in copies}
    assert stale == set(), "exemption rows that match nothing"
    assert all(reason for _path, _name, reason in COPY_EXEMPTIONS)


# ---------------------------------------------------------------------------
# 2b. No inline description check, no hand-written decimal check, no inline allowlist gate
# ---------------------------------------------------------------------------

DESCRIPTION_LIMITS, DESCRIPTION_LIMIT_NAME = (255, 256), "DESCRIPTION_MAX_LENGTH"
# The lab regex of a description leaf, as ``normalised`` spells it.
DESCRIPTION_PATTERN = ".{0,255}"
NUMBER_CHECKS = frozenset({"number", "stored_number"})
ORDERINGS = (ast.Lt, ast.LtE, ast.Gt, ast.GtE)


def _is_description_bound(node: ast.expr) -> bool:
    """The number 255 or 256, or the constant under its name (bare or as an attribute)."""
    if isinstance(node, ast.Constant):
        return type(node.value) is int and node.value in DESCRIPTION_LIMITS
    name = node.id if isinstance(node, ast.Name) else node.attr if isinstance(node, ast.Attribute) else None
    return name == DESCRIPTION_LIMIT_NAME


def _is_length(node: ast.expr) -> bool:
    """``len(<x>)``: a count of characters, or of bytes when ``<x>`` is encoded."""
    return isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == "len" and len(node.args) == 1


def _has_description_pattern(node: ast.AST) -> bool:
    """Whether a string in the node is the lab description regex."""
    return any(
        isinstance(inner, ast.Constant)
        and isinstance(inner.value, str)
        and normalised(inner.value) == DESCRIPTION_PATTERN
        for inner in ast.walk(node)
    )


def _assigned(function: ast.FunctionDef) -> Iterator[Tuple[str, ast.expr]]:
    """Name and value of every plain ``name = value``, annotated ``name: type = value`` and walrus
    in the function."""
    for node in ast.walk(function):
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
            yield node.targets[0].id, node.value
        elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name) and node.value is not None:
            yield node.target.id, node.value
        elif isinstance(node, ast.NamedExpr):
            yield node.target.id, node.value


def _compared(function: ast.AST) -> Iterator[Tuple[ast.expr, ast.cmpop, ast.expr]]:
    """Every pair of neighbours in the comparisons of the function, with the operator between them."""
    for node in ast.walk(function):
        if isinstance(node, ast.Compare):
            operands = [node.left, *node.comparators]
            yield from zip(operands, node.ops, operands[1:])


def _module_level_assignments(tree: ast.Module) -> Iterator[Tuple[str, ast.stmt]]:
    """First target name and statement of every assignment in the module body or a class body
    (``_body_statements``: also one under an ``if`` or ``try`` of that body)."""
    scopes: List[ast.AST] = [tree] + [node for node in ast.walk(tree) if isinstance(node, ast.ClassDef)]
    for scope in scopes:
        for node in _body_statements(scope):
            targets = node.targets if isinstance(node, ast.Assign) else [node.target] if isinstance(node, ast.AnnAssign) else []
            names = [target.id for target in targets if isinstance(target, ast.Name)]
            if names:
                yield names[0], node


def inline_description_checks(source: str) -> List[Tuple[int, str]]:
    """Line and name of each function that writes out the description rule and does not call the
    shared ``description``: it compares a length (``len()`` of the value or of its encoded bytes,
    written in the comparison or kept in a variable first) with 255, 256 or
    ``DESCRIPTION_MAX_LENGTH`` on either side, or it holds the lab regex ``.{0,255}``. And line and
    name of each module- or class-level assignment that holds that regex (a compiled pattern or its
    text), whatever the module imports."""
    tree = _parsed(source)
    imports = shared_imports(tree)
    found = [(node.lineno, name) for name, node in _module_level_assignments(tree) if _has_description_pattern(node)]
    for function in _functions(tree):
        if "description" in shared_uses(function, imports):
            continue
        lengths = {name for name, value in _assigned(function) if _is_length(value)}

        def is_length(node: ast.expr) -> bool:
            return _is_length(node) or (isinstance(node, ast.Name) and node.id in lengths)

        if _has_description_pattern(function) or any(
            (is_length(left) and _is_description_bound(right)) or (_is_description_bound(left) and is_length(right))
            for left, _operator, right in _compared(function)
        ):
            found.append((function.lineno, function.name))
    return found


def _mentions(node: ast.AST, names: Set[str]) -> bool:
    return any(isinstance(inner, ast.Name) and inner.id in names for inner in ast.walk(node))


def _from_arguments(function: ast.FunctionDef | ast.AsyncFunctionDef) -> Set[str]:
    """Names that hold an argument of the function (not a leading ``self`` / ``cls``) or a value made from one."""
    taken = [argument.arg for argument in [*function.args.posonlyargs, *function.args.args, *function.args.kwonlyargs]]
    names = set(taken[1:] if taken[:1] in (["self"], ["cls"]) else taken)
    names |= {argument.arg for argument in (function.args.vararg, function.args.kwarg) if argument is not None}
    bindings: List[Tuple[Set[str], ast.expr]] = []
    for node in ast.walk(function):
        if isinstance(node, ast.Assign):
            targets, value = node.targets, node.value
        elif isinstance(node, (ast.AnnAssign, ast.AugAssign, ast.NamedExpr)) and node.value is not None:
            targets, value = [node.target], node.value
        elif isinstance(node, (ast.For, ast.comprehension)):
            targets, value = [node.target], node.iter
        else:
            continue
        bound = {
            inner.id
            for target in targets
            for inner in ast.walk(target)
            if isinstance(inner, ast.Name) and isinstance(inner.ctx, ast.Store)
        }
        bindings.append((bound, value))
    grown = True
    while grown:
        grown = False
        for bound, value in bindings:
            if not bound <= names and _mentions(value, names):
                names |= bound
                grown = True
    return names


def hand_written_decimal_checks(source: str) -> List[Tuple[int, str]]:
    """Line and name of each function that puts ``int()`` of an argument, or of a value made from
    one (written in the comparison or kept in a variable first), in an ordering comparison with
    something that is not such a number, and calls neither the shared ``number`` nor ``stored_number``."""
    tree = _parsed(source)
    imports = shared_imports(tree)
    found = []
    for function in _functions(tree):
        if shared_uses(function, imports) & NUMBER_CHECKS:
            continue
        derived = _from_arguments(function)

        def is_int(node: ast.expr) -> bool:
            return (
                isinstance(node, ast.Call)
                and isinstance(node.func, ast.Name)
                and node.func.id == "int"
                and len(node.args) == 1
                and _mentions(node.args[0], derived)
            )

        numbers = {name for name, value in _assigned(function) if is_int(value)}

        def is_number(node: ast.expr) -> bool:
            return is_int(node) or (isinstance(node, ast.Name) and node.id in numbers)

        if any(
            isinstance(operator, ORDERINGS) and is_number(left) != is_number(right)
            for left, operator, right in _compared(function)
        ):
            found.append((function.lineno, function.name))
    return found


# What a per-version allowlist gate answers; ``supported`` is the one place that writes it. The second
# text catches a gate worded another way ("has no rule <x> on this device").
GATE_TEXTS = ("is not supported", "on this device")
# The versioned-node gate reads this table; its copies are #2319's, not a value gate.
NODE_TABLE = "versioned_nodes"


def _strings(function: ast.FunctionDef) -> List[str]:
    """Every string constant of the function, the pieces of an f-string each on their own; the
    docstring is left out."""
    docstring = ast.get_docstring(function, clean=False)
    return [
        part.value
        for part in ast.walk(function)
        if isinstance(part, ast.Constant) and isinstance(part.value, str) and part.value != docstring
    ]


def _is_node_table(node: ast.expr) -> bool:
    """Whether the expression is itself a call of ``versioned_nodes``."""
    if not isinstance(node, ast.Call):
        return False
    called = node.func
    return (isinstance(called, ast.Attribute) and called.attr == NODE_TABLE) or (
        isinstance(called, ast.Name) and called.id == NODE_TABLE
    )


def inline_allowlist_gates(source: str) -> List[Tuple[int, str]]:
    """Line and name of each function that writes out the per-version allowlist gate: it tests a
    membership (``in`` or ``not in``, anywhere in the function), it raises, and one of its strings
    holds a gate text. The shared ``supported`` writes that sentence once, so two mappers cannot
    answer the same gate in two texts. A membership test whose list is the ``versioned_nodes()``
    call itself is the versioned-node gate and does not count; a refusal that tests no membership
    (a boolean capability) is not a gate."""
    found = []
    for function in _functions(_parsed(source)):
        if not any(isinstance(node, ast.Raise) for node in ast.walk(function)):
            continue
        if not any(text in string for string in _strings(function) for text in GATE_TEXTS):
            continue
        if any(
            isinstance(operator, (ast.In, ast.NotIn)) and not _is_node_table(right)
            for _left, operator, right in _compared(function)
        ):
            found.append((function.lineno, function.name))
    return found


# The two shared refusals of a value that is not in a list.
CHOICE_CHECKS = frozenset({"choice", "supported"})


def _raises_value_error(function: ast.AST) -> bool:
    """``raise ValueError(...)`` or a bare ``raise ValueError``, with or without ``from``."""
    for node in ast.walk(function):
        if isinstance(node, ast.Raise) and node.exc is not None:
            raised = node.exc.func if isinstance(node.exc, ast.Call) else node.exc
            if isinstance(raised, ast.Name) and raised.id == "ValueError":
                return True
    return False


def _is_list_membership(left: ast.expr, operator: ast.cmpop, right: ast.expr) -> bool:
    """``<value> in <list>`` / ``not in``: the value is no constant (``"key" in config`` asks the other
    way round), the list is no string constant (a substring test) and not the versioned-node table."""
    return (
        isinstance(operator, (ast.In, ast.NotIn))
        and not isinstance(left, ast.Constant)
        and not (isinstance(right, ast.Constant) and isinstance(right.value, str))
        and not _is_node_table(right)
    )


def _looks_up_a_table(function: ast.FunctionDef | ast.AsyncFunctionDef) -> bool:
    """``<table>.get(<value>)`` with no default, the value anything but a constant (an argument,
    ``self.kind``), in a function that also tests something against ``None``, or tests the truth of the lookup itself (``if not
    TABLE.get(value)``, ``if not (node := TABLE.get(value))``) or of the name it was assigned to
    (``if not node``, ``if node and node.enabled``, ``if not (node and node.enabled)``): the lookup that stands for ``<value> in <table>``. A lookup with a fallback
    (``TABLE.get(value) or {}``) is not the bare lookup, so a truth test of its name does not count."""
    def is_lookup(node: ast.AST) -> bool:
        return (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and node.func.attr == "get"
            and len(node.args) == 1
            and not node.keywords
            and not isinstance(node.args[0], ast.Constant)
        )

    if not any(is_lookup(node) for node in ast.walk(function)):
        return False
    found = {name for name, value in _assigned(function) if is_lookup(value)}

    def is_found(node: ast.AST) -> bool:
        """The lookup, the walrus that keeps it, or the name it was assigned to."""
        if isinstance(node, ast.NamedExpr):
            node = node.value
        return is_lookup(node) or (isinstance(node, ast.Name) and node.id in found)

    tested_for_none = any(
        isinstance(operator, (ast.Is, ast.IsNot)) and isinstance(right, ast.Constant) and right.value is None
        for _left, operator, right in _compared(function)
    )

    def operands(test: ast.expr) -> Iterator[ast.expr]:
        """What a test asks the truth of: the test itself, or each operand of its ``and`` / ``or``,
        however deep. A ``not`` below is a test of its own (the walk reaches it)."""
        if isinstance(test, ast.BoolOp):
            for value in test.values:
                yield from operands(value)
        else:
            yield test

    tested_for_truth = any(
        isinstance(node, (ast.If, ast.IfExp, ast.While, ast.UnaryOp))
        and any(is_found(operand) for operand in operands(node.operand if isinstance(node, ast.UnaryOp) else node.test))
        for node in ast.walk(function)
        if not isinstance(node, ast.UnaryOp) or isinstance(node.op, ast.Not)
    )
    return tested_for_none or tested_for_truth


# Set methods that say whether every value is in a table, or which are not.
SET_TESTS = ("difference", "issubset", "issuperset")


def _is_set(node: ast.expr) -> bool:
    """``set(...)`` / ``frozenset(...)``, a set display, a set comprehension, or the keys of a dict
    (``<x>.keys()``: the view takes the set operators as a set does)."""
    if isinstance(node, (ast.Set, ast.SetComp)):
        return True
    if not isinstance(node, ast.Call):
        return False
    called = node.func
    if isinstance(called, ast.Attribute):
        return called.attr == "keys"
    return isinstance(called, ast.Name) and called.id in ("set", "frozenset")


def _tests_a_set(function: ast.AST) -> bool:
    """A membership of several values at once, written with set operations: a difference
    (``set(value) - set(TABLE)``, ``<x>.difference(TABLE)``) or a subset test (``<x>.issubset(TABLE)``,
    ``<x>.issuperset(value)``, ``set(value) <= set(TABLE)`` and ``>=``, ``<``, ``>``). An operator
    counts when one of its sides is a set written out or the keys of a dict (``value.keys() -
    TABLE``); a method counts on any receiver."""
    for node in ast.walk(function):
        if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Sub) and (_is_set(node.left) or _is_set(node.right)):
            return True
        if isinstance(node, ast.AugAssign) and isinstance(node.op, ast.Sub) and _is_set(node.value):
            return True
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr in SET_TESTS and node.args:
            return True
    return any(
        isinstance(operator, ORDERINGS) and (_is_set(left) or _is_set(right))
        for left, operator, right in _compared(function)
    )


def inline_choices(source: str) -> List[Tuple[int, str]]:
    """Line and name of each function (or coroutine) that raises ``ValueError``, tests a list
    membership anywhere in its body (or looks the value up with ``<table>.get(<value>)`` and tests
    the result for ``None`` or for truth, or tests several values at once with a set difference or a subset test) and reads
    neither the shared ``choice`` nor ``supported``: a
    refusal of a value outside a list in a sentence of its own. The scan does not read which way
    the test points (see the limits in the file header); ``CHOICE_EXEMPTIONS`` names the functions
    that test a membership for another reason."""
    tree = _parsed(source)
    imports = shared_imports(tree)
    found = []
    for function in ast.walk(tree):
        if not isinstance(function, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        if not _raises_value_error(function) or shared_uses(function, imports) & CHOICE_CHECKS:
            continue
        if (
            _looks_up_a_table(function)
            or _tests_a_set(function)
            or any(_is_list_membership(left, operator, right) for left, operator, right in _compared(function))
        ):
            found.append((function.lineno, function.name))
    return found


# The checks this branch moved onto the shared module, as they were written on beta, and other
# spellings of the same checks: (what it is, the scan that reads it, source, the functions reported).
BETA_RIPNG_REDISTRIBUTE = """
class Mapper:
    def _redistribute(self, protocol):
        if protocol not in self.redistribute_protocol_list():
            raise ValueError(f"redistribute {protocol} is not supported")
        return self._ripng() + ["redistribute", protocol]
"""
BETA_BGP_AF_LEAF = """
class Mapper:
    def _require_af_leaf(self, afi, leaf):
        if leaf not in self.af_leaves(afi):
            raise ValueError(
                f"{leaf} is not supported for address-family {afi} on this device")
"""
BETA_VRF_AFI = """
def _require_vrf_support(inner, method, proto, label, value):
    afi = (value or "").split(",", 1)[0]
    if afi and afi not in getattr(inner.m, method)():
        raise ValueError(f"{proto} {label} is not supported for {afi} in a VRF on this device")
"""
BETA_BRIDGE_ACTION = """
class Mapper:
    def get_chain_default_action(self, chain, action):
        allowed = self.base_default_actions() if self._is_base_chain(chain) else self.custom_default_actions()
        if action not in allowed:
            raise ValueError(f"Bridge firewall default-action {action} is not supported on the {chain} chain")
        return self._get_chain_base(chain) + ["default-action", action]
"""
BETA_QOS_DELETE_LEAF = """
class Mapper:
    @staticmethod
    def _delete_leaf(table, flags, leaf, what):
        if leaf in table or leaf in _containers((*table, *flags)):
            return leaf.split("/")
        raise ValueError(f"qos {what} has no leaf {leaf} on this device")
"""
BETA_FAMILY_RULE_NODE = """
class Mapper:
    def rule_path(self, chain, rule_number, is_custom, node="", *value):
        base = [*self._chain_base(chain, is_custom), "rule", str(rule_number)]
        if not node:
            return base
        if node not in self.rule_nodes(self.chain_key(chain, is_custom)):
            raise ValueError(f"firewall {self.family} chain {chain} has no rule {node} on this device")
        return [*base, *node.split(" "), *value]
"""
BETA_DHCPV6_DESCRIPTION = """
class Builder:
    def set_network_description(self, name, desc):
        # The lab validator counts UTF-8 bytes.
        if len(desc.encode("utf-8")) > 255 or "\\n" in desc:
            raise ValueError("Description must be one line of at most 255 bytes")
        return self.add_set(self.m.get_shared_network_description(self._net(name), desc))
"""
BETA_SYSTEM_PROTOCOL = """
class Builder:
    def _protocol(self, proto):
        if proto.isascii() and proto.isdigit() and int(proto) <= 255:
            return proto
        return self._one_of(proto, self.mapper.conntrack_ignore_protocols(), "conntrack ignore protocol")
"""
BETA_SYSTEM_IN_RANGE = """
class Builder:
    def _in_range(self, value, key, label):
        bounds = self.mapper.ranges()[key]
        low, high = bounds["min"], bounds["max"]
        if not (value.isascii() and value.isdigit()) or not low <= int(value) <= high:
            raise ValueError(f"Invalid {label}: {value} (expected {low}-{high})")
        return value
"""
BETA_OPENFABRIC_NUMBER = """
def ranged(value, key):
    bounds = RANGES[key]
    if not value.isascii() or not value.isdigit():
        raise ValueError("Invalid")
    if not bounds["min"] <= int(value) <= bounds["max"]:
        raise ValueError("out of range")
    return value
"""
BETA_WIREGUARD_DESCRIPTION = """
import re

DESCRIPTION_MAX = 255
_DESCRIPTION = re.compile(r".{0,255}")
_PEER_NAME = re.compile(r"[^ ]{1,100}")

def _text(value):
    if not _DESCRIPTION.fullmatch(value):
        raise ValueError(f"Description must be at most {DESCRIPTION_MAX} characters on one line")
    return value
"""
BETA_NAT_GROUP_TYPE = """
class Builder:
    def _group_path(self, method, rule_number, group_type, *args):
        mapper = self._mapper()
        if group_type not in mapper.group_types():
            raise ValueError(f"Group type {group_type!r} is not a NAT match group type")
        return getattr(mapper, method)(rule_number, group_type, *args)
"""
BETA_PKI_KEY_SIZE = """
class Builder:
    def set_certificate_acme_rsa_key_size(self, name, size):
        if size not in self._mapper().rsa_key_size_values():
            raise ValueError(f"Invalid ACME RSA key size: {size}")
        return self.add_set(self._mapper().get_certificate_acme_rsa_key_size_path(name, size))
"""
BETA_QOS_REQUIRE_TYPE = """
class Mapper:
    def _require_type(self, ptype):
        if ptype not in POLICY_TYPES:
            raise ValueError(f"Unknown qos policy type: {ptype}")
"""
BETA_CONFIG_SYNC_SECTION = """
SECTIONS = {"firewall": (), "nat": (), "service": ("ntp", "snmp")}

class Mapper:
    def get_section(self, section_name):
        if section_name not in SECTIONS:
            raise ValueError(f"Unsupported config-sync section: {section_name}")
        return BASE + ["section", section_name]

    def get_section_sub(self, section_name, sub_name):
        if sub_name not in SECTIONS.get(section_name, ()):
            raise ValueError(f"Unsupported config-sync section subtype: {section_name},{sub_name}")
        return BASE + ["section", section_name, sub_name]
"""
BETA_ACCESS_LIST_ENDPOINT = """
class Mapper:
    def get_rule_endpoint_path(self, list_type, name, rule, endpoint):
        path = self.get_rule_path(list_type, name, rule)
        if endpoint not in ENDPOINT_LEAVES[list_type]:
            raise ValueError(f"{FAMILIES[list_type]} rules have no {endpoint}")
        return path + [endpoint]

    def get_rule_endpoint_leaf_path(self, list_type, name, rule, endpoint, leaf):
        path = self.get_rule_endpoint_path(list_type, name, rule, endpoint)
        if leaf not in ENDPOINT_LEAVES[list_type][endpoint]:
            raise ValueError(f"{FAMILIES[list_type]} rule {endpoint} has no {leaf}")
        return path + [leaf]
"""
BETA_NHRP_MULTICAST = """
from vyos_builders.value_checks import ip_address

class Mapper:
    def _multicast(self, value):
        if value in self.multicast_values():
            return value
        if self.multicast_address():
            return ip_address("Multicast value", value)
        raise ValueError("Invalid multicast value")
"""
BETA_FIREWALL_FAMILY_INIT = """
class Builder(BatchBuilder):
    def __init__(self, version, family="ipv4"):
        if family not in ("ipv4", "ipv6"):
            raise ValueError(f"unsupported firewall family: {family}")
        super().__init__(version)
"""
BETA_POLICY_LIST_KIND = """
class Builder(BatchBuilder):
    def __init__(self, version):
        if self.kind not in POLICY_LIST_KINDS:
            raise ValueError(f"unsupported policy list kind: {self.kind}")
        super().__init__(version)
"""
BETA_DHCP_CATALOG_VALUE = """
def _check_value(leaf, value):
    cleaned = value.strip()
    if not cleaned:
        raise ValueError(f"{leaf.token} requires a value")
    if "|" in cleaned:
        raise ValueError(f"{leaf.token} value cannot contain '|'")
    if leaf.choices and cleaned not in leaf.choices:
        raise ValueError(f"Invalid {leaf.token} value")
    return cleaned
"""
BETA_ROUTE_MAP_BANDWIDTH = """
def _bandwidth(value, keywords):
    if value not in keywords and not _part("extcommunity_bandwidth", value):
        bounds = RANGES["extcommunity_bandwidth"]
        raise ValueError(
            f"set extcommunity bandwidth must be {bounds['min']}-{bounds['max']} or one of: {', '.join(keywords)}"
        )
    return value
"""
BETA_ROUTER_FAMILY = """
def build_router(family):
    if family not in ("ipv4", "ipv6"):
        raise ValueError(f"unsupported firewall family: {family}")
    router = APIRouter(prefix=f"/vyos/firewall/{family}")

    @router.post("/batch")
    async def batch(request):
        return None

    return router
"""
BETA_NAT_REORDER_GROUP_TYPES = """
class NATRuleMatch(BaseModel):
    group: Optional[Dict[str, str]] = None  # {group-type: name}

    @field_validator("group")
    @classmethod
    def _group_types(cls, value: Optional[Dict[str, str]]) -> Optional[Dict[str, str]]:
        if value is not None:
            unknown = sorted(set(value) - set(NAT_GROUP_TYPES))
            if unknown:
                raise ValueError(f"group type {unknown[0]} is not a NAT match group type")
        return value
"""
# A made-up refusal in the shape of ``_decided`` of the setup router (a parameter named like the shared check
# hid that function from the scan), beside a ``_time_zone`` that does call the shared check.
SHADOWED_BY_A_PARAMETER = f"""
from {SHARED_MODULE} import choice

def _time_zone(value):
    return choice("time zone", value, TIME_ZONES)

def _decided(service, config, choice):
    if choice.lan_port not in config.ports:
        raise ValueError("port")
    return choice
"""
WRITTEN_OUT_CHECKS: List[Tuple[str, Callable[[str], List[Tuple[int, str]]], str, List[str]]] = [
    ("ripng redistribute gate on beta", inline_allowlist_gates, BETA_RIPNG_REDISTRIBUTE, ["_redistribute"]),
    ("bgp family leaf gate on beta", inline_allowlist_gates, BETA_BGP_AF_LEAF, ["_require_af_leaf"]),
    ("vrf family gate beside another condition", inline_allowlist_gates, BETA_VRF_AFI, ["_require_vrf_support"]),
    ("bridge action gate against a local list", inline_allowlist_gates, BETA_BRIDGE_ACTION, ["get_chain_default_action"]),
    ("qos leaf gate that returns early on beta", inline_allowlist_gates, BETA_QOS_DELETE_LEAF, ["_delete_leaf"]),
    ("firewall rule node gate in another text on beta", inline_allowlist_gates, BETA_FAMILY_RULE_NODE, ["rule_path"]),
    (
        "a gate that raises in the else branch",
        inline_allowlist_gates,
        "def check(self, v):\n    if v in self.values():\n        return v\n    else:\n"
        "        raise ValueError(f'{v} is not supported on this device')\n",
        ["check"],
    ),
    (
        "a gate with the membership negated as a whole",
        inline_allowlist_gates,
        "def check(self, v):\n    if not (v in self.values()):\n"
        "        raise ValueError(f'{v} is not supported')\n",
        ["check"],
    ),
    (
        "a gate that keeps the sentence and the membership in variables",
        inline_allowlist_gates,
        "def check(self, v):\n    known = v in self.values()\n    message = f'{v} is not supported on this device'\n"
        "    if not known:\n        if v:\n            raise ValueError(message)\n",
        ["check"],
    ),
    (
        "a value gate beside a versioned-node test",
        inline_allowlist_gates,
        "def check(self, v):\n    if 'as' not in self.versioned_nodes() or v not in self.values():\n"
        "        raise ValueError(f'{v} is not supported on this device')\n",
        ["check"],
    ),
    (
        "a value gate whose list is picked by a versioned-node test",
        inline_allowlist_gates,
        "def check(self, v):\n    if v not in (self.NEW if 'nhrp' in self.versioned_nodes() else self.OLD):\n"
        "        raise ValueError(f'{v} is not supported on this device')\n",
        ["check"],
    ),
    ("dhcpv6 description on beta", inline_description_checks, BETA_DHCPV6_DESCRIPTION, ["set_network_description"]),
    (
        "description against the named limit",
        inline_description_checks,
        "LIMIT = 1\ndef check(value):\n    return len(value.encode()) <= DESCRIPTION_MAX_LENGTH\n",
        ["check"],
    ),
    (
        "description with the limit first",
        inline_description_checks,
        "def check(value):\n    if value_checks.DESCRIPTION_MAX_LENGTH < len(value.encode('utf-8')):\n        raise ValueError\n",
        ["check"],
    ),
    (
        "description length kept in a variable",
        inline_description_checks,
        "def check(value):\n    size = len(value.encode('utf-8'))\n    if size > 255:\n        raise ValueError\n",
        ["check"],
    ),
    (
        "description beside another shared check",
        inline_description_checks,
        f"from {SHARED_MODULE} import description, unquoted\n\ndef check(value):\n"
        "    if len(value.encode()) > 255:\n        raise ValueError\n    return unquoted('description', value)\n",
        ["check"],
    ),
    (
        "description by its character count",
        inline_description_checks,
        "def check(value):\n    if len(value) > 255:\n        raise ValueError\n",
        ["check"],
    ),
    (
        "description by a character count of 256, the limit first",
        inline_description_checks,
        "def check(value):\n    if 256 <= len(value):\n        raise ValueError\n",
        ["check"],
    ),
    (
        "description character count against the named limit",
        inline_description_checks,
        "def check(value):\n    count = len(value)\n    return count <= DESCRIPTION_MAX_LENGTH\n",
        ["check"],
    ),
    ("wireguard description on beta, under another function name", inline_description_checks, BETA_WIREGUARD_DESCRIPTION, ["_DESCRIPTION"]),
    (
        "the description regex in the call",
        inline_description_checks,
        "import re\n\ndef check(value):\n    if not re.fullmatch(r'^.{0,255}$', value):\n        raise ValueError\n",
        ["check"],
    ),
    (
        "the description regex as a class constant",
        inline_description_checks,
        'class M:\n    DESCRIPTION_PATTERN: str = ".{0,255}"\n',
        ["DESCRIPTION_PATTERN"],
    ),
    (
        "a half-moved module: the shared description in one function, the compiled regex still used by another",
        inline_description_checks,
        f"import re\n\nfrom {SHARED_MODULE} import description\n\n_DESCRIPTION = re.compile(r\".{{0,255}}\")\n\n"
        "def moved(value):\n    return description(value)\n\n"
        "def left(value):\n    if not _DESCRIPTION.fullmatch(value):\n        raise ValueError\n    return value\n",
        ["_DESCRIPTION"],
    ),
    ("system protocol on beta", hand_written_decimal_checks, BETA_SYSTEM_PROTOCOL, ["_protocol"]),
    ("system range check on beta", hand_written_decimal_checks, BETA_SYSTEM_IN_RANGE, ["_in_range"]),
    ("openfabric number on beta, in two statements", hand_written_decimal_checks, BETA_OPENFABRIC_NUMBER, ["ranged"]),
    (
        "isdecimal, the bound first",
        hand_written_decimal_checks,
        "def check(v):\n    return v.isdecimal() and 255 >= int(v)\n",
        ["check"],
    ),
    (
        "digits by a pattern in the call",
        hand_written_decimal_checks,
        "import re\n\ndef check(v):\n    if not re.fullmatch(r'[0-9]+', v) or int(v) > 255:\n        raise ValueError\n",
        ["check"],
    ),
    (
        "digits by a compiled pattern",
        hand_written_decimal_checks,
        "import re\n_DIGITS = re.compile(r'\\d{1,5}')\n\ndef check(v):\n    return bool(_DIGITS.fullmatch(v)) and 1 <= int(v) <= 65535\n",
        ["check"],
    ),
    (
        "the number kept in a variable",
        hand_written_decimal_checks,
        "def check(v):\n    if not v.isdigit():\n        raise ValueError\n    n = int(v)\n    if n > 255:\n        raise ValueError\n",
        ["check"],
    ),
    (
        "a decimal check beside another shared check",
        hand_written_decimal_checks,
        f"from {SHARED_MODULE} import choice\n\ndef check(v, names):\n"
        "    if v.isdigit() and int(v) <= 255:\n        return v\n    return choice('protocol', v, names)\n",
        ["check"],
    ),
    (
        "an int with no digit test, the bounds in a chain",
        hand_written_decimal_checks,
        "def check(value):\n    if not 1 <= int(value) <= 65535:\n        raise ValueError('port')\n    return value\n",
        ["check"],
    ),
    (
        "an int with no digit test, in two comparisons",
        hand_written_decimal_checks,
        "def check(v):\n    n = int(v)\n    if n < 1 or 65535 < n:\n        raise ValueError\n",
        ["check"],
    ),
    (
        "an int of a value made from the argument",
        hand_written_decimal_checks,
        "def check(self, value):\n    port = value.strip()\n    return int(port) <= self.limit\n",
        ["check"],
    ),
    (
        "qos class id on beta, an argument named cls",
        hand_written_decimal_checks,
        "class M:\n    def _class_table(self, ptype, cls):\n        lo, hi = self.class_id_ranges()[ptype]\n"
        "        if not lo <= int(cls) <= hi:\n            raise ValueError\n",
        ["_class_table"],
    ),
    (
        "an int of a part of the argument",
        hand_written_decimal_checks,
        "import re\n\ndef check(v):\n    return re.fullmatch(r'tun[0-9]+', v) and int(v[3:]) < 5\n",
        ["check"],
    ),
    (
        "an int of each part of the argument",
        hand_written_decimal_checks,
        "def check(v):\n    for part in v.split(','):\n        if int(part) > 4094:\n            raise ValueError\n",
        ["check"],
    ),
    ("nat group type on beta", inline_choices, BETA_NAT_GROUP_TYPE, ["_group_path"]),
    ("pki key size on beta", inline_choices, BETA_PKI_KEY_SIZE, ["set_certificate_acme_rsa_key_size"]),
    ("qos policy type on beta", inline_choices, BETA_QOS_REQUIRE_TYPE, ["_require_type"]),
    ("config-sync section against a dict table on beta", inline_choices, BETA_CONFIG_SYNC_SECTION, ["get_section", "get_section_sub"]),
    (
        "access-list endpoint against a subscripted table on beta",
        inline_choices,
        BETA_ACCESS_LIST_ENDPOINT,
        ["get_rule_endpoint_path", "get_rule_endpoint_leaf_path"],
    ),
    ("nhrp multicast that returns early and raises at the end, beside another shared check", inline_choices, BETA_NHRP_MULTICAST, ["_multicast"]),
    ("firewall family in a constructor against a literal tuple on beta", inline_choices, BETA_FIREWALL_FAMILY_INIT, ["__init__"]),
    ("policy-list kind, an attribute on the left, on beta", inline_choices, BETA_POLICY_LIST_KIND, ["__init__"]),
    ("dhcp catalog choices beside a truth test on beta", inline_choices, BETA_DHCP_CATALOG_VALUE, ["_check_value"]),
    ("route-map bandwidth, not in beside and, on beta", inline_choices, BETA_ROUTE_MAP_BANDWIDTH, ["_bandwidth"]),
    ("firewall family in a router factory on beta", inline_choices, BETA_ROUTER_FAMILY, ["build_router"]),
    (
        "a choice that raises in the else branch",
        inline_choices,
        "def check(v, allowed):\n    if v in allowed:\n        return v\n    else:\n        raise ValueError(f'unknown {v}')\n",
        ["check"],
    ),
    (
        "a choice with the membership negated as a whole",
        inline_choices,
        "def check(v, allowed):\n    if not (v in allowed):\n        raise ValueError(f'unknown {v}')\n",
        ["check"],
    ),
    (
        "a choice that keeps the membership in a variable first",
        inline_choices,
        "def check(self, v):\n    known = v in self.values()\n    if not known:\n        raise ValueError(f'unknown {v}')\n",
        ["check"],
    ),
    (
        "a choice that raises a bare ValueError",
        inline_choices,
        "def check(v):\n    if v not in MODES:\n        raise ValueError\n    return v\n",
        ["check"],
    ),
    (
        "a choice that raises ValueError from another error",
        inline_choices,
        "def check(v, table):\n    try:\n        return table[v]\n    except KeyError as exc:\n"
        "        if v not in ALIASES:\n            raise ValueError from exc\n        return table[ALIASES[v]]\n",
        ["check"],
    ),
    (
        "a choice that raises ValueError(...) from None",
        inline_choices,
        "def check(v):\n    if v not in MODES:\n        raise ValueError(f'unknown mode {v}') from None\n",
        ["check"],
    ),
    (
        "a choice of every item of a list",
        inline_choices,
        "def check(values, allowed):\n    if any(item not in allowed for item in values):\n        raise ValueError('unknown item')\n",
        ["check"],
    ),
    (
        "a choice in a coroutine",
        inline_choices,
        "async def check(v):\n    if v not in MODES:\n        raise ValueError(f'unknown mode {v}')\n",
        ["check"],
    ),
    (
        "a choice in a pydantic validator nested in a factory: both are reported",
        inline_choices,
        "def build(kind):\n    def valid(cls, v):\n        if v not in KINDS:\n            raise ValueError('kind')\n"
        "        return v\n    return valid\n",
        ["build", "valid"],
    ),
    (
        "a choice beside another shared check",
        inline_choices,
        f"from {SHARED_MODULE} import number\n\ndef check(v, names):\n    if v.isdigit():\n"
        "        return number('table', v, BOUNDS)\n    if v not in names:\n        raise ValueError('table')\n    return v\n",
        ["check"],
    ),
    (
        "a choice in a module that imports the shared choice for another function",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef moved(v):\n    return choice('mode', v, MODES)\n\n"
        "def left(v):\n    if v not in KINDS:\n        raise ValueError('kind')\n    return v\n",
        ["left"],
    ),
    (
        "a function named choice that is not the shared one",
        inline_choices,
        "def choice(label, v, allowed):\n    if v not in allowed:\n        raise ValueError(label)\n    return v\n\n"
        "def check(v):\n    return choice('mode', v, MODES)\n",
        ["choice"],
    ),
    (
        "a value gate beside the versioned-node test",
        inline_choices,
        "def check(self, v):\n    if 'as' not in self.versioned_nodes() or v not in self.values():\n"
        "        raise ValueError(f'unknown {v}')\n",
        ["check"],
    ),
    (
        "access-list type looked up in a table on beta",
        inline_choices,
        "class Mapper:\n    def get_access_list_path(self, list_type, name):\n        node = FAMILIES.get(list_type)\n"
        "        if node is None:\n            raise ValueError(f'{list_type} is not an access-list type')\n"
        "        return ['policy', node, name]\n",
        ["get_access_list_path"],
    ),
    (
        "firewall timeout unit looked up by a part of the value on beta",
        inline_choices,
        "class Builder:\n    def _timeout(self, value):\n        units = self._m().timeout_ranges()\n"
        "        bounds = units.get(value[-1:])\n        if bounds is None:\n            raise ValueError('timeout unit')\n"
        "        return value\n",
        ["_timeout"],
    ),
    (
        "a table lookup that returns when the value is found",
        inline_choices,
        "def leaf_for(token):\n    leaf = TABLE.get(token)\n    if leaf is not None:\n        return leaf\n"
        "    raise ValueError(f'Unknown option {token}')\n",
        ["leaf_for"],
    ),
    (
        "a table lookup kept in a name that is tested for truth",
        inline_choices,
        "class Mapper:\n    def get_access_list_path(self, list_type, name):\n        node = FAMILIES.get(list_type)\n"
        "        if not node:\n            raise ValueError(f'{list_type} is not an access-list type')\n"
        "        return ['policy', node, name]\n",
        ["get_access_list_path"],
    ),
    (
        "a table lookup kept by a walrus and tested for truth",
        inline_choices,
        "def path(list_type):\n    if not (node := FAMILIES.get(list_type)):\n        raise ValueError('type')\n    return node\n",
        ["path"],
    ),
    (
        "a table lookup kept by an annotated assignment and tested for truth",
        inline_choices,
        "def path(list_type):\n    node: Optional[str] = FAMILIES.get(list_type)\n    if not node:\n        raise ValueError('type')\n"
        "    return node\n",
        ["path"],
    ),
    (
        "a table lookup by an attribute of self",
        inline_choices,
        "class Builder:\n    def path(self):\n        node = KINDS.get(self.kind)\n"
        "        if node is None:\n            raise ValueError(f'unsupported kind: {self.kind}')\n        return node\n",
        ["path"],
    ),
    (
        "a table lookup tested for None in a comprehension",
        inline_choices,
        "def check(values):\n    if any(TABLE.get(v) is None for v in values):\n        raise ValueError('unknown')\n",
        ["check"],
    ),
    (
        "a number parsed from a starred argument",
        hand_written_decimal_checks,
        "def check(*v):\n    if int(v[0]) > 5:\n        raise ValueError\n",
        ["check"],
    ),
    (
        "a number parsed from a keyword-arguments value",
        hand_written_decimal_checks,
        "def check(**options):\n    if int(options['mtu']) > 9000:\n        raise ValueError\n",
        ["check"],
    ),
    (
        "a number parsed from a comprehension over an argument",
        hand_written_decimal_checks,
        "def check(values):\n    if any(int(v) > 5 for v in values):\n        raise ValueError\n",
        ["check"],
    ),
    (
        "a table lookup tested for truth by a conditional expression",
        inline_choices,
        "def leaf(token):\n    node = TABLE.get(token)\n    path = node.path if node else None\n    if path is ...:\n"
        "        raise ValueError(f'Unknown option {token}')\n    return path\n",
        ["leaf"],
    ),
    (
        "a table lookup tested for truth by a while",
        inline_choices,
        "def leaf(token):\n    node = TABLE.get(token)\n    while node:\n        return node\n"
        "    raise ValueError(f'Unknown option {token}')\n",
        ["leaf"],
    ),
    (
        "a table lookup tested for truth two levels below a not",
        inline_choices,
        "def leaf(token, other):\n    node = TABLE.get(token)\n    if not (token and (node or other)):\n"
        "        raise ValueError(f'Unknown option {token}')\n    return node\n",
        ["leaf"],
    ),
    (
        "a table lookup tested for truth inside a negated and",
        inline_choices,
        "def leaf(token):\n    node = TABLE.get(token)\n    if not (node and node.enabled):\n"
        "        raise ValueError(f'Unknown option {token}')\n    return node\n",
        ["leaf"],
    ),
    (
        "a table lookup whose negated truth is kept in a name",
        inline_choices,
        "def leaf(token):\n    node = TABLE.get(token)\n    missing = not node\n    if missing:\n"
        "        raise ValueError(f'Unknown option {token}')\n    return node\n",
        ["leaf"],
    ),
    (
        "a table lookup tested for truth as an operand of and",
        inline_choices,
        "def leaf(token):\n    node = TABLE.get(token)\n    if node and node.enabled:\n        return node\n"
        "    raise ValueError(f'Unknown option {token}')\n",
        ["leaf"],
    ),
    (
        "a description length kept by an annotated assignment",
        inline_description_checks,
        "def check(value):\n    size: int = len(value.encode('utf-8'))\n    if size > 255:\n        raise ValueError\n",
        ["check"],
    ),
    (
        "a parsed number kept by an annotated assignment",
        hand_written_decimal_checks,
        "def check(v):\n    n: int = int(v)\n    if n > 255:\n        raise ValueError\n",
        ["check"],
    ),
    (
        "the description regex compiled under a module-level condition",
        inline_description_checks,
        "import re\n\nif FLAG:\n    _DESCRIPTION = re.compile(r\".{0,255}\")\n",
        ["_DESCRIPTION"],
    ),
    (
        "a table lookup tested for truth where it is written",
        inline_choices,
        "def path(list_type):\n    if FAMILIES.get(list_type):\n        return FAMILIES[list_type]\n    raise ValueError('type')\n",
        ["path"],
    ),
    ("nat reorder group types as a set difference on beta", inline_choices, BETA_NAT_REORDER_GROUP_TYPES, ["_group_types"]),
    (
        "a set difference by its method",
        inline_choices,
        "def check(values):\n    unknown = set(values).difference(ALLOWED)\n    if unknown:\n"
        "        raise ValueError(f'unknown {sorted(unknown)}')\n",
        ["check"],
    ),
    (
        "a set difference against a table that is a set already",
        inline_choices,
        "def check(values):\n    if frozenset(values) - ALLOWED:\n        raise ValueError('unknown')\n",
        ["check"],
    ),
    (
        "a set difference in two statements",
        inline_choices,
        "def check(values):\n    unknown = set(values)\n    unknown -= set(ALLOWED)\n    if unknown:\n"
        "        raise ValueError('unknown')\n",
        ["check"],
    ),
    (
        "a subset test by its method",
        inline_choices,
        "def check(values):\n    if not set(values).issubset(ALLOWED):\n        raise ValueError('unknown')\n    return values\n",
        ["check"],
    ),
    (
        "a superset test on the table",
        inline_choices,
        "def check(values):\n    if not ALLOWED.issuperset(values):\n        raise ValueError('unknown')\n    return values\n",
        ["check"],
    ),
    (
        "a subset test by its operator",
        inline_choices,
        "def check(values):\n    if not set(values) <= set(ALLOWED):\n        raise ValueError('unknown')\n    return values\n",
        ["check"],
    ),
    (
        "a superset test by its operator, the table first",
        inline_choices,
        "def check(values):\n    if ALLOWED >= frozenset(values):\n        return values\n    raise ValueError('unknown')\n",
        ["check"],
    ),
    (
        "a proper subset test against a set display",
        inline_choices,
        "def check(values):\n    if not {*values} < {'a', 'b', 'c'}:\n        raise ValueError('unknown')\n",
        ["check"],
    ),
    (
        "a set difference of the keys of a dict",
        inline_choices,
        "def check(value):\n    unknown = sorted(value.keys() - NAT_GROUP_TYPES)\n    if unknown:\n"
        "        raise ValueError(f'group type {unknown[0]} is not a NAT match group type')\n    return value\n",
        ["check"],
    ),
    (
        "a subset test between the keys of two dicts",
        inline_choices,
        "def check(value):\n    if not value.keys() <= TABLE.keys():\n        raise ValueError('unknown')\n    return value\n",
        ["check"],
    ),
    (
        "a set difference of a set comprehension",
        inline_choices,
        "def check(values):\n    if {value.lower() for value in values} - ALLOWED:\n        raise ValueError('unknown')\n",
        ["check"],
    ),
    (
        "a set difference whose right side is the set written out",
        inline_choices,
        "def check(values):\n    unknown = values - set(ALLOWED)\n    if unknown:\n        raise ValueError('unknown')\n",
        ["check"],
    ),
    (
        "a subset test whose left side is the set written out",
        inline_choices,
        "def check(values):\n    if not set(values) <= ALLOWED:\n        raise ValueError('unknown')\n    return values\n",
        ["check"],
    ),
    (
        "a list refusal in a function whose parameter is named like the shared check",
        inline_choices,
        SHADOWED_BY_A_PARAMETER,
        ["_decided"],
    ),
    (
        "a list refusal in a function whose positional-only parameter is the shared name",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(choice, /, allowed):\n"
        "    if choice not in allowed:\n        raise ValueError('pick')\n    return choice\n",
        ["check"],
    ),
    (
        "a list refusal in a function whose keyword-only parameter is the shared name",
        inline_choices,
        f"from {SHARED_MODULE} import supported\n\ndef check(value, *, supported):\n"
        "    if value not in supported:\n        raise ValueError('value')\n    return value\n",
        ["check"],
    ),
    (
        "a list refusal in a function that takes the list as *args under the shared name",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(value, *choice):\n"
        "    if value not in choice:\n        raise ValueError('value')\n    return value\n",
        ["check"],
    ),
    (
        "a list refusal in a function that takes the table as **kwargs under the shared name",
        inline_choices,
        f"from {SHARED_MODULE} import supported\n\ndef check(value, **supported):\n"
        "    if value not in supported:\n        raise ValueError('value')\n    return value\n",
        ["check"],
    ),
    (
        "a list refusal in a function that defines an inner class under the name of the shared check",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(v, allowed):\n    class choice:\n        label = 'value'\n\n"
        "    if v not in allowed:\n        raise ValueError(choice.label)\n    return v\n",
        ["check"],
    ),
    (
        "a list refusal in a coroutine that defines an inner coroutine under the name of the shared check",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\nasync def check(v, allowed):\n    async def choice(value):\n"
        "        return value.strip()\n\n    if await choice(v) not in allowed:\n        raise ValueError('value')\n    return v\n",
        ["check"],
    ),
    (
        "a list refusal in a function that imports a module under the name of the shared check",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(values, allowed):\n    import random as choice\n"
        "    if choice.choice(values) not in allowed:\n        raise ValueError('value')\n",
        ["check"],
    ),
    (
        "a list refusal in a function that imports a package whose first name is the shared name",
        inline_choices,
        f"from {SHARED_MODULE} import supported\n\ndef check(v):\n    import supported.tables\n"
        "    if v not in supported.tables.NAMES:\n        raise ValueError('value')\n    return v\n",
        ["check"],
    ),
    (
        "a list refusal in a comprehension whose target is the shared name",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(values, allowed):\n"
        "    if [choice for choice in values if choice not in allowed]:\n        raise ValueError('value')\n",
        ["check"],
    ),
    (
        "a list refusal beside a nested function whose parameter is the shared name and is read there",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(values, allowed):\n    def rank(choice):\n"
        "        return choice.rank\n\n    if sorted(values, key=rank)[0] not in allowed:\n        raise ValueError('value')\n",
        ["check"],
    ),
    (
        "a list refusal beside a nested coroutine whose parameter is the shared name and is read there",
        inline_choices,
        f"from {SHARED_MODULE} import supported\n\nasync def check(values, allowed):\n    async def load(supported):\n"
        "        return supported.rank\n\n    if await load(values) not in allowed:\n        raise ValueError('value')\n",
        ["check"],
    ),
    (
        "a walrus in a generator binds the shared name for the function, which reads it after",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(values, allowed):\n"
        "    if any((choice := value) not in allowed for value in values):\n        raise ValueError(choice)\n",
        ["check"],
    ),
    (
        "a walrus in a list comprehension binds the shared name for the function",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(values, allowed):\n"
        "    if [value for value in values if (choice := value) not in allowed]:\n        raise ValueError(choice)\n",
        ["check"],
    ),
    (
        "a walrus in a set comprehension binds the shared name for the function",
        inline_choices,
        f"from {SHARED_MODULE} import supported\n\ndef check(values, allowed):\n"
        "    if {value for value in values if (supported := value) not in allowed}:\n        raise ValueError(supported)\n",
        ["check"],
    ),
    (
        "a walrus in a dict comprehension binds the shared name for the function",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(values, allowed):\n"
        "    if {value: 1 for value in values if (choice := value) not in allowed}:\n        raise ValueError(choice)\n",
        ["check"],
    ),
    (
        "a walrus in a comprehension inside a comprehension binds the shared name for the function",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(rows, allowed):\n"
        "    if any([(choice := value) not in allowed for value in row] for row in rows):\n        raise ValueError(choice)\n",
        ["check"],
    ),
    (
        "a list refusal in a function that keeps a local value under the name of the shared check",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(body, allowed):\n    choice = body.pick\n"
        "    if choice not in allowed:\n        raise ValueError('pick')\n    return choice\n",
        ["check"],
    ),
    (
        "a list refusal in a function that loops over a name of the shared check",
        inline_choices,
        f"from {SHARED_MODULE} import supported\n\ndef check(values, allowed):\n    for supported in values:\n"
        "        if supported not in allowed:\n            raise ValueError('value')\n",
        ["check"],
    ),
    (
        "a list refusal in a function that imports another module's function under the name",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(values, allowed):\n    from random import choice\n"
        "    if choice(values) not in allowed:\n        raise ValueError('value')\n",
        ["check"],
    ),
    (
        "a list refusal beside a nested function whose parameter is the shared name",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(values, allowed):\n"
        "    picked = sorted(values, key=lambda choice: choice.rank)\n"
        "    if picked[0] not in allowed:\n        raise ValueError('value')\n",
        ["check"],
    ),
    (
        "a list refusal in a function that reads its own parameter of the shared name only in a nested scope",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(choice, values, allowed):\n"
        "    if any(value not in allowed for value in values):\n        raise ValueError('value')\n"
        "    return [choice.label for _value in values]\n",
        ["check"],
    ),
    (
        "a list refusal in a function that catches an error under the name of the shared check",
        inline_choices,
        f"from {SHARED_MODULE} import supported\n\ndef check(v, allowed):\n    try:\n        return allowed[v]\n"
        "    except KeyError as supported:\n        if v not in ALIASES:\n            raise ValueError(str(supported)) from None\n"
        "    return allowed[ALIASES[v]]\n",
        ["check"],
    ),
    (
        "a list refusal in a function that defines an inner function under the name of the shared check",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(v, allowed):\n    def choice(value):\n        return value.strip()\n\n"
        "    if choice(v) not in allowed:\n        raise ValueError('value')\n    return v\n",
        ["check"],
    ),
    (
        "a decimal check in a function whose parameter is named like the shared number",
        hand_written_decimal_checks,
        f"from {SHARED_MODULE} import number\n\ndef moved(v):\n    return number('x', v, BOUNDS)\n\n"
        "def check(number):\n    if int(number) > 255:\n        raise ValueError\n    return number\n",
        ["check"],
    ),
    (
        "a description check in a function whose parameter is named like the shared description",
        inline_description_checks,
        f"from {SHARED_MODULE} import description\n\ndef moved(v):\n    return description(v)\n\n"
        "def check(description):\n    if len(description) > 255:\n        raise ValueError\n    return description\n",
        ["check"],
    ),
    (
        "a function named after a shared check that only reads its own parameter of that name",
        private_copies,
        f"from {SHARED_MODULE} import number\n\ndef moved(v):\n    return number('x', v, BOUNDS)\n\n"
        "def _number(number, bounds):\n    return number if bounds else None\n",
        ["_number"],
    ),
]
# Not a written-out check: the shared function is called, the limit or the value is another one, nothing is
# compared with a bound, or (for the allowlist gate) the list is the versioned-node table, no membership is
# tested, the text is no gate text or only the docstring holds it; or (for the inline choice) the function
# reads the shared choice or supported (under a name it does not bind itself), the membership is a substring
# test, has a constant on the left or is the versioned-node gate, a subtraction or an ordering has no set on
# either side, or no ValueError is raised.
NOT_WRITTEN_OUT: List[Tuple[str, Callable[[str], List[Tuple[int, str]]], str]] = [
    (
        "the shared gate",
        inline_allowlist_gates,
        f"from {SHARED_MODULE} import supported\n\ndef check(self, protocol):\n"
        "    supported('redistribute', protocol, self.redistribute_protocol_list())\n",
    ),
    (
        "the versioned-node gate",
        inline_allowlist_gates,
        "def require_node(self, node):\n    if node not in self.versioned_nodes():\n"
        "        raise ValueError(f'{node} is not supported on this device')\n",
    ),
    (
        "a refusal that tests no membership",
        inline_allowlist_gates,
        "def check(self):\n    if not self.supports_gpe():\n"
        "        raise ValueError('vxlan gpe is not supported on this device')\n",
    ),
    (
        "a membership test with another text",
        inline_allowlist_gates,
        "def check(value, allowed):\n    if value not in allowed:\n"
        "        raise ValueError(f'{value} is not a NAT match group type')\n",
    ),
    (
        "a gate text only in the docstring",
        inline_allowlist_gates,
        "def check(value, allowed):\n    '''What is not supported on this device raises.'''\n"
        "    if value not in allowed:\n        raise ValueError('unknown value')\n",
    ),
    (
        "a membership test in a function that raises nothing",
        inline_allowlist_gates,
        "def label(value, allowed):\n    return 'on this device' if value in allowed else 'elsewhere'\n",
    ),
    (
        "the shared description called beside an inner class whose body keeps a walrus of that name",
        inline_description_checks,
        f"from {SHARED_MODULE} import description\n\ndef build(value):\n    class Model:\n        size = (description := 3)\n\n"
        "    if len(value.encode()) > 255:\n        raise ValueError\n    return Model, description(value)\n",
    ),
    (
        "the shared description called beside an inner class with a field of that name",
        inline_description_checks,
        f"from {SHARED_MODULE} import description\n\ndef build(value):\n    class Model:\n        description: str = ''\n\n"
        "    if len(value.encode()) > 255:\n        raise ValueError\n    return Model, description(value)\n",
    ),
    (
        "the shared description beside a length",
        inline_description_checks,
        f"from {SHARED_MODULE} import description\n\ndef check(value):\n"
        "    if len(value.encode()) > 255:\n        raise ValueError\n    return description(value)\n",
    ),
    (
        "another byte limit (the NHRP pass phrase)",
        inline_description_checks,
        "def check(secret):\n    size = len(secret.encode('utf-8', 'surrogatepass'))\n    return size > PASS_PHRASE_MAX_BYTES\n",
    ),
    ("a byte limit of 63", inline_description_checks, "def check(v):\n    return len(v.encode()) > 63\n"),
    ("255 that is no length", inline_description_checks, "def check(v):\n    v.encode()\n    return int(v) > 255\n"),
    (
        "a binder of the shared stored_number",
        hand_written_decimal_checks,
        f"from {SHARED_MODULE} import choice, stored_number\n\ndef check(v, names):\n"
        "    if v.isascii() and v.isdigit():\n        return stored_number('protocol', v, IP_PROTOCOL)\n"
        "    return choice('protocol', v, names)\n",
    ),
    (
        "the shared number after a digit test",
        hand_written_decimal_checks,
        f"from {SHARED_MODULE} import number as _strict\n\ndef check(v):\n"
        "    if v.isdecimal() and int(v) >= 0:\n        return _strict('protocol', v, BOUNDS)\n    return v\n",
    ),
    ("a digit test with no bound", hand_written_decimal_checks, "def check(v):\n    return v if v.isdigit() else None\n"),
    ("an int that is only converted", hand_written_decimal_checks, "def check(v):\n    return str(int(v))\n"),
    (
        "two parsed numbers compared with each other",
        hand_written_decimal_checks,
        "def check(v):\n    ends = v.split('-')\n    first = int(ends[0])\n"
        "    if first > int(ends[-1]):\n        raise ValueError\n    return v\n",
    ),
    (
        "a length compared with a bound",
        hand_written_decimal_checks,
        "def check(v):\n    if len(v.split('-')) > 2 or len(v) < int('1'):\n        raise ValueError\n    return int(v)\n",
    ),
    (
        "an int of a value that is no argument",
        hand_written_decimal_checks,
        "class M:\n    def check(self, v):\n        return int(self.limit) > 5 and int(LIMIT) < 9\n\n"
        "    @classmethod\n    def bound(cls, v):\n        return int(cls.limit) > 5\n",
    ),
    ("a parsed number tested for one value", hand_written_decimal_checks, "def check(v):\n    return int(v) == 0\n"),
    ("a length compared with another number", inline_description_checks, "def check(v):\n    return len(v) > 100 or len(v) < 254\n"),
    (
        "a regex with another count",
        inline_description_checks,
        "import re\n_CONTACT = re.compile(r'.{1,255}')\n\ndef check(v):\n    return re.fullmatch(r'.{0,100}', v)\n",
    ),
    (
        "the shared choice",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(v):\n    if v not in LEGACY:\n"
        "        raise ValueError('legacy')\n    return choice('mode', v, MODES)\n",
    ),
    (
        "the shared supported",
        inline_choices,
        f"from {SHARED_MODULE} import supported\n\ndef check(self, v):\n    if v in self.values():\n        return v\n"
        "    if not v:\n        raise ValueError('mode')\n    return supported('mode', v, self.values())\n",
    ),
    (
        "the shared choice imported under an alias",
        inline_choices,
        f"from {SHARED_MODULE} import choice as _listed\n\ndef check(v):\n    if v in SKIPPED:\n"
        "        raise ValueError('skipped')\n    return _listed('mode', v, MODES)\n",
    ),
    (
        "the versioned-node gate with any text",
        inline_choices,
        "def require_node(self, node):\n    if node not in self.versioned_nodes():\n"
        "        raise ValueError(f'{node} does not exist')\n",
    ),
    (
        "a substring test",
        inline_choices,
        "def check(value):\n    if '/' not in value:\n        raise ValueError('a prefix needs a length')\n    return value\n",
    ),
    (
        "a character tested against a string constant",
        inline_choices,
        "def check(flag):\n    if flag not in 'SAFRPU':\n        raise ValueError('flag')\n    return flag\n",
    ),
    (
        "a constant on the left",
        inline_choices,
        "def check(config):\n    if 'key' in config and None in config.values():\n        raise ValueError('key')\n",
    ),
    (
        "a membership with no raise",
        inline_choices,
        "def known(value, allowed):\n    return value in allowed\n",
    ),
    (
        "a membership beside a raise of HTTPException",
        inline_choices,
        "def check(size):\n    if size not in SIZES:\n        raise HTTPException(status_code=400, detail='size')\n",
    ),
    (
        "a membership beside a raise of KeyError and a re-raise",
        inline_choices,
        "def check(name, table):\n    try:\n        if name not in table:\n            raise KeyError(name)\n"
        "    except KeyError:\n        raise\n",
    ),
    (
        "a ValueError with no membership",
        inline_choices,
        "def check(values):\n    for value in values:\n        if not value:\n            raise ValueError('empty')\n",
    ),
    (
        "a table lookup with a default",
        inline_choices,
        "def bounds(unit):\n    found = UNITS.get(unit, DEFAULT)\n    if found is None:\n        raise ValueError('unit')\n",
    ),
    (
        "a table lookup by a constant key",
        inline_choices,
        "def read(config):\n    node = TABLE.get('ipv4')\n    if node is None:\n        raise ValueError('no table')\n",
    ),
    (
        "a table lookup with a fallback, its name tested for truth",
        inline_choices,
        "def read(config, key):\n    node = config.get(key) or {}\n    if not node:\n        raise ValueError('empty')\n",
    ),
    (
        "a number parsed from an attribute of self, beside an argument stored on self",
        hand_written_decimal_checks,
        "class Builder:\n    def set(self, k):\n        self.k = k\n        if int(self.limit) > 5:\n            raise ValueError\n",
    ),
    (
        "a table lookup whose result is negated as a number",
        inline_choices,
        "def bound(table, key):\n    low = table.get(key)\n    if key < 0:\n        raise ValueError('key')\n    return -low\n",
    ),
    (
        "a table lookup kept in a name, the truth of another name tested",
        inline_choices,
        "def read(config, key, strict):\n    node = config.get(key)\n    if not strict:\n        raise ValueError('strict')\n"
        "    return node\n",
    ),
    (
        "a table lookup beside the shared choice",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef path(list_type):\n    node = FAMILIES.get(list_type)\n"
        "    if node is None:\n        choice('type', list_type, tuple(FAMILIES))\n        raise ValueError\n    return node\n",
    ),
    (
        "an arithmetic subtraction",
        inline_choices,
        "def check(first, last):\n    span = last - first\n    if span < 0 or len(str(span)) - 1 > LIMIT:\n"
        "        raise ValueError('a range whose first number is above the last')\n    return span\n",
    ),
    (
        "a set difference with no raise",
        inline_choices,
        "def unknown(values):\n    return sorted(set(values) - set(ALLOWED))\n",
    ),
    (
        "a set difference beside a raise of HTTPException",
        inline_choices,
        "def check(values):\n    if set(values) - set(ALLOWED):\n        raise HTTPException(status_code=400, detail='unknown')\n",
    ),
    (
        "a set difference beside the shared choice",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(values):\n    for value in sorted(set(values) - SKIPPED):\n"
        "        choice('group type', value, GROUP_TYPES)\n    if not values:\n        raise ValueError('empty')\n",
    ),
    (
        "two numbers or two lengths in an ordering",
        inline_choices,
        "def check(values, limit):\n    if len(set(values)) < len(values) or limit <= 0:\n"
        "        raise ValueError('a value is given twice')\n",
    ),
    (
        "sets joined or met, not subtracted",
        inline_choices,
        "def check(values):\n    both = set(values) | set(EXTRA)\n    if not set(values) & set(RESERVED) or not both:\n"
        "        raise ValueError('none')\n",
    ),
    (
        "the shared choice in a function with a parameter of another name",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(picked, skipped):\n    if picked in skipped:\n"
        "        raise ValueError('skipped')\n    return choice('mode', picked, MODES)\n",
    ),
    (
        "the shared choice imported inside the function",
        inline_choices,
        f"def check(v):\n    from {SHARED_MODULE} import choice\n\n    if v in SKIPPED:\n"
        "        raise ValueError('skipped')\n    return choice('mode', v, MODES)\n",
    ),
    (
        "the shared choice read in a nested function that binds other names",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(values):\n    if not values:\n        raise ValueError('empty')\n"
        "    return [choice('mode', value, MODES) for value in values if value not in SKIPPED]\n",
    ),
    (
        "the keys of a dict with no set operation, and a count of them in an ordering",
        inline_choices,
        "def check(value):\n    for key in value.keys():\n        if not key:\n            raise ValueError('empty key')\n"
        "    if len(value.keys()) > LIMIT:\n        raise ValueError('too many')\n",
    ),
    (
        "a number counted down beside a raise",
        inline_choices,
        "def check(values):\n    count = len(values)\n    count -= 1\n    if count < 0:\n        raise ValueError('empty')\n",
    ),
    (
        "the shared choice beside a nested function that keeps a local value under its name",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(values):\n    def rank(value):\n        choice = value.pick\n"
        "        return choice.rank\n\n    if not values:\n        raise ValueError('empty')\n"
        "    return [choice('mode', value, MODES) for value in sorted(values, key=rank) if value not in SKIPPED]\n",
    ),
    (
        "the shared choice beside a nested coroutine that keeps a local value under its name",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\nasync def check(values):\n    async def rank(value):\n        choice = value.pick\n"
        "        return choice.rank\n\n    if not values:\n        raise ValueError('empty')\n"
        "    return [choice('mode', value, MODES) for value in values if await rank(value) not in SKIPPED]\n",
    ),
    (
        "the shared choice beside a lambda whose walrus binds its name",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(values):\n    if not values:\n        raise ValueError('empty')\n"
        "    ranked = sorted(values, key=lambda value: (choice := value.rank))\n"
        "    return [choice('mode', value, MODES) for value in ranked if value not in SKIPPED]\n",
    ),
    (
        "the shared choice beside a list comprehension whose target has its name",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(values):\n    names = [choice for choice in values]\n"
        "    if not names:\n        raise ValueError('empty')\n"
        "    return [choice('mode', value, MODES) for value in names if value not in SKIPPED]\n",
    ),
    (
        "the shared choice beside a set comprehension whose target has its name",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(values):\n    names = {{choice for choice in values}}\n"
        "    if not names:\n        raise ValueError('empty')\n"
        "    return [choice('mode', value, MODES) for value in names if value not in SKIPPED]\n",
    ),
    (
        "the shared choice beside a dict comprehension whose target has its name",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(values):\n    names = {{choice: 1 for choice in values}}\n"
        "    if not names:\n        raise ValueError('empty')\n"
        "    return [choice('mode', value, MODES) for value in names if value not in SKIPPED]\n",
    ),
    (
        "the shared choice beside a generator whose target has its name",
        inline_choices,
        f"from {SHARED_MODULE} import choice\n\ndef check(values):\n    names = tuple(choice for choice in values)\n"
        "    if not names:\n        raise ValueError('empty')\n"
        "    return [choice('mode', value, MODES) for value in names if value not in SKIPPED]\n",
    ),
    (
        "a binder whose parameter has another name than the shared check it reads",
        private_copies,
        f"from {SHARED_MODULE} import number\n\ndef _number(value, bounds):\n    return number('x', value, bounds)\n",
    ),
]


@pytest.mark.parametrize(
    "scan, source, names", [row[1:] for row in WRITTEN_OUT_CHECKS], ids=[row[0] for row in WRITTEN_OUT_CHECKS]
)
def test_the_scan_catches_a_written_out_check(scan, source, names):
    assert [name for _line, name in scan(source)] == names


@pytest.mark.parametrize("scan, source", [row[1:] for row in NOT_WRITTEN_OUT], ids=[row[0] for row in NOT_WRITTEN_OUT])
def test_the_scan_leaves_another_check_alone(scan, source):
    assert scan(source) == []


# ---------------------------------------------------------------------------
# 2c. No inline refusal of a value that is not in a list
# ---------------------------------------------------------------------------

# (path relative to backend/, function name, why its membership test is not a choice)
CHOICE_EXEMPTIONS: List[Tuple[str, str, str]] = [
    (
        "vyos_builders/pim/pim_batch_builder.py",
        "_join_group",
        "a deny range: an igmp join group inside the reserved network 224.0.0.0/24 is refused, every other "
        "IPv4 address passes; the membership is an address in a network, not a value in a list",
    ),
    (
        "vyos_builders/pim6/pim6_batch_builder.py",
        "_join_group",
        "network containment: an mld join group has to be an address inside ff00::/8, which no list can write out",
    ),
    (
        "vyos_builders/policy_list/policy_list_batch_builder.py",
        "_regex",
        "a character class, not a list of values: the subset test asks whether every character of the "
        "regex text is in the alphabet the family's lab validator takes (beside a count of its parts), "
        "and choice would write that alphabet out as if it were the allowed values",
    ),
    (
        "vyos_builders/route_map/route_map_batch_builder.py",
        "_metric",
        "the membership tests the first character for a sign (+ or -) to strip it; what follows is refused "
        "when it is neither the keyword rtt (tested with !=) nor a number in range",
    ),
    (
        "vyos_builders/system/system_batch_builder.py",
        "add_commit_archive_location",
        "a substring test with a named constant on the left: a url that still holds the mask is refused",
    ),
    (
        "vyos_builders/vrf/vrf_batch_builder.py",
        "_checked_name",
        "a deny list: a vrf name the mapper lists as reserved is refused, every other name the shared "
        "vrf_name takes passes",
    ),
    (
        "vyos_builders/vrf/vrf_batch_builder.py",
        "set_vrf_table",
        "a deny list: a table number the mapper lists as reserved is refused, after the shared number "
        "checked the range",
    ),
    (
        "vyos_mappers/base.py",
        "get_mapper",
        "the feature registry lookup: the feature key is written in the code that asks for a mapper, not "
        "a value a client sends",
    ),
    (
        "vyos_mappers/system/archive_location.py",
        "resolve_archive_location",
        "a lookup among the commit-archive locations configured on the device: an exact match returns "
        "early, otherwise the masked forms are compared and none or several matches are refused; the "
        "list holds urls with their passwords, so choice would print them in the answer",
    ),
    (
        "routers/firewall/family.py",
        "reorder_rules",
        "the memberships look rule numbers up among the rules the device holds in the chain, read in the "
        "same request (a rule to move that is not there, a new number that is taken): device state, not a "
        "list of allowed values",
    ),
    (
        "routers/nat/nat.py",
        "_check_interface",
        "the structure of a request body: the key set of the interface object is exactly {name} or {group}",
    ),
    (
        "routers/pki/pki.py",
        "_normalize_pem",
        "the membership picks, among the armored blocks of a pasted PEM text, the first whose label the "
        "op stores; the refusals are of the text (legacy encryption, an empty block, no block with the label)",
    ),
    (
        "routers/pki/pki.py",
        "_import_value",
        "the membership routes an op name to its PEM normaliser; the refusal is of a value with a line break",
    ),
    (
        "routers/router_setup/router_setup.py",
        "_host",
        "a deny pair computed from the value itself: the network and the broadcast address of the "
        "interface's own network are no host address",
    ),
    (
        "routers/router_setup/router_setup.py",
        "_complete",
        "network containment between two fields of the request: the gateway has to lie in the WAN "
        "address's network",
    ),
    (
        "routers/table_layouts.py",
        "coherent",
        "coherence of two fields of one request body (every visible column id is in the order list); "
        "app shell code, no lab value",
    ),
]


def test_no_function_refuses_a_listed_value_in_its_own_sentence():
    exempt = {(path, name) for path, name, _reason in CHOICE_EXEMPTIONS}
    found = [
        (path.relative_to(BACKEND).as_posix(), line, name)
        for path in project_modules(WITH_ROUTERS)
        for line, name in inline_choices(path.read_text())
    ]
    offenders = sorted({f"{path}:{line} {name}" for path, line, name in found if (path, name) not in exempt})
    assert offenders == [], (
        "call choice (a fixed lab list) or supported (a list the mapper serves per version) from "
        "vyos_builders/value_checks.py instead of raising a ValueError of your own"
    )
    stale = exempt - {(path, name) for path, _line, name in found}
    assert stale == set(), "exemption rows that match nothing"
    assert all(reason for _path, _name, reason in CHOICE_EXEMPTIONS)
    assert len(exempt) == len(CHOICE_EXEMPTIONS)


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
