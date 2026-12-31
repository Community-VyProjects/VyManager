"""The bug reporter is the owner's GitHub connection: only their browser uses it (#2626).

The connection is kept per user, so an API token of the same user would reach the one the
owner made in the browser: post an issue in their name, or replace the code they are typing in.
"""

import json
from types import SimpleNamespace

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from routers.bug_report import bug_report

REFUSED = {"detail": "An API token cannot do this. Sign in to VyManager in a browser."}
REPORT = {"title": "console crash", "description": "repro steps here"}
OWNER = "user-1"

ROUTES = [
    ("GET", "/vyos/bug-report/status", None),
    ("POST", "/vyos/bug-report/github/device/start", None),
    ("POST", "/vyos/bug-report/github/device/poll", None),
    ("POST", "/vyos/bug-report/preview", REPORT),
    ("POST", "/vyos/bug-report/submit", REPORT),
]


@pytest.fixture
def github(monkeypatch):
    """GitHub's side: what it was sent, and what it answers or how the request fails."""
    side = SimpleNamespace(sent=[], answer=httpx.Response(200, json={}), failure=None, meanwhile=None)

    def handle(request):
        side.sent.append(request)
        if side.meanwhile:
            side.meanwhile()
        if side.failure:
            raise side.failure
        return side.answer

    real = httpx.AsyncClient
    monkeypatch.setattr(
        bug_report.httpx, "AsyncClient", lambda **options: real(transport=httpx.MockTransport(handle), **options))
    return side


@pytest.fixture
def connected(monkeypatch):
    """The owner connected GitHub in the browser, and is connecting it again in another tab."""
    for store in ("_tokens", "_pending_device", "_user_submits"):
        monkeypatch.setattr(bug_report, store, {})
    monkeypatch.setattr(bug_report, "_global_submits", bug_report.deque())
    monkeypatch.setattr(bug_report, "feature_enabled", lambda: True)
    monkeypatch.setattr(bug_report, "GITHUB_REPO", "owner/repo")
    bug_report._store_token(OWNER, "gho_owner")
    bug_report._pending_device[OWNER] = {
        "device_code": bug_report._SecureStr("code-of-the-owner"), "interval": 5, "expires": bug_report._now() + 900,
    }


def _client(**state):
    app = FastAPI()

    @app.middleware("http")
    async def signed_in(request, call_next):
        request.state.user = {"id": OWNER}
        for name, value in state.items():
            setattr(request.state, name, value)
        return await call_next(request)

    app.include_router(bug_report.router)
    return TestClient(app, raise_server_exceptions=False)


def test_the_routes_here_are_all_the_router_has():
    assert {(method, path) for method, path, _ in ROUTES} == {
        (method, route.path) for route in bug_report.router.routes for method in route.methods}


@pytest.mark.parametrize("scopes", [[], ["read"]], ids=["write", "read-only"])
@pytest.mark.parametrize("method, path, body", ROUTES, ids=[path.rsplit("/", 1)[1] for _, path, _ in ROUTES])
def test_an_api_token_does_not_reach_the_owners_connection(connected, github, method, path, body, scopes):
    pending = dict(bug_report._pending_device)
    answer = _client(auth_method="api_token", api_token_scopes=scopes).request(method, path, json=body)
    assert (answer.status_code, answer.json()) == (403, REFUSED)
    assert github.sent == []
    assert bug_report._get_token(OWNER) == "gho_owner"
    assert bug_report._pending_device == pending


def test_the_browser_connects_and_reports(connected, github):
    browser = _client()
    bug_report._wipe_token(OWNER)
    github.answer = httpx.Response(200, json={
        "device_code": "new-code", "user_code": "ABCD-1234", "verification_uri": "https://github.com/login/device"})
    assert browser.post("/vyos/bug-report/github/device/start").json()["user_code"] == "ABCD-1234"
    github.answer = httpx.Response(200, json={"access_token": "gho_new"})
    assert browser.post("/vyos/bug-report/github/device/poll").json() == {"status": "connected"}
    assert browser.get("/vyos/bug-report/status").json() == {"enabled": True, "connected": True, "repo": "owner/repo"}

    preview = browser.post("/vyos/bug-report/preview", json=REPORT).json()
    github.answer = httpx.Response(201, json={"html_url": "https://github.com/owner/repo/issues/7", "number": 7})
    sent = browser.post("/vyos/bug-report/submit", json=REPORT)
    assert sent.json() == {"url": "https://github.com/owner/repo/issues/7", "number": 7}
    issue = json.loads(github.sent[-1].content)
    assert (issue["title"], issue["body"]) == (preview["title"], preview["body"])
    assert github.sent[-1].headers["Authorization"] == "token gho_new"
    assert browser.get("/vyos/bug-report/status").json()["connected"] is False


def test_one_connection_posts_one_issue(connected, github):
    """A second report sent while GitHub is still answering the first finds no connection."""
    during = []
    github.meanwhile = lambda: during.append(bug_report._get_token(OWNER))
    github.answer = httpx.Response(201, json={"html_url": "https://github.com/owner/repo/issues/7", "number": 7})
    assert _client().post("/vyos/bug-report/submit", json=REPORT).status_code == 200
    assert during == [None]


@pytest.mark.parametrize("path, body", [
    ("/vyos/bug-report/github/device/start", None),
    ("/vyos/bug-report/github/device/poll", None),
    ("/vyos/bug-report/submit", REPORT),
])
def test_a_github_that_cannot_be_reached_is_said(connected, github, path, body):
    github.failure = httpx.ConnectError("no route to host")
    answer = _client().post(path, json=body)
    assert (answer.status_code, answer.json()) == (502, {"detail": "Could not reach GitHub. Please try again later."})
