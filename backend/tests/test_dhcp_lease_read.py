"""The lease read commands come from the DHCP server mapper on both versions."""

import asyncio
from types import SimpleNamespace
from typing import cast

import pytest

from routers.dhcp_server import dhcp_server as router
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.dhcp_server import DHCPServerMapper


def _mapper(version: str) -> DHCPServerMapper:
    return cast(DHCPServerMapper, CommandMapperRegistry.get_mapper("dhcp_server", version))


@pytest.mark.parametrize("version", ["1.4", "1.5-rolling-202511110000"])
def test_lease_query_asks_each_origin(version):
    query = _mapper(version).lease_list_query()
    assert query == (
        "query ($key: String) {"
        "  local: ShowServerLeasesDhcp(data: {key: $key, family: inet, state: all, origin: local}) { success data { result } }"
        "  remote: ShowServerLeasesDhcp(data: {key: $key, family: inet, state: all, origin: remote}) { success data { result } }"
        "}"
    )


def test_rest_fallback_shows_the_mapper_path():
    seen = {}

    def show(path):
        seen["path"] = path
        return SimpleNamespace(status=200, result="", error=None)

    service = SimpleNamespace(device=SimpleNamespace(show=show))
    assert router._fetch_leases_rest(service, _mapper("1.5")) == []
    assert seen["path"] == ["dhcp", "server", "leases"]


def test_graphql_rows_dedupe_across_origins(monkeypatch):
    row = {"ip": "192.0.2.10", "mac": "aa:bb:cc:dd:ee:ff", "state": "active"}
    body = {"data": {alias: {"success": True, "data": {"result": [row]}} for alias in ("local", "remote")}}
    sent = {}

    class Client:
        def __init__(self, **_):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return False

        async def post(self, url, json, auth):
            sent["query"] = json["query"]
            return SimpleNamespace(status_code=200, json=lambda: body)

    monkeypatch.setattr(router.httpx, "AsyncClient", Client)
    config = SimpleNamespace(apikey="k", protocol="https", hostname="h", port=443, verify=False)
    mapper = _mapper("1.4")
    leases = asyncio.run(router._fetch_leases_graphql(SimpleNamespace(config=config), mapper))
    assert [lease.ip_address for lease in leases] == ["192.0.2.10"]
    assert sent["query"] == mapper.lease_list_query()


class _GraphqlClient:
    """httpx.AsyncClient stand-in answering every post with one GraphQL body."""

    body: dict = {}

    def __init__(self, **_):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_):
        return False

    async def post(self, url, json, auth):
        return SimpleNamespace(status_code=200, json=lambda: self.body)


def _graphql_service():
    config = SimpleNamespace(apikey="k", protocol="https", hostname="h", port=443, verify=False)
    return SimpleNamespace(config=config, get_version=lambda: "1.5")


def test_graphql_refused_origin_raises_for_the_rest_fallback(monkeypatch):
    """Both labs refuse the op with UnconfiguredSubsystem when no server is configured;
    a refusal must not read as no leases, so the caller falls back to REST."""
    refused = {"success": False, "errors": ["op_mode_error"], "data": None}
    _GraphqlClient.body = {"data": {"local": {"success": True, "data": {"result": []}}, "remote": refused}}
    monkeypatch.setattr(router.httpx, "AsyncClient", _GraphqlClient)
    with pytest.raises(RuntimeError):
        asyncio.run(router._fetch_leases_graphql(_graphql_service(), _mapper("1.5")))


@pytest.mark.parametrize("body, error", [
    ({"errors": [{"message": "bad"}]}, None),
    ({"data": {"ClearDhcpServerLeaseDhcp": {"success": False, "errors": []}}}, None),
    ({"data": {"ClearDhcpServerLeaseDhcp": {"success": False, "errors": ["Lease not found"]}}}, "Lease not found"),
])
def test_clear_refusal_without_device_text_has_no_error(monkeypatch, body, error):
    """The screen shows its translated fallback when the refusal carries no device text."""
    _GraphqlClient.body = body
    monkeypatch.setattr(router.httpx, "AsyncClient", _GraphqlClient)
    monkeypatch.setattr(router, "get_session_vyos_service", lambda _req: _graphql_service())

    async def allow(*_):
        return None

    monkeypatch.setattr(router, "require_write_permission", allow)
    request = router.DHCPClearLeaseRequest(ip_address="192.0.2.100")
    result = asyncio.run(router.clear_dhcp_lease(SimpleNamespace(), request))
    assert result.success is False
    assert result.error == error
