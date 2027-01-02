"""Every member removal and SSO grant delete revokes the user's open streams (#2665)."""

import asyncio
from types import SimpleNamespace

import pytest

import revocation_bus
from routers.internal.sso_reconcile import _reconcile_grants
from routers.organizations import organizations


class _Conn:
    def __init__(self, existing=()):
        self.existing = list(existing)
        self.queries = []

    async def fetch(self, query, *args):
        if "FROM user_instance_roles" in query:
            return self.existing
        return []

    async def fetchval(self, query, *args):
        return 1

    async def execute(self, query, *args):
        self.queries.append(query)


@pytest.fixture
def emitted(monkeypatch):
    calls = []

    async def emit(conn, kind, ident):
        calls.append((kind, ident))

    monkeypatch.setattr(revocation_bus, "emit", emit)
    return calls


def test_removing_a_member_revokes_their_streams(monkeypatch, emitted):
    async def allow(request):
        return None

    async def keeps_an_owner(*args, **kwargs):
        return False

    monkeypatch.setattr(organizations, "require_super_admin", allow)
    monkeypatch.setattr(organizations, "_would_orphan_owner", keeps_an_owner)
    asyncio.run(organizations.remove_member("org", "u_gone", SimpleNamespace(), _Conn()))
    assert emitted == [("user", "u_gone")]


def test_deleting_sso_grants_revokes_the_users_streams(emitted):
    conn = _Conn(existing=[{"id": "g1", "instanceId": "i_old"}, {"id": "g2", "instanceId": "i_old2"}])
    asyncio.run(_reconcile_grants(conn, "u_sso", [], []))
    assert emitted == [("user", "u_sso")]


def test_reconcile_that_deletes_nothing_emits_nothing(emitted):
    asyncio.run(_reconcile_grants(_Conn(), "u_sso", [], []))
    assert emitted == []
