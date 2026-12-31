"""Commit-archive locations: masked in every response, resolved server-side (issue #1434 round 1, B7)."""

from typing import Any, Dict, List, cast

import pytest
from fastapi import FastAPI

from tests.system_router_client import ROUTER, SystemService, system_client
from vyos_builders.system.system_batch_builder import SystemBatchBuilder
from vyos_mappers.system.archive_location import mask_archive_location, resolve_archive_location

REAL = "sftp://backup:s3cret@192.0.2.9/cfg/"
MASKED = "sftp://backup:***@192.0.2.9/cfg/"
PLAIN = "scp://backup.example/cfg"
FILENAME = "config.boot.2026-11-27-0800"
PATH = ["system", "config-management", "commit-archive", "location"]


def _running(*locations: str) -> Dict[str, Any]:
    return {"system": {"config-management": {"commit-archive": {"location": list(locations)}}, "host-name": "r1"}}


class ArchiveService(SystemService):
    """Records config reads and the URL a restore loads."""

    def __init__(self, config):
        super().__init__(version="1.5", config=config)
        self.reads: List[bool] = []
        self.loaded: List[str] = []

    def get_full_config(self, refresh=False):
        self.reads.append(refresh)
        return self.config

    def load_config_file(self, url):
        self.loaded.append(url)
        return type("R", (), {"status": 200, "result": None, "error": None})()


@pytest.fixture
def calls():
    """What the stubbed archive fetch and listing were called with."""
    return {"listed": [], "fetched": []}


def _client(monkeypatch, service, calls):
    async def listing(location, **_kwargs):
        calls["listed"].append(location)
        return [{"name": FILENAME}]

    async def fetch(location, filename, **_kwargs):
        calls["fetched"].append(location)
        return "system {\n    host-name r0\n}\n"

    monkeypatch.setattr(f"{ROUTER}._list_archive_files", listing)
    monkeypatch.setattr(f"{ROUTER}.fetch_archive_file_content", fetch)
    monkeypatch.setattr(f"{ROUTER}.transform_archive_to_load_url", lambda location, filename: f"{location}{filename}")
    client = system_client(monkeypatch, service)
    app = cast(FastAPI, client.app)

    @app.middleware("http")
    async def instance(request, call_next):
        request.state.instance = {"id": "i-1"}
        return await call_next(request)

    return client


# -----------------------------------------------------------------------------
# The helper
# -----------------------------------------------------------------------------


@pytest.mark.parametrize(
    "url, masked",
    [
        (REAL, MASKED),
        ("ftp://user:p:a:ss@host:2121/dir/", "ftp://user:***@host:2121/dir/"),
        ("http://user:pass@host/a@b", "http://user:***@b"),
        ("sftp://user@host/cfg", "sftp://***@host/cfg"),
        ("git+https://ghp_token@github.com/o/r.git", "git+https://***@github.com/o/r.git"),
        ("git+https://user:pw@[bad/path", "git+https://user:***@[bad/path"),
        ("ssh://user:pw@[::1/x@y", "ssh://user:***@y"),
        ("git+https://user:pa#ss@github.com/o/r.git", "git+https://user:***@github.com/o/r.git"),
        ("ssh://user:p/w@host/x", "ssh://user:***@host/x"),
        ("sftp://user:pa?ss@host/x", "sftp://user:***@host/x"),
        ("scp://user:p@ss@host/x", "scp://user:***@host/x"),
        ("tftp://host/cfg", "tftp://host/cfg"),
        (PLAIN, PLAIN),
        (MASKED, MASKED),
        ("not a url", "not a url"),
    ],
)
def test_mask_archive_location(url, masked):
    assert mask_archive_location(url) == masked


def test_resolve_takes_the_masked_or_the_real_form():
    assert resolve_archive_location(MASKED, [PLAIN, REAL]) == REAL
    assert resolve_archive_location(REAL, [PLAIN, REAL]) == REAL
    assert resolve_archive_location(PLAIN, [PLAIN, REAL]) == PLAIN


def test_resolve_prefers_an_exact_match_over_two_masked_matches():
    twin = MASKED.replace("***", "different-secret")
    assert mask_archive_location(twin) == MASKED
    assert resolve_archive_location(REAL, [REAL, twin]) == REAL
    assert resolve_archive_location(twin, [REAL, twin]) == twin
    with pytest.raises(ValueError, match="more than one"):
        resolve_archive_location(MASKED, [REAL, twin])


def test_resolve_refuses_no_match_and_two_matches():
    with pytest.raises(ValueError, match="not found"):
        resolve_archive_location("sftp://backup:***@192.0.2.10/cfg/", [REAL])
    other = "sftp://backup:other@192.0.2.9/cfg/"
    with pytest.raises(ValueError, match="more than one"):
        resolve_archive_location(MASKED, [REAL, other])


# -----------------------------------------------------------------------------
# Responses never carry the password
# -----------------------------------------------------------------------------


def test_get_config_masks_the_password(monkeypatch, calls):
    response = _client(monkeypatch, ArchiveService(_running(PLAIN, REAL)), calls).get("/vyos/system/config")
    assert response.status_code == 200, response.text
    assert response.json()["config_management"]["archive_locations"] == [PLAIN, MASKED]
    assert "s3cret" not in response.text


@pytest.mark.parametrize("given", [MASKED, REAL])
def test_archive_files_resolves_and_answers_masked(monkeypatch, calls, given):
    client = _client(monkeypatch, ArchiveService(_running(PLAIN, REAL)), calls)
    response = client.get("/vyos/system/config/archive-files", params={"archive_location": given})
    assert response.status_code == 200, response.text
    assert response.json() == {"files": [{"name": FILENAME}], "archive_location": MASKED}
    assert calls["listed"] == [REAL]


def test_archive_diff_resolves_the_masked_location(monkeypatch, calls):
    client = _client(monkeypatch, ArchiveService(_running(REAL)), calls)
    response = client.get("/vyos/system/config/archive-diff", params={"archive_location": MASKED, "filename": FILENAME})
    assert response.status_code == 200, response.text
    assert calls["fetched"] == [REAL]


def test_restore_loads_the_real_location(monkeypatch, calls):
    service = ArchiveService(_running(REAL))
    response = _client(monkeypatch, service, calls).post(
        "/vyos/system/config/restore", json={"archive_location": MASKED, "filename": FILENAME}
    )
    assert response.status_code == 200, response.text
    assert service.loaded == [REAL + FILENAME]


@pytest.mark.parametrize(
    "locations, detail",
    [
        ([PLAIN], "Archive location not found in device configuration"),
        ([REAL, "sftp://backup:other@192.0.2.9/cfg/"], "Archive location matches more than one configured location"),
    ],
)
@pytest.mark.parametrize(
    "method, path, kwargs",
    [
        ("get", "/vyos/system/config/archive-files", {"params": {"archive_location": MASKED}}),
        ("get", "/vyos/system/config/archive-diff", {"params": {"archive_location": MASKED, "filename": FILENAME}}),
        ("post", "/vyos/system/config/restore", {"json": {"archive_location": MASKED, "filename": FILENAME}}),
    ],
)
def test_an_unknown_or_ambiguous_location_is_a_400(monkeypatch, calls, locations, detail, method, path, kwargs):
    service = ArchiveService(_running(*locations))
    response = getattr(_client(monkeypatch, service, calls), method)(path, **kwargs)
    assert response.status_code == 400
    assert response.json()["detail"] == detail
    assert calls["listed"] == calls["fetched"] == service.loaded == []


# -----------------------------------------------------------------------------
# The batch location ops
# -----------------------------------------------------------------------------


def _batch(client, *ops):
    return client.post(
        "/vyos/system/batch",
        json={"item_name": "_", "operations": [{"op": op, "value": value} for op, value in ops]},
    )


@pytest.mark.parametrize("given", [MASKED, REAL])
def test_a_location_delete_sends_the_real_location(monkeypatch, calls, given):
    service = ArchiveService(_running(PLAIN, REAL))
    response = _batch(_client(monkeypatch, service, calls), ("delete_commit_archive_location", given))
    assert response.status_code == 200, response.text
    assert service.batches == [[{"op": "delete", "path": PATH + [REAL]}]]
    assert service.reads == [True]


def test_a_location_delete_that_matches_nothing_is_a_400(monkeypatch, calls):
    service = ArchiveService(_running(PLAIN))
    response = _batch(
        _client(monkeypatch, service, calls), ("set_hostname", "r2"), ("delete_commit_archive_location", MASKED)
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "Archive location not found in device configuration"
    assert service.batches == []


def test_a_batch_without_a_location_delete_reads_no_config(monkeypatch, calls):
    service = ArchiveService(_running(REAL))
    response = _batch(
        _client(monkeypatch, service, calls),
        ("set_hostname", "r2"),
        ("add_commit_archive_location", "sftp://backup:new@192.0.2.10/cfg/"),
    )
    assert response.status_code == 200, response.text
    assert service.reads == []
    assert service.batches == [
        [
            {"op": "set", "path": ["system", "host-name", "r2"]},
            {"op": "set", "path": PATH + ["sftp://backup:new@192.0.2.10/cfg/"]},
        ]
    ]


def test_adding_a_masked_location_is_a_400(monkeypatch, calls):
    service = ArchiveService(_running(REAL))
    response = _batch(_client(monkeypatch, service, calls), ("add_commit_archive_location", MASKED))
    assert response.status_code == 400
    assert response.json()["detail"] == "Archive location must hold the real password, not the masked one"
    assert service.batches == []
    with pytest.raises(ValueError):
        SystemBatchBuilder("1.4").add_commit_archive_location("_", MASKED)
