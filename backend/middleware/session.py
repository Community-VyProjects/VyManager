"""
Session Middleware

Resolves the user's active VyOS instance and injects it into request state.
This middleware runs after AuthenticationMiddleware and makes the active
instance available to all route handlers.
"""

import logging
import re

from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware
import asyncpg
from typing import Any, Dict, Mapping, Optional, Sequence, Tuple
from session_cookie import get_session_cookie, verify_session_cookie
import device_keys


logger = logging.getLogger(__name__)


class _SecureStr:
    """Wraps a sensitive string to prevent accidental logging or serialization.

    repr() and str() return '[REDACTED]' so the value never appears in logs.
    JSON serialization raises TypeError to prevent accidental data exposure.
    Use .value to access the underlying string only where it is explicitly needed.
    """
    __slots__ = ("_value",)

    def __init__(self, value: str):
        self._value = value

    @property
    def value(self) -> str:
        return self._value

    def __repr__(self) -> str:
        return "'[REDACTED]'"

    def __str__(self) -> str:
        return "[REDACTED]"


def _token_limits(request: Request) -> Tuple[Sequence[str], Sequence[str]]:
    """The instance ids and the site ids the request's API token is limited to; both empty without a limit."""
    return (
        getattr(request.state, "api_token_allowed_instance_ids", None) or [],
        getattr(request.state, "api_token_allowed_site_ids", None) or [],
    )


def token_is_limited(request: Request) -> bool:
    """Whether the request signed in with an API token limited to some instances or sites."""
    return any(_token_limits(request))


def token_allows_instance(request: Request, instance_id: str, site_id: str) -> bool:
    """
    Apply a scoped token's instance/site restriction.

    Empty restrictions = the token may reach any instance the user is granted.
    Otherwise the instance must be explicitly allowed, or belong to an allowed
    site. (The user-grant check has already run separately.)
    """
    if not token_is_limited(request):
        return True
    allowed_instances, allowed_sites = _token_limits(request)
    return instance_id in allowed_instances or site_id in allowed_sites


async def token_sites(conn: Any, request: Request) -> Optional[Dict[str, str]]:
    """The sites a limited token may see, each with its organization's id; None for a request without limits.

    A site the token is limited to, and the site of an instance it is limited to.
    """
    if not token_is_limited(request):
        return None
    allowed_instances, allowed_sites = _token_limits(request)
    rows = await conn.fetch(
        """
        SELECT s.id, s."orgId" AS org_id
        FROM sites s
        WHERE s.id = ANY($1::text[])
           OR EXISTS (SELECT 1 FROM instances i WHERE i."siteId" = s.id AND i.id = ANY($2::text[]))
        """,
        allowed_sites, allowed_instances,
    )
    return {row["id"]: row["org_id"] for row in rows}


def no_instance_hint(request) -> str:
    """What a client without an instance has to do: a browser connects, a token names one."""
    if uses_api_token(request):
        return "Name the instance in the X-VyOS-Instance-Id header."
    return "Please connect to an instance first."


def active_instance(request: Request) -> Optional[Dict[str, Any]]:
    """The instance this request acts on, or None: the one answer for everything that asks.

    SessionMiddleware decides it once per request: the instance the browser session is
    connected to, or the one an API token client names in X-VyOS-Instance-Id. A handler
    that looked the user up in ``active_sessions`` instead would get the browser's
    instance for a token client: another one, or none.
    """
    return getattr(request.state, "instance", None)


def add_instance_identity(capabilities: Dict[str, Any], request: Request) -> None:
    """Say in a capabilities answer which instance it is of; nothing for a request without one."""
    instance = active_instance(request)
    if instance:
        capabilities["instance_name"] = instance.get("name")
        capabilities["instance_id"] = instance.get("id")


def uses_api_token(request: Request) -> bool:
    """Whether the request signed in with an API token, which has no row in ``active_sessions``."""
    return getattr(request.state, "auth_method", None) == "api_token"


def login_token(request) -> Optional[str]:
    """The session token of the login this request's cookie carries, or None."""
    cookie_token = get_session_cookie(request)
    return verify_session_cookie(cookie_token) if cookie_token else None


def session_row_is_of_this_login(stored_token: Optional[str], request) -> bool:
    """Whether an ``active_sessions`` row was made by the login this request carries.

    A row made by another login of the same user (a sign-in on a new device) is not this
    browser's connection. A row or a request without a token is taken as it is.
    """
    current = login_token(request)
    return not (stored_token and current and stored_token != current)


async def read_login(conn, request) -> Optional[Mapping[str, Any]]:
    """The login this request's cookie carries: ``user_id``, and ``in_date`` while it has not expired.

    None when the cookie carries no login, or one that was deleted (signed out, revoked, idle).
    ``request`` may be a WebSocket.
    """
    token = login_token(request)
    if not token:
        return None
    return await conn.fetchrow(
        """
        SELECT "userId" AS user_id,
               "expiresAt" > (NOW() AT TIME ZONE 'UTC') AS in_date
        FROM sessions
        WHERE token = $1
        """,
        token,
    )


async def _login_is_live(conn, request) -> bool:
    """Whether the login this request's cookie carries still exists and has not expired."""
    login = await read_login(conn, request)
    return login is not None and login["in_date"]


async def connected_instance_id(conn, request, user_id: str) -> Optional[str]:
    """The id of the instance this browser login is connected to, or None.

    For a WebSocket, which ``SessionMiddleware`` does not run for. It does not look at the
    user's grants: the caller checks the permission it needs on the instance.
    """
    row = await conn.fetchrow(
        'SELECT "instanceId", "sessionToken" FROM active_sessions WHERE "userId" = $1',
        user_id,
    )
    if row is None or not session_row_is_of_this_login(row["sessionToken"], request):
        return None
    return row["instanceId"]


async def _token_is_live(conn, request) -> bool:
    """Whether the API token this request signed in with is still neither revoked nor expired."""
    token_id = getattr(request.state, "api_token_id", None)
    if not token_id:
        return False
    live = await conn.fetchval(
        """
        SELECT 1 FROM api_tokens
        WHERE id = $1 AND "revokedAt" IS NULL
          AND ("expiresAt" IS NULL OR "expiresAt" > (NOW() AT TIME ZONE 'UTC'))
        """,
        token_id,
    )
    return live is not None


async def still_acts_on(conn, request, user_id: str, instance_id: str) -> bool:
    """Whether the request would still be given this instance: for a stream that outlives its first answer.

    The rules the sign-in and the middleware go by, asked again. For both kinds of client
    the user's grants must still reach the instance (``granted_instance``, with the role
    read again) and what they signed in with must still be good: a browser's login neither
    revoked nor expired, and still connected to the instance by that login; a token neither
    revoked nor expired, and still allowing the instance.
    ``request`` is the stream's own request or WebSocket.
    """
    role = await conn.fetchval("SELECT role FROM users WHERE id = $1", user_id)
    granted = await granted_instance(conn, user_id, role, instance_id)
    if granted is None:
        return False
    if uses_api_token(request):
        return (
            token_allows_instance(request, granted["instance_id"], granted["site_id"])
            and await _token_is_live(conn, request)
        )
    if not await _login_is_live(conn, request):
        return False
    row = await conn.fetchrow(
        'SELECT "sessionToken" FROM active_sessions WHERE "userId" = $1 AND "instanceId" = $2',
        user_id,
        instance_id,
    )
    return row is not None and session_row_is_of_this_login(row["sessionToken"], request)


# The columns of an instance a VyOS service is built from (``service_instance``), on the ``instances`` table as ``i``.
SERVICE_SELECT = """
        i.id as instance_id,
        i.name as instance_name,
        i.host,
        i.port,
        i."apiKey" as api_key,
        i."isActive" as is_active,
        i."siteId" as site_id,
        i."vyosVersion" as vyos_version,
        i.protocol,
        i."verifySsl" as verify_ssl,
        i."commitConfirmEnabled" as commit_confirm_enabled,
        i."commitConfirmMinutes" as commit_confirm_minutes,
        i.timeout
"""


def service_instance(record: Mapping[str, Any], row_read: int) -> Dict[str, Any]:
    """The instance a VyOS service is built from, of a record that holds ``SERVICE_SELECT``.

    ``row_read`` is ``device_keys.read_time()`` taken before the record was
    read: a change of the row's settings after it makes the service stale.
    The API key is wrapped in ``_SecureStr`` so it never appears in logs.
    Legacy username/password fields are omitted (always empty, never used).
    """
    return {
        "id": record["instance_id"],
        "name": record["instance_name"],
        "host": record["host"],
        "port": record["port"],
        "api_key": _SecureStr(record["api_key"] or ""),
        "is_active": record["is_active"],
        "vyos_version": record["vyos_version"],
        "protocol": record["protocol"],
        "verify_ssl": record["verify_ssl"],
        "commit_confirm_enabled": record["commit_confirm_enabled"] or False,
        "commit_confirm_minutes": record["commit_confirm_minutes"] or 5,
        "timeout": record["timeout"] or 10,
        device_keys.ROW_READ: row_read,
    }


# Shared SELECT projection so cookie and token resolution yield identical rows.
_INSTANCE_COLUMNS = SERVICE_SELECT + """,
        s.name as site_name,
        s."orgId" as org_id,
        o.name as org_name
    """


async def granted_instance(conn, user_id: str, user_site_role, instance_id: str):
    """
    The row of a specific instance, if this user may be given it.

    Returns the instance row only if the user is a site ADMIN or holds a
    user_instance_roles grant (per-instance or whole-site) on it; otherwise
    None. The one lookup of that rule by instance id: for a token client that
    names the instance, for a browser that connects to it, and for a stream
    that asks again (``still_acts_on``).
    """
    if user_site_role == "ADMIN":
        return await conn.fetchrow(
            f"""
            SELECT {_INSTANCE_COLUMNS}
            FROM instances i
            JOIN sites s ON i."siteId" = s.id
            LEFT JOIN organizations o ON o.id = s."orgId"
            WHERE i.id = $1
            """,
            instance_id,
        )
    return await conn.fetchrow(
        f"""
        SELECT {_INSTANCE_COLUMNS}
        FROM instances i
        JOIN sites s ON i."siteId" = s.id
        LEFT JOIN organizations o ON o.id = s."orgId"
        JOIN user_instance_roles uir
            ON (uir."instanceId" = i.id OR uir."siteId" = i."siteId")
            AND uir."userId" = $2
        WHERE i.id = $1
        LIMIT 1  -- the user's grants on the instance and on its site give the same row
        """,
        instance_id, user_id,
    )


async def granted_connection(conn, user_id: str, user_site_role):
    """
    The row of the instance a user's browser is connected to, if their grants still reach it.

    The ``active_sessions`` row joined to its instance, with the login that made it
    (``session_token``). The one read of that rule: for the middleware, and for the route
    that shows the browser its connection.
    """
    # Site ADMINs don't need user_instance_roles entries - they reach every instance
    if user_site_role == "ADMIN":
        return await conn.fetchrow(
            f"""
            SELECT {_INSTANCE_COLUMNS},
                a."sessionToken" as session_token,
                a."connectedAt" as connected_at
            FROM active_sessions a
            JOIN instances i ON a."instanceId" = i.id
            JOIN sites s ON i."siteId" = s.id
            LEFT JOIN organizations o ON o.id = s."orgId"
            WHERE a."userId" = $1
            """,
            user_id,
        )
    # Regular users need explicit instance-level role assignment
    return await conn.fetchrow(
        f"""
        SELECT {_INSTANCE_COLUMNS},
            a."sessionToken" as session_token,
            a."connectedAt" as connected_at
        FROM active_sessions a
        JOIN instances i ON a."instanceId" = i.id
        JOIN sites s ON i."siteId" = s.id
        LEFT JOIN organizations o ON o.id = s."orgId"
        JOIN user_instance_roles uir
            ON (uir."instanceId" = i.id OR uir."siteId" = i."siteId")
            AND uir."userId" = $1
        WHERE a."userId" = $1
        LIMIT 1  -- the user's grants on the instance and on its site give the same row
        """,
        user_id,
    )


# Requests that are not the user's activity: neither the login (AuthenticationMiddleware) nor
# the connection to an instance is kept alive by them. An open page sends them by itself: the
# live streams, which the browser opens again on its own, and what the banner events make the
# page read again.
POLLING_ENDPOINTS = frozenset({
    "/session/current",
    "/vyos/events/banners",
    "/vyos/config/diff",
    "/vyos/config/commit-confirm/status",
    "/vyos/config/pending",
    "/vyos/config/pending/diff",
    "/vyos/config/pending/history",
    "/vyos/power/status",
    "/vyos/show/stream",
})
_SITE_OVERVIEW_STREAM = re.compile(r"/vyos/sites/[^/]+/overview/stream")


def is_polling(path: str) -> bool:
    """Whether an open page sends this request by itself (``POLLING_ENDPOINTS`` or a site's overview stream)."""
    return path in POLLING_ENDPOINTS or _SITE_OVERVIEW_STREAM.fullmatch(path) is not None


class SessionMiddleware(BaseHTTPMiddleware):
    """
    Middleware to resolve active VyOS instance for authenticated users.

    After authentication, this middleware:
    1. Checks if user has an active session
    2. Loads instance details from database
    3. Injects instance info into request.state

    Protected routes then read it with ``active_instance(request)`` to know
    which VyOS device the request is for.
    """

    def __init__(self, app):
        super().__init__(app)

    async def _resolve_cookie_instance(self, conn, request: Request, path: str, user_id: str, user_site_role):
        """Resolve the user's single active instance from active_sessions (browser cookie flow)."""
        session = await granted_connection(conn, user_id, user_site_role)

        # If the active session belongs to a different auth session (login from a
        # new device), clear it so the user must reconnect to an instance.
        if session:
            if not session_row_is_of_this_login(session.get("session_token"), request):
                await conn.execute('DELETE FROM active_sessions WHERE "userId" = $1', user_id)
                return None

            # Session tokens match - update activity (skip background polling).
            if not is_polling(path):
                await conn.execute(
                    'UPDATE active_sessions SET "lastActivityAt" = NOW() WHERE "userId" = $1',
                    user_id,
                )
        return session

    async def _resolve_instance_for_user(self, conn, user_id: str, user_site_role, instance_id: str):
        """Resolve a specific instance by id for a token client (``granted_instance``)."""
        return await granted_instance(conn, user_id, user_site_role, instance_id)

    async def dispatch(self, request: Request, call_next):
        """Process the request and resolve active instance."""

        # Skip session resolution for public routes
        path = request.url.path
        public_paths = [
            "/",
            "/docs",
            "/openapi.json",
            "/redoc",
        ]

        # Skip for session management endpoints (they handle their own lookups)
        if path.startswith("/session"):
            return await call_next(request)

        if path in public_paths or path.startswith("/docs"):
            return await call_next(request)

        # Only resolve session for authenticated users
        if not hasattr(request.state, "user") or not request.state.user:
            # No user - authentication middleware will handle this
            return await call_next(request)

        # Get user ID
        user_id = request.state.user["id"]

        # Get database pool from app state
        db_pool: Optional[asyncpg.Pool] = getattr(request.app.state, "db_pool", None)

        if not db_pool:
            # Database not available - continue without instance resolution
            request.state.instance = None
            request.state.site = None
            request.state.org = None
            return await call_next(request)

        # Token clients (e.g. the MCP server) authenticate without a cookie and
        # select their instance explicitly per request.
        is_token_auth = uses_api_token(request)
        # Before the row is read: a change of its settings after this makes the row stale.
        row_read = device_keys.read_time()

        try:
            async with db_pool.acquire() as conn:
                # This middleware CREATES the org context by reading org-scoped
                # tables (instances, sites) to resolve the active instance. That
                # read happens before any org context exists, so under FORCE RLS
                # as the fenced role it would be denied. Run the resolution in a
                # transaction with a temporary operator bypass; every query here
                # is scoped to this user, so the bypass cannot leak other rows.
                async with conn.transaction():
                    await conn.execute(
                        "SELECT set_config('app.is_system_admin', 'true', true)")
                    # Site ADMINs reach every instance; regular users need a grant.
                    user_site_role = await conn.fetchval(
                        "SELECT role FROM users WHERE id = $1",
                        user_id,
                    )
                    # Deployment-operator flag for org-scoped connections
                    # (org_scope.py) — resolved here anyway, so keep it.
                    request.state.user_role = user_site_role

                    if is_token_auth:
                        instance_id = request.headers.get("X-VyOS-Instance-Id")
                        if instance_id:
                            session = await self._resolve_instance_for_user(
                                conn, user_id, user_site_role, instance_id
                            )
                            # Beyond the user's grant, a scoped token may only
                            # reach the instances/sites it was restricted to.
                            if session and not token_allows_instance(
                                request, session["instance_id"], session["site_id"]
                            ):
                                session = None
                        else:
                            # No instance named - downstream read/write handlers
                            # report "no active instance" as for a disconnect.
                            session = None
                    else:
                        session = await self._resolve_cookie_instance(
                            conn, request, path, user_id, user_site_role
                        )

                if session:
                    # User has an active session - inject instance details.
                    request.state.instance = service_instance(session, row_read)
                    request.state.site = {
                        "id": session["site_id"],
                        "name": session["site_name"],
                    }
                    # Org derived from the active instance
                    # (instance -> site -> org); the LEFT JOIN keeps a
                    # pre-migration row resolvable, hence the None guard.
                    request.state.org = (
                        {"id": session["org_id"], "name": session["org_name"]}
                        if session.get("org_id") else None
                    )
                else:
                    # No active session
                    request.state.instance = None
                    request.state.site = None
                    request.state.org = None

        except Exception:
            # Session resolution failed (e.g. transient DB error). Continue
            # with no active instance, but never silently: downstream this
            # surfaces as a spurious "no active instance" 400, and without
            # the log line the real cause is invisible.
            logger.exception("Active-session resolution failed; continuing without an instance")
            request.state.instance = None
            request.state.site = None
            request.state.org = None

        # Continue with the request
        response = await call_next(request)
        return response
