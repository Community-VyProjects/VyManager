"""Reviewed allowlist for the unscoped-connection canary.

Every file that resolves a database connection outside the org_scope
primitives must be listed here with a justification. Any ADDITION to
either list must carry its justification in the PR that makes it —
widening the boundary is a visible, reviewed decision, never a silent
one. The canary also fails on STALE entries (file listed but clean), so
the burn-down list cannot rot.
"""

# Files that legitimately access the pool outside org scoping, forever.
PERMANENT_GLOBAL = {
    "middleware/auth.py":
        "Identity resolution (sessions/users/api_tokens) necessarily "
        "precedes org context; the org is derived FROM the "
        "authenticated user.",
    "middleware/session.py":
        "The resolver that CREATES org context must query "
        "instances/sites to derive it.",
    "app.py":
        "Pool lifecycle and the session-cleanup background task: no "
        "request, no org; deployment-wide janitor by nature.",
    "org_scope.py":
        "The sanctioned primitive itself - every org-scoped "
        "acquisition goes through it.",
    "routers/internal/sso_reconcile.py":
        "Backend-owned SSO grant reconciliation: a deployment-level "
        "system operation triggered by the IdP (SSO is deployment-global "
        "per the RFC), reconciling a user's grants across all their "
        "providers - not an org-scoped user request.",
    "routers/events.py":
        "Background banner poller: no request, no org context - it "
        "iterates every instance with active subscribers, a "
        "deployment-wide system service. It passes db_pool.acquire into "
        "routers/power/power.py get_scheduled_power_status, so that power "
        "status SQL (keyed on the instance id) runs unscoped from the "
        "poller only. The request-path streams in the same file use "
        "org-scoped connections per tick.",
    "revocation_bus.py":
        "Holds one dedicated LISTEN connection for the deployment-wide "
        "revocation channel; no request, no org context by nature.",
    "commit_confirm_state.py":
        "Write-through of the pending commit-confirm per router, keyed by "
        "the router's host:port, which instance rows of several orgs can "
        "share; loaded at startup and written from threadpool workers with "
        "no request context. It reads and writes commit_confirm_sessions "
        "only; loaded rows become the router's pending session, which every "
        "verified row on that router sees without user or instance ids, and "
        "the starter's name only when all those rows share the starter's org.",
    "candidate_state.py":
        "Write-through of the changes staged per router, keyed by the "
        "router's host:port like commit_confirm_state.py and for the same "
        "reason: instance rows of several orgs can share a router, and the "
        "writes come from threadpool workers with no request context. It "
        "reads and writes staged_changes only, through config_candidate.store; "
        "a row sees a router's candidate only after its own credentials "
        "worked against that router.",
    "config_commits.py":
        "The history of staged commits per router, keyed by the router's "
        "host:port like candidate_state.py and for the same reason: instance "
        "rows of several orgs can share a router. It reads and writes "
        "config_commits only. An entry is read for the router of the "
        "request's own verified instance row, needs read on the "
        "configuration, holds no config secret (masked when written), and "
        "names a committer or author only to their own organization.",
    "utils/api_cert.py":
        "Write-through of the certificate pinned for each instance's API, "
        "keyed by the instance id and its endpoint. A pin is made inside a "
        "TLS handshake, on a threadpool worker or the event loop, with no "
        "request context, and all pins are loaded at startup, before any "
        "request. Every write (a pin, a reset's delete) goes through one "
        "ordered queue, so none overtakes another. It reads and writes "
        "api_certificate_pins only. A pin is told or reset (routers/session) "
        "only for an instance the caller's organization owns, checked on an "
        "org-scoped connection first.",
    "rbac_permissions.py":
        "_acquire accepts a Pool on the short-lived /vyos permission "
        "path (the sanctioned request_scoped_conn design); flagged by "
        "the broadened .acquire( marker, reviewed as correct.",
    "routers/console/console.py":
        "getattr(state, 'db_pool') presence check only - every actual "
        "acquisition in the WS handler goes through ws_conn/ws_org_conn.",
    "routers/monitoring/monitoring.py":
        "getattr(state, 'db_pool') presence check only - acquisitions "
        "go through ws_conn/ws_org_conn.",
}

# Files not yet migrated to org-scoped connections. The conversion waves
# have emptied this list: every backend database access now goes through an
# org-scoped connection (org_scope), and the WebSocket surfaces resolve org
# context via ws_org_conn. A new entry here must carry a justification in the
# PR that adds it.
MIGRATION_PENDING = {}
