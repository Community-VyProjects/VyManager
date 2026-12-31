"""The permission groups a staged change is kept with (#1067)."""

import asyncio
import base64
import contextlib
import json
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient
from starlette.concurrency import run_in_threadpool

import candidate_state
import fastapi_permissions
from config_candidate import store
from rbac_permissions import FeatureGroup, PermissionLevel
from tests import test_staged_save as staged_save
from tests.test_staged_save import CHECKED, batch, reply, service

_master_key, stored, staging = staged_save._master_key, staged_save.stored, staged_save.staging

ROUTER = "r1.lab:443"
ALICE = store.Author("u-alice", "Alice", "org-1")
OPERATIONS = (store.StagedOperation(op="set", path=("system", "host-name", "edge"), observed={"node": ["system", "host-name"]}),)


@pytest.fixture
def permissions(monkeypatch):
    """The real checks, with the database behind them replaced: ``allowed`` holds (group, level) pairs."""
    state = SimpleNamespace(allowed=set(), super_admin=False)

    @contextlib.asynccontextmanager
    async def conn(request):
        yield object()

    async def is_super_admin(conn, user_id):
        return state.super_admin

    async def check_permission(db_pool, user_id, instance_id, feature, required_level, org_id=None):
        return (feature, required_level) in state.allowed

    monkeypatch.setattr(fastapi_permissions, "request_scoped_conn", conn)
    monkeypatch.setattr(fastapi_permissions, "is_super_admin", is_super_admin)
    monkeypatch.setattr(fastapi_permissions, "check_permission", check_permission)
    return state


def request():
    return SimpleNamespace(state=SimpleNamespace(
        user={"id": "u-1"}, instance={"id": "i-1"}, org={"id": "org-1"}, auth_method="session", api_token_scopes=None))


def noted_after(check):
    """The groups noted in a request that runs this check."""
    async def run():
        with contextlib.suppress(HTTPException):  # a refused check: what it noted is the question
            await check(request())
        return sorted(candidate_state.write_checked.get())

    return asyncio.run(run())


def test_a_write_check_that_passes_is_noted(permissions):
    permissions.allowed = {(FeatureGroup.NAT, PermissionLevel.WRITE), (FeatureGroup.FIREWALL, PermissionLevel.READ)}

    assert noted_after(lambda r: fastapi_permissions.require_write_permission(r, FeatureGroup.NAT)) == ["NAT"]
    assert noted_after(lambda r: fastapi_permissions.require_write_permission(r, FeatureGroup.FIREWALL)) == []
    assert noted_after(lambda r: fastapi_permissions.require_read_permission(r, FeatureGroup.FIREWALL)) == []
    assert noted_after(lambda r: fastapi_permissions.require_permission(r, FeatureGroup.NAT, PermissionLevel.WRITE)) == ["NAT"]


def test_a_site_administrators_write_check_is_noted_too(permissions):
    permissions.super_admin = True

    assert noted_after(lambda r: fastapi_permissions.require_write_permission(r, FeatureGroup.SYSTEM)) == ["SYSTEM"]
    assert noted_after(lambda r: fastapi_permissions.require_read_permission(r, FeatureGroup.SYSTEM)) == []


def test_several_checks_in_one_request_are_all_noted(permissions):
    permissions.allowed = {(FeatureGroup.NAT, PermissionLevel.WRITE), (FeatureGroup.SYSTEM, PermissionLevel.WRITE)}

    async def both(r):
        await fastapi_permissions.require_write_permission(r, FeatureGroup.SYSTEM)
        await fastapi_permissions.require_write_permission(r, FeatureGroup.NAT)

    assert noted_after(both) == ["NAT", "SYSTEM"]


def test_what_a_request_noted_reaches_its_worker_thread_and_no_other_request(permissions):
    permissions.allowed = {(FeatureGroup.NAT, PermissionLevel.WRITE)}
    app = FastAPI()

    @app.middleware("http")
    async def session(request: Request, call_next):
        request.state.user, request.state.instance, request.state.org = {"id": "u-1"}, {"id": "i-1"}, {"id": "org-1"}
        return await call_next(request)

    @app.post("/save")
    async def save(request: Request):
        await fastapi_permissions.require_write_permission(request, FeatureGroup.NAT)
        return await run_in_threadpool(lambda: sorted(candidate_state.write_checked.get()))

    @app.post("/other")
    async def other(request: Request):
        return await run_in_threadpool(lambda: sorted(candidate_state.write_checked.get()))

    client = TestClient(app)

    assert client.post("/save").json() == ["NAT"]
    assert client.post("/other").json() == []
    assert candidate_state.write_checked.get() == frozenset()


def test_a_staged_change_keeps_the_groups_its_request_was_let_through_on(stored, staging):
    svc = service([reply(CHECKED)])
    allowed = candidate_state.write_checked.set(frozenset({"SYSTEM", "NAT"}))
    try:
        assert svc.execute_batch(batch(("set", "system", "host-name", "edge"))).status == 200
    finally:
        candidate_state.write_checked.reset(allowed)

    assert candidate_state.pending("inst-stage")[0].groups == ("NAT", "SYSTEM")


# ---------------------------------------------------------------------------
# In the stored row
# ---------------------------------------------------------------------------


def test_the_groups_are_sealed_with_the_operations():
    sealed = store.seal_change(device_key=ROUTER, seq=1, train="rolling", operations=OPERATIONS, author=ALICE,
                               feature="system", groups=["SYSTEM", "NAT", "SYSTEM"])
    change = sealed.change
    bound = store._bound(change.id, 1, ROUTER, "rolling", ALICE, "system", change.created_at)

    assert change.groups == ("NAT", "SYSTEM")
    assert store._open(ROUTER, bound, sealed.payload, sealed.nonce) == (OPERATIONS, ("NAT", "SYSTEM"))
    assert "NAT" not in base64.b64decode(sealed.payload).decode("latin-1")
    assert store.seal_change(device_key=ROUTER, seq=1, train="rolling", operations=OPERATIONS, author=ALICE,
                             feature="system").change.groups == ()


def test_a_row_from_before_groups_were_kept_opens_with_none():
    when = datetime(2026, 11, 30, 12, 0, 0, 123000, tzinfo=timezone.utc)
    bound = store._bound("c1", 1, ROUTER, "rolling", ALICE, "system", when)
    plain = json.dumps([{"op": "set", "path": ["system", "host-name", "edge"], "observed": {"node": ["system", "host-name"]}}])
    nonce = b"0" * 12
    payload = AESGCM(store._key(ROUTER)).encrypt(nonce, plain.encode(), bound)

    opened = store._open(ROUTER, bound, base64.b64encode(payload).decode(), base64.b64encode(nonce).decode())

    assert opened == (OPERATIONS, ())


def test_a_stored_row_is_read_back_with_its_groups(monkeypatch):
    sealed = store.seal_change(device_key=ROUTER, seq=3, train="rolling", operations=OPERATIONS, author=ALICE,
                               feature="system", groups=["SYSTEM"])
    change = sealed.change
    row = {
        "id": change.id, "seq": 3, "deviceKey": ROUTER, "instanceId": None, "authorId": "u-alice", "authorName": "Alice",
        "authorOrgId": "org-1", "feature": "system", "train": "rolling", "payload": sealed.payload, "nonce": sealed.nonce,
        "createdAt": change.created_at.replace(tzinfo=None),
    }

    assert store._from_row(row) == change and store._from_row(row).groups == ("SYSTEM",)

    # A row that does not open (relabelled to another author) has neither operations nor groups.
    unread = store._from_row({**row, "authorId": "u-bob"})
    assert (unread.operations, unread.groups) == (None, ())
