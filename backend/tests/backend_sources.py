"""The backend's own Python files, for the tests that scan the source.

A test that reads the whole backend takes its files from here. A walk of its
own also reads what lies beside the source on a developer's machine: a
virtual environment, installed packages, build output.
"""

import ast
import os
from pathlib import Path
from typing import Iterator, Tuple

BACKEND = Path(__file__).resolve().parents[1]

# Never the project's, at any depth. Directories starting with a dot are left out as well.
_NEVER_OURS = {"__pycache__", "node_modules", "site-packages", "venv"}
# Directly under backend/: what .gitignore lists there. The first four are a virtual environment made in backend/ itself.
_NOT_OURS_AT_THE_TOP = {
    "bin", "lib", "lib64", "include",
    "build", "develop-eggs", "dist", "downloads", "eggs", "htmlcov", "parts", "sdist", "var", "wheels",
}


def _is_ours(directory: Path, backend: Path) -> bool:
    name = directory.name
    if name.startswith(".") or name in _NEVER_OURS or (directory / "pyvenv.cfg").exists():
        return False
    return directory.parent != backend or name not in _NOT_OURS_AT_THE_TOP


def backend_sources(*, with_tests: bool = False, backend: Path = BACKEND) -> Iterator[Tuple[str, str]]:
    """``(path below backend/, source)`` of every Python file of the backend, in a fixed order."""
    for folder, directories, files in os.walk(backend):
        here = Path(folder)
        directories[:] = sorted(
            name for name in directories
            if _is_ours(here / name, backend) and (with_tests or here != backend or name != "tests")
        )
        for name in sorted(files):
            if name.endswith(".py"):
                path = here / name
                yield path.relative_to(backend).as_posix(), path.read_text(encoding="utf-8")


def parsed(source: str) -> ast.Module:
    """The tree of a module, with every name of a ``from ... import x as y`` read as ``x``.

    After ``from device_keys import write_lock as lock`` a ``lock(...)`` in the
    tree is a call of ``write_lock``, so a scan that looks for the name finds it.
    The whole module is read that way: a local variable that happens to be
    called ``lock`` is renamed too. ``import device_keys as keys`` is left as it
    is: ``keys.write_lock`` still ends in the name.
    """
    tree = ast.parse(source)
    own_name = {
        alias.asname: alias.name
        for node in ast.walk(tree) if isinstance(node, ast.ImportFrom)
        for alias in node.names if alias.asname
    }
    for node in ast.walk(tree):
        if isinstance(node, ast.Name):
            node.id = own_name.get(node.id, node.id)
    return tree


def backend_trees(*, backend: Path = BACKEND) -> Iterator[Tuple[str, ast.Module]]:
    """``(path below backend/, tree)`` of every module outside the tests; see :func:`parsed`."""
    for name, source in backend_sources(backend=backend):
        yield name, parsed(source)
