"""Requests with an API token of a system administrator to the routes that change accounts.

The token has every right its owner has. What it is refused, and that nothing changed, is
asked over HTTP: which routes those are is in ``tests/test_token_account_routes.py``.
"""

import asyncio
import os

import pytest

from conftest import IDS, as_user
from tests.test_token_account_routes import BROWSER_ONLY

REFUSED = "An API token cannot do this. Sign in to VyManager in a browser."

ACCOUNT_TABLES = (
    "users", "accounts", "sessions", "api_tokens", "organizations", "org_memberships",
    "user_instance_roles", "user_feature_permissions", "oauth_providers", "oauth_role_mappings",
)


def _stored():
    """Every account row, without the times a sign-in itself notes."""
    import asyncpg

    async def read():
        conn = await asyncpg.connect(os.environ["DATABASE_URL"])
        try:
            return {
                table: sorted(
                    row[0] for row in await conn.fetch(
                        f"SELECT (to_jsonb(t) - 'lastUsedAt' - 'lastActivityAt')::text FROM {table} t"))
                for table in ACCOUNT_TABLES
            }
        finally:
            await conn.close()

    return asyncio.run(read())


@pytest.fixture
def token_client(adversarial_world):
    """Sends a request with a token made for ``sys``, and with no cookie."""
    def client(**limits):
        made = as_user(adversarial_world, "sys").post("/tokens", json={"name": "adv-token", **limits})
        assert made.status_code == 200
        adversarial_world.cookies.clear()
        headers = {"Authorization": f"Bearer {made.json()['token']}"}
        return lambda method, path, **sent: adversarial_world.request(method, path, headers=headers, **sent)

    yield client
    adversarial_world.cookies.clear()


@pytest.mark.parametrize("limits", [
    {},
    {"expires_in_days": 1, "allowed_instance_ids": [IDS["instance_a"]]},
], ids=["unlimited", "limited"])
def test_a_token_changes_no_account(token_client, limits):
    send = token_client(**limits)
    before = _stored()
    ids = {
        "token_id": "t", "user_id": "adv_a_member", "assignment_id": IDS["grant_b"],
        "organization_id": IDS["org_a"], "provider_id": "p", "mapping_id": "m",
    }
    for method, path in sorted(BROWSER_ONLY):
        answer = send(method, path.format(**ids))
        assert (answer.status_code, answer.json()) == (403, {"detail": REFUSED}), (method, path)
    assert _stored() == before


def test_a_token_cannot_raise_a_users_role_or_grant_an_instance(token_client):
    """The complete requests an administrator's browser would send."""
    send = token_client(allowed_instance_ids=[IDS["instance_a"]])
    before = _stored()
    for method, path, body in [
        ("PUT", "/user-management/users/adv_a_member", {"site_role": "ADMIN"}),
        ("POST", "/user-management/assignments",
         {"user_id": "adv_a_member", "instance_ids": [IDS["instance_b"]], "role": "ADMIN"}),
        ("POST", "/tokens", {"name": "adv-child"}),
    ]:
        assert send(method, path, json=body).status_code == 403, path
    assert _stored() == before


def test_only_a_token_without_limits_exports_a_backup(token_client):
    body = {"passphrase": "a long passphrase"}
    for limits in ({"allowed_instance_ids": [IDS["instance_a"]]}, {"allowed_site_ids": [IDS["site_a"]]}):
        refused = token_client(**limits)("POST", "/session/backup", json=body)
        assert refused.status_code == 403
        assert "limited to some instances or sites" in refused.json()["detail"]
    exported = token_client()("POST", "/session/backup", json=body)
    assert exported.status_code == 200
    assert exported.headers["content-type"] == "application/octet-stream"


def test_the_browser_of_the_owner_still_manages_tokens(adversarial_world):
    browser = as_user(adversarial_world, "a_member")
    made = browser.post("/tokens", json={"name": "adv-own"})
    assert made.status_code == 200
    assert browser.delete(f"/tokens/{made.json()['metadata']['id']}").status_code == 200
