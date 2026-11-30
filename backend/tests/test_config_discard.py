"""Config discard goes through VyOSService.commit_operations.

A rejected discard must not overwrite the saved baseline. Discard leaves
`service https` alone, since VyManager reaches the router through it.
"""

import asyncio
import copy
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import config_state
import device_keys
from pyvyos.core.rest_client import ApiResponse
from routers import events
from routers.config import config as config_router


def test_discard_rejected_commit_does_not_save_baseline(monkeypatch):
    saved = []

    async def allow(*_args, **_kwargs):
        return None

    class Service:
        def get_full_config(self, refresh=False):
            return {"nat": {"destination": {"rule": {"10": {"description": "live"}}}}}

        def commit_operations(self, operations):
            return ApiResponse(status=400, request={}, result={}, error="rejected")

    monkeypatch.setattr("routers.config.config.require_write_permission", allow)
    monkeypatch.setattr("routers.config.config.get_session_vyos_service", lambda _req: Service())
    monkeypatch.setattr("routers.config.config.reconcile_baseline", lambda _id, _cfg: {"nat": {}})
    monkeypatch.setattr("routers.config.config.set_saved_config", lambda *args: saved.append(args))

    from routers.config.config import router

    app = FastAPI()

    @app.middleware("http")
    async def add_instance(request, call_next):
        request.state.instance = {"id": "inst"}
        return await call_next(request)

    app.include_router(router)
    response = TestClient(app).post("/vyos/config/discard")

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["success"] is False
    assert "rejected" in (body.get("error") or "")
    assert saved == []


# ---------------------------------------------------------------------------
# Discard leaves `service https` alone: VyManager reaches the router through it (#1739)
# ---------------------------------------------------------------------------

ROW = "inst-discard"
API = {"api": {"keys": {"id": {"vym": {"key": "k1"}}}}}


class Router:
    """A router that applies set and delete operations to its running config."""

    def __init__(self, running, reread_fails=False):
        self.running = copy.deepcopy(running)
        self.committed = []
        self.reread_fails = reread_fails

    def get_full_config(self, refresh=False):
        if self.reread_fails and self.committed:
            raise RuntimeError("router gone")
        return copy.deepcopy(self.running)

    def commit_operations(self, operations):
        self.committed.extend(operations)
        for operation in operations:
            *parents, last = operation["path"]
            if operation["op"] == "delete":
                node = self.running
                for name in parents:
                    node = node[name]
                del node[last]
            else:  # a set: the last word is the value of the leaf before it
                node = self.running
                for name in parents[:-1]:
                    node = node.setdefault(name, {})
                node[parents[-1]] = last
        return SimpleNamespace(status=200, error="")


@pytest.fixture
def row():
    device_keys.note(ROW, "r-discard.lab", 443, "org-1")
    device_keys.verified(ROW)
    return ROW


def unsaved(saved, running):
    """A router whose running config VyManager changed from ``saved`` and did not save."""
    config_state.set_saved_config(ROW, saved)
    config_state.set_managed_config(ROW, running)
    return Router(running)


def banner(router):
    return asyncio.run(events._config_diff_for(ROW, router))


def test_the_kept_node_is_the_https_service_the_mapper_names():
    assert config_router.DISCARD_KEEPS == ("service", "https")


def test_discard_does_not_delete_an_api_that_was_never_saved(row):
    saved = {"system": {"host-name": "lab"}}
    router = unsaved(saved, {"system": {"host-name": "edited"}, "service": {"https": API, "ssh": {"port": "22"}}})

    response = config_router._discard_unsaved(router, ROW)

    assert response.status == 200
    assert router.committed == [
        {"op": "delete", "path": ["service", "ssh"]},
        {"op": "set", "path": ["system", "host-name", "lab"]},
    ]
    assert router.running == {"system": {"host-name": "lab"}, "service": {"https": API}}


def test_what_discard_left_alone_is_still_an_unsaved_change_afterwards(row):
    router = unsaved({"system": {"host-name": "lab"}}, {"system": {"host-name": "edited"}, "service": {"https": API}})

    config_router._discard_unsaved(router, ROW)

    # No empty `service` left in the baseline: it would show as removed once https is gone.
    assert config_state.get_saved_config(ROW) == {"system": {"host-name": "lab"}}
    after = banner(router)
    assert after["added"] == {"service": {"https": API}}
    assert after["modified"] == {} and after["removed"] == {}


@pytest.mark.parametrize(
    "saved_https,running_https",
    [
        ({"api": {"keys": {"id": {"vym": {"key": "old"}}}}}, API),  # the key was changed
        ({**API, "allow-client": {"address": ["192.0.2.0/24"]}}, API),  # a restriction was removed
        ({**API, "port": "443"}, {**API, "port": "8443"}),  # the port was changed
        (API, {"api": {"keys": {"id": {"vym": {"key": "k1"}, "second": {"key": "k2"}}}}}),  # a key was added
    ],
    ids=["key", "allow-client", "port", "second-key"],
)
def test_discard_sends_nothing_under_the_https_service(row, saved_https, running_https):
    saved = {"system": {"host-name": "lab"}, "service": {"https": saved_https}}
    router = unsaved(saved, {"system": {"host-name": "edited"}, "service": {"https": running_https}})

    config_router._discard_unsaved(router, ROW)

    assert router.committed == [{"op": "set", "path": ["system", "host-name", "lab"]}]
    assert config_state.get_saved_config(ROW) == saved


def test_with_only_https_changes_there_is_nothing_to_discard_and_the_baseline_stays(row):
    saved = {"service": {"https": {"api": {}}}}
    router = unsaved(saved, {"service": {"https": API}})

    assert config_router._discard_unsaved(router, ROW) is None
    assert router.committed == []
    assert config_state.get_saved_config(ROW) == saved
    assert banner(router)["added"] == {"service.https.api.keys": API["api"]["keys"]}


def test_with_nothing_unsaved_under_https_discard_reseeds_from_the_router_as_before(row, monkeypatch):
    router = unsaved({"system": {"host-name": "lab"}, "service": {"https": API}},
                     {"system": {"host-name": "edited"}, "service": {"https": API}})
    monkeypatch.setattr(config_router, "set_saved_config_except", lambda *_args: pytest.fail("nothing was kept"))

    config_router._discard_unsaved(router, ROW)

    assert config_state.get_saved_config(ROW) == {"system": {"host-name": "lab"}, "service": {"https": API}}


def test_the_kept_change_stays_unsaved_when_the_reread_after_the_discard_fails(row):
    saved = {"system": {"host-name": "lab"}, "service": {"https": {"api": {}}}}
    running = {"system": {"host-name": "edited"}, "service": {"https": API}}
    router = unsaved(saved, running)
    router.reread_fails = True

    response = config_router._discard_unsaved(router, ROW)

    assert response.status == 200
    assert config_state.get_saved_config(ROW) == saved
    # What the discard left on the router is what VyManager made: nothing there is an outside change.
    assert config_state.get_managed_config(ROW) == {"system": {"host-name": "lab"}, "service": {"https": API}}


def test_a_rejected_discard_changes_no_snapshot(row):
    saved = {"system": {"host-name": "lab"}}
    running = {"system": {"host-name": "edited"}, "service": {"https": API}}
    router = unsaved(saved, running)
    router.commit_operations = lambda _operations: SimpleNamespace(status=400, error="rejected")

    assert config_router._discard_unsaved(router, ROW).status == 400
    assert config_state.get_saved_config(ROW) == saved
    assert config_state.get_managed_config(ROW) == running


# --- config_state ----------------------------------------------------------

KEPT = ("service", "https")


def test_with_node_as_in_gives_the_baseline_itself_when_the_node_is_the_same():
    baseline = {"a": 1, "service": {"https": API}}

    target, differs = config_state.with_node_as_in(baseline, {"a": 2, "service": {"https": API}}, KEPT)

    assert target is baseline and differs is False


@pytest.mark.parametrize(
    "baseline,current,expected",
    [
        ({"a": 1}, {"service": {"https": API}}, {"a": 1, "service": {"https": API}}),  # added
        ({"a": 1, "service": {"https": API, "ssh": {}}}, {}, {"a": 1, "service": {"ssh": {}}}),  # gone
        ({"a": 1, "service": {"https": API}}, {"a": 1}, {"a": 1}),  # gone, and its parent with it
        ({"service": {"https": API}}, {"service": {}}, {"service": {}}),  # gone; the parent is there
        ({"service": {"https": {"port": "443"}}}, {"service": {"https": API}}, {"service": {"https": API}}),  # changed
    ],
    ids=["added", "gone", "gone-with-parent", "gone-parent-stays", "changed"],
)
def test_with_node_as_in_takes_the_node_from_the_running_config_into_a_copy(baseline, current, expected):
    before = copy.deepcopy(baseline)

    target, differs = config_state.with_node_as_in(baseline, current, KEPT)

    assert (target, differs) == (expected, True)
    assert baseline == before
    target.setdefault("service", {}).setdefault("https", {})["touched"] = True
    assert "touched" not in str(current)


def test_set_saved_config_except_keeps_that_node_of_the_baseline_and_no_other(row):
    config_state.set_saved_config(ROW, {"a": 1, "service": {"https": {"port": "443"}, "ssh": {}}})
    now = {"a": 2, "service": {"https": API, "ssh": {"port": "22"}}}

    config_state.set_saved_config_except(ROW, now, KEPT)

    assert config_state.get_saved_config(ROW) == {"a": 2, "service": {"https": {"port": "443"}, "ssh": {"port": "22"}}}
    assert config_state.get_managed_config(ROW) == now
    now["a"] = 3
    assert config_state.get_managed_config(ROW)["a"] == 2  # copies


def test_set_saved_config_except_drops_the_node_the_baseline_did_not_have(row):
    config_state.set_saved_config(ROW, {"a": 1})

    config_state.set_saved_config_except(ROW, {"a": 1, "service": {"https": API, "ssh": {}}}, KEPT)

    assert config_state.get_saved_config(ROW) == {"a": 1, "service": {"ssh": {}}}


@pytest.mark.parametrize("before,after", [({"a": 1}, {"a": 1}), ({"a": 1, "service": {}}, {"a": 1, "service": {}})])
def test_set_saved_config_except_leaves_no_empty_parent_the_baseline_did_not_have(row, before, after):
    config_state.set_saved_config(ROW, before)

    config_state.set_saved_config_except(ROW, {"a": 1, "service": {"https": API}}, KEPT)

    assert config_state.get_saved_config(ROW) == after


def test_set_saved_config_except_with_no_baseline_is_the_config(row):
    config_state.clear_saved_config(ROW)

    config_state.set_saved_config_except(ROW, {"service": {"https": API}}, KEPT)

    assert config_state.get_saved_config(ROW) == {"service": {"https": API}}
    assert config_state.shown_baseline(ROW, {"service": {"https": API}}) == {"service": {"https": API}}


@pytest.mark.parametrize(
    "boot_only,still_masked",
    [
        ([("service", "https", "api", "keys", "id", "vym", "key")], True),  # under the kept node
        ([("service",)], True),  # above it
        ([("service", "https")], True),
        ([("system", "login")], False),  # elsewhere: the discard restored it
        ([("service", "httpsx")], False),
    ],
    ids=["under", "above", "the-node", "elsewhere", "like-named"],
)
def test_set_saved_config_except_keeps_the_mask_on_what_only_the_boot_file_gave_there(row, boot_only, still_masked):
    saved = {"service": {"https": {"api": {"keys": {"id": {"vym": {"key": "s3cret"}}}}}}, "system": {"login": "x"}}
    now = {"service": {"https": API}, "system": {"login": "x"}}
    config_state.set_baseline(ROW, saved, now, boot_only)

    config_state.set_saved_config_except(ROW, now, KEPT)

    shown = config_state.shown_baseline(ROW, now)
    key = shown["service"]["https"]["api"]["keys"]["id"]["vym"]["key"]
    assert key == (config_state.BOOT_ONLY_MASK if still_masked else "s3cret")


def test_set_saved_config_except_drops_the_mask_on_what_the_discard_restored(row):
    # The running config has the restored value now, so a client may see it when it changes again.
    saved = {"service": {"https": {"port": "443"}}, "system": {"login": "saved"}}
    config_state.set_baseline(ROW, saved, {"service": {"https": API}, "system": {"login": "new"}}, [("system", "login")])
    restored = {"service": {"https": API}, "system": {"login": "saved"}}

    config_state.set_saved_config_except(ROW, restored, KEPT)
    changed_again = {"service": {"https": API}, "system": {"login": "newer"}}
    config_state.set_managed_config(ROW, changed_again)

    assert config_state.shown_baseline(ROW, changed_again)["system"]["login"] == "saved"
