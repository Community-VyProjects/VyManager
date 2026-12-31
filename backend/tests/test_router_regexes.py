"""A router holds no lab syntax (#2498): the regex of a config tag lives in the mapper that writes its path.

The mapper refuses a name with a ``ValueError`` and the batch route answers 400; an interface type's router
matches the request's interface with the ``*_NAME_PATTERN`` of its mapper module. This test lists every
regex a router module writes: what a ``re`` call or a ``pattern=``, ``regex=`` or ``name_pattern=`` keyword
is given, in place or as a name the same module assigns. A name imported from a mapper is not one. A new
regex needs a row in ``ROUTER_REGEXES`` with the reason it is not the syntax of a config name. Not read: a
pattern taken out of a table or an attribute, and one handed on through another parameter.
"""

import ast
from pathlib import Path
from typing import Dict, Iterator, Set, Tuple

BACKEND = Path(__file__).resolve().parents[1]
CALLS = {"compile", "fullmatch", "match", "search", "sub", "subn", "split", "findall", "finditer"}
KEYWORDS = {"pattern", "regex", "name_pattern"}

# (path below routers/, the name the regex is kept under or the scope that writes it) -> why it is there
ROUTER_REGEXES: Dict[Tuple[str, str], str] = {
    ("bug_report/bug_report.py", "_REPO_RE"): "a GitHub repository name",
    ("bug_report/redaction.py", "_B64KEY_RE"): "finds a secret or an address in a log to blank it",
    ("bug_report/redaction.py", "_BEARER_RE"): "finds a secret or an address in a log to blank it",
    ("bug_report/redaction.py", "_HEX_RE"): "finds a secret or an address in a log to blank it",
    ("bug_report/redaction.py", "_IPV4_RE"): "finds a secret or an address in a log to blank it",
    ("bug_report/redaction.py", "_IPV6_RE"): "finds a secret or an address in a log to blank it",
    ("bug_report/redaction.py", "_PEM_BEGIN_RE"): "finds a secret or an address in a log to blank it",
    ("bug_report/redaction.py", "_PEM_END_RE"): "finds a secret or an address in a log to blank it",
    ("bug_report/redaction.py", "_SECRET_KV_RE"): "finds a secret or an address in a log to blank it",
    ("container/container.py", "_IMAGE_REF_RE"): "an image reference sent to podman, no config name",
    ("container/container.py", "_SAFE_CONTAINER_SUBPATH_RE"): "a file path under /config/containers",
    ("igmp_proxy/igmp_proxy.py", "IgmpProxyBatchGroup"): "one word; the mapper checks the interface name",
    ("interfaces/ethernet.py", "get_ethernet_transceiver"): "built from the mapper's ETHERNET_NAME_PATTERN",
    ("interfaces/openvpn.py", "REMOTE_HOST_PATTERN"): "the host written into an exported client profile, no config name",
    ("internal/sso_reconcile.py", "_normalize_claim_value"): "a group id of the identity provider",
    ("organizations/organizations.py", "slug"): "turns an organization name into a URL part",
    ("pki/pki.py", "_ARMOR_LINE"): "reads a pasted PEM file",
    ("pki/pki.py", "_COUNTRY"): "a certificate subject field",
    ("pki/pki.py", "_DNS_NAME"): "a certificate subject alternative name",
    ("pki/pki.py", "_OPENVPN_BLOCK"): "reads a pasted OpenVPN static key file",
    ("power/power.py", "_AT_TIME"): "a time of day for an op-mode command",
    ("power/power.py", "_IN_MINUTES"): "a delay for an op-mode command",
    ("power/power.py", "match"): "reads the scheduled time from op-mode output",
    ("pppoe_server/pppoe_server.py", "get_pppoe_sessions"): "the sort direction of a list",
    ("router_setup/router_setup.py", "CREDENTIAL"): "a value of the setup form, narrower than the lab for pppd's options file",
    ("router_setup/router_setup.py", "HOST_NAME"): "a value of the setup form, which no mapper writes as a tag",
    ("router_setup/router_setup.py", "get_hardware_offload"): "the ports of the setup form, sent to an op-mode read",
    ("system/system.py", "_PLAIN_LOGIN"): "the login part of a URL",
    ("table_layouts.py", "_ID_RE"): "a table column id of the browser",
    ("user_management.py", "AccountEmail"): "the sign-in address of a VyManager account",
}


def _is_regex_call(node: ast.AST) -> bool:
    return (
        isinstance(node, ast.Call)
        and isinstance(node.func, ast.Attribute)
        and isinstance(node.func.value, ast.Name)
        and node.func.value.id == "re"
        and node.func.attr in CALLS
    )


def _assigned_names(tree: ast.AST) -> Set[str]:
    return {
        target.id
        for node in ast.walk(tree)
        if isinstance(node, (ast.Assign, ast.AnnAssign))
        for target in (node.targets if isinstance(node, ast.Assign) else [node.target])
        if isinstance(target, ast.Name)
    }


def regexes_of(node: ast.AST, assigned: Set[str], scope: str = "<module>") -> Iterator[str]:
    """Where each regex below the node is written: the assigned name, else the function or class around it."""
    for child in ast.iter_child_nodes(node):
        inner = scope
        if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            inner = child.name
        elif isinstance(child, ast.Assign) and isinstance(child.targets[0], ast.Name):
            inner = child.targets[0].id
        elif isinstance(child, ast.AnnAssign) and isinstance(child.target, ast.Name) and scope == "<module>":
            inner = child.target.id
        if isinstance(child, ast.Call):
            written = [keyword.value for keyword in child.keywords if keyword.arg in KEYWORDS]
            if _is_regex_call(child):
                written += child.args[:1]
            if any(isinstance(value, (ast.Constant, ast.JoinedStr, ast.BinOp)) for value in written):
                yield scope
            yield from (value.id for value in written if isinstance(value, ast.Name) and value.id in assigned)
        yield from regexes_of(child, assigned, inner)


def router_regexes(root: Path) -> Set[Tuple[str, str]]:
    trees = {path.relative_to(root).as_posix(): ast.parse(path.read_text()) for path in sorted(root.rglob("*.py"))}
    return {(path, where) for path, tree in trees.items() for where in regexes_of(tree, _assigned_names(tree))}


def test_every_router_regex_is_listed_with_its_reason():
    found = router_regexes(BACKEND / "routers")
    assert found - set(ROUTER_REGEXES) == set(), "the regex of a config name belongs to the mapper, not the router"
    assert set(ROUTER_REGEXES) - found == set(), "rows that match nothing"
    assert all(ROUTER_REGEXES.values())


def test_the_scan_reads_every_spelling(tmp_path):
    (tmp_path / "x.py").write_text(
        "import re\n"
        "NAME = re.compile(r'wg[0-9]+')\n"
        "OPS: dict = {'set_name': re.compile('x+')}\n"
        "BUILT = re.compile(rf'{NAME}+')\n"
        "class Body(BaseModel):\n    name: str = Field(None, pattern='x+')\n"
        "def check(v):\n    return re.fullmatch('x+', v)\n"
        "async def route(v: str = Query(pattern='x+')):\n    return v\n"
        "TEXT = 'x+'\n"
        "def by_name(v):\n    return re.fullmatch(TEXT, v)\n"
        "FIELD: str = 'x+'\n"
        "class Other(BaseModel):\n    name: str = Field(None, pattern=FIELD)\n"
        "def batch(v):\n    return run_interface_batch(v, name_pattern='x+')\n"
        "BATCH = 'x+'\n"
        "def batch_by_name(v):\n    return run_interface_batch(v, name_pattern=BATCH)\n"
        "UNUSED = 'x+'\n"
        "from vyos_mappers.interfaces.dummy import DUMMY_NAME_PATTERN\n"
        "def imported(v):\n    return re.fullmatch(DUMMY_NAME_PATTERN, v)\n"
    )
    assert router_regexes(tmp_path) == {
        ("x.py", where)
        for where in ("NAME", "OPS", "BUILT", "Body", "check", "route", "TEXT", "FIELD", "batch", "BATCH")
    }
