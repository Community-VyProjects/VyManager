"""Tests that share the database are marked `db`, so they never run on parallel workers.

The PR check runs `-m "not db"` on every core and `-m db` one at a time
(.github/workflows/backend-tests.yml). conftest.py sets the mark on every test
of a module that reads DATABASE_URL, itself or through a conftest.py above it.
"""

from pathlib import Path

from tests.database_tests import READS_DATABASE_URL, TESTS, uses_database

REPO = TESTS.parent.parent


def test_a_module_that_reads_the_database_url_uses_the_database():
    assert uses_database(TESTS / "test_rls.py")
    assert uses_database(TESTS / "test_config_candidate_store.py")
    # Reads it only through the conftest.py of its folder.
    assert uses_database(TESTS / "adversarial/test_canary.py")
    assert not uses_database(Path(__file__))


def test_every_test_of_such_a_module_is_marked_and_no_other(request):
    assert request.session.items
    for item in request.session.items:
        assert (item.get_closest_marker("db") is not None) == uses_database(item.path), item.nodeid


def test_only_a_test_module_or_a_conftest_reads_the_database_url():
    """A helper module that read it would hide a database test from the mark."""
    readers = [
        str(path.relative_to(TESTS))
        for path in sorted(TESTS.rglob("*.py"))
        if READS_DATABASE_URL.search(path.read_text()) and not (path.name.startswith("test_") or path.name == "conftest.py")
    ]
    assert readers == []


def test_the_pr_check_runs_both_halves():
    workflow = (REPO / ".github/workflows/backend-tests.yml").read_text()
    assert 'env -u DATABASE_URL python -m pytest tests -q -m "not db" -n auto --dist worksteal' in workflow
    assert "run: python -m pytest tests -q -m db\n" in workflow
