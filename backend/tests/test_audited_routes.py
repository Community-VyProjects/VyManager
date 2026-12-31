"""Every route that changes something is in the audit log, or is named here as one that is not."""

from starlette.requests import Request

from app import app
from middleware.audit import AuditMiddleware
from tests.backend_routes import UNSAFE_METHODS, backend_routes

NOT_AUDITED = {
    # A user's own page layout.
    ("POST", "/dashboard/layout"),
    ("PUT", "/user/table-layouts/{key}"),
    ("DELETE", "/user/table-layouts/{key}"),
    # Called by the frontend with a shared secret: no signed-in user to record.
    ("POST", "/internal/sso-reconcile"),
}


def _is_audited(method: str, path: str) -> bool:
    request = Request({"type": "http", "method": method, "path": path, "headers": []})
    return AuditMiddleware(app)._should_audit(request)


def test_every_changing_route_is_audited_or_listed():
    not_audited = {
        (method, path)
        for method, path in backend_routes()
        if method in UNSAFE_METHODS and not _is_audited(method, path)
    }
    assert not_audited == NOT_AUDITED
