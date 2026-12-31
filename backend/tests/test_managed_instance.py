"""The instance a site ADMIN manages by id, and the one writer of its SSH key columns (#2195, #2194)."""

import asyncio
import contextlib
from types import SimpleNamespace
from typing import Any, List, Optional, Tuple, cast

import pytest
from fastapi import HTTPException, Request

import managed_instance
from middleware.session import SERVICE_SELECT, service_instance
from routers.monitoring import monitoring
from ssh_key_manager import Keypair
from tests import instance_rows

INSTANCE = "inst-1"
LOCK = "SELECT 1 FROM instances WHERE id = $1 FOR UPDATE"
KEYPAIR = Keypair(public_key="ssh-ed25519 AAAAbody", encrypted_private_key="enc", nonce="nonce")


class Database:
    """The users' roles and one instance row under the database's column names."""

    def __init__(self) -> None:
        self.roles = {"u-admin": "ADMIN", "u-user": "USER"}
        self.row: Optional[dict] = {
            "id": INSTANCE, "name": "edge", "siteId": "site-1", "orgId": "org-1", "isActive": True,
            "host": "10.0.0.1", "port": 443, "apiKey": "k", "protocol": "https", "verifySsl": False,
            "vyosVersion": "1.5", "commitConfirmEnabled": None, "commitConfirmMinutes": None, "timeout": None,
            "sshPort": 22, "sshUsername": "vymanager", "sshPublicKey": None, "sshEncryptedPrivKey": None,
            "sshKeyNonce": None, "sshKeyConfigured": False,
        }
        self.queries: List[Tuple[str, tuple]] = []
        self.pins_forgotten: List[tuple] = []

    async def fetchval(self, query: str, *args: Any) -> Any:
        self.queries.append((" ".join(query.split()), args))
        if "FROM users" in query:
            return self.roles.get(args[0])
        if query == LOCK:
            return self.row and 1
        return instance_rows.update(self.row, query, args)

    async def fetchrow(self, query: str, *args: Any) -> Any:
        self.queries.append((" ".join(query.split()), args))
        if self.row is None or args[0] != self.row["id"]:
            return None
        return instance_rows.select(self.row, query)

    async def execute(self, query: str, *args: Any) -> str:
        assert "ssh_host_keys" in query
        self.pins_forgotten.append(args)
        return "DELETE 1"


@pytest.fixture
def database(monkeypatch) -> Database:
    made = Database()

    @contextlib.asynccontextmanager
    async def scoped(request):
        yield made

    async def same_org(request, conn, org_id):
        assert org_id == "org-1"

    monkeypatch.setattr(monitoring, "request_scoped_conn", scoped)
    monkeypatch.setattr(managed_instance, "assert_row_in_acting_org", same_org)
    monkeypatch.setenv("SSH_ENCRYPTION_KEY", "11" * 32)
    return made


def request(user: Optional[str] = "u-admin", method: Optional[str] = None, **state: Any) -> Request:
    """A request of this user; ``method`` None: one with no method, as a route's own test calls it."""
    made = SimpleNamespace(state=SimpleNamespace(user=user and {"id": user}, **state))
    if method is not None:
        made.method = method
    return cast(Request, made)


def look_up(db: Database, req: Request, lock: bool = False) -> Any:
    return asyncio.run(managed_instance.managed_instance(req, db, INSTANCE, lock=lock))


# ---------------------------------------------------------------------------
# managed_instance
# ---------------------------------------------------------------------------


def test_an_admin_gets_the_instance_with_its_service_and_key_columns(database):
    found = look_up(database, request())

    assert (found["instance_id"], found["site_id"], found["org_id"], found["host"]) == (INSTANCE, "site-1", "org-1", "10.0.0.1")
    assert (found["sshPort"], found["sshUsername"], found["sshKeyConfigured"]) == (22, "vymanager", False)
    query = database.queries[-1][0]
    assert query.startswith(" ".join(f"SELECT {SERVICE_SELECT}, {managed_instance.KEY_COLUMNS}".split()))
    assert LOCK not in [query for query, _ in database.queries]


def test_a_locked_lookup_holds_the_row_before_it_reads_it(database):
    look_up(database, request(), lock=True)

    assert database.queries[-2] == (LOCK, (INSTANCE,))
    assert database.queries[-1][0].endswith(" WHERE i.id = $1")


@pytest.mark.parametrize("req, status", [
    (request(user=None), 401),
    (request(user="u-user"), 403),
    (request(user="u-nobody"), 403),
])
def test_only_a_site_admin_gets_it(database, req, status):
    with pytest.raises(HTTPException) as refused:
        look_up(database, req)
    assert refused.value.status_code == status


@pytest.mark.parametrize("row", [None, {"orgId": None}])
def test_an_instance_that_is_gone_or_has_no_organization_is_not_found(database, row):
    if row is None:
        database.row = None
    else:
        database.row.update(row)
    with pytest.raises(HTTPException) as refused:
        look_up(database, request())
    assert (refused.value.status_code, refused.value.detail) == (404, "Instance not found")


def test_another_organizations_instance_is_refused(database, monkeypatch):
    async def other_org(request, conn, org_id):
        raise HTTPException(status_code=404, detail="Instance not found")

    monkeypatch.setattr(managed_instance, "assert_row_in_acting_org", other_org)
    with pytest.raises(HTTPException) as refused:
        look_up(database, request())
    assert refused.value.status_code == 404


@pytest.mark.parametrize("scope, reached", [
    ({"api_token_allowed_instance_ids": ["inst-other"]}, False),
    ({"api_token_allowed_site_ids": ["site-other"]}, False),
    ({"api_token_allowed_instance_ids": ["inst-other", INSTANCE]}, True),
    ({"api_token_allowed_site_ids": ["site-1"]}, True),
    ({"api_token_allowed_instance_ids": [], "api_token_allowed_site_ids": []}, True),
])
def test_a_scoped_token_reaches_only_its_instances(database, scope, reached):
    if reached:
        assert look_up(database, request(**scope))["instance_id"] == INSTANCE
        return
    with pytest.raises(HTTPException) as refused:
        look_up(database, request(**scope))
    assert (refused.value.status_code, refused.value.detail) == (404, "Instance not found")


def test_a_service_is_built_with_the_defaults_the_session_applies(database):
    instance = service_instance(look_up(database, request()), 7)

    assert instance["id"] == INSTANCE and instance["api_key"].value == "k"
    assert (instance["commit_confirm_enabled"], instance["commit_confirm_minutes"], instance["timeout"]) == (False, 5, 10)
    assert instance["row_read"] == 7 and "k" not in repr(instance["api_key"])


# ---------------------------------------------------------------------------
# write_ssh_key
# ---------------------------------------------------------------------------


def write(db: Database, **kwargs: Any) -> Tuple[bool, str, tuple]:
    written = asyncio.run(managed_instance.write_ssh_key(db, INSTANCE, **kwargs))
    query, args = db.queries[-1]
    return written, query, args


def test_a_keypair_is_stored_and_the_rest_left_as_it_is(database):
    written, query, args = write(database, keypair=KEYPAIR, configured=False)

    assert written is True
    assert query == (
        'UPDATE instances SET "sshPublicKey" = $2, "sshEncryptedPrivKey" = $3, "sshKeyNonce" = $4, '
        '"sshKeyConfigured" = $5, "updatedAt" = NOW() WHERE id = $1 RETURNING id'
    )
    assert args == (INSTANCE, "ssh-ed25519 AAAAbody", "enc", "nonce", False)
    assert database.row["sshUsername"] == "vymanager"


def test_a_cleared_key_clears_all_three_columns(database):
    database.row.update(sshPublicKey="p", sshEncryptedPrivKey="e", sshKeyNonce="n", sshKeyConfigured=True)

    written, query, args = write(database, keypair=None, configured=False, username=None)

    assert written is True and args == (INSTANCE, None, None, None, False, None)
    assert '"sshUsername" = $6' in query
    assert [database.row[c] for c in ("sshPublicKey", "sshEncryptedPrivKey", "sshKeyNonce", "sshKeyConfigured", "sshUsername")] == [
        None, None, None, False, None,
    ]


def test_only_the_configured_flag_is_written(database):
    written, query, args = write(database, configured=True)

    assert written is True
    assert query == 'UPDATE instances SET "sshKeyConfigured" = $2, "updatedAt" = NOW() WHERE id = $1 RETURNING id'
    assert args == (INSTANCE, True)


def test_a_write_held_to_the_row_as_read_misses_a_row_edited_meanwhile(database):
    as_read = SimpleNamespace(host="10.0.0.1", ssh_port=22, public_key=None, ssh_username="vymanager")

    written, query, args = write(database, configured=True, username="vymanager", as_read=as_read)
    assert written is True
    assert query.endswith(
        ' WHERE id = $1 AND host = $4 AND "sshPort" = $5 AND "sshPublicKey" IS NOT DISTINCT FROM $6'
        " AND COALESCE(\"sshUsername\", '') = $7 RETURNING id"
    )
    assert args == (INSTANCE, True, "vymanager", "10.0.0.1", 22, None, "vymanager")

    database.row["host"] = "10.0.0.2"
    assert write(database, configured=False, as_read=as_read)[0] is False
    assert database.row["sshKeyConfigured"] is True


def test_a_write_to_a_row_that_is_gone_says_so(database):
    database.row = None
    assert write(database, configured=True)[0] is False


def test_a_keypair_that_is_not_a_keypair_is_refused(database):
    with pytest.raises(TypeError):
        asyncio.run(managed_instance.write_ssh_key(database, INSTANCE, keypair=cast(Any, {"public_key": "p"}), configured=False))
    assert database.queries == []


KEY_COLUMNS = ('"sshPublicKey" =', '"sshEncryptedPrivKey" =', '"sshKeyNonce" =', '"sshKeyConfigured" =')


@pytest.mark.parametrize("name, columns", [
    ("router_access.py", KEY_COLUMNS + ('"sshUsername" =',)),
    ("appliance_access.py", KEY_COLUMNS + ('"sshUsername" =',)),
    ("routers/monitoring/monitoring.py", KEY_COLUMNS + ('"sshUsername" =',)),
    ("routers/session/session.py", KEY_COLUMNS + ('"sshUsername" =',)),
    ("routers/session/router_access.py", KEY_COLUMNS + ('"sshUsername" =',)),
])
def test_the_key_columns_are_set_only_by_managed_instance(name, columns):
    """None of these modules sets the SSH key columns itself: write_ssh_key or ssh_key_assignments does."""
    from pathlib import Path

    source = (Path(__file__).resolve().parent.parent / name).read_text()
    for column in columns:
        assert column not in source, (name, column)


# ---------------------------------------------------------------------------
# The monitoring SSH key routes
# ---------------------------------------------------------------------------

ROUTES = [
    ("generate_ssh_key", ()),
    ("get_ssh_key_status", ()),
    ("mark_ssh_key_configured", (monitoring.MarkConfiguredRequest(configured=True),)),
    ("delete_ssh_key", ()),
    ("reset_ssh_host_key", ()),
]
# The method each write route is served under.
METHODS = {
    "generate_ssh_key": "POST", "mark_ssh_key_configured": "POST", "delete_ssh_key": "DELETE",
    "reset_ssh_host_key": "POST",
}
WRITES = [route for route in ROUTES if route[0] != "get_ssh_key_status"]


def route(name: str, req: Request, *body: Any) -> Any:
    return asyncio.run(getattr(monitoring, name)(INSTANCE, req, *body))


@pytest.mark.parametrize("name, body", ROUTES, ids=[name for name, _ in ROUTES])
@pytest.mark.parametrize("scope", [{"api_token_allowed_instance_ids": ["inst-other"]}, {"api_token_allowed_site_ids": ["site-other"]}])
def test_a_token_scoped_elsewhere_reaches_no_ssh_key_route(database, name, body, scope):
    before = dict(database.row)
    with pytest.raises(HTTPException) as refused:
        route(name, request(**scope), *body)
    assert (refused.value.status_code, refused.value.detail) == (404, "Instance not found")
    assert database.row == before and database.pins_forgotten == []


@pytest.mark.parametrize("name, body", WRITES, ids=[name for name, _ in WRITES])
def test_a_read_only_token_changes_no_ssh_key(database, name, body):
    before = dict(database.row)
    with pytest.raises(HTTPException) as refused:
        route(name, request(api_token_scopes=["read"], method=METHODS[name]), *body)
    assert refused.value.status_code == 403 and "read-only" in refused.value.detail
    assert database.row == before and database.pins_forgotten == [] and database.queries == []


@pytest.mark.parametrize("name, body", ROUTES, ids=[name for name, _ in ROUTES])
def test_a_user_who_is_not_site_admin_reaches_no_ssh_key_route(database, name, body):
    before = dict(database.row)
    with pytest.raises(HTTPException) as refused:
        route(name, request(user="u-user"), *body)
    assert refused.value.status_code == 403
    assert database.row == before and database.pins_forgotten == []


def test_the_write_methods_are_the_routes_own():
    served = {
        route.endpoint.__name__: method
        for route in monitoring.router.routes for method in getattr(route, "methods", ())
    }
    assert {name: served[name] for name in METHODS} == METHODS


def test_a_read_only_token_reads_the_ssh_key_status(database):
    assert route("get_ssh_key_status", request(api_token_scopes=["read"], method="GET")).has_key is False


@pytest.mark.parametrize("name", ["generate_ssh_key", "delete_ssh_key"])
def test_a_row_gone_before_the_key_write_is_not_found(database, monkeypatch, name):
    async def gone(*args, **kwargs):
        return False

    monkeypatch.setattr(monitoring, "write_ssh_key", gone)
    with pytest.raises(HTTPException) as refused:
        route(name, request())
    assert (refused.value.status_code, refused.value.detail) == (404, "Instance not found")


@pytest.mark.parametrize("name, body", WRITES, ids=[name for name, _ in WRITES])
def test_the_ssh_key_writes_hold_the_row(database, name, body):
    database.row["sshPublicKey"] = "ssh-ed25519 AAAAbody"
    route(name, request(), *body)
    assert LOCK in [query for query, _ in database.queries]


def test_a_generated_key_is_stored_and_the_ssh_user_kept(database, monkeypatch):
    monkeypatch.setattr(monitoring, "generate_keypair", lambda instance_id: {
        "public_key": "ssh-ed25519 AAAAnew", "encrypted_private_key": "e2", "nonce": "n2",
    })
    database.row["sshKeyConfigured"] = True

    answer = route("generate_ssh_key", request())

    assert (answer.success, answer.public_key) == (True, "ssh-ed25519 AAAAnew")
    assert [database.row[c] for c in ("sshPublicKey", "sshEncryptedPrivKey", "sshKeyNonce", "sshKeyConfigured", "sshUsername")] == [
        "ssh-ed25519 AAAAnew", "e2", "n2", False, "vymanager",
    ]


def test_the_status_is_read_from_the_row(database):
    database.row.update(sshPublicKey="ssh-ed25519 AAAAbody", sshKeyConfigured=True, sshPort=2222)

    answer = route("get_ssh_key_status", request())

    assert answer.model_dump() == {
        "has_key": True, "public_key": "ssh-ed25519 AAAAbody", "configured": True, "ssh_port": 2222,
        "ssh_username": "vymanager",
    }


def test_marking_a_key_configured_needs_a_key(database):
    with pytest.raises(HTTPException) as refused:
        route("mark_ssh_key_configured", request(), monitoring.MarkConfiguredRequest(configured=True))
    assert refused.value.status_code == 400
    assert database.row["sshKeyConfigured"] is False

    database.row["sshPublicKey"] = "ssh-ed25519 AAAAbody"
    assert route("mark_ssh_key_configured", request(), monitoring.MarkConfiguredRequest(configured=True)).success is True
    assert database.row["sshKeyConfigured"] is True


def test_a_deleted_key_clears_the_key_and_keeps_the_ssh_user(database):
    database.row.update(sshPublicKey="p", sshEncryptedPrivKey="e", sshKeyNonce="n", sshKeyConfigured=True)

    assert route("delete_ssh_key", request()).success is True

    assert [database.row[c] for c in ("sshPublicKey", "sshEncryptedPrivKey", "sshKeyNonce", "sshKeyConfigured", "sshUsername")] == [
        None, None, None, False, "vymanager",
    ]


def test_the_host_key_reset_forgets_the_instances_pins(database):
    assert route("reset_ssh_host_key", request()).success is True
    assert database.pins_forgotten == [(INSTANCE,)]


# ---------------------------------------------------------------------------
# require_super_admin: the role check managed_instance shares (#2179)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("method", ["POST", "PUT", "PATCH", "DELETE", None])
def test_a_read_only_token_is_refused_by_an_admin_route_that_writes(database, method):
    import fastapi_permissions

    req = request(api_token_scopes=["read"], method=method)
    with pytest.raises(HTTPException) as refused:
        asyncio.run(fastapi_permissions.require_super_admin(req, database))
    assert refused.value.status_code == 403 and "read-only" in refused.value.detail
    assert database.queries == []


@pytest.mark.parametrize("method", ["GET", "HEAD", "OPTIONS"])
def test_a_read_only_token_may_read_an_admin_route(database, method):
    import fastapi_permissions

    asyncio.run(fastapi_permissions.require_super_admin(request(api_token_scopes=["read"], method=method), database))
    assert [args for _, args in database.queries] == [("u-admin",)]


def test_the_role_is_read_on_the_scoped_connection_without_one(database, monkeypatch):
    import fastapi_permissions

    monkeypatch.setattr(fastapi_permissions, "request_scoped_conn", monitoring.request_scoped_conn)
    asyncio.run(fastapi_permissions.require_super_admin(request(method="POST")))
    with pytest.raises(HTTPException) as refused:
        asyncio.run(fastapi_permissions.require_super_admin(request(user="u-user", method="POST")))
    assert refused.value.status_code == 403
