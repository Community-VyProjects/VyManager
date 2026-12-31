"""
Audit Middleware

Records the mutating API calls of a signed-in user into the audit_logs table for
attribution: those to a router, and those of the admin surface.
Runs inner to AuthenticationMiddleware and SessionMiddleware, so request.state
already carries the resolved user, active instance, and (for non-cookie clients)
the API token provenance.

Design notes:
- Only mutating methods under AUDITED_PREFIXES are audited; reads are skipped to
  avoid noise. A new router with a mutating route goes into that list, or into the
  exceptions of tests/test_audited_routes.py.
- The request body is never consumed here, so the batch handlers are unaffected.
  Field-level operation capture is intentionally deferred to a later enhancement.
- A refused or failed call is recorded too, with its status code.
- Audit logging must never break the underlying request: any failure is swallowed
  and logged, and the original response is always returned.
"""

import json
from typing import Any, Dict, Optional, Tuple

from middleware.session import active_instance, uses_api_token
from org_scope import operator_bypass, request_scoped_conn
import logging
from starlette.middleware.base import BaseHTTPMiddleware

logger = logging.getLogger(__name__)


class AuditMiddleware(BaseHTTPMiddleware):
    AUDITED_METHODS = {"POST", "PUT", "PATCH", "DELETE"}

    # The calls to a router, plus the admin surface: site/instance/connection/
    # login/backup, user/grant, token, organization/membership, and single
    # sign-on provider/role mapping.
    AUDITED_PREFIXES = (
        "/vyos/",
        "/session/",
        "/user-management",
        "/tokens",
        "/organizations",
        "/oauth-config",
    )

    def _should_audit(self, request) -> bool:
        if request.method not in self.AUDITED_METHODS:
            return False
        path = request.url.path
        return any(path.startswith(p) for p in self.AUDITED_PREFIXES)

    @staticmethod
    def _feature_from_path(path: str) -> str:
        # "/vyos/nat/batch" -> "nat"; "/vyos/firewall/ipv4/batch" -> "firewall";
        # "/tokens" -> "tokens"; "/user-management/users" -> "user-management".
        parts = [p for p in path.split("/") if p]
        if not parts:
            return "unknown"
        if parts[0] == "vyos":
            return parts[1] if len(parts) >= 2 else "unknown"
        return parts[0]

    async def dispatch(self, request, call_next):
        if not self._should_audit(request):
            return await call_next(request)

        try:
            response = await call_next(request)
        except Exception:
            # Answered with 500 further out. The handler may have changed something first.
            await self._record_or_log(request, 500)
            raise
        await self._record_or_log(request, response.status_code)
        return response

    async def _record_or_log(self, request, status_code: int) -> None:
        try:
            await self._record(request, status_code)
        except Exception:
            # Never let auditing break the request it is recording.
            logger.warning("Audit logging failed for %s %s", request.method, request.url.path)

    @staticmethod
    async def _acted_on(conn, request) -> Tuple[Optional[str], Optional[str], Dict[str, Any]]:
        """The organization's id, the site's id and the instance (id, name) a call acted on.

        What the path names comes first. The connected instance counts only for
        the other calls to a router: SessionMiddleware resolves it on most of
        the admin surface too, where the call does not act on it.
        """
        path = request.url.path
        state = request.state
        named = request.path_params
        connected_org = (getattr(state, "org", None) or {}).get("id")
        if path.startswith("/organizations"):
            # The organization that is changed, not the one the caller is in.
            return named.get("organization_id") or getattr(state, "created_org_id", None), None, {}
        if path.startswith("/oauth-config"):
            # Single sign-on belongs to the deployment, not to an organization.
            return None, None, {}
        # A row that is not found never existed, or was removed by this call. The
        # organization it was in is then not known: the caller's may be another.
        if "instance_id" in named:
            instance_id = named["instance_id"]
            async with operator_bypass(conn):
                row = await conn.fetchrow(
                    'SELECT i.name, i."siteId" AS site_id, s."orgId" AS org_id'
                    ' FROM instances i JOIN sites s ON i."siteId" = s.id WHERE i.id = $1',
                    instance_id,
                )
            if row is None:
                return None, None, {"id": instance_id}
            return row["org_id"], row["site_id"], {"id": instance_id, "name": row["name"]}
        if "site_id" in named:
            site_id = named["site_id"]
            async with operator_bypass(conn):
                org_id = await conn.fetchval('SELECT "orgId" FROM sites WHERE id = $1', site_id)
            return org_id, site_id, {}
        if path.startswith("/vyos/"):
            site = getattr(state, "site", None) or {}
            return connected_org, site.get("id"), active_instance(request) or {}
        # org_conn_admin's acting org; unset when the call ended before it ran.
        return getattr(state, "acting_org_id", None) or connected_org, None, {}

    async def _record(self, request, status_code: int) -> None:
        user = getattr(request.state, "user", None)
        if not user:
            # A public path, or a restore onto an empty system: there is no
            # identity to attribute, so there is nothing to record.
            return

        path = request.url.path
        feature = self._feature_from_path(path)
        ip = request.client.host if request.client else None
        user_agent = request.headers.get("user-agent")

        # A failure here is swallowed by _record_or_log, an unavailable database
        # included. The handler's transaction may still be open and is then the
        # one used: the savepoint keeps a failed statement from undoing its change.
        async with request_scoped_conn(request) as conn, conn.transaction():
            org_id, site_id, instance = await self._acted_on(conn, request)
            details = {
                "method": request.method,
                "path": path,
                "status_code": status_code,
                "success": status_code < 400,
                "auth_method": "api_token" if uses_api_token(request) else "session",
                "api_token_id": getattr(request.state, "api_token_id", None),
                "instance_id": instance.get("id"),
                "instance_name": instance.get("name"),
            }
            await conn.execute(
                """
                INSERT INTO audit_logs
                    (id, "userId", "userEmail", action, resource, details,
                     "ipAddress", "userAgent", "orgId", "siteId", "instanceId",
                     "createdAt")
                VALUES (gen_random_uuid()::text, $1, $2, $3, $4, $5::jsonb, $6,
                        $7, $8, $9, $10, NOW())
                """,
                user["id"],
                user.get("email") or "",
                f"{request.method}_{feature.upper()}",
                path,
                json.dumps(details),
                ip,
                user_agent,
                org_id,
                site_id,
                instance.get("id"),
            )
