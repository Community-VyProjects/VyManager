"""A refused request is answered without what it sent.

FastAPI's own 422 carries ``input`` beside each error: the value of the field,
and for a missing field the whole body. A user create that left out the site
role was answered with its password, and an instance create with its API key.
"""

from typing import Optional

import pytest
from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.testclient import TestClient
from pydantic import BaseModel, Field

import org_scope
import validation_errors
from routers import user_management

SECRET = "correct-horse-battery"


class _Body(BaseModel):
    name: str = Field(..., min_length=3)
    secret: str = Field(..., min_length=8, max_length=32)
    count: Optional[int] = None


def _app(installed: bool = True) -> FastAPI:
    app = FastAPI()
    if installed:
        validation_errors.install(app)

    @app.post("/things")
    async def create_thing(body: _Body, limit: int = 1):
        return {"ok": True}

    return app


@pytest.mark.parametrize("sent, where", [
    ({"secret": SECRET}, ["body", "name"]),                       # a missing field: `input` is the whole body
    ({"name": "ab", "secret": SECRET}, ["body", "name"]),
    ({"name": "abc", "secret": SECRET + SECRET}, ["body", "secret"]),  # the secret itself is refused
    ({"name": "abc", "secret": SECRET, "count": SECRET}, ["body", "count"]),
])
def test_a_refused_body_is_answered_with_where_and_why_and_not_with_what_was_sent(sent, where):
    refused = TestClient(_app()).post("/things", json=sent)
    assert refused.status_code == 422
    detail = refused.json()["detail"]
    assert [item["loc"] for item in detail] == [where]
    for item in detail:
        assert item["type"] and item["msg"]
        assert "input" not in item
    assert SECRET not in refused.text


def test_a_refused_query_value_and_a_body_that_is_no_json_are_not_sent_back_either():
    client = TestClient(_app())
    refused = client.post(f"/things?limit={SECRET}", json={"name": "abc", "secret": "12345678"})
    assert refused.status_code == 422
    assert refused.json()["detail"][0]["loc"] == ["query", "limit"]
    assert SECRET not in refused.text
    refused = client.post("/things", content='{"secret": "' + SECRET, headers={"content-type": "application/json"})
    assert refused.status_code == 422
    assert SECRET not in refused.text


def test_a_valid_request_is_answered_as_before():
    assert TestClient(_app()).post("/things", json={"name": "abc", "secret": "12345678"}).json() == {"ok": True}


def test_fastapi_alone_would_send_the_body_back():
    """What the handler is for: without it the answer of the same route holds the secret."""
    assert SECRET in TestClient(_app(installed=False)).post("/things", json={"secret": SECRET}).text


def test_the_application_answers_every_refused_request_this_way():
    from app import app

    assert app.exception_handlers[RequestValidationError] is validation_errors.request_validation_error


class _NoQueries:
    """A connection a refused request never reaches."""

    def __getattr__(self, name):
        raise AssertionError(f"the handler ran conn.{name} for a refused request")


@pytest.mark.parametrize("sent", [
    {"email": "new@example.com", "password": SECRET},                           # no site role
    {"email": "new@example.com", "password": SECRET[:5], "site_role": "VIEWER"},   # too short
    {"email": "new@example.com", "password": SECRET * 10, "site_role": "VIEWER"},  # too long
    {"email": "not an address", "password": SECRET, "site_role": "VIEWER"},
    {"name": "  ", "email": "new@example.com", "password": SECRET, "site_role": "VIEWER"},
])
def test_a_refused_user_create_does_not_answer_with_the_password(monkeypatch, sent):
    async def allow(_request):
        return None

    monkeypatch.setattr(user_management, "require_super_admin", allow)
    app = FastAPI()
    validation_errors.install(app)
    app.include_router(user_management.router)
    app.dependency_overrides[org_scope.org_conn_admin] = lambda: _NoQueries()
    refused = TestClient(app).post("/user-management/users", json=sent)
    assert refused.status_code == 422
    assert sent["password"] not in refused.text
    assert SECRET[:5] not in refused.text
