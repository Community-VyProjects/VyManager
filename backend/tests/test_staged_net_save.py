"""A page save stages only what it changes, and replaces what its author staged before on the same node (#1859)."""

from types import SimpleNamespace
from typing import Optional

import pytest
import requests
from pyvyos.core.rest_client import ApiResponse

import candidate_state
import commit_confirm_state
import config_revisions
import device_keys
from tests import test_staged_save as staged_save
from tests.test_candidate_state import as_actor
from tests.test_staged_save import CHECKED, LIVE, SENTINEL, batch, reply, service

_master_key, stored = staged_save._master_key, staged_save.stored

RULE = ("nat", "source", "rule", "10")
NAT_LIVE = {
    **LIVE,
    "nat": {"source": {"rule": {"10": {
        "description": "old",
        "outbound-interface": {"name": "eth0"},
        "source": {"address": "10.0.0.0/24"},
        "translation": {"address": "masquerade"},
    }}}},
}
HOST_NAME = ("set", "system", "host-name", "edge")
DOMAIN = ("set", "system", "domain-name", "lab.example")


def save(svc, *operations, user: Optional[str] = "u-alice", name="Alice"):
    """A browser's save on the system page; returns the response."""
    if user is None:
        commit_confirm_state.current_actor.set(None)
    else:
        as_actor(user_id=user, name=name)
    token = candidate_state.staging_feature.set("system")
    svc.device.configure_multiple_op = lambda op_path=None: (svc.sent.append(op_path), reply(CHECKED))[1]
    try:
        return svc.execute_batch(batch(*operations))
    finally:
        candidate_state.staging_feature.reset(token)


def pending():
    return [
        (change.author.user_id, [tuple([operation.op, *operation.path]) for operation in change.operations or ()])
        for change in candidate_state.pending("inst-stage")
    ]


def test_a_rule_edited_for_its_description_alone_stages_the_description_alone(stored):
    svc = service(live=NAT_LIVE)
    # What the NAT edit dialog sends for it: the whole rule.
    response = save(
        svc,
        ("set", *RULE),
        ("set", *RULE, "description", "new"),
        ("delete", *RULE, "source", "group", "address-group"),
        ("delete", *RULE, "source", "group", "network-group"),
        ("delete", *RULE, "source", "group", "domain-group"),
        ("delete", *RULE, "source", "address"),
        ("set", *RULE, "source", "address", "10.0.0.0/24"),
        ("set", *RULE, "outbound-interface", "name", "eth0"),
        ("set", *RULE, "translation", "address", "masquerade"),
        ("delete", *RULE, "disable"),
        ("delete", *RULE, "exclude"),
        ("delete", *RULE, "log"),
    )

    assert response.status == 200
    assert pending() == [("u-alice", [("set", *RULE, "description", "new")])]
    assert len(svc.sent[0]) == 13  # the router still checks everything the page sent
    assert svc.sent[0][-1] == SENTINEL


def test_the_same_field_saved_twice_is_one_pending_change_with_the_last_value(stored):
    svc = service()
    save(svc, ("set", "system", "host-name", "first"))
    first = candidate_state.pending("inst-stage")[0]

    response = save(svc, ("set", "system", "host-name", "second"))

    (change,) = candidate_state.pending("inst-stage")
    assert change.id != first.id and response.result == {"staged": change.id}
    assert pending() == [("u-alice", [("set", "system", "host-name", "second")])]


def test_an_earlier_change_keeps_what_the_new_save_does_not_replace(stored):
    svc = service()
    save(svc, HOST_NAME, DOMAIN)
    first = candidate_state.pending("inst-stage")[0]

    save(svc, ("set", "system", "host-name", "core"))

    kept, new = candidate_state.pending("inst-stage")
    assert (kept.id, kept.seq) == (first.id, first.seq)
    assert pending() == [
        ("u-alice", [DOMAIN]),
        ("u-alice", [("set", "system", "host-name", "core")]),
    ]
    token = candidate_state.staging_feature.set("system")
    try:
        assert svc.get_full_config()["system"]["host-name"] == "core"
    finally:
        candidate_state.staging_feature.reset(token)


def test_a_field_changed_and_changed_back_leaves_nothing_pending(stored, monkeypatch):
    svc = service()
    save(svc, HOST_NAME)
    noted = []
    monkeypatch.setattr(config_revisions, "note_staged", lambda: noted.append(True))

    response = save(svc, ("set", "system", "host-name", "lab"))

    assert (response.status, response.result) == (200, {"staged": None})
    assert candidate_state.pending("inst-stage") == ()
    assert noted == []  # the page is not told its save is pending


def test_a_save_that_changes_nothing_is_checked_but_not_staged(stored, monkeypatch):
    svc = service()
    noted = []
    monkeypatch.setattr(config_revisions, "note_staged", lambda: noted.append(True))

    response = save(svc, ("set", "system", "host-name", "lab"), ("delete", "system", "domain-name"))

    assert (response.status, response.error, response.result) == (200, False, {"staged": None})
    assert len(svc.sent) == 1  # the router's check ran as for any save
    assert candidate_state.pending("inst-stage") == () and noted == []


def test_a_save_that_changes_nothing_on_a_row_not_on_its_router_is_refused(stored):
    svc = service()
    save(svc, HOST_NAME)
    device_keys.forget("inst-stage")

    response = save(svc, ("set", "system", "host-name", "lab"))

    assert (response.status, response.error) == (400, candidate_state.UNVERIFIED)


def test_another_users_change_on_the_same_field_is_not_replaced(stored):
    svc = service()
    save(svc, HOST_NAME, user="u-bob", name="Bob")

    save(svc, ("set", "system", "host-name", "core"))

    assert pending() == [
        ("u-bob", [HOST_NAME]),
        ("u-alice", [("set", "system", "host-name", "core")]),
    ]


def test_what_another_user_staged_counts_as_there_already(stored):
    svc = service()
    save(svc, HOST_NAME, user="u-bob", name="Bob")

    # Alice's page shows Bob's pending value and sends it back untouched with her own field.
    save(svc, HOST_NAME, DOMAIN)

    assert pending() == [("u-bob", [HOST_NAME]), ("u-alice", [DOMAIN])]


def test_a_save_with_no_user_behind_it_replaces_nothing(stored):
    svc = service()
    save(svc, HOST_NAME, user=None)

    save(svc, ("set", "system", "host-name", "core"), user=None)

    assert pending() == [(None, [HOST_NAME]), (None, [("set", "system", "host-name", "core")])]


def test_a_field_the_page_shows_as_it_was_loaded_is_not_staged_although_the_router_changed_since(stored):
    svc = service()
    save(svc, DOMAIN)  # the row is on its router
    # A request of the page, naming the config it was built from.
    config_revisions.begin_request(SimpleNamespace(state=SimpleNamespace(), headers={config_revisions.BASE_HEADER: "a" * 32}))
    config_revisions.note_read(device_keys.key_for("inst-stage"), "a" * 32, LIVE)
    svc.live = {**LIVE, "system": {**LIVE["system"], "host-name": "renamed-on-the-cli"}}

    # The form sends its host name back untouched, beside a new name server.
    response = save(svc, ("set", "system", "host-name", "lab"), ("set", "system", "name-server", "192.0.2.9"))

    assert response.status == 200

    # Staging the untouched field would have put the old name back over the CLI's change.
    assert pending()[-1] == ("u-alice", [("set", "system", "name-server", "192.0.2.9")])


def test_a_regenerated_monitoring_key_replaces_the_pending_key_it_was_generated_after(stored):
    # The monitoring SSH key setup (#1810): the same key name under the same user, a new key.
    svc = service()
    key = ("system", "login", "user", "vymanager-monitor", "authentication", "public-keys", "vymanager")
    save(svc, ("set", *key, "type", "ssh-ed25519"), ("set", *key, "key", "AAAAold"))

    save(svc, ("set", *key, "type", "ssh-ed25519"), ("set", *key, "key", "AAAAnew"))

    # The first save is gone whole: the second sets both of its leaves again.
    assert pending() == [("u-alice", [("set", *key, "type", "ssh-ed25519"), ("set", *key, "key", "AAAAnew")])]


def test_a_later_delete_of_a_leaf_keeps_the_earlier_set_that_creates_its_parent(stored):
    svc = service()  # no `service ssh` on the router
    save(svc, ("set", "service", "ssh", "loglevel", "verbose"))

    save(svc, ("delete", "service", "ssh", "loglevel"))

    # Committed, the two still leave `service ssh` (SSH on), as they did before folding existed.
    assert pending() == [
        ("u-alice", [("set", "service", "ssh", "loglevel", "verbose")]),
        ("u-alice", [("delete", "service", "ssh", "loglevel")]),
    ]


def test_a_later_delete_of_a_leaf_folds_the_earlier_set_where_the_parent_is_there(stored):
    svc = service(live={**LIVE, "service": {"ssh": {}}})
    save(svc, ("set", "service", "ssh", "loglevel", "verbose"))

    response = save(svc, ("delete", "service", "ssh", "loglevel"))

    assert (response.status, response.result) == (200, {"staged": None})
    assert pending() == []


def test_the_fold_is_judged_on_the_config_the_page_was_built_from(stored):
    svc = service()  # the router has no `service ssh` (any more)
    save(svc, DOMAIN)  # the row is on its router
    config_revisions.begin_request(SimpleNamespace(state=SimpleNamespace(), headers={config_revisions.BASE_HEADER: "b" * 32}))
    config_revisions.note_read(device_keys.key_for("inst-stage"), "b" * 32, {**LIVE, "service": {"ssh": {}}})

    save(svc, ("set", "service", "ssh", "loglevel", "verbose"))
    save(svc, ("delete", "service", "ssh", "loglevel"))

    # On the page's config `service ssh` is there without the set, so the set folds away.
    assert pending() == [("u-alice", [DOMAIN])]


def test_a_save_the_candidate_already_holds_is_told_to_the_page_as_pending(stored, monkeypatch):
    svc = service()
    save(svc, HOST_NAME, user="u-bob", name="Bob")
    noted = []
    monkeypatch.setattr(config_revisions, "note_staged", lambda: noted.append(True))

    # Alice's page sends Bob's pending value: nothing new is staged, but the value is not on the router.
    response = save(svc, HOST_NAME)

    assert (response.status, response.result) == (200, {"staged": None})
    assert pending() == [("u-bob", [HOST_NAME])]
    assert noted == [True]


def test_a_save_inside_an_object_another_change_touches_is_not_told_as_pending(stored, monkeypatch):
    svc = service()
    save(svc, ("set", "interfaces", "dummy", "dum0", "description", "bob"), user="u-bob", name="Bob")
    noted = []
    monkeypatch.setattr(config_revisions, "note_staged", lambda: noted.append(True))

    # Alice's page sends the object back as it is on the router: Bob's pending leaf is not hers.
    response = save(svc, ("set", "interfaces", "dummy", "dum0"))

    assert (response.status, response.result) == (200, {"staged": None})
    assert noted == []


def test_a_save_is_refused_before_it_is_judged_while_the_stored_candidates_are_not_loaded(stored, monkeypatch):
    svc = service()
    save(svc, HOST_NAME)
    monkeypatch.setattr(candidate_state, "_load_error", "The stored staged changes could not be loaded.")

    # Equal to the router: judged against a candidate that was not loaded, it would look like a no-op.
    response = save(svc, ("set", "system", "host-name", "lab"))

    assert (response.status, response.error) == (400, "The stored staged changes could not be loaded.")


def test_a_save_is_refused_while_the_stored_candidates_are_being_loaded(stored, monkeypatch):
    svc = service()
    save(svc, HOST_NAME)
    monkeypatch.setattr(candidate_state, "_reloading", True)

    response = save(svc, ("set", "system", "host-name", "lab"))

    assert (response.status, response.error) == (400, candidate_state.RELOADING)


def test_a_save_with_an_empty_user_id_replaces_nothing(stored):
    svc = service()
    save(svc, HOST_NAME, user="")

    save(svc, ("set", "system", "host-name", "core"), user="")

    assert [operations for _user, operations in pending()] == [[HOST_NAME], [("set", "system", "host-name", "core")]]


def test_an_earlier_change_for_another_release_is_not_cut(stored):
    old = service(version="1.4")
    save(old, HOST_NAME)
    svc = service()

    save(svc, ("set", "system", "host-name", "core"))

    (earlier, new) = candidate_state.pending("inst-stage")
    assert (earlier.train, [operation.as_operation()["path"][-1] for operation in earlier.operations or ()]) == ("sagitta", ["edge"])
    assert new.train == "rolling"


def test_each_operation_is_observed_against_the_router_not_the_candidate(stored):
    svc = service()
    save(svc, HOST_NAME, user="u-bob", name="Bob")

    save(svc, ("set", "system", "host-name", "core"))

    (_bobs, alices) = candidate_state.pending("inst-stage")
    assert alices.operations and alices.operations[0].observed["value"] == "lab"  # Bob's pending "edge" is no collision


def test_a_change_cut_down_in_place_is_seen_by_the_next_read(stored):
    svc = service()
    save(svc, HOST_NAME, DOMAIN)
    token = candidate_state.staging_feature.set("system")
    try:
        assert svc.get_full_config()["system"]["host-name"] == "edge"  # the view is built and kept
    finally:
        candidate_state.staging_feature.reset(token)
    (first,) = candidate_state.pending("inst-stage")

    # Back to the router's value, from another service of the row (another worker's request):
    # the change keeps its id, and this service's router config object stays the same.
    save(service(), ("set", "system", "host-name", "lab"))

    (cut,) = candidate_state.pending("inst-stage")
    assert cut.id == first.id
    token = candidate_state.staging_feature.set("system")
    try:
        assert svc.get_full_config()["system"]["host-name"] == "lab"
    finally:
        candidate_state.staging_feature.reset(token)


# ---------------------------------------------------------------------------
# The read the review compares with
# ---------------------------------------------------------------------------


def test_the_review_reads_the_router_itself_afresh_inside_a_staging_request(stored):
    svc = service()
    save(svc, HOST_NAME)
    svc.get_full_config()
    svc.live = {**LIVE, "system": {**LIVE["system"], "domain-name": "since"}}
    token = candidate_state.staging_feature.set("config/pending")
    try:
        live = svc.read_for_review()
    finally:
        candidate_state.staging_feature.reset(token)

    assert live == svc.live  # read again, and without the pending host name on it


def test_a_refused_read_for_the_review_comes_back_as_the_routers_answer(stored):
    svc = service()
    svc.device.show = lambda path=None: ApiResponse(status=401, request={}, result={}, error="HTTP Error 401: no")

    answer = svc.read_for_review()

    assert isinstance(answer, ApiResponse) and answer.status == 401


@pytest.mark.parametrize("show", [
    ApiResponse(status=500, request={}, result={}, error="HTTP Error 500: boom"),
    ApiResponse(status=200, request={}, result="not json {", error=False),
], ids=["another-status", "not-a-config"])
def test_a_read_for_the_review_that_fails_otherwise_is_a_502_without_its_text(stored, show):
    svc = service()
    svc.device.show = lambda path=None: show

    answer = svc.read_for_review()

    assert isinstance(answer, ApiResponse) and answer.status == 502
    assert "boom" not in str(answer.error) and "json" not in str(answer.error)


@pytest.mark.parametrize("error, status", [
    (requests.exceptions.ConnectionError("lost"), 502),
    (requests.exceptions.ReadTimeout("slow"), 504),
])
def test_a_read_for_the_review_that_gets_no_answer_says_how(stored, error, status):
    svc = service()

    def down(path=None):
        raise error

    svc.device.show = down

    answer = svc.read_for_review()

    assert isinstance(answer, ApiResponse) and answer.status == status
