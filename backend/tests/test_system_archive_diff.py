"""GET /vyos/system/config/archive-diff: strict parse off the event loop, the fetch's size cap, hidden secrets."""

from typing import Any, Dict, cast

import pytest
from fastapi import FastAPI

from tests.config_diff import by_path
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
def offloaded() -> Dict[str, Any]:
    """Names and results of the callables the router ran through run_in_threadpool."""
    return {}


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
        name = getattr(func, "__name__", repr(func))
        offloaded[name] = None
        offloaded[name] = await real(func, *args, **kwargs)
        return offloaded[name]

    monkeypatch.setattr(f"{ROUTER}.fetch_archive_file_content", fetch)
    monkeypatch.setattr(f"{ROUTER}.run_in_threadpool", recording)
    test_client = system_client(monkeypatch, SystemService(config=running))
    app = cast(FastAPI, test_client.app)

    @app.middleware("http")
    async def instance(request, call_next):
        request.state.instance = {"id": "i-1"}
        return await call_next(request)

    return test_client


def test_a_backup_is_parsed_and_diffed_and_the_answer_written_in_the_threadpool(client, offloaded):
    response = client.get("/vyos/system/config/archive-diff", params=PARAMS)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["has_changes"] is True
    assert body["summary"]["modified"] == 1
    # A dict would be encoded by FastAPI, on the event loop.
    assert offloaded["_diff_backup_against_running"].body == response.content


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
    assert by_path(body["modified"]) == {
        "service https api keys id vym key": {"old": MASK, "new": MASK},
        # The password in a URL is hidden; the rest of the location is shown.
        "system config-management commit-archive location": {
            "old": [LOCATION], "new": f"sftp://vyos:{MASK}@old.lab/cfg/",
        },
    }
    assert by_path(body["added"])["system login"]["user"]["bob"] == {"authentication": {"plaintext-password": MASK}, "full-name": "Bob"}
    assert by_path(body["removed"])["pki"] == {"certificate": {"api": {"certificate": "AA", "private": {MASK: MASK}}}}
    assert body["has_changes"] is True
    assert body["summary"] == {"added": 1, "removed": 1, "modified": 2}
    assert "discard_keeps" not in body


SMALL = "system {\n    host-name r0\n    login {\n        user bob {\n        }\n    }\n}\n"
# Thirty values of one leaf, three blocks down: each is a path of four parts.
REPEATED = "a {\n    b {\n" + "".join(f"        c {n}\n" for n in range(30)) + "    }\n}\n"
# Five leaves under a name of a hundred characters: the name is in the path of each, and of each value.
LONG_NAMED = f"{'x' * 100} {{\n" + "".join(f"    leaf{n} v\n" for n in range(5)) + "}\n"
# U+FDFA reads as eighteen characters once it is NFKC-normalized, which the masking does to every part of a path.
WIDE = "\ufdfa"
EXPANDING = f"{WIDE * 10} {{\n    leaf {WIDE}\n}}\n"


def test_the_size_of_a_tree_counts_the_whole_path_of_every_node_and_value():
    from routers.system import system as router
    from utils.vyos_config_parser import parse_vyos_config

    # system; host-name, login under it; the value r0; user; bob. Each counts four more for itself.
    assert router._tree_size(parse_vyos_config(SMALL, strict=True)) == (5, 1 + 2 + 2 + 3 + 3 + 4 + 6 * 4, 6 + 15 + 11 + 17 + 15 + 18)
    assert router._tree_size(parse_vyos_config(REPEATED, strict=True)) == (3, 1 + 2 + 3 + 30 * 4 + 33 * 4, 1 + 2 + 3 + 10 * 4 + 20 * 5)
    assert router._tree_size(parse_vyos_config(LONG_NAMED, strict=True)) == (2, 1 + 5 * 2 + 5 * 3 + 11 * 4, 100 + 5 * 105 + 5 * 106)
    # The name as 180 characters, the leaf under it, and its value as eighteen.
    assert router._tree_size(parse_vyos_config(EXPANDING, strict=True)) == (2, 1 + 2 + 3 + 3 * 4, 180 + 184 + 202)
    assert router._tree_size({}) == (1, 0, 0)


@pytest.mark.parametrize("content, limit, most, fault", [
    (SMALL, "MAX_ARCHIVE_DIFF_PATH_PARTS", 39, "it has too many nodes"),
    (SMALL, "MAX_ARCHIVE_DIFF_PATH_CHARS", 82, "its names and values are too long"),
    # Few nodes, many values of one leaf.
    (REPEATED, "MAX_ARCHIVE_DIFF_PATH_PARTS", 258, "it has too many nodes"),
    # Twenty names with nothing under them: a part each, and four for the node.
    ("".join(f"n{n:02d}\n" for n in range(20)), "MAX_ARCHIVE_DIFF_PATH_PARTS", 100, "it has too many nodes"),
    # One name twenty times with nothing under it: the first counted as the name, and each of the twenty.
    ("n\n" * 20, "MAX_ARCHIVE_DIFF_PATH_PARTS", 105, "it has too many nodes"),
    # Few parts, one long name above every leaf.
    (LONG_NAMED, "MAX_ARCHIVE_DIFF_PATH_CHARS", 1155, "its names and values are too long"),
    # Short as written; 566 path characters as the masking reads them.
    (EXPANDING, "MAX_ARCHIVE_DIFF_PATH_CHARS", 566, "its names and values are too long"),
])
def test_a_backup_no_config_looks_like_is_refused_before_the_diff(client, fetched, monkeypatch, content, limit, most, fault):
    """Hiding the secrets looks up the whole path of every node and value: the work is bounded before it starts."""
    from routers.system import system as router

    calls = []

    def diff(*args):
        calls.append(args)
        return {"has_changes": False}

    monkeypatch.setattr(router, "shown_changes", diff)
    fetched["content"] = content

    monkeypatch.setattr(router, limit, most)
    assert client.get("/vyos/system/config/archive-diff", params=PARAMS).status_code == 200
    assert len(calls) == 1

    monkeypatch.setattr(router, limit, most - 1)
    response = client.get("/vyos/system/config/archive-diff", params=PARAMS)

    assert response.status_code == 400
    assert response.json()["detail"] == f"Backup file is not a valid VyOS config: {fault}"
    assert len(calls) == 1


@pytest.mark.parametrize("content", [
    # One value, far over the limit by itself.
    f"a {WIDE * 200_000}\n",
    # Many values, each well under it.
    "a {\n" + "".join(f"    b {WIDE * 1000}\n" for _ in range(200)) + "}\n",
])
def test_the_size_check_stops_reading_where_the_limit_is_passed(client, fetched, monkeypatch, content):
    """The check is not itself the work it guards against: it normalizes little more than the limit allows."""
    from routers.system import system as router

    read = []
    normalize = router.unicodedata.normalize

    def counted(form, text):
        read.append(len(text))
        return normalize(form, text)

    monkeypatch.setattr(router.unicodedata, "normalize", counted)
    monkeypatch.setattr(router, "shown_changes", lambda *args: pytest.fail("the diff ran"))
    monkeypatch.setattr(router, "MAX_ARCHIVE_DIFF_PATH_CHARS", 100_000)
    fetched["content"] = content

    response = client.get("/vyos/system/config/archive-diff", params=PARAMS)

    assert response.status_code == 400
    assert response.json()["detail"] == "Backup file is not a valid VyOS config: its names and values are too long"
    # No call is handed more than a slice, and all together not the 200,000 characters of the backup.
    assert max(read) <= router._READ_SLICE_CHARS
    assert sum(read) < 12_000


def test_the_size_check_keeps_no_valueless_node_waiting():
    """The parser gives a valueless node as an empty block: it is counted where it is met, depth included."""
    import tracemalloc

    from routers.system import system as router

    assert router._tree_size({"a": {"n1": {}, "n2": {}}, "empty": []})[:2] == (3, 1 + 2 + 2 + 1 + 4 * 4)

    tree = {"a": {f"n{number}": {} for number in range(200_000)}}
    tracemalloc.start()
    try:
        size = router._tree_size(tree)
        _now, peak = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()

    assert size[:2] == (3, 1 + 200_000 * 2 + 200_001 * 4)
    # An entry on the stack for each name would be more than ten megabytes.
    assert peak < 1_000_000


def test_the_size_check_keeps_no_value_waiting():
    """Only blocks and lists wait to be counted: a leaf with a million values is refused without a million entries."""
    from routers.system import system as router

    class Counted(list):
        taken = 0

        def __iter__(self):
            for item in list.__iter__(self):
                type(self).taken += 1
                yield item

    values = Counted(["v"] * 1_000_000)
    deepest, parts, _chars = router._tree_size({"a": {"b": values}})

    assert parts > router.MAX_ARCHIVE_DIFF_PATH_PARTS
    # Eleven parts for the two names, seven for each value: read until the limit is passed and no further.
    assert Counted.taken == (router.MAX_ARCHIVE_DIFF_PATH_PARTS - 11) // 7 + 1
    assert deepest == 2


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
