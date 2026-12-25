"""GET /user-management/users: the instances each user's grants reach."""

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


@requires_db
def test_instance_count_covers_whole_site_grants(monkeypatch):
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
        with TestClient(app) as client:
            client.cookies.set("better-auth.session_token", f"uc_token.{signature}")
            users = client.get("/user-management/users").json()
        # One row per user, however many instances the grants join to.
        shown = [(user["id"], user["instance_count"]) for user in users if user["id"] in GRANTS]
        assert sorted(shown) == sorted((user, reached) for user, (_, _, reached) in GRANTS.items())
    finally:
        asyncio.run(run(_cleanup))
