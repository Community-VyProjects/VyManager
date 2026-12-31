from pppoe_status import (
    PPPoEPpsTracker,
    PPPoESession,
    apply_interface_mtus,
    parse_accel_ppp_sessions,
    parse_interface_mtus,
    parse_pppoe_sessions,
)
from typing import cast
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.pppoe_server import PPPoEServerMapper
import pytest


def _mapper(version: str = "1.5") -> PPPoEServerMapper:
    return cast(PPPoEServerMapper, CommandMapperRegistry.get_mapper("pppoe_server", version))


def test_pppoe_pps_tracker_uses_counter_delta_and_elapsed_time():
    tracker = PPPoEPpsTracker()

    assert tracker.update("device:ppp0", 100, 200, timestamp=10.0) == (None, None)
    assert tracker.update("device:ppp0", 160, 320, timestamp=13.0) == (20.0, 40.0)


def test_pppoe_pps_tracker_resets_after_missing_counters():
    tracker = PPPoEPpsTracker()

    tracker.update("device:ppp0", 100, 200, timestamp=10.0)
    assert tracker.update("device:ppp0", None, None, timestamp=11.0) == (None, None)
    assert tracker.update("device:ppp0", 160, 320, timestamp=13.0) == (None, None)


def test_pppoe_pps_tracker_throttles_sampling_by_min_interval():
    tracker = PPPoEPpsTracker(min_sample_interval=1.0)

    assert tracker.update("device:ppp0", 100, 200, timestamp=10.0) == (None, None)
    assert tracker.update("device:ppp0", 160, 320, timestamp=10.5) == (None, None)
    assert tracker.update("device:ppp0", 220, 440, timestamp=11.0) == (120.0, 240.0)


def test_pppoe_pps_tracker_repeats_the_last_rates_inside_the_throttle_window():
    """A manual refresh right after the stream poll keeps PPS instead of blanking it."""
    tracker = PPPoEPpsTracker(min_sample_interval=1.0)

    tracker.update("device:ppp0", 100, 200, timestamp=10.0)
    assert tracker.update("device:ppp0", 220, 440, timestamp=11.0) == (120.0, 240.0)
    assert tracker.update("device:ppp0", 230, 450, timestamp=11.4) == (120.0, 240.0)
    # The throttled sample did not move the baseline.
    assert tracker.update("device:ppp0", 340, 680, timestamp=12.0) == (120.0, 240.0)

    # A counter reset drops the remembered rates.
    assert tracker.update("device:ppp0", 5, 5, timestamp=13.0) == (None, None)
    assert tracker.update("device:ppp0", 6, 6, timestamp=13.5) == (None, None)
    tracker.clear()
    assert tracker._rates == {}


def test_annotate_sessions_derives_pps_from_packet_counter_deltas():
    tracker = PPPoEPpsTracker()
    device = "device-a"

    first = [PPPoESession(interface="ppp0", username="u", state="active", rx_packets=100, tx_packets=200)]
    tracker.annotate_sessions(device, first)
    # No prior sample yet, so PPS is unknown on the first poll.
    assert first[0].rx_pps is None and first[0].tx_pps is None

    # Advance the tracker's stored timestamp so elapsed > 0 on the next poll.
    import time as _time
    key = f"{device}:ppp0"
    rx, tx, _ = tracker._previous[key]
    tracker._previous[key] = (rx, tx, _time.monotonic() - 4.0)

    second = [PPPoESession(interface="ppp0", username="u", state="active", rx_packets=140, tx_packets=280)]
    tracker.annotate_sessions(device, second)
    assert second[0].rx_pps is not None and second[0].rx_pps > 0
    assert second[0].tx_pps is not None and second[0].tx_pps > second[0].rx_pps


def test_annotate_sessions_scopes_counters_per_device():
    tracker = PPPoEPpsTracker()

    a = [PPPoESession(interface="ppp0", username="u", state="active", rx_packets=100, tx_packets=100)]
    b = [PPPoESession(interface="ppp0", username="u", state="active", rx_packets=999, tx_packets=999)]
    tracker.annotate_sessions("device-a", a)
    tracker.annotate_sessions("device-b", b)

    # Different device keys must not share counter history for the same interface.
    assert tracker._previous["device-a:ppp0"][0] == 100
    assert tracker._previous["device-b:ppp0"][0] == 999


def test_parse_accel_ppp_sessions_reads_packet_counters_and_bytes():
    result = [
        {
            "ifname": "ppp0",
            "username": "labuser",
            "ip": "10.55.55.10",
            "ip6": "",
            "ip6_dp": "",
            "type": "pppoe",
            "rate_limit": "10000/5000",
            "state": "active",
            "uptime_raw": "30",
            "calling_sid": "5a:2f:45:d9:b0:16",
            "sid": "7da9cdc301f030c1",
            "comp": "",
            "rx_bytes_raw": "4186",
            "tx_bytes_raw": "3870",
            "rx_pkts": "29",
            "tx_pkts": "25",
            "mtu": "1480",
        }
    ]

    sessions = parse_accel_ppp_sessions(result)

    assert len(sessions) == 1
    s = sessions[0]
    assert s.interface == "ppp0"
    assert s.username == "labuser"
    assert s.ip == "10.55.55.10"
    assert s.rate_limit == "10000/5000"
    assert s.rx_bytes == 4186
    assert s.tx_bytes == 3870
    assert s.rx_packets == 29
    assert s.tx_packets == 25
    assert s.mtu is None
    assert s.uptime == "00:00:30"
    # Empty accel-ppp fields become None, not "".
    assert s.ipv6 is None
    assert s.ipv6_delegated is None


def test_parse_accel_ppp_sessions_formats_dual_stack_and_long_uptime():
    result = [
        {
            "ifname": "ppp2",
            "username": "user-1",
            "ip": "192.0.2.10",
            "ip6": "2001:db8:200::/64",
            "ip6_dp": "2001:db8:140::/56",
            "state": "active",
            "uptime_raw": str(2 * 86400 + 3 * 3600 + 4 * 60 + 5),
            "rx_bytes_raw": "1000",
            "tx_bytes_raw": "2000",
            "rx_pkts": "10",
            "tx_pkts": "20",
        }
    ]

    s = parse_accel_ppp_sessions(result)[0]

    assert s.ipv6 == "2001:db8:200::/64"
    assert s.ipv6_delegated == "2001:db8:140::/56"
    assert s.uptime == "2d 03:04:05"


def test_parse_interface_mtus_reads_ifname_and_mtu():
    mtus = parse_interface_mtus(
        [
            {"ifname": "eth0", "mtu": 1500},
            {"ifname": "ppp0", "mtu": "1492"},
            {"ifname": "lo"},
        ]
    )

    assert mtus == {"eth0": 1500, "ppp0": 1492}


def test_apply_interface_mtus_joins_on_session_ifname():
    sessions = parse_accel_ppp_sessions(
        [{"ifname": "ppp0", "username": "labuser", "state": "active", "rx_pkts": "5", "tx_pkts": "6"}]
    )

    apply_interface_mtus(sessions, {"eth0": 1500, "ppp0": 1492})

    assert sessions[0].mtu == 1492


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_mapper_sessions_query_joins_interfaces_on_same_post(version):
    assert _mapper(version).sessions_query() == (
        "query ($key: String) { "
        'ShowSessionsAccelppp: ShowSessionsAccelppp(data: {key: $key, protocol: "pppoe"}) '
        "{ success errors data { result } } "
        "ShowInterfaces: ShowInterfaces(data: {key: $key}) { success errors data { result } } }"
    )


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_mapper_interfaces_mtu_query_and_show_path(version):
    mapper = _mapper(version)
    assert mapper.interfaces_mtu_query() == (
        "query ($key: String) { "
        "ShowInterfaces: ShowInterfaces(data: {key: $key}) { success errors data { result } } }"
    )
    assert mapper.sessions_show_path() == ["pppoe-server", "sessions"]


def _graphql_service():
    """A service with the connection fields the GraphQL fetchers read."""
    from types import SimpleNamespace

    return SimpleNamespace(
        config=SimpleNamespace(
            apikey="se\"cret", protocol="https", hostname="127.0.0.1", port=1, verify=False
        ),
        device=SimpleNamespace(),
    )


def _patch_httpx(monkeypatch, sent, body):
    class FakeResponse:
        status_code = 200

        def json(self):
            return body

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def post(self, url, json=None, auth=None):
            sent.append({"url": url, "json": json, "auth": auth})
            return FakeResponse()

    monkeypatch.setattr("pppoe_status.httpx.AsyncClient", FakeClient)


def test_fetch_sessions_sends_the_mapper_query_with_the_key_as_a_variable(monkeypatch):
    import asyncio
    from pppoe_status import fetch_accel_ppp_sessions

    sent: list = []
    body = {"data": {
        "ShowSessionsAccelppp": {"success": True, "data": {"result": [
            {"ifname": "ppp0", "username": "u", "state": "active"},
        ]}},
        "ShowInterfaces": {"success": True, "data": {"result": [{"ifname": "ppp0", "mtu": 1492}]}},
    }}
    service = _graphql_service()
    _patch_httpx(monkeypatch, sent, body)
    mapper = _mapper()

    sessions = asyncio.run(fetch_accel_ppp_sessions(service, mapper))

    assert sent == [{
        "url": "https://127.0.0.1:1/graphql",
        "json": {"query": mapper.sessions_query(), "variables": {"key": "se\"cret"}},
        "auth": ("vyos", "se\"cret"),
    }]
    assert sessions is not None and sessions[0].mtu == 1492


@pytest.mark.parametrize("sessions_node, interfaces_node, expected", [
    # No pppoe-server configured (both labs): the text table decides.
    ({"success": False, "errors": ["op_mode_error"], "data": None}, {"success": True, "data": {"result": []}}, None),
    (None, None, None),
    ({"success": True, "data": {"result": []}}, None, []),
    ({"success": True, "data": {"result": [{"ifname": "ppp0", "username": "u"}]}},
     {"success": False, "errors": ["KeyError('mtu')"], "data": None}, [None]),
])
def test_fetch_sessions_by_op_result(monkeypatch, sessions_node, interfaces_node, expected):
    import asyncio
    from pppoe_status import fetch_accel_ppp_sessions

    body = {"data": {"ShowSessionsAccelppp": sessions_node, "ShowInterfaces": interfaces_node}}
    _patch_httpx(monkeypatch, [], body)
    sessions = asyncio.run(fetch_accel_ppp_sessions(_graphql_service(), _mapper()))
    assert (sessions if sessions is None else [session.mtu for session in sessions]) == expected


def test_fetch_interface_mtus_sends_the_mapper_query_with_the_key_as_a_variable(monkeypatch):
    import asyncio
    from pppoe_status import fetch_interface_mtus

    sent: list = []
    body = {"data": {"ShowInterfaces": {"success": True, "data": {"result": [{"ifname": "ppp0", "mtu": 1480}]}}}}
    service = _graphql_service()
    _patch_httpx(monkeypatch, sent, body)
    mapper = _mapper()

    assert asyncio.run(fetch_interface_mtus(service, mapper)) == {"ppp0": 1480}
    assert sent[0]["json"] == {"query": mapper.interfaces_mtu_query(), "variables": {"key": "se\"cret"}}


def test_apply_interface_mtus_preserves_distinct_live_values_per_session():
    sessions = [
        PPPoESession(interface="ppp0", username="u1", state="active"),
        PPPoESession(interface="ppp1", username="u2", state="active"),
    ]

    apply_interface_mtus(sessions, {"ppp0": 1480, "ppp1": 1492})

    assert sessions[0].mtu == 1480
    assert sessions[1].mtu == 1492


def test_parse_accel_ppp_sessions_accepts_json_encoded_string_result():
    import json
    result = json.dumps([
        {"ifname": "ppp0", "username": "u", "state": "active", "rx_pkts": "5", "tx_pkts": "6"}
    ])

    sessions = parse_accel_ppp_sessions(result)

    assert len(sessions) == 1
    assert sessions[0].rx_packets == 5
    assert sessions[0].tx_packets == 6


def test_parse_accel_ppp_sessions_ignores_incomplete_or_invalid_rows():
    assert parse_accel_ppp_sessions(None) == []
    assert parse_accel_ppp_sessions("not json") == []
    assert parse_accel_ppp_sessions([{"ifname": "ppp0"}]) == []  # missing username
    assert parse_accel_ppp_sessions([{"username": "u"}]) == []  # missing ifname
    assert parse_accel_ppp_sessions(["nonsense", 42]) == []


def test_parse_accel_ppp_sessions_missing_counters_leave_pps_unknown():
    result = [{"ifname": "ppp0", "username": "u", "state": "active"}]

    s = parse_accel_ppp_sessions(result)[0]

    assert s.rx_packets is None
    assert s.tx_packets is None
    assert s.rx_bytes == 0
    assert s.tx_bytes == 0


def test_parse_accel_ppp_sessions_ignores_mtu_on_the_session_row():
    result = [{"ifname": "ppp0", "username": "u", "state": "active", "mtu": "1492"}]

    s = parse_accel_ppp_sessions(result)[0]

    assert s.mtu is None


# ----------------------------------------------------------------------------
# Text-table fallback (parse_pppoe_sessions): retained for when the structured
# ShowSessionsAccelppp operation is unavailable.
# ----------------------------------------------------------------------------


def test_parse_ipv4_pppoe_session_table():
    output = """
ifname | username |     ip     |    calling-sid    | rate-limit  | state  |  uptime  | rx-bytes | tx-bytes
-------+----------+------------+-------------------+-------------+--------+----------+----------+----------
ppp0   | test-user | 192.0.2.10 | 02:00:00:00:00:01 | 20480/10240 | active | 00:00:11 | 214 B    | 76 B
"""

    sessions = parse_pppoe_sessions(output)

    assert len(sessions) == 1
    assert sessions[0].username == "test-user"
    assert sessions[0].rx_bytes == 214
    assert sessions[0].tx_bytes == 76


def test_parse_dual_stack_units_and_empty_optional_fields():
    output = """
ifname | username | ip | ip6 | ip6-dp | calling-sid | rate-limit | state | uptime | rx-bytes | tx-bytes
ppp0 | test-user | 192.0.2.10 | 2001:db8::10/64 | 2001:db8:1::/56 | 02:00:00:00:00:02 | | active | 00:00:49 | 2.1 KiB | 1 MB
"""

    sessions = parse_pppoe_sessions(output)

    assert sessions[0].ipv6 == "2001:db8::10/64"
    assert sessions[0].ipv6_delegated == "2001:db8:1::/56"
    assert sessions[0].rx_bytes == 2150
    assert sessions[0].tx_bytes == 1_000_000


def test_parse_text_table_does_not_read_operational_mtu_column():
    output = """
ifname | username | ip | mtu | state | rx-bytes | tx-bytes
ppp0 | test-user | 192.0.2.10 | 1492 | active | 1 KiB | 2 KiB
"""

    session = parse_pppoe_sessions(output)[0]

    assert session.mtu is None


def test_parse_per_session_packet_counters_without_interface_fallback():
    output = """
ifname | username | ip | ip6 | rx-pkts | tx-packets | state | rx-bytes | tx-bytes
ppp0 | test-user | 192.0.2.10 | 2001:db8::10/64 | 12,345 | 678 | active | 1 KiB | 2 KiB
"""

    session = parse_pppoe_sessions(output)[0]

    assert session.rx_packets == 12345
    assert session.tx_packets == 678


def test_missing_per_session_packet_counters_are_unknown():
    output = """
ifname | username | ip | state | rx-bytes | tx-bytes
ppp0 | test-user | 192.0.2.10 | active | 1 KiB | 2 KiB
"""

    session = parse_pppoe_sessions(output)[0]

    assert session.rx_packets is None
    assert session.tx_packets is None


def test_parse_vyos_session_output_with_ipv6_and_decimal_units():
    output = """
 ifname  |     username      |       ip        |             ip6             |         ip6-dp          |    calling-sid    | rate-limit | state  |  uptime  | rx-bytes  |  tx-bytes
---------+-------------------+-----------------+-----------------------------+-------------------------+-------------------+------------+--------+----------+-----------+------------
 ppp2    | test-user-1       | 192.0.2.10      | 2001:db8:200:4000:200::/64 | 2001:db8:140::/56      | 02:00:00:00:00:03 |            | active | 05:01:18 | 21.8 MiB  | 607.0 MiB
 ppp82   | test-user-2       | 192.0.2.38      | 2001:db8:200:4026:200::/64 |                         | 02:00:00:00:00:04 |            | active | 05:01:18 | 41.3 MiB  | 1.2 GiB
"""

    sessions = parse_pppoe_sessions(output)

    assert len(sessions) == 2
    assert sessions[0].ipv6 == "2001:db8:200:4000:200::/64"
    assert sessions[0].ipv6_delegated == "2001:db8:140::/56"
    assert sessions[0].rx_bytes == int(21.8 * 1024 ** 2)
    assert sessions[0].tx_bytes == int(607.0 * 1024 ** 2)
    assert sessions[1].ipv6_delegated is None


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_mapper_parse_reports_configured_for_the_dashboard_gate(version):
    mapper = _mapper(version)
    assert mapper.parse_config({})["configured"] is False
    assert mapper.parse_config({"service": {}})["configured"] is False
    assert mapper.parse_config({"service": {"pppoe-server": {}}})["configured"] is True
    assert mapper.parse_config(
        {"service": {"pppoe-server": {"interface": {"eth0": {}}}}}
    )["configured"] is True


def test_load_pppoe_sessions_raises_when_fallback_fails(monkeypatch):
    import asyncio
    from types import SimpleNamespace
    from pppoe_status import PPPoESessionsUnavailable, load_pppoe_sessions

    class Boom:
        status = 502
        error = "Unable to read PPPoE sessions"
        result = {}

    shown: list = []

    def show(path):
        shown.append(path)
        return Boom()

    service = SimpleNamespace(
        config=SimpleNamespace(
            apikey="k", protocol="https", hostname="127.0.0.1", port=1, verify=False
        ),
        device=SimpleNamespace(show=show),
    )
    mapper = _mapper()

    async def fake_fetch(_service, _mapper):
        assert _mapper is mapper
        return None

    monkeypatch.setattr("pppoe_status.fetch_accel_ppp_sessions", fake_fetch)
    with pytest.raises(PPPoESessionsUnavailable) as caught:
        asyncio.run(load_pppoe_sessions(service, mapper))
    assert "Unable to read PPPoE sessions" in str(caught.value.detail)
    assert shown == [mapper.sessions_show_path()]


def test_load_pppoe_sessions_text_table_reads_the_mapper_path_and_mtus(monkeypatch):
    import asyncio
    from types import SimpleNamespace
    from pppoe_status import load_pppoe_sessions

    table = (
        " ifname | username | ip | state\n"
        "--------+----------+----+-------\n"
        " ppp0   | u        |    | active\n"
    )

    class Ok:
        status = 200
        error = None
        result = {"data": table}

    shown: list = []

    def show(path):
        shown.append(path)
        return Ok()

    service = SimpleNamespace(
        config=SimpleNamespace(
            apikey="k", protocol="https", hostname="127.0.0.1", port=1, verify=False
        ),
        device=SimpleNamespace(show=show),
    )
    mapper = _mapper()
    seen: list = []

    async def fake_fetch(_service, _mapper):
        return None

    async def fake_mtus(_service, _mapper):
        seen.append(_mapper)
        return {"ppp0": 1492}

    monkeypatch.setattr("pppoe_status.fetch_accel_ppp_sessions", fake_fetch)
    monkeypatch.setattr("pppoe_status.fetch_interface_mtus", fake_mtus)
    loaded = asyncio.run(load_pppoe_sessions(service, mapper))
    assert shown == [["pppoe-server", "sessions"]]
    assert seen == [mapper]
    assert [(s.interface, s.username, s.mtu) for s in loaded] == [("ppp0", "u", 1492)]


def test_load_pppoe_sessions_skips_rest_show_when_graphql_succeeds(monkeypatch):
    import asyncio
    from types import SimpleNamespace
    from pppoe_status import load_pppoe_sessions

    def boom_show(path):
        raise AssertionError(f"REST show must not run after GraphQL: {path}")

    service = SimpleNamespace(
        config=SimpleNamespace(
            apikey="k", protocol="https", hostname="127.0.0.1", port=1, verify=False
        ),
        device=SimpleNamespace(show=boom_show),
        get_full_config=lambda refresh=False: {"service": {"pppoe-server": {"mtu": "1492"}}},
    )
    sessions = [PPPoESession(interface="ppp0", username="u", state="active", mtu=1480)]

    async def fake_fetch(_service, _mapper):
        return sessions

    async def boom_mtus(_service, _mapper):
        raise AssertionError("ShowInterfaces must ride the sessions POST")

    monkeypatch.setattr("pppoe_status.fetch_accel_ppp_sessions", fake_fetch)
    monkeypatch.setattr("pppoe_status.fetch_interface_mtus", boom_mtus)
    loaded = asyncio.run(load_pppoe_sessions(service, _mapper()))
    assert loaded[0].mtu == 1480
