"""Power and system-updates op paths come from mappers, not the routers.

Both lab op trees have the same ``reboot``/``poweroff`` children,
``show reboot`` and ``show system updates``, so each mapper is one class for
every version. The power router and ``system_updates`` load the mapper and send
its path unchanged.
"""

import ast
import asyncio
import threading
from contextlib import asynccontextmanager
from datetime import date
from pathlib import Path
from types import SimpleNamespace
from typing import cast

import pytest
import requests
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient

import device_keys
import routers.show as show
import routers.site_updates.site_updates as site_updates
from rbac_permissions import FeatureGroup, PermissionLevel
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.power import PowerMapper
from vyos_mappers.system.updates import SystemUpdatesMapper

BACKEND = Path(__file__).resolve().parents[1]
ROLLING = "2026.09.23-0027-rolling"
VERSIONS = ["1.4.3", "1.5", ROLLING, ""]
UPDATES = (
    "Current version: 2026.09.23-0027-rolling\n\n"
    "Update available: 2026.11.22-0018-rolling\n"
    "Update URL: https://example.invalid/vyos.iso\n"
)
CHECK_URL = "https://example.invalid/version.json"
NOT_CONFIGURED = "system update-check not configured\n"
# Both labs' texts for a version list naming the running image, one naming no
# image URL or no version, an empty one, and a URL that did not answer.
UP_TO_DATE = "No available updates for your system \ncurrent version: 1.4.3\nremote version: 1.4.3\n"
NO_IMAGE_URL = "Current version: 1.4.3\n\nUpdate available: 9.9-T\nUpdate URL: None\n"
NO_VERSION = "Current version: 1.4.3\n\nUpdate available: None\nUpdate URL: None\n"
EMPTY_VERSION = "Current version: 1.4.3\n\nUpdate available: \nUpdate URL: https://example.invalid/vyos.iso\n"
NOT_FOUND = "Update not found\n"
NO_ANSWER = "Connecting error: HTTPConnectionPool(host='127.0.0.1', port=18081): Max retries exceeded\nUpdate not found\n"
STATES = [
    (UPDATES, "ok", "2026.09.23-0027-rolling", "2026.11.22-0018-rolling", "https://example.invalid/vyos.iso"),
    (UP_TO_DATE, "ok", "1.4.3", None, None),
    (NO_IMAGE_URL, "ok", "1.4.3", "9.9-T", None),
    (NO_VERSION, "check_failed", "1.4.3", None, None),
    (EMPTY_VERSION, "check_failed", "1.4.3", None, None),
    (NOT_FOUND, "check_failed", None, None, None),
    (NO_ANSWER, "check_failed", None, None, None),
    ("", "check_failed", None, None, None),
    (NOT_CONFIGURED, "not_configured", None, None, None),
]


# ==================== Mappers ====================


@pytest.mark.parametrize("version", VERSIONS)
def test_registry_returns_one_class_for_every_version(version):
    assert type(CommandMapperRegistry.get_mapper("power", version)) is PowerMapper
    assert type(CommandMapperRegistry.get_mapper("system_updates", version)) is SystemUpdatesMapper


@pytest.mark.parametrize("version", VERSIONS)
def test_paths_match_the_op_tree(version):
    power = PowerMapper(version)
    assert power.get_now_path() == ["now"]
    assert power.get_cancel_path() == ["cancel"]
    assert power.get_at_path("19:30") == ["at", "19:30"]
    assert power.get_at_path("9:05", date(2030, 7, 1)) == ["at", "9:05", "date", "01/07/2030"]
    assert power.get_in_path("5") == ["in", "5"]
    assert power.get_status_show_path() == ["reboot"]
    assert SystemUpdatesMapper(version).get_updates_show_path() == ["system", "updates"]


def _function(rel: str, name: str) -> ast.FunctionDef | ast.AsyncFunctionDef:
    tree = ast.parse((BACKEND / rel).read_text())
    return next(
        node
        for node in tree.body
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name == name
    )


@pytest.mark.parametrize(
    "rel,name",
    [
        ("routers/power/power.py", "_action_path"),
        ("routers/power/power.py", "_run_power_action"),
        ("routers/power/power.py", "get_scheduled_power_status"),
        ("system_updates.py", "read_system_updates"),
    ],
    ids=lambda value: value,
)
def test_only_mappers_build_an_op_path(rel, name):
    body = _function(rel, name).body  # the signature's Callable[[], ...] is not a path
    for node in (inner for stmt in body for inner in ast.walk(stmt)):
        assert not isinstance(node, ast.List), f"{rel} {name} builds a path list"
        if isinstance(node, ast.Compare):
            for side in ast.walk(node):
                if isinstance(side, ast.Constant) and isinstance(side.value, str):
                    assert "1.4" not in side.value and "1.5" not in side.value, name


# ==================== GET /vyos/show/system-updates ====================


class StubDevice:
    def __init__(self, holder):
        self.holder = holder

    def retrieve_return_values(self, path):
        assert path == ["system", "update-check", "url"]
        self.holder["threads"].append(threading.current_thread())
        reply = self.holder["urls"]
        if isinstance(reply, Exception):
            raise reply
        return reply

    def show(self, path):
        self.holder["paths"].append(path)
        self.holder["threads"].append(threading.current_thread())
        reply = self.holder["reply"]
        if isinstance(reply, Exception):
            raise reply
        return reply


@pytest.fixture
def holder():
    return {
        "version": "1.4.3",
        "urls": SimpleNamespace(status=200, result=[CHECK_URL], error=False),
        "reply": SimpleNamespace(status=200, result=UPDATES, error=None),
        "paths": [],
        "threads": [],
        "permissions": [],
        "loop_threads": set(),
    }


@pytest.fixture
def client(monkeypatch, holder):
    async def read(_request, feature):
        holder["permissions"].append(("read", feature))

    def service(_request):
        return SimpleNamespace(
            device=StubDevice(holder), get_version=lambda: holder["version"]
        )

    monkeypatch.setattr(show, "require_read_permission", read)
    monkeypatch.setattr(show, "get_live_vyos_service", service)

    app = FastAPI()

    @app.middleware("http")
    async def loop_thread(request: Request, call_next):
        holder["loop_threads"].add(threading.current_thread())
        return await call_next(request)

    app.include_router(show.router)
    return TestClient(app)


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_system_updates_reads_the_mapper_path_off_the_event_loop(client, holder, version):
    holder["version"] = version
    response = client.get("/vyos/show/system-updates")
    assert response.status_code == 200, response.text
    assert response.json() == {
        "status": "ok",
        "check_url": CHECK_URL,
        "current_version": "2026.09.23-0027-rolling",
        "update_available": True,
        "available_version": "2026.11.22-0018-rolling",
        "update_url": "https://example.invalid/vyos.iso",
    }
    assert holder["paths"] == [["system", "updates"]]
    assert holder["loop_threads"], "middleware did not record the event-loop thread"
    assert not set(holder["threads"]) & holder["loop_threads"]
    assert holder["permissions"] == [("read", show.FeatureGroup.SYSTEM)]


@pytest.mark.parametrize("text,status,current,available,url", STATES)
def test_system_updates_tells_the_device_answers_apart(client, holder, text, status, current, available, url):
    holder["reply"] = SimpleNamespace(status=200, result=text, error=None)
    response = client.get("/vyos/show/system-updates")
    assert response.status_code == 200
    assert response.json() == {
        "status": status,
        "check_url": CHECK_URL,
        "current_version": current,
        "update_available": available is not None,
        "available_version": available,
        "update_url": url,
    }


@pytest.mark.parametrize(
    "reply,detail",
    [
        (SimpleNamespace(status=200, result={}, error="API Error 200: refused"), "Unable to read system updates"),
        (SimpleNamespace(status=500, result={}, error="HTTP Error 500: boom"), "Unable to read system updates"),
        (ConnectionError("device unreachable"), "Internal server error"),
    ],
)
def test_system_updates_failed_read_is_a_500(client, holder, reply, detail):
    holder["reply"] = reply
    response = client.get("/vyos/show/system-updates")
    assert response.status_code == 500
    assert response.json()["detail"] == detail


def test_an_unset_check_url_is_not_checked(client, site, holder):
    holder["urls"] = SimpleNamespace(status=200, result=[], error=False)
    body = client.get("/vyos/show/system-updates").json()
    assert (body["status"], body["check_url"]) == ("not_configured", None)
    assert site_updates._check_one_instance(INSTANCE, 0).status == "not_configured"
    assert holder["paths"] == []


def test_a_check_url_that_never_answers_is_a_failed_check(client, site, holder):
    # The router waits for the URL without a limit, so its own reply never comes.
    holder["reply"] = requests.exceptions.Timeout("Request timed out after 10 seconds")
    response = client.get("/vyos/show/system-updates")
    assert (response.status_code, response.json()["status"]) == (200, "check_failed")
    assert response.json()["check_url"] == CHECK_URL
    assert site_updates._check_one_instance(INSTANCE, 0).status == "check_failed"


@pytest.mark.parametrize(
    "asked,failure",
    [
        # A router that does not even name its URL is what hangs, whatever the URL is.
        ("urls", requests.exceptions.Timeout("Request timed out after 10 seconds")),
        ("urls", requests.exceptions.ConnectionError("Network error: refused")),
        ("reply", requests.exceptions.ConnectionError("Network error: connection lost")),
    ],
)
def test_a_router_that_does_not_answer_is_not_a_failed_check(client, site, holder, asked, failure):
    holder[asked] = failure
    assert client.get("/vyos/show/system-updates").status_code == 500
    assert site_updates._check_one_instance(INSTANCE, 0).status == "unreachable"


def test_a_refused_read_of_the_check_url_is_no_answer_about_updates(client, site, holder):
    holder["urls"] = SimpleNamespace(status=401, result={}, error="HTTP Error 401: Valid API key is required")
    response = client.get("/vyos/show/system-updates")
    assert (response.status_code, response.json()["detail"]) == (500, "Unable to read system updates")
    assert site_updates._check_one_instance(INSTANCE, 0).status == "error"


def test_system_updates_session_400_survives(client, monkeypatch):
    def no_session(_request):
        raise HTTPException(status_code=400, detail="No active session")

    monkeypatch.setattr(show, "get_live_vyos_service", no_session)
    response = client.get("/vyos/show/system-updates")
    assert response.status_code == 400
    assert response.json()["detail"] == "No active session"


def test_system_updates_path_comes_from_the_mapper(client, holder, monkeypatch):
    class Marked(SystemUpdatesMapper):
        def get_updates_show_path(self):
            return ["system", "updates", "mapper"]

    monkeypatch.setitem(CommandMapperRegistry._features, "system_updates", Marked)
    client.get("/vyos/show/system-updates")
    assert holder["paths"] == [["system", "updates", "mapper"]]


# ==================== Site updates fan-out ====================


INSTANCE = {
    "instance_id": "i1",
    "instance_name": "r1",
    "site_id": "s1",
    "org_id": "org-1",
    "host": "192.0.2.1",
    "api_key": "k",
    "vyos_version": "1.4.3",
    "protocol": "https",
    "port": 443,
    "verify_ssl": False,
    "is_active": True,
    "commit_confirm_enabled": False,
    "commit_confirm_minutes": 5,
    "timeout": 10,
}


@pytest.fixture
def site(monkeypatch, holder):
    seen = {}

    def instance_service(instance, org_id):
        seen.update(instance=instance, org_id=org_id)
        return SimpleNamespace(device=StubDevice(holder), get_version=lambda: instance["vyos_version"])

    monkeypatch.setattr(site_updates, "instance_service", instance_service)
    return seen


def test_site_check_reads_the_mapper_path(site, holder):
    status = site_updates._check_one_instance(INSTANCE, 7)
    assert status.status == "ok"
    assert status.available_version == "2026.11.22-0018-rolling"
    assert holder["paths"] == [["system", "updates"]]
    # Through the instance's own service, with when the row was read: an edit since makes it stale.
    assert (site["instance"]["id"], site["instance"][device_keys.ROW_READ], site["org_id"]) == ("i1", 7, "org-1")


@pytest.mark.parametrize("text,status,current,available,url", STATES)
def test_site_check_tells_the_device_answers_apart(site, holder, text, status, current, available, url):
    holder["reply"] = SimpleNamespace(status=200, result=text, error=None)
    result = site_updates._check_one_instance(INSTANCE, 0)
    assert (result.status, result.current_version, result.available_version, result.update_url) == (
        status, current, available, url,
    )
    assert result.update_available is (available is not None)


@pytest.mark.parametrize(
    "reply,status",
    [
        (SimpleNamespace(status=200, result=UPDATES, error="API Error 200: refused"), "error"),
        (SimpleNamespace(status=400, result=None, error="HTTP Error 400"), "error"),
        (ConnectionError("device unreachable"), "unreachable"),
    ],
)
def test_site_check_refused_or_failed_reply(site, holder, reply, status):
    holder["reply"] = reply
    result = site_updates._check_one_instance(INSTANCE, 0)
    assert result.status == status
    assert result.update_available is False


def test_site_check_path_comes_from_the_mapper(site, holder, monkeypatch):
    class Marked(SystemUpdatesMapper):
        def get_updates_show_path(self):
            return ["system", "updates", "mapper"]

    monkeypatch.setitem(CommandMapperRegistry._features, "system_updates", Marked)
    site_updates._check_one_instance(INSTANCE, 0)
    assert holder["paths"] == [["system", "updates", "mapper"]]


class SiteConn:
    """Stub org connection: the caller's site role and the site's instances."""

    def __init__(self, role):
        self.role = role

    async def fetchval(self, query, *_args):
        return self.role if "FROM users" in query else None

    async def fetch(self, _query, *_args):
        return [dict(INSTANCE, instance_id="i1", instance_name="r1"), dict(INSTANCE, instance_id="i2", instance_name="r2")]


@pytest.fixture
def fan_out(monkeypatch, site, holder):
    state = {"role": "VIEWER", "readable": {"i1"}, "checks": []}

    @asynccontextmanager
    async def scoped(_request):
        yield SiteConn(state["role"])

    async def allow(_request, _feature):
        return None

    async def check_permission(_conn, user_id, instance_id, feature, level, org_id=None):
        state["checks"].append((user_id, instance_id, feature, level))
        return instance_id in state["readable"]

    monkeypatch.setattr(site_updates, "_cache", {})
    monkeypatch.setattr(site_updates, "request_scoped_conn", scoped)
    monkeypatch.setattr(site_updates, "require_read_permission", allow)
    monkeypatch.setattr(site_updates, "check_permission", check_permission)
    monkeypatch.setattr("org_scope.ORG_ENFORCEMENT", False)
    request = SimpleNamespace(state=SimpleNamespace(user={"id": "u1"}))

    def call():
        return asyncio.run(site_updates.get_site_updates(cast(Request, request), "s1"))

    state["call"] = call
    return state


def test_site_rollup_skips_instances_without_system_read(fan_out, holder):
    summary = fan_out["call"]()
    assert [i.instance_id for i in summary.instances] == ["i1"]
    assert summary.total == 1
    assert holder["paths"] == [["system", "updates"]]
    assert fan_out["checks"] == [
        ("u1", "i1", FeatureGroup.SYSTEM, PermissionLevel.READ),
        ("u1", "i2", FeatureGroup.SYSTEM, PermissionLevel.READ),
    ]


@pytest.mark.parametrize(
    "text,counted",
    [(UPDATES, "with_updates"), (UP_TO_DATE, "up_to_date"), (NOT_CONFIGURED, "not_configured"), (NOT_FOUND, "check_failed")],
)
def test_site_rollup_counts_each_answer_once(fan_out, holder, text, counted):
    holder["reply"] = SimpleNamespace(status=200, result=text, error=None)
    summary = fan_out["call"]()
    counts = ("with_updates", "up_to_date", "not_configured", "check_failed", "unreachable", "inactive")
    assert {name: getattr(summary, name) for name in counts} == {name: int(name == counted) for name in counts}


def test_site_rollup_counts_a_refused_read_as_a_failed_check(fan_out, holder):
    holder["reply"] = SimpleNamespace(status=400, result={}, error="HTTP Error 400")
    summary = fan_out["call"]()
    assert (summary.check_failed, summary.unreachable, summary.instances[0].status) == (1, 0, "error")


def test_site_rollup_checks_an_instance_again_that_was_edited(fan_out, holder):
    fan_out["call"]()
    assert [i.cached for i in fan_out["call"]().instances] == [True]

    device_keys.row_changed("i1")

    assert [i.cached for i in fan_out["call"]().instances] == [False]
    assert len(holder["paths"]) == 2


def test_site_rollup_does_not_keep_a_check_that_an_edit_stopped(fan_out, holder, monkeypatch):
    working = site_updates.instance_service

    # Also when the edit came before the row was read and its service is not retired yet.
    def edited(instance, org_id):
        raise HTTPException(status_code=409, detail="edited")

    monkeypatch.setattr(site_updates, "instance_service", edited)
    assert [i.status for i in fan_out["call"]().instances] == ["unreachable"]
    monkeypatch.setattr(site_updates, "instance_service", working)
    assert [i.status for i in fan_out["call"]().instances] == ["ok"]


def test_site_rollup_serves_no_cached_status_without_system_read(fan_out, holder):
    fan_out["readable"] = {"i1", "i2"}
    fan_out["call"]()
    fan_out["readable"] = {"i1"}
    holder["paths"].clear()
    summary = fan_out["call"]()
    assert [i.instance_id for i in summary.instances] == ["i1"]
    assert summary.instances[0].cached is True
    assert holder["paths"] == []


def test_site_admin_sees_every_instance_without_feature_checks(fan_out):
    fan_out["role"] = "ADMIN"
    fan_out["readable"] = set()
    summary = fan_out["call"]()
    assert [i.instance_id for i in summary.instances] == ["i1", "i2"]
    assert fan_out["checks"] == []
