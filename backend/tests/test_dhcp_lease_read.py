"""The lease read commands come from the DHCP server mapper on both versions."""

import asyncio
from types import SimpleNamespace
from typing import cast

import pytest
from fastapi import HTTPException, Request

from routers.dhcp_server import dhcp_server as router
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.dhcp_server import DHCPServerMapper


def _mapper(version: str) -> DHCPServerMapper:
    return cast(DHCPServerMapper, CommandMapperRegistry.get_mapper("dhcp_server", version))


@pytest.mark.parametrize("version", ["1.4", "1.5-rolling-202511110000"])
def test_lease_query_asks_each_origin(version):
    query = _mapper(version).lease_list_query()
    assert query == (
        "query ($key: String) { "
        "local: ShowServerLeasesDhcp(data: {key: $key, family: inet, state: all, origin: local}) { success errors op_mode_error { name message } data { result } } "
        "remote: ShowServerLeasesDhcp(data: {key: $key, family: inet, state: all, origin: remote}) { success errors op_mode_error { name message } data { result } }"
        " }"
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
    status: int = 200

    def __init__(self, **_):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_):
        return False

    async def post(self, url, json, auth):
        return SimpleNamespace(status_code=self.status, json=lambda: self.body)


def _graphql_service():
    config = SimpleNamespace(apikey="k", protocol="https", hostname="h", port=443, verify=False)
    return SimpleNamespace(config=config, get_version=lambda: "1.5")


UNCONFIGURED = {
    "success": False,
    "errors": ["op_mode_error"],
    "op_mode_error": {"name": "UnconfiguredSubsystem", "message": "DHCP server is not configured"},
    "data": None,
}


def test_graphql_unconfigured_server_reads_empty(monkeypatch):
    """Both labs refuse the read with UnconfiguredSubsystem when no server is configured."""
    _GraphqlClient.body = {"data": {"local": UNCONFIGURED, "remote": UNCONFIGURED}}
    monkeypatch.setattr(router.httpx, "AsyncClient", _GraphqlClient)
    assert asyncio.run(router._fetch_leases_graphql(_graphql_service(), _mapper("1.5"))) == []


def test_graphql_other_refusal_is_502_with_device_text(monkeypatch):
    refused = {
        "success": False,
        "errors": ["op_mode_error"],
        "op_mode_error": {"name": "DataUnavailable", "message": "Cannot fetch DHCP server configuration"},
        "data": None,
    }
    _GraphqlClient.body = {"data": {"local": {"success": True, "data": {"result": []}}, "remote": refused}}
    monkeypatch.setattr(router.httpx, "AsyncClient", _GraphqlClient)
    with pytest.raises(HTTPException) as caught:
        asyncio.run(router._fetch_leases_graphql(_graphql_service(), _mapper("1.5")))
    assert caught.value.status_code == 502
    assert caught.value.detail == "Cannot fetch DHCP server configuration"


def test_graphql_missing_alias_is_502_with_the_fixed_detail(monkeypatch):
    """A reply without one origin is a failed read, never an origin with no leases."""
    _GraphqlClient.body = {"data": {"local": {"success": True, "data": {"result": []}}}}
    monkeypatch.setattr(router.httpx, "AsyncClient", _GraphqlClient)
    with pytest.raises(HTTPException) as caught:
        asyncio.run(router._fetch_leases_graphql(_graphql_service(), _mapper("1.5")))
    assert (caught.value.status_code, caught.value.detail) == (502, "Failed to read DHCP leases")


@pytest.mark.parametrize("body", [{"errors": [{"message": "bad"}]}, None])
def test_graphql_endpoint_failure_falls_back(monkeypatch, body):
    """Only a failure of the endpoint itself (top-level errors, HTTP error) goes to REST."""
    _GraphqlClient.body = body or {}
    _GraphqlClient.status = 200 if body else 500
    monkeypatch.setattr(router.httpx, "AsyncClient", _GraphqlClient)
    try:
        with pytest.raises(router._GraphQLUnavailable):
            asyncio.run(router._fetch_leases_graphql(_graphql_service(), _mapper("1.4")))
    finally:
        _GraphqlClient.status = 200


def _clear(monkeypatch, body, ip="192.0.2.100", version="1.5", leases=None):
    _GraphqlClient.body = body
    monkeypatch.setattr(router.httpx, "AsyncClient", _GraphqlClient)
    service = _graphql_service()
    monkeypatch.setattr(router, "get_session_vyos_service", lambda _req: service)
    mapper = _mapper(version)
    monkeypatch.setattr(router.CommandMapperRegistry, "get_mapper", lambda _feature, _version: mapper)

    async def allow(*_):
        return None

    async def reread(_service, _mapper):
        return leases or []

    monkeypatch.setattr(router, "require_write_permission", allow)
    monkeypatch.setattr(router, "_fetch_leases_graphql", reread)
    request = router.DHCPClearLeaseRequest(ip_address=ip)
    return asyncio.run(router.clear_dhcp_lease(cast(Request, SimpleNamespace()), request))


@pytest.mark.parametrize("node, error", [
    # 1.5 puts the refusal text under op_mode_error with errors null (lab).
    ({"success": False, "errors": None,
      "op_mode_error": {"name": "UnconfiguredSubsystem", "message": "DHCP server is not configured"}},
     "DHCP server is not configured"),
    # 1.4 puts it in errors (lab, no server configured).
    ({"success": False, "errors": ["ValueError('Configuration file not found.')"], "op_mode_error": None},
     "ValueError('Configuration file not found.')"),
    ({"success": False, "errors": [], "op_mode_error": None}, None),
])
def test_clear_refusal_carries_the_device_text(monkeypatch, node, error):
    result = _clear(monkeypatch, {"data": {"ClearDhcpServerLeaseDhcp": node}})
    assert result.success is False
    assert result.error == error


def test_clear_top_level_errors_are_502(monkeypatch):
    """Top-level errors mean the mutation never ran."""
    with pytest.raises(HTTPException) as caught:
        _clear(monkeypatch, {"errors": [{"message": "bad"}]})
    assert caught.value.status_code == 502


class _FailingClient(_GraphqlClient):
    async def post(self, url, json, auth):
        raise router.httpx.ConnectError("refused")


class _HtmlClient(_GraphqlClient):
    async def post(self, url, json, auth):
        def html():
            raise ValueError("not JSON")
        return SimpleNamespace(status_code=200, json=html)


@pytest.mark.parametrize("client_class", [_FailingClient, _HtmlClient])
def test_clear_transport_failure_is_502(monkeypatch, client_class):
    service = _graphql_service()
    monkeypatch.setattr(router, "get_session_vyos_service", lambda _req: service)
    mapper = _mapper("1.5")
    monkeypatch.setattr(router.CommandMapperRegistry, "get_mapper", lambda _feature, _version: mapper)
    monkeypatch.setattr(router.httpx, "AsyncClient", client_class)

    async def allow(*_):
        return None

    monkeypatch.setattr(router, "require_write_permission", allow)
    request = router.DHCPClearLeaseRequest(ip_address="192.0.2.100")
    with pytest.raises(HTTPException) as caught:
        asyncio.run(router.clear_dhcp_lease(cast(Request, SimpleNamespace()), request))
    assert caught.value.status_code == 502
    assert caught.value.detail == "Failed to clear DHCP lease"


@pytest.mark.parametrize("ip", ["2001:db8::5", "not-an-ip"])
def test_clear_rejects_non_ipv4(monkeypatch, ip):
    """A 1.5 inet6 clear reaches the DHCPv6 server, which has its own permission."""
    with pytest.raises(HTTPException) as caught:
        _clear(monkeypatch, {"data": {}}, ip=ip)
    assert caught.value.status_code == 400


def _lease(ip, state):
    return router.DHCPLease(
        ip_address=ip, mac_address="aa:bb:cc:dd:ee:ff", state=state, lease_start="",
        lease_expiration="", remaining="", pool="LAN", hostname=None, origin="local",
    )


OK = {"success": True, "errors": None, "op_mode_error": None, "data": {"result": None}}


@pytest.mark.parametrize("version, mutation, leases, success", [
    # Both labs answer success for a lease that is not there; nothing is listed afterwards.
    ("1.5", "ClearDhcpServerLeaseDhcp", [], True),
    ("1.5", "ClearDhcpServerLeaseDhcp", [_lease("192.0.2.100", "expired")], False),
    ("1.5", "ClearDhcpServerLeaseDhcp", [_lease("192.0.2.101", "active")], True),
    # 1.4 only releases active leases; a released row may stay listed.
    ("1.4", "ClearReleaseLeaseDhcp", [_lease("192.0.2.100", "free")], True),
    ("1.4", "ClearReleaseLeaseDhcp", [_lease("192.0.2.100", "active")], False),
])
def test_clear_rereads_the_leases(monkeypatch, version, mutation, leases, success):
    result = _clear(monkeypatch, {"data": {mutation: OK}}, version=version, leases=leases)
    assert result.success is success
    assert result.error is None


@pytest.mark.parametrize("version, op, inputs", [
    ("1.4", "ClearReleaseLeaseDhcp", "ip_address: $address"),
    ("1.5-rolling-202511110000", "ClearDhcpServerLeaseDhcp", "family: inet, address: $address"),
])
def test_clear_document(version, op, inputs):
    """The exact mutation the device receives; 1.5 pins the family to IPv4."""
    assert _mapper(version).lease_clear_request("192.0.2.5") == (
        "mutation ($key: String, $address: String!) { "
        f"{op}: {op}(data: {{key: $key, {inputs}}}) "
        "{ success errors op_mode_error { name message } data { result } } }",
        {"address": "192.0.2.5"},
    )
