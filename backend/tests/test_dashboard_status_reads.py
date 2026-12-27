"""BGP, IPsec and OpenVPN dashboard reads, and a pump whose instance was edited.

The three typed ops go through ``gql_show`` like every other dashboard read: a
refused read keeps the card's last snapshot and sends the router's text on the
card's channel. The op answers are the ones both labs give.
"""

import asyncio
from types import SimpleNamespace
from typing import Any, cast

import pytest
from fastapi import HTTPException, Request

import dashboard_broadcaster as pump
import routers.ipsec.ipsec as ipsec_router
from bgp_status import bgp_gql_fields, build_bgp_status
from gql_show import gql_errors, op_reported, op_unconfigured
from ipsec_status import build_ipsec_status, empty_ipsec_status, ipsec_gql_fields
from openvpn_status import build_openvpn_status, openvpn_gql_fields
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.bgp import BgpMapper
from vyos_mappers.interfaces.openvpn import OpenvpnInterfaceMapper
from vyos_mappers.ipsec import IPSecMapper

VERSIONS = ["1.4", "2026.09.23-0027-rolling"]
SELECTION = "{ success errors op_mode_error { name message } data { result } }"


def _ok(result) -> dict:
    return {"success": True, "errors": None, "op_mode_error": None, "data": {"result": result}}


def _refused(name: str, message: str) -> dict:
    return {
        "success": False,
        "errors": ["op_mode_error"],
        "op_mode_error": {"name": name, "message": message},
        "data": None,
    }


# 1.4 with no IPsec running.
NOT_RUNNING = _refused("UnconfiguredSubsystem", "IPsec not initialized")
BROKEN = _refused("InternalError", 'Expected "OpenVPN CLIENT LIST"')
CRASHED = {"success": False, "errors": ["KeyError('peers')"], "op_mode_error": None, "data": None}

IPSEC_UP = {
    "tunnels": [{
        "name": "peer50-tunnel-0", "state": "down", "local_ts": ["10.150.0.0/24"], "remote_ts": ["10.20.20.0/24"],
        "dpd_action": "none", "close_action": "none", "sa": {}, "esp_proposal": {},
    }],
    "total": 1, "down": 1, "up": 0,
}
BGP_UP = {"ipv4_unicast": {"as": 65001, "peers": {"192_0_2_1": {"id_type": "ipv4", "state": "Established"}}}}
OPENVPN_UP = {
    "OpenvpnServer": _ok([{"intf": "vtun0", "mode": "server", "clients": [{"name": "alice"}]}]),
    "OpenvpnClient": _ok([]),
    "OpenvpnS2S": _ok([{"intf": "vtun1"}]),
}


@pytest.mark.parametrize("version", VERSIONS)
def test_the_fields_read_the_mappers_op_with_the_shared_selection(version):
    bgp = cast(BgpMapper, CommandMapperRegistry.get_mapper("bgp", version))
    ipsec = cast(IPSecMapper, CommandMapperRegistry.get_mapper("ipsec", version))
    openvpn = cast(OpenvpnInterfaceMapper, CommandMapperRegistry.get_mapper("interface_openvpn", version))
    assert bgp_gql_fields('"k"', bgp) == [f'Bgp: ShowSummaryBgp(data: {{key: "k"}}) {SELECTION}']
    assert ipsec_gql_fields('"k"', ipsec) == [
        f'IpsecSummary: ShowConnectionsSummaryIpsec(data: {{key: "k"}}) {SELECTION}'
    ]
    # The mode is a GraphQL enum: both labs refuse it in quotes.
    assert openvpn_gql_fields('"k"', openvpn) == [
        f'OpenvpnServer: ShowOpenvpn(data: {{key: "k", mode: server}}) {SELECTION}',
        f'OpenvpnClient: ShowOpenvpn(data: {{key: "k", mode: client}}) {SELECTION}',
        f'OpenvpnS2S: ShowOpenvpn(data: {{key: "k", mode: site_to_site}}) {SELECTION}',
    ]


def test_every_op_name_comes_from_the_registered_mapper(monkeypatch):
    class TaggedBgp(BgpMapper):
        def get_summary_op(self):
            return "TaggedBgp"

    class TaggedIpsec(IPSecMapper):
        def get_connections_summary_op(self):
            return "TaggedIpsec"

    class TaggedOpenvpn(OpenvpnInterfaceMapper):
        def get_status_op(self):
            return "TaggedOpenvpn"

    monkeypatch.setitem(CommandMapperRegistry._features, "bgp", TaggedBgp)
    monkeypatch.setitem(CommandMapperRegistry._features, "ipsec", TaggedIpsec)
    monkeypatch.setitem(CommandMapperRegistry._features, "interface_openvpn", TaggedOpenvpn)
    query = pump._build_gql_payload("k", "1.4", include_bgp=True, include_ipsec=True)["query"]
    assert "Bgp: TaggedBgp(" in query
    assert "IpsecSummary: TaggedIpsec(" in query

    posted = _posted(monkeypatch, {"data": OPENVPN_UP})
    assert asyncio.run(pump._fetch_gql_openvpn_status(_Service())) == OPENVPN_UP
    assert "OpenvpnServer: TaggedOpenvpn(" in posted[0]


def test_the_op_error_text_stands_for_its_marker():
    gql = {"A": NOT_RUNNING, "B": CRASHED, "C": _refused("Error", "")}
    assert gql_errors(gql, "A") == "IPsec not initialized"
    assert gql_errors(gql, "B") == "KeyError('peers')"
    assert gql_errors(gql, "C") == ""
    assert [op_reported(gql, alias) for alias in "ABCD"] == [True, False, True, False]
    assert [op_unconfigured(gql, alias) for alias in "ABCD"] == [True, False, False, False]


def test_good_answers_build_the_payloads():
    ipsec = build_ipsec_status({"IpsecSummary": _ok(IPSEC_UP)})
    assert ipsec is not None
    assert (ipsec["total"], ipsec["up"], ipsec["down"], ipsec["tunnels"][0]["name"]) == (1, 0, 1, "peer50-tunnel-0")
    bgp = build_bgp_status({"Bgp": _ok(BGP_UP)})
    assert bgp is not None
    assert (bgp["total_peers"], bgp["established_peers"]) == (1, 1)
    assert bgp["address_families"][0]["peers"][0]["neighbor"] == "192.0.2.1"
    # BGP with no neighbor in the default VRF is a good, empty answer (both labs).
    assert build_bgp_status({"Bgp": _ok({})}) == {"address_families": [], "total_peers": 0, "established_peers": 0}
    openvpn = build_openvpn_status(OPENVPN_UP)
    assert openvpn is not None
    assert openvpn["servers"][0]["clients"][0]["name"] == "alice"
    assert openvpn["clients"] == []
    assert (openvpn["site_to_site"][0]["interface"], openvpn["site_to_site"][0]["mode"]) == ("vtun1", "site_to_site")


@pytest.mark.parametrize("node", [CRASHED, BROKEN, None, _ok(None)])
def test_a_failed_read_builds_no_payload(node):
    assert build_bgp_status({"Bgp": node}) is None
    assert build_ipsec_status({"IpsecSummary": node}) is None
    for alias in OPENVPN_UP:
        assert build_openvpn_status({**OPENVPN_UP, alias: node}) is None
    assert build_bgp_status(None) is None and build_ipsec_status(None) is None and build_openvpn_status(None) is None


def test_strongswan_that_does_not_run_has_no_tunnels():
    assert build_ipsec_status({"IpsecSummary": NOT_RUNNING}) == empty_ipsec_status()


# ---------------------------------------------------------------------------
# Pump
# ---------------------------------------------------------------------------


class _Service:
    def __init__(self, host="a.lab", key="k-old", tree=None, instance_id="inst"):
        self.config = SimpleNamespace(
            instance_id=instance_id, hostname=host, apikey=key, protocol="https", port=443, verify=False
        )
        self.retired = False
        self.tree = tree if tree is not None else {}

    def get_version(self):
        return "1.5"

    def get_full_config(self, refresh=False):
        return self.tree


def _posted(monkeypatch, body) -> list:
    queries: list = []

    class Client:
        def __init__(self, *_args, **_kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_exc):
            return False

        async def post(self, _url, json, auth):
            queries.append(json["query"])
            return SimpleNamespace(status_code=200, json=lambda: body)

    monkeypatch.setattr(pump.httpx, "AsyncClient", Client)
    return queries


def _pump(service=None):
    broadcaster = pump.DeviceDataBroadcaster("inst", service or _Service())
    pushed: list = []
    broadcaster._push_to_all = lambda event: pushed.append(event)
    return broadcaster, pushed


def _error(channel, message):
    return {"type": "error", "data": {"channel": channel, "message": message}}


def test_a_refused_read_sends_the_routers_text_on_its_channel():
    broadcaster, pushed = _pump()
    broadcaster._broadcast_bgp({"Bgp": CRASHED})
    broadcaster._broadcast_ipsec({"IpsecSummary": BROKEN})
    broadcaster._broadcast_ipsec({"IpsecSummary": NOT_RUNNING})
    broadcaster._broadcast_bgp({})
    assert pushed == [
        _error("bgp-status", "KeyError('peers')"),
        _error("ipsec-status", 'Expected "OpenVPN CLIENT LIST"'),
        {"type": "ipsec-status", "data": empty_ipsec_status()},
        _error("bgp-status", ""),
    ]


def test_a_refused_openvpn_mode_stops_the_snapshot_until_the_next_good_read():
    async def scenario():
        broadcaster, pushed = _pump()

        async def answer(gql):
            return gql

        async def collect(gql):
            pushed.clear()
            broadcaster._last_openvpn_query_time = asyncio.get_running_loop().time()
            broadcaster._openvpn_task = asyncio.create_task(answer(gql))
            await broadcaster._openvpn_task
            broadcaster._handle_openvpn_cycle()
            broadcaster._last_openvpn_query_time = asyncio.get_running_loop().time()
            broadcaster._handle_openvpn_cycle()
            return [event["type"] for event in pushed]

        assert await collect(OPENVPN_UP) == ["openvpn-status", "openvpn-status"]
        # Sent again, the old snapshot would clear the error the card shows.
        assert await collect({**OPENVPN_UP, "OpenvpnClient": BROKEN, "OpenvpnS2S": BROKEN}) == ["error"]
        assert pushed == [_error("openvpn-status", 'Expected "OpenVPN CLIENT LIST"')]
        assert await collect(OPENVPN_UP) == ["openvpn-status", "openvpn-status"]
        # A request that got no answer is a missed poll.
        assert await collect(None) == ["openvpn-status", "openvpn-status"]

    asyncio.run(scenario())


# ---------------------------------------------------------------------------
# An edited instance: the pump leaves the retired service
# ---------------------------------------------------------------------------

OLD_TREE = {"interfaces": {"openvpn": {"vtun0": {}}}, "protocols": {"bgp": {"system-as": "1"}}}


def _run(broadcaster, monkeypatch, steps):
    """Drive ``_run``; ``steps[i]`` runs in place of the pause after the i-th cycle."""
    pending = list(steps)

    async def sleep(_seconds):
        pending.pop(0)()
        if not pending:
            broadcaster._subscribers.clear()

    monkeypatch.setattr(pump.asyncio, "sleep", sleep)
    broadcaster._subscribers.append((asyncio.Queue(maxsize=256), frozenset()))
    asyncio.run(broadcaster._run())


def _fetches(monkeypatch, during=lambda kind, service: None) -> list:
    sent: list = []

    def fetch(kind):
        async def fetcher(service, **_kwargs):
            sent.append((kind, service.config.hostname, service.config.apikey))
            during(kind, service)
            return {"InterfaceCounters": _ok([]), "from": service.config.hostname}

        return fetcher

    async def openvpn(service):
        sent.append(("openvpn", service.config.hostname, service.config.apikey))
        return None

    monkeypatch.setattr(pump, "_fetch_graphql_dashboard", fetch("slow"))
    monkeypatch.setattr(pump, "_fetch_graphql_fast", fetch("fast"))
    monkeypatch.setattr(pump, "_fetch_gql_openvpn_status", openvpn)
    return sent


def test_nothing_is_sent_with_a_retired_service_and_the_new_one_starts_over(monkeypatch):
    old, new = _Service(tree=OLD_TREE), _Service("b.lab", "k-new")
    registered: list = []
    monkeypatch.setattr(pump, "cached_session_service", lambda key: registered[-1] if registered else None)
    broadcaster, _pushed = _pump(old)
    sent = _fetches(monkeypatch)

    def retire():
        old.retired = True

    gates: list = []
    _run(broadcaster, monkeypatch, [
        lambda: gates.append((broadcaster._openvpn_configured, broadcaster._bgp_configured)),
        retire,
        lambda: None,  # no request built the new service yet
        lambda: registered.append(new),
        lambda: gates.append((broadcaster._openvpn_configured, broadcaster._bgp_configured)),
        lambda: None,
    ])

    queries = [entry for entry in sent if entry[0] != "openvpn"]
    # The new service begins with the slow read, which reads its config first.
    assert queries == [
        ("slow", "a.lab", "k-old"), ("fast", "a.lab", "k-old"), ("slow", "b.lab", "k-new"), ("fast", "b.lab", "k-new"),
    ]
    assert gates == [(True, True), (False, False)]


def test_an_answer_that_outlives_the_edit_is_dropped(monkeypatch):
    old, new = _Service(), _Service("b.lab", "k-new")
    monkeypatch.setattr(pump, "cached_session_service", lambda key: new)
    broadcaster, pushed = _pump(old)

    def retire_while_answering(_kind, service):
        if service is old:
            old.retired = True

    sent = _fetches(monkeypatch, retire_while_answering)
    counted: list = []
    monkeypatch.setattr(broadcaster, "_broadcast_interface_counters", lambda gql: counted.append(gql["from"]))
    _run(broadcaster, monkeypatch, [lambda: None])
    assert [entry[1] for entry in sent] == ["a.lab", "b.lab"]
    assert counted == ["b.lab"]


def test_the_config_of_the_router_before_the_edit_sets_no_gate(monkeypatch):
    async def scenario():
        old, new = _Service(tree=OLD_TREE), _Service("b.lab", "k-new")
        broadcaster, _pushed = _pump(old)

        async def read(function, **kwargs):
            tree = function(**kwargs)
            old.retired = True
            broadcaster.use_service(new)
            return tree

        monkeypatch.setattr(pump, "run_in_threadpool", read)
        await broadcaster._refresh_config_state()
        assert broadcaster._service is new
        assert broadcaster._openvpn_configured is None

    asyncio.run(scenario())


def test_a_new_viewer_moves_the_pump_off_the_retired_service_only(monkeypatch):
    async def scenario():
        old, new = _Service(), _Service("b.lab", "k-new")
        monkeypatch.setattr(pump, "_broadcasters", {})
        broadcaster = pump._get_broadcaster(old)
        fetches = {}
        for name in ("_wg_task", "_openvpn_task", "_pppoe_task", "_transceiver_task", "_firewall_task"):
            fetches[name] = asyncio.create_task(asyncio.sleep(60))
            setattr(broadcaster, name, fetches[name])

        assert pump._get_broadcaster(new) is broadcaster
        assert broadcaster._service is old  # still in use: not two routers in turn
        old.retired = True
        assert pump._get_broadcaster(old)._service is old
        assert broadcaster._openvpn_task is fetches["_openvpn_task"]

        assert pump._get_broadcaster(new) is broadcaster
        assert broadcaster._service is new
        await asyncio.gather(*fetches.values(), return_exceptions=True)
        assert all(task.cancelled() for task in fetches.values())
        assert all(getattr(broadcaster, name) is None for name in fetches)

        # A request that still holds the old service does not take the pump back.
        assert pump._get_broadcaster(old)._service is new

    asyncio.run(scenario())


# ---------------------------------------------------------------------------
# GET /vyos/vpn/ipsec/status reads the same op
# ---------------------------------------------------------------------------


def _status_route(monkeypatch, node: Any) -> dict:
    async def allow(request, feature):
        return None

    async def answer(service, query):
        assert f'ShowConnectionsSummaryIpsec(data: {{key: "k-old"}}) {SELECTION}' in query
        return {"data": {"IpsecSummary": node}}

    monkeypatch.setattr(ipsec_router, "require_read_permission", allow)
    monkeypatch.setattr(ipsec_router, "get_session_vyos_service", lambda request: _Service())
    monkeypatch.setattr(ipsec_router, "_ipsec_graphql", answer)
    return asyncio.run(ipsec_router.get_ipsec_status(cast(Request, SimpleNamespace())))


def test_the_ipsec_page_reads_the_tunnels(monkeypatch):
    assert _status_route(monkeypatch, _ok(IPSEC_UP))["total"] == 1
    assert _status_route(monkeypatch, NOT_RUNNING) == empty_ipsec_status()


@pytest.mark.parametrize("node, detail", [(CRASHED, "KeyError('peers')"), (None, "Unable to read IPSec status")])
def test_a_failed_ipsec_status_read_is_a_502(monkeypatch, node, detail):
    with pytest.raises(HTTPException) as failed:
        _status_route(monkeypatch, node)
    assert (failed.value.status_code, failed.value.detail) == (502, detail)
