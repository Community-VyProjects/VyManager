"""Which tests use the shared database.

A test that needs Postgres skips when DATABASE_URL is unset. conftest.py marks
such tests `db`: every test of a module that reads the variable (itself or in a
conftest.py above it), and every test whose skipif reason names it, which covers
a skip marker imported from another module. A test that skips for want of the
variable without that mark would run in neither half of the PR check, so
conftest.py turns that skip into a failure.
"""

import functools
import re
from pathlib import Path

TESTS = Path(__file__).resolve().parent
VARIABLE = "DATABASE_URL"
READS_DATABASE_URL = re.compile(r"""(environ\.get\(|environ\[|getenv\()\s*["']DATABASE_URL["']|["']DATABASE_URL["']\s+(not\s+)?in\s""")


@functools.cache
def _reads_database_url(source: Path) -> bool:
    return source.is_file() and bool(READS_DATABASE_URL.search(source.read_text()))


@functools.cache
def uses_database(module: Path) -> bool:
    """Whether a test module, or a conftest.py above it, reads DATABASE_URL."""
    module = module.resolve()
    above = [folder / "conftest.py" for folder in module.parents if folder.is_relative_to(TESTS)]
    return any(_reads_database_url(source) for source in (module, *above))


def skip_reason_names_database(reasons) -> bool:
    """Whether one of the skip reasons says the test waits for DATABASE_URL."""
    return any(VARIABLE in str(reason) for reason in reasons)


def unmarked_database_skip(marked: bool, skipped: bool, reason: str) -> bool:
    """A test with no `db` mark that skipped because DATABASE_URL is unset."""
    return skipped and not marked and VARIABLE in reason
