"""Unit tests for GET /user-management/my-permissions instance resolution."""

import asyncio
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from rbac_permissions import FeatureGroup, PermissionLevel
from routers import user_management


class _FailIfQueriedConn:
    """Connection stub that fails if active_sessions is queried directly."""

    async def fetchrow(self, query, *args):
        raise AssertionError(f"Unexpected DB query: {query}")

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False


def _make_request(*, user=None, instance=..., org=None):
    state = SimpleNamespace(user=user, org=org)
    if instance is not ...:
        state.instance = instance
    return SimpleNamespace(state=state)


def test_my_permissions_uses_request_state_instance(monkeypatch):
    seen = {}

    async def fake_get_user_permissions(conn, user_id, instance_id, org_id=None):
        seen["user_id"] = user_id
        seen["instance_id"] = instance_id
        seen["org_id"] = org_id
        return {
            FeatureGroup.FIREWALL: PermissionLevel.READ,
            FeatureGroup.NAT: PermissionLevel.WRITE,
        }

    monkeypatch.setattr("fastapi_permissions.get_user_permissions", fake_get_user_permissions)
    monkeypatch.setattr(user_management, "request_scoped_conn", lambda request: _FailIfQueriedConn())

    request = _make_request(
        user={"id": "user-1"},
        instance={"id": "inst-token-header"},
        org={"id": "org-b", "name": "Org B"},
    )
    response = asyncio.run(user_management.get_my_permissions(request))

    assert response.has_active_session is True
    assert response.instance_id == "inst-token-header"
    assert response.permissions == {"FIREWALL": "READ", "NAT": "WRITE"}
    assert seen == {
        "user_id": "user-1",
        "instance_id": "inst-token-header",
        "org_id": "org-b",
    }


@pytest.mark.parametrize("instance", [None, ...])
def test_my_permissions_without_active_instance_returns_empty(monkeypatch, instance):
    async def fail_get_user_permissions(*args, **kwargs):
        raise AssertionError("get_user_permissions should not be called without an instance")

    monkeypatch.setattr("fastapi_permissions.get_user_permissions", fail_get_user_permissions)

    request = _make_request(user={"id": "user-1"}, instance=instance)
    response = asyncio.run(user_management.get_my_permissions(request))

    assert response.has_active_session is False
    assert response.instance_id is None
    assert response.permissions == {}


def test_my_permissions_requires_authentication():
    request = _make_request(user=None, instance={"id": "inst-1"})
    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(user_management.get_my_permissions(request))
    assert exc_info.value.status_code == 401
