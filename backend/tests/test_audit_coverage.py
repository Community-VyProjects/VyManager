"""Audit coverage: mutating calls are recorded with what they acted on."""

import asyncio
import base64
import hashlib
import hmac
import json
import os
from types import SimpleNamespace

import pytest

requires_db = pytest.mark.skipif(
    not os.environ.get("DATABASE_URL"),
    reason="audit-coverage test needs DATABASE_URL",
)

SECRET = b"audit-coverage-secret"
ADMIN = "au@cov.test"
CREATED = "audit-cov-org"
CONNECTED = "audit-cov-connected"
OTHER = "audit-cov-other"
PROVIDER = "audit-cov-idp"
CLIENT_SECRET = "idp-client-secret"


def _cookie(token):
    sig = base64.b64encode(
        hmac.new(SECRET, token.encode(), hashlib.sha256).digest()).decode()
    return f"{token}.{sig}"


def _query(sql, *args):
    """The rows of one statement, on a connection of its own."""
    import asyncpg

    async def run():
        conn = await asyncpg.connect(os.environ["DATABASE_URL"])
        try:
            return await conn.fetch(sql, *args)
        finally:
            await conn.close()

    return asyncio.run(run())


def _remove_rows():
    _query("DELETE FROM audit_logs")
    _query("DELETE FROM users WHERE id IN ('u_au', 'u_au2')")
    _query("DELETE FROM sites WHERE id IN ('s_au', 's_other') OR name = 'Audit Cov Site'")
    _query("DELETE FROM organizations WHERE id = ANY($1::text[])", [CREATED, CONNECTED, OTHER])
    _query('DELETE FROM oauth_role_mappings WHERE "providerId" = $1', PROVIDER)
    _query('DELETE FROM oauth_providers WHERE "providerId" = $1', PROVIDER)


def _audited():
    """What each audit row says, oldest first, and every row as one text."""
    rows = _query('SELECT * FROM audit_logs ORDER BY "createdAt"')
    assert {row["userEmail"] for row in rows} <= {ADMIN}
    found = []
    for row in rows:
        details = json.loads(row["details"])
        assert details["success"] is (details["status_code"] < 400)
        assert details["instance_id"] == row["instanceId"]
        found.append((
            row["action"], row["resource"], details["status_code"],
            row["orgId"], row["siteId"], row["instanceId"],
        ))
    return found, str([dict(row) for row in rows])


@pytest.fixture()
def admin(monkeypatch):
    """A client signed in as a System Administrator, a member of the default
    organization, who is connected to a router of another organization."""
    import session_cookie
    from app import app
    from fastapi.testclient import TestClient

    monkeypatch.setattr(session_cookie, "_secret", SECRET)
    _remove_rows()
    _query(
        'INSERT INTO users (id,email,name,role,"emailVerified","createdAt","updatedAt")'
        " VALUES ('u_au',$1,'AU','ADMIN',true,NOW(),NOW()),"
        "('u_au2','au2@cov.test','AU2','VIEWER',true,NOW(),NOW())", ADMIN)
    _query(
        'INSERT INTO organizations (id,name,"createdAt","updatedAt")'
        " VALUES ($1,'Audit Cov Connected',NOW(),NOW()),($2,'Audit Cov Other',NOW(),NOW())",
        CONNECTED, OTHER)
    _query(
        'INSERT INTO org_memberships (id,"userId","orgId","orgRole","createdAt","updatedAt")'
        " VALUES ('om_au','u_au','default','OWNER',NOW(),NOW())")
    _query(
        'INSERT INTO sites (id,name,"orgId","createdAt","updatedAt")'
        " VALUES ('s_au','Audit Cov Connected',$1,NOW(),NOW()),"
        "('s_other','Audit Cov Other',$2,NOW(),NOW())", CONNECTED, OTHER)
    _query(
        'INSERT INTO instances (id,"siteId",name,host,username,password,"createdAt","updatedAt")'
        " VALUES ('i_au','s_au','r','192.0.2.1','v','p',NOW(),NOW()),"
        "('i_other','s_other','other','192.0.2.2','v','p',NOW(),NOW())")
    _query(
        'INSERT INTO sessions (id,token,"userId","expiresAt","createdAt","updatedAt")'
        " VALUES ('s_au','tok_au','u_au',NOW()+interval '1 hour',NOW(),NOW())")
    _query(
        'INSERT INTO active_sessions (id,"userId","instanceId","sessionToken","connectedAt")'
        " VALUES ('as_au','u_au','i_au','tok_au',NOW())")
    try:
        with TestClient(app, raise_server_exceptions=False) as client:
            client.cookies.set("better-auth.session_token", _cookie("tok_au"))
            yield client
    finally:
        _remove_rows()


def _send(client, calls):
    for method, path, body, status in calls:
        answer = client.request(method, path, json=body)
        assert answer.status_code == status, (method, path, answer.text)


@requires_db
def test_a_site_call_is_recorded_under_the_acting_organization(admin):
    _send(admin, [
        ("GET", "/user-management/users", None, 200),  # a read is not audited
        ("POST", "/session/sites", {"name": "Audit Cov Site", "description": "x"}, 201),
    ])
    assert _audited()[0] == [("POST_SESSION", "/session/sites", 201, "default", None, None)]


@requires_db
def test_organization_calls_are_recorded_under_the_changed_organization(admin):
    organization = f"/organizations/{CREATED}"
    member = f"{organization}/members/u_au2"
    calls = [
        ("POST", "/organizations", {"name": "Audit Cov Org"}, 200),
        ("PATCH", organization, {"description": "x"}, 200),
        ("POST", f"{organization}/members", {"userId": "u_au2", "orgRole": "OWNER"}, 200),
        ("PATCH", member, {"orgRole": "MEMBER"}, 409),  # the only owner
        ("DELETE", member, None, 200),
        ("DELETE", organization, None, 200),
    ]
    _send(admin, calls)
    assert _audited()[0] == [
        (f"{method}_ORGANIZATIONS", path, status, CREATED, None, None)
        for method, path, _, status in calls
    ]


@requires_db
def test_a_refused_organization_call_names_no_other_organization(admin):
    """A body that is no JSON is refused before any dependency of the route runs."""
    path = f"/organizations/{CREATED}"
    assert admin.patch(path, content="{").status_code == 422
    assert admin.post("/organizations", content="{").status_code == 422
    assert _audited()[0] == [
        ("PATCH_ORGANIZATIONS", path, 422, CREATED, None, None),
        ("POST_ORGANIZATIONS", "/organizations", 422, None, None, None),
    ]


@requires_db
def test_single_sign_on_calls_are_recorded_under_no_organization(admin):
    provider = f"/oauth-config/{PROVIDER}"
    mappings = f"{provider}/role-mappings"
    calls = [
        ("POST", "/oauth-config", {
            "providerId": PROVIDER, "displayName": "IdP",
            "clientId": "client", "clientSecret": CLIENT_SECRET,
        }, 200),
        ("PUT", provider, {"clientSecret": CLIENT_SECRET}, 200),
        ("PATCH", provider, {"enabled": False}, 200),
        ("POST", mappings, {"claimValue": "admins", "siteRole": "ADMIN"}, 200),
        ("PUT", f"{mappings}/none", {"priority": 1}, 404),
        ("DELETE", f"{mappings}/none", None, 404),
        ("DELETE", provider, None, 200),
    ]
    _send(admin, calls)
    found, text = _audited()
    assert found == [
        (f"{method}_OAUTH-CONFIG", path, status, None, None, None)
        for method, path, _, status in calls
    ]
    assert CLIENT_SECRET not in text


@requires_db
def test_user_and_token_calls_do_not_name_the_connected_router(admin):
    calls = [
        ("DELETE", "/user-management/users/none", None, 404),
        ("DELETE", "/tokens/none", None, 404),
    ]
    _send(admin, calls)
    assert [row[4:] for row in _audited()[0]] == [(None, None)] * 2


@requires_db
def test_a_call_that_names_an_instance_or_site_is_recorded_for_that_one(admin):
    """The administrator is connected to another router the whole time."""
    monitoring = "/vyos/monitoring/instances/i_other"
    calls = [
        ("POST", f"{monitoring}/ssh-host-key/reset", None),
        ("POST", f"{monitoring}/ssh-key/mark-configured", None),
        ("POST", f"{monitoring}/ssh-key/generate", None),
        ("DELETE", f"{monitoring}/ssh-key", None),
        ("PUT", "/session/instances/i_other", {"name": "renamed"}),
        ("PUT", "/session/sites/s_other", {"description": "x"}),
        ("DELETE", "/session/instances/i_other", None),
        ("DELETE", "/session/sites/s_other", None),
    ]
    for method, path, body in calls:
        admin.request(method, path, json=body)
    found, _text = _audited()
    assert [row[:2] for row in found] == [
        (f"{method}_{path.split('/')[2 if path.startswith('/vyos') else 1].upper()}", path)
        for method, path, _ in calls
    ]
    named = (OTHER, "s_other", "i_other")
    assert [row[3:] for row in found] == [named] * 5 + [
        (OTHER, "s_other", None),
        (None, None, "i_other"),  # its row is gone
        (None, "s_other", None),
    ]
    assert [row[2] for row in found[-4:]] == [200, 200, 200, 200]


@requires_db
@pytest.mark.parametrize("named, expected", [
    ({"instance_id": "i_other"}, (OTHER, "s_other", {"id": "i_other", "name": "other"})),
    ({"site_id": "s_other"}, (OTHER, "s_other", {})),
])
def test_a_refused_call_of_another_organization_names_the_row(admin, named, expected):
    """Row-level security hides the row from the caller, not from the audit log."""
    import asyncpg
    from middleware.audit import AuditMiddleware

    role = "vym_audit_cov_role"
    request = SimpleNamespace(
        url=SimpleNamespace(path="/session/"), path_params=named, state=SimpleNamespace())

    async def main():
        conn = await asyncpg.connect(os.environ["DATABASE_URL"])
        transaction = conn.transaction()
        await transaction.start()
        try:
            try:
                async with conn.transaction():
                    await conn.execute(f"CREATE ROLE {role} NOLOGIN")
            except asyncpg.InsufficientPrivilegeError:
                return None
            await conn.execute(f"GRANT USAGE ON SCHEMA public TO {role}")
            await conn.execute(f"GRANT SELECT ON sites, instances TO {role}")
            await conn.execute(f"SET LOCAL ROLE {role}")
            await conn.execute(
                "SELECT set_config('app.org_id', '', true),"
                " set_config('app.is_system_admin', 'false', true)")
            acted_on = await AuditMiddleware._acted_on(conn, request)
            return acted_on, await conn.fetchval("SELECT COUNT(*) FROM sites")
        finally:
            await transaction.rollback()  # the role goes with it
            await conn.close()

    found = asyncio.run(main())
    if found is None:
        pytest.skip("no privilege to CREATE ROLE for the row-level security case")
    assert found == (expected, 0)  # and the bypass ended with the lookup


@requires_db
def test_a_router_call_names_the_connected_router(admin):
    path = "/vyos/no-such-feature/batch"
    _send(admin, [("POST", path, {}, 404)])
    assert _audited()[0] == [
        ("POST_NO-SUCH-FEATURE", path, 404, CONNECTED, "s_au", "i_au"),
    ]


@requires_db
def test_a_call_that_fails_in_its_handler_is_recorded(admin, monkeypatch):
    from routers.organizations import organizations

    async def fail(*_args):
        raise RuntimeError("handler failed")

    monkeypatch.setattr(organizations, "_require_org", fail)
    path = f"/organizations/{CONNECTED}"
    _send(admin, [("PATCH", path, {"description": "x"}, 500)])
    assert _audited()[0] == [("PATCH_ORGANIZATIONS", path, 500, CONNECTED, None, None)]


@requires_db
def test_a_failed_audit_insert_does_not_undo_the_change(admin, monkeypatch):
    from middleware import audit

    # PostgreSQL refuses this as jsonb, which aborts the transaction it is in.
    monkeypatch.setattr(audit, "json", SimpleNamespace(dumps=lambda _details: "not json"))
    _send(admin, [("PATCH", f"/organizations/{CONNECTED}", {"description": "kept"}, 200)])
    assert _audited()[0] == []
    rows = _query("SELECT description FROM organizations WHERE id = $1", CONNECTED)
    assert [row["description"] for row in rows] == ["kept"]


@requires_db
def test_two_owners_cannot_be_demoted_at_once(admin):
    """The second check waits for the first demotion, then sees one owner left."""
    import asyncpg
    from routers.organizations.organizations import _would_orphan_owner

    _query(
        'INSERT INTO org_memberships (id,"userId","orgId","orgRole","createdAt","updatedAt")'
        " VALUES ('om_a','u_au',$1,'OWNER',NOW(),NOW()),"
        "('om_b','u_au2',$1,'OWNER',NOW(),NOW())", CONNECTED)

    async def main():
        first = await asyncpg.connect(os.environ["DATABASE_URL"])
        second = await asyncpg.connect(os.environ["DATABASE_URL"])

        async def demote_other():
            async with second.transaction():
                return await _would_orphan_owner(second, CONNECTED, "u_au2")

        waiting = None
        try:
            async with first.transaction():
                assert not await _would_orphan_owner(first, CONNECTED, "u_au")
                waiting = asyncio.create_task(demote_other())
                await asyncio.wait([waiting], timeout=0.5)
                assert not waiting.done()
                await first.execute(
                    "UPDATE org_memberships SET \"orgRole\" = 'MEMBER' WHERE id = 'om_a'")
            assert await asyncio.wait_for(waiting, 10)
        finally:
            if waiting is not None:
                waiting.cancel()
            await first.close()
            await second.close()

    asyncio.run(main())
