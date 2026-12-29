"""A record's name is stored without the spaces around it, and never blank (#2147).

Organizations, sites, instances and API tokens are named by a person. Each
request model used to check the length of the name as sent, so a name of only
spaces was stored. They share ``record_name.RecordName`` now.

An organization's description is cleared with null, as a site's and an
instance's are (#2180).
"""

import ast
import asyncio
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace
from typing import Any, cast

import pytest
from pydantic import BaseModel, TypeAdapter, ValidationError

from record_name import RecordName
from routers.organizations import organizations as orgs
from routers.session import session as session_router
from routers.tokens import tokens as tokens_router

ROUTERS = Path(__file__).resolve().parent.parent / "routers"

# Request models whose `name` is not the required name of a record, with the reason.
EXEMPT = {
    "CreateUserRequest": "a user's display name is optional",
    "UpdateUserRequest": "a user's display name is optional",
}

INSTANCE = {"site_id": "s", "host": "192.0.2.1", "api_key": "k", "vyos_version": "1.5"}

# (model, the other fields a valid body needs, the longest name it takes or None)
NAMED = [
    (orgs.OrgCreateInput, {}, None),
    (orgs.OrgUpdateInput, {}, None),
    (session_router.SiteCreateRequest, {}, 255),
    (session_router.SiteUpdateRequest, {}, 255),
    (session_router.InstanceCreateRequest, INSTANCE, 255),
    (session_router.InstanceUpdateRequest, {}, 255),
    (tokens_router.TokenCreateRequest, {}, 100),
]
NAMED_IDS = [model.__name__ for model, _fields, _longest in NAMED]

BLANK = ["", " ", "   ", "\t", "\n", " \t\n ", "\u00a0", "\u2003"]


def _database_router_models() -> dict[str, tuple[Path, ast.ClassDef]]:
    """Every model a handler of a database-backed router takes as an argument."""
    found: dict[str, tuple[Path, ast.ClassDef]] = {}
    for path in sorted(ROUTERS.rglob("*.py")):
        tree = ast.parse(path.read_text())
        if not any(
            isinstance(node, ast.Import) and any(alias.name == "asyncpg" for alias in node.names)
            for node in ast.walk(tree)
        ):
            continue
        classes = {node.name: node for node in ast.walk(tree) if isinstance(node, ast.ClassDef)}
        for node in ast.walk(tree):
            if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            for arg in node.args.args + node.args.kwonlyargs:
                if isinstance(arg.annotation, ast.Name) and arg.annotation.id in classes:
                    found[arg.annotation.id] = (path, classes[arg.annotation.id])
    return found


def _name_annotation(model: ast.ClassDef) -> str | None:
    for statement in model.body:
        if (
            isinstance(statement, ast.AnnAssign)
            and isinstance(statement.target, ast.Name)
            and statement.target.id == "name"
        ):
            return ast.unparse(statement.annotation)
    return None


def test_every_request_model_of_a_database_router_names_its_record_with_the_shared_type():
    models = _database_router_models()
    named = {
        name: _name_annotation(model)
        for name, (_path, model) in models.items()
        if _name_annotation(model) is not None
    }
    # The scan sees the models this file tests, so a new one cannot be left out of either.
    assert sorted(set(named) - set(EXEMPT)) == sorted(NAMED_IDS)
    assert set(EXEMPT) <= set(named)
    for name, annotation in named.items():
        if name in EXEMPT:
            assert annotation == "Optional[str]", name
        else:
            assert annotation in ("RecordName", "Optional[RecordName]"), name


@pytest.mark.parametrize("sent, stored", [
    ("Lab", "Lab"), ("  Lab  ", "Lab"), ("\tLab\n", "Lab"), ("Two words", "Two words"), (" a ", "a"),
])
def test_a_name_is_stored_without_the_spaces_around_it(sent, stored):
    assert TypeAdapter(RecordName).validate_python(sent) == stored


@pytest.mark.parametrize("sent", BLANK, ids=repr)
def test_a_name_of_only_spaces_is_no_name(sent):
    with pytest.raises(ValidationError):
        TypeAdapter(RecordName).validate_python(sent)


@pytest.mark.parametrize("model, fields, _longest", NAMED, ids=NAMED_IDS)
def test_each_named_record_trims_its_name_and_refuses_a_blank_one(model: type[BaseModel], fields, _longest):
    assert cast(Any, model(name="  Lab  ", **fields)).name == "Lab"
    for sent in BLANK:
        with pytest.raises(ValidationError):
            model(name=sent, **fields)


@pytest.mark.parametrize(
    "model, fields, longest",
    [row for row in NAMED if row[2] is not None],
    ids=[model.__name__ for model, _fields, longest in NAMED if longest is not None],
)
def test_the_longest_name_is_counted_without_the_spaces_around_it(model: type[BaseModel], fields, longest):
    assert cast(Any, model(name=f"  {'n' * longest}  ", **fields)).name == "n" * longest
    with pytest.raises(ValidationError):
        model(name="n" * (longest + 1), **fields)


@pytest.mark.parametrize("model", [
    orgs.OrgUpdateInput, session_router.SiteUpdateRequest, session_router.InstanceUpdateRequest,
], ids=lambda model: model.__name__)
def test_an_update_may_leave_the_name_out(model: type[BaseModel]):
    assert cast(Any, model()).name is None
    assert cast(Any, model(name=None)).name is None


# --- the organization handlers ---------------------------------------------

NOW = datetime(2026, 1, 1)
STORED = {"id": "lab", "name": "Lab", "description": "old text", "createdAt": NOW, "updatedAt": NOW}


class _Conn:
    """Answers the handlers' lookups and records what the one write binds."""

    def __init__(self):
        self.written: tuple | None = None

    async def fetchval(self, sql, *args):
        return None  # the organization id is free; enforcement is not counted

    async def fetchrow(self, sql, *args):
        if sql.lstrip().startswith("SELECT"):
            return STORED
        assert self.written is None
        self.written = args
        return {**STORED, "id": args[0], "name": args[1], "description": args[2], "member_count": 0}


@pytest.fixture(autouse=True)
def _administrator(monkeypatch):
    async def allow(_request):
        return None

    monkeypatch.setattr(orgs, "require_super_admin", allow)
    monkeypatch.setattr(orgs, "org_enforcement_enabled", lambda: True)


def _update(**fields) -> tuple:
    conn = _Conn()
    body = orgs.OrgUpdateInput(**fields)
    asyncio.run(orgs.update_organization("lab", body, cast(Any, SimpleNamespace()), cast(Any, conn)))
    assert conn.written is not None
    return conn.written


def _create(**fields) -> tuple:
    conn = _Conn()
    body = orgs.OrgCreateInput(**fields)
    asyncio.run(orgs.create_organization(body, cast(Any, SimpleNamespace()), cast(Any, conn)))
    assert conn.written is not None
    return conn.written


def test_organization_description_sent_as_null_is_cleared():
    assert _update(description=None) == ("lab", "Lab", None)


def test_organization_description_sent_with_text_is_written():
    assert _update(description="new text") == ("lab", "Lab", "new text")


def test_organization_description_not_sent_is_left_alone():
    assert _update(name="Lab 2") == ("lab", "Lab 2", "old text")
    assert _update() == ("lab", "Lab", "old text")


def test_organization_name_sent_as_null_is_left_alone():
    assert _update(name=None, description=None) == ("lab", "Lab", None)


def test_organization_is_renamed_to_the_trimmed_name():
    assert _update(name="  Lab 2  ") == ("lab", "Lab 2", "old text")


def test_organization_is_created_with_the_trimmed_name_and_an_id_made_from_it():
    assert _create(name="  Test Lab  ", description="text") == ("test-lab", "Test Lab", "text")


def test_organization_update_no_longer_answers_a_blank_name_itself():
    """The model refuses it (422), as the site and instance models do; the handler has no second check."""
    source = (ROUTERS / "organizations" / "organizations.py").read_text()
    assert "Name cannot be empty" not in source
    assert ".strip()" not in source
