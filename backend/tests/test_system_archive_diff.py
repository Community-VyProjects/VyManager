"""GET /vyos/system/config/archive-diff: strict parse off the event loop, size cap."""

from typing import cast

import pytest
from fastapi import FastAPI

from tests.system_router_client import ROUTER, SystemService, system_client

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
def client(monkeypatch, fetched, offloaded):
    from starlette.concurrency import run_in_threadpool as real

    async def fetch(_location, _filename, **_kwargs):
        return fetched["content"]

    async def recording(func, *args, **kwargs):
        offloaded.append(getattr(func, "__name__", repr(func)))
        return await real(func, *args, **kwargs)

    monkeypatch.setattr(f"{ROUTER}.fetch_archive_file_content", fetch)
    monkeypatch.setattr(f"{ROUTER}.run_in_threadpool", recording)
    test_client = system_client(monkeypatch, SystemService(config=RUNNING))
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


def test_an_oversized_backup_is_refused_before_parsing(client, fetched, offloaded, monkeypatch):
    monkeypatch.setattr(f"{ROUTER}.MAX_ARCHIVE_DIFF_CHARS", 10)
    fetched["content"] = "system {\n    host-name r0\n}\n"

    response = client.get("/vyos/system/config/archive-diff", params=PARAMS)

    assert response.status_code == 413
    assert response.json()["detail"] == "Backup file is too large to compare"
    assert "_diff_backup_against_running" not in offloaded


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
