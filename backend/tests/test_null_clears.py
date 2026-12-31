"""An update clears a nullable column with null, and keeps one that is not sent (#2180, #2148).

Sites and instances read a nullable text through ``model_fields_set``. An
organization's description, a user's name, a sign-in provider's endpoints,
scopes and groups claim, and a role mapping's site role, target and instance
role kept the stored value for a null and were cleared with an empty text.
They read the field the same way now.
"""

import ast
import importlib
import re
from datetime import datetime
from pathlib import Path
from typing import get_type_hints

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import BaseModel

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
        self.missing = False
        self.looked_up = []

    async def fetchval(self, query, *args):
        """Whether a looked-up row exists; `missing` answers that none does."""
        self.looked_up.append(args)
        return None if self.missing else 1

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
    {"password": "short"},
    {"name": "Jane Doe", "password": "correct-horse"},
])
def test_a_user_update_that_carries_a_password_is_refused_before_any_write(monkeypatch, sent):
    """The model has no password field, and a request with one is still not answered as saved."""
    client, conn = _client(monkeypatch, user_management, USER)
    refused = client.put("/user-management/users/u1", json=sent)
    assert refused.status_code == 400
    assert refused.json() == {"detail": "Password updates not supported. Please use the password reset flow."}
    assert sent["password"] not in refused.text
    assert conn.written is None
    assert "password" not in user_management.UpdateUserRequest.model_fields


def test_a_user_update_keeps_no_other_field_it_is_sent(monkeypatch):
    """A record read and sent back whole is taken, and only the fields of the model are stored."""
    client, conn = _client(monkeypatch, user_management, USER)
    sent = {"id": "u2", "name": "Jane Doe", "email_verified": False, "created_at": "2020-01-01T00:00:00", "password": None}
    assert client.put("/user-management/users/u1", json=sent).status_code == 200
    assert conn.stored_as("name") == "Jane Doe"
    assert re.findall(r'"?(\w+)"? = \$\d', conn.query) == ["name", "id"]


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


SITE_RULE = {**RULE, "instanceId": None, "siteId": "s1"}


def test_a_site_rule_keeps_its_site_when_it_is_not_sent(monkeypatch):
    """What a bulk edit sends: the role and the rows, and no target."""
    client, conn = _client(monkeypatch, oauth_config, SITE_RULE)
    assert client.put(RULE_URL, json={"instanceRole": "VIEWER", "featurePermissions": [VIEW]}).status_code == 200
    assert _rule_columns(conn) == {"siteRole": "VIEWER", "instanceId": None, "siteId": "s1", "instanceRole": "VIEWER"}


def test_a_rule_moves_from_a_site_to_an_instance_when_the_site_is_sent_as_null(monkeypatch):
    client, conn = _client(monkeypatch, oauth_config, SITE_RULE)
    assert client.put(RULE_URL, json={"instanceId": "i1", "siteId": None}).status_code == 200
    assert _rule_columns(conn) == {"siteRole": "VIEWER", "instanceId": "i1", "siteId": None, "instanceRole": "VIEWER"}


@pytest.mark.parametrize("stored, sent, detail", [
    (RULE, {"instanceId": "gone"}, "Instance not found"),
    (RULE, {"instanceId": None, "siteId": "gone"}, "Site not found"),
    (SITE_RULE, {"siteId": "gone"}, "Site not found"),
    (SITE_RULE, {"instanceId": "gone", "siteId": None}, "Instance not found"),
])
def test_a_rule_is_not_moved_to_a_target_that_does_not_exist(monkeypatch, stored, sent, detail):
    client, conn = _client(monkeypatch, oauth_config, stored)
    conn.missing = True
    refused = client.put(RULE_URL, json=sent)
    assert (refused.status_code, refused.json()["detail"]) == (400, detail)
    assert conn.written is None


@pytest.mark.parametrize("stored, sent", [
    (RULE, {"priority": 3}),
    (RULE, {"instanceId": "i1", "siteId": None}),
    (SITE_RULE, {"instanceRole": "ADMIN", "featurePermissions": []}),
    (SITE_RULE, {"instanceId": None, "siteId": "s1"}),
])
def test_a_rule_whose_target_is_gone_can_still_be_edited_while_it_keeps_it(monkeypatch, stored, sent):
    client, conn = _client(monkeypatch, oauth_config, stored)
    conn.missing = True
    assert client.put(RULE_URL, json=sent).status_code == 200
    assert conn.looked_up == []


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

# The row each update route changes, and the columns of its fields that are not the field's
# name in camel case. Read from the routers that hold a write statement: a route that only
# hands its body to a helper in another module is not seen.
UPDATES = {
    "organizations/organizations.py:update_organization": ("Organization", {}),
    "organizations/organizations.py:set_member_role": ("OrgMembership", {}),
    "user_management.py:update_user": ("User", {"site_role": "role"}),
    "oauth_config/oauth_config.py:update_role_mapping": ("OAuthRoleMapping", {}),
    "oauth_config/oauth_config.py:update_provider": ("OAuthProvider", {}),
    "oauth_config/oauth_config.py:set_provider_enabled": ("OAuthProvider", {}),
    "session/session.py:update_site": ("Site", {}),
    "session/session.py:update_instance": ("Instance", {}),
    "session/session.py:set_two_factor_policy": ("Organization", {}),
}

# Update routes that change no column from a field of their body, each with its reason.
NOT_A_PATCH = {
    "table_layouts.py:save_table_layout":
        "replaces the stored layout of one table whole; `basedOn` is the revision read, not a column",
}

# Fields of an update that are not read through `model_fields_set`, though their column can be
# null (or is none), each with its reason.
EXEMPT = {
    ("session/session.py:update_instance", "api_key"):
        "an instance is not reachable without its key: the request model refuses an empty one, and nothing clears it",
    ("session/session.py:update_instance", "vyos_version"):
        "an instance always has a version: the request model refuses an empty one, and nothing clears it",
    ("oauth_config/oauth_config.py:update_provider", "providerId"):
        "the route is addressed by it and never stores the one in the body",
}


def _update_routes() -> dict[str, tuple[ast.FunctionDef | ast.AsyncFunctionDef, type[BaseModel]]]:
    """Every PUT and PATCH route of a database-writing router that takes a model, with that model.

    The model is the parameter annotated with one, and it has to be called `body`: that is the
    name the reads of a route are told by.
    """
    found = {}
    for path in sorted(ROUTERS.rglob("*.py")):
        source = path.read_text()
        if not WRITES.search(source):
            continue
        relative = path.relative_to(ROUTERS)
        module = importlib.import_module("routers." + ".".join(relative.with_suffix("").parts))
        for node in ast.walk(ast.parse(source)):
            if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            methods = {
                decorator.func.attr for decorator in node.decorator_list
                if isinstance(decorator, ast.Call) and isinstance(decorator.func, ast.Attribute)
            }
            if not methods & {"put", "patch"}:
                continue
            models = {
                name: hint for name, hint in get_type_hints(getattr(module, node.name)).items()
                if name != "return" and isinstance(hint, type) and issubclass(hint, BaseModel)
            }
            if models:
                assert list(models) == ["body"], f"{relative.as_posix()}:{node.name} takes its model as {sorted(models)}"
                found[f"{relative.as_posix()}:{node.name}"] = (node, models["body"])
    return found


def _columns() -> dict[str, dict[str, bool]]:
    """The scalar columns of each model of the schema, and whether each can be null.

    A field whose type is another model is a relation, not a column.
    """
    schema = SCHEMA.read_text()
    relations = set(re.findall(r"^model (\w+) \{", schema, re.M))
    models: dict[str, dict[str, bool]] = {}
    model = None
    for line in schema.splitlines():
        opened = re.match(r"model (\w+) \{", line)
        if opened:
            model = opened.group(1)
            models[model] = {}
        elif line.startswith("}"):
            model = None
        elif model:
            column = re.match(r"\s+(\w+)\s+(\w+)(\?)?(?:\s|$)", line)
            if column and column.group(2) not in relations:
                models[model][column.group(1)] = bool(column.group(3))
    return models


def _camel(field: str) -> str:
    first, *rest = field.split("_")
    return first + "".join(part.capitalize() for part in rest)


def _reads_whether_sent(route: ast.FunctionDef | ast.AsyncFunctionDef, field: str) -> bool:
    """Whether the route reads the field through `model_fields_set`, itself or through `_sent_or_stored`."""
    for node in ast.walk(route):
        if (
            isinstance(node, ast.Compare)
            and isinstance(node.left, ast.Constant) and node.left.value == field
            and isinstance(node.ops[0], ast.In)
            and ast.unparse(node.comparators[0]) == "body.model_fields_set"
        ):
            return True
        if (
            isinstance(node, ast.Call)
            and ast.unparse(node.func) == "_sent_or_stored"
            and [ast.unparse(argument) for argument in node.args[:2]] == ["body", repr(field)]
        ):
            return True
    return False


def test_every_update_route_is_known():
    # The scan and the two tables name the same routes, so a new update cannot be left out.
    assert set(_update_routes()) == set(UPDATES) | set(NOT_A_PATCH)
    assert not set(UPDATES) & set(NOT_A_PATCH)


def test_no_update_keeps_a_column_that_can_be_null_for_a_null():
    """A null can only mean "not sent" for a column that cannot be null. One that can is read
    through `model_fields_set`, so that a null clears it."""
    routes, columns = _update_routes(), _columns()
    seen = set()
    for key, (model, renamed) in UPDATES.items():
        route, body = routes[key]
        for field in body.model_fields:
            seen.add((key, field))
            if (key, field) in EXEMPT:
                assert not _reads_whether_sent(route, field), (key, field)
                continue
            column = renamed.get(field, _camel(field))
            assert column in columns[model], (key, field)
            assert _reads_whether_sent(route, field) == columns[model][column], (key, field)
    assert set(EXEMPT) <= seen


def test_the_schema_read_knows_which_columns_can_be_null():
    columns = _columns()
    assert (columns["Organization"]["description"], columns["Organization"]["name"]) == (True, False)
    assert (columns["User"]["name"], columns["User"]["email"]) == (True, False)
    assert all(columns["OAuthProvider"][column] for column in PROVIDER_TEXT)
    assert all(columns["OAuthRoleMapping"][column] for column in ("siteRole", "instanceId", "siteId", "instanceRole", "featurePermissions"))
    assert (columns["Site"]["description"], columns["Instance"]["description"], columns["Instance"]["sshUsername"]) == (True, True, True)
    # A relation is not a column, whether it is a list, a single row or an optional one.
    assert "sites" not in columns["Organization"]
    assert "org" not in columns["Site"] and "orgId" in columns["Site"]
    assert "twoFactor" not in columns["User"] and "twoFactorEnabled" in columns["User"]


def test_the_route_read_tells_a_field_read_as_sent_from_one_read_for_null():
    route = ast.parse(
        "async def update(body):\n"
        "    if 'a' in body.model_fields_set: pass\n"
        "    b = _sent_or_stored(body, 'b', existing)\n"
        "    c = body.c if body.c is not None else existing['c']\n"
        "    d = keep(body.d, 'd')\n"
        "    e = _sent_or_stored(other, 'e', existing)\n"
    ).body[0]
    assert isinstance(route, ast.AsyncFunctionDef)
    assert [field for field in "abcde" if _reads_whether_sent(route, field)] == ["a", "b"]
