"""Tests that share the database are marked `db`, so they never run on parallel workers.

The PR check runs `-m "not db"` on every core and `-m db` one at a time
(.github/workflows/backend-tests.yml). The rules for the mark are in
tests/database_tests.py.
"""

from pathlib import Path
from types import SimpleNamespace

import pytest

from tests import database_tests
from tests.database_tests import (
    READS_DATABASE_URL,
    TESTS,
    VARIABLE,
    fail_unmarked_database_skip,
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


def test_a_module_that_imports_one_uses_the_database_too():
    # `from tests.test_candidate_state import as_actor`: that module reads the variable.
    assert uses_database(TESTS / "test_config_revisions.py")
    # `from tests import test_staged_save as staged_save`, which imports test_candidate_state.
    assert uses_database(TESTS / "test_appliance_access.py")
    assert not uses_database(TESTS / "test_nat_builder_paths.py")


def _write(folder: Path, name: str, text: str) -> Path:
    path = folder / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    return path


def test_every_form_of_import_is_followed(tmp_path, monkeypatch):
    monkeypatch.setattr(database_tests, "TESTS", tmp_path)
    _write(tmp_path, "reader.py", f'import os\nURL = os.environ.get("{VARIABLE}")\n')
    _write(tmp_path, "pkg/__init__.py", "")
    _write(tmp_path, "pkg/deep.py", "from tests import reader\n")
    _write(tmp_path, "pkg/beside.py", "import deep\n")
    _write(tmp_path, "plain.py", "import os\nfrom tests import nothing_here\n")
    forms = {
        "from_module": "from tests.reader import URL\n",
        "from_package": "from tests import reader as r\n",
        "import_dotted": "import tests.reader\n",
        "submodule_of_package": "from tests.pkg import deep\n",
        "relative": "from . import reader\n",
        "relative_module": "from .reader import URL\n",
        "inside_a_function": "def f():\n    from tests import reader\n",
        "bare": "from reader import URL\n",
        "bare_import": "import reader\n",
        # pkg/beside.py imports the file next to it by its bare name.
        "bare_in_a_subfolder": "from tests.pkg import beside\n",
    }
    for name, text in forms.items():
        assert database_tests._reads_database_url(_write(tmp_path, f"test_{name}.py", text)), name
    assert not database_tests._reads_database_url(_write(tmp_path, "test_none.py", "from tests import plain\nimport json\n"))


def test_modules_that_import_each_other_do_not_loop(tmp_path, monkeypatch):
    monkeypatch.setattr(database_tests, "TESTS", tmp_path)
    first = _write(tmp_path, "test_first.py", "from tests import test_second\n")
    _write(tmp_path, "test_second.py", "from tests import test_first\n")
    assert not database_tests._reads_database_url(first)


def test_only_a_module_the_scan_reaches_reads_the_variable():
    """A helper pulled in some other way would hide a database test from the mark."""
    readers = [
        str(path.relative_to(TESTS))
        for path in sorted(TESTS.rglob("*.py"))
        if READS_DATABASE_URL.search(path.read_text())
        and not (path.name.startswith("test_") or path.name == "conftest.py")
    ]
    assert readers == []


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


def _skip_report(item):
    call = pytest.CallInfo.from_call(lambda: pytest.skip(f"needs {VARIABLE}"), when="setup")
    return pytest.TestReport.from_item_and_call(item, call)


def test_the_report_of_an_unmarked_database_skip_becomes_a_failure(request):
    """Through a real skip report, so a change to its text format is noticed."""
    report = _skip_report(request.node)
    assert report.skipped
    fail_unmarked_database_skip(request.node, report)
    assert report.failed and "is not marked `db`" in report.longrepr

    marked = SimpleNamespace(nodeid="x", get_closest_marker=lambda name: object())
    report = _skip_report(request.node)
    fail_unmarked_database_skip(marked, report)
    assert report.skipped


def test_conftest_runs_that_check_on_every_report(request):
    hooks = request.config.pluginmanager.hook.pytest_runtest_makereport.get_hookimpls()
    ours = [impl for impl in hooks if impl.function.__module__.split(".")[-1] == "conftest" and impl.hookwrapper]
    assert len(ours) == 1
    assert "fail_unmarked_database_skip" in ours[0].function.__code__.co_names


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
