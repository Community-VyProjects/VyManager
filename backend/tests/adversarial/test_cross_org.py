"""Cross-organization negatives and org-role semantics.

- Plain assertions: invariants that hold with enforcement off (today's
  default) and must keep holding through every step of the organization
  work. A regression here is a broken build, full stop.

- Enforcement-on assertions: the org-role semantics that activate under
  ORG_ENFORCEMENT. Each turns the flag on for the request and asserts the
  enforced behavior directly (no longer xfail placeholders — the
  enforcement path has landed and is proven by the FORCE-RLS rehearsal).
"""

import asyncio
import os

import pytest

from conftest import IDS, USERS, as_user

pytestmark = pytest.mark.usefixtures("adversarial_world")


# ---------------------------------------------------------------------------
# Invariants that must hold today and forever
# ---------------------------------------------------------------------------

def test_member_site_listing_never_crosses_the_org_boundary(adversarial_world):
    response = as_user(adversarial_world, "a_member").get("/session/sites")
    assert response.status_code == 200
    site_ids = [s["id"] for s in response.json()]
    assert IDS["site_b"] not in site_ids
    assert site_ids == [IDS["site_a"]]


def test_member_cannot_connect_to_foreign_org_instance(adversarial_world):
    response = as_user(adversarial_world, "a_member").post(
        "/session/connect", json={"instance_id": IDS["instance_b"]})
    assert response.status_code == 404


def test_explicit_org_param_rejects_non_members(adversarial_world):
    # Uniform 404 (same as a nonexistent org) so org ids cannot be
    # enumerated by non-members.
    response = as_user(adversarial_world, "a_member").get(
        "/session/sites", params={"org_id": IDS["org_b"]})
    assert response.status_code == 404


def test_explicit_org_param_rejects_unknown_org(adversarial_world):
    response = as_user(adversarial_world, "a_member").get(
        "/session/sites", params={"org_id": "adv_no_such_org"})
    assert response.status_code == 404


def test_member_cannot_delete_foreign_org_assignment(adversarial_world):
    response = as_user(adversarial_world, "a_member").delete(
        f"/user-management/assignments/{IDS['grant_b']}")
    assert response.status_code == 403
    # the grant must still exist: org-B member still sees their site
    check = as_user(adversarial_world, "b_member").get("/session/sites")
    assert [s["id"] for s in check.json()] == [IDS["site_b"]]


def test_org_admin_membership_grants_no_deployment_powers(adversarial_world):
    # users.role is VIEWER; orgRole ADMIN of org A must not open the
    # deployment-wide user list. NOTE: at the flip this endpoint becomes
    # org-scoped and the expectation changes to an org-A-only 200 - revisit
    # there, deliberately not an xfail (the future status code is part of
    # the org-management design, not fixed yet).
    response = as_user(adversarial_world, "a_admin").get(
        "/user-management/users")
    assert response.status_code == 403


def test_system_administrator_sees_all_orgs(adversarial_world):
    response = as_user(adversarial_world, "sys").get("/session/sites")
    assert response.status_code == 200
    site_ids = {s["id"] for s in response.json()}
    assert {IDS["site_a"], IDS["site_b"]} <= site_ids


# ---------------------------------------------------------------------------
# Org-role semantics under enforcement (proven workable by the FORCE-RLS
# rehearsal; asserted here with the flag on). These were xfail placeholders
# until the enforcement path landed and is verified; they are strict now.
# ---------------------------------------------------------------------------

def test_org_admin_sees_all_sites_of_their_org(adversarial_world, monkeypatch):
    # Composition rule: org ADMIN is at least instance-ADMIN on every
    # instance in the org - the site listing must include all org-A sites
    # without per-site grants.
    import org_scope
    monkeypatch.setattr(org_scope, "ORG_ENFORCEMENT", True)
    response = as_user(adversarial_world, "a_admin").get("/session/sites")
    assert response.status_code == 200
    assert IDS["site_a"] in [s["id"] for s in response.json()]


def test_org_admin_sees_instances_of_their_org_site(adversarial_world, monkeypatch):
    import org_scope
    monkeypatch.setattr(org_scope, "ORG_ENFORCEMENT", True)
    response = as_user(adversarial_world, "a_admin").get(
        f"/session/sites/{IDS['site_a']}/instances")
    assert response.status_code == 200
    assert IDS["instance_a"] in [i["id"] for i in response.json()]


def test_token_creation_org_confined_under_enforcement(
        adversarial_world, monkeypatch):
    # Token creation is member-reachable, so org confinement bites members
    # under enforcement without waiting for the ADMIN-per-org item. A
    # cross-org allowed-id is folded into "unknown" (400), indistinguishable
    # from a nonexistent id so existence does not leak; a same-org id passes.
    import org_scope
    monkeypatch.setattr(org_scope, "ORG_ENFORCEMENT", True)

    cross = as_user(adversarial_world, "a_member").post(
        "/tokens",
        json={"name": "adv-cross", "scopes": ["read"],
              "allowed_instance_ids": [IDS["instance_b"]],
              "allowed_site_ids": []})
    assert cross.status_code == 400

    same = as_user(adversarial_world, "a_member").post(
        "/tokens",
        json={"name": "adv-same", "scopes": ["read"],
              "allowed_instance_ids": [IDS["instance_a"]],
              "allowed_site_ids": []})
    assert same.status_code == 200


def test_api_token_cannot_create_or_revoke_other_tokens(adversarial_world):
    browser = as_user(adversarial_world, "a_member")
    parent = browser.post(
        "/tokens",
        json={"name": "adv-parent", "expires_in_days": 1,
              "allowed_instance_ids": [IDS["instance_a"]],
              "allowed_site_ids": []})
    assert parent.status_code == 200

    target = browser.post("/tokens", json={"name": "adv-target"})
    assert target.status_code == 200

    bearer = {"Authorization": f"Bearer {parent.json()['token']}"}
    child = adversarial_world.post(
        "/tokens", headers=bearer, json={"name": "adv-child"})
    assert child.status_code == 403

    revoked = adversarial_world.delete(
        f"/tokens/{target.json()['metadata']['id']}", headers=bearer)
    assert revoked.status_code == 403

def test_cross_org_grant_is_never_minted(adversarial_world, monkeypatch):
    # assign_user_to_instances resolves each target's org and asserts it
    # is the caller's acting org (mirroring remove_assignment). Today the
    # endpoint is also super-admin-gated, so an org admin sees 403; when
    # that gate opens to org roles the row check answers 404. Either way
    # the invariant is: the request fails and no grant row appears.
    import asyncpg
    import org_scope
    monkeypatch.setattr(org_scope, "ORG_ENFORCEMENT", True)

    response = as_user(adversarial_world, "a_admin").post(
        "/user-management/assignments",
        json={"user_id": USERS["a_member"][0],
              "instance_ids": [IDS["instance_b"]],
              "site_ids": [],
              "role": "VIEWER"})
    assert response.status_code >= 400

    async def cross_org_grants() -> int:
        conn = await asyncpg.connect(os.environ["DATABASE_URL"])
        try:
            return await conn.fetchval(
                'SELECT count(*) FROM user_instance_roles '
                'WHERE "userId" = $1 AND "instanceId" = $2',
                USERS["a_member"][0], IDS["instance_b"])
        finally:
            await conn.close()

    assert asyncio.run(cross_org_grants()) == 0

def test_token_use_cannot_cross_the_org_boundary(adversarial_world):
    # Token confinement at USE (RFC §8), not just at creation. a_member
    # mints a token scoped to their own org-A instance, then presents it
    # with an X-VyOS-Instance-Id header naming the org-B instance. Two
    # independent barriers reject it — no grant on the B instance and the
    # token's allow-list — so no active instance is ever resolved and the
    # request is denied (never a 2xx, and never a 503 that would mean the
    # B instance had been selected and contacted).
    created = as_user(adversarial_world, "a_member").post(
        "/tokens",
        json={"name": "adv-use", "scopes": ["read"],
              "allowed_instance_ids": [IDS["instance_a"]],
              "allowed_site_ids": []})
    assert created.status_code == 200
    token = created.json()["token"]

    cross = adversarial_world.get(
        "/vyos/access-list/config",
        headers={"Authorization": f"Bearer {token}",
                 "X-VyOS-Instance-Id": IDS["instance_b"]})
    assert cross.status_code in (400, 403, 404)
    assert cross.status_code not in (200, 503)
