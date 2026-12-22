"""Site and instance writes refuse a read-only API token and malformed values.

A read-only token of an ADMIN user passed the role check of every write handler in the session
router: it could rename or delete a site, or point an instance's host at another server, which
then receives the router's stored API key. The handlers now refuse it before any query.
"""

import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace
from typing import Any, cast

import pytest
from fastapi import HTTPException, Request
from fastapi.routing import APIRoute
from pydantic import ValidationError

from routers.session import session as session_router

NOW = datetime(2026, 1, 1, tzinfo=timezone.utc)

INSTANCE_FIELDS = {
    "site_id": "site-1",
    "name": "edge",
    "host": "192.0.2.1",
    "api_key": "k",
    "vyos_version": "1.5",
}


class _NoQueries:
    """A connection no handler may reach: any query fails the test."""

    def __getattr__(self, name):
        raise AssertionError(f"the handler ran conn.{name} for a read-only token")


def _request(scopes=None) -> Request:
    state = SimpleNamespace(user={"id": "user-1"})
    if scopes is not None:
        state.api_token_scopes = scopes
    return cast(Request, SimpleNamespace(state=state, headers={}, cookies={}))


def _writes(request: Request, conn: Any) -> dict:
    """Every route of the router that changes sites, instances, sessions or policy, or exports their secrets, ready to await."""
    router = session_router
    return {
        "create_site": lambda: router.create_site(request, router.SiteCreateRequest.model_validate({"name": "HQ"}), conn),
        "update_site": lambda: router.update_site(request, "site-1", router.SiteUpdateRequest.model_validate({"name": "HQ"}), conn),
        "delete_site": lambda: router.delete_site(request, "site-1", conn),
        "create_instance": lambda: router.create_instance(
            request, router.InstanceCreateRequest.model_validate(INSTANCE_FIELDS), conn
        ),
        "update_instance": lambda: router.update_instance(
            request, "inst-1", router.InstanceUpdateRequest.model_validate({"host": "198.51.100.9", "protocol": "http"}), conn
        ),
        "delete_instance": lambda: router.delete_instance(request, "inst-1", conn),
        "reset_api_certificate": lambda: router.reset_api_certificate(request, "inst-1", conn),
        "revoke_auth_session": lambda: router.revoke_auth_session(
            request, router.RevokeSessionRequest(session_token="t"), conn
        ),
        "create_backup": lambda: router.create_backup(
            request, router.BackupRequest.model_validate({"passphrase": "a long passphrase"}), conn
        ),
        "restore_backup": lambda: router.restore_backup(
            request, file=cast(Any, None), passphrase="p", mode="replace", confirm="replace", conn=conn
        ),
        "set_two_factor_policy": lambda: router.set_two_factor_policy(
            router.TwoFactorPolicyUpdate(require_two_factor=True), request, conn
        ),
    }


WRITES = sorted(_writes(_request(), None))


@pytest.mark.parametrize("handler", WRITES)
def test_a_read_only_token_is_refused_before_any_query(handler):
    call = _writes(_request(scopes=["read"]), _NoQueries())[handler]
    with pytest.raises(HTTPException) as refused:
        asyncio.run(call())
    assert refused.value.status_code == 403
    assert "read-only" in refused.value.detail


@pytest.mark.parametrize("scopes", [None, [], ["write"]])
@pytest.mark.parametrize("handler", ["update_site", "update_instance", "delete_instance"])
def test_a_session_or_a_write_token_reaches_the_role_check(handler, scopes):
    """Not refused as read-only: the handler goes on to its first query (the role lookup)."""

    class _Reached(Exception):
        pass

    class _Conn:
        async def fetchval(self, query, *args):
            raise _Reached(query)

    call = _writes(_request(scopes=scopes), _Conn())[handler]
    with pytest.raises(HTTPException) as failed:
        asyncio.run(call())
    # The stub's error is the handler's generic 500, not the read-only 403.
    assert failed.value.status_code == 500


def test_the_write_list_covers_every_site_and_instance_write_route():
    """A new POST/PUT/PATCH/DELETE under /sites or /instances must join the list above."""
    routed = {
        route.endpoint.__name__
        for route in session_router.router.routes
        if isinstance(route, APIRoute)
        and {"POST", "PUT", "PATCH", "DELETE"} & (route.methods or set())
        and ("/sites" in route.path or "/instances" in route.path)
    }
    assert routed == {name for name in WRITES if name.endswith(("_site", "_instance", "_api_certificate"))}


@pytest.mark.parametrize(
    "fields",
    [{"site_id": ""}, {"host": ""}, {"api_key": ""}, {"vyos_version": ""}, {"protocol": "ftp"}, {"protocol": ""}, {"name": ""}],
)
def test_an_instance_update_refuses_an_empty_or_unknown_value(fields):
    with pytest.raises(ValidationError):
        session_router.InstanceUpdateRequest.model_validate(fields)


@pytest.mark.parametrize(
    "fields",
    [{"site_id": ""}, {"host": ""}, {"api_key": ""}, {"vyos_version": ""}, {"protocol": "ftp"}, {"name": ""}],
)
def test_an_instance_create_refuses_an_empty_or_unknown_value(fields):
    with pytest.raises(ValidationError):
        session_router.InstanceCreateRequest.model_validate({**INSTANCE_FIELDS, **fields})


@pytest.mark.parametrize("protocol", ["http", "https"])
def test_both_protocols_are_accepted(protocol):
    assert session_router.InstanceUpdateRequest.model_validate({"protocol": protocol}).protocol == protocol
    assert session_router.InstanceCreateRequest.model_validate({**INSTANCE_FIELDS, "protocol": protocol}).protocol == protocol
    assert session_router.InstanceCreateRequest.model_validate(INSTANCE_FIELDS).protocol == "https"


def test_a_move_checks_the_target_site_whenever_a_site_is_sent(monkeypatch):
    """The target-site lookup and the write read the same condition: a sent site is looked up, and a missing one is 404."""

    async def _same_org(request, conn, org_id):
        return None

    monkeypatch.setattr(session_router, "assert_row_in_acting_org", _same_org)

    class _Conn:
        def __init__(self):
            self.site_lookups: list[str] = []
            self.updates: list[str] = []

        async def fetchval(self, query, *args):
            if "FROM sites" in query:
                self.site_lookups.append(args[0])
                return None
            return "ADMIN"

        async def fetchrow(self, query, *args):
            if query.lstrip().startswith("UPDATE"):
                self.updates.append(query)
            return {
                "host": "192.0.2.1", "port": 443, "protocol": "https", "verifySsl": False, "sshPort": 22,
                "vyosVersion": "1.5", "timeout": 10, "commitConfirmEnabled": False,
                "commitConfirmMinutes": 5, "org_id": "org-1",
            }

    conn = _Conn()
    body = session_router.InstanceUpdateRequest.model_validate({"site_id": "site-gone"})
    with pytest.raises(HTTPException) as missing:
        asyncio.run(session_router.update_instance(_request(), "inst-1", body, cast(Any, conn)))
    assert missing.value.status_code == 404
    assert missing.value.detail == "Target site not found"
    assert conn.site_lookups == ["site-gone"]
    assert conn.updates == []


def test_updating_a_site_deleted_meanwhile_is_not_found(monkeypatch):
    async def _same_org(request, conn, org_id):
        return None

    monkeypatch.setattr(session_router, "assert_row_in_acting_org", _same_org)

    class _Conn:
        async def fetchval(self, query, *args):
            return "org-1" if '"orgId"' in query else "ADMIN"

        async def fetchrow(self, query, *args):
            return None  # the row went away between the lookup and the UPDATE

    for body in (session_router.SiteUpdateRequest.model_validate({"name": "HQ"}), session_router.SiteUpdateRequest.model_validate({})):
        with pytest.raises(HTTPException) as missing:
            asyncio.run(session_router.update_site(_request(), "site-1", body, cast(Any, _Conn())))
        assert missing.value.status_code == 404
        assert missing.value.detail == "Site not found"


@pytest.mark.parametrize("site_count", [0, 3])
@pytest.mark.parametrize("role", ["USER", None])
def test_only_an_admin_creates_a_site_even_when_none_exists(role, site_count):
    """No first-site exception (#2144): onboarding's first user is ADMIN before it creates the site."""

    class _Conn:
        def __init__(self):
            self.inserts: list[str] = []

        async def fetchval(self, query, *args):
            return site_count if "COUNT" in query else role

        async def fetchrow(self, query, *args):
            self.inserts.append(query)
            return None

    conn = _Conn()
    body = session_router.SiteCreateRequest.model_validate({"name": "HQ"})
    with pytest.raises(HTTPException) as refused:
        asyncio.run(session_router.create_site(_request(), body, cast(Any, conn)))
    assert refused.value.status_code == 403
    assert refused.value.detail == "Only site ADMIN users can create sites"
    assert conn.inserts == []


def test_an_admin_creates_the_first_site():
    class _Conn:
        def __init__(self):
            self.inserts: list[tuple] = []

        async def fetchval(self, query, *args):
            return 0 if "COUNT" in query else "ADMIN"

        async def fetchrow(self, query, *args):
            self.inserts.append(args)
            return {"id": args[0], "name": "HQ", "description": None, "createdAt": NOW, "updatedAt": NOW}

    conn = _Conn()
    body = session_router.SiteCreateRequest.model_validate({"name": "HQ"})
    site = asyncio.run(session_router.create_site(_request(), body, cast(Any, conn)))
    assert site.name == "HQ"
    assert len(conn.inserts) == 1
