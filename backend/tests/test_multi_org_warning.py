"""A second organization with ORG_ENFORCEMENT off is not an isolation boundary.

Creating one stays allowed (orgs can be staged before the enforcement flip)
but the API and startup log say so.
"""

import asyncio
import logging
from contextlib import asynccontextmanager
from datetime import datetime
from types import SimpleNamespace

import pytest

import org_scope


@pytest.mark.parametrize(
    "enforced,count,warns",
    [(False, 1, False), (False, 2, True), (True, 2, False), (True, 1, False)],
)
def test_multi_org_warning(monkeypatch, enforced, count, warns):
    monkeypatch.setattr(org_scope, "ORG_ENFORCEMENT", enforced)
    assert (org_scope.multi_org_warning(count) is not None) is warns


class _Conn:
    def __init__(self, org_count):
        self.org_count = org_count
        self.counted = 0
        self.context = None

    async def fetchval(self, sql, *args):
        if "COUNT(*)" in sql:
            self.counted += 1
            return self.org_count
        return None  # org id is free

    async def fetchrow(self, sql, *args):
        now = datetime(2026, 1, 1)
        return {"id": args[0], "name": args[1], "description": args[2],
                "member_count": 0, "createdAt": now, "updatedAt": now}

    async def execute(self, sql, *args):
        if "app.is_system_admin" in sql:
            self.context = args

    @asynccontextmanager
    async def transaction(self):
        yield


class _Pool:
    def __init__(self, conn):
        self.conn = conn

    @asynccontextmanager
    async def acquire(self):
        yield self.conn


def _create(monkeypatch, enforced, count):
    from routers.organizations import organizations as orgs

    async def allow(_request):
        return None

    monkeypatch.setattr(orgs, "require_super_admin", allow)
    monkeypatch.setattr(org_scope, "ORG_ENFORCEMENT", enforced)
    conn = _Conn(count)
    body = orgs.OrgCreateInput(name="Second")
    request = SimpleNamespace(state=SimpleNamespace())
    return asyncio.run(orgs.create_organization(body, request, conn)), conn


def test_create_organization_reports_missing_enforcement(monkeypatch, caplog):
    with caplog.at_level(logging.WARNING, logger="routers.organizations.organizations"):
        out, _conn = _create(monkeypatch, False, 2)
    assert out["organization"]["name"] == "Second"
    assert out["warning"] == {"code": "org_enforcement_off", "organizationCount": 2}
    assert [r.getMessage() for r in caplog.records] == [org_scope.multi_org_warning(2)]


def test_create_first_organization_has_no_warning(monkeypatch, caplog):
    with caplog.at_level(logging.WARNING, logger="routers.organizations.organizations"):
        out, _conn = _create(monkeypatch, False, 1)
    assert "warning" not in out
    assert caplog.records == []


def test_create_organization_with_enforcement_does_not_count(monkeypatch):
    out, conn = _create(monkeypatch, True, 2)
    assert "warning" not in out
    assert conn.counted == 0


def test_startup_warning_counts_as_system_admin(monkeypatch):
    monkeypatch.setattr(org_scope, "ORG_ENFORCEMENT", False)
    conn = _Conn(3)
    warning = asyncio.run(org_scope.startup_multi_org_warning(_Pool(conn)))
    assert warning == org_scope.multi_org_warning(3)
    # RLS hides every organization from a connection without the bypass.
    assert conn.context == ("", "true")


@pytest.mark.parametrize("enforced,count", [(False, 1), (True, 3)])
def test_startup_warning_is_silent(monkeypatch, enforced, count):
    monkeypatch.setattr(org_scope, "ORG_ENFORCEMENT", enforced)
    conn = _Conn(count)
    assert asyncio.run(org_scope.startup_multi_org_warning(_Pool(conn))) is None
    assert conn.counted == (0 if enforced else 1)
