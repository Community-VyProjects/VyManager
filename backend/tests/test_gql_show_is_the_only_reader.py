"""``gql_show`` alone writes the selection of a VyOS GraphQL op and reads whether it ran."""

import ast
import re
from pathlib import Path
from typing import Iterator, List, Tuple

import pytest

BACKEND = Path(__file__).resolve().parents[1]
OWNER = "gql_show.py"
SKIPPED_DIRS = {"tests", "venv", ".venv"}

# These read ``success`` of the REST API's reply, which is not an op's result.
REST_REPLY_READERS = {"pyvyos/core/rest_client.py", "vyos_service.py"}

# A hand-written selection set, the field and marker of the op's own error, and the error kind it is read for.
PRIVATE_COPY = re.compile(
    r"\bsuccess\s+(?:errors|data|op_mode_error)\b|\bop_mode_error\b|^\W*UnconfiguredSubsystem\W*$"
)


def _success_reads(source: str) -> List[str]:
    """The ``x["success"]`` and ``x.get("success")`` reads of a module."""
    reads = []
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Subscript) and isinstance(node.ctx, ast.Load):
            key = node.slice
        elif (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and node.func.attr == "get"
            and node.args
        ):
            key = node.args[0]
        else:
            continue
        if isinstance(key, ast.Constant) and key.value == "success":
            reads.append(ast.unparse(node))
    return reads


def _private_copies(source: str) -> List[str]:
    """String constants of the module that repeat what ``gql_show`` owns, docstrings aside."""
    tree = ast.parse(source)
    prose = {
        id(node.value) for node in ast.walk(tree) if isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant)
    }
    return [
        node.value
        for node in ast.walk(tree)
        if isinstance(node, ast.Constant)
        and isinstance(node.value, str)
        and id(node) not in prose
        and PRIVATE_COPY.search(node.value)
    ]


def _modules() -> Iterator[Tuple[str, str]]:
    for path in sorted(BACKEND.rglob("*.py")):
        relative = path.relative_to(BACKEND)
        if relative.parts[0] not in SKIPPED_DIRS and relative.as_posix() != OWNER:
            yield relative.as_posix(), path.read_text(encoding="utf-8")


def test_no_module_keeps_a_private_copy():
    found = {name: _private_copies(source) for name, source in _modules()}
    assert {name: copies for name, copies in found.items() if copies} == {}


def test_only_the_rest_client_reads_success_by_hand():
    assert {name for name, source in _modules() if _success_reads(source)} == REST_REPLY_READERS


@pytest.mark.parametrize("source", [
    'q = "X(data: {key: $key}) { success errors data { result } }"',
    'q = f"{op}(data: {{key: $key}}) {{ success errors op_mode_error {{ name message }} }}"',
    'q = "{ X(data: {key: $key}) { success data { result } } }"',
    'name = (node.get("op_mode_error") or {}).get("name")',
    'UNCONFIGURED = "UnconfiguredSubsystem"',
])
def test_the_scan_sees_a_copy(source):
    assert _private_copies(source)


@pytest.mark.parametrize("source", [
    'def read():\n    """An ``op_mode_error`` named ``UnconfiguredSubsystem`` is empty."""',
    'if body.get("errors"):\n    raise ValueError("no success")',
])
def test_the_scan_leaves_prose_and_top_level_errors_alone(source):
    assert _private_copies(source) == []


@pytest.mark.parametrize("source, count", [
    ('if not node.get("success"):\n    pass', 1),
    ('ok = bool(payload.get("success", False))', 1),
    ('ok = body["data"][alias]["success"]', 1),
    ('reply = {"success": True}\nreply["success"] = False', 0),
])
def test_the_scan_sees_a_success_read(source, count):
    assert len(_success_reads(source)) == count
