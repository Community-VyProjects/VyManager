"""Listing the changes staged for a router and taking them out again (#1067)."""

from types import SimpleNamespace

import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

import candidate_state
from config_candidate.store import StagedOperation
from routers.config import pending
from tests import test_candidate_state as candidate_tests
from tests.test_candidate_state import as_actor, verified_row

# The same key, store and "no actor unless a test sets one" as the candidate tests.
_master_key, stored, _no_actor = candidate_tests._master_key, candidate_tests.stored, candidate_tests._no_actor

ALICE = {"id": "u-alice", "name": "Alice"}
BOB = {"id": "u-bob", "name": "Bob"}
CAROL = {"id": "u-carol", "name": "Carol"}  # in another organization


def operation(*path, op="set"):
    return StagedOperation(op=op, path=tuple(path), observed={"node": list(path[:-1]), "objects": [], "value": None})


def staged(user, *operations, org="org-1", row="inst-1", train="rolling", feature="system"):
    as_actor(user_id=user["id"], name=user["name"], org=org)
    return candidate_state.stage(row, operations or (operation("system", "host-name", "edge"),), train, feature)


@pytest.fixture
def client(monkeypatch, stored):
    """The real router; who asks comes from request headers, permissions are allowed unless told otherwise."""
    verified_row("inst-1")
    verified_row("inst-2", org="org-2")
    refused = set()
    admins = set()

    async def read(request, feature):
        if "read" in refused:
            raise pending.HTTPException(status_code=403, detail="no read")

    async def write(request, feature):
        if "write" in refused:
            raise pending.HTTPException(status_code=403, detail="no write")

    async def is_admin(conn, user_id):
        assert user_id, "asked about a caller with no user id"
        return user_id in admins

    class Conn:
        async def __aenter__(self):
            return object()

        async def __aexit__(self, *_exc):
            return False

    monkeypatch.setattr(pending, "require_read_permission", read)
    monkeypatch.setattr(pending, "require_write_permission", write)
    monkeypatch.setattr(pending, "is_admin", is_admin)
    monkeypatch.setattr(pending, "request_scoped_conn", lambda request: Conn())

    app = FastAPI()

    @app.middleware("http")
    async def session(request: Request, call_next):
        who = request.headers.get("x-test-user", "alice")
        if who != "nobody":
            user = {"alice": ALICE, "bob": BOB, "carol": CAROL}[who]
            org = "org-2" if who == "carol" else "org-1"
            request.state.user = user
            request.state.org = {"id": org}
            request.state.auth_method = "session"
            request.state.instance = {
                "id": "inst-2" if who == "carol" else "inst-1", "host": candidate_tests.HOST, "api_key": "k",
                "vyos_version": request.headers.get("x-test-version", "2026.09.23-0027-rolling"),
            }
        return await call_next(request)

    app.include_router(pending.router)
    return SimpleNamespace(http=TestClient(app), refused=refused, admins=admins)


def listed(client, user="alice", **headers):
    answer = client.http.get("/vyos/config/pending", headers={"x-test-user": user, **headers})
    assert answer.status_code == 200, answer.text
    return answer.json()["changes"]


def pending_ids():
    return [change.id for change in candidate_state.pending("inst-1")]


# ---------------------------------------------------------------------------
# The list
# ---------------------------------------------------------------------------


def test_the_list_is_every_change_on_the_router_oldest_first_with_who_staged_it(client):
    first = staged(ALICE, operation("system", "host-name", "edge"), feature="system")
    second = staged(BOB, operation("service", "ntp", "server", "192.0.2.1", op="delete"), feature="ntp")

    changes = listed(client)

    assert [change["id"] for change in changes] == [first.id, second.id]
    assert changes[0] == {
        "id": first.id, "seq": 1, "feature": "system", "created_at": first.created_at.isoformat(),
        "author": {"name": "Alice", "mine": True, "other_organization": False},
        "operations": [{"op": "set", "path": ["system", "host-name", "edge"]}],
        "for_this_version": True,
    }
    assert changes[1]["author"] == {"name": "Bob", "mine": False, "other_organization": False}
    assert changes[1]["operations"] == [{"op": "delete", "path": ["service", "ntp", "server", "192.0.2.1"]}]


def test_with_nothing_staged_the_list_is_empty(client):
    assert listed(client) == []


def test_a_user_in_another_organization_is_not_named_either_way(client):
    staged(ALICE)
    staged(CAROL, org="org-2", row="inst-2")

    seen_by_alice = [change["author"] for change in listed(client, "alice")]
    seen_by_carol = [change["author"] for change in listed(client, "carol")]

    assert seen_by_alice == [
        {"name": "Alice", "mine": True, "other_organization": False},
        {"name": None, "mine": False, "other_organization": True},
    ]
    assert seen_by_carol == [
        {"name": None, "mine": False, "other_organization": True},
        {"name": "Carol", "mine": True, "other_organization": False},
    ]


def test_a_change_staged_with_no_user_is_nobodys(client):
    candidate_state.stage("inst-1", (operation("system", "host-name", "edge"),), "rolling", "system")

    assert listed(client)[0]["author"] == {"name": None, "mine": False, "other_organization": True}


@pytest.mark.parametrize(
    "path, shown",
    [
        (("system", "login", "user", "ops", "authentication", "plaintext-password", "hunter2"),
         ["system", "login", "user", "ops", "authentication", "plaintext-password", pending.MASK]),
        (("vpn", "ipsec", "authentication", "psk", "peer1", "secret", "s3cret"),
         ["vpn", "ipsec", "authentication", "psk", pending.MASK, "secret", pending.MASK]),
        (("interfaces", "wireguard", "wg0", "private-key", "AAAA="), ["interfaces", "wireguard", "wg0", "private-key", pending.MASK]),
        (("service", "https", "api", "keys", "id", "vym", "key", "abc"), ["service", "https", "api", "keys", "id", "vym", "key", pending.MASK]),
        (("service", "snmp", "community", "s3cret", "authorization", "ro"), ["service", "snmp", "community", pending.MASK, "authorization", "ro"]),
        (("protocols", "ospf", "area", "0", "virtual-link", "1.1.1.1", "authentication", "md5", "key-id", "1", "md5-key", "k"),
         ["protocols", "ospf", "area", "0", "virtual-link", "1.1.1.1", "authentication", "md5", "key-id", "1", "md5-key", pending.MASK]),
        (("system", "login", "user", "ops", "authentication", "plaintext-password"),
         ["system", "login", "user", "ops", "authentication", "plaintext-password"]),
        (("system", "host-name", "password"), ["system", "host-name", "password"]),
        (("system", "login", "user", "keymaster", "full-name", "Key Master"), ["system", "login", "user", "keymaster", "full-name", "Key Master"]),
    ],
)
def test_a_secret_in_a_staged_path_is_not_shown(client, path, shown):
    staged(ALICE, operation(*path))

    assert listed(client)[0]["operations"][0]["path"] == shown


def test_a_change_that_does_not_open_or_is_for_another_release_is_listed_as_such(client, monkeypatch):
    import dataclasses

    change = staged(ALICE, train="sagitta")
    key = candidate_tests.ROUTER
    candidate_state._candidates[key] = [dataclasses.replace(change, operations=None)]

    (shown,) = listed(client)
    assert (shown["operations"], shown["for_this_version"]) == (None, False)
    assert listed(client, **{"x-test-version": "1.4.3"})[0]["for_this_version"] is True


def test_the_list_needs_read_on_the_configuration_and_an_instance(client):
    staged(ALICE)
    client.refused.add("read")
    assert client.http.get("/vyos/config/pending").status_code == 403

    client.refused.clear()
    assert client.http.get("/vyos/config/pending", headers={"x-test-user": "nobody"}).status_code == 400


# ---------------------------------------------------------------------------
# Taking a change out
# ---------------------------------------------------------------------------


def test_a_user_removes_their_own_change(client):
    mine, bobs = staged(ALICE), staged(BOB)

    answer = client.http.delete(f"/vyos/config/pending/{mine.id}")

    assert (answer.status_code, answer.json()) == (200, {"success": True, "removed": 1})
    assert pending_ids() == [bobs.id]


def test_another_users_change_can_only_be_removed_by_an_administrator(client):
    bobs = staged(BOB)

    refused = client.http.delete(f"/vyos/config/pending/{bobs.id}")
    assert refused.status_code == 403 and "administrator" in refused.json()["detail"]
    assert pending_ids() == [bobs.id]

    client.admins.add("u-alice")
    assert client.http.delete(f"/vyos/config/pending/{bobs.id}").json() == {"success": True, "removed": 1}
    assert pending_ids() == []


def test_a_change_with_no_user_is_not_the_callers_even_when_the_caller_has_no_user_id(client, monkeypatch):
    change = candidate_state.stage("inst-1", (operation("system", "host-name", "edge"),), "rolling", "system")
    assert change.author.user_id is None
    monkeypatch.setitem(ALICE, "id", None)

    assert client.http.delete(f"/vyos/config/pending/{change.id}").status_code == 403
    assert pending_ids() == [change.id]


def test_removing_a_change_that_is_not_pending_is_a_404(client):
    staged(ALICE)

    assert client.http.delete("/vyos/config/pending/no-such-id").status_code == 404
    assert len(pending_ids()) == 1


def test_a_change_on_another_router_cannot_be_removed_from_here(client):
    verified_row("inst-9", host="r9.lab")
    elsewhere = staged(ALICE, row="inst-9")

    assert client.http.delete(f"/vyos/config/pending/{elsewhere.id}").status_code == 404
    assert [change.id for change in candidate_state.pending("inst-9")] == [elsewhere.id]


def test_removing_needs_write_on_the_configuration(client):
    mine = staged(ALICE)
    client.refused.add("write")

    assert client.http.delete(f"/vyos/config/pending/{mine.id}").status_code == 403
    assert client.http.post("/vyos/config/pending/discard", json={}).status_code == 403
    assert pending_ids() == [mine.id]


# ---------------------------------------------------------------------------
# Discarding
# ---------------------------------------------------------------------------


def test_discard_takes_out_the_callers_own_changes_and_leaves_the_rest(client):
    staged(ALICE)
    bobs = staged(BOB)
    staged(ALICE)

    answer = client.http.post("/vyos/config/pending/discard", json={})

    assert answer.json() == {"success": True, "removed": 2}
    assert pending_ids() == [bobs.id]


def test_discard_with_nothing_of_ones_own_removes_nothing_and_asks_nobody(client, monkeypatch):
    bobs = staged(BOB)
    monkeypatch.setattr(pending, "is_admin", lambda *_args: pytest.fail("asked"))

    assert client.http.post("/vyos/config/pending/discard", json={"scope": "mine"}).json() == {"success": True, "removed": 0}
    assert pending_ids() == [bobs.id]


def test_discard_all_with_another_users_change_in_it_is_for_an_administrator(client):
    staged(ALICE)
    staged(BOB)

    refused = client.http.post("/vyos/config/pending/discard", json={"scope": "all"})
    assert refused.status_code == 403
    assert len(pending_ids()) == 2  # all or nothing: the caller's own stay as well

    client.admins.add("u-alice")
    assert client.http.post("/vyos/config/pending/discard", json={"scope": "all"}).json() == {"success": True, "removed": 2}
    assert pending_ids() == []


def test_discard_all_of_only_ones_own_changes_needs_no_administrator(client):
    staged(ALICE)
    staged(ALICE)

    assert client.http.post("/vyos/config/pending/discard", json={"scope": "all"}).json() == {"success": True, "removed": 2}


def test_an_unknown_scope_is_refused(client):
    staged(ALICE)

    assert client.http.post("/vyos/config/pending/discard", json={"scope": "theirs"}).status_code == 422
    assert len(pending_ids()) == 1


def test_a_removed_change_is_deleted_from_the_store(client, stored):
    mine = staged(ALICE)
    client.http.delete(f"/vyos/config/pending/{mine.id}")
    stored.run(candidate_state.flush_and_detach_store())

    statements = [statement for statement, _args in stored.pool.statements]
    assert any("DELETE" in statement.upper() for statement in statements)
