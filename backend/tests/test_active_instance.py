"""The instance a request acts on is decided once (``middleware.session.active_instance``).

A browser session acts on the instance it is connected to; an API token client on the one it
names in X-VyOS-Instance-Id. Code that asked ``active_sessions`` by user id instead answered
for the browser's instance: another one, or none, for a token client.
"""

import ast
import asyncio
import inspect
import json
import re
from datetime import datetime
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

import fastapi_permissions
import session_vyos_service
from middleware import session as session_middleware
from middleware import audit
from middleware.session import SessionMiddleware, active_instance, add_instance_identity, still_acts_on, uses_api_token
from rbac_permissions import FeatureGroup, PermissionLevel
from routers import dashboard, events, show, user_management
from routers.console import console
from routers.container import container
from routers.firewall import separators
from routers.monitoring import monitoring
from routers.pppoe_server import pppoe_server
from routers.session import session as session_router
from tests.backend_routes import backend_routes
from tests.backend_sources import BACKEND, backend_trees

SESSION_ROWS = re.compile(r"\b(?:FROM|JOIN|INTO|UPDATE)\s+active_sessions\b")

# Every function that reads or writes ``active_sessions``, and why it may.
MAY_TOUCH_SESSION_ROWS = {
    "middleware/session.py:granted_connection": "the instance a browser is connected to, if its grants reach it",
    "middleware/session.py:SessionMiddleware._resolve_cookie_instance": "drops the row of another login, notes activity",
    "middleware/session.py:still_acts_on": "whether a stream still holds the instance it was opened for",
    "routers/session/session.py:connect_to_instance": "writes the row",
    "routers/session/session.py:disconnect_from_instance": "removes the row",
    "app.py:cleanup_inactive_sessions": "removes the rows of sessions that timed out",
    "middleware/session.py:connected_instance_id": "WebSocket sign-in: the middleware does not run for a WebSocket, and a token cannot open one",
    "routers/events.py:_get_instance_ids_with_active_sessions": "the poller, which has no request: which instances have a browser connected at all",
}
# Who may call each function that touches the rows or answers the shared questions: a handler
# cannot learn its instance, or redo a lookup, through one of them.
MAY_CALL = {
    "_get_instance_ids_with_active_sessions": {"routers/events.py:_watched_instance_ids"},
    "_watched_instance_ids": {"routers/events.py:start_banner_poller"},
    "granted_instance": {
        "middleware/session.py:still_acts_on",
        "middleware/session.py:SessionMiddleware._resolve_instance_for_user",
        "routers/session/session.py:connect_to_instance",
    },
    "still_acts_on": {
        "routers/events.py:stream_access_holds",
        "routers/show.py:dashboard_session_closed.still_holds",
        "stream_auth.py:stream_close_reason.check",
    },
    "_resolve_cookie_instance": {"middleware/session.py:SessionMiddleware.dispatch"},
    "granted_connection": {
        "middleware/session.py:SessionMiddleware._resolve_cookie_instance",
        "routers/session/session.py:get_current_session",
    },
    "get_session_cookie": {"middleware/session.py:login_token"},
    "verify_session_cookie": {"middleware/session.py:login_token"},
    "login_token": {
        "middleware/auth.py:AuthenticationMiddleware.dispatch",
        "middleware/session.py:session_row_is_of_this_login",
        "middleware/session.py:read_login",
        "stream_auth.py:sign_in_websocket",
        "routers/session/session.py:connect_to_instance",
        "routers/session/session.py:get_active_auth_sessions",
        "routers/session/session.py:revoke_auth_session",
        "routers/session/session.py:logout_auth_session",
    },
    "_resolve_instance_for_user": {"middleware/session.py:SessionMiddleware.dispatch"},
    "get_current_session": set(),
    "connect_to_instance": {"routers/session/session.py:connect_local"},
    "disconnect_from_instance": set(),
    "read_login": {
        "middleware/session.py:_login_is_live",
        "routers/site_overview/site_overview.py:_login_is_good", "stream_auth.py:_signed_in_user",
    },
    "_signed_in_user": {
        "stream_auth.py:sign_in_websocket",
        "stream_auth.py:stream_close_reason.check",
    },
    "connected_instance_id": {"stream_auth.py:sign_in_websocket"},
    "sign_in_websocket": {
        "routers/console/console.py:websocket_console",
        "routers/monitoring/monitoring.py:websocket_monitor",
    },
    "stream_close_reason": {"stream_auth.py:watch_stream_access"},
    "watch_stream_access": {
        "routers/console/console.py:websocket_console.watch_access",
        "routers/monitoring/monitoring.py:websocket_monitor.watch_access",
    },
    "cleanup_inactive_sessions": {"app.py:lifespan"},
}


def _functions(tree, chain=()):
    """Every function of a module with its dotted name, and the nodes that are its own (not a nested function's)."""
    for child in ast.iter_child_nodes(tree):
        if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef)):
            name = (*chain, child.name)
            yield ".".join(name), child
            yield from _functions(child, name)
        elif isinstance(child, ast.ClassDef):
            yield from _functions(child, (*chain, child.name))
        else:
            yield from _functions(child, chain)


def _own_nodes(function):
    stack = list(ast.iter_child_nodes(function))
    while stack:
        node = stack.pop()
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            continue
        yield node
        stack.extend(ast.iter_child_nodes(node))


def _touches_session_rows(nodes) -> bool:
    return any(isinstance(node, ast.Constant) and isinstance(node.value, str) and SESSION_ROWS.search(node.value) for node in nodes)


def _called(node):
    if isinstance(node, ast.Call):
        return getattr(node.func, "id", getattr(node.func, "attr", None))
    return None


def test_only_the_listed_functions_touch_the_session_rows():
    found = set()
    for relative, tree in backend_trees():
        inside = 0
        for name, function in _functions(tree):
            touching = [node for node in _own_nodes(function) if _touches_session_rows([node])]
            inside += len(touching)
            if touching:
                found.add(f"{relative}:{name}")
        everywhere = [node for node in ast.walk(tree) if _touches_session_rows([node])]
        assert len(everywhere) == inside, f"{relative} touches the rows outside a function"
    assert found == set(MAY_TOUCH_SESSION_ROWS)


def test_the_shared_lookups_are_called_only_where_listed():
    """A handler cannot reach the session rows, or a second grant lookup, through a helper."""
    callers = {name: set() for name in MAY_CALL}
    for relative, tree in backend_trees():
        for name, function in _functions(tree):
            for node in _own_nodes(function):
                if _called(node) in callers:
                    callers[_called(node)].add(f"{relative}:{name}")
    assert callers == MAY_CALL


def test_whose_grants_reach_one_instance_is_asked_only_where_listed():
    """By instance id: may this user be given it, with which levels, and who has it at all."""
    grants = re.compile(r'user_instance_roles[\s\S]*"instanceId"[\s\S]*"siteId"|"instanceId"[\s\S]*"siteId"[\s\S]*user_instance_roles')
    one_instance = re.compile(r'(?:\bi\.id|"instanceId")\s*=\s*\$\d')
    found = set()
    for relative, tree in backend_trees():
        for name, function in _functions(tree):
            for node in _own_nodes(function):
                if isinstance(node, ast.Constant) and isinstance(node.value, str) and grants.search(node.value) and one_instance.search(node.value):
                    found.add(f"{relative}:{name}")
    assert found == {
        "middleware/session.py:granted_instance",        # may this user be given the instance
        "rbac_permissions.py:get_user_permissions",      # with which level on each feature
        "routers/user_management.py:get_instance_users",  # the administrators' list of everyone who has it
    }


def test_the_levels_of_a_request_are_read_in_one_place():
    """The resolver has one caller for the instance of a request, and one for the instances of a site."""
    callers = set()
    for relative, tree in backend_trees():
        if relative == "rbac_permissions.py":
            continue
        for name, function in _functions(tree):
            if any(_called(node) == "get_user_permissions" for node in _own_nodes(function)):
                callers.add(f"{relative}:{name}")
    assert callers == {
        "fastapi_permissions.py:instance_permissions",
        # Every instance of a site, not the one a request acts on.
        "site_access.py:_readable",
    }


def _state_uses(tree):
    """``(name, "read" or "write")`` of each use of ``state.instance`` and ``state.auth_method``."""
    names = {"instance", "auth_method"}
    for node in ast.walk(tree):
        if isinstance(node, ast.Attribute) and node.attr in names:
            owner, name = node.value, node.attr
            kind = "read" if isinstance(node.ctx, ast.Load) else "write"
        elif _called(node) in {"getattr", "hasattr", "setattr"} and len(node.args) > 1:
            owner, name = node.args[0], getattr(node.args[1], "value", None)
            kind = "write" if _called(node) == "setattr" else "read"
        else:
            continue
        if name in names and getattr(owner, "attr", getattr(owner, "id", None)) == "state":
            yield name, kind


def test_only_the_helpers_read_the_instance_and_the_sign_in_kind_of_a_request():
    """Every module: the middlewares write the two values, ``active_instance`` and ``uses_api_token`` read them."""
    found = [(relative, name, kind) for relative, tree in backend_trees() for name, kind in _state_uses(tree)]
    assert sorted(use for use in found if use[2] == "read") == [
        ("middleware/session.py", "auth_method", "read"),
        ("middleware/session.py", "instance", "read"),
    ]
    assert {use for use in found if use[2] == "write"} == {
        ("middleware/auth.py", "auth_method", "write"),
        ("middleware/session.py", "instance", "write"),
    }


@pytest.mark.parametrize("source, uses", [
    ("request.state.instance['id']", [("instance", "read")]),
    ("http_request.state.instance.get('id')", [("instance", "read")]),
    ("getattr(request.state, 'instance', None)", [("instance", "read")]),
    ("hasattr(websocket.state, 'auth_method')", [("auth_method", "read")]),
    ("state = request.state\nstate.instance", [("instance", "read")]),
    ("request.state.instance = None", [("instance", "write")]),
    ("getattr(request.state, 'user', None)", []),
    ("self.instance", []),
])
def test_the_scan_sees_each_way_the_state_is_read(source, uses):
    assert list(_state_uses(ast.parse(source))) == uses


def test_which_instance_an_answer_is_of_and_its_absence_are_worded_in_one_place():
    named, refused = set(), set()
    for relative, tree in backend_trees():
        for node in ast.walk(tree):
            if isinstance(node, ast.Subscript) and isinstance(node.ctx, ast.Store) and getattr(node.slice, "value", None) == "instance_name":
                named.add(relative)
            if _called(node) in {"HTTPException", "SignInRefused"} and re.search("No active (VyOS )?instance", ast.unparse(node)):
                refused.add(relative)
    assert named == {"middleware/session.py"}
    assert refused == {
        "fastapi_permissions.py",      # require_instance
        "session_vyos_service.py",     # a route that reaches the router: with the page to go to
        "stream_auth.py",              # a WebSocket, which only a browser opens
    }


@pytest.mark.parametrize("relative", ["routers/console/console.py", "routers/monitoring/monitoring.py"])
def test_the_websocket_routers_do_not_read_a_login_themselves(relative):
    source = (BACKEND / relative).read_text()
    assert not re.search(r"session_token|session_cookie|\bsessions\b\s+(?:s\b|WHERE)|expiresAt|ws_conn", source)


# ---------------------------------------------------------------------------
# Requests
# ---------------------------------------------------------------------------

def _request(*, instance="inst-named", token=False, org="org-b", **state):
    values = {
        "user": {"id": "user-1"}, "user_id": "user-1",
        "instance": {"id": instance} if isinstance(instance, str) else instance,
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


def test_a_capabilities_answer_names_its_instance_only_when_there_is_one():
    capabilities = {"version": "1.5"}
    add_instance_identity(capabilities, _request(instance=None))
    assert capabilities == {"version": "1.5"}
    add_instance_identity(capabilities, _request(instance={"id": "inst-1", "name": "edge", "host": "a.lab"}))
    assert capabilities == {"version": "1.5", "instance_name": "edge", "instance_id": "inst-1"}


LEVELS = {FeatureGroup.FIREWALL: PermissionLevel.READ, FeatureGroup.NAT: PermissionLevel.WRITE}


@pytest.fixture
def resolver(monkeypatch):
    asked = []

    async def levels(conn, user_id, instance_id, org_id=None):
        asked.append((user_id, instance_id, org_id))
        return LEVELS

    monkeypatch.setattr(fastapi_permissions, "get_user_permissions", levels)
    monkeypatch.setattr(fastapi_permissions, "request_scoped_conn", lambda request: _Conn())
    monkeypatch.setattr(user_management, "request_scoped_conn", lambda request: _Conn())
    return asked


@pytest.fixture(autouse=True)
def nobody_is_a_site_administrator(monkeypatch):
    async def no(conn, user_id):
        return False

    monkeypatch.setattr(fastapi_permissions, "is_super_admin", no)


@pytest.mark.parametrize("token", [False, True], ids=["browser", "token"])
def test_the_permission_list_answers_for_the_instance_the_checks_go_by(resolver, token):
    request = _request(token=token)
    mine = asyncio.run(user_management.get_my_permissions(request))
    asyncio.run(fastapi_permissions.require_any_read_permission(request))
    assert (mine.has_active_session, mine.instance_id) == (True, "inst-named")
    assert mine.permissions == {"FIREWALL": "READ", "NAT": "WRITE"}
    assert resolver == [("user-1", "inst-named", "org-b")] * 2


def test_my_permissions_without_an_instance_says_so_and_opens_no_connection(monkeypatch, resolver):
    """No instance, no organization to read in: a member of several is not asked to name one."""
    def no_connection(request):
        raise AssertionError("a connection was opened without an instance")

    monkeypatch.setattr(user_management, "request_scoped_conn", no_connection)
    mine = asyncio.run(user_management.get_my_permissions(_request(instance=None, org=None, token=True)))
    assert (mine.has_active_session, mine.instance_id, mine.permissions) == (False, None, {})
    assert resolver == []
    assert list(inspect.signature(user_management.get_my_permissions).parameters) == ["request"]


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


@pytest.mark.parametrize("token, hint", [
    (False, "Please connect to an instance first."),
    (True, "Name the instance in the X-VyOS-Instance-Id header."),
])
@pytest.mark.parametrize("module, handler, args", [
    (console, "get_console_status", ()),
    (monitoring, "get_monitoring_status", ()),
    (dashboard, "get_dashboard_layout", ()),
    (dashboard, "save_dashboard_layout", (dashboard.DashboardLayoutRequest(layout={}),)),
    (pppoe_server, "get_pppoe_session_labels", ()),
    (pppoe_server, "save_pppoe_session_labels", ([],)),
    (separators, "list_separators", ()),
    (separators, "batch_separators", (separators.SeparatorBatchRequest(),)),
    (container, "check_base_dir", ()),
    (container, "create_base_dir", ()),
    (container, "create_container_dirs", (container.ContainerMkdirRequest(paths=["/config/containers/web"]),)),
    (container, "touch_container_files", (container.ContainerTouchRequest(paths=["/config/containers/web/a"]),)),
    (container, "read_container_file", ("/config/containers/web/a",)),
    (container, "write_container_file", (container.ContainerFileWriteRequest(path="/config/containers/web/a", content=""),)),
    (container, "remove_container_dir", (container.ContainerRmdirRequest(path="/config/containers/web"),)),
])
def test_a_route_of_an_administrator_without_an_instance_says_what_to_do(monkeypatch, module, handler, args, token, hint):
    """The permission check lets an administrator through, so the handler answers."""
    async def allow(request, feature):
        return None

    conn = _Conn()
    for check in ("require_read_permission", "require_write_permission", "_require_separator_permission"):
        if hasattr(module, check):
            monkeypatch.setattr(module, check, allow)
    monkeypatch.setattr(module, "request_scoped_conn", lambda request: conn)
    with pytest.raises(HTTPException) as refused:
        asyncio.run(getattr(module, handler)(_request(instance=None, token=token), *args))
    assert (refused.value.status_code, refused.value.detail) == (404, f"No active VyOS instance. {hint}")
    assert conn.queries == []


@pytest.mark.parametrize("token, method", [(False, "session"), (True, "api_token")])
@pytest.mark.parametrize("instance", ["inst-named", None])
def test_the_audit_log_names_the_instance_and_the_sign_in_kind(monkeypatch, token, method, instance):
    written = []

    class Conn(_Conn):
        async def execute(self, query, *args):
            written.append(args)

        def transaction(self):
            return self

    monkeypatch.setattr(audit, "request_scoped_conn", lambda request: Conn())
    request = _request(token=token, instance=instance)
    request.method, request.client = "POST", None
    request.url, request.path_params = SimpleNamespace(path="/vyos/nat/batch"), {}
    asyncio.run(audit.AuditMiddleware(app=None)._record(request, 200))
    ((*_, details, _ip, _agent, _org, _site, instance_id),) = written
    assert instance_id == instance
    assert (json.loads(details)["auth_method"], json.loads(details)["instance_id"]) == (method, instance)


# ---------------------------------------------------------------------------
# The browser's connection is not a token's
# ---------------------------------------------------------------------------

def test_a_token_is_told_it_has_no_connection_whatever_its_owners_browser_holds(monkeypatch):
    def no_connection(*args, **kwargs):
        raise AssertionError("a connection was opened for a token")

    monkeypatch.setattr(session_router, "org_unit_of_work", no_connection)
    assert asyncio.run(session_router.get_current_session(_request(token=True), None)) is None


CONNECTED = {
    "instance_id": "inst-named", "instance_name": "edge", "site_id": "site-1", "site_name": "Lab",
    "host": "a.lab", "port": 443, "connected_at": datetime(2026, 1, 1), "session_token": "login-a",
}


@pytest.mark.parametrize("row, login, shown", [
    (CONNECTED, "login-a", "inst-named"),
    (None, "login-a", None),                 # not connected, or the grant no longer reaches the instance
    (CONNECTED, "login-b", None),            # the row of a login on another device
])
def test_a_browser_is_shown_the_connection_the_middleware_would_give_it(monkeypatch, row, login, shown):
    asked, opened = [], []

    async def connection(conn, user_id, role):
        asked.append((user_id, role))
        return row

    def work(request, org_id):
        opened.append(org_id)
        return _Conn(users="VIEWER")

    monkeypatch.setattr(session_router, "granted_connection", connection)
    monkeypatch.setattr(session_router, "org_unit_of_work", work)
    answer = asyncio.run(session_router.get_current_session(_cookie_request(monkeypatch, login), "org-b"))
    assert (answer.instance_id if answer else None) == shown
    # The organization the caller named reaches the unit of work; the role is read, not assumed.
    assert (opened, asked) == (["org-b"], [("user-1", "VIEWER")])


@pytest.mark.parametrize("role, joins_grants", [("ADMIN", False), ("VIEWER", True), (None, True)])
def test_a_connection_needs_a_grant_unless_the_user_is_an_administrator(role, joins_grants):
    conn = _Conn(active_sessions=CONNECTED)
    assert asyncio.run(session_middleware.granted_connection(conn, "user-1", role)) == CONNECTED
    ((query, args),) = conn.queries
    assert ("JOIN user_instance_roles" in query) is joins_grants
    assert args == ("user-1",)
    # The columns the middleware and the route read beside the instance's own.
    assert 'a."sessionToken" as session_token' in query and 'a."connectedAt" as connected_at' in query


def test_a_token_cannot_make_its_owners_connection():
    body = session_router.ConnectRequest(instance_id="inst-named")
    with pytest.raises(HTTPException) as refused:
        asyncio.run(session_router.connect_to_instance(_request(token=True), body))
    assert refused.value.status_code == 403
    assert "X-VyOS-Instance-Id" in refused.value.detail
    # A browser is not refused by it.
    assert fastapi_permissions.reject_api_token(_request()) is None


def test_a_browser_connects_through_the_one_grant_lookup(monkeypatch):
    asked = []

    async def grant(conn, user_id, role, instance_id):
        asked.append((user_id, role, instance_id))
        return None

    monkeypatch.setattr(session_router, "granted_instance", grant)
    monkeypatch.setattr(session_router, "org_unit_of_work", lambda request: _Conn(users="VIEWER"))
    with pytest.raises(HTTPException) as refused:
        asyncio.run(session_router.connect_to_instance(_request(), session_router.ConnectRequest(instance_id="inst-x")))
    assert (refused.value.status_code, asked) == (404, [("user-1", "VIEWER", "inst-x")])


@pytest.mark.parametrize("call", [
    lambda request: session_router.connect_local(request),
], ids=["connect-local"])
def test_a_token_is_answered_before_any_connection_is_opened(monkeypatch, call):
    """A connection would ask a token of a member of several organizations to name one."""
    def no_connection(*args, **kwargs):
        raise AssertionError("a connection was opened for a token")

    monkeypatch.setattr(session_router, "org_unit_of_work", no_connection)
    monkeypatch.setattr(session_router.appliance_mode, "is_appliance", lambda: True)
    with pytest.raises(HTTPException) as refused:
        asyncio.run(call(_request(token=True)))
    assert refused.value.status_code == 403


def test_a_token_cannot_end_its_owners_connection_and_is_refused_before_a_connection_opens():
    (route,) = [route for route in session_router.router.routes if route.path == "/session/disconnect"]
    calls = [dependency.call for dependency in route.dependant.dependencies]
    assert calls.index(session_router.reject_api_token) < calls.index(session_router.org_conn_admin)


@pytest.mark.parametrize("token, hint", [
    (False, "Please connect to an instance first."),
    (True, "Name the instance in the X-VyOS-Instance-Id header."),
])
def test_a_request_without_an_instance_is_told_what_its_kind_of_client_does(monkeypatch, resolver, token, hint):
    request = _request(instance=None, token=token)
    checks = [
        lambda: fastapi_permissions.require_permission(request, FeatureGroup.NAT, PermissionLevel.READ),
        lambda: fastapi_permissions.require_every_permission(request, [FeatureGroup.NAT], PermissionLevel.READ),
        lambda: fastapi_permissions.require_any_read_permission(request),
        lambda: fastapi_permissions.require_any_write_permission(request),
    ]
    for check in checks:
        with pytest.raises(HTTPException) as refused:
            asyncio.run(check())
        assert (refused.value.status_code, refused.value.detail) == (404, f"No active VyOS instance. {hint}")
    with pytest.raises(HTTPException) as refused:
        session_vyos_service.get_session_vyos_service(request)
    assert (refused.value.status_code, refused.value.detail["message"]) == (400, hint)
    assert "No active VyOS instance" not in (BACKEND / "fastapi_permissions.py").read_text().replace(
        'detail=f"No active VyOS instance. {no_instance_hint(request)}"', "")


# ---------------------------------------------------------------------------
# A stream that outlives its first answer
# ---------------------------------------------------------------------------

GRANTED = {"instance_id": "inst-named", "site_id": "site-1"}
IN_DATE = {"user_id": "user-1", "in_date": True}


@pytest.fixture
def grants(monkeypatch):
    """``granted_instance`` answering from ``state["granted"]``, and what it was asked."""
    state = {"granted": GRANTED, "asked": []}

    async def grant(conn, user_id, role, instance_id):
        state["asked"].append((user_id, role, instance_id))
        return state["granted"]

    monkeypatch.setattr(session_middleware, "granted_instance", grant)
    return state


def _cookie_request(monkeypatch, login):
    """A browser request whose cookie carries this login's session token."""
    monkeypatch.setattr(session_middleware, "get_session_cookie", lambda request: "signed" if login else None)
    monkeypatch.setattr(session_middleware, "verify_session_cookie", lambda cookie: login)
    return _request()


@pytest.mark.parametrize("row, login, live, granted, expected", [
    ({"sessionToken": "login-a"}, "login-a", IN_DATE, GRANTED, True),
    (None, "login-a", IN_DATE, GRANTED, False),                              # disconnected, or connected elsewhere
    ({"sessionToken": "login-b"}, "login-a", IN_DATE, GRANTED, False),       # the row of a login on another device
    ({"sessionToken": None}, "login-a", IN_DATE, GRANTED, True),
    ({"sessionToken": "login-a"}, "login-a", None, GRANTED, False),    # the login was revoked
    ({"sessionToken": "login-a"}, "login-a", {"user_id": "user-1", "in_date": False}, GRANTED, False),  # or has expired
    ({"sessionToken": "login-a"}, None, IN_DATE, GRANTED, False),            # no login in the cookie at all
    ({"sessionToken": "login-a"}, "login-a", IN_DATE, None, False),          # the grant was removed, the row was not
])
def test_a_browser_stream_holds_its_instance_as_the_sign_in_would_give_it(monkeypatch, grants, row, login, live, granted, expected):
    grants["granted"] = granted
    conn = _Conn(users="VIEWER", sessions=live, active_sessions=row)
    assert asyncio.run(still_acts_on(conn, _cookie_request(monkeypatch, login), "user-1", "inst-named")) is expected
    assert grants["asked"] == [("user-1", "VIEWER", "inst-named")]
    logins = [(query, args) for query, args in conn.queries if " sessions " in f" {query} "]
    if granted and login:
        ((query, args),) = logins
        assert args == (login,) and '"expiresAt" >' in query
    if expected:
        assert conn.queries[-1][1] == ("user-1", "inst-named")


def test_the_middleware_drops_a_row_of_another_login_by_the_same_rule(monkeypatch):
    request = _cookie_request(monkeypatch, "login-a")
    assert session_middleware.session_row_is_of_this_login("login-a", request) is True
    assert session_middleware.session_row_is_of_this_login("login-b", request) is False
    assert session_middleware.session_row_is_of_this_login(None, request) is True
    source = (BACKEND / "middleware/session.py").read_text()
    assert source.count("session_row_is_of_this_login(") == 4  # defined, the middleware, the recheck, the WebSocket sign-in
    assert source.count("verify_session_cookie(") == 1  # in login_token alone
    assert "session_cookie" not in (BACKEND / "routers/session/session.py").read_text()


@pytest.mark.parametrize("granted, limits, live, expected", [
    (GRANTED, {}, 1, True),
    (None, {}, 1, False),
    (GRANTED, {"api_token_allowed_instance_ids": ["inst-other"]}, 1, False),
    (GRANTED, {"api_token_allowed_instance_ids": ["inst-named"]}, 1, True),
    (GRANTED, {"api_token_allowed_site_ids": ["site-1"]}, 1, True),
    (GRANTED, {"api_token_allowed_site_ids": ["site-2"]}, 1, False),
    (GRANTED, {}, None, False),                                     # revoked or expired
])
def test_a_token_stream_holds_its_instance_while_grant_and_token_do(grants, granted, limits, live, expected):
    grants["granted"] = granted
    conn = _Conn(users="VIEWER", api_tokens=live)
    request = _request(token=True, api_token_id="tok-1", **limits)
    assert asyncio.run(still_acts_on(conn, request, "user-1", "inst-named")) is expected
    # The role is read again: the one the request began with may have changed since.
    assert grants["asked"] == [("user-1", "VIEWER", "inst-named")]
    assert all("active_sessions" not in query for query, _ in conn.queries)
    token_reads = [(query, args) for query, args in conn.queries if "api_tokens" in query]
    if expected or live is None:
        ((query, args),) = token_reads
        assert args == ("tok-1",)
        assert '"revokedAt" IS NULL' in query and '"expiresAt" IS NULL OR "expiresAt" >' in query


def test_a_token_stream_without_a_token_id_does_not_hold(grants):
    conn = _Conn(users="VIEWER")
    assert asyncio.run(still_acts_on(conn, _request(token=True), "user-1", "inst-named")) is False


def test_the_middleware_and_the_recheck_find_a_token_instance_the_same_way(monkeypatch):
    async def grant(conn, user_id, role, instance_id):
        return (conn, user_id, role, instance_id)

    monkeypatch.setattr(session_middleware, "granted_instance", grant)
    middleware = SessionMiddleware(app=None)
    assert asyncio.run(middleware._resolve_instance_for_user("conn", "user-1", "ADMIN", "inst")) == ("conn", "user-1", "ADMIN", "inst")


@pytest.mark.parametrize("role, joins_grants", [("ADMIN", False), ("VIEWER", True), (None, True)])
def test_an_instance_needs_a_grant_unless_the_user_is_an_administrator(role, joins_grants):
    conn = _Conn(instances=GRANTED)
    assert asyncio.run(session_middleware.granted_instance(conn, "user-1", role, "inst-named")) == GRANTED
    ((query, args),) = conn.queries
    assert ("JOIN user_instance_roles" in query) is joins_grants
    assert args == (("inst-named", "user-1") if joins_grants else ("inst-named",))


@pytest.mark.parametrize("token", [True, False], ids=["token", "browser"])
@pytest.mark.parametrize("holds", [True, False])
def test_the_banner_recheck_asks_the_shared_rule_then_the_permissions(monkeypatch, token, holds):
    asked, checked = [], []

    async def rule(conn, request, user_id, instance_id):
        asked.append((request, user_id, instance_id))
        return holds

    async def heard(conn, request):
        checked.append(request)
        return frozenset({"pending_changes"})

    monkeypatch.setattr(events, "still_acts_on", rule)
    monkeypatch.setattr(events, "heard_events", heard)
    request = _request(token=token)
    hears = frozenset({"pending_changes"})
    assert asyncio.run(events.stream_access_holds(_Conn(), request, "user-1", "inst-named", hears)) is holds
    assert asked == [(request, "user-1", "inst-named")]
    assert checked == ([request] if holds else [])


@pytest.mark.parametrize("token", [True, False], ids=["token", "browser"])
@pytest.mark.parametrize("holds", [True, False])
def test_the_dashboard_recheck_asks_the_shared_rule(monkeypatch, token, holds):
    asked = []

    async def rule(conn, request, user_id, instance_id):
        asked.append((request, user_id, instance_id))
        return holds

    monkeypatch.setattr(show, "still_acts_on", rule)
    monkeypatch.setattr(show, "request_scoped_conn", lambda request: _Conn())
    request = _request(token=token)
    assert asyncio.run(show.dashboard_session_closed(request, "user-1", "inst-named")) is (not holds)
    assert asked == [(request, "user-1", "inst-named")]


def test_what_an_open_page_asks_by_itself_is_not_the_users_activity():
    """The live streams and every read the banner events set off; a login is not kept alive by other users' work."""
    assert session_middleware.POLLING_ENDPOINTS == {
        "/session/current", "/vyos/events/banners", "/vyos/power/status", "/vyos/config/diff",
        "/vyos/config/commit-confirm/status", "/vyos/config/pending", "/vyos/config/pending/diff",
        "/vyos/config/pending/history", "/vyos/show/stream",
    }


def test_no_stream_route_is_the_users_activity():
    """The browser opens a stream again by itself when the connection is cut."""
    streams = {path for _, path in backend_routes() if path.endswith("/stream")} | {"/vyos/events/banners"}
    assert {"/vyos/show/stream", "/vyos/sites/{site_id}/overview/stream"} < streams
    assert [path for path in streams if not session_middleware.is_polling(path.replace("{site_id}", "site-1"))] == []


@pytest.mark.parametrize("path, counts", [
    ("/vyos/config/pending", False),
    ("/vyos/show/stream", False),
    ("/vyos/sites/site-1/overview/stream", False),
    ("/vyos/sites/site-1/overview", True),
    ("/vyos/sites/site-1/extra/overview/stream", True),
    ("/vyos/ntp/config", True),
])
def test_a_background_request_does_not_keep_the_connection_to_the_instance(monkeypatch, path, counts):
    conn = _Conn()
    updates = []

    async def row(*args):
        return {"session_token": "login"}

    async def execute(query, *args):
        updates.append(query)

    monkeypatch.setattr(session_middleware, "granted_connection", row)
    monkeypatch.setattr(session_middleware, "session_row_is_of_this_login", lambda token, request: True)
    monkeypatch.setattr(conn, "execute", execute, raising=False)
    middleware = SessionMiddleware(app=None)
    asyncio.run(middleware._resolve_cookie_instance(conn, _request(), path, "user-1", None))
    assert [("lastActivityAt" in query) for query in updates] == ([True] if counts else [])


def test_the_poller_counts_a_token_stream_as_someone_watching(monkeypatch):
    async def signed_in(conn, instance_ids):
        return ["inst-b"]

    monkeypatch.setattr(events, "_get_instance_ids_with_active_sessions", signed_in)
    monkeypatch.setattr(events, "_token_streams", events.Counter({"inst-c": 1, "inst-x": 2}))
    watched = asyncio.run(events._watched_instance_ids(_Conn(), ["inst-a", "inst-b", "inst-c"]))
    assert watched == ["inst-b", "inst-c"]


class _Due:
    """A recheck clock whose deadline has always come."""

    def remaining(self):
        return 0.0

    def due(self):
        return True


@pytest.fixture
def banner(monkeypatch):
    """The banner stream with its access check answering from ``state["revoked"]``; each wait is a deadline."""
    state = {"revoked": True, "subscribed": [], "unsubscribed": [], "listening": []}

    async def hears(conn, request):
        return frozenset({"pending_changes"})

    async def empty(request, hears):
        return {}

    async def revoked(check):
        return state["revoked"]

    async def tick(waiting, timeout=None, return_when=None):
        return set(), set(waiting)

    def subscribe(instance_id, hears):
        queue = asyncio.Queue()
        state["subscribed"].append(queue)
        return queue

    monkeypatch.setattr(events, "heard_events", hears)
    monkeypatch.setattr(events, "request_scoped_conn", lambda request: _Conn())
    monkeypatch.setattr(events, "_gather_banner_state", empty)
    monkeypatch.setattr(events, "banner_access_revoked", revoked)
    monkeypatch.setattr(events, "RecheckClock", _Due)
    monkeypatch.setattr(events, "_token_streams", events.Counter())
    monkeypatch.setattr(events.event_manager, "subscribe", subscribe)
    def listen():
        queue = asyncio.Queue()
        state["listening"].append(queue)
        return queue

    monkeypatch.setattr(events.event_manager, "unsubscribe", lambda instance_id, queue: state["unsubscribed"].append(queue))
    monkeypatch.setattr(events.revocation_bus, "subscribe", listen)
    monkeypatch.setattr(events.revocation_bus, "unsubscribe", lambda queue: state["listening"].remove(queue))
    state["tick"] = tick
    monkeypatch.setattr(events.asyncio, "wait", tick)
    return state


def test_a_banner_stream_that_never_starts_leaves_nothing_behind(banner):
    """A client gone before the first frame: the body is never read, so nothing may be taken before it is."""
    async def scenario():
        response = await events.banner_events(_request(token=True))
        await response.body_iterator.aclose()

    asyncio.run(scenario())
    assert (banner["subscribed"], banner["listening"], dict(events._token_streams)) == ([], [], {})


def test_token_and_browser_streams_of_one_instance_are_counted_apart(banner):
    banner["revoked"] = False

    async def scenario():
        counts = []
        token = (await events.banner_events(_request(token=True))).body_iterator
        browser = (await events.banner_events(_request())).body_iterator
        await anext(token)
        await anext(browser)
        counts.append(events._token_streams["inst-named"])
        await browser.aclose()
        counts.append(events._token_streams["inst-named"])
        await token.aclose()
        counts.append(events._token_streams.get("inst-named"))
        return counts

    assert asyncio.run(scenario()) == [1, 1, None]
    assert len(banner["subscribed"]) == len(banner["unsubscribed"]) == 2
    assert banner["listening"] == []


def test_a_client_that_leaves_during_the_wait_leaves_no_read_pending(monkeypatch, banner):
    banner["revoked"] = False
    started = []

    async def wait(waiting, timeout=None, return_when=None):
        started.extend(waiting)
        await asyncio.sleep(3600)

    monkeypatch.setattr(events.asyncio, "wait", wait)

    async def scenario():
        stream = (await events.banner_events(_request())).body_iterator
        await anext(stream)
        reading = asyncio.ensure_future(anext(stream))
        while not started and not reading.done():
            await asyncio.sleep(0)
        reading.cancel()
        await asyncio.gather(reading, return_exceptions=True)
        await asyncio.sleep(0)
        return [read.cancelled() for read in started]

    assert asyncio.run(scenario()) == [True, True]
