"""A record's name is stored without the spaces around it, and never blank (#2147).

Organizations, sites, instances, API tokens, sign-in providers, firewall
separators and users are named by a person. Each request model used to check the name as
sent, or not at all, so a name of only spaces was stored. They share
``record_name.RecordName`` now, and a trimmed name that is already taken is
answered 409 by the site and instance handlers, as the organization ones do.
"""

import ast
import asyncio
import re
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace
from typing import Any, cast

import asyncpg
import pytest
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient
from pydantic import BaseModel, TypeAdapter, ValidationError

import org_scope
from record_name import RecordName
from routers import user_management
from routers.firewall import separators
from routers.oauth_config import oauth_config
from routers.organizations import organizations as orgs
from routers.session import session as session_router
from routers.tokens import tokens as tokens_router

ROUTERS = Path(__file__).resolve().parent.parent / "routers"

# What a field that holds the name of a stored record is called.
NAME_FIELDS = {"name", "label", "title", "displayName", "display_name"}

# Name fields that are not on the shared type, each with its reason.
EXEMPT = {
    ("PPPoESessionLabelDefinitionResponse", "name"):
        "the catalog save trims every row itself and names the row it refuses in a 400",
}

INSTANCE = {"site_id": "s", "host": "192.0.2.1", "api_key": "k", "vyos_version": "1.5"}
SEPARATOR = {"family": "ipv4", "chain": "forward", "position": 0, "color": "blue"}
USER = {"email": "jane@example.com", "password": "correct-horse", "site_role": "VIEWER"}

# (model, name field, the other fields a valid body needs, the longest name it takes or None)
NAMED = [
    (orgs.OrgCreateInput, "name", {}, None),
    (orgs.OrgUpdateInput, "name", {}, None),
    (session_router.SiteCreateRequest, "name", {}, 255),
    (session_router.SiteUpdateRequest, "name", {}, 255),
    (session_router.InstanceCreateRequest, "name", INSTANCE, 255),
    (session_router.InstanceUpdateRequest, "name", {}, 255),
    (tokens_router.TokenCreateRequest, "name", {}, 100),
    (oauth_config.ProviderUpsertInput, "displayName", {}, None),
    (separators.SeparatorUpsert, "label", SEPARATOR, 200),
    (user_management.CreateUserRequest, "name", USER, None),
    (user_management.UpdateUserRequest, "name", {}, None),
]
NAMED_IDS = [f"{model.__name__}.{field}" for model, field, _fields, _longest in NAMED]

BLANK = ["", " ", "   ", "\t", "\n", " \t\n ", "\u00a0", "\u2003"]

# A statement that writes a row of the application database.
WRITES = re.compile(r'\b(?:INSERT INTO|UPDATE)\s+"?[a-z_]+"?\s')


def _names(node: ast.AST) -> set[str]:
    return {inner.id for inner in ast.walk(node) if isinstance(inner, ast.Name)}


def _own_fields(model: ast.ClassDef) -> list[ast.AnnAssign]:
    return [
        statement for statement in model.body
        if isinstance(statement, ast.AnnAssign) and isinstance(statement.target, ast.Name)
    ]


def _sent_in_the_body(argument: ast.arg, default: ast.expr | None) -> bool:
    """Whether a route parameter is read from the request body or form, not from the path."""
    marked_by_default = (
        isinstance(default, ast.Call)
        and isinstance(default.func, ast.Name)
        and default.func.id in ("Body", "Form")
    )
    # `title: Annotated[str, Body()]`
    return marked_by_default or bool({"Body", "Form"} & _names(cast(ast.expr, argument.annotation)))


def _request_name_fields() -> dict[tuple[str, str], str]:
    """The annotation of every name field a route of a database-writing router can be sent.

    Of every router module that holds a write statement: the models its routes
    take, however the annotation wraps them (``List[Model]``, ``Optional``),
    the models those nest and the base classes they inherit fields from, also
    when the model is defined in another router module (every module that
    defines a class of that name is read), and a name a route takes as a body
    or form parameter of its own (keyed by the route).
    """
    trees = {path: ast.parse(path.read_text()) for path in sorted(ROUTERS.rglob("*.py"))}
    defined: dict[str, list[ast.ClassDef]] = {}
    for tree in trees.values():
        for node in ast.walk(tree):
            if isinstance(node, ast.ClassDef):
                defined.setdefault(node.name, []).append(node)

    found: dict[tuple[str, str], str] = {}
    for path, tree in trees.items():
        if not WRITES.search(path.read_text()):
            continue
        local = {node.name: node for node in ast.walk(tree) if isinstance(node, ast.ClassDef)}

        def resolve(name: str) -> list[ast.ClassDef]:
            return [local[name]] if name in local else defined.get(name, [])

        pending: list[str] = []
        for node in ast.walk(tree):
            if not (isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.decorator_list):
                continue
            positional = node.args.args
            defaults = [None] * (len(positional) - len(node.args.defaults)) + list(node.args.defaults)
            for argument, default in [*zip(positional, defaults), *zip(node.args.kwonlyargs, node.args.kw_defaults)]:
                if argument.annotation is None:
                    continue
                pending.extend(_names(argument.annotation))
                if argument.arg in NAME_FIELDS and _sent_in_the_body(argument, default):
                    found[(node.name, argument.arg)] = ast.unparse(argument.annotation)
        seen: set[str] = set()
        while pending:
            name = pending.pop()
            if name in seen:
                continue
            seen.add(name)
            for model in resolve(name):
                for base in model.bases:
                    pending.extend(_names(base))
                for statement in _own_fields(model):
                    pending.extend(_names(statement.annotation))
                # A field is the model's own or the nearest base's that declares it.
                for field in NAME_FIELDS:
                    annotation = _field_annotation(model, field, resolve)
                    if annotation is None:
                        continue
                    # Two classes of one name that disagree: the one off the shared type is kept.
                    if found.get((name, field)) not in (None, "RecordName", "Optional[RecordName]"):
                        continue
                    found[(name, field)] = annotation
    return found


def _field_annotation(model: ast.ClassDef, field: str, resolve) -> str | None:
    for statement in _own_fields(model):
        if cast(ast.Name, statement.target).id == field:
            return ast.unparse(statement.annotation)
    for base in model.bases:
        for name in _names(base):
            for parent in resolve(name):
                inherited = _field_annotation(parent, field, resolve)
                if inherited is not None:
                    return inherited
    return None


def test_every_name_a_database_writing_route_takes_is_on_the_shared_type():
    fields = _request_name_fields()
    # The scan sees the fields this file tests, so a new one cannot be left out of either list.
    assert sorted(f"{model}.{field}" for model, field in set(fields) - set(EXEMPT)) == sorted(NAMED_IDS)
    assert set(EXEMPT) <= set(fields)
    for key, annotation in fields.items():
        if key not in EXEMPT:
            assert annotation in ("RecordName", "Optional[RecordName]"), key


def test_the_scan_follows_wrapped_and_nested_models():
    fields = _request_name_fields()
    # `save_pppoe_session_labels` takes a `List[...]`; `SeparatorUpsert` is nested in the batch body.
    assert ("PPPoESessionLabelDefinitionResponse", "name") in fields
    assert ("SeparatorUpsert", "label") in fields
    assert ("ProviderUpsertInput", "displayName") in fields


def test_the_scan_sees_an_inherited_name_and_a_name_sent_as_a_parameter(tmp_path, monkeypatch):
    (tmp_path / "base.py").write_text(
        "class Named(BaseModel):\n"
        "    name: str\n"
    )
    (tmp_path / "things.py").write_text(
        "from .base import Named\n"
        "class ThingCreate(Named):\n"
        "    colour: str\n"
        "@router.post('')\n"
        "async def create_thing(body: ThingCreate, conn):\n"
        "    await conn.execute('INSERT INTO things (name) VALUES ($1)', body.name)\n"
        "@router.put('/{thing_id}')\n"
        "async def rename_thing(thing_id: str, title: str = Body(...), name: str = ''):\n"
        "    await conn.execute('UPDATE things SET title = $2 WHERE id = $1', thing_id, title)\n"
        "@router.put('/{thing_id}/label')\n"
        "async def label_thing(thing_id: str, label: Annotated[str, Body()], body: Twice):\n"
        "    await conn.execute('UPDATE things SET label = $2 WHERE id = $1', thing_id, label)\n"
    )
    # A class name two other modules define: both are read, and the one off the shared type is kept.
    (tmp_path / "one.py").write_text("class Twice(BaseModel):\n    name: RecordName\n")
    (tmp_path / "two.py").write_text("class Twice(BaseModel):\n    name: str\n")
    monkeypatch.setitem(globals(), "ROUTERS", tmp_path)
    assert _request_name_fields() == {
        ("ThingCreate", "name"): "str",
        ("Named", "name"): "str",
        ("rename_thing", "title"): "str",
        ("label_thing", "label"): "Annotated[str, Body()]",
        ("Twice", "name"): "str",
    }


@pytest.mark.parametrize("sent, stored", [
    ("Lab", "Lab"), ("  Lab  ", "Lab"), ("\tLab\n", "Lab"), ("Two words", "Two words"), (" a ", "a"),
])
def test_a_name_is_stored_without_the_spaces_around_it(sent, stored):
    assert TypeAdapter(RecordName).validate_python(sent) == stored


@pytest.mark.parametrize("sent", BLANK, ids=repr)
def test_a_name_of_only_spaces_is_no_name(sent):
    with pytest.raises(ValidationError):
        TypeAdapter(RecordName).validate_python(sent)


@pytest.mark.parametrize("model, field, fields, _longest", NAMED, ids=NAMED_IDS)
def test_each_named_record_trims_its_name_and_refuses_a_blank_one(model: type[BaseModel], field, fields, _longest):
    assert getattr(model(**{field: "  Lab  "}, **fields), field) == "Lab"
    for sent in BLANK:
        with pytest.raises(ValidationError):
            model(**{field: sent}, **fields)


@pytest.mark.parametrize(
    "model, field, fields, longest",
    [row for row in NAMED if row[3] is not None],
    ids=[name for name, row in zip(NAMED_IDS, NAMED) if row[3] is not None],
)
def test_the_longest_name_is_counted_without_the_spaces_around_it(model: type[BaseModel], field, fields, longest):
    assert getattr(model(**{field: f"  {'n' * longest}  "}, **fields), field) == "n" * longest
    with pytest.raises(ValidationError):
        model(**{field: "n" * (longest + 1)}, **fields)


@pytest.mark.parametrize("model, field", [
    (orgs.OrgUpdateInput, "name"),
    (session_router.SiteUpdateRequest, "name"),
    (session_router.InstanceUpdateRequest, "name"),
    (oauth_config.ProviderUpsertInput, "displayName"),
    (user_management.UpdateUserRequest, "name"),
], ids=lambda value: getattr(value, "__name__", value))
def test_an_update_may_leave_the_name_out(model: type[BaseModel], field):
    assert getattr(model(), field) is None
    assert getattr(model(**{field: None}), field) is None


# --- the organization routes -------------------------------------------------

NOW = datetime(2026, 1, 1)
STORED = {"id": "lab", "name": "Lab", "description": "old text", "createdAt": NOW, "updatedAt": NOW}


class _OrgConn:
    """Answers the organization handlers' lookups and records what the one write binds."""

    def __init__(self):
        self.written: tuple | None = None

    async def fetchval(self, sql, *args):
        return None  # the organization id is free

    async def fetchrow(self, sql, *args):
        if sql.lstrip().startswith("SELECT"):
            return STORED
        assert self.written is None
        self.written = args
        return {**STORED, "id": args[0], "name": args[1], "description": args[2], "member_count": 0}


@pytest.fixture
def org_routes(monkeypatch):
    """The organization routes over a stub connection, for an administrator."""
    async def allow(_request):
        return None

    monkeypatch.setattr(orgs, "require_super_admin", allow)
    monkeypatch.setattr(orgs, "org_enforcement_enabled", lambda: True)
    conn = _OrgConn()
    app = FastAPI()
    app.include_router(orgs.router)
    app.dependency_overrides[org_scope.org_conn_admin] = lambda: conn
    return TestClient(app), conn


def test_an_organization_is_created_with_the_trimmed_name_and_an_id_made_from_it(org_routes):
    client, conn = org_routes
    response = client.post("/organizations", json={"name": "  Test Lab  ", "description": "text"})
    assert response.status_code == 200
    assert conn.written == ("test-lab", "Test Lab", "text")


def test_an_organization_is_renamed_to_the_trimmed_name(org_routes):
    client, conn = org_routes
    assert client.patch("/organizations/lab", json={"name": "  Lab 2  "}).status_code == 200
    assert conn.written == ("lab", "Lab 2", "old text")


@pytest.mark.parametrize("sent", BLANK, ids=repr)
def test_an_organization_route_refuses_a_blank_name_before_any_write(org_routes, sent):
    client, conn = org_routes
    assert client.post("/organizations", json={"name": sent}).status_code == 422
    assert client.patch("/organizations/lab", json={"name": sent}).status_code == 422
    assert conn.written is None


def test_an_organization_update_without_a_name_keeps_the_stored_one(org_routes):
    client, conn = org_routes
    assert client.patch("/organizations/lab", json={"description": "new text"}).status_code == 200
    assert conn.written == ("lab", "Lab", "new text")


# --- the provider handlers -----------------------------------------------------

PROVIDER = {"providerId": "oidc", "clientId": "id", "clientSecret": "secret"}


class _NoWrites:
    """A connection the provider routes may not reach with a blank name."""

    def __getattr__(self, name):
        raise AssertionError(f"the handler ran conn.{name} for a blank name")


@pytest.mark.parametrize("sent", BLANK, ids=repr)
def test_a_provider_route_refuses_a_blank_name_before_any_query(monkeypatch, sent):
    async def allow(_request):
        return None

    monkeypatch.setattr(oauth_config, "require_super_admin", allow)
    app = FastAPI()
    app.include_router(oauth_config.router)
    app.dependency_overrides[org_scope.org_conn_admin] = lambda: _NoWrites()
    client = TestClient(app)
    prefix = oauth_config.router.prefix
    assert client.post(prefix, json={**PROVIDER, "displayName": sent}).status_code == 422
    assert client.put(f"{prefix}/oidc", json={"displayName": sent}).status_code == 422


def test_a_provider_is_still_not_created_without_a_name(monkeypatch):
    async def allow(_request):
        return None

    monkeypatch.setattr(oauth_config, "require_super_admin", allow)
    body = oauth_config.ProviderUpsertInput(**PROVIDER)
    with pytest.raises(HTTPException) as refused:
        asyncio.run(oauth_config.upsert_provider(body, cast(Any, SimpleNamespace()), cast(Any, None)))
    assert refused.value.status_code == 400


# --- a name that is taken ------------------------------------------------------

class _TakenConn:
    """Answers the session handlers' lookups; the one write finds the name taken."""

    def __init__(self):
        self.writes = 0

    async def fetchval(self, query, *args):
        return "org-1" if '"orgId"' in query else "ADMIN"

    async def fetchrow(self, query, *args):
        if query.lstrip().startswith(("INSERT", "UPDATE")):
            self.writes += 1
            raise asyncpg.UniqueViolationError("duplicate key value violates unique constraint")
        return {
            "org_id": "org-1", "siteId": "site-1", "name": "edge", "host": "192.0.2.1", "sshPort": 22,
            "sshUsername": None, "vyosVersion": "1.5", "commitConfirmEnabled": False,
        }


def _session_request() -> Request:
    return cast(Request, SimpleNamespace(state=SimpleNamespace(user={"id": "user-1"}), headers={}, cookies={}))


TAKEN = {
    "create_site": lambda conn: session_router.create_site(
        _session_request(), session_router.SiteCreateRequest(name=" HQ "), conn),
    "update_site": lambda conn: session_router.update_site(
        _session_request(), "site-1", session_router.SiteUpdateRequest(name=" HQ "), conn),
    "create_instance": lambda conn: session_router.create_instance(
        _session_request(), session_router.InstanceCreateRequest(name=" edge ", **{**INSTANCE, "site_id": "site-1"}), conn),
    "update_instance": lambda conn: session_router.update_instance(
        _session_request(), "inst-1", session_router.InstanceUpdateRequest(name=" edge-2 "), conn),
}


@pytest.mark.parametrize("handler", sorted(TAKEN))
def test_a_site_or_instance_name_that_is_taken_is_a_conflict_not_a_server_error(monkeypatch, handler):
    async def same_org(request, conn, org_id):
        return None

    monkeypatch.setattr(session_router, "assert_row_in_acting_org", same_org)
    conn = _TakenConn()
    with pytest.raises(HTTPException) as refused:
        asyncio.run(TAKEN[handler](cast(Any, conn)))
    assert conn.writes == 1
    assert refused.value.status_code == 409
    expected = "site with this name" if handler.endswith("site") else "instance with this name"
    assert expected in refused.value.detail
