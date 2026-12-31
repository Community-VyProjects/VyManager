"""The bug reporter is the owner's GitHub connection: only their browser uses it (#2626).

The connection is kept per user, so an API token of the same user would reach the one the
owner made in the browser: post an issue in their name, or replace the code they are typing in.
"""

import json
from types import SimpleNamespace

import httpx
import pytest
from fastapi import FastAPI
from fastapi.routing import APIRoute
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
        "device_code": bug_report._SecureStr("code-of-the-owner"), "interval": 5, "next_poll": 0.0,
        "expires": bug_report._now() + 900,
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
        (method, route.path) for route in bug_report.router.routes
        if isinstance(route, APIRoute) for method in route.methods or ()}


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


UNREACHABLE = "Could not reach GitHub. Please try again later."


@pytest.mark.parametrize("path, body, detail", [
    ("/vyos/bug-report/github/device/start", None, UNREACHABLE),
    ("/vyos/bug-report/github/device/poll", None, UNREACHABLE),
    ("/vyos/bug-report/submit", REPORT, bug_report.REPORT_UNANSWERED),
], ids=["start", "poll", "submit"])
def test_a_github_that_does_not_answer_is_said(connected, github, path, body, detail):
    """A report may have been posted all the same, so its text does not just say to try again."""
    github.failure = httpx.ReadTimeout("no answer")
    answer = _client().post(path, json=body)
    assert (answer.status_code, answer.json()) == (502, {"detail": detail})


@pytest.mark.parametrize("path, body, status, expected", [
    ("/vyos/bug-report/github/device/start", None, 200, (502, {"detail": "Unexpected response from GitHub."})),
    ("/vyos/bug-report/github/device/poll", None, 200, (200, {"status": "pending"})),
    ("/vyos/bug-report/submit", REPORT, 201, (502, {"detail": bug_report.REPORT_UNANSWERED})),
], ids=["start", "poll", "submit"])
@pytest.mark.parametrize("page", ["<html>proxy</html>", "[]", '{"html_url": {}, "number": 7}'])
def test_an_answer_that_is_not_githubs(connected, github, path, body, status, expected, page):
    github.answer = httpx.Response(status, text=page)
    answer = _client().post(path, json=body)
    assert (answer.status_code, answer.json()) == expected


@pytest.mark.parametrize("error, said", [
    ("authorization_pending", "pending"),
    ("slow_down", "pending"),
    ("expired_token", "expired"),
    ("access_denied", "denied"),
    ("incorrect_device_code", "expired"),
    ("device_flow_disabled", "expired"),
])
def test_a_code_is_kept_only_while_it_can_still_connect(connected, github, error, said):
    github.answer = httpx.Response(200, json={"error": error})
    assert _client().post("/vyos/bug-report/github/device/poll").json() == {"status": said}
    assert (OWNER in bug_report._pending_device) is (said == "pending")


@pytest.mark.parametrize("answer", [
    {"error": "expired_token"}, {"error": "access_denied"}, {"access_token": "gho_new"},
], ids=lambda answer: next(iter(answer.values())))
def test_a_late_answer_leaves_the_code_started_meanwhile(connected, github, answer):
    newer = {**bug_report._pending_device[OWNER]}
    github.meanwhile = lambda: bug_report._pending_device.update({OWNER: newer})
    github.answer = httpx.Response(200, json=answer)
    _client().post("/vyos/bug-report/github/device/poll")
    assert bug_report._pending_device[OWNER] is newer


@pytest.mark.parametrize("wrong", [5, ["x"], {"a": 1}, ""], ids=repr)
def test_only_a_token_connects(connected, github, wrong):
    bug_report._wipe_token(OWNER)
    github.answer = httpx.Response(200, json={"access_token": wrong})
    assert _client().post("/vyos/bug-report/github/device/poll").json() == {"status": "pending"}
    assert bug_report._tokens == {}


def test_github_is_asked_less_often_once_it_says_so(connected, github, monkeypatch):
    """The dialog polls every 5 seconds; GitHub asks for 5 more, and later for 5 more again."""
    start = bug_report._now()
    clock = SimpleNamespace(now=start)
    monkeypatch.setattr(bug_report, "_now", lambda: clock.now)
    browser = _client()
    asked = []
    for second in range(0, 90, 5):
        clock.now = start + second
        github.answer = httpx.Response(200, json={
            "error": "slow_down" if second in (10, 40) else "authorization_pending"})
        before = len(github.sent)
        assert browser.post("/vyos/bug-report/github/device/poll").json() == {"status": "pending"}
        if len(github.sent) > before:
            asked.append(second)
    assert asked == [0, 5, 10, 20, 30, 40, 55, 70, 85]


@pytest.mark.parametrize("wrong", [None, {}])
@pytest.mark.parametrize("field", ["device_code", "user_code", "verification_uri", "interval", "expires_in"])
def test_a_code_the_owner_could_not_use_is_not_started(connected, github, field, wrong):
    before = dict(bug_report._pending_device)
    github.answer = httpx.Response(200, json={
        "device_code": "d", "user_code": "u", "verification_uri": "v", field: wrong})
    answer = _client().post("/vyos/bug-report/github/device/start")
    assert (answer.status_code, answer.json()) == (502, {"detail": "Unexpected response from GitHub."})
    assert bug_report._pending_device == before


@pytest.mark.parametrize("status, answered, detail", [
    (401, 401, "GitHub authorization failed or was revoked. Please reconnect."),
    (422, 502, "GitHub rejected the report. Please connect again to send it."),
    (504, 502, bug_report.REPORT_UNANSWERED),
])
def test_a_report_github_does_not_take(connected, github, status, answered, detail):
    """The connection is used up each time, so each text sends the owner to connect again."""
    github.answer = httpx.Response(status, json={"message": "no"})
    answer = _client().post("/vyos/bug-report/submit", json=REPORT)
    assert (answer.status_code, answer.json()) == (answered, {"detail": detail})
    assert bug_report._get_token(OWNER) is None


def test_a_title_lengthened_by_redaction_still_fits_github():
    title, _ = bug_report._build_issue(bug_report.ReportRequest.model_validate(
        {**REPORT, "title": " ".join(["8.8.8.8"] * 25)}))
    assert "8.8.8.8" not in title
    assert len(title) == bug_report.MAX_TITLE_CHARS
