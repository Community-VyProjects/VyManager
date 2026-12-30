"""The authentication middleware reads the login through ``middleware.session.login_token``."""

import base64
import hashlib
import hmac
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import session_cookie
from middleware.auth import AuthenticationMiddleware

SECRET = b"login-cookie-test"
REFUSED = "Authentication required. The request carries no valid login."


def _signed(token: str) -> str:
    signature = base64.b64encode(hmac.new(SECRET, token.encode(), hashlib.sha256).digest()).decode()
    return f"{token}.{signature}"


@pytest.fixture
def client(monkeypatch):
    """The app behind the middleware; ``looked_up`` collects the tokens it asked the database for."""
    monkeypatch.setattr(session_cookie, "_secret", SECRET)
    looked_up = []

    class Conn:
        async def fetchrow(self, query, *args):
            looked_up.append(args)
            return None

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

    app = FastAPI()
    app.state.db_pool = SimpleNamespace(acquire=Conn)
    app.add_middleware(AuthenticationMiddleware)

    @app.get("/vyos/secret")
    @app.post("/session/restore")
    async def reached():
        return {"reached": True}

    with TestClient(app, raise_server_exceptions=False) as test_client:
        yield SimpleNamespace(http=test_client, looked_up=looked_up)


def _cookie(value):
    return {"Cookie": f"better-auth.session_token={value}"} if value else {}


NOT_A_LOGIN = {
    "none": "",
    "no signature": "token",
    "another signature": "token." + "A" * 43 + "=",
    # 43 characters outside ASCII: refused like any other, not an error of the comparison.
    "not ascii": "token." + "%C3%A9" * 43 + "=",
}


@pytest.mark.parametrize("value", NOT_A_LOGIN.values(), ids=NOT_A_LOGIN.keys())
def test_a_request_without_a_valid_login_is_refused_before_the_database(client, value):
    answer = client.http.get("/vyos/secret", headers=_cookie(value))
    assert (answer.status_code, answer.json()) == (401, {"detail": REFUSED})
    assert answer.headers["WWW-Authenticate"] == "Bearer"
    assert client.looked_up == []


@pytest.mark.parametrize("value", NOT_A_LOGIN.values(), ids=NOT_A_LOGIN.keys())
def test_a_path_that_decides_itself_is_reached_without_a_login(client, value):
    assert client.http.post("/session/restore", headers=_cookie(value)).json() == {"reached": True}
    assert client.looked_up == []


def test_a_signed_cookie_is_looked_up_by_the_token_it_carries(client):
    answer = client.http.get("/vyos/secret", headers=_cookie(_signed("tok-1")))
    assert (answer.status_code, answer.json()) == (401, {"detail": "Session not found or expired"})
    assert client.looked_up == [("tok-1",)]
