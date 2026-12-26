"""Which tests use the shared database.

A test that needs Postgres skips when DATABASE_URL is unset. conftest.py marks
such tests `db`: every test of a module that reads the variable (itself, in a
module under tests/ it imports in any form of import, or in a conftest.py above
it), and every test whose skipif reason names it. A test that skips for want of
the variable without that mark would run in neither half of the PR check, so
conftest.py turns that skip into a failure.
"""

import ast
import functools
import re
from pathlib import Path

TESTS = Path(__file__).resolve().parent
VARIABLE = "DATABASE_URL"
READS_DATABASE_URL = re.compile(r"""(environ\.get\(|environ\[|getenv\()\s*["']DATABASE_URL["']|["']DATABASE_URL["']\s+(not\s+)?in\s""")


def _module_file(package: Path, dotted: str) -> list[Path]:
    """The file of `dotted` below a folder: a module, or a package's __init__."""
    target = package.joinpath(*dotted.split(".")) if dotted else package
    return [target.with_suffix(".py"), target / "__init__.py"]


def imported_test_files(source: Path) -> set[Path]:
    """Files under tests/ that a module imports, in every form of import.

    `import tests.a`, `from tests.a import x`, `from tests import a`,
    `from tests.pkg import a`, the relative forms, and the bare form pytest
    allows for a file in the same folder or in tests/ (`from helper import x`).
    Each imported name may be a module, so it is looked up as one.
    """
    found: set[Path] = set()

    def look_up(package: Path, module: str, names=()) -> None:
        found.update(_module_file(package, module))
        for name in names:
            found.update(_module_file(package, f"{module}.{name}" if module else name))

    def absolute(module: str, names=()) -> None:
        if module == "tests" or module.startswith("tests."):
            look_up(TESTS, module.partition(".")[2], names)
        else:
            for folder in (source.parent, TESTS):
                look_up(folder, module, names)

    for node in ast.walk(ast.parse(source.read_text())):
        if isinstance(node, ast.Import):
            for alias in node.names:
                absolute(alias.name)
        elif isinstance(node, ast.ImportFrom):
            names = [alias.name for alias in node.names]
            if node.level:
                look_up(source.parents[node.level - 1], node.module or "", names)
            else:
                absolute(node.module or "", names)
    return {path for path in found if path.is_file() and path.is_relative_to(TESTS)}


@functools.cache
def _reads_database_url(source: Path) -> bool:
    """Whether a file reads DATABASE_URL, itself or in a tests module it imports, however deep."""
    seen: set[Path] = set()
    waiting = [source]
    while waiting:
        current = waiting.pop()
        if current in seen or not current.is_file():
            continue
        seen.add(current)
        if READS_DATABASE_URL.search(current.read_text()):
            return True
        waiting.extend(imported_test_files(current))
    return False


@functools.cache
def uses_database(module: Path) -> bool:
    """Whether a test module, a module it imports, or a conftest.py above it, reads DATABASE_URL."""
    module = module.resolve()
    above = [folder / "conftest.py" for folder in module.parents if folder.is_relative_to(TESTS)]
    return any(_reads_database_url(source) for source in (module, *above))


def skip_reason_names_database(reasons) -> bool:
    """Whether one of the skip reasons says the test waits for DATABASE_URL."""
    return any(VARIABLE in str(reason) for reason in reasons)


def unmarked_database_skip(marked: bool, skipped: bool, reason: str) -> bool:
    """A test with no `db` mark that skipped because DATABASE_URL is unset."""
    return skipped and not marked and VARIABLE in reason


def fail_unmarked_database_skip(item, report) -> None:
    """Turn the report of a database test the `db` mark missed into a failure.

    It would skip in the parallel half (no DATABASE_URL) and be left out of
    `-m db`, so nothing would ever run it.
    """
    marked = item.get_closest_marker("db") is not None
    if unmarked_database_skip(marked, report.skipped, str(report.longrepr)):
        report.outcome = "failed"
        report.longrepr = (
            f"{item.nodeid} skips without DATABASE_URL but is not marked `db`: read the variable in the "
            "test module or a conftest.py, or name it in the skipif reason (tests/database_tests.py)."
        )
