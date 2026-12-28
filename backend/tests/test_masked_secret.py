"""The mask of a stored secret has one home: ``vyos_mappers/masked_secret.py``."""

import ast
from pathlib import Path

from vyos_mappers.masked_secret import MASKED_SECRET

BACKEND = Path(__file__).resolve().parents[1]
HOME = "vyos_mappers/masked_secret.py"
HOME_MODULE = "masked_secret"
# Vendored client; its debug log redacts with a text of its own.
SKIPPED = {"tests", "pyvyos", "venv", ".venv", "__pycache__"}


def _copies(source: str) -> list[int]:
    """Lines that write the mask out, or import it from anywhere but its home."""
    lines = []
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Constant) and node.value == "***":
            lines.append(node.lineno)
        elif isinstance(node, ast.ImportFrom) and any(alias.name == "MASKED_SECRET" for alias in node.names):
            if (node.module or "").rpartition(".")[2] != HOME_MODULE:
                lines.append(node.lineno)
    return lines


def test_the_mask_is_what_the_client_compares_with():
    assert MASKED_SECRET == "***"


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


def test_the_scan_sees_each_form_of_a_copy():
    for copy in (
        'MASKED_SECRET = "***"',
        'MASK: str = "***"',
        "row = {'key': '***' if key else None}",
        "from .ethernet_config_parse import MASKED_SECRET, config_value",
        "from vyos_mappers.system.archive_location import MASKED_SECRET",
    ):
        assert _copies(copy), copy
    for other in (
        '"""Secrets come back as ``***`` when set."""',
        "from ..masked_secret import MASKED_SECRET",
        "from vyos_mappers.masked_secret import MASKED_SECRET",
        "import masked_secret",
    ):
        assert not _copies(other), other
