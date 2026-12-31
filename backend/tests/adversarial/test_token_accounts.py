"""Requests with an API token of a system administrator to the routes that are not about one router.

The token has every right its owner has. What it is refused, and that nothing changed, is
asked over HTTP: which routes those are is in ``tests/test_token_account_routes.py``.
"""

import asyncio
import os

import pytest

from conftest import IDS, as_user
from routers.site_updates import site_updates
from tests.test_token_account_routes import BROWSER_ONLY, NOT_LIMITED

REFUSED = "An API token cannot do this. Sign in to VyManager in a browser."
LIMITED = "This API token is limited to some instances or sites and cannot do this."

LIMITS = [{"allowed_instance_ids": [IDS["instance_a"]]}, {"allowed_site_ids": [IDS["site_a"]]}]

ACCOUNT_TABLES = (
    "users", "accounts", "sessions", "api_tokens", "organizations", "org_memberships",
    "user_instance_roles", "user_feature_permissions", "oauth_providers", "oauth_role_mappings",
    "sites", "instances",
)


def _stored():
    """Every row of an account, a site or an instance, without the times a sign-in itself notes."""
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

        def send(method, path, instance=None, **sent):
            named = {"X-VyOS-Instance-Id": instance} if instance else {}
            return adversarial_world.request(method, path, headers={**headers, **named}, **sent)

        return send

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
        "organization_id": IDS["org_a"], "provider_id": "p", "mapping_id": "m", "site_id": IDS["site_a"],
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
    for limits in LIMITS:
        refused = token_client(**limits)("POST", "/session/backup", json=body)
        assert refused.status_code == 403
        assert "limited to some instances or sites" in refused.json()["detail"]
    exported = token_client()("POST", "/session/backup", json=body)
    assert exported.status_code == 200
    assert exported.headers["content-type"] == "application/octet-stream"


@pytest.mark.parametrize("limits", LIMITS, ids=["instance", "site"])
def test_a_limited_token_reaches_no_deployment_wide_route(token_client, limits):
    """Not for the site and the instance it is limited to either."""
    send = token_client(**limits)
    before = _stored()
    ids = {
        "user_id": "adv_a_member", "organization_id": IDS["org_a"], "provider_id": "p",
        "site_id": IDS["site_a"], "instance_id": IDS["instance_a"],
    }
    for method, path in sorted(NOT_LIMITED):
        answer = send(method, path.format(**ids))
        assert (answer.status_code, answer.json()) == (403, {"detail": LIMITED}), (method, path)
    assert send("PUT", f"/session/instances/{IDS['instance_a']}", json={"name": "renamed"}).status_code == 403
    assert _stored() == before


@pytest.mark.parametrize("limits", LIMITS, ids=["instance", "site"])
def test_a_limited_token_lists_only_what_it_is_limited_to(token_client, limits):
    send = token_client(**limits)
    assert [site["id"] for site in send("GET", "/session/sites").json()] == [IDS["site_a"]]
    organizations = send("GET", "/session/organizations").json()
    assert [org["id"] for org in organizations["organizations"]] == [IDS["org_a"]]
    assert organizations["org_ui_visible"] is False
    assert [i["id"] for i in send("GET", f"/session/sites/{IDS['site_a']}/instances").json()] == [IDS["instance_a"]]
    assert send("GET", f"/session/sites/{IDS['site_b']}/instances").json() == []


def test_a_token_limited_to_an_instance_does_not_reach_its_neighbour(token_client, monkeypatch):
    """The list of the site, and the update check that contacts every router of it."""
    contacted = []

    def check(instance, _row_read):
        contacted.append(instance["instance_id"])
        return site_updates.InstanceUpdateStatus(status="ok", **site_updates._described(instance))

    monkeypatch.setattr(site_updates, "_check_one_instance", check)
    unlimited = token_client()
    made = unlimited("POST", "/session/instances", json={
        "site_id": IDS["site_a"], "name": "adv-router-a2", "host": "192.0.2.33", "api_key": "k", "vyos_version": "1.5",
    })
    assert made.status_code == 201
    instances = f"/session/sites/{IDS['site_a']}/instances"
    assert len(unlimited("GET", instances).json()) == 2
    both = {IDS["instance_a"], made.json()["id"]}
    for limits, reached in zip(LIMITS, ({IDS["instance_a"]}, both)):
        send = token_client(**limits)
        assert {i["id"] for i in send("GET", instances).json()} == reached
        contacted.clear()
        updates = send(
            "GET", f"/vyos/sites/{IDS['site_a']}/updates?refresh=true", instance=IDS["instance_a"]).json()
        assert {i["instance_id"] for i in updates["instances"]} == set(contacted) == reached
        assert updates["total"] == len(reached)
    assert unlimited("DELETE", f"/session/instances/{made.json()['id']}").status_code == 200


def test_the_lists_of_a_member_stay_within_the_limits_of_the_token(adversarial_world):
    """The owner's grants and the token's limits both hold."""
    browser = as_user(adversarial_world, "a_member")
    tokens = [
        browser.post("/tokens", json={"name": "adv-own", **limits}).json()["token"]
        for limits in ({}, LIMITS[0], {"allowed_site_ids": [IDS["site_b"]]})
    ]
    adversarial_world.cookies.clear()
    seen = [
        [site["id"] for site in adversarial_world.get(
            "/session/sites", headers={"Authorization": f"Bearer {token}"}).json()]
        for token in tokens
    ]
    assert seen == [[IDS["site_a"]], [IDS["site_a"]], []]


def test_a_token_without_limits_still_reads_and_writes(token_client):
    send = token_client()
    assert {IDS["site_a"], IDS["site_b"]} <= {site["id"] for site in send("GET", "/session/sites").json()}
    for path in ("/session/organizations", "/user-management/users", "/organizations", "/oauth-config", "/tokens"):
        assert send("GET", path).status_code == 200, path
    renamed = send("PUT", f"/session/instances/{IDS['instance_a']}", json={"name": "adv-renamed"})
    assert renamed.status_code == 200


def test_another_address_takes_the_api_key(token_client):
    send = token_client()
    path = f"/session/instances/{IDS['instance_a']}"
    before = _stored()
    refused = send("PUT", path, json={"host": "198.51.100.9"})
    assert refused.status_code == 400
    assert "API key" in refused.json()["detail"]
    assert _stored() == before
    assert send("PUT", path, json={"host": "198.51.100.9", "api_key": "new"}).json()["host"] == "198.51.100.9"


def test_the_browser_of_the_owner_still_manages_tokens(adversarial_world):
    browser = as_user(adversarial_world, "a_member")
    made = browser.post("/tokens", json={"name": "adv-own"})
    assert made.status_code == 200
    assert browser.delete(f"/tokens/{made.json()['metadata']['id']}").status_code == 200
