"""Transceiver DDM: physical-port-only sweep and dashboard SSE channel.

Covers the two faults this change fixes:

1. The Digital Diagnostic Monitoring card listed VLAN sub-interfaces, which have
   no transceiver of their own (``ethtool --module-info eth0.100`` -> "No such
   device" on the lab).
2. The card polled REST on its own ``setInterval`` instead of riding the shared
   dashboard SSE stream like every other live card.
"""

import asyncio
import json

import pytest

from transceiver_status import (
    TRANSCEIVER_MAX_PORTS,
    build_transceiver_status,
    physical_ethernet_interfaces,
    transceiver_alias,
    transceiver_fetch_timeout,
    transceiver_gql_fields,
)
from dashboard_broadcaster import DeviceDataBroadcaster, _STREAM_INTERESTS
from vyos_mappers.interfaces.catalog_versions import get_interface_catalog_mapper


# ---------------------------------------------------------------------------
# Physical ports only
# ---------------------------------------------------------------------------

# Shape of `show configuration` for a box whose ports carry 802.1q, QinQ
# service and QinQ customer VLANs. Only eth0/eth1 are physical.
CONFIG_WITH_VLANS = {
    "interfaces": {
        "ethernet": {
            "eth1": {
                "address": ["10.0.1.1/24"],
                "vif": {"100": {"address": ["10.0.100.1/24"]}, "200": {}},
            },
            "eth0": {
                "vif-s": {
                    "10": {
                        "vif-c": {"20": {"description": "customer"}},
                    }
                },
            },
        },
        "bonding": {"bond0": {"vif": {"30": {}}}},
        "wireguard": {"wg0": {}},
    }
}


def test_only_physical_ethernet_ports_are_swept():
    assert physical_ethernet_interfaces(CONFIG_WITH_VLANS) == ["eth0", "eth1"]


def test_vlan_sub_interfaces_never_appear_in_the_sweep():
    swept = physical_ethernet_interfaces(CONFIG_WITH_VLANS)
    assert not any("." in name for name in swept)
    for vlan in ("eth1.100", "eth1.200", "eth0.10", "eth0.10.20"):
        assert vlan not in swept


def test_non_ethernet_interface_types_are_not_swept():
    swept = physical_ethernet_interfaces(CONFIG_WITH_VLANS)
    assert "bond0" not in swept
    assert "wg0" not in swept


@pytest.mark.parametrize("config", [None, {}, {"interfaces": {}}, {"interfaces": {"ethernet": None}}])
def test_missing_or_empty_config_yields_no_ports(config):
    assert physical_ethernet_interfaces(config) == []


# ---------------------------------------------------------------------------
# GraphQL field building
# ---------------------------------------------------------------------------


def _catalog(version="1.4"):
    return get_interface_catalog_mapper(version)


def test_gql_fields_query_only_the_named_physical_ports():
    fields = transceiver_gql_fields(json.dumps("secret-key"), ["eth0", "eth1"], _catalog())
    assert len(fields) == 2
    joined = " ".join(fields)
    assert '["interfaces", "ethernet", "eth0", "transceiver"]' in joined
    assert '["interfaces", "ethernet", "eth1", "transceiver"]' in joined
    # The API key is JSON-encoded exactly once by the caller.
    assert joined.count('"secret-key"') == 2
    # A failed Show must be told apart from empty output.
    assert all(field.endswith("{ success errors data { result } }") for field in fields)


def test_gql_fields_are_capped_so_a_high_port_count_cannot_run_away():
    names = [f"eth{i}" for i in range(TRANSCEIVER_MAX_PORTS + 25)]
    assert len(transceiver_gql_fields(json.dumps("k"), names, _catalog())) == TRANSCEIVER_MAX_PORTS


def test_no_fields_for_an_empty_port_list():
    assert transceiver_gql_fields(json.dumps("k"), [], _catalog()) == []


def test_fetch_timeout_scales_with_port_count():
    # A 2-port lab VM and a 48-port switch must not share one fixed ceiling.
    assert transceiver_fetch_timeout(2) == pytest.approx(10.0)
    assert transceiver_fetch_timeout(48) > transceiver_fetch_timeout(8)
    # Capped by the same port ceiling as the query itself.
    assert transceiver_fetch_timeout(10_000) == transceiver_fetch_timeout(TRANSCEIVER_MAX_PORTS)


# ---------------------------------------------------------------------------
# Payload building
# ---------------------------------------------------------------------------

# Real text shape from `show interfaces ethernet <n> transceiver`.
SFP_OUTPUT = """Identifier: SFP+
Vendor name: Acme
Vendor PN: OPT-10G
Vendor SN: ABC123
Module temperature: 31.2 C
TX optical power: -2.1 dBm
Alarm flags: None
Warning flags: Rx power low
"""


def _gql_for(ports):
    return {
        transceiver_alias(name): {"success": True, "errors": None, "data": {"result": text}}
        for name, text in ports.items()
    }


def test_payload_is_built_per_physical_port():
    gql = _gql_for({"eth0": SFP_OUTPUT, "eth1": "Transceiver: not present"})
    payload = build_transceiver_status(gql, ["eth0", "eth1"])

    assert payload["total"] == 2
    assert [p["interface"] for p in payload["interfaces"]] == ["eth0", "eth1"]

    eth0 = payload["interfaces"][0]
    assert eth0["transceiver"] == "SFP+"
    assert eth0["vendor"] == "Acme"
    assert eth0["warnings"] == ["Rx power low"]
    assert eth0["alarms"] == []
    assert eth0["measurements"]["temperature"]["value"] == "31.2 C"

    assert payload["interfaces"][1]["present"] is False


def test_payload_omits_raw_ethtool_text():
    # `raw` is unrendered and would be re-sent to every subscriber each sweep.
    payload = build_transceiver_status(_gql_for({"eth0": SFP_OUTPUT}), ["eth0"])
    assert "raw" not in payload["interfaces"][0]


def test_sse_payload_marks_unsupported_eeprom_without_raw():
    # The dashboard card has no raw text. Copper must be carried by unsupported.
    payload = build_transceiver_status(
        _gql_for({"eth2": "netlink error: Operation not supported"}),
        ["eth2"],
    )
    port = payload["interfaces"][0]
    assert port["unsupported"] is True
    assert port["read_error"] is False
    assert port["present"] is False
    assert "raw" not in port

    empty = build_transceiver_status(_gql_for({"eth3": "Transceiver: not present"}), ["eth3"])
    cage = empty["interfaces"][0]
    assert cage["unsupported"] is False
    assert cage["present"] is False
    assert "raw" not in cage

    wrapped = build_transceiver_status(_gql_for({"eth0": "Invalid command: [ethtool]"}), ["eth0"])
    old = wrapped["interfaces"][0]
    assert old["unsupported"] is False
    assert old["read_error"] is True
    assert old["present"] is False
    assert "raw" not in old
    io = build_transceiver_status(_gql_for({"eth1": "netlink error: Input/output error"}), ["eth1"])
    failed = io["interfaces"][0]
    assert failed["unsupported"] is False
    assert failed["read_error"] is True
    assert "raw" not in failed


def test_missing_failed_or_non_string_alias_is_a_read_error():
    # A failed Show is not an empty cage: the card must say the read failed.
    gql = {
        transceiver_alias("eth1"): {"success": True, "data": {"result": {"unexpected": "shape"}}},
        transceiver_alias("eth2"): {
            "success": False,
            "errors": ["ConfigSessionError('Invalid command')"],
            "data": None,
        },
    }
    payload = build_transceiver_status(gql, ["eth0", "eth1", "eth2"])
    assert [p["interface"] for p in payload["interfaces"]] == ["eth0", "eth1", "eth2"]
    for port in payload["interfaces"]:
        assert port["transceiver"] is None
        assert port["present"] is False
        assert port["read_error"] is True
        assert port["unsupported"] is False


# ---------------------------------------------------------------------------
# SSE channel wiring
# ---------------------------------------------------------------------------


def test_transceiver_health_is_a_recognised_stream_interest():
    assert "transceiver-health" in _STREAM_INTERESTS


def test_sweep_does_not_start_without_a_subscriber_interest():
    broadcaster = DeviceDataBroadcaster("instance", service=object())
    broadcaster._transceiver_interfaces = ["eth0"]
    broadcaster._handle_transceiver_cycle(start=True)
    assert broadcaster._transceiver_task is None


def test_sweep_reports_no_ports_without_starting_a_fetch():
    broadcaster = DeviceDataBroadcaster("instance", service=object())
    pushed = []
    broadcaster._push_to_all = lambda event: pushed.append(event)
    broadcaster._subscribers.append((asyncio.Queue(), frozenset({"transceiver-health"})))
    broadcaster._transceiver_interfaces = []

    async def scenario():
        broadcaster._handle_transceiver_cycle(start=True)

    asyncio.run(scenario())
    assert broadcaster._transceiver_task is None
    assert pushed == [{"type": "transceiver-health", "data": {"interfaces": [], "total": 0}}]


def test_sweep_starts_once_and_is_not_restarted_every_cycle(monkeypatch):
    async def scenario():
        broadcaster = DeviceDataBroadcaster("instance", service=object())
        broadcaster._subscribers.append((asyncio.Queue(), frozenset({"transceiver-health"})))
        broadcaster._transceiver_interfaces = ["eth0", "eth1"]

        started = []

        async def fake_fetch(service, interfaces):
            started.append(list(interfaces))
            await asyncio.sleep(60)

        monkeypatch.setattr("dashboard_broadcaster._fetch_gql_transceivers", fake_fetch)
        broadcaster._handle_transceiver_cycle(start=True)
        await asyncio.sleep(0)
        # The 3 s loop ticks again while the sweep is still in flight.
        broadcaster._handle_transceiver_cycle(start=True)
        broadcaster._handle_transceiver_cycle(start=True)
        await asyncio.sleep(0)
        assert started == [["eth0", "eth1"]]
        assert broadcaster._transceiver_task is not None
        broadcaster._transceiver_task.cancel()

    asyncio.run(scenario())


def test_completed_sweep_pushes_the_channel_event():
    async def scenario():
        broadcaster = DeviceDataBroadcaster("instance", service=object())
        pushed = []
        broadcaster._push_to_all = lambda event: pushed.append(event)
        broadcaster._transceiver_pending = ["eth0"]

        async def done():
            return _gql_for({"eth0": SFP_OUTPUT})

        broadcaster._transceiver_task = asyncio.create_task(done())
        await broadcaster._transceiver_task
        broadcaster._handle_transceiver_cycle(start=False)

        assert len(pushed) == 1
        assert pushed[0]["type"] == "transceiver-health"
        assert pushed[0]["data"]["interfaces"][0]["interface"] == "eth0"
        assert broadcaster._transceiver_task is None

    asyncio.run(scenario())


def test_failed_sweep_keeps_the_last_snapshot():
    async def scenario():
        broadcaster = DeviceDataBroadcaster("instance", service=object())
        pushed = []
        broadcaster._push_to_all = lambda event: pushed.append(event)
        broadcaster._transceiver_pending = ["eth0"]

        async def failed():
            return None  # _fetch_gql_transceivers signals a miss with None

        broadcaster._transceiver_task = asyncio.create_task(failed())
        await broadcaster._transceiver_task
        broadcaster._handle_transceiver_cycle(start=False)

        assert pushed == []
        assert broadcaster._transceiver_task is None

    asyncio.run(scenario())


def test_cancelled_sweep_does_not_kill_the_shared_loop():
    async def scenario():
        broadcaster = DeviceDataBroadcaster("instance", service=object())
        task = asyncio.create_task(asyncio.sleep(60))
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass  # Setup: we only need a cancelled task.
        broadcaster._transceiver_task = task
        # CancelledError is a BaseException; a bare `except Exception` here
        # would let it escape and take the broadcaster down for every client.
        broadcaster._handle_transceiver_cycle(start=False)
        assert broadcaster._transceiver_task is None

    asyncio.run(scenario())


def test_unsubscribing_the_last_interested_viewer_cancels_the_sweep():
    async def scenario():
        broadcaster = DeviceDataBroadcaster("instance", service=object())
        queue = asyncio.Queue()
        other = asyncio.Queue()
        broadcaster._subscribers.append((queue, frozenset({"transceiver-health"})))
        broadcaster._subscribers.append((other, frozenset()))
        broadcaster._transceiver_task = asyncio.create_task(asyncio.sleep(60))

        broadcaster.unsubscribe(queue)
        assert broadcaster._transceiver_task is None
        assert broadcaster._subscribers == [(other, frozenset())]

    asyncio.run(scenario())
