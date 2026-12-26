"""The instance a request acts on is decided once (``middleware.session.active_instance``).

A browser session acts on the instance it is connected to; an API token client on the one it
names in X-VyOS-Instance-Id. Code that asked ``active_sessions`` by user id instead answered
for the browser's instance: another one, or none, for a token client.
"""

import ast
import asyncio
import re
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

import fastapi_permissions
from middleware import session as session_middleware
from middleware.session import SessionMiddleware, active_instance, still_acts_on, uses_api_token
from rbac_permissions import FeatureGroup, PermissionLevel
from routers import events, user_management
from routers.console import console
from routers.monitoring import monitoring

BACKEND = Path(__file__).resolve().parent.parent
SESSION_ROWS = re.compile(r"\b(?:FROM|JOIN|INTO|UPDATE)\s+active_sessions\b")

# Every module that reads or writes ``active_sessions``, and why it may.
MAY_READ_SESSION_ROWS = {
    "middleware/session.py": "decides the instance of a request, and whether a stream still holds it",
    "routers/session/session.py": "connects and disconnects: it writes the rows",
    "app.py": "removes the rows of sessions that timed out",
    "routers/console/console.py": "WebSocket sign-in: the middleware does not run for a WebSocket, and a token cannot open one",
    "routers/monitoring/monitoring.py": "WebSocket sign-in, as the console",
    "routers/events.py": "the poller, which has no request: which instances have a browser session at all",
}
# Inside those modules, the request handlers that may: all of the two that own the rows.
OWNERS = {"middleware/session.py", "routers/session/session.py"}


def _sources():
    for path in sorted(BACKEND.rglob("*.py")):
        relative = path.relative_to(BACKEND).as_posix()
        if relative.startswith(("tests/", "venv/", ".venv/", "lib/", "bin/")) or "/tests/" in relative:
            continue
        yield relative, ast.parse(path.read_text())


def _reads_session_rows(node) -> bool:
    return any(
        isinstance(inner, ast.Constant) and isinstance(inner.value, str) and SESSION_ROWS.search(inner.value)
        for inner in ast.walk(node)
    )


def _takes_a_request(function) -> bool:
    arguments = function.args
    return any(arg.arg == "request" for arg in [*arguments.posonlyargs, *arguments.args, *arguments.kwonlyargs])


def test_only_the_listed_modules_touch_the_session_rows():
    found = {relative for relative, tree in _sources() if _reads_session_rows(tree)}
    assert found == set(MAY_READ_SESSION_ROWS)


def test_no_request_handler_looks_its_instance_up_in_the_session_rows():
    """A function that has the request has its instance: ``active_instance(request)``."""
    offenders = []
    seen = set()
    for relative, tree in _sources():
        if relative in OWNERS:
            continue
        for node in ast.walk(tree):
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and _takes_a_request(node):
                seen.add(f"{relative}:{node.name}")
                if _reads_session_rows(node):
                    offenders.append(f"{relative}:{node.name}")
    # The scan reaches the handlers that once did.
    assert {
        "routers/user_management.py:get_my_permissions",
        "routers/console/console.py:get_console_status",
        "routers/monitoring/monitoring.py:get_monitoring_status",
        "routers/events.py:banner_events",
        "routers/show.py:dashboard_session_closed",
    } <= seen
    assert offenders == []


def test_the_levels_of_a_request_are_read_in_one_place():
    """``instance_permissions`` is the only caller of the resolver outside its own module."""
    callers = []
    for relative, tree in _sources():
        if relative == "rbac_permissions.py":
            continue
        for node in ast.walk(tree):
            if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            for inner in ast.walk(node):
                if isinstance(inner, ast.Call) and getattr(inner.func, "id", getattr(inner.func, "attr", None)) == "get_user_permissions":
                    callers.append(f"{relative}:{node.name}")
    assert callers == ["fastapi_permissions.py:instance_permissions"]
    source = (BACKEND / "fastapi_permissions.py").read_text()
    assert 'getattr(request.state, "instance"' not in source


# ---------------------------------------------------------------------------
# Requests
# ---------------------------------------------------------------------------

def _request(*, instance="inst-named", token=False, org="org-b", **state):
    values = {
        "user": {"id": "user-1"}, "user_id": "user-1",
        "instance": {"id": instance} if instance else None,
        "org": {"id": org, "name": "Org"} if org else None,
    }
    if token:
        values["auth_method"] = "api_token"
    values.update(state)
    return SimpleNamespace(state=SimpleNamespace(**values), headers={})


class _Conn:
    """Answers by the table a query reads, and keeps every query."""

    def __init__(self, **answers):
        self.answers = answers
        self.queries = []

    def _answer(self, query, args):
        self.queries.append((" ".join(query.split()), args))
        for table, answer in self.answers.items():
            if f" {table} " in f" {' '.join(query.split())} ":
                return answer(*args) if callable(answer) else answer
        raise AssertionError(f"unexpected query: {query}")

    async def fetchrow(self, query, *args):
        return self._answer(query, args)

    async def fetchval(self, query, *args):
        return self._answer(query, args)

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False


def test_the_instance_of_a_request_is_what_the_middleware_set():
    assert active_instance(_request()) == {"id": "inst-named"}
    assert active_instance(_request(instance=None)) is None
    assert active_instance(SimpleNamespace(state=SimpleNamespace())) is None
    assert uses_api_token(_request(token=True)) is True
    assert uses_api_token(_request()) is False


LEVELS = {FeatureGroup.FIREWALL: PermissionLevel.READ, FeatureGroup.NAT: PermissionLevel.WRITE}


@pytest.fixture
def resolver(monkeypatch):
    asked = []

    async def levels(conn, user_id, instance_id, org_id=None):
        asked.append((user_id, instance_id, org_id))
        return LEVELS

    monkeypatch.setattr(fastapi_permissions, "get_user_permissions", levels)
    monkeypatch.setattr(fastapi_permissions, "request_scoped_conn", lambda request: _Conn())
    return asked


@pytest.mark.parametrize("token", [False, True], ids=["browser", "token"])
def test_both_permission_lists_answer_for_the_instance_the_checks_go_by(resolver, token):
    request = _request(token=token)
    mine = asyncio.run(user_management.get_my_permissions(request, _Conn()))
    listed = asyncio.run(fastapi_permissions.get_user_feature_permissions(request))
    asyncio.run(fastapi_permissions.require_any_read_permission(request))
    assert (mine.has_active_session, mine.instance_id) == (True, "inst-named")
    assert mine.permissions == listed == {"FIREWALL": "READ", "NAT": "WRITE"}
    assert resolver == [("user-1", "inst-named", "org-b")] * 3


@pytest.fixture(autouse=True)
def nobody_is_a_site_administrator(monkeypatch):
    async def no(conn, user_id):
        return False

    monkeypatch.setattr(fastapi_permissions, "is_super_admin", no)


def test_my_permissions_without_an_instance_says_so_and_reads_nothing(resolver):
    mine = asyncio.run(user_management.get_my_permissions(_request(instance=None, token=True), _Conn()))
    assert (mine.has_active_session, mine.instance_id, mine.permissions) == (False, None, {})
    assert resolver == []


@pytest.mark.parametrize("module, handler, columns", [
    (console, "get_console_status", {"sshKeyConfigured": True, "sshPort": 2222, "sshUsername": "vyos"}),
    (monitoring, "get_monitoring_status", {"sshKeyConfigured": True}),
])
def test_a_status_read_is_of_the_instance_its_permission_was_checked_on(monkeypatch, module, handler, columns):
    checked = []

    async def allow(request, feature):
        checked.append(active_instance(request)["id"])

    conn = _Conn(instances=lambda instance_id: columns if instance_id == "inst-named" else None)
    monkeypatch.setattr(module, "require_read_permission", allow)
    monkeypatch.setattr(module, "request_scoped_conn", lambda request: conn)
    answer = asyncio.run(getattr(module, handler)(_request(token=True)))
    assert answer.configured is True
    assert checked == ["inst-named"]
    assert [args for _, args in conn.queries] == [("inst-named",)]


@pytest.mark.parametrize("module, handler", [(console, "get_console_status"), (monitoring, "get_monitoring_status")])
def test_a_status_read_without_an_instance_is_not_found(monkeypatch, module, handler):
    async def allow(request, feature):
        return None

    conn = _Conn()
    monkeypatch.setattr(module, "require_read_permission", allow)
    monkeypatch.setattr(module, "request_scoped_conn", lambda request: conn)
    with pytest.raises(HTTPException) as refused:
        asyncio.run(getattr(module, handler)(_request(instance=None)))
    assert (refused.value.status_code, refused.value.detail, conn.queries) == (404, "No active instance", [])


# ---------------------------------------------------------------------------
# A stream that outlives its first answer
# ---------------------------------------------------------------------------

def test_a_browser_stream_holds_its_instance_while_the_session_row_does():
    for row, expected in [({"?column?": 1}, True), (None, False)]:
        conn = _Conn(active_sessions=row)
        assert asyncio.run(still_acts_on(conn, _request(), "user-1", "inst-named")) is expected
        assert [args for _, args in conn.queries] == [("user-1", "inst-named")]


GRANTED = {"instance_id": "inst-named", "site_id": "site-1"}


@pytest.mark.parametrize("granted, limits, expected", [
    (GRANTED, {}, True),
    (None, {}, False),
    (GRANTED, {"api_token_allowed_instance_ids": ["inst-other"]}, False),
    (GRANTED, {"api_token_allowed_instance_ids": ["inst-named"]}, True),
    (GRANTED, {"api_token_allowed_site_ids": ["site-1"]}, True),
    (GRANTED, {"api_token_allowed_site_ids": ["site-2"]}, False),
])
def test_a_token_stream_holds_its_instance_while_grant_and_token_reach_it(monkeypatch, granted, limits, expected):
    asked = []

    async def grant(conn, user_id, role, instance_id):
        asked.append((user_id, role, instance_id))
        return granted

    monkeypatch.setattr(session_middleware, "granted_instance", grant)
    conn = _Conn(users="VIEWER")
    assert asyncio.run(still_acts_on(conn, _request(token=True, **limits), "user-1", "inst-named")) is expected
    # The role is read again: the one the request began with may have changed since.
    assert asked == [("user-1", "VIEWER", "inst-named")]
    assert all("active_sessions" not in query for query, _ in conn.queries)


def test_the_middleware_and_the_recheck_find_a_token_instance_the_same_way(monkeypatch):
    async def grant(conn, user_id, role, instance_id):
        return (conn, user_id, role, instance_id)

    monkeypatch.setattr(session_middleware, "granted_instance", grant)
    middleware = SessionMiddleware(app=None)
    assert asyncio.run(middleware._resolve_instance_for_user("conn", "user-1", "ADMIN", "inst")) == ("conn", "user-1", "ADMIN", "inst")


@pytest.mark.parametrize("role, joins_grants", [("ADMIN", False), ("VIEWER", True), (None, True)])
def test_a_token_instance_needs_a_grant_unless_the_user_is_an_administrator(role, joins_grants):
    conn = _Conn(instances=GRANTED)
    assert asyncio.run(session_middleware.granted_instance(conn, "user-1", role, "inst-named")) == GRANTED
    ((query, args),) = conn.queries
    assert ("JOIN user_instance_roles" in query) is joins_grants
    assert args == (("inst-named", "user-1") if joins_grants else ("inst-named",))


def test_the_banner_recheck_of_a_token_stream_goes_on_to_the_permission(monkeypatch):
    checked = []

    async def holds(conn, request, user_id, instance_id):
        return uses_api_token(request)

    async def permission(conn, user_id, instance_id, feature, level, org_id=None):
        checked.append((user_id, instance_id, feature, level, org_id))
        return True

    monkeypatch.setattr(events, "still_acts_on", holds)
    monkeypatch.setattr(events, "check_permission", permission)
    assert asyncio.run(events.configuration_read_allowed(_Conn(), _request(token=True), "user-1", "inst-named")) is True
    assert checked == [("user-1", "inst-named", FeatureGroup.CONFIGURATION, PermissionLevel.READ, "org-b")]
    assert asyncio.run(events.configuration_read_allowed(_Conn(), _request(), "user-1", "inst-named")) is False


def test_the_poller_counts_a_token_stream_as_someone_watching(monkeypatch):
    async def signed_in(conn, instance_ids):
        return ["inst-b"]

    monkeypatch.setattr(events, "_get_instance_ids_with_active_sessions", signed_in)
    monkeypatch.setattr(events, "_token_streams", events.Counter({"inst-c": 1, "inst-x": 2}))
    watched = asyncio.run(events._watched_instance_ids(_Conn(), ["inst-a", "inst-b", "inst-c"]))
    assert watched == ["inst-b", "inst-c"]


@pytest.mark.parametrize("token, counted", [(True, 1), (False, 0)], ids=["token", "browser"])
def test_a_banner_stream_is_counted_for_a_token_client_until_it_closes(monkeypatch, token, counted):
    async def allow(request, feature):
        return None

    async def state(request):
        return {}

    async def revoked(check):
        return True

    async def tick(waiting, timeout=None, return_when=None):
        return set(), set(waiting)

    monkeypatch.setattr(events, "require_read_permission", allow)
    monkeypatch.setattr(events, "_gather_banner_state", state)
    monkeypatch.setattr(events, "banner_access_revoked", revoked)
    monkeypatch.setattr(events, "_token_streams", events.Counter())

    async def scenario():
        monkeypatch.setattr(events.asyncio, "wait", tick)
        response = await events.banner_events(_request(token=token))
        during = events._token_streams["inst-named"]
        chunks = [chunk async for chunk in response.body_iterator]
        return during, len(chunks)

    during, sent = asyncio.run(scenario())
    assert (during, sent) == (counted, 1)
    assert "inst-named" not in events._token_streams
