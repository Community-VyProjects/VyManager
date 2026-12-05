"""The review of pending changes as the router's config with the changes highlighted (#1859)."""

import pytest
from pyvyos.core.rest_client import ApiResponse

from config_candidate import masking
from routers.config import pending
from tests import test_pending_changes as pending_tests
from tests.test_pending_changes import ALICE, BOB, operation, staged

_master_key, stored, _no_actor, client = (
    pending_tests._master_key, pending_tests.stored, pending_tests._no_actor, pending_tests.client,
)

LIVE = {"system": {"host-name": "lab", "login": {"user": {"bob": {"authentication": {"encrypted-password": "$6$old"}}}}}}


class Router:
    """The live service of the request: what the router answers to a read."""

    def __init__(self, live=None, failure=None):
        self.live, self.failure, self.reads = live, failure, 0

    def read_for_review(self):
        self.reads += 1
        return (None, self.failure) if self.failure else (self.live, None)

    def get_version(self):
        return "2026.09.23-0027-rolling"


@pytest.fixture
def router(monkeypatch):
    answer = Router(LIVE)
    monkeypatch.setattr(pending, "get_live_vyos_service", lambda request: answer)
    return answer


def diff(client, user="alice", status=200):
    answer = client.http.get("/vyos/config/pending/diff", headers={"x-test-user": user})
    assert answer.status_code == status, answer.text
    return answer.json()


def test_the_review_shows_what_the_pending_changes_do_to_the_routers_config(client, router):
    mine = staged(ALICE, operation("system", "host-name", "edge"))
    theirs = staged(BOB, operation("system", "domain-name", "lab.example"), feature="system/dns")

    answer = diff(client)

    assert answer["lines"] == [
        {"depth": 0, "status": "same", "words": ["system"], "old_words": None, "more": 0, "changes": []},
        {"depth": 1, "status": "changed", "words": ["host-name", "edge"], "old_words": ["host-name", "lab"], "more": 0, "changes": [mine.id]},
        {"depth": 1, "status": "added", "words": ["domain-name", "lab.example"], "old_words": None, "more": 0, "changes": [theirs.id]},
        {"depth": 1, "status": "same", "words": [], "old_words": None, "more": 1, "changes": []},
    ]
    assert answer["changes"] == [
        {"id": mine.id, "feature": "system", "author": {"name": "Alice", "mine": True, "other_organization": False}},
        {"id": theirs.id, "feature": "system/dns", "author": {"name": "Bob", "mine": False, "other_organization": False}},
    ]
    assert answer["left_out"] == []
    assert router.reads == 1


def test_secrets_are_masked_old_and_new(client, router):
    staged(ALICE, operation("system", "login", "user", "bob", "authentication", "encrypted-password", "$6$new"))

    answer = diff(client)

    assert "$6$" not in str(answer)
    (changed,) = [line for line in answer["lines"] if line["status"] == "changed"]
    assert (changed["words"], changed["old_words"]) == (["encrypted-password", masking.MASK], ["encrypted-password", masking.MASK])


def test_without_read_on_the_configuration_the_review_holds_ones_own_changes_only(client, router):
    staged(ALICE, operation("system", "host-name", "edge"))
    mine = staged(BOB, operation("system", "domain-name", "lab.example"))
    client.refused.add("read")

    answer = diff(client, user="bob")

    assert [change["id"] for change in answer["changes"]] == [mine.id]
    assert [line["words"] for line in answer["lines"] if line["status"] != "same"] == [["domain-name", "lab.example"]]


def test_with_nothing_pending_the_router_is_not_read(client, router):
    assert diff(client) == {"lines": [], "changes": [], "left_out": []}
    assert router.reads == 0


def test_a_change_that_cannot_be_compared_is_named_as_left_out(client, router):
    staged(ALICE, operation("system", "host-name", "edge"))
    other = staged(ALICE, operation("system", "domain-name", "x"), train="sagitta")

    assert diff(client)["left_out"] == [other.id]


@pytest.mark.parametrize("status, said", [(401, 502), (403, 502), (502, 502), (503, 503), (504, 504)])
def test_a_router_that_cannot_be_read_is_an_error_without_its_text(client, router, status, said):
    staged(ALICE, operation("system", "host-name", "edge"))
    router.failure = ApiResponse(status=status, request={}, result={}, error="secret-ish router text")

    answer = diff(client, status=said)

    assert answer["detail"] == pending._REVIEW_READ_FAILED


def test_the_review_needs_an_instance_and_passes_any_other_refusal_on(client, router, monkeypatch):
    async def broken(request, feature):
        raise pending.HTTPException(status_code=401, detail="who are you")

    monkeypatch.setattr(pending, "require_read_permission", broken)

    assert diff(client, status=401)["detail"] == "who are you"
    assert router.reads == 0
