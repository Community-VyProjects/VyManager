"""The users of user management: the instances their grants reach, and the email an edit saves."""

import asyncio
import base64
import hashlib
import hmac
import os

import pytest

requires_db = pytest.mark.skipif(
    not os.environ.get("DATABASE_URL"),
    reason="user list test needs DATABASE_URL")

SECRET = b"user-list-secret"

INSTANCES = {"uc_a": ["uc_a1", "uc_a2", "uc_a3"], "uc_b": ["uc_b1", "uc_b2"], "uc_empty": []}

# user: (granted sites, granted instances, instances the grants reach)
GRANTS = {
    "uc_none": ([], [], 0),
    "uc_instance": ([], ["uc_a1"], 1),
    "uc_site": (["uc_a"], [], 3),
    "uc_overlap": (["uc_a"], ["uc_a1"], 3),
    "uc_mixed": (["uc_a"], ["uc_b1"], 4),
    "uc_two_sites": (["uc_a", "uc_b"], [], 5),
    "uc_empty_site": (["uc_empty"], [], 0),
}


async def _cleanup(conn):
    await conn.execute("DELETE FROM users WHERE id LIKE 'uc\\_%'")
    await conn.execute("DELETE FROM sites WHERE id LIKE 'uc\\_%'")


async def _seed(conn):
    await _cleanup(conn)
    for site, instances in INSTANCES.items():
        await conn.execute(
            'INSERT INTO sites (id,name,"orgId","updatedAt") VALUES ($1,$1,\'default\',NOW())', site)
        for instance in instances:
            await conn.execute(
                'INSERT INTO instances (id,"siteId",name,host,username,password,"updatedAt")'
                " VALUES ($1,$2,$1,'192.0.2.1','vyos','enc-placeholder',NOW())", instance, site)
    for user, role in [("uc_admin", "ADMIN"), *((user, "VIEWER") for user in GRANTS)]:
        await conn.execute(
            'INSERT INTO users (id,email,name,role,"emailVerified","createdAt","updatedAt")'
            " VALUES ($1,$1 || '@t.test',$1,$2,true,NOW(),NOW())", user, role)
    await conn.execute(
        'INSERT INTO sessions (id,token,"userId","expiresAt","createdAt","updatedAt")'
        " VALUES ('uc_s','uc_token','uc_admin',NOW()+interval '1 h',NOW(),NOW())")
    for user, (sites, instances, _) in GRANTS.items():
        for site, instance in [*((s, None) for s in sites), *((None, i) for i in instances)]:
            await conn.execute(
                'INSERT INTO user_instance_roles (id,"userId","siteId","instanceId",role,"updatedAt","assignedBy")'
                " VALUES (gen_random_uuid()::text,$1,$2,$3,'VIEWER',NOW(),'uc_admin')", user, site, instance)


@pytest.fixture
def client(monkeypatch):
    """The app with the seeded users, called as their administrator."""
    import asyncpg
    import session_cookie
    from app import app
    from fastapi.testclient import TestClient

    monkeypatch.setattr(session_cookie, "_secret", SECRET)

    async def run(step):
        conn = await asyncpg.connect(os.environ["DATABASE_URL"])
        try:
            await step(conn)
        finally:
            await conn.close()

    signature = base64.b64encode(hmac.new(SECRET, b"uc_token", hashlib.sha256).digest()).decode()
    asyncio.run(run(_seed))
    try:
        with TestClient(app) as test_client:
            test_client.cookies.set("better-auth.session_token", f"uc_token.{signature}")
            yield test_client
    finally:
        asyncio.run(run(_cleanup))


@requires_db
def test_instance_count_covers_whole_site_grants(client):
    users = client.get("/user-management/users").json()
    # One row per user, however many instances the grants join to.
    shown = [(user["id"], user["instance_count"]) for user in users if user["id"] in GRANTS]
    assert sorted(shown) == sorted((user, reached) for user, (_, _, reached) in GRANTS.items())


@requires_db
def test_an_edit_saves_the_email_in_the_case_the_sign_in_looks_up(client):
    def edit(user, email):
        return client.put(f"/user-management/users/{user}", json={"email": email})

    saved = edit("uc_none", "Jane.Doe@Example.com")
    assert (saved.status_code, saved.json()["email"]) == (200, "jane.doe@example.com")
    # Another user's email is taken in any letter case; the user's own is not.
    taken = edit("uc_site", "JANE.DOE@example.com")
    assert (taken.status_code, taken.json()["detail"]) == (400, "Email already exists")
    assert edit("uc_none", "JANE.DOE@example.com").json()["email"] == "jane.doe@example.com"


@requires_db
def test_a_refused_email_is_answered_with_a_list_that_names_the_field(client):
    # What the user form's `saveRefusalKey` reads.
    refused = client.put("/user-management/users/uc_none", json={"email": "jane@lab.local"})
    assert refused.status_code == 422
    assert [item["loc"][-1] for item in refused.json()["detail"]] == ["email"]
