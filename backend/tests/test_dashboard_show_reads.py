"""Dashboard op reads: mapper paths, and a failed read is never empty output.

VyOS answers a ``Show`` (or ``ShowConfig``) whose command failed with
``success: false``, ``data: null`` and the command output in ``errors`` (both
labs, e.g. ``Invalid command: show interfaces [nosuchthing]``, and
``Configuration under specified path is empty`` for ShowConfig on an absent
``interfaces wireguard``). Reading only ``data.result`` turned that into empty
text: zero VRRP groups, no sensors, an empty transceiver cage, peers that never
connected. Each card now keeps its last snapshot, and the op paths come from
the feature mappers.
"""

import ast
import asyncio
import json
from pathlib import Path
from types import SimpleNamespace
from typing import TypeVar, cast

import pytest
from fastapi import HTTPException, Request

import dashboard_broadcaster as pump
import routers.show as show_router
from gql_show import gql_result, gql_text, op_field, show_field
from hardware_status import build_hardware_status, hardware_gql_fields
from transceiver_status import transceiver_gql_fields
from vrrp_status import build_vrrp_status, vrrp_gql_fields
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.high_availability import HighAvailabilityMapper
from vyos_mappers.interfaces.catalog import InterfaceCatalogMapper
from vyos_mappers.system.environment import SystemEnvironmentMapper
from vyos_mappers.wireguard import WireGuardMapper
from wireguard_status import WG_CONFIG_ALIAS, _collect_wg_from_gql, _wg_alias, wireguard_configured

ROOT = Path(__file__).resolve().parents[1]

# 1.4, the 1.5 lab's rolling string, and a bare 1.5.
VERSIONS = ["1.4", "1.4.3", "2026.09.23-0027-rolling", "1.5"]

SELECTION = "{ success errors data { result } }"
FAILED = {"success": False, "errors": ["ConfigSessionError('Invalid command')"], "data": None}
PUBKEY = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOP="

M = TypeVar("M")


def _ok(result):
    return {"success": True, "errors": None, "data": {"result": result}}


def _mapper(feature: str, cls: type[M], version: str) -> M:
    mapper = CommandMapperRegistry.get_mapper(feature, version)
    assert isinstance(mapper, cls)
    return mapper


# ---------------------------------------------------------------------------
# Shared field and result helpers
# ---------------------------------------------------------------------------


def test_show_field_is_one_aliased_show_with_the_mapper_path():
    assert show_field("Vrrp", '"k"', ["vrrp"]) == (
        'Vrrp: Show(data: {key: "k", path: ["vrrp"]}) ' + SELECTION
    )
    assert show_field("WireGuardConfig", '"k"', ["interfaces", "wireguard"], op="ShowConfig") == (
        'WireGuardConfig: ShowConfig(data: {key: "k", path: ["interfaces", "wireguard"]}) ' + SELECTION
    )
    assert op_field("CPU", "ShowSummaryCpu", '"k"') == 'CPU: ShowSummaryCpu(data: {key: "k"}) ' + SELECTION


@pytest.mark.parametrize(
    "node",
    [
        None,
        "not a dict",
        FAILED,
        {"success": None, "data": {"result": "text"}},
        {"data": {"result": "text"}},
        {"success": True, "data": None},
    ],
)
def test_a_failed_or_missing_read_is_none(node):
    gql = {} if node is None else {"Alias": node}
    assert gql_result(gql, "Alias") is None
    assert gql_text(gql, "Alias") is None


def test_a_successful_read_returns_its_result():
    gql = {"Text": _ok("VRRP not configured!\n"), "Obj": _ok({"count": 8}), "Empty": _ok("")}
    assert gql_text(gql, "Text") == "VRRP not configured!\n"
    assert gql_result(gql, "Obj") == {"count": 8}
    assert gql_text(gql, "Obj") is None
    # Empty output is a good read, not a failure.
    assert gql_text(gql, "Empty") == ""
    assert gql_result(None, "Text") is None


# ---------------------------------------------------------------------------
# Op paths live on the mappers (both labs have every one of them)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("version", VERSIONS)
def test_mapper_op_paths(version):
    ha = _mapper("high_availability", HighAvailabilityMapper, version)
    env = _mapper("system_environment", SystemEnvironmentMapper, version)
    wg = _mapper("wireguard", WireGuardMapper, version)
    catalog = _mapper("interface_catalog", InterfaceCatalogMapper, version)
    assert ha.get_vrrp_show_path() == ["vrrp"]
    assert env.get_sensors_show_path() == ["environment", "sensors"]
    assert wg.get_interfaces_path() == ["interfaces", "wireguard"]
    assert wg.get_interface_summary_show_path("wg0") == ["interfaces", "wireguard", "wg0", "summary"]
    assert catalog.get_ethernet_transceiver_show_path("eth0") == ["interfaces", "ethernet", "eth0", "transceiver"]


def test_system_environment_is_one_class_for_every_version():
    assert all(type(_mapper("system_environment", SystemEnvironmentMapper, v)) is SystemEnvironmentMapper for v in VERSIONS)


@pytest.mark.parametrize("version", VERSIONS)
def test_slow_payload_reads_every_op_with_success_and_errors(version):
    query = pump._build_gql_payload(
        "key", version, include_wireguard=True, include_vrrp=True
    )["query"]
    for field in (
        'CPU: ShowSummaryCpu(data: {key: "key"}) ' + SELECTION,
        'Storage: ShowStorage(data: {key: "key"}) ' + SELECTION,
        'SystemStatus: SystemStatus(data: {key: "key"}) ' + SELECTION,
        'InterfaceCounters: ShowCountersInterfaces(data: {key: "key"}) ' + SELECTION,
        'HardwareSensors: Show(data: {key: "key", path: ["environment", "sensors"]}) ' + SELECTION,
        'Vrrp: Show(data: {key: "key", path: ["vrrp"]}) ' + SELECTION,
        'WireGuardConfig: ShowConfig(data: {key: "key", path: ["interfaces", "wireguard"]}) ' + SELECTION,
    ):
        assert field in query


def test_gated_fields_are_left_out():
    query = pump._build_gql_payload("key", "1.4", include_wireguard=False)["query"]
    assert "Vrrp:" not in query
    assert "WireGuardConfig:" not in query


def test_fast_payload_counters_select_success():
    query = pump._build_fast_gql_payload("key")["query"]
    assert 'InterfaceCounters: ShowCountersInterfaces(data: {key: "key"}) ' + SELECTION in query


@pytest.mark.parametrize("version", VERSIONS)
def test_wireguard_status_payload_uses_the_mapper_summary_path(version):
    query = pump._build_gql_wg_status_payload("key", version, ["wg0", "wg-1"])["query"]
    assert 'WGStatus_wg0: Show(data: {key: "key", path: ["interfaces", "wireguard", "wg0", "summary"]}) ' + SELECTION in query
    assert 'WGStatus_wg_1: Show(data: {key: "key", path: ["interfaces", "wireguard", "wg-1", "summary"]}) ' + SELECTION in query


def test_every_path_comes_from_the_registered_mapper(monkeypatch):
    """Swap each registry entry for a subclass that tags its paths."""

    class TaggedHa(HighAvailabilityMapper):
        def get_vrrp_show_path(self):
            return ["tagged-vrrp"]

    class TaggedEnv(SystemEnvironmentMapper):
        def get_sensors_show_path(self):
            return ["tagged-sensors"]

    class TaggedWg(WireGuardMapper):
        def get_interfaces_path(self):
            return ["tagged-wg"]

        def get_interface_summary_show_path(self, interface):
            return ["tagged-summary", interface]

    class TaggedCatalog(InterfaceCatalogMapper):
        def get_ethernet_transceiver_show_path(self, interface):
            return ["tagged-transceiver", interface]

    monkeypatch.setitem(CommandMapperRegistry._features, "high_availability", TaggedHa)
    monkeypatch.setitem(CommandMapperRegistry._features, "system_environment", TaggedEnv)
    monkeypatch.setitem(CommandMapperRegistry._features, "wireguard", TaggedWg)
    monkeypatch.setitem(CommandMapperRegistry._features, "interface_catalog", TaggedCatalog)

    query = pump._build_gql_payload("key", "1.4", include_wireguard=True, include_vrrp=True)["query"]
    assert '["tagged-vrrp"]' in query
    assert '["tagged-sensors"]' in query
    assert '["tagged-wg"]' in query
    assert '["tagged-summary", "wg0"]' in pump._build_gql_wg_status_payload("key", "1.4", ["wg0"])["query"]

    captured = []

    class Client:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def post(self, url, json, auth):
            captured.append(json["query"])
            return SimpleNamespace(status_code=200, json=lambda: {"data": {}})

    monkeypatch.setattr(pump.httpx, "AsyncClient", Client)
    monkeypatch.setattr(show_router.httpx, "AsyncClient", Client)
    asyncio.run(pump._fetch_gql_transceivers(_Service(), ["eth0"]))
    asyncio.run(show_router._fetch_graphql_hardware(_Service()))
    assert '["tagged-transceiver", "eth0"]' in captured[0]
    assert '["tagged-sensors"]' in captured[1]


def test_no_status_module_writes_an_op_path_list():
    """The touched builders take paths from mappers, never a literal list."""
    targets = {
        "vrrp_status.py": {"vrrp_gql_fields"},
        "hardware_status.py": {"hardware_gql_fields"},
        "transceiver_status.py": {"transceiver_gql_fields"},
        "dashboard_broadcaster.py": {"_build_gql_payload", "_build_gql_wg_status_payload"},
        "routers/show.py": {"_fetch_graphql_hardware"},
    }
    for rel, names in targets.items():
        tree = ast.parse((ROOT / rel).read_text())
        found = set()
        for node in tree.body:
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name in names:
                found.add(node.name)
                for stmt in node.body:
                    for n in ast.walk(stmt):
                        if isinstance(n, ast.List):
                            assert not any(
                                isinstance(elt, ast.Constant) and isinstance(elt.value, str) for elt in n.elts
                            ), (rel, node.name)
        assert found == names, rel


# ---------------------------------------------------------------------------
# Payload builders: a failed Show is not empty output
# ---------------------------------------------------------------------------


def test_vrrp_failed_show_builds_no_payload():
    assert build_vrrp_status({"Vrrp": FAILED}) is None
    assert build_vrrp_status({}) is None
    empty = build_vrrp_status({"Vrrp": _ok("VRRP not configured!\n")})
    assert empty == {"groups": [], "total": 0}
    table = (
        "Name         Interface      VRID  State      Priority  Last Transition\n"
        "-----------  -----------  ------  -------  ----------  -----------------\n"
        "foo          eth1             50  MASTER          150  1m4s\n"
    )
    payload = build_vrrp_status({"Vrrp": _ok(table)})
    assert payload is not None
    assert payload["total"] == 1
    assert payload["groups"][0]["state"] == "MASTER"


def test_hardware_failed_show_builds_no_payload():
    assert build_hardware_status({"HardwareSensors": FAILED}) is None
    assert build_hardware_status({}) is None
    payload = build_hardware_status({"HardwareSensors": _ok("No sensors found\n")})
    assert payload is not None
    assert payload["sensors"] == []
    assert payload["error"] is None


def test_field_builders_select_success_and_errors():
    k = json.dumps("key")
    env = _mapper("system_environment", SystemEnvironmentMapper, "1.4")
    ha = _mapper("high_availability", HighAvailabilityMapper, "1.4")
    catalog = _mapper("interface_catalog", InterfaceCatalogMapper, "1.4")
    for field in hardware_gql_fields(k, env) + vrrp_gql_fields(k, ha) + transceiver_gql_fields(k, ["eth0"], catalog):
        assert field.endswith(SELECTION)


def test_wireguard_failed_summary_adds_no_live_data():
    config = {"wireguard": {"wg0": {"peer": {"p1": {"public-key": PUBKEY}}}}}
    summary = (
        f"peer: {PUBKEY}\n"
        "  endpoint: 192.0.2.1:51820\n"
        "  latest handshake: 1 minute, 30 seconds ago\n"
    )
    good = _collect_wg_from_gql({_wg_alias("wg0"): _ok(summary)}, config)
    assert good["interfaces"][0]["peers"][0]["status"] == "connected"
    failed = _collect_wg_from_gql({_wg_alias("wg0"): FAILED}, config)
    assert failed["interfaces"][0]["peers"][0]["latest_handshake_seconds"] is None


def test_wireguard_configured_gate():
    assert wireguard_configured({"interfaces": {"wireguard": {"wg0": {}}}}) is True
    assert wireguard_configured({"interfaces": {"ethernet": {"eth0": {}}}}) is False
    assert wireguard_configured(None) is False


# ---------------------------------------------------------------------------
# Broadcaster: a failed read keeps the last snapshot
# ---------------------------------------------------------------------------


class _Config:
    apikey = "test-key"
    protocol = "https"
    hostname = "10.0.0.1"
    port = 443
    verify = False


class _Service:
    config = _Config()

    def get_version(self):
        return "1.4"


def _pump():
    broadcaster = pump.DeviceDataBroadcaster("instance", service=_Service())
    pushed = []
    broadcaster._push_to_all = lambda event: pushed.append(event)
    return broadcaster, pushed


def test_failed_shared_reads_push_nothing():
    broadcaster, pushed = _pump()
    gql = {
        "InterfaceCounters": FAILED,
        "SystemStatus": FAILED,
        "CPU": _ok({"count": 2}),
        "Storage": _ok({}),
        "Vrrp": FAILED,
        "HardwareSensors": FAILED,
    }
    broadcaster._broadcast_interface_counters(gql)
    broadcaster._broadcast_system_info(gql)
    broadcaster._broadcast_vrrp(gql)
    broadcaster._broadcast_hardware(gql)
    assert pushed == []


def test_good_shared_reads_push_their_events():
    broadcaster, pushed = _pump()
    gql = {
        "InterfaceCounters": _ok([]),
        "SystemStatus": _ok({"ram": {}, "version": {}, "uptime": {}}),
        "CPU": _ok({"count": 2}),
        "Storage": _ok({}),
        "Vrrp": _ok("VRRP not configured!\n"),
        "HardwareSensors": _ok("No sensors found\n"),
    }
    broadcaster._broadcast_interface_counters(gql)
    broadcaster._broadcast_system_info(gql)
    broadcaster._broadcast_vrrp(gql)
    broadcaster._broadcast_hardware(gql)
    assert [event["type"] for event in pushed] == [
        "interface-counters",
        "system-info",
        "vrrp-status",
        "hardware-sensors",
    ]


def test_wireguard_unconfigured_is_an_empty_card():
    async def scenario():
        broadcaster, pushed = _pump()
        broadcaster._cached_wg_ifaces = ["wg0"]
        broadcaster._last_wg_status = {_wg_alias("wg0"): _ok("old")}
        broadcaster._handle_wg_cycle({}, False)
        assert pushed == [{"type": "wireguard-peers", "data": {"interfaces": [], "total": 0}}]
        assert broadcaster._cached_wg_ifaces == []
        assert broadcaster._last_wg_status == {}
        assert broadcaster._wg_task is None

    asyncio.run(scenario())


@pytest.mark.parametrize("configured", [True, None])
def test_wireguard_failed_show_config_keeps_the_last_snapshot(configured):
    async def scenario():
        broadcaster, pushed = _pump()
        broadcaster._cached_wg_ifaces = ["wg0"]
        broadcaster._handle_wg_cycle({WG_CONFIG_ALIAS: FAILED}, configured)
        assert pushed == []
        assert broadcaster._cached_wg_ifaces == ["wg0"]
        assert broadcaster._wg_task is None

    asyncio.run(scenario())


def test_wireguard_failed_status_fetch_keeps_the_last_good_summary(monkeypatch):
    config_text = "wireguard wg0 {\n    peer p1 {\n        public-key " + PUBKEY + "\n    }\n}\n"
    summary = f"peer: {PUBKEY}\n  latest handshake: 1 minute, 30 seconds ago\n"

    async def scenario():
        broadcaster, pushed = _pump()
        broadcaster._last_wg_status = {_wg_alias("wg0"): _ok(summary)}
        broadcaster._last_wg_query_time = asyncio.get_event_loop().time()

        async def failed():
            return None

        broadcaster._wg_task = asyncio.create_task(failed())
        await broadcaster._wg_task
        broadcaster._handle_wg_cycle({WG_CONFIG_ALIAS: _ok(config_text)}, True)
        assert broadcaster._last_wg_status == {_wg_alias("wg0"): _ok(summary)}
        peer = pushed[-1]["data"]["interfaces"][0]["peers"][0]
        assert peer["latest_handshake_seconds"] == 90

    asyncio.run(scenario())


def test_wireguard_status_fetch_drops_failed_interfaces(monkeypatch):
    class Client:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def post(self, url, json, auth):
            body = {"data": {"WGStatus_wg0": _ok("peer: x\n"), "WGStatus_wg1": FAILED}}
            return SimpleNamespace(status_code=200, json=lambda: body)

    monkeypatch.setattr(pump.httpx, "AsyncClient", Client)
    result = asyncio.run(pump._fetch_gql_wg_status(_Service(), ["wg0", "wg1"]))
    assert result == {"WGStatus_wg0": _ok("peer: x\n")}


@pytest.mark.parametrize("body", [{"errors": [{"message": "boom"}], "data": None}, {}])
def test_status_fetches_without_data_are_a_miss(monkeypatch, body):
    class Client:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def post(self, url, json, auth):
            return SimpleNamespace(status_code=200, json=lambda: body)

    monkeypatch.setattr(pump.httpx, "AsyncClient", Client)
    assert asyncio.run(pump._fetch_gql_wg_status(_Service(), ["wg0"])) is None
    assert asyncio.run(pump._fetch_gql_transceivers(_Service(), ["eth0"])) is None
    assert asyncio.run(pump._fetch_gql_openvpn_status(_Service())) is None


def test_openvpn_failed_fetch_keeps_the_last_snapshot():
    async def scenario():
        broadcaster, pushed = _pump()
        broadcaster._last_openvpn_query_time = asyncio.get_event_loop().time()

        async def failed():
            return None

        # No snapshot yet: a failed first fetch must not show an empty list.
        broadcaster._openvpn_task = asyncio.create_task(failed())
        await broadcaster._openvpn_task
        broadcaster._handle_openvpn_cycle()
        assert pushed == []
        assert broadcaster._openvpn_fetched is False

        good = {"OpenvpnServer": _ok([{"intf": "vtun0", "mode": "server"}])}
        broadcaster._last_openvpn_status = good
        broadcaster._openvpn_fetched = True
        broadcaster._openvpn_task = asyncio.create_task(failed())
        await broadcaster._openvpn_task
        broadcaster._handle_openvpn_cycle()
        assert broadcaster._last_openvpn_status is good
        assert pushed[-1]["data"]["servers"][0]["interface"] == "vtun0"
        if broadcaster._openvpn_task is not None:
            broadcaster._openvpn_task.cancel()

    asyncio.run(scenario())


# ---------------------------------------------------------------------------
# REST hardware route: a failed Show is a 502
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("gql", [None, {"HardwareSensors": FAILED}, {}])
def test_hardware_route_failed_read_is_502(monkeypatch, gql):
    async def allow(request, feature):
        return None

    async def fetch(service):
        return gql

    monkeypatch.setattr(show_router, "require_read_permission", allow)
    monkeypatch.setattr(show_router, "get_live_vyos_service", lambda request: _Service())
    monkeypatch.setattr(show_router, "_fetch_graphql_hardware", fetch)
    request = cast(Request, SimpleNamespace())
    with pytest.raises(HTTPException) as exc:
        asyncio.run(show_router.get_hardware_sensors(request))
    assert exc.value.status_code == 502
    assert exc.value.detail == "Unable to read hardware sensors"


def test_hardware_route_returns_the_parsed_sensors(monkeypatch):
    async def allow(request, feature):
        return None

    async def fetch(service):
        return {"HardwareSensors": _ok("No sensors found\n")}

    monkeypatch.setattr(show_router, "require_read_permission", allow)
    monkeypatch.setattr(show_router, "get_live_vyos_service", lambda request: _Service())
    monkeypatch.setattr(show_router, "_fetch_graphql_hardware", fetch)
    request = cast(Request, SimpleNamespace())
    result = asyncio.run(show_router.get_hardware_sensors(request))
    assert result["sensors"] == []
