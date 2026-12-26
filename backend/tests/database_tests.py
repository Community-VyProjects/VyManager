"""Which tests use the shared database.

A test that needs Postgres skips when DATABASE_URL is unset. conftest.py marks
such tests `db`: every test of a module that reads the variable (itself, in a
`tests.` module it imports, or in a conftest.py above it), and every test whose
skipif reason names it. A test that skips for want of the
variable without that mark would run in neither half of the PR check, so
conftest.py turns that skip into a failure.
"""

import functools
import re
from pathlib import Path

TESTS = Path(__file__).resolve().parent
VARIABLE = "DATABASE_URL"
READS_DATABASE_URL = re.compile(r"""(environ\.get\(|environ\[|getenv\()\s*["']DATABASE_URL["']|["']DATABASE_URL["']\s+(not\s+)?in\s""")


IMPORTS_TEST_MODULE = re.compile(r"^\s*(?:from\s+tests\.([\w.]+)\s+import|import\s+tests\.([\w.]+))", re.MULTILINE)


@functools.cache
def _reads_database_url(source: Path) -> bool:
    """Whether a file reads DATABASE_URL, itself or in a `tests.` module it imports."""
    if not source.is_file():
        return False
    text = source.read_text()
    if READS_DATABASE_URL.search(text):
        return True
    imported = {first or second for first, second in IMPORTS_TEST_MODULE.findall(text)}
    return any(_reads_database_url(TESTS.joinpath(*name.split(".")).with_suffix(".py")) for name in imported)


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
