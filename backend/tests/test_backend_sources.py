"""``backend_sources`` reads the project's own files, and every scan of the whole backend reads them from there."""

import ast
from pathlib import Path
from typing import Dict, Iterator, List, Optional, Union

import pytest

from tests.backend_sources import BACKEND, backend_sources, backend_trees, parsed

TESTS = BACKEND / "tests"
Names = Dict[str, Union[ast.AST, Path]]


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


def _path_of(node: Union[ast.AST, Path, None], names: Names, file: Path) -> Optional[Path]:
    """The path an expression built from ``__file__`` stands for; ``None`` when it is not such an expression."""
    if isinstance(node, Path):
        return node
    if isinstance(node, ast.Name):
        if node.id == "__file__":
            return file
        others = {name: value for name, value in names.items() if name != node.id}
        return _path_of(names.get(node.id), others, file)
    if isinstance(node, ast.Call):
        called = getattr(node.func, "attr", getattr(node.func, "id", None))
        if isinstance(node.func, ast.Attribute) and called in ("resolve", "absolute"):
            return _path_of(node.func.value, names, file)
        if called not in ("Path", "str", "abspath", "realpath", "dirname") or len(node.args) != 1:
            return None
        path = _path_of(node.args[0], names, file)
        return path and (path.parent if called == "dirname" else path)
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


def _own_nodes(scope: ast.AST) -> Iterator[ast.AST]:
    """The nodes of a module or function; a function inside it is given, but not what is in that one."""
    todo = list(ast.iter_child_nodes(scope))
    while todo:
        node = todo.pop()
        yield node
        if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            todo.extend(ast.iter_child_nodes(node))


def _walked(node: ast.AST) -> Optional[ast.AST]:
    """The directory a call walks for Python files; ``None`` when the node is no such call."""
    if not (isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)):
        return None
    owner, method = node.func.value, node.func.attr
    if method == "walk":
        return node.args[0] if isinstance(owner, ast.Name) and owner.id == "os" and node.args else owner
    pattern = ast.unparse(node.args[0]).strip("'\"") if node.args else ""
    if (method == "rglob" or (method == "glob" and "**" in pattern)) and pattern.endswith((".py", "*")):
        return owner
    return None


def _walks_of_the_backend(source: str, file: Path) -> List[int]:
    """Lines that walk ``backend/``, or a directory above it, for Python files.

    Read are ``rglob``, ``glob("**...")``, ``walk`` and ``os.walk`` on a path
    written out from ``__file__`` or on a ``BACKEND`` imported from another test
    module. A path handed to a function as a parameter is not followed, and of a name
    set twice in one function only the last value is read.
    """
    lines = []

    def visit(scope: ast.AST, outer: Names) -> None:
        nodes = list(_own_nodes(scope))
        names = dict(outer)
        if isinstance(scope, (ast.FunctionDef, ast.AsyncFunctionDef)):
            for parameter in (*scope.args.posonlyargs, *scope.args.args, *scope.args.kwonlyargs):
                names.pop(parameter.arg, None)
        for node in sorted(nodes, key=lambda node: getattr(node, "lineno", 0)):
            if isinstance(node, ast.Assign):
                names.update({target.id: node.value for target in node.targets if isinstance(target, ast.Name)})
            elif isinstance(node, ast.ImportFrom) and (node.module or "").startswith("tests."):
                names.update({alias.asname or alias.name: BACKEND for alias in node.names if alias.name == "BACKEND"})
        for node in nodes:
            root = _path_of(_walked(node), names, file)
            if root is not None and (root == BACKEND or root in BACKEND.parents):
                lines.append(getattr(node, "lineno"))
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                visit(node, names)

    visit(ast.parse(source), {})
    return sorted(lines)


def test_no_test_walks_the_backend_itself():
    found = {
        name: lines
        for name, source in backend_sources(with_tests=True)
        if name.startswith("tests/")
        and ("__file__" in source or "BACKEND" in source)  # what the scan can follow starts at one of the two
        and (lines := _walks_of_the_backend(source, BACKEND / name))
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
    ("os.walk(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))", True),
    (
        "def test_a():\n    root = Path(__file__).parents[1]\n    root.rglob('*.py')\n"
        "def test_b(tmp_path):\n    root = tmp_path\n    root.rglob('*.py')", True,
    ),
    ("class TestX:\n    def test(self):\n        Path(__file__).parents[1].rglob('*.py')", True),
    ("from tests.backend_sources import BACKEND\nBACKEND.rglob('*.py')", True),
    ("from tests.backend_sources import BACKEND as B\nB.rglob('*.py')", True),
    ("from tests.test_value_checks_shared import BACKEND\nBACKEND.rglob('*.py')", True),
    ("BACKEND = Path(__file__).resolve().parents[1]\n(BACKEND / 'routers').rglob('*.py')", False),
    ("BACKEND = Path(__file__).resolve().parents[1]\nBACKEND.glob('*.py')", False),
    ("Path(__file__).parent.rglob('*.py')", False),
    ("ROOT = Path(__file__).resolve().parents[2]\n(ROOT / 'docs-site').rglob('*.md')", False),
    (
        "def test_a():\n    root = Path(__file__).parents[1] / 'routers'\n    root.rglob('*.py')\n"
        "def test_b():\n    root = Path(__file__).parents[1]\n    root / 'app.py'", False,
    ),
    ("os.walk(os.path.dirname(os.path.abspath(__file__)))", False),
    ("def scan(root):\n    root.rglob('*.py')", False),
    ("root = Path(__file__).parents[1]\ndef scan(root):\n    root.rglob('*.py')", False),
])
def test_the_scan_knows_a_walk_of_the_backend(source, caught):
    assert bool(_walks_of_the_backend(source, TESTS / "test_x.py")) is caught
