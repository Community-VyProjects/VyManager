"""A page says which config it was built from, and its save is judged against that one (#1067)."""

import re
from types import SimpleNamespace

import pytest

import candidate_state
import config_revisions
import device_keys
from tests.test_candidate_state import as_actor
from tests import test_staged_save as staged_save
from tests.test_staged_save import CHECKED, HOST, LIVE, SENTINEL, batch, ntp_save, reply, service

# The same fake router, store and real-request app as the staged-save tests.
_master_key, stored, app = staged_save._master_key, staged_save.stored, staged_save.app

ROUTER = f"{HOST}:443"
RENAMED = {**LIVE, "system": {**LIVE["system"], "host-name": "renamed-on-the-cli"}}


@pytest.fixture
def in_request():
    """A request is being served: reads are named and kept."""
    request = SimpleNamespace(state=SimpleNamespace(), headers={})
    config_revisions.begin_request(request)
    return request.state.config_read


@pytest.fixture
def staging():
    token = candidate_state.staging_feature.set("system")
    as_actor()
    yield
    candidate_state.staging_feature.reset(token)


# ---------------------------------------------------------------------------
# Names and what is kept
# ---------------------------------------------------------------------------


def test_equal_configs_have_one_name_and_it_tells_nothing_about_them():
    import hashlib
    import json

    name = config_revisions.name_of({"a": {"x": "1", "y": ["2", "3"]}, "b": {}})

    assert name == config_revisions.name_of({"b": {}, "a": {"y": ["2", "3"], "x": "1"}})
    assert name != config_revisions.name_of({"a": {"x": "1", "y": ["3", "2"]}, "b": {}})
    assert re.fullmatch(r"[0-9a-f]{32}", name)
    plain = json.dumps({"a": {"x": "1", "y": ["2", "3"]}, "b": {}}, sort_keys=True, separators=(",", ":"))
    assert name != hashlib.sha256(plain.encode()).hexdigest()[:32]  # keyed: not a hash anyone can redo


def test_a_config_with_text_no_encoding_takes_still_has_a_name():
    import json

    odd = json.loads('{"system": {"login": {"banner": "caf\\u00e9 \\udcff"}}}')

    assert re.fullmatch(r"[0-9a-f]{32}", config_revisions.name_of(odd))
    assert config_revisions.name_of(odd) != config_revisions.name_of({"system": {"login": {"banner": "caf\u00e9 "}}})


def test_a_read_outside_a_request_is_not_kept():
    config_revisions.note_read(ROUTER, "a" * 32, LIVE)

    assert config_revisions.snapshot(ROUTER, "a" * 32) is None


def test_a_read_inside_a_request_is_kept_for_its_router_and_named_for_the_response(in_request):
    config_revisions.note_read(ROUTER, "a" * 32, LIVE)

    assert config_revisions.snapshot(ROUTER, "a" * 32) is LIVE
    assert config_revisions.snapshot("r-other.lab:443", "a" * 32) is None
    assert in_request == {"revision": "a" * 32}


def test_only_the_last_configs_read_are_kept_per_router(in_request):
    names = [f"{n:032x}" for n in range(config_revisions.KEPT_PER_ROUTER + 1)]
    for name in names[:-1]:
        config_revisions.note_read(ROUTER, name, {"n": name})
    config_revisions.note_read(ROUTER, names[0], {"n": names[0]})  # read again: the oldest is now names[1]
    config_revisions.note_read("r-other.lab:443", "f" * 32, {})

    config_revisions.note_read(ROUTER, names[-1], {"n": names[-1]})

    assert config_revisions.snapshot(ROUTER, names[1]) is None
    assert config_revisions.snapshot(ROUTER, names[0]) == {"n": names[0]}
    assert config_revisions.snapshot(ROUTER, names[2]) == {"n": names[2]}
    assert config_revisions.snapshot("r-other.lab:443", "f" * 32) == {}


@pytest.mark.parametrize("name", [None, "", "A" * 32, "a" * 31, "a" * 33, "../" + "a" * 29, 5])
def test_a_name_that_is_not_a_revision_finds_nothing(in_request, name):
    config_revisions._snapshots[ROUTER] = {name: LIVE}

    assert config_revisions.snapshot(ROUTER, name) is None


def test_the_request_takes_the_base_revision_its_page_names():
    config_revisions.begin_request(SimpleNamespace(state=SimpleNamespace(), headers={"X-VyManager-Base-Revision": "b" * 32}))
    assert config_revisions.base.get() == "b" * 32

    config_revisions.begin_request(SimpleNamespace(state=SimpleNamespace(), headers={}))
    assert config_revisions.base.get() is None

    config_revisions.begin_request(SimpleNamespace(state=SimpleNamespace()))  # not an HTTP request
    assert config_revisions.base.get() is None


def test_a_handler_that_comes_through_twice_keeps_what_it_read_so_far(in_request):
    config_revisions.note_read(ROUTER, "a" * 32, LIVE)
    request = SimpleNamespace(state=SimpleNamespace(config_read=in_request), headers={})

    config_revisions.begin_request(request)

    assert request.state.config_read is in_request == {"revision": "a" * 32}
    config_revisions.note_read(ROUTER, "b" * 32, LIVE)
    assert in_request == {"revision": "b" * 32}


def test_a_task_that_outlives_its_request_reads_for_no_request(in_request):
    config_revisions.base.set("b" * 32)

    config_revisions.outside_request()
    config_revisions.note_read(ROUTER, "a" * 32, LIVE)

    assert not config_revisions.in_request() and config_revisions.base.get() is None
    assert in_request == {} and config_revisions._snapshots == {}


# ---------------------------------------------------------------------------
# The service names what a request reads
# ---------------------------------------------------------------------------


def test_a_requests_config_read_is_named_and_kept(in_request):
    svc = service()

    seen = svc.get_full_config()

    assert in_request == {"revision": config_revisions.name_of(LIVE)}
    assert config_revisions.snapshot(ROUTER, in_request["revision"]) is seen


def test_a_staging_request_names_the_routers_config_not_the_view(stored, staging, in_request):
    svc = service([reply(CHECKED)])
    svc.execute_batch(batch(("set", "system", "host-name", "edge")))

    assert svc.get_full_config()["system"]["host-name"] == "edge"

    assert in_request == {"revision": config_revisions.name_of(LIVE), "staged": True}
    assert config_revisions.snapshot(ROUTER, in_request["revision"]) == LIVE


def test_a_read_with_no_request_behind_it_is_not_named(monkeypatch):
    monkeypatch.setattr(config_revisions, "name_of", lambda config: pytest.fail("named"))

    service().get_full_config()

    assert config_revisions._snapshots == {}


def test_a_staging_read_with_no_request_behind_it_is_not_named(stored, staging, monkeypatch):
    svc = service([reply(CHECKED)])
    svc.execute_batch(batch(("set", "system", "host-name", "edge")))
    monkeypatch.setattr(config_revisions, "name_of", lambda config: pytest.fail("named"))

    assert svc.get_full_config()["system"]["host-name"] == "edge"


def test_a_row_that_is_not_verified_on_its_router_names_nothing(in_request, monkeypatch):
    svc = service()
    monkeypatch.setattr(device_keys, "key_for", lambda instance_id: instance_id)

    svc.get_full_config()

    assert in_request == {} and config_revisions._snapshots == {}


def test_a_config_object_is_named_once(in_request, monkeypatch):
    svc = service()
    real, calls = config_revisions.name_of, []
    monkeypatch.setattr(config_revisions, "name_of", lambda config: (calls.append(1), real(config))[1])

    svc.get_full_config()
    svc.get_full_config()
    assert len(calls) == 1

    svc.live = RENAMED
    svc.get_full_config(refresh=True)
    assert len(calls) == 2 and in_request == {"revision": real(RENAMED)}


# ---------------------------------------------------------------------------
# A save is recorded against the config its page was built from
# ---------------------------------------------------------------------------


def page_built_from(svc):
    """A page load: returns the revision its response named."""
    request = SimpleNamespace(state=SimpleNamespace(), headers={})
    config_revisions.begin_request(request)
    svc.get_full_config(refresh=True)
    return request.state.config_read["revision"]


def save_from_a_page_built_from(svc, revision, *operations):
    config_revisions.begin_request(SimpleNamespace(state=SimpleNamespace(), headers={"X-VyManager-Base-Revision": revision}))
    return svc.execute_batch(batch(*operations))


def test_a_save_is_recorded_against_the_config_the_page_showed_not_the_router_now(stored, staging):
    svc = service([reply(CHECKED)])
    revision = page_built_from(svc)
    svc.live = RENAMED  # someone commits on the CLI while the form is open
    reads = len(svc.reads)

    response = save_from_a_page_built_from(svc, revision, ("set", "system", "host-name", "edge"))

    assert response.status == 200
    (change,) = candidate_state.pending("inst-stage")
    assert change.operations[0].observed["value"] == "lab"
    assert len(svc.reads) == reads  # the kept config is used; the router is not read again


def test_a_request_that_staged_a_change_says_so_and_one_that_staged_nothing_does_not(stored, staging):
    svc = service([reply(CHECKED), reply("HTTP Error 400: Configuration path: [system host-nam] is not valid\n\nSet failed\n")])
    request = SimpleNamespace(state=SimpleNamespace(), headers={})
    config_revisions.begin_request(request)
    svc.get_full_config(refresh=True)
    assert "staged" not in request.state.config_read

    refused = SimpleNamespace(state=SimpleNamespace(), headers={})
    config_revisions.begin_request(refused)
    svc.execute_batch(batch(("set", "system", "host-name", "edge")))
    config_revisions.begin_request(request)
    assert svc.execute_batch(batch(("set", "system", "host-name", "edge"))).status == 400
    assert refused.state.config_read.get("staged") is True and "staged" not in request.state.config_read

    config_revisions.outside_request()
    config_revisions.note_staged()  # no request: nothing to mark, no error


@pytest.mark.parametrize("read, expected", [
    ({"staged": True}, "1"),
    ({"staged": True, "revision": "a" * 32}, "1"),
    ({"revision": "a" * 32}, None),
    ({}, None),
    (None, None),
])
def test_the_response_of_a_request_that_staged_says_so_in_a_header(read, expected):
    import asyncio

    async def handler(scope, receive, send):
        if read is not None:
            scope.setdefault("state", {})["config_read"] = read
        await send({"type": "http.response.start", "status": 200, "headers": []})

    sent = []

    async def send(message):
        sent.append(message)

    asyncio.run(config_revisions.ConfigRevisionMiddleware(handler)({"type": "http"}, None, send))

    headers = {name.decode().lower(): value.decode() for name, value in sent[0]["headers"]}
    assert headers.get("x-vymanager-staged") == expected
    assert headers.get("x-vymanager-config-revision") == (read or {}).get("revision")


def test_a_save_that_names_no_page_is_recorded_against_the_router_now(stored, staging):
    svc = service([reply(CHECKED)])
    page_built_from(svc)
    svc.live = RENAMED
    config_revisions.begin_request(SimpleNamespace(state=SimpleNamespace(), headers={}))

    assert svc.execute_batch(batch(("set", "system", "host-name", "edge"))).status == 200

    assert candidate_state.pending("inst-stage")[0].operations[0].observed["value"] == "renamed-on-the-cli"


@pytest.mark.parametrize("revision", ["0" * 32, "not-a-revision", ""])
def test_a_save_from_a_page_this_process_cannot_recall_is_refused_before_the_router_is_asked(stored, staging, revision):
    svc = service([reply(CHECKED)])
    page_built_from(svc)

    response = save_from_a_page_built_from(svc, revision, ("set", "system", "host-name", "edge"))

    assert (response.status, response.error) == (400, config_revisions.STALE_PAGE)
    assert svc.sent == []
    assert candidate_state.pending("inst-stage") == ()


def test_a_revision_read_from_another_router_is_not_this_routers(stored, staging):
    elsewhere = service(instance_id="inst-elsewhere", host="r-other.lab")
    revision = page_built_from(elsewhere)
    svc = service([reply(CHECKED)])
    page_built_from(svc)

    response = save_from_a_page_built_from(svc, revision, ("set", "system", "host-name", "edge"))

    # Same content, same name: what counts is that it was read from this router.
    assert revision == config_revisions.name_of(LIVE)
    assert response.status == 200

    config_revisions.reset()
    page_built_from(elsewhere)
    assert save_from_a_page_built_from(svc, revision, ("set", "system", "host-name", "core")).error == config_revisions.STALE_PAGE


def test_a_row_that_is_not_verified_cannot_use_what_is_kept_for_the_router_it_names(stored, staging):
    owner = service()
    revision = page_built_from(owner)
    # Another row that only names the same address; its key never worked there.
    stranger = service([reply(CHECKED)], instance_id="inst-stranger")
    assert device_keys.candidate_key("inst-stranger") == ROUTER
    assert device_keys.key_for("inst-stranger") == "inst-stranger"

    response = save_from_a_page_built_from(stranger, revision, ("set", "system", "host-name", "edge"))

    assert (response.status, response.error) == (400, config_revisions.STALE_PAGE)
    assert stranger.sent == [] and stranger.reads == []
    assert candidate_state._candidates == {}


def test_a_save_that_commits_at_once_ignores_the_base_revision(stored):
    svc = service([reply()])

    response = save_from_a_page_built_from(svc, "0" * 32, ("set", "system", "host-name", "edge"))

    assert response.status == 200 and SENTINEL not in svc.sent[0]


# ---------------------------------------------------------------------------
# Real requests
# ---------------------------------------------------------------------------

HEADER = "x-vymanager-config-revision"


def test_a_response_whose_handler_read_the_config_names_it(app):
    first = app.client.get("/vyos/ntp/config")
    again = app.client.get("/vyos/ntp/config")

    assert first.status_code == 200, first.text
    assert first.headers[HEADER] == again.headers[HEADER] == config_revisions.name_of(LIVE)

    app.svc.live = RENAMED
    app.svc._cached_config = None
    assert app.client.get("/vyos/ntp/config").headers[HEADER] == config_revisions.name_of(RENAMED)


def test_a_response_whose_handler_read_no_config_names_none(app):
    assert HEADER not in app.client.get("/probe").headers
    assert HEADER not in app.client.get("/vyos/ntp/config", headers={"x-test-session": "none"}).headers
    assert HEADER not in app.client.get("/no-such-route").headers


def test_a_handler_that_runs_on_a_worker_thread_names_its_read_too(app):
    answered = app.client.get("/probe-sync-read")

    assert answered.json() == {"host-name": "lab"}
    assert answered.headers[HEADER] == config_revisions.name_of(LIVE)


def test_the_name_is_per_request(app):
    app.client.get("/vyos/ntp/config")

    assert HEADER not in app.client.get("/probe-sync").headers


def test_a_browsers_save_is_judged_against_the_page_it_names(app):
    revision = app.client.get("/vyos/ntp/config").headers[HEADER]
    app.svc.live = RENAMED
    reads = len(app.svc.reads)

    saved = ntp_save(app, {"X-VyManager-Base-Revision": revision})

    assert saved.status_code == 200 and saved.json().get("success") is True, saved.text
    assert len(candidate_state.pending("inst-stage")) == 1
    assert len(app.svc.reads) == reads


def test_a_browsers_save_from_a_page_too_old_is_refused_with_the_reason(app):
    app.client.get("/vyos/ntp/config")

    saved = ntp_save(app, {"X-VyManager-Base-Revision": "0" * 32})

    assert config_revisions.STALE_PAGE in saved.text
    assert candidate_state.pending("inst-stage") == ()
    assert app.svc.sent == []
