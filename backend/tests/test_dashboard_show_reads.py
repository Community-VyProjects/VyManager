"""Dashboard op reads: mapper paths, and a failed read is never empty output.

VyOS answers a ``Show`` whose command failed with ``success: false``,
``data: null`` and the command output in ``errors`` (both labs, e.g.
``Invalid command: show interfaces [nosuchthing]``). Reading only
``data.result`` turned that into empty text: zero VRRP groups, no sensors, an
empty transceiver cage, peers that never connected. Each card now keeps its
last snapshot, a feature that is not configured gets its empty payload, and
the op paths come from the feature mappers.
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
from firewall_statistics import fetch_firewall_statistics_text, firewall_gql_fields
from gql_show import (
    KEY_VARIABLE,
    EnumValue,
    Variable,
    gql_errors,
    gql_result,
    gql_text,
    op_field,
    show_field,
)
from hardware_status import build_hardware_status, hardware_gql_fields
from transceiver_status import transceiver_gql_fields
from vrrp_status import build_vrrp_status, vrrp_gql_fields
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.firewall import FirewallStatisticsMapper
from vyos_mappers.high_availability import HighAvailabilityMapper
from vyos_mappers.interfaces.catalog import InterfaceCatalogMapper
from vyos_mappers.system.environment import SystemEnvironmentMapper
from vyos_mappers.wireguard import WireGuardMapper
from wireguard_status import _collect_wg_from_gql, _wg_alias

ROOT = Path(__file__).resolve().parents[1]

# 1.4, the 1.5 lab's rolling string, and a bare 1.5.
VERSIONS = ["1.4", "1.4.3", "2026.09.23-0027-rolling", "1.5"]

SELECTION = "{ success errors data { result } }"
FAILED = {"success": False, "errors": ["ConfigSessionError('Invalid command')"], "data": None}
PUBKEY = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOP="
OTHER_KEY = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnop="

M = TypeVar("M")


def _ok(result):
    return {"success": True, "errors": None, "data": {"result": result}}


def _mapper(feature: str, cls: type[M], version: str) -> M:
    mapper = CommandMapperRegistry.get_mapper(feature, version)
    assert isinstance(mapper, cls)
    return mapper


def _summary(key: str, ago: str = "1 minute, 30 seconds ago") -> str:
    return f"peer: {key}\n  endpoint: 192.0.2.1:51820\n  latest handshake: {ago}\n"


def _wg_config(*names: str) -> dict:
    """``WireGuardMapper.parse_config`` of a tree with one peer per interface."""
    tree = {
        "interfaces": {
            "wireguard": {
                name: {
                    "address": "10.0.0.1/24",
                    "port": "51820",
                    "peer": {"p1": {"public-key": PUBKEY if i == 0 else OTHER_KEY, "allowed-ips": "10.0.0.2/32"}},
                }
                for i, name in enumerate(names)
            }
        }
    } if names else {"interfaces": {}}
    return _mapper("wireguard", WireGuardMapper, "1.4").parse_config(tree)


# ---------------------------------------------------------------------------
# Shared field and result helpers
# ---------------------------------------------------------------------------


def test_show_field_is_one_aliased_show_with_the_mapper_path():
    assert show_field("Vrrp", '"k"', ["vrrp"]) == 'Vrrp: Show(data: {key: "k", path: ["vrrp"]}) ' + SELECTION
    assert op_field("Storage", "ShowStorage", '"k"') == 'Storage: ShowStorage(data: {key: "k"}) ' + SELECTION
    # On both labs a plain ``vyos.opmode.Error`` makes this selection a GraphQL error.
    assert op_field("B", "ShowSummaryBgp", '"k"', op_error=True) == (
        'B: ShowSummaryBgp(data: {key: "k"}) { success errors op_mode_error { name message } data { result } }'
    )
    assert (
        op_field("Cake", "ShowCakeQos", '"k"', {"ifname": 'e"1', "detail": True})
        == 'Cake: ShowCakeQos(data: {key: "k", ifname: "e\\"1", detail: true}) ' + SELECTION
    )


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


def test_inputs_sent_as_variables_are_written_as_names():
    field = op_field(
        "A", "ClearX", KEY_VARIABLE, {"family": EnumValue("inet"), "address": Variable("ip"), "text": "$ip"}
    )
    assert field == 'A: ClearX(data: {key: $key, family: inet, address: $ip, text: "$ip"}) ' + SELECTION


def test_gql_errors_joins_the_device_lines():
    assert gql_errors({"A": {"success": False, "errors": ["one", None, "two"]}}, "A") == "one\ntwo"
    assert gql_errors({"A": FAILED}, "A") == "ConfigSessionError('Invalid command')"
    assert gql_errors({}, "A") == ""
    assert gql_errors({"A": {"success": False, "errors": None}}, "A") == ""


# ---------------------------------------------------------------------------
# Op paths live on the mappers (both labs have every one of them)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("version", VERSIONS)
def test_mapper_op_paths(version):
    ha = _mapper("high_availability", HighAvailabilityMapper, version)
    env = _mapper("system_environment", SystemEnvironmentMapper, version)
    wg = _mapper("wireguard", WireGuardMapper, version)
    catalog = _mapper("interface_catalog", InterfaceCatalogMapper, version)
    firewall = _mapper("firewall_statistics", FirewallStatisticsMapper, version)
    assert ha.get_vrrp_show_path() == ["vrrp"]
    assert env.get_sensors_show_path() == ["environment", "sensors"]
    assert wg.get_interface_summary_show_path("wg0") == ["interfaces", "wireguard", "wg0", "summary"]
    assert catalog.get_ethernet_transceiver_show_path("eth0") == ["interfaces", "ethernet", "eth0", "transceiver"]
    assert firewall.get_statistics_show_path() == ["firewall", "statistics"]


def test_op_mode_mappers_are_one_class_for_every_version():
    for version in VERSIONS:
        assert type(_mapper("system_environment", SystemEnvironmentMapper, version)) is SystemEnvironmentMapper
        assert type(_mapper("firewall_statistics", FirewallStatisticsMapper, version)) is FirewallStatisticsMapper


@pytest.mark.parametrize("version", VERSIONS)
def test_firewall_statistics_field_is_the_old_query(version):
    """The move onto the mapper does not change what the device receives."""
    mapper = _mapper("firewall_statistics", FirewallStatisticsMapper, version)
    assert firewall_gql_fields('"key"', mapper) == [
        'FirewallStatistics: Show(data: {key: "key", path: ["firewall", "statistics"]}) ' + SELECTION
    ]


@pytest.mark.parametrize("version", VERSIONS)
def test_slow_payload_reads_every_op_with_success_and_errors(version):
    query = pump._build_gql_payload("key", version, include_vrrp=True)["query"]
    for field in (
        'Storage: ShowStorage(data: {key: "key"}) ' + SELECTION,
        'Uptime: ShowUptime(data: {key: "key"}) ' + SELECTION,
        'Memory: ShowMemory(data: {key: "key"}) ' + SELECTION,
        'Version: ShowVersion(data: {key: "key"}) ' + SELECTION,
        'InterfaceCounters: ShowCountersInterfaces(data: {key: "key"}) ' + SELECTION,
        'HardwareSensors: Show(data: {key: "key", path: ["environment", "sensors"]}) ' + SELECTION,
        'Vrrp: Show(data: {key: "key", path: ["vrrp"]}) ' + SELECTION,
    ):
        assert field in query
    # WireGuard interfaces come from the cached config, not a ShowConfig field.
    assert "ShowConfig" not in query
    # ShowUptime, ShowMemory and ShowVersion give the same in a tenth of the time.
    assert "SystemStatus" not in query


def test_gated_fields_are_left_out():
    query = pump._build_gql_payload("key", "1.4")["query"]
    assert "Vrrp:" not in query
    assert "Bgp:" not in query
    assert "IpsecSummary:" not in query


def test_fast_payload_counters_select_success():
    query = pump._build_fast_gql_payload("key", "1.4")["query"]
    assert 'InterfaceCounters: ShowCountersInterfaces(data: {key: "key"}) ' + SELECTION in query


@pytest.mark.parametrize("version", VERSIONS)
def test_wireguard_status_payload_uses_the_mapper_summary_path(version):
    query = pump._build_gql_wg_status_payload("key", version, ["wg0", "wg-1"])["query"]
    assert 'WGStatus_wg0: Show(data: {key: "key", path: ["interfaces", "wireguard", "wg0", "summary"]}) ' + SELECTION in query
    assert 'WGStatus_wg_1: Show(data: {key: "key", path: ["interfaces", "wireguard", "wg-1", "summary"]}) ' + SELECTION in query


class _Client:
    """Stub ``httpx.AsyncClient`` answering every POST with ``body``."""

    body: dict = {"data": {}}
    queries: list = []

    def __init__(self, *args, **kwargs):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def post(self, url, json, auth):
        type(self).queries.append(json["query"])
        body = type(self).body
        return SimpleNamespace(status_code=200, json=lambda: body)


def _client(monkeypatch, body):
    client = type("Client", (_Client,), {"body": body, "queries": []})
    monkeypatch.setattr(pump.httpx, "AsyncClient", client)
    monkeypatch.setattr(show_router.httpx, "AsyncClient", client)
    return client


def test_every_path_comes_from_the_registered_mapper(monkeypatch):
    """Swap each registry entry for a subclass that tags its paths."""

    class TaggedHa(HighAvailabilityMapper):
        def get_vrrp_show_path(self):
            return ["tagged-vrrp"]

    class TaggedEnv(SystemEnvironmentMapper):
        def get_sensors_show_path(self):
            return ["tagged-sensors"]

    class TaggedWg(WireGuardMapper):
        def get_interface_summary_show_path(self, interface):
            return ["tagged-summary", interface]

        def parse_config(self, full_config):
            return {"interfaces": [{"name": "tagged-wg", "peers": []}], "total": 1}

    class TaggedCatalog(InterfaceCatalogMapper):
        def get_ethernet_transceiver_show_path(self, interface):
            return ["tagged-transceiver", interface]

    class TaggedFirewall(FirewallStatisticsMapper):
        def get_statistics_show_path(self):
            return ["tagged-firewall"]

    monkeypatch.setitem(CommandMapperRegistry._features, "high_availability", TaggedHa)
    monkeypatch.setitem(CommandMapperRegistry._features, "system_environment", TaggedEnv)
    monkeypatch.setitem(CommandMapperRegistry._features, "wireguard", TaggedWg)
    monkeypatch.setitem(CommandMapperRegistry._features, "interface_catalog", TaggedCatalog)
    monkeypatch.setitem(CommandMapperRegistry._features, "firewall_statistics", TaggedFirewall)

    query = pump._build_gql_payload("key", "1.4", include_vrrp=True)["query"]
    assert '["tagged-vrrp"]' in query
    assert '["tagged-sensors"]' in query

    client = _client(monkeypatch, {"data": {}})
    asyncio.run(pump._fetch_gql_transceivers(_Service(), ["eth0"]))
    asyncio.run(show_router._fetch_graphql_hardware(_Service()))
    asyncio.run(pump._fetch_gql_wg_status(_Service(), ["wg0"]))
    asyncio.run(fetch_firewall_statistics_text(_Service()))
    assert '["tagged-transceiver", "eth0"]' in client.queries[0]
    assert '["tagged-sensors"]' in client.queries[1]
    assert '["tagged-summary", "wg0"]' in client.queries[2]
    assert '["tagged-firewall"]' in client.queries[3]

    broadcaster, _pushed = _pump()
    asyncio.run(broadcaster._refresh_config_state())
    assert broadcaster._wireguard_config == {"interfaces": [{"name": "tagged-wg", "peers": []}], "total": 1}


def test_no_touched_builder_writes_an_op_path_list():
    """The touched field builders take paths from mappers, never a literal list."""
    targets = {
        "vrrp_status.py": {"vrrp_gql_fields"},
        "hardware_status.py": {"hardware_gql_fields"},
        "transceiver_status.py": {"transceiver_gql_fields"},
        "dashboard_broadcaster.py": {"_build_gql_payload", "_build_fast_gql_payload", "_build_gql_wg_status_payload"},
        "qos_status.py": {"qos_gql_fields"},
        "routers/show.py": {"_fetch_graphql_hardware"},
        "bgp_status.py": {"bgp_gql_fields"},
        "ipsec_status.py": {"ipsec_gql_fields"},
        "openvpn_status.py": {"openvpn_gql_fields"},
        "firewall_statistics.py": {"firewall_gql_fields", "fetch_firewall_statistics_text"},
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
    assert build_vrrp_status({"Vrrp": _ok("VRRP not configured!\n")}) == {"groups": [], "total": 0}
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


def test_wireguard_peers_come_from_the_mapper_parse():
    config = _wg_config("wg0")
    good = _collect_wg_from_gql({_wg_alias("wg0"): _ok(_summary(PUBKEY))}, config)
    iface = good["interfaces"][0]
    assert iface["name"] == "wg0"
    assert iface["addresses"] == ["10.0.0.1/24"]
    assert iface["port"] == "51820"
    assert iface["disabled"] is False
    peer = iface["peers"][0]
    assert peer["name"] == "p1"
    assert peer["allowed_ips"] == ["10.0.0.2/32"]
    assert peer["status"] == "connected"
    assert peer["latest_handshake_seconds"] == 90

    failed = _collect_wg_from_gql({_wg_alias("wg0"): FAILED}, config)
    assert failed["interfaces"][0]["peers"][0]["latest_handshake_seconds"] is None
    assert _collect_wg_from_gql({}, _wg_config()) == {"interfaces": [], "total": 0}


# ---------------------------------------------------------------------------
# Broadcaster
# ---------------------------------------------------------------------------


class _Config:
    apikey = "test-key"
    protocol = "https"
    hostname = "10.0.0.1"
    port = 443
    verify = False


class _Service:
    config = _Config()
    retired = False
    full_config: dict = {}

    def get_version(self):
        return "1.4"

    def get_full_config(self, refresh=False):
        return self.full_config


def _pump(service=None):
    broadcaster = pump.DeviceDataBroadcaster("instance", service=service or _Service())
    pushed = []
    broadcaster._push_to_all = lambda event: pushed.append(event)
    return broadcaster, pushed


def _error(channel, message=""):
    return {"type": "error", "data": {"channel": channel, "message": message}}


def _types(pushed):
    return [event["type"] for event in pushed]


GOOD_SLOW = {
    "InterfaceCounters": _ok([]),
    "Uptime": _ok({"uptime": "1w 1d", "load_average": {"1": 0.5, "5": 0.25, "15": 0.0}}),
    "Memory": _ok({"total": 4096, "free": 1024, "used": 3072}),
    "Version": _ok({
        "version": "1.4.3", "hardware_vendor": "Xen", "hardware_model": "HVM domU",
        "release_train": "sagitta", "built_on": "Mon 07 Jul 2025 14:34 UTC", "flavor": "generic",
    }),
    "Storage": _ok({"filesystem": "/dev/xvda3", "size": 1024, "used": 512, "avail": 512, "use_percentage": "50"}),
    "Vrrp": _ok("VRRP not configured!\n"),
    "HardwareSensors": _ok("No sensors found\n"),
}


def test_failed_shared_reads_push_only_the_devices_error():
    broadcaster, pushed = _pump()
    gql = {key: FAILED for key in GOOD_SLOW}
    broadcaster._broadcast_interface_counters(gql)
    broadcaster._broadcast_system_info(gql)
    broadcaster._broadcast_vrrp(gql)
    broadcaster._broadcast_hardware(gql)
    assert pushed == [
        _error(channel, "ConfigSessionError('Invalid command')")
        for channel in ("interface-counters", "system-info", "vrrp-status", "hardware-sensors")
    ]


def test_good_shared_reads_push_their_events():
    broadcaster, pushed = _pump()
    broadcaster._broadcast_interface_counters(GOOD_SLOW)
    broadcaster._broadcast_system_info(GOOD_SLOW)
    broadcaster._broadcast_vrrp(GOOD_SLOW)
    broadcaster._broadcast_hardware(GOOD_SLOW)
    assert _types(pushed) == ["interface-counters", "system-info", "vrrp-status", "hardware-sensors"]


def test_system_info_reuses_the_last_disk_list():
    broadcaster, pushed = _pump()
    failed = {**GOOD_SLOW, "Storage": FAILED}
    broadcaster._broadcast_system_info(failed)
    # No good list yet: it is empty, never made up, and the rest still goes out.
    assert len(pushed) == 1
    assert pushed[0]["data"]["disk"] == []
    assert pushed[0]["data"]["load"]["load_1min"] == 50.0

    broadcaster._broadcast_system_info(GOOD_SLOW)
    first = pushed[-1]["data"]
    assert first["disk"][0]["filesystem"] == "/dev/xvda3"
    broadcaster._broadcast_system_info(failed)
    assert len(pushed) == 3
    assert pushed[-1]["data"] == first


def test_load_is_the_per_core_average_vyos_reports():
    """VyOS divides by its core count itself; 1.5 is one and a half times what the cores can run."""
    uptime = {"uptime": "1w 1d", "load_average": {"1": 1.5, "5": 0.0225, "15": 0.0}}
    assert pump.parse_gql_load(uptime) == {
        "uptime": "1w 1d", "load_1min": 150.0, "load_5min": 2.2, "load_15min": 0.0
    }
    assert pump.parse_gql_load({"uptime": "1m"})["load_1min"] is None


def test_system_info_is_built_from_the_separate_reads():
    broadcaster, pushed = _pump()
    broadcaster._broadcast_system_info(GOOD_SLOW)
    assert pushed == [{
        "type": "system-info",
        "data": {
            "memory": {"total": "4.00 KB", "used": "3.00 KB", "free": "1.00 KB"},
            "version": {
                "version": "1.4.3", "hardware_vendor": "Xen", "hardware_model": "HVM domU",
                "release_train": "sagitta", "built_on": "Mon 07 Jul 2025 14:34 UTC",
            },
            "disk": pump.parse_gql_storage(GOOD_SLOW["Storage"]["data"]["result"]),
            "load": {"uptime": "1w 1d", "load_1min": 50.0, "load_5min": 25.0, "load_15min": 0.0},
        },
    }]


@pytest.mark.parametrize("alias", ["Uptime", "Memory", "Version"])
@pytest.mark.parametrize("answer, message", [
    (FAILED, "ConfigSessionError('Invalid command')"),
    (None, ""),  # a field error leaves the alias null
    (_ok(None), ""),
])
def test_system_info_missing_one_read_keeps_the_last_snapshot(alias, answer, message):
    broadcaster, pushed = _pump()
    broadcaster._broadcast_system_info({**GOOD_SLOW, alias: answer})
    assert pushed == [_error("system-info", message)]


def test_system_info_names_each_different_failure_once():
    broadcaster, pushed = _pump()
    other = {"success": False, "errors": ["OSError('no meminfo')"], "data": None}
    broadcaster._broadcast_system_info({**GOOD_SLOW, "Uptime": FAILED, "Memory": other, "Version": FAILED})
    assert pushed == [_error("system-info", "ConfigSessionError('Invalid command')\nOSError('no meminfo')")]


def test_unconfigured_features_get_their_empty_payloads():
    broadcaster, pushed = _pump()
    broadcaster._push_unconfigured()
    assert pushed == []  # no config read yet

    broadcaster._vrrp_configured = False
    broadcaster._bgp_configured = False
    broadcaster._ipsec_configured = False
    broadcaster._openvpn_configured = False
    broadcaster._openvpn_payload = {"servers": [{"interface": "vtun0"}], "clients": [], "site_to_site": []}
    broadcaster._push_unconfigured()
    by_type = {event["type"]: event["data"] for event in pushed}
    assert by_type["vrrp-status"] == {"groups": [], "total": 0}
    assert by_type["bgp-status"] == {"address_families": [], "total_peers": 0, "established_peers": 0}
    assert by_type["ipsec-status"] == {"tunnels": [], "total": 0, "up": 0, "down": 0}
    assert by_type["openvpn-status"] == {"servers": [], "clients": [], "site_to_site": []}
    assert broadcaster._openvpn_payload is None

    pushed.clear()
    broadcaster._vrrp_configured = True
    broadcaster._bgp_configured = True
    broadcaster._ipsec_configured = True
    broadcaster._openvpn_configured = True
    broadcaster._push_unconfigured()
    assert pushed == []


def test_wireguard_unconfigured_is_an_empty_card():
    async def scenario():
        broadcaster, pushed = _pump()
        broadcaster._handle_wg_cycle()
        assert pushed == []  # no config read yet

        broadcaster._wireguard_config = _wg_config()
        broadcaster._last_wg_status = {_wg_alias("wg0"): _ok("old")}
        broadcaster._wg_task = asyncio.create_task(asyncio.sleep(60))
        broadcaster._handle_wg_cycle()
        assert pushed == [{"type": "wireguard-peers", "data": {"interfaces": [], "total": 0}}]
        assert broadcaster._last_wg_status == {}
        assert broadcaster._wg_task is None

    asyncio.run(scenario())


def test_wireguard_failed_status_fetch_keeps_the_last_good_summary():
    async def scenario():
        broadcaster, pushed = _pump()
        broadcaster._wireguard_config = _wg_config("wg0")
        broadcaster._last_wg_status = {_wg_alias("wg0"): _ok(_summary(PUBKEY))}
        broadcaster._last_wg_query_time = asyncio.get_event_loop().time()

        async def failed():
            return None

        broadcaster._wg_task = asyncio.create_task(failed())
        await broadcaster._wg_task
        broadcaster._handle_wg_cycle()
        assert broadcaster._last_wg_status == {_wg_alias("wg0"): _ok(_summary(PUBKEY))}
        assert pushed[-1]["data"]["interfaces"][0]["peers"][0]["latest_handshake_seconds"] == 90
        assert broadcaster._wg_task is None

    asyncio.run(scenario())


def test_wireguard_partial_result_keeps_the_other_interface_and_drops_removed_ones():
    async def scenario():
        broadcaster, pushed = _pump()
        broadcaster._wireguard_config = _wg_config("wg0", "wg1")
        broadcaster._last_wg_status = {
            _wg_alias("wg0"): _ok(_summary(PUBKEY)),
            _wg_alias("gone"): _ok(_summary(PUBKEY)),
        }
        broadcaster._last_wg_query_time = asyncio.get_event_loop().time()

        async def only_wg1():
            return {_wg_alias("wg1"): _ok(_summary(OTHER_KEY, "5 minutes ago"))}

        broadcaster._wg_task = asyncio.create_task(only_wg1())
        await broadcaster._wg_task
        broadcaster._handle_wg_cycle()
        assert set(broadcaster._last_wg_status) == {_wg_alias("wg0"), _wg_alias("wg1")}
        statuses = [iface["peers"][0]["status"] for iface in pushed[-1]["data"]["interfaces"]]
        assert statuses == ["connected", "idle"]

    asyncio.run(scenario())


def test_wireguard_cycle_starts_the_summary_fetch_for_configured_interfaces(monkeypatch):
    async def scenario():
        broadcaster, _pushed = _pump()
        broadcaster._wireguard_config = _wg_config("wg0", "wg1")
        started = []

        async def fetch(service, names):
            started.append(list(names))
            return {}

        monkeypatch.setattr(pump, "_fetch_gql_wg_status", fetch)
        broadcaster._handle_wg_cycle()
        task = broadcaster._wg_task
        assert task is not None
        await task
        assert started == [["wg0", "wg1"]]

    asyncio.run(scenario())


@pytest.mark.parametrize("handler, attr", [("_handle_wg_cycle", "_wg_task"), ("_handle_openvpn_cycle", "_openvpn_task")])
def test_a_cancelled_task_does_not_kill_the_pump(handler, attr):
    async def scenario():
        broadcaster, pushed = _pump()
        broadcaster._wireguard_config = _wg_config("wg0")
        broadcaster._last_wg_query_time = asyncio.get_event_loop().time()
        broadcaster._last_openvpn_query_time = asyncio.get_event_loop().time()
        task = asyncio.create_task(asyncio.sleep(60))
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass  # Setup: only a cancelled task is needed.
        setattr(broadcaster, attr, task)
        # CancelledError is a BaseException; it must not escape the handler.
        getattr(broadcaster, handler)()
        assert getattr(broadcaster, attr) is None
        assert not any(event["type"] == "error" for event in pushed)

    asyncio.run(scenario())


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

        good = {"servers": [{"interface": "vtun0"}], "clients": [], "site_to_site": []}
        broadcaster._openvpn_payload = good
        broadcaster._openvpn_task = asyncio.create_task(failed())
        await broadcaster._openvpn_task
        broadcaster._handle_openvpn_cycle()
        assert pushed == [{"type": "openvpn-status", "data": good}]

    asyncio.run(scenario())


def test_wireguard_status_fetch_drops_failed_interfaces(monkeypatch):
    _client(monkeypatch, {"data": {"WGStatus_wg0": _ok("peer: x\n"), "WGStatus_wg1": FAILED}})
    result = asyncio.run(pump._fetch_gql_wg_status(_Service(), ["wg0", "wg1"]))
    assert result == {"WGStatus_wg0": _ok("peer: x\n")}


@pytest.mark.parametrize(
    "body, expected",
    [
        ({"data": {"FirewallStatistics": FAILED}}, None),
        ({"data": {"FirewallStatistics": {"data": {"result": "text"}}}}, None),
        ({"errors": [{"message": "boom"}], "data": None}, None),
        ({"data": {"FirewallStatistics": _ok("")}}, ""),
        ({"data": {"FirewallStatistics": _ok("ipv4 Firewall \"forward filter\"\n")}}, "ipv4 Firewall \"forward filter\"\n"),
    ],
)
def test_firewall_statistics_failed_show_is_none(monkeypatch, body, expected):
    _client(monkeypatch, body)
    assert asyncio.run(fetch_firewall_statistics_text(_Service())) == expected


@pytest.mark.parametrize("body", [{"errors": [{"message": "boom"}], "data": None}, {}])
def test_status_fetches_without_data_are_a_miss(monkeypatch, body):
    _client(monkeypatch, body)
    assert asyncio.run(pump._fetch_gql_wg_status(_Service(), ["wg0"])) is None
    assert asyncio.run(pump._fetch_gql_transceivers(_Service(), ["eth0"])) is None
    assert asyncio.run(pump._fetch_gql_openvpn_status(_Service())) is None


def _run_cycles(broadcaster, count, monkeypatch):
    """Drive ``_run`` for ``count`` cycles (the harness in test_dashboard_live_fetch)."""
    calls = {"n": 0}

    async def sleep(_seconds):
        calls["n"] += 1
        if calls["n"] >= count:
            broadcaster._subscribers.clear()

    monkeypatch.setattr(pump.asyncio, "sleep", sleep)
    asyncio.run(broadcaster._run())


def test_slow_cycle_gates_come_from_the_config_read(monkeypatch):
    service = _Service()
    service.full_config = {"interfaces": {"ethernet": {"eth0": {}}}}
    broadcaster = pump.DeviceDataBroadcaster("instance", service=service)
    queue: asyncio.Queue = asyncio.Queue(maxsize=64)
    broadcaster._subscribers.append((queue, frozenset()))
    seen = {}

    async def fetch(service, **kwargs):
        seen.update(kwargs)
        return GOOD_SLOW

    monkeypatch.setattr(pump, "_fetch_graphql_dashboard", fetch)
    _run_cycles(broadcaster, 1, monkeypatch)
    events = []
    while not queue.empty():
        events.append(queue.get_nowait())
    assert seen["include_vrrp"] is False
    assert seen["include_bgp"] is False
    assert seen["include_ipsec"] is False
    by_type = {event["type"]: event["data"] for event in events}
    assert by_type["wireguard-peers"] == {"interfaces": [], "total": 0}
    assert by_type["vrrp-status"] == {"groups": [], "total": 0}
    assert by_type["openvpn-status"] == {"servers": [], "clients": [], "site_to_site": []}


def test_slow_cycle_without_a_config_read_pushes_no_feature_payload(monkeypatch):
    class Unreadable(_Service):
        def get_full_config(self, refresh=False):
            raise RuntimeError("device down")

    broadcaster = pump.DeviceDataBroadcaster("instance", service=Unreadable())
    queue: asyncio.Queue = asyncio.Queue(maxsize=64)
    broadcaster._subscribers.append(
        (queue, frozenset({"pppoe-sessions", "transceiver-health", "firewall-statistics"}))
    )
    started = []

    async def fetch(service, **kwargs):
        return GOOD_SLOW

    def never(name):
        async def fetcher(*_args, **_kwargs):
            started.append(name)
            return None

        return fetcher

    monkeypatch.setattr(pump, "_fetch_graphql_dashboard", fetch)
    monkeypatch.setattr(pump, "load_pppoe_sessions", never("pppoe"))
    monkeypatch.setattr(pump, "_fetch_gql_transceivers", never("transceiver"))
    monkeypatch.setattr(pump, "fetch_firewall_statistics_text", never("firewall"))
    _run_cycles(broadcaster, 1, monkeypatch)
    types = set()
    while not queue.empty():
        types.add(queue.get_nowait()["type"])
    assert types.isdisjoint({
        "wireguard-peers", "vrrp-status", "bgp-status", "ipsec-status", "openvpn-status",
        "pppoe-sessions", "transceiver-health", "firewall-statistics",
    })
    assert started == []
    assert broadcaster._pppoe_task is None
    assert broadcaster._transceiver_task is None
    assert broadcaster._firewall_task is None


def test_firewall_statistics_reply_waits_for_the_zone_chains():
    async def scenario():
        broadcaster, pushed = _pump()

        async def text():
            return ""

        broadcaster._firewall_task = asyncio.create_task(text())
        await broadcaster._firewall_task
        broadcaster._handle_firewall_cycle(start=False)
        assert pushed == []  # zone chains never read

        broadcaster._zone_chains = {"ipv4": {"ZONE-A"}, "ipv6": set()}
        broadcaster._firewall_task = asyncio.create_task(text())
        await broadcaster._firewall_task
        broadcaster._handle_firewall_cycle(start=False)
        assert pushed[-1]["data"]["zone_chains"] == {"ipv4": ["ZONE-A"], "ipv6": []}

    asyncio.run(scenario())


def test_stream_looks_up_the_pump_where_it_subscribes():
    """A pump looked up before an await can be dropped by its last viewer leaving."""
    tree = ast.parse((ROOT / "routers/show.py").read_text())
    stream = next(n for n in tree.body if isinstance(n, ast.AsyncFunctionDef) and n.name == "dashboard_stream")
    generator = next(n for n in ast.walk(stream) if isinstance(n, ast.AsyncFunctionDef) and n.name == "event_generator")

    def calls(node):
        return [c for c in ast.walk(node) if isinstance(c, ast.Call) and getattr(c.func, "id", None) == "_get_broadcaster"]

    assert len(calls(stream)) == 1
    assert len(calls(generator)) == 1


# ---------------------------------------------------------------------------
# REST hardware route: a failed Show is a 502
# ---------------------------------------------------------------------------


def _hardware_route(monkeypatch, gql):
    async def allow(request, feature):
        return None

    async def fetch(service):
        return gql

    monkeypatch.setattr(show_router, "require_read_permission", allow)
    monkeypatch.setattr(show_router, "get_live_vyos_service", lambda request: _Service())
    monkeypatch.setattr(show_router, "_fetch_graphql_hardware", fetch)
    return asyncio.run(show_router.get_hardware_sensors(cast(Request, SimpleNamespace())))


@pytest.mark.parametrize("gql", [None, {"HardwareSensors": FAILED}, {}])
def test_hardware_route_failed_read_is_502(monkeypatch, gql):
    with pytest.raises(HTTPException) as exc:
        _hardware_route(monkeypatch, gql)
    assert exc.value.status_code == 502
    assert exc.value.detail == "Unable to read hardware sensors"


def test_hardware_route_returns_the_parsed_sensors(monkeypatch):
    result = _hardware_route(monkeypatch, {"HardwareSensors": _ok("No sensors found\n")})
    assert result["sensors"] == []
