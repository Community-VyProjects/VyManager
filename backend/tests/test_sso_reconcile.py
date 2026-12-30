"""Backend SSO reconciliation: mapping resolution, grant writes, and the
forged-claims property (request body carries no authority)."""

import asyncio
import base64
import json
import os

import pytest

from fastapi import HTTPException

from routers.internal.sso_reconcile import (
    _require_internal_auth,
    extract_claim_values,
    resolve_role_mapping,
    _decode_jwt_claims,
)

requires_db = pytest.mark.skipif(
    not os.environ.get("DATABASE_URL"),
    reason="SSO reconcile endpoint test needs DATABASE_URL",
)

SECRET = "sso-reconcile-secret"


# ---------------------------------------------------------------------------
# Pure logic (no DB)
# ---------------------------------------------------------------------------

def _jwt(payload: dict) -> str:
    def b64(d):
        return base64.urlsafe_b64encode(json.dumps(d).encode()).rstrip(b"=").decode()
    return f"{b64({'alg': 'none'})}.{b64(payload)}.sig"


def _rule(claim_value, site_role=None, instance_role=None, **target):
    return {"claimValue": claim_value, "siteRole": site_role, "instanceId": None, "siteId": None,
            "instanceRole": instance_role, "featurePermissions": None, **target}


@pytest.mark.parametrize("header", [None, "", "another", "s\xe9cret"])
def test_a_wrong_internal_secret_is_refused_whatever_its_characters(monkeypatch, header):
    monkeypatch.setenv("INTERNAL_API_SECRET", "secret")
    assert _require_internal_auth("secret") is None
    with pytest.raises(HTTPException) as refused:
        _require_internal_auth(header)
    assert refused.value.status_code == 401


def test_decode_jwt_claims_reads_groups():
    token = _jwt({"groups": ["admins", "ops"], "email": "a@b.c"})
    claims = _decode_jwt_claims(token)
    assert claims["groups"] == ["admins", "ops"]


def test_extract_claim_values_shapes():
    assert extract_claim_values({"groups": ["a", "b"]}, "groups") == ["a", "b"]
    assert extract_claim_values({"groups": "a b,c"}, "groups") == ["a", "b", "c"]
    assert extract_claim_values({}, "groups") == []


def test_resolve_no_match_denies():
    rules = [{"claimValue": "admins", "siteRole": "ADMIN",
              "instanceId": None, "siteId": None,
              "instanceRole": None, "featurePermissions": None}]
    assert resolve_role_mapping(True, rules, ["nobody"])["denied"] is True


def test_resolve_instance_grant():
    rules = [{"claimValue": "ops", "siteRole": None,
              "instanceId": "i1", "siteId": None, "instanceRole": "OPERATOR",
              "featurePermissions": [{"feature": "FIREWALL",
                                      "canEdit": True, "canView": True}]}]
    r = resolve_role_mapping(True, rules, ["ops"])
    assert r["denied"] is False
    assert r["instanceGrants"][0]["instanceId"] == "i1"
    assert r["instanceGrants"][0]["instanceRole"] == "OPERATOR"


def test_resolve_guid_group_claims_case_insensitive():
    admin_guid = "{11111111-2222-3333-4444-555555555555}"
    rules = [{"claimValue": admin_guid, "siteRole": "ADMIN",
              "instanceId": None, "siteId": None,
              "instanceRole": None, "featurePermissions": None}]
    resolved = resolve_role_mapping(True, rules, ["11111111-2222-3333-4444-555555555555"])
    assert resolved["denied"] is False
    assert resolved["siteRole"] == "ADMIN"


# The same pairs are in frontend/src/lib/sso-role-mapping.test.ts: a login the frontend
# allows and the backend denies is signed in without the mapped role and grants.
@pytest.mark.parametrize("rule_value, claim_value, matches", [
    ("{11111111-2222-3333-4444-55555555ABCD}", "11111111-2222-3333-4444-55555555abcd", True),
    ("11111111222233334444555555555555", "11111111-2222-3333-4444-555555555555", True),
    (" Admins ", "admins", True),
    ("{admins}", "admins", True),
    ("net{admins}", "netadmins", False),
    ("net-admins", "netadmins", False),
])
def test_claim_matches_rule_like_the_frontend(rule_value, claim_value, matches):
    rules = [_rule(rule_value, "ADMIN")]
    assert resolve_role_mapping(True, rules, [claim_value])["denied"] is not matches


def test_resolve_disabled_mapping_changes_nothing():
    assert resolve_role_mapping(False, [_rule("admins", "ADMIN")], ["admins"]) == {
        "denied": False, "siteRole": None, "instanceGrants": [], "siteGrants": []}


@pytest.mark.parametrize("order", [1, -1], ids=["viewer first", "admin first"])
def test_resolve_admin_outranks_viewer(order):
    rules = [_rule("staff", "VIEWER"), _rule("admins", "ADMIN")][::order]
    assert resolve_role_mapping(True, rules, ["staff", "admins"])["siteRole"] == "ADMIN"


def _instance_and_site_rules():
    return [_rule("ops", None, "VIEWER", instanceId="i1"),
            _rule("ops", None, "ADMIN", instanceId="i2"),
            _rule("ops", None, "OPERATOR", siteId="s1")]


def test_resolve_keeps_each_target_apart():
    resolved = resolve_role_mapping(True, _instance_and_site_rules(), ["ops"])
    assert resolved["siteRole"] is None
    assert [(g["instanceId"], g["instanceRole"]) for g in resolved["instanceGrants"]] == [
        ("i1", "VIEWER"), ("i2", "ADMIN")]
    assert [(g["siteId"], g["instanceRole"]) for g in resolved["siteGrants"]] == [("s1", "OPERATOR")]


def test_resolve_site_admin_gets_no_grants():
    rules = _instance_and_site_rules() + [_rule("admins", "ADMIN")]
    assert resolve_role_mapping(True, rules, ["ops", "admins"]) == {
        "denied": False, "siteRole": "ADMIN", "instanceGrants": [], "siteGrants": []}


# ---------------------------------------------------------------------------
# Endpoint (real DB): reconciliation + forged-claims property
# ---------------------------------------------------------------------------

@requires_db
def test_endpoint_reconciles_and_ignores_body_claims(monkeypatch):
    import asyncpg
    from fastapi.testclient import TestClient

    monkeypatch.setenv("BETTER_AUTH_SECRET", SECRET)
    db = os.environ["DATABASE_URL"]

    # Stored token grants the "ops" group -> OPERATOR on i_sso.
    id_token = _jwt({"groups": ["ops"], "email": "sso@rec.test"})

    async def seed():
        conn = await asyncpg.connect(db)
        await conn.execute("DELETE FROM users WHERE id = 'u_sso'")
        await conn.execute("DELETE FROM sites WHERE id = 's_sso'")
        await conn.execute("DELETE FROM oauth_providers WHERE \"providerId\" = 'idp'")
        await conn.execute("""
            INSERT INTO users (id,email,name,role,"emailVerified","createdAt","updatedAt")
            VALUES ('u_sso','sso@rec.test','SSO','VIEWER',true,NOW(),NOW())""")
        await conn.execute("""
            INSERT INTO sites (id,name,"orgId","createdAt","updatedAt")
            VALUES ('s_sso','SSO Site','default',NOW(),NOW())""")
        await conn.execute("""
            INSERT INTO instances (id,"siteId",name,host,username,password,"createdAt","updatedAt")
            VALUES ('i_sso','s_sso','r','1.1.1.1','v','p',NOW(),NOW())""")
        await conn.execute("""
            INSERT INTO oauth_providers (id,"providerId","displayName",enabled,"clientId","clientSecret","roleMappingEnabled","groupsClaim","createdAt","updatedAt")
            VALUES ('op1','idp','IdP',true,'cid','csec',true,'groups',NOW(),NOW())""")
        await conn.execute("""
            INSERT INTO oauth_role_mappings (id,"providerId","claimValue","instanceId","instanceRole","featurePermissions",priority,"createdAt","updatedAt")
            VALUES ('m1','idp','ops','i_sso','OPERATOR','[{"feature":"FIREWALL","canEdit":true,"canView":true}]'::jsonb,0,NOW(),NOW())""")
        await conn.execute("""
            INSERT INTO accounts (id,"accountId","providerId","userId","idToken","createdAt","updatedAt")
            VALUES ('a1','acc1','idp','u_sso',$1,NOW(),NOW())""", id_token)
        await conn.close()

    async def grants():
        conn = await asyncpg.connect(db)
        rows = await conn.fetch(
            'SELECT "instanceId", role FROM user_instance_roles WHERE "userId" = $1',
            "u_sso")
        await conn.close()
        return {(r["instanceId"], r["role"]) for r in rows}

    async def cleanup():
        conn = await asyncpg.connect(db)
        await conn.execute("DELETE FROM users WHERE id = 'u_sso'")
        await conn.execute("DELETE FROM sites WHERE id = 's_sso'")
        await conn.execute("DELETE FROM oauth_providers WHERE \"providerId\" = 'idp'")
        await conn.close()

    from app import app
    asyncio.run(seed())
    try:
        with TestClient(app) as client:
            hdr = {"X-Internal-Auth": SECRET}

            # No auth header -> 401.
            assert client.post("/internal/sso-reconcile",
                               json={"user_id": "u_sso"}).status_code == 401

            # Reconcile: derives "ops" from the STORED token -> OPERATOR on i_sso.
            r = client.post("/internal/sso-reconcile",
                            json={"user_id": "u_sso"}, headers=hdr)
            assert r.status_code == 200 and r.json()["reconciled"] is True
            assert asyncio.run(grants()) == {("i_sso", "OPERATOR")}

            # Forged claims in the body must be ignored: even asserting an
            # ADMIN group, the result still reflects the stored token (ops).
            r2 = client.post(
                "/internal/sso-reconcile",
                json={"user_id": "u_sso", "groups": ["admins"],
                      "claims": {"groups": ["admins"]}, "role": "ADMIN"},
                headers=hdr)
            assert r2.status_code == 200
            assert asyncio.run(grants()) == {("i_sso", "OPERATOR")}
    finally:
        asyncio.run(cleanup())
