"""``backend_sources`` reads the project's own files, and every scan of the whole backend reads them from there."""

import ast
from pathlib import Path
from typing import Dict, List, Optional, Union

import pytest

from tests.backend_sources import BACKEND, backend_sources, backend_trees, parsed

TESTS = BACKEND / "tests"


def _write(root: Path, *names: str) -> None:
    for name in names:
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("x = 1\n", encoding="utf-8")


OURS = ["app.py", "routers/lib/lib.py", "scripts/run.py", "utils/build.py"]


@pytest.mark.parametrize("foreign", [
    # A virtual environment made in backend/ itself.
    ["pyvenv.cfg", "bin/rst2html.py", "lib/python3.14/site-packages/pip/main.py", "lib64/python3.14/x.py", "include/x.py"],
    ["Lib/site-packages/pip/main.py"],
    ["venv/lib/x.py", ".venv/lib/x.py", ".tox/py314/x.py"],
    ["env314/pyvenv.cfg", "env314/bin/activate_this.py"],
    ["build/lib/app.py", "dist/app.py"],
    ["routers/__pycache__/x.py", "scripts/node_modules/x/gyp.py"],
])
def test_what_is_not_the_projects_is_not_read(tmp_path, foreign):
    _write(tmp_path, *OURS, "tests/test_x.py", *foreign)

    assert [name for name, _ in backend_sources(backend=tmp_path)] == OURS
    assert [name for name, _ in backend_trees(backend=tmp_path)] == OURS
    assert {name for name, _ in backend_sources(with_tests=True, backend=tmp_path)} == {*OURS, "tests/test_x.py"}


def test_a_checkout_below_a_directory_with_a_skipped_name_is_read(tmp_path):
    backend = tmp_path / "venv" / "tests" / "backend"
    _write(backend, *OURS)

    assert [name for name, _ in backend_sources(backend=backend)] == OURS


def test_the_backends_own_packages_are_read():
    names = [name for name, _ in backend_sources()]

    assert {"app.py", "device_keys.py", "pyvyos/core/device.py", "scripts/migrate_ssh_keys.py"} <= set(names)
    for package in ("config_candidate", "events", "middleware", "routers", "utils", "vyos_builders", "vyos_mappers"):
        assert any(name.startswith(f"{package}/") for name in names), package
    assert not any(name.startswith("tests/") for name in names)
    assert "tests/test_backend_sources.py" in {name for name, _ in backend_sources(with_tests=True)}


@pytest.mark.parametrize("source, read_as", [
    ("from m import f as g\ng(1)", "f(1)"),
    ("def h():\n    from m import f as g\n    return g", "return f"),
    ("from m import f\nf(1)", "f(1)"),
    ("import m as n\nn.f(1)", "n.f(1)"),
])
def test_a_renamed_import_is_read_by_its_own_name(source, read_as):
    assert read_as in ast.unparse(parsed(source))


# ---------------------------------------------------------------------------
# No test walks the backend itself
# ---------------------------------------------------------------------------


def _path_of(node: Union[ast.AST, Path, None], names: Dict[str, Union[ast.AST, Path]], file: Path) -> Optional[Path]:
    """The path an expression built from ``__file__`` stands for; ``None`` when it is not such an expression."""
    if isinstance(node, Path):
        return node
    if isinstance(node, ast.Name):
        if node.id == "__file__":
            return file
        others = {name: value for name, value in names.items() if name != node.id}
        return _path_of(names.get(node.id), others, file)
    if isinstance(node, ast.Call):
        if isinstance(node.func, ast.Attribute) and node.func.attr in ("resolve", "absolute"):
            return _path_of(node.func.value, names, file)
        return _path_of(node.args[0], names, file) if len(node.args) == 1 else None
    if isinstance(node, ast.Attribute) and node.attr == "parent":
        below = _path_of(node.value, names, file)
        return below and below.parent
    if isinstance(node, ast.Subscript) and isinstance(node.value, ast.Attribute) and node.value.attr == "parents":
        below = _path_of(node.value.value, names, file)
        return below and below.parents[ast.literal_eval(node.slice)]
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Div) and isinstance(node.right, ast.Constant):
        above = _path_of(node.left, names, file)
        return above and above / str(node.right.value)
    return None


def _walks_of_the_backend(source: str, file: Path) -> List[int]:
    """Lines that walk ``backend/``, or a directory above it, for Python files.

    Read are ``rglob``, ``glob("**...")``, ``walk`` and ``os.walk`` on a path
    written out from ``__file__`` or on ``BACKEND`` of this module's helper. A
    path handed to a function as a parameter is not followed.
    """
    tree = ast.parse(source)
    names: Dict[str, Union[ast.AST, Path]] = {
        target.id: node.value
        for node in ast.walk(tree) if isinstance(node, ast.Assign)
        for target in node.targets if isinstance(target, ast.Name)
    }
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and node.module == "tests.backend_sources":
            names.update({alias.asname or alias.name: BACKEND for alias in node.names if alias.name == "BACKEND"})
    lines = []
    for node in ast.walk(tree):
        if not (isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)):
            continue
        owner, method = node.func.value, node.func.attr
        pattern = ast.unparse(node.args[0]) if node.args else ""
        if method == "rglob" or (method == "glob" and "**" in pattern):
            if not pattern.strip("'\"").endswith((".py", "*")):
                continue  # other files: documentation, JSON
            root = _path_of(owner, names, file)
        elif method == "walk" and isinstance(owner, ast.Name) and owner.id == "os" and node.args:
            root = _path_of(node.args[0], names, file)
        elif method == "walk":
            root = _path_of(owner, names, file)
        else:
            continue
        if root is not None and (root == BACKEND or root in BACKEND.parents):
            lines.append(node.lineno)
    return lines


def test_no_test_walks_the_backend_itself():
    found = {
        name: lines
        for name, source in backend_sources(backend=TESTS)
        if ("__file__" in source or "backend_sources" in source)  # nothing else names the backend's directory
        and (lines := _walks_of_the_backend(source, TESTS / name))
    }
    assert found == {}


@pytest.mark.parametrize("source, caught", [
    ("BACKEND = Path(__file__).resolve().parents[1]\nBACKEND.rglob('*.py')", True),
    ("root = pathlib.Path(__file__).resolve().parent.parent\nsorted(root.rglob('*.py'))", True),
    ("def test():\n    root = Path(__file__).parents[1]\n    list(root.glob('**/*.py'))", True),
    ("ROOT = Path(__file__).resolve().parents[2]\n(ROOT / 'backend').rglob('*.py')", True),
    ("ROOT = Path(__file__).resolve().parents[2]\nROOT.rglob('*.py')", True),
    ("os.walk(Path(__file__).parents[1])", True),
    ("Path(__file__).parents[1].walk()", True),
    ("from tests.backend_sources import BACKEND\nBACKEND.rglob('*.py')", True),
    ("from tests.backend_sources import BACKEND as B\nB.rglob('*.py')", True),
    ("BACKEND = Path(__file__).resolve().parents[1]\n(BACKEND / 'routers').rglob('*.py')", False),
    ("BACKEND = Path(__file__).resolve().parents[1]\nBACKEND.glob('*.py')", False),
    ("Path(__file__).parent.rglob('*.py')", False),
    ("ROOT = Path(__file__).resolve().parents[2]\n(ROOT / 'docs-site').rglob('*.md')", False),
    ("def scan(root):\n    root.rglob('*.py')", False),
])
def test_the_scan_knows_a_walk_of_the_backend(source, caught):
    assert bool(_walks_of_the_backend(source, TESTS / "test_x.py")) is caught
