"""Which test modules use the shared database.

A test that needs Postgres reads DATABASE_URL to know whether to skip, in its
own module or in a conftest.py above it. conftest.py marks every test of such a
module `db`.
"""

import functools
import re
from pathlib import Path

TESTS = Path(__file__).resolve().parent
READS_DATABASE_URL = re.compile(r"""(environ\.get\(|environ\[|getenv\()["']DATABASE_URL["']""")


@functools.cache
def _reads_database_url(source: Path) -> bool:
    return source.is_file() and bool(READS_DATABASE_URL.search(source.read_text()))


@functools.cache
def uses_database(module: Path) -> bool:
    """Whether a test module, or a conftest.py above it, reads DATABASE_URL."""
    module = module.resolve()
    above = [folder / "conftest.py" for folder in module.parents if folder.is_relative_to(TESTS)]
    return any(_reads_database_url(source) for source in (module, *above))
