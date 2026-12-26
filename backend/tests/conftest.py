"""Shared fixtures for the backend tests."""

import pytest

import candidate_state
import commit_confirm_state
import config_revisions
import config_state
import device_keys
import session_vyos_service
import vyos_service
from pyvyos.core.device import VyDevice
from utils import api_cert
from pyvyos.core.rest_client import ApiResponse
from tests.database_tests import skip_reason_names_database, unmarked_database_skip, uses_database


def pytest_configure(config):
    config.addinivalue_line(
        "markers",
        "db: set on every test of a module that reads DATABASE_URL. Those tests share one database, "
        "so they run one at a time (-m db); the rest can run on parallel workers (-m 'not db').",
    )


def pytest_collection_modifyitems(items):
    for item in items:
        reasons = [mark.kwargs.get("reason", "") for mark in item.iter_markers("skipif")]
        if uses_database(item.path) or skip_reason_names_database(reasons):
            item.add_marker(pytest.mark.db)


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item, call):
    """A database test the `db` mark missed fails instead of skipping.

    It would skip in the parallel half (no DATABASE_URL) and be left out of
    `-m db`, so nothing would ever run it.
    """
    outcome = yield
    report = outcome.get_result()
    marked = item.get_closest_marker("db") is not None
    if unmarked_database_skip(marked, report.skipped, str(report.longrepr)):
        report.outcome = "failed"
        report.longrepr = (
            f"{item.nodeid} skips without DATABASE_URL but is not marked `db`: read the variable in the "
            "test module or a conftest.py, or name it in the skipif reason (tests/database_tests.py)."
        )


def _reset_router_state() -> None:
    with device_keys._lock:
        device_keys._candidate_by_instance.clear()
        device_keys._key_by_instance.clear()
        device_keys._org_by_instance.clear()
        device_keys._write_locks.clear()
        device_keys._writes.clear()
        device_keys._dropped.clear()
        device_keys._changed_at.clear()
        device_keys._changes = 0
    session_vyos_service._session_device_registry.clear()
    session_vyos_service._retiring.clear()
    session_vyos_service._differing.clear()
    with commit_confirm_state._lock:
        commit_confirm_state._sessions.clear()
        commit_confirm_state._known_actions.clear()
    commit_confirm_state.detach_store()
    candidate_state.reset()
    api_cert.reset()
    config_revisions.reset()
    with config_state._lock:
        config_state._saved_config_snapshots.clear()
        config_state._managed_config_snapshots.clear()
        config_state._boot_only_paths.clear()


@pytest.fixture(autouse=True)
def _fresh_router_state():
    """Router state is process-global (device_keys, commit_confirm_state, config_state).

    Many tests build services on the same fake host, which would make them
    one router; every test starts and ends with no rows noted, no pending
    commit-confirm, no snapshots and no database store attached.
    """
    _reset_router_state()
    # A test that builds a session service in its own thread would leave the
    # staging mark set for every later test.
    token = candidate_state.staging_feature.set(None)
    read, base = config_revisions._read.set(None), config_revisions.base.set(None)
    yield
    config_revisions._read.reset(read)
    config_revisions.base.reset(base)
    candidate_state.staging_feature.reset(token)
    _reset_router_state()


@pytest.fixture(autouse=True)
def _no_wait_after_a_rejected_configure(monkeypatch):
    """A fake router needs no time to settle after a rejected configure request.

    The real wait (vyos_service.SETTLE_AFTER_REJECTED_SECONDS) would slow every
    test that commits after a rejected commit; the pacing tests set their own.
    """
    monkeypatch.setattr(vyos_service, "SETTLE_AFTER_REJECTED_SECONDS", 0)
    with vyos_service._rejected_lock:
        vyos_service._rejected_at.clear()


@pytest.fixture(autouse=True)
def _no_router_to_show(monkeypatch):
    """No test reaches a router through ``show`` unless it gives its service one.

    Reads behind a commit (the boot file, for one) go through
    ``service.device.show``. A test that builds a real service and stubs only
    what it is about would otherwise send its fake key to its fake host.
    """
    def show(self, path=None):
        return ApiResponse(status=503, request={}, result=None, error="no router in this test")

    monkeypatch.setattr(VyDevice, "show", show)
