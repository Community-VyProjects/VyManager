"""Tests that share the database are marked `db`, so they never run on parallel workers.

The PR check runs `-m "not db"` on every core and `-m db` one at a time
(.github/workflows/backend-tests.yml). The rules for the mark are in
tests/database_tests.py.
"""

from pathlib import Path

import pytest

from tests.database_tests import (
    READS_DATABASE_URL,
    TESTS,
    VARIABLE,
    skip_reason_names_database,
    unmarked_database_skip,
    uses_database,
)

REPO = TESTS.parent.parent


def test_a_module_that_reads_the_database_url_uses_the_database():
    assert uses_database(TESTS / "test_rls.py")
    assert uses_database(TESTS / "test_config_candidate_store.py")
    # Reads it only through the conftest.py of its folder.
    assert uses_database(TESTS / "adversarial/test_canary.py")
    assert not uses_database(Path(__file__))


# Built from the name, so this module does not itself read as a database module.
@pytest.mark.parametrize(
    "line",
    [
        f'os.environ.get("{VARIABLE}")',
        f"os.environ['{VARIABLE}']",
        f'os.getenv("{VARIABLE}")',
        f'os.environ.get(\n    "{VARIABLE}")',
        f'"{VARIABLE}" in os.environ',
        f'"{VARIABLE}" not in os.environ',
    ],
    ids=["environ-get", "environ-item", "getenv", "line-break", "in", "not-in"],
)
def test_every_way_of_reading_the_variable_is_seen(line):
    assert READS_DATABASE_URL.search(line)


def test_setting_the_variable_is_not_reading_it():
    assert not READS_DATABASE_URL.search(f'monkeypatch.setenv("{VARIABLE}", "postgresql://x")')


def test_a_skipif_that_names_the_variable_marks_the_test():
    """A skip marker imported from another module still marks the test."""
    assert skip_reason_names_database(["staged_changes SQL needs DATABASE_URL"])
    assert not skip_reason_names_database(["refused below a VRF on 1.4", ""])
    assert not skip_reason_names_database([])


def test_an_unmarked_skip_for_want_of_the_database_is_a_failure():
    reason = "('conftest.py', 150, 'Skipped: adversarial suite needs DATABASE_URL')"
    assert unmarked_database_skip(False, True, reason)
    assert not unmarked_database_skip(True, True, reason)
    assert not unmarked_database_skip(False, True, "Skipped: refused below a VRF on 1.4")
    assert not unmarked_database_skip(False, False, reason)


def test_every_marked_test_is_one_the_rules_name(request):
    assert request.session.items
    for item in request.session.items:
        reasons = [mark.kwargs.get("reason", "") for mark in item.iter_markers("skipif")]
        wanted = uses_database(item.path) or skip_reason_names_database(reasons)
        assert (item.get_closest_marker("db") is not None) == wanted, item.nodeid


def test_the_pr_check_runs_both_halves():
    workflow = (REPO / ".github/workflows/backend-tests.yml").read_text()
    assert 'env -u DATABASE_URL python -m pytest tests -q -m "not db" -n auto --dist worksteal' in workflow
    assert "run: python -m pytest tests -q -m db\n" in workflow
