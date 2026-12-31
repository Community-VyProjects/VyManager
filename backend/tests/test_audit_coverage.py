"""Audit coverage: mutating admin calls are recorded with context columns."""

import asyncio
import base64
import hashlib
import hmac
import os

import pytest

requires_db = pytest.mark.skipif(
    not os.environ.get("DATABASE_URL"),
    reason="audit-coverage test needs DATABASE_URL",
)

SECRET = b"audit-coverage-secret"


ADMIN = "au@cov.test"
ORGANIZATION = "audit-cov-org"
PROVIDER = "audit-cov-idp"


def _cookie(token):
    sig = base64.b64encode(
        hmac.new(SECRET, token.encode(), hashlib.sha256).digest()).decode()
    return f"{token}.{sig}"


@requires_db
def test_admin_mutation_audited_with_context(monkeypatch):
    import asyncpg
    import session_cookie
    from fastapi.testclient import TestClient

    monkeypatch.setattr(session_cookie, "_secret", SECRET)
    db = os.environ["DATABASE_URL"]

    async def seed():
        conn = await asyncpg.connect(db)
        await conn.execute("DELETE FROM audit_logs")
        await conn.execute("DELETE FROM users WHERE id = 'u_au'")
        await conn.execute(
            "INSERT INTO users (id,email,name,role,\"emailVerified\","
            "\"createdAt\",\"updatedAt\") VALUES "
            "('u_au','au@cov.test','AU','ADMIN',true,NOW(),NOW())")
        await conn.execute(
            "INSERT INTO org_memberships (id,\"userId\",\"orgId\",\"orgRole\","
            "\"createdAt\",\"updatedAt\") VALUES "
            "('om_au','u_au','default','OWNER',NOW(),NOW())")
        await conn.execute(
            "INSERT INTO sessions (id,token,\"userId\",\"expiresAt\","
            "\"createdAt\",\"updatedAt\") VALUES "
            "('s_au','tok_au','u_au',NOW()+interval '1 hour',NOW(),NOW())")
        await conn.close()

    async def fetch_audit():
        conn = await asyncpg.connect(db)
        rows = await conn.fetch(
            'SELECT action, resource, "userEmail", "orgId"'
            ' FROM audit_logs ORDER BY "createdAt"')
        gets = await conn.fetchval(
            "SELECT COUNT(*) FROM audit_logs WHERE action LIKE 'GET%'")
        await conn.close()
        return rows, gets

    async def cleanup():
        conn = await asyncpg.connect(db)
        await conn.execute("DELETE FROM users WHERE id = 'u_au'")
        await conn.execute("DELETE FROM sites WHERE name = 'Audit Cov Site'")
        await conn.close()

    from app import app
    asyncio.run(seed())
    try:
        with TestClient(app) as client:
            client.cookies.set("better-auth.session_token", _cookie("tok_au"))
            client.get("/user-management/users")          # read -> not audited
            r = client.post("/session/sites",
                            json={"name": "Audit Cov Site", "description": "x"})
            assert r.status_code == 201
        rows, gets = asyncio.run(fetch_audit())
        assert gets == 0, "GET requests must not be audited"
        actions = {r["action"] for r in rows}
        assert "POST_SESSION" in actions
        site_row = next(r for r in rows if r["resource"] == "/session/sites")
        assert site_row["userEmail"] == "au@cov.test"
        assert site_row["orgId"] == "default"
    finally:
        asyncio.run(cleanup())


async def _remove_admin_calls_rows(conn):
    await conn.execute("DELETE FROM audit_logs")
    await conn.execute("DELETE FROM users WHERE id IN ('u_au', 'u_au2')")
    await conn.execute("DELETE FROM organizations WHERE id = $1", ORGANIZATION)
    await conn.execute(
        'DELETE FROM oauth_role_mappings WHERE "providerId" = $1', PROVIDER)
    await conn.execute(
        'DELETE FROM oauth_providers WHERE "providerId" = $1', PROVIDER)


@pytest.fixture()
def admin_calls(monkeypatch):
    """Sends a list of (method, path, body, expected status) as a System
    Administrator of the default organization; returns (action, resource,
    organization) of each row the audit log got."""
    import asyncpg
    import session_cookie
    from app import app
    from fastapi.testclient import TestClient

    monkeypatch.setattr(session_cookie, "_secret", SECRET)
    db = os.environ["DATABASE_URL"]

    async def seed():
        conn = await asyncpg.connect(db)
        await _remove_admin_calls_rows(conn)
        await conn.execute(
            'INSERT INTO users (id,email,name,role,"emailVerified",'
            '"createdAt","updatedAt") VALUES '
            "('u_au',$1,'AU','ADMIN',true,NOW(),NOW()),"
            "('u_au2','au2@cov.test','AU2','VIEWER',true,NOW(),NOW())", ADMIN)
        await conn.execute(
            'INSERT INTO org_memberships (id,"userId","orgId","orgRole",'
            '"createdAt","updatedAt") VALUES '
            "('om_au','u_au','default','OWNER',NOW(),NOW())")
        await conn.execute(
            'INSERT INTO sessions (id,token,"userId","expiresAt",'
            '"createdAt","updatedAt") VALUES '
            "('s_au','tok_au','u_au',NOW()+interval '1 hour',NOW(),NOW())")
        await conn.close()

    async def rows():
        conn = await asyncpg.connect(db)
        found = await conn.fetch(
            'SELECT action, resource, "userEmail", "orgId"'
            ' FROM audit_logs ORDER BY "createdAt"')
        await conn.close()
        return found

    async def cleanup():
        conn = await asyncpg.connect(db)
        await _remove_admin_calls_rows(conn)
        await conn.close()

    def send(calls):
        with TestClient(app) as client:
            client.cookies.set("better-auth.session_token", _cookie("tok_au"))
            for method, path, body, status in calls:
                answer = client.request(method, path, json=body)
                assert answer.status_code == status, (method, path, answer.text)
        found = asyncio.run(rows())
        assert {row["userEmail"] for row in found} == {ADMIN}
        return [(row["action"], row["resource"], row["orgId"]) for row in found]

    asyncio.run(seed())
    yield send
    asyncio.run(cleanup())


@requires_db
def test_organization_changes_are_recorded_under_the_changed_organization(admin_calls):
    organization = f"/organizations/{ORGANIZATION}"
    member = f"{organization}/members/u_au2"
    calls = [
        ("POST", "/organizations", {"name": "Audit Cov Org"}, 200),
        ("PATCH", organization, {"description": "x"}, 200),
        ("POST", f"{organization}/members", {"userId": "u_au2", "orgRole": "OWNER"}, 200),
        # Refused: the only owner.
        ("PATCH", member, {"orgRole": "MEMBER"}, 409),
        ("DELETE", member, None, 200),
        ("DELETE", organization, None, 200),
    ]
    assert admin_calls(calls) == [
        (f"{method}_ORGANIZATIONS", path, ORGANIZATION) for method, path, _, _ in calls
    ]


@requires_db
def test_single_sign_on_changes_are_recorded(admin_calls):
    provider = f"/oauth-config/{PROVIDER}"
    calls = [
        ("POST", "/oauth-config", {
            "providerId": PROVIDER, "displayName": "IdP",
            "clientId": "client", "clientSecret": "idp-client-secret",
        }, 200),
        ("PUT", provider, {"scopes": "openid"}, 200),
        ("PATCH", provider, {"enabled": False}, 200),
        ("POST", f"{provider}/role-mappings",
         {"claimValue": "admins", "siteRole": "ADMIN"}, 200),
        ("PUT", f"{provider}/role-mappings/none", {"priority": 1}, 404),
        ("DELETE", f"{provider}/role-mappings/none", None, 404),
        ("DELETE", provider, None, 200),
    ]
    assert admin_calls(calls) == [
        (f"{method}_OAUTH-CONFIG", path, "default") for method, path, _, _ in calls
    ]
