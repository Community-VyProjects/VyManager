"""An update clears a nullable column with null, and keeps one that is not sent (#2180, #2148).

Sites and instances read a nullable text through ``model_fields_set``. An
organization's description, a user's name, a sign-in provider's endpoints,
scopes and groups claim, and a role mapping's site role, target and instance
role kept the stored value for a null and were cleared with an empty text.
They read the field the same way now.
"""

import re
from datetime import datetime
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import org_scope
from routers import user_management
from routers.oauth_config import oauth_config
from routers.organizations import organizations as orgs

BACKEND = Path(__file__).resolve().parent.parent
ROUTERS = BACKEND / "routers"
SCHEMA = BACKEND.parent / "frontend" / "prisma" / "schema.prisma"

NOW = datetime(2026, 1, 1)


class _Conn:
    """Holds one stored row, and records what the one write binds."""

    def __init__(self, stored):
        self.stored = stored
        self.query = None
        self.written = None

    async def fetchval(self, query, *args):
        return 1

    async def fetchrow(self, query, *args):
        if query.lstrip().startswith("SELECT"):
            return self.stored
        return self._write(query, args)

    async def execute(self, query, *args):
        self._write(query, args)

    def _write(self, query, args):
        assert self.written is None
        self.query, self.written = query, args
        return self.stored

    def stored_as(self, column):
        """What the write binds for a column, or the marker ``KEPT`` when it does not name it."""
        assert self.query is not None and self.written is not None
        found = re.search(rf'"?{column}"? = \$(\d+)', self.query)
        return self.written[int(found.group(1)) - 1] if found else KEPT


KEPT = object()


def _client(monkeypatch, module, stored):
    async def allow(_request):
        return None

    monkeypatch.setattr(module, "require_super_admin", allow)
    conn = _Conn(stored)
    app = FastAPI()
    app.include_router(module.router)
    app.dependency_overrides[org_scope.org_conn_admin] = lambda: conn
    return TestClient(app), conn


# --- an organization's description ---------------------------------------------

ORG = {"id": "lab", "name": "Lab", "description": "old text", "member_count": 0, "createdAt": NOW, "updatedAt": NOW}


@pytest.mark.parametrize("sent, stored", [
    ({"description": None}, None),
    ({"description": "new text"}, "new text"),
    ({"name": "Lab 2"}, "old text"),
    ({}, "old text"),
])
def test_an_organization_description_is_cleared_by_null_and_kept_when_not_sent(monkeypatch, sent, stored):
    client, conn = _client(monkeypatch, orgs, ORG)
    assert client.patch("/organizations/lab", json=sent).status_code == 200
    assert conn.stored_as("description") == stored


# --- a user's name ---------------------------------------------------------------

USER = {"id": "u1", "name": "Jane", "email": "jane@example.com", "email_verified": True, "created_at": NOW, "updated_at": NOW}


def test_a_user_name_is_cleared_by_null(monkeypatch):
    client, conn = _client(monkeypatch, user_management, USER)
    assert client.put("/user-management/users/u1", json={"name": None}).status_code == 200
    assert conn.stored_as("name") is None


def test_a_user_name_is_stored_without_the_spaces_around_it(monkeypatch):
    client, conn = _client(monkeypatch, user_management, USER)
    assert client.put("/user-management/users/u1", json={"name": "  Jane Doe  "}).status_code == 200
    assert conn.stored_as("name") == "Jane Doe"


def test_a_user_name_that_is_not_sent_is_kept(monkeypatch):
    client, conn = _client(monkeypatch, user_management, USER)
    assert client.put("/user-management/users/u1", json={"site_role": "ADMIN"}).status_code == 200
    assert conn.stored_as("name") is KEPT
    assert conn.stored_as("role") == "ADMIN"


@pytest.mark.parametrize("sent", ["", " ", "\t\n"], ids=repr)
def test_a_user_name_of_only_spaces_is_refused_on_create_and_update(monkeypatch, sent):
    client, conn = _client(monkeypatch, user_management, USER)
    assert client.put("/user-management/users/u1", json={"name": sent}).status_code == 422
    created = {"name": sent, "email": "new@example.com", "password": "correct-horse", "site_role": "VIEWER"}
    assert client.post("/user-management/users", json=created).status_code == 422
    assert conn.written is None


@pytest.mark.parametrize("sent", [
    {"password": "correct-horse"},
    {"password": None},
    {"name": "Jane Doe", "password": "correct-horse"},
])
def test_a_user_update_that_carries_a_password_is_refused_before_any_write(monkeypatch, sent):
    client, conn = _client(monkeypatch, user_management, USER)
    refused = client.put("/user-management/users/u1", json=sent)
    assert refused.status_code == 422
    assert [item["loc"][-1] for item in refused.json()["detail"]] == ["password"]
    assert conn.written is None
    assert "password" not in user_management.UpdateUserRequest.model_fields


# --- a sign-in provider ------------------------------------------------------------

PROVIDER_TEXT = ["discoveryUrl", "authorizationUrl", "tokenUrl", "userInfoUrl", "scopes", "groupsClaim"]
PROVIDER = {
    "id": "p1", "providerId": "oidc", "displayName": "Corp", "enabled": True, "clientId": "id",
    "clientSecret": "secret", "pkce": True, "roleMappingEnabled": False, "createdAt": NOW, "updatedAt": NOW,
    **{field: f"stored {field}" for field in PROVIDER_TEXT},
}


@pytest.mark.parametrize("field", PROVIDER_TEXT)
def test_a_provider_text_is_cleared_by_null_and_the_others_are_kept(monkeypatch, field):
    client, conn = _client(monkeypatch, oauth_config, PROVIDER)
    assert client.put("/oauth-config/oidc", json={field: None}).status_code == 200
    for column in PROVIDER_TEXT:
        assert conn.stored_as(column) == (None if column == field else f"stored {column}"), column


@pytest.mark.parametrize("field", PROVIDER_TEXT)
def test_a_provider_text_is_stored_as_sent_and_an_empty_one_as_none(monkeypatch, field):
    client, conn = _client(monkeypatch, oauth_config, PROVIDER)
    assert client.put("/oauth-config/oidc", json={field: "new"}).status_code == 200
    assert conn.stored_as(field) == "new"
    client, conn = _client(monkeypatch, oauth_config, PROVIDER)
    assert client.put("/oauth-config/oidc", json={field: ""}).status_code == 200
    assert conn.stored_as(field) is None


def test_a_provider_update_that_sends_no_text_keeps_every_one(monkeypatch):
    client, conn = _client(monkeypatch, oauth_config, PROVIDER)
    assert client.put("/oauth-config/oidc", json={"enabled": False}).status_code == 200
    assert [conn.stored_as(column) for column in PROVIDER_TEXT] == [f"stored {column}" for column in PROVIDER_TEXT]
    assert conn.stored_as("enabled") is False


# --- a role mapping ------------------------------------------------------------------

VIEW = {"feature": "FIREWALL", "canEdit": False, "canView": True}
RULE = {
    "id": "m1", "providerId": "idp", "claimValue": "ops", "siteRole": "VIEWER", "instanceId": "i1", "siteId": None,
    "instanceRole": "VIEWER", "featurePermissions": [VIEW], "priority": 0, "createdAt": NOW, "updatedAt": NOW,
}
RULE_URL = "/oauth-config/idp/role-mappings/m1"


def _rule_columns(conn):
    return {column: conn.stored_as(column) for column in ("siteRole", "instanceId", "siteId", "instanceRole")}


def test_a_rule_keeps_every_field_that_is_not_sent(monkeypatch):
    client, conn = _client(monkeypatch, oauth_config, RULE)
    assert client.put(RULE_URL, json={"priority": 3}).status_code == 200
    assert _rule_columns(conn) == {"siteRole": "VIEWER", "instanceId": "i1", "siteId": None, "instanceRole": "VIEWER"}
    assert conn.stored_as("featurePermissions") == '[{"feature": "FIREWALL", "canEdit": false, "canView": true}]'


def test_a_rule_site_role_is_cleared_by_null(monkeypatch):
    client, conn = _client(monkeypatch, oauth_config, RULE)
    assert client.put(RULE_URL, json={"siteRole": None}).status_code == 200
    assert _rule_columns(conn) == {"siteRole": None, "instanceId": "i1", "siteId": None, "instanceRole": "VIEWER"}


def test_a_rule_moves_from_an_instance_to_a_site_when_the_instance_is_sent_as_null(monkeypatch):
    """What the grant editor sends for a changed target; a null that kept the instance made it both."""
    client, conn = _client(monkeypatch, oauth_config, RULE)
    assert client.put(RULE_URL, json={"instanceId": None, "siteId": "s1"}).status_code == 200
    assert _rule_columns(conn) == {"siteRole": "VIEWER", "instanceId": None, "siteId": "s1", "instanceRole": "VIEWER"}


def test_a_rule_target_and_role_cleared_by_null_leave_a_site_role_rule(monkeypatch):
    client, conn = _client(monkeypatch, oauth_config, RULE)
    sent = {"instanceId": None, "instanceRole": None, "featurePermissions": None}
    assert client.put(RULE_URL, json=sent).status_code == 200
    assert _rule_columns(conn) == {"siteRole": "VIEWER", "instanceId": None, "siteId": None, "instanceRole": None}
    assert conn.stored_as("featurePermissions") is None


def test_a_rule_instance_role_cleared_by_null_under_a_kept_target_is_refused(monkeypatch):
    """The rule is checked as it will be stored: the null with the kept instance."""
    client, conn = _client(monkeypatch, oauth_config, RULE)
    refused = client.put(RULE_URL, json={"instanceRole": None})
    assert (refused.status_code, refused.json()["detail"]) == (400, "instanceRole is required for an instance/site grant")
    assert conn.written is None


# --- every update of a stored record ---------------------------------------------------

# A statement that writes a row of the application database.
WRITES = re.compile(r'\b(?:INSERT INTO|UPDATE)\s+"?[a-z_]+"?\s')
NULL_KEEPS = re.compile(r"\bbody\.(\w+) is not None\b")

# Each field a database-writing router keeps for a null, with the columns it stores. A null can
# only mean "not sent" for a column that cannot be null; one that can is read through
# `model_fields_set`, so that a null clears it.
KEPT_FOR_NULL = {
    ("organizations/organizations.py", "name"): [("Organization", "name")],
    ("user_management.py", "email"): [("User", "email")],
    ("user_management.py", "site_role"): [("User", "role")],
    ("oauth_config/oauth_config.py", "claimValue"): [("OAuthRoleMapping", "claimValue")],
    ("oauth_config/oauth_config.py", "displayName"): [("OAuthProvider", "displayName")],
    ("oauth_config/oauth_config.py", "clientId"): [("OAuthProvider", "clientId")],
    ("oauth_config/oauth_config.py", "enabled"): [("OAuthProvider", "enabled")],
    ("oauth_config/oauth_config.py", "pkce"): [("OAuthProvider", "pkce")],
    ("oauth_config/oauth_config.py", "roleMappingEnabled"): [("OAuthProvider", "roleMappingEnabled")],
    ("session/session.py", "name"): [("Site", "name"), ("Instance", "name")],
    ("session/session.py", "site_id"): [("Instance", "siteId")],
    ("session/session.py", "host"): [("Instance", "host")],
    ("session/session.py", "port"): [("Instance", "port")],
    ("session/session.py", "protocol"): [("Instance", "protocol")],
    ("session/session.py", "verify_ssl"): [("Instance", "verifySsl")],
    ("session/session.py", "is_active"): [("Instance", "isActive")],
    ("session/session.py", "ssh_port"): [("Instance", "sshPort")],
    ("session/session.py", "commit_confirm_enabled"): [("Instance", "commitConfirmEnabled")],
    ("session/session.py", "commit_confirm_minutes"): [("Instance", "commitConfirmMinutes")],
    ("session/session.py", "timeout"): [("Instance", "timeout")],
}

# Fields kept for a null whose column can be null, each with its reason.
EXEMPT = {
    ("session/session.py", "api_key"):
        "an instance is not reachable without its key: the request model refuses an empty one, and nothing clears it",
    ("session/session.py", "vyos_version"):
        "an instance always has a version: the request model refuses an empty one, and nothing clears it",
    ("tokens/tokens.py", "expires_in_days"):
        "read by the create, not an update: a token without days does not expire, and the null is what is stored",
}


def _fields_kept_for_null() -> set[tuple[str, str]]:
    found = set()
    for path in sorted(ROUTERS.rglob("*.py")):
        source = path.read_text()
        if WRITES.search(source):
            found |= {(path.relative_to(ROUTERS).as_posix(), field) for field in NULL_KEEPS.findall(source)}
    return found


def _nullable_columns() -> dict[str, set[str]]:
    """The columns of each model of the schema that can be null."""
    nullable: dict[str, set[str]] = {}
    model = None
    for line in SCHEMA.read_text().splitlines():
        opened = re.match(r"model (\w+) \{", line)
        if opened:
            model = opened.group(1)
            nullable[model] = set()
        elif line.startswith("}"):
            model = None
        elif model:
            column = re.match(r"\s+(\w+)\s+\w+\?", line)
            if column:
                nullable[model].add(column.group(1))
    return nullable


def test_no_update_keeps_a_column_that_can_be_null_for_a_null():
    # The scan and the two tables name the same fields, so a new one cannot be left out.
    assert _fields_kept_for_null() == set(KEPT_FOR_NULL) | set(EXEMPT)
    nullable = _nullable_columns()
    for key, columns in KEPT_FOR_NULL.items():
        for model, column in columns:
            assert column not in nullable[model], key
    assert not set(KEPT_FOR_NULL) & set(EXEMPT)


def test_the_schema_read_knows_which_columns_can_be_null():
    nullable = _nullable_columns()
    assert {"description"} <= nullable["Organization"] and "name" not in nullable["Organization"]
    assert "name" in nullable["User"] and "email" not in nullable["User"]
    assert set(PROVIDER_TEXT) <= nullable["OAuthProvider"]
    assert {"siteRole", "instanceId", "siteId", "instanceRole", "featurePermissions"} <= nullable["OAuthRoleMapping"]
    assert {"description", "sshUsername"} <= nullable["Site"] | nullable["Instance"]
