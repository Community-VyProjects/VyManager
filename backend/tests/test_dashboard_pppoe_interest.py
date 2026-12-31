"""Interest gating for the dashboard PPPoE sessions SSE event."""

import asyncio
from typing import cast

import pytest
import requests

from dashboard_broadcaster import DeviceDataBroadcaster, _STREAM_INTERESTS
from pppoe_status import PPPoESessionsUnavailable
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.pppoe_server import PPPoEServerMapper


def test_stream_interests_allowlist():
    assert _STREAM_INTERESTS == frozenset({"pppoe-sessions", "transceiver-health", "firewall-statistics"})


def test_has_interest_false_until_a_viewer_subscribes():
    broadcaster = DeviceDataBroadcaster("instance", service=object())
    assert broadcaster._has_interest("pppoe-sessions") is False

    queue = asyncio.Queue()
    broadcaster._subscribers.append((queue, frozenset({"pppoe-sessions"})))
    assert broadcaster._has_interest("pppoe-sessions") is True

    broadcaster.unsubscribe(queue)
    assert broadcaster._has_interest("pppoe-sessions") is False
    assert broadcaster._subscribers == []


def test_unknown_interest_does_not_enable_pppoe_fetch():
    broadcaster = DeviceDataBroadcaster("instance", service=object())
    queue = asyncio.Queue()
    broadcaster._subscribers.append((queue, frozenset({"not-a-real-interest"})))
    assert broadcaster._has_interest("pppoe-sessions") is False


def test_pppoe_cycle_does_not_start_fetch_without_config_and_interest():
    broadcaster = DeviceDataBroadcaster("instance", service=object())
    broadcaster._pppoe_configured = False
    broadcaster._handle_pppoe_cycle(start=True)
    assert broadcaster._pppoe_task is None

    queue = asyncio.Queue()
    broadcaster._subscribers.append((queue, frozenset({"pppoe-sessions"})))
    broadcaster._handle_pppoe_cycle(start=True)
    assert broadcaster._pppoe_task is None

    broadcaster._pppoe_configured = True
    # No interest after removing the subscriber.
    broadcaster._subscribers = []
    broadcaster._handle_pppoe_cycle(start=True)
    assert broadcaster._pppoe_task is None


def test_pppoe_cycle_emits_empty_snapshot_when_not_configured():
    broadcaster = DeviceDataBroadcaster("instance", service=object())
    pushed = []
    broadcaster._push_to_all = lambda event: pushed.append(event)
    queue = asyncio.Queue()
    broadcaster._subscribers.append((queue, frozenset({"pppoe-sessions"})))
    broadcaster._pppoe_configured = False
    broadcaster._handle_pppoe_cycle(start=True)
    assert broadcaster._pppoe_task is None
    assert pushed == [{"type": "pppoe-sessions", "data": {"sessions": [], "total": 0}}]


def test_unsubscribe_clears_in_flight_pppoe_task():
    async def scenario():
        broadcaster = DeviceDataBroadcaster("instance", service=object())
        queue = asyncio.Queue()
        other = asyncio.Queue()
        broadcaster._subscribers.append((queue, frozenset({"pppoe-sessions"})))
        broadcaster._subscribers.append((other, frozenset()))
        broadcaster._pppoe_task = asyncio.create_task(asyncio.sleep(60))
        broadcaster.unsubscribe(queue)
        assert broadcaster._pppoe_task is None
        assert broadcaster._subscribers == [(other, frozenset())]

    asyncio.run(scenario())


def test_pppoe_cycle_swallows_cancelled_task_without_killing_the_loop():
    async def scenario():
        broadcaster = DeviceDataBroadcaster("instance", service=object())
        task = asyncio.create_task(asyncio.sleep(60))
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass  # Setup: we only need a cancelled task.
        broadcaster._pppoe_task = task
        broadcaster._handle_pppoe_cycle(start=False)
        assert broadcaster._pppoe_task is None

    asyncio.run(scenario())


def _failed_task(exc):
    async def boom():
        raise exc

    return asyncio.create_task(boom())


def test_pppoe_cycle_failed_fetch_pushes_a_channel_error():
    async def scenario():
        broadcaster = DeviceDataBroadcaster("instance", service=object())
        pushed = []
        broadcaster._push_to_all = lambda event: pushed.append(event)

        task = _failed_task(RuntimeError("router down"))
        await asyncio.sleep(0)
        broadcaster._pppoe_task = task
        broadcaster._handle_pppoe_cycle(start=False)
        assert pushed == [{
            "type": "error",
            "data": {"channel": "pppoe-sessions", "message": ""},
        }]
        assert broadcaster._pppoe_task is None

    asyncio.run(scenario())


def test_pppoe_cycle_unavailable_sessions_push_the_device_detail():
    async def scenario():
        broadcaster = DeviceDataBroadcaster("instance", service=object())
        pushed = []
        broadcaster._push_to_all = lambda event: pushed.append(event)

        task = _failed_task(PPPoESessionsUnavailable("pppoe-server is not running"))
        await asyncio.sleep(0)
        broadcaster._pppoe_task = task
        broadcaster._handle_pppoe_cycle(start=False)
        assert pushed == [{
            "type": "error",
            "data": {"channel": "pppoe-sessions", "message": "pppoe-server is not running"},
        }]
        assert broadcaster._pppoe_task is None

    asyncio.run(scenario())


@pytest.mark.parametrize("timeout", [
    requests.exceptions.ReadTimeout("read timed out"),
    requests.exceptions.ConnectTimeout("connect timed out"),
    requests.exceptions.ConnectionError("connection refused"),
])
def test_pppoe_cycle_text_table_without_an_answer_is_a_missed_poll(timeout):
    """The GraphQL timeout falls back to ``device.show``; its requests timeout stays silent."""

    async def scenario():
        broadcaster = DeviceDataBroadcaster("instance", service=object())
        pushed = []
        broadcaster._push_to_all = lambda event: pushed.append(event)

        unavailable = PPPoESessionsUnavailable()
        unavailable.__cause__ = timeout
        task = _failed_task(unavailable)
        await asyncio.sleep(0)
        broadcaster._pppoe_task = task
        broadcaster._handle_pppoe_cycle(start=False)
        assert pushed == []
        assert broadcaster._pppoe_task is None

    asyncio.run(scenario())


def test_pppoe_text_table_timeout_reaches_the_cycle_as_a_wrapped_timeout(monkeypatch):
    """``load_pppoe_sessions`` wraps the fallback's requests timeout as its cause."""
    from types import SimpleNamespace
    from pppoe_status import load_pppoe_sessions

    def timed_out_show(path):
        raise requests.exceptions.ReadTimeout("read timed out")

    async def no_graphql(_service, _mapper):
        return None

    monkeypatch.setattr("pppoe_status.fetch_accel_ppp_sessions", no_graphql)
    service = SimpleNamespace(device=SimpleNamespace(show=timed_out_show))
    mapper = cast(PPPoEServerMapper, CommandMapperRegistry.get_mapper("pppoe_server", "1.5"))

    async def scenario():
        broadcaster = DeviceDataBroadcaster("instance", service=object())
        pushed = []
        broadcaster._push_to_all = lambda event: pushed.append(event)
        broadcaster._pppoe_task = asyncio.create_task(load_pppoe_sessions(service, mapper))
        try:
            await broadcaster._pppoe_task
        except PPPoESessionsUnavailable:
            pass  # Setup: the cycle reads the finished task.
        broadcaster._handle_pppoe_cycle(start=False)
        assert pushed == []

    asyncio.run(scenario())


class _VersionedService:
    def __init__(self, version):
        self.version = version

    def get_version(self):
        return self.version


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_pppoe_cycle_starts_the_fetch_with_the_registry_mapper(monkeypatch, version):
    started = []

    async def fake_load(service, mapper):
        started.append((service, mapper))
        return []

    monkeypatch.setattr("dashboard_broadcaster.load_pppoe_sessions", fake_load)

    async def scenario():
        service = _VersionedService(version)
        broadcaster = DeviceDataBroadcaster("instance", service=service)
        broadcaster._subscribers.append((asyncio.Queue(), frozenset({"pppoe-sessions"})))
        broadcaster._pppoe_configured = True
        broadcaster._handle_pppoe_cycle(start=True)
        assert broadcaster._pppoe_task is not None
        await broadcaster._pppoe_task
        expected = CommandMapperRegistry.get_mapper("pppoe_server", version)
        assert len(started) == 1
        assert started[0][0] is service
        assert type(started[0][1]) is type(expected)

    asyncio.run(scenario())


@pytest.mark.parametrize("tree, configured", [
    ({}, False),
    ({"service": {}}, False),
    ({"service": {"pppoe-server": {}}}, True),
])
def test_config_refresh_reads_the_pppoe_gate_through_the_mapper(tree, configured):
    class Service(_VersionedService):
        def get_full_config(self, refresh=False):
            return tree

    async def scenario():
        broadcaster = DeviceDataBroadcaster("instance", service=Service("1.5"))
        await broadcaster._refresh_config_state()
        assert broadcaster._pppoe_configured is configured

    asyncio.run(scenario())


def test_config_refresh_gate_is_the_mapper_parse_configured_key(monkeypatch):
    seen = []

    def parse(self, full_config):
        seen.append((type(self), full_config))
        return {"configured": True}

    monkeypatch.setattr(PPPoEServerMapper, "parse_config", parse)

    class Service(_VersionedService):
        def get_full_config(self, refresh=False):
            return {"service": {}}

    async def scenario():
        broadcaster = DeviceDataBroadcaster("instance", service=Service("1.4"))
        await broadcaster._refresh_config_state()
        assert broadcaster._pppoe_configured is True

    asyncio.run(scenario())
    assert seen == [(PPPoEServerMapper, {"service": {}})]
