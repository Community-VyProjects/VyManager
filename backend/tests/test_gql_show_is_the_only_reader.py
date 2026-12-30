"""``gql_show`` alone writes the selection of a VyOS GraphQL op and reads its refusal."""

import ast
import re
from pathlib import Path
from typing import List

import pytest

BACKEND = Path(__file__).resolve().parents[1]
OWNER = "gql_show.py"
SKIPPED_DIRS = {"tests", "venv", ".venv"}

# A hand-written selection set, the field and marker of the op's own error, and the error kind it is read for.
PRIVATE_COPY = re.compile(r"\bsuccess\s+errors\b|\bop_mode_error\b|^\W*UnconfiguredSubsystem\W*$")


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


def test_no_module_keeps_a_private_copy():
    found = {}
    for path in sorted(BACKEND.rglob("*.py")):
        relative = path.relative_to(BACKEND)
        if relative.parts[0] in SKIPPED_DIRS or str(relative) == OWNER:
            continue
        copies = _private_copies(path.read_text(encoding="utf-8"))
        if copies:
            found[str(relative)] = copies
    assert found == {}


@pytest.mark.parametrize("source", [
    'q = "X(data: {key: $key}) { success errors data { result } }"',
    'q = f"{op}(data: {{key: $key}}) {{ success errors op_mode_error {{ name message }} }}"',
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
