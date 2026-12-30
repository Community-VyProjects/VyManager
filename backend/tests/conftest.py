"""Shared fixtures for the backend tests."""

import socket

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
from tests.database_tests import fail_unmarked_database_skip, skip_reason_names_database, uses_database


def pytest_configure(config):
    config.addinivalue_line(
        "markers",
        "db: the test uses the shared database (tests/database_tests.py has the rules). Those tests "
        "run one at a time (-m db); the rest can run on parallel workers (-m 'not db').",
    )


def pytest_collection_modifyitems(items):
    for item in items:
        reasons = [mark.kwargs.get("reason", "") for mark in item.iter_markers("skipif")]
        if uses_database(item.path) or skip_reason_names_database(reasons):
            item.add_marker(pytest.mark.db)


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item, call):
    outcome = yield
    fail_unmarked_database_skip(item, outcome.get_result())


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


@pytest.fixture(autouse=True)
def _no_name_lookup(request, monkeypatch):
    """No test asks a name server; a host name does not resolve unless the test stubs an answer.

    An asyncssh test server looks up this machine's own name (its GSS default),
    so a slow or missing resolver would delay the suite. getaddrinfo stays real
    for addresses, localhost and address parses (AI_NUMERICHOST), which need no
    name server; gethostbyaddr is always refused, and getfqdn then returns the
    name it was given. Database tests are left alone: DATABASE_URL
    may name its host.
    """
    if request.node.get_closest_marker("db"):
        return
    real = socket.getaddrinfo

    def getaddrinfo(host, port, family=0, type=0, proto=0, flags=0):
        if host not in (None, "", b"", "localhost", b"localhost") and not flags & socket.AI_NUMERICHOST:
            try:
                real(host, port, family, type, proto, flags | socket.AI_NUMERICHOST)
            except socket.gaierror:
                raise socket.gaierror(socket.EAI_NONAME, "no name lookup in this test") from None
        return real(host, port, family, type, proto, flags)

    def gethostbyaddr(host):
        raise socket.herror(1, "no name lookup in this test")

    monkeypatch.setattr(socket, "getaddrinfo", getaddrinfo)
    monkeypatch.setattr(socket, "gethostbyaddr", gethostbyaddr)
