"""The routes of the first-run router setup, and what they read of the router (#2176)."""

import asyncio
import threading
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

import fastapi_permissions
import router_access
import router_setup
import wan_access
from interface_show import parse_connected_interfaces, parse_interface_addresses, parse_offload_settings
from rbac_permissions import FeatureGroup, PermissionLevel
from routers.router_setup import router_setup as routes

URL = "/vyos/router-setup"
CONFIG = {
    "interfaces": {"ethernet": {"eth0": {}, "eth1": {"address": "192.168.1.1/24"}}},
    "service": {"https": {"api": {}}, "ssh": {}}, "system": {"host-name": "vyos", "name-server": ["9.9.9.9", "eth0"]},
}
SHOWN = """Codes: S - State, L - Link, u - Up, D - Down, A - Admin Down
Interface    IP Address      MAC                VRF        MTU  S/L    Description
-----------  --------------  -----------------  -------  -----  -----  -------------
eth0         -               0c:87:6c:4e:00:00  default   1500  u/D
eth1         192.168.1.1/24  0c:87:6c:4e:00:01  default   1500  u/u    lan
             fd00::1/64
lo           127.0.0.1/8     00:00:00:00:00:00  default  65536  u/u
"""
BODY = {
    "wan": {"port": "eth0", "mode": "dhcp"}, "lan_port": "eth1", "lan_address": "192.168.1.1/24",
    "host_name": "home", "time_zone": "UTC",
}
PPPOE = {**BODY, "wan": {"port": "eth0", "mode": "pppoe", "username": "me@isp", "password": "s3cret"}}


@pytest.fixture
def lab():
    """What the router answers, and what the routes asked for."""
    return SimpleNamespace(
        version="1.5", config=CONFIG, shown=SHOWN, offload="", committed=SimpleNamespace(confirm_until=None),
        sent=None, features=[], threads=set(), loop=None,
    )


@pytest.fixture
def client(lab, monkeypatch):
    def show(path=None):
        lab.threads.add(threading.get_ident())
        text = lab.shown if path == ["interfaces"] else lab.offload
        return SimpleNamespace(status=200, error=False, result=text)

    service = SimpleNamespace(
        config=SimpleNamespace(instance_id="i-1"), device=SimpleNamespace(show=show), get_version=lambda: lab.version,
    )

    def commit(_service, actor, decide, feature, rollback=False):
        operations = decide(lab.config)
        if isinstance(operations, router_access.Failure):
            return operations
        lab.sent = (actor.name, feature, rollback, router_access.command_lines(operations))
        return lab.committed

    async def permitted(_request, features, level):
        lab.features.append((tuple(features), level))

    monkeypatch.setattr(routes, "get_session_vyos_service", lambda request: service)
    monkeypatch.setattr(routes, "require_every_permission", permitted)
    monkeypatch.setattr(routes.router_access, "read_config", lambda _service: lab.config)
    monkeypatch.setattr(routes.router_access, "commit_change", commit)
    monkeypatch.setattr(
        routes.wan_access, "api_connection", lambda *_: wan_access.ApiConnection("192.168.1.50", "192.168.1.1"),
    )
    app = FastAPI()

    @app.middleware("http")
    async def signed_in(request, call_next):
        lab.loop = threading.get_ident()
        request.state.user = {"id": "u", "name": "Alice"}
        return await call_next(request)

    app.include_router(routes.router)
    return TestClient(app, raise_server_exceptions=False)


def test_the_offer_holds_what_the_wizard_starts_from(client, lab):
    offer = client.get(URL).json()

    assert offer["offered"] is True and offer["rollback"] is True
    assert [(port["name"], port["addresses"]) for port in offer["ports"]] == [
        ("eth0", []), ("eth1", ["192.168.1.1/24", "fd00::1/64"]),
    ]
    assert {"interface": "eth1", "address": "192.168.1.1/24"} in offer["addresses"]
    assert (offer["host_name"], offer["name_servers"]) == ("vyos", ["9.9.9.9"])
    assert "UTC" in offer["time_zones"]
    assert lab.threads and lab.loop not in lab.threads


@pytest.mark.parametrize("config", [
    {**CONFIG, "nat": {"source": {"rule": {"1": {}}}}}, router_access.Failure(router_access.UNREACHABLE),
])
def test_a_configured_or_silent_router_is_not_offered_it(client, lab, config):
    lab.config = config

    assert client.get(URL).json()["offered"] is False


def test_the_preview_writes_nothing_and_masks_the_password(client, lab):
    answer = client.post(f"{URL}/preview", json=PPPOE)

    assert answer.json()["reason"] is None
    assert "s3cret" not in answer.text and "authentication password" in answer.text
    assert lab.sent is None


def test_a_refused_choice_says_why_and_sends_nothing(client, lab):
    wanted = {**BODY, "lan_address": "10.0.0.1/24"}

    for path in (f"{URL}/preview", URL):
        answer = client.post(path, json=wanted).json()
        assert (answer["reason"], answer["detail"]) == ("cut_off", "eth1: 192.168.1.1")
    assert lab.sent is None


def test_applying_commits_once_with_a_rollback_timer_that_is_left_to_the_user(client, lab):
    until = datetime(2026, 12, 23, 12, 0, tzinfo=timezone.utc)
    lab.committed = SimpleNamespace(confirm_until=until)
    answer = client.post(URL, json=PPPOE).json()

    assert answer["success"] is True and datetime.fromisoformat(answer["confirm_until"]) == until
    name, feature, rollback, lines = lab.sent
    assert (name, feature, rollback) == ("Alice", "router-setup", True)
    assert "set interfaces pppoe pppoe0 authentication password s3cret" in lines


def test_one_setup_runs_at_a_time(client, lab):
    with router_access.exclusive("i-1") as free:
        assert free
        assert client.post(URL, json=BODY).json()["reason"] == "busy"
    assert lab.sent is None


def test_hardware_offload_needs_a_card_that_can(client, lab):
    query = f"{URL}/hardware-offload?port=eth0&port=eth1"

    assert client.get(query).json() == {"available": False}
    assert client.post(URL, json={**BODY, "hardware_offload": True}).json()["reason"] == "no_hardware_offload"
    lab.offload = "rx-checksumming               on\nhw-tc-offload                 off\n"
    assert client.get(query).json() == {"available": True}
    assert client.get(f"{URL}/hardware-offload?port=eth0;reset").status_code == 422
    assert client.post(URL, json={**BODY, "hardware_offload": True}).json()["success"] is True


@pytest.mark.parametrize("changed", [
    {"wan": {"port": "eth0", "mode": "static", "address": "198.51.100.2/24"}},
    {"wan": {"port": "eth0", "mode": "static", "address": "198.51.100.2/24", "gateway": "203.0.113.1", "name_servers": ["9.9.9.9"]}},
    {"wan": {"port": "eth0", "mode": "static", "address": "198.51.100.0/24", "gateway": "198.51.100.1", "name_servers": ["9.9.9.9"]}},
    {"wan": {"port": "eth0", "mode": "dhcp", "gateway": "198.51.100.1"}},
    {"wan": {"port": "eth0", "mode": "dhcp", "vlan": 4095}},
    {"wan": {"port": "eth0", "mode": "dhcp", "prefix_length": 65}},
    {"wan": {"port": "eth0", "mode": "pppoe", "username": "me"}},
    {"wan": {"port": "eth0", "mode": "pppoe", "username": "me", "password": "it's"}},
    {"lan_address": "192.168.1.0/24"}, {"lan_address": "192.168.1.1/30"},
    {"wan": {"port": "eth0", "mode": "pppoe", "username": "me\\", "password": "x"}},
    {"wan": {"port": "eth0", "mode": "pppoe", "username": "me", "password": "back\\slash"}},
    {"host_name": "-x"}, {"host_name": "home\n"}, {"time_zone": "Mars/Base"},
])
def test_a_body_the_router_would_not_take_is_refused(client, lab, changed):
    assert client.post(URL, json={**BODY, **changed}).status_code == 422
    assert lab.sent is None


def test_a_time_zone_outside_the_router_list_is_refused_with_the_count(client, lab):
    answer = client.post(URL, json={**BODY, "time_zone": "Mars/Base"})
    assert answer.status_code == 422
    assert [(error["loc"], error["msg"]) for error in answer.json()["detail"]] == [
        (["body", "time_zone"], f"Value error, time zone must be one of the {len(routes.TIME_ZONES)} allowed values"),
    ]
    assert lab.sent is None


@pytest.mark.parametrize("version, longest", [("1.4", 128), ("1.5", 512)])
@pytest.mark.parametrize("path", [f"{URL}/preview", URL])
def test_a_password_longer_than_the_version_takes_is_refused(client, lab, version, longest, path):
    lab.version = version

    def status(length):
        return client.post(path, json={**BODY, "wan": {**PPPOE["wan"], "password": "x" * length}}).status_code

    assert (status(longest), status(longest + 1)) == (200, 422)


def test_the_offer_leaves_out_the_addresses_of_other_pages(client, lab):
    lab.shown = SHOWN + "wg0          10.8.0.1/24     n/a                default   1420  u/u\n"

    assert {entry["interface"] for entry in client.get(URL).json()["addresses"]} == {"eth1"}


def test_a_card_the_router_does_not_describe_is_no_answer_not_a_missing_feature(client, lab):
    lab.offload = None

    assert client.post(URL, json={**BODY, "hardware_offload": True}).json()["reason"] == "unreachable"
    assert client.get(f"{URL}/hardware-offload?port=eth0").json() == {"available": False}


CALLS = [("get", "", None), ("get", "/hardware-offload?port=eth0", None), ("post", "/preview", BODY), ("post", "", BODY)]


@pytest.mark.parametrize("method, path, body", CALLS)
def test_every_route_asks_for_every_group_it_writes(client, lab, method, path, body):
    client.request(method, URL + path, json=body)

    level = PermissionLevel.WRITE if (method, path) == ("post", "") else PermissionLevel.READ
    assert lab.features == [(router_setup.FEATURES, level)]


@pytest.mark.parametrize("method, path, body", CALLS)
def test_a_missing_session_stays_a_400(client, monkeypatch, method, path, body):
    def none(_request):
        raise HTTPException(status_code=400, detail="No active session")

    monkeypatch.setattr(routes, "get_session_vyos_service", none)
    answer = client.request(method, URL + path, json=body)

    assert (answer.status_code, answer.json()["detail"]) == (400, "No active session")


# ---------------------------------------------------------------------------
# The permission on several groups at once
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("granted, level, status", [
    ({"NAT": "WRITE", "DHCP": "WRITE"}, PermissionLevel.WRITE, None),
    ({"NAT": "WRITE", "DHCP": "READ"}, PermissionLevel.WRITE, 403),
    ({"NAT": "WRITE", "DHCP": "READ"}, PermissionLevel.READ, None),
    ({"NAT": "WRITE"}, PermissionLevel.READ, 403),
])
def test_every_group_is_needed(monkeypatch, granted, level, status):
    @asynccontextmanager
    async def conn(_request):
        yield None

    async def no(*_args):
        return False

    async def permissions(*_args: Any, **_kwargs: Any):
        return {FeatureGroup[name]: PermissionLevel[value] for name, value in granted.items()}

    monkeypatch.setattr(fastapi_permissions, "request_scoped_conn", conn)
    monkeypatch.setattr(fastapi_permissions, "is_super_admin", no)
    monkeypatch.setattr(fastapi_permissions, "get_user_permissions", permissions)
    monkeypatch.setattr(fastapi_permissions, "_note_passed", lambda *_: None)
    monkeypatch.setattr(fastapi_permissions, "reject_read_only_token", lambda _request: None)
    request: Any = SimpleNamespace(state=SimpleNamespace(user={"id": "u"}, instance={"id": "i"}))
    call = fastapi_permissions.require_every_permission(request, [FeatureGroup.NAT, FeatureGroup.DHCP], level)
    if status is None:
        asyncio.run(call)
        return
    with pytest.raises(HTTPException) as refused:
        asyncio.run(call)
    assert refused.value.status_code == status and "Dhcp" in refused.value.detail


def test_a_read_only_token_may_not_apply(monkeypatch):
    monkeypatch.setattr(fastapi_permissions, "is_read_only_token", lambda _request: True)
    request: Any = SimpleNamespace(state=SimpleNamespace(user={"id": "u"}, instance={"id": "i"}))

    with pytest.raises(HTTPException) as refused:
        asyncio.run(fastapi_permissions.require_every_permission(request, router_setup.FEATURES, PermissionLevel.WRITE))
    assert refused.value.status_code == 403 and "read-only" in refused.value.detail


def test_the_group_that_keeps_a_commit_is_among_those_asked_for():
    """The confirm route asks for it: without it a setup could be applied and never kept."""
    assert FeatureGroup.CONFIGURATION in router_setup.FEATURES


# ---------------------------------------------------------------------------
# The router's text
# ---------------------------------------------------------------------------


def test_every_address_goes_to_its_interface():
    assert parse_interface_addresses(SHOWN) == {
        "eth0": [], "eth1": ["192.168.1.1/24", "fd00::1/64"], "lo": ["127.0.0.1/8"],
    }
    assert parse_interface_addresses("") == {}


@pytest.mark.parametrize("vrf, state, connected", [
    ("default", "u/u", True), ("default", "u/D", False), ("default", "A/D", False), ("MGMT   ", "u/u", False),
])
def test_an_interface_is_connected_when_it_is_up_with_a_link_in_no_vrf(vrf, state, connected):
    text = SHOWN.replace("default   1500  u/u    lan", f"{vrf}   1500  {state}    lan")

    assert parse_connected_interfaces(text) == ({"eth1", "lo"} if connected else {"lo"})
    assert parse_interface_addresses(text) == parse_interface_addresses(SHOWN)
    assert parse_connected_interfaces("") == frozenset()


def test_the_offload_settings_are_the_names():
    assert parse_offload_settings("generic-receive-offload    on\nhw-tc-offload   off\n") == [
        "generic-receive-offload", "hw-tc-offload",
    ]
