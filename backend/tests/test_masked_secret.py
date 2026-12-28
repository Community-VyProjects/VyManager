"""The mask of a stored secret has one home: ``vyos_mappers/masked_secret.py``."""

import ast
import re
from pathlib import Path

import pytest

from vyos_mappers.masked_secret import MASKED_SECRET, mask_secret

BACKEND = Path(__file__).resolve().parents[1]
HOME = "vyos_mappers/masked_secret.py"
HOME_MODULE = "masked_secret"
NAMES = {"MASKED_SECRET", "mask_secret"}
# Exactly three asterisks: config_candidate/masking.py and config_state.py have longer masks for other jobs.
MASK_TEXT = re.compile(r"(?<!\*)\*{3}(?!\*)")
# Vendored client; its debug log redacts with a text of its own.
SKIPPED = {"tests", "pyvyos", "venv", ".venv", "__pycache__"}


def _docstrings(tree: ast.AST) -> set[int]:
    return {
        id(node.body[0].value)
        for node in ast.walk(tree)
        if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef))
        and node.body
        and isinstance(node.body[0], ast.Expr)
        and isinstance(node.body[0].value, ast.Constant)
    }


def _copies(source: str) -> list[int]:
    """Lines that write the mask out, define its names again, or read them through another module."""
    tree = ast.parse(source)
    docstrings = _docstrings(tree)
    lines = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Constant) and isinstance(node.value, str):
            hit = id(node) not in docstrings and bool(MASK_TEXT.search(node.value))
        elif isinstance(node, ast.ImportFrom):
            at_home = (node.module or "").rpartition(".")[2] == HOME_MODULE
            names = {alias.name for alias in node.names}
            hit = "*" in names if at_home else bool(names & NAMES)
        elif isinstance(node, ast.Attribute):
            hit = node.attr in NAMES and not (isinstance(node.value, ast.Name) and node.value.id == HOME_MODULE)
        elif isinstance(node, ast.Name):
            hit = node.id in NAMES and isinstance(node.ctx, ast.Store)
        elif isinstance(node, ast.IfExp):
            # `MASKED_SECRET if stored else None` is mask_secret(stored).
            hit = (
                isinstance(node.body, ast.Name) and node.body.id == "MASKED_SECRET"
                and isinstance(node.orelse, ast.Constant) and node.orelse.value is None
            )
        else:
            hit = False
        if hit:
            lines.append(getattr(node, "lineno"))
    return lines


def test_the_mask_is_what_the_client_compares_with():
    assert MASKED_SECRET == "***"


def test_mask_secret_shows_only_that_a_secret_is_stored():
    assert [mask_secret("s"), mask_secret(True)] == [MASKED_SECRET, MASKED_SECRET]
    assert [mask_secret(None), mask_secret(""), mask_secret({}), mask_secret(False)] == [None] * 4


def test_no_backend_file_keeps_its_own_mask():
    files = [
        path for path in BACKEND.rglob("*.py")
        if not SKIPPED & set(path.relative_to(BACKEND).parts)
    ]
    assert len(files) > 300
    found = {
        path.relative_to(BACKEND).as_posix(): lines
        for path in files
        if (lines := _copies(path.read_text(encoding="utf-8")))
    }
    assert list(found) == [HOME], found


@pytest.mark.parametrize("copy", [
    'MASKED_SECRET = "***"',
    'MASKED_SECRET = "<hidden>"',
    'MASK: str = "***"',
    "row = {'key': '***' if key else None}",
    'url = f"{scheme}://{user}:***@{host}"',
    "from .ethernet_config_parse import MASKED_SECRET, config_value",
    "from vyos_mappers.system.archive_location import MASKED_SECRET",
    "from .masked_secret import *",
    "mask = ethernet_config_parse.MASKED_SECRET",
    "row = {'key': MASKED_SECRET if key else None}",
])
def test_the_scan_sees_each_form_of_a_copy(copy):
    assert _copies(copy)


@pytest.mark.parametrize("other", [
    '"""Secrets come back as ``***`` when set."""',
    'def f():\n    """Returns ``***``."""',
    'MASK = "********"',
    "from ..masked_secret import MASKED_SECRET, mask_secret",
    "from vyos_mappers.masked_secret import MASKED_SECRET",
    "import masked_secret\nmask = masked_secret.MASKED_SECRET",
    "key = MASKED_SECRET if has_key else ''",
])
def test_the_scan_leaves_the_lookalikes(other):
    assert not _copies(other)
