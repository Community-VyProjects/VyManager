"""GET /vyos/system/config/archive-diff: strict parse off the event loop, the fetch's size cap, hidden secrets."""

from typing import cast

import pytest
from fastapi import FastAPI

from tests.system_router_client import ROUTER, SystemService, system_client
from config_candidate.masking import MASK
from utils.archive_url import ArchiveFileTooLarge

LOCATION = "sftp://backup.lab/cfg/"
PARAMS = {"archive_location": LOCATION, "filename": "config.boot.2026-11-27-0800"}
RUNNING = {
    "system": {"config-management": {"commit-archive": {"location": [LOCATION]}}, "host-name": "r1"},
}


@pytest.fixture
def fetched():
    """The text the stubbed archive fetch returns."""
    return {"content": "system {\n    host-name r0\n}\n"}


@pytest.fixture
def offloaded():
    """Names of the callables the router ran through run_in_threadpool."""
    return []


@pytest.fixture
def running():
    """The running config of the stubbed router; a test adds to it before its request."""
    return dict(RUNNING)


@pytest.fixture
def client(monkeypatch, fetched, offloaded, running):
    from starlette.concurrency import run_in_threadpool as real

    async def fetch(_location, _filename, **_kwargs):
        return fetched["content"]

    async def recording(func, *args, **kwargs):
        offloaded.append(getattr(func, "__name__", repr(func)))
        return await real(func, *args, **kwargs)

    monkeypatch.setattr(f"{ROUTER}.fetch_archive_file_content", fetch)
    monkeypatch.setattr(f"{ROUTER}.run_in_threadpool", recording)
    test_client = system_client(monkeypatch, SystemService(config=running))
    app = cast(FastAPI, test_client.app)

    @app.middleware("http")
    async def instance(request, call_next):
        request.state.instance = {"id": "i-1"}
        return await call_next(request)

    return test_client


def test_a_backup_is_parsed_and_diffed_in_the_threadpool(client, offloaded):
    response = client.get("/vyos/system/config/archive-diff", params=PARAMS)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["has_changes"] is True
    assert body["summary"]["modified"] == 1
    assert "_diff_backup_against_running" in offloaded


@pytest.mark.parametrize("text, fault", [
    ("system {\n    host-name r0\n}\n}\ninterfaces {\n}\n", "a closing brace with no block open"),
    ("system {\n    host-name r0\n", "a block is not closed"),
])
def test_a_malformed_backup_is_a_400_not_a_truncated_diff(client, fetched, text, fault):
    fetched["content"] = text

    response = client.get("/vyos/system/config/archive-diff", params=PARAMS)

    assert response.status_code == 400
    assert response.json()["detail"] == f"Backup file is not a valid VyOS config: {fault}"


def test_an_oversized_backup_is_refused_by_the_fetch_before_parsing(client, offloaded, monkeypatch):
    """The fetch gets the route's limit and stops the transfer there; the route answers 413."""
    seen = {}

    async def fetch(_location, _filename, **kwargs):
        seen.update(kwargs)
        raise ArchiveFileTooLarge("Backup file is too large")

    monkeypatch.setattr(f"{ROUTER}.fetch_archive_file_content", fetch)
    monkeypatch.setattr(f"{ROUTER}.MAX_ARCHIVE_DIFF_BYTES", 10)

    response = client.get("/vyos/system/config/archive-diff", params=PARAMS)

    assert response.status_code == 413
    assert response.json()["detail"] == "Backup file is too large to compare"
    assert seen["max_bytes"] == 10
    assert "_diff_backup_against_running" not in offloaded


def test_the_diff_hides_every_secret_of_the_backup_and_of_the_running_config(client, fetched, running):
    """Like the unsaved changes: a reader of the system settings is not shown keys or passwords."""
    running.update({
        "service": {"https": {"api": {"keys": {"id": {"vym": {"key": "running-key"}}}}}},
        "pki": {"certificate": {"api": {"certificate": "AA", "private": {"key": "running-private"}}}},
    })
    fetched["content"] = (
        "system {\n    host-name r1\n    config-management {\n        commit-archive {\n"
        "            location sftp://vyos:backup-url-password@old.lab/cfg/\n        }\n    }\n"
        "    login {\n        user bob {\n            authentication {\n"
        "                plaintext-password backup-password\n            }\n            full-name Bob\n        }\n    }\n}\n"
        "service {\n    https {\n        api {\n            keys {\n                id vym {\n"
        "                    key backup-key\n                }\n            }\n        }\n    }\n}\n"
    )

    response = client.get("/vyos/system/config/archive-diff", params=PARAMS)

    assert response.status_code == 200, response.text
    body = response.json()
    for secret in ("running-key", "running-private", "backup-key", "backup-password", "backup-url-password"):
        assert secret not in response.text
    assert body["modified"] == {
        "service.https.api.keys.id.vym.key": {"old": MASK, "new": MASK},
        # The password in a URL is hidden; the rest of the location is shown.
        "system.config-management.commit-archive.location": {
            "old": [LOCATION], "new": f"sftp://vyos:{MASK}@old.lab/cfg/",
        },
    }
    assert body["added"]["system.login"]["user"]["bob"] == {"authentication": {"plaintext-password": MASK}, "full-name": "Bob"}
    assert body["removed"]["pki"] == {"certificate": {"api": {"certificate": "AA", "private": {MASK: MASK}}}}
    assert body["has_changes"] is True
    assert body["summary"] == {"added": 1, "removed": 1, "modified": 2}
    assert "discard_keeps" not in body


@pytest.mark.parametrize("limit, fault", [
    ("MAX_ARCHIVE_DIFF_PATH_PARTS", "it has too many nodes"),
    ("MAX_ARCHIVE_DIFF_NAME_CHARS", "a name is too long"),
])
def test_a_backup_no_config_looks_like_is_refused_before_the_diff(client, fetched, monkeypatch, limit, fault):
    """Hiding the secrets looks up every node's whole path: the work is bounded before it starts."""
    from routers.system import system as router

    calls = []
    monkeypatch.setattr(router, "shown_changes", lambda *args: calls.append(args))
    fetched["content"] = "system {\n    host-name r0\n    login {\n        user bob {\n        }\n    }\n}\n"
    # The tree above: five dicts deep; 1 + 2 * 2 + 3 + 4 = 12 path parts; "host-name" has nine characters.
    assert router._tree_size({"system": {"host-name": "r0", "login": {"user": {"bob": {}}}}}) == (5, 12, 9)

    monkeypatch.setattr(router, limit, 8)
    response = client.get("/vyos/system/config/archive-diff", params=PARAMS)

    assert response.status_code == 400
    assert response.json()["detail"] == f"Backup file is not a valid VyOS config: {fault}"
    assert calls == []


def test_blocks_nested_too_deeply_are_a_400_not_a_500(client, fetched):
    """The strict parse and the diff recurse per block; a hostile backup nests thousands deep."""
    depth = 3000
    fetched["content"] = "".join(f"n{i} {{\n" for i in range(depth)) + "}\n" * depth

    response = client.get("/vyos/system/config/archive-diff", params=PARAMS)

    assert response.status_code == 400, response.text
    assert response.json()["detail"] == "Backup file is not a valid VyOS config: blocks are nested too deeply"


@pytest.mark.parametrize("depth", [65, 900, 985])
def test_blocks_nested_past_the_limit_are_a_400_before_the_diff(client, fetched, depth):
    """Under the parser's recursion limit the parse succeeds; the depth check refuses it before the encoder walks it."""
    fetched["content"] = "".join(f"n{i} {{\n" for i in range(depth)) + "}\n" * depth

    response = client.get("/vyos/system/config/archive-diff", params=PARAMS)

    assert response.status_code == 400, response.text
    assert response.json()["detail"] == "Backup file is not a valid VyOS config: blocks are nested too deeply"


def test_blocks_nested_up_to_the_limit_are_diffed(client, fetched):
    depth = 63
    fetched["content"] = "".join(f"n{i} {{\n" for i in range(depth)) + "leaf x\n" + "}\n" * depth

    response = client.get("/vyos/system/config/archive-diff", params=PARAMS)

    assert response.status_code == 200, response.text
