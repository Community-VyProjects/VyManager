"""Shared per-device SSE pump for the dashboard stream.

The show router owns the HTTP endpoint and permission gates. This module owns
the live query loop, the same way ``bgp_status`` and ``firewall_statistics``
own their live data. One pump per VyOS instance serves every subscriber.
"""

import asyncio
import json
import logging
from typing import Any, Dict, List, Optional, cast

import httpx
import requests
from starlette.concurrency import run_in_threadpool

import candidate_state
import config_revisions
from bgp_status import BGP_ALIAS, bgp_configured, bgp_gql_fields, bgp_status_payload, build_bgp_status
from firewall_statistics import (
    FIREWALL_STATS_INTEREST,
    fetch_firewall_statistics_text,
    parse_firewall_statistics,
    zone_chain_names,
)
from gql_show import gql_errors, gql_result, gql_text, op_field, show_field
from hardware_status import HARDWARE_ALIAS, build_hardware_status, hardware_gql_fields
from interface_show import parse_gql_interface_counters
from ipsec_status import IPSEC_ALIAS, build_ipsec_status, empty_ipsec_status, ipsec_configured, ipsec_gql_fields
from openvpn_status import (
    build_openvpn_status,
    empty_openvpn_status,
    openvpn_configured,
    openvpn_gql_fields,
    openvpn_read_errors,
)
from pppoe_status import PPPoESessionsUnavailable, load_pppoe_sessions
from qos_status import StatsTargets, build_qos_stats, qos_gql_fields, qos_read_errors
from session_vyos_service import cached_session_service
from transceiver_status import (
    build_transceiver_status,
    physical_ethernet_interfaces,
    transceiver_fetch_timeout,
    transceiver_gql_fields,
)
from vrrp_status import VRRP_ALIAS, build_vrrp_status, vrrp_configured, vrrp_gql_fields, vrrp_status_payload
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.bgp import BgpMapper
from vyos_mappers.high_availability import HighAvailabilityMapper
from vyos_mappers.interfaces.catalog import InterfaceCatalogMapper
from vyos_mappers.interfaces.openvpn import OpenvpnInterfaceMapper
from vyos_mappers.ipsec import IPSecMapper
from vyos_mappers.pppoe_server import PPPoEServerMapper
from vyos_mappers.qos.qos import QoSMapper
from vyos_mappers.system.environment import SystemEnvironmentMapper
from vyos_mappers.wireguard import WireGuardMapper
from wireguard_status import _collect_wg_from_gql, _wg_alias

logger = logging.getLogger(__name__)


def _format_bytes(b: int) -> str:
    """Convert a byte count to a human-readable string, e.g. '15.54 GB'."""
    if b >= 1 << 30:
        return f"{b / (1 << 30):.2f} GB"
    if b >= 1 << 20:
        return f"{b / (1 << 20):.2f} MB"
    if b >= 1 << 10:
        return f"{b / (1 << 10):.2f} KB"
    return f"{b} B"


def _interface_counters_field(k: str) -> str:
    """``ShowCountersInterfaces`` field shared by the slow and the fast query."""
    return op_field("InterfaceCounters", "ShowCountersInterfaces", k)


# The router's facts. ``SystemStatus`` answers the first three in one op, but takes
# 0.3 to 0.5 s where these take 0.05 s together (both labs).
_SYSTEM_ALIASES = ("Uptime", "Memory", "Version")


def system_gql_fields(k: str) -> List[str]:
    """Load, memory, version and disk, for the dashboard and the site overview."""
    return [op_field(alias, f"Show{alias}", k) for alias in (*_SYSTEM_ALIASES, "Storage")]


def _qos_mapper(version: str) -> QoSMapper:
    return cast(QoSMapper, CommandMapperRegistry.get_mapper("qos", version))


def _bgp_mapper(version: str) -> BgpMapper:
    return cast(BgpMapper, CommandMapperRegistry.get_mapper("bgp", version))


def _build_gql_payload(api_key: str, version: str, qos_targets: Optional[StatsTargets] = None, include_vrrp: bool = False, include_bgp: bool = False, include_ipsec: bool = False) -> dict:
    """
    Build the JSON body for the slow dashboard GraphQL query.

    Includes load, memory, version, storage, interface counters, QoS stats, hardware
    sensors and the gated VRRP / BGP / IPsec status. WireGuard interfaces come
    from the cached config; their *live status* is fetched concurrently by
    ``_fetch_gql_wg_status`` so it cannot slow down the fast data path. Op paths
    come from each feature's mapper for ``version``.
    """
    k = json.dumps(api_key)  # safely quoted/escaped string literal
    fields = [*system_gql_fields(k), _interface_counters_field(k)]
    fields += qos_gql_fields(k, _qos_mapper(version), qos_targets or {})
    fields += hardware_gql_fields(
        k, cast(SystemEnvironmentMapper, CommandMapperRegistry.get_mapper("system_environment", version))
    )
    if include_vrrp:
        fields += vrrp_gql_fields(
            k, cast(HighAvailabilityMapper, CommandMapperRegistry.get_mapper("high_availability", version))
        )
    if include_bgp:
        fields += bgp_gql_fields(k, _bgp_mapper(version))
    if include_ipsec:
        fields += ipsec_gql_fields(k, cast(IPSecMapper, CommandMapperRegistry.get_mapper("ipsec", version)))
    return {"query": "{ " + " ".join(fields) + " }"}


def _build_gql_wg_status_payload(api_key: str, version: str, iface_names: List[str]) -> dict:
    """Build a GraphQL query that fetches live summary for each WireGuard interface."""
    k = json.dumps(api_key)
    wireguard = cast(WireGuardMapper, CommandMapperRegistry.get_mapper("wireguard", version))
    fields = [
        show_field(_wg_alias(name), k, wireguard.get_interface_summary_show_path(name))
        for name in iface_names
    ]
    return {"query": "{ " + " ".join(fields) + " }"}


def _wraps(exc: BaseException, kinds: tuple[type[BaseException], ...]) -> bool:
    """Whether this error, or one it wraps, is one of ``kinds``."""
    current: BaseException | None = exc
    for _ in range(5):
        if current is None:
            return False
        if isinstance(current, kinds):
            return True
        current = current.__cause__
    return False


# GraphQL reads go through httpx; REST reads through pyvyos (the PPPoE
# text-table fallback) through requests.
def _is_live_timeout(exc: BaseException) -> bool:
    """True for an HTTP timeout."""
    return _wraps(exc, (httpx.TimeoutException, requests.exceptions.Timeout))


def _got_no_answer(exc: BaseException) -> bool:
    """True when the router was not reached or did not answer in time."""
    return _wraps(exc, (httpx.TransportError, requests.exceptions.ConnectionError, requests.exceptions.Timeout))


def _log_live_gql_failure(label: str, exc: BaseException) -> None:
    """A missed live poll is expected. Timeouts are not exceptions."""
    if _is_live_timeout(exc):
        logger.warning("%s timed out", label)
        return
    logger.exception("%s failed", label)


async def _fetch_graphql_dashboard(service, qos_targets: Optional[StatsTargets] = None, include_vrrp: bool = False, include_bgp: bool = False, include_ipsec: bool = False) -> Optional[dict]:
    """
    Fire a single GraphQL POST for the full dashboard data.

    Returns the parsed ``data`` object from the GraphQL response, or None on any error.
    """
    api_key = str(service.config.apikey)
    url = f"{service.config.protocol}://{service.config.hostname}:{service.config.port}/graphql"
    verify = service.config.verify

    try:
        payload = _build_gql_payload(
            api_key, service.get_version() or "", qos_targets, include_vrrp, include_bgp, include_ipsec
        )
        async with httpx.AsyncClient(verify=verify, timeout=15.0) as client:
            resp = await client.post(url, json=payload, auth=("vyos", api_key))
        if resp.status_code != 200:
            logger.error("GraphQL HTTP error %d for %s", resp.status_code, url)
            return None
        body = resp.json()
        if "errors" in body:
            # Log but don't abort — GraphQL returns partial data alongside field
            # errors; each alias that came back null reads as a failed read.
            logger.warning("GraphQL response has field errors: %s", body["errors"])
        return body.get("data")
    except Exception as exc:
        _log_live_gql_failure("GraphQL dashboard fetch", exc)
        return None


def _build_fast_gql_payload(api_key: str, version: str, qos_targets: Optional[StatsTargets] = None) -> dict:
    """Build the fast GraphQL payload: interface counters + (gated) QoS.

    QoS rides this 3 s call so its live bandwidth stays smooth. One
    ``ShowShaperQos`` / ``ShowCakeQos`` alias is added per shaper / cake
    interface discovered from config.

    OpenVPN status is intentionally excluded — ``ShowOpenvpn`` is slow and erratic
    on some hosts (2–16 s), so it is fetched in its own concurrent task
    (``_fetch_gql_openvpn_status``) where it cannot stall counters/QoS.
    """
    k = json.dumps(api_key)
    fields = [_interface_counters_field(k)]
    fields += qos_gql_fields(k, _qos_mapper(version), qos_targets or {})
    return {"query": "{ " + " ".join(fields) + " }"}


async def _fetch_graphql_fast(service, qos_targets: Optional[StatsTargets] = None) -> Optional[dict]:
    """Fire a minimal GraphQL POST for interface counters + QoS.

    A timeout returns None. The broadcaster keeps the last snapshot instead of
    erroring the interface card.
    """
    api_key = str(service.config.apikey)
    url = f"{service.config.protocol}://{service.config.hostname}:{service.config.port}/graphql"
    try:
        payload = _build_fast_gql_payload(api_key, service.get_version() or "", qos_targets)
        async with httpx.AsyncClient(verify=service.config.verify, timeout=15.0) as client:
            resp = await client.post(url, json=payload, auth=("vyos", api_key))
        if resp.status_code != 200:
            logger.error("GraphQL fast fetch HTTP error %d", resp.status_code)
            return None
        body = resp.json()
        if "errors" in body:
            logger.warning("GraphQL fast response errors: %s", body["errors"])
        return body.get("data")
    except Exception as exc:
        _log_live_gql_failure("GraphQL fast dashboard fetch", exc)
        return None


async def _fetch_gql_openvpn_status(service) -> Optional[dict]:
    """Fetch OpenVPN status (all 3 modes) in one GraphQL POST, on its own task.

    ``ShowOpenvpn`` can take anywhere from 2 to 16 s on a loaded host, so it runs
    concurrently with a generous timeout instead of riding the fast/slow shared
    query. Returns the ``data`` dict (``{OpenvpnServer: ..., ...}``), or
    ``None`` on any error so the caller keeps the last snapshot instead of
    showing no tunnels.
    """
    api_key = str(service.config.apikey)
    url = f"{service.config.protocol}://{service.config.hostname}:{service.config.port}/graphql"
    try:
        mapper = cast(
            OpenvpnInterfaceMapper,
            CommandMapperRegistry.get_mapper("interface_openvpn", service.get_version() or ""),
        )
        payload = {"query": "{ " + " ".join(openvpn_gql_fields(json.dumps(api_key), mapper)) + " }"}
        async with httpx.AsyncClient(verify=service.config.verify, timeout=30.0) as client:
            resp = await client.post(url, json=payload, auth=("vyos", api_key))
        if resp.status_code != 200:
            logger.error("GraphQL OpenVPN status HTTP error %d", resp.status_code)
            return None
        body = resp.json()
        if "errors" in body:
            logger.warning("GraphQL OpenVPN status field errors: %s", body["errors"])
        data = body.get("data")
        return data if isinstance(data, dict) else None
    except Exception as exc:
        _log_live_gql_failure("GraphQL OpenVPN status fetch", exc)
        return None


async def _fetch_gql_transceivers(service, interfaces: List[str]) -> Optional[dict]:
    """Fetch DDM diagnostics for the named physical ports in one GraphQL POST.

    Each alias is a separate ``ethtool --module-info`` on the router (~0.42 s per
    port, measured), so this runs on its own task with a port-count-scaled
    timeout and never rides the shared dashboard query. Returns ``None`` on any
    error so the caller keeps showing the previous snapshot instead of blanking
    the card.
    """
    if not interfaces:
        return {}
    api_key = str(service.config.apikey)
    url = f"{service.config.protocol}://{service.config.hostname}:{service.config.port}/graphql"
    try:
        catalog = cast(
            InterfaceCatalogMapper,
            CommandMapperRegistry.get_mapper("interface_catalog", service.get_version() or ""),
        )
        fields = transceiver_gql_fields(json.dumps(api_key), interfaces, catalog)
        payload = {"query": "{ " + " ".join(fields) + " }"}
        timeout = transceiver_fetch_timeout(len(interfaces))
        async with httpx.AsyncClient(verify=service.config.verify, timeout=timeout) as client:
            resp = await client.post(url, json=payload, auth=("vyos", api_key))
        if resp.status_code != 200:
            logger.error("GraphQL transceiver HTTP error %d", resp.status_code)
            return None
        body = resp.json()
        if "errors" in body:
            logger.warning("GraphQL transceiver field errors: %s", body["errors"])
        data = body.get("data")
        return data if isinstance(data, dict) else None
    except Exception as exc:
        _log_live_gql_failure("GraphQL transceiver fetch", exc)
        return None


async def _fetch_gql_wg_status(service, iface_names: List[str]) -> Optional[dict]:
    """
    Fetch live WireGuard peer status for each named interface in one GraphQL POST.

    Returns the ``{alias: node}`` entries whose ``Show`` succeeded, for merging
    over the last good status so ``_collect_wg_from_gql`` can read the
    ``WGStatus_*`` aliases. Returns ``None`` when the whole request failed; a
    failed interface is left out, so its last good summary stays.
    """
    if not iface_names:
        return {}
    api_key = str(service.config.apikey)
    url = f"{service.config.protocol}://{service.config.hostname}:{service.config.port}/graphql"
    verify = service.config.verify
    try:
        payload = _build_gql_wg_status_payload(api_key, service.get_version() or "", iface_names)
        async with httpx.AsyncClient(verify=verify, timeout=20.0) as client:
            resp = await client.post(url, json=payload, auth=("vyos", api_key))
        if resp.status_code != 200:
            logger.error("GraphQL WG status HTTP error %d", resp.status_code)
            return None
        body = resp.json()
        if "errors" in body:
            logger.warning("GraphQL WG status field errors: %s", body["errors"])
        data = body.get("data")
        if not isinstance(data, dict):
            return None
        return {alias: node for alias, node in data.items() if gql_text(data, alias) is not None}
    except Exception as exc:
        _log_live_gql_failure("GraphQL WireGuard status fetch", exc)
        return None


def parse_gql_memory(ram: dict) -> dict:
    """Convert GraphQL RAM dict (bytes) to human-readable strings.

    VyOS memory.show(raw=True) exposes MemAvailable as ``free`` and
    MemTotal - MemAvailable as ``used``. Buffers and cache are already
    accounted for; adjusting these fields again double-counts them.
    """
    if not ram:
        return {"total": None, "free": None, "used": None}

    total = ram.get("total") or 0
    available = ram.get("free") or 0
    used = ram.get("used")
    if used is None:
        used = max(0, total - available)

    return {
        "total": _format_bytes(total) if total else None,
        "used": _format_bytes(used) if total else None,
        "free": _format_bytes(available) if total else None,
    }


def parse_gql_load(uptime_data: dict) -> dict:
    """Convert GraphQL uptime/load_average dict to frontend load format (percentages).

    VyOS has already divided the averages by its core count: 1.0 is every core busy.
    """
    if not uptime_data:
        return {"uptime": None, "load_1min": None, "load_5min": None, "load_15min": None}
    load_avg = uptime_data.get("load_average") or {}

    def _to_pct(val: Optional[float]) -> Optional[float]:
        if val is None:
            return None
        return round(val * 100, 1)

    return {
        "uptime": uptime_data.get("uptime"),
        "load_1min": _to_pct(load_avg.get("1")),
        "load_5min": _to_pct(load_avg.get("5")),
        "load_15min": _to_pct(load_avg.get("15")),
    }


def parse_gql_storage(storage) -> list:
    """Convert GraphQL storage dict (bytes) to the DiskPartition list format."""
    if not storage or not isinstance(storage, dict) or not storage.get("filesystem"):
        return []
    use_pct = storage.get("use_percentage", "0")
    return [{
        "filesystem": storage["filesystem"],
        "size": _format_bytes(storage.get("size") or 0),
        "used": _format_bytes(storage.get("used") or 0),
        "available": _format_bytes(storage.get("avail") or 0),
        "use_percent": f"{use_pct}%",
        "mounted_on": "",
    }]


def parse_gql_version(version: dict) -> dict:
    """Extract the version fields that the frontend SystemInfoCard expects."""
    if not version:
        return {}
    return {
        "version": version.get("version"),
        "hardware_vendor": version.get("hardware_vendor"),
        "hardware_model": version.get("hardware_model"),
        "release_train": version.get("release_train"),
        "built_on": version.get("built_on"),
    }


_FAST_INTERVAL = 3.0     # seconds between fast cycles (interface counters)
_SLOW_EVERY = 5          # emit system-info / WG every N fast cycles (= every 15 s)
_WG_MIN_INTERVAL = 15.0  # minimum seconds between WireGuard status queries
_OPENVPN_MIN_INTERVAL = 6.0  # minimum seconds between (slow, erratic) OpenVPN status queries
_TRANSCEIVER_MIN_INTERVAL = 15.0  # minimum seconds between DDM sweeps (one ethtool per port)
_STREAM_INTERESTS = frozenset({"pppoe-sessions", "transceiver-health", FIREWALL_STATS_INTEREST})
_FIREWALL_STATS_MIN_INTERVAL = 15.0  # nft dump; never ride the 3 s counter loop


class DeviceDataBroadcaster:
    """
    One shared background task per VyOS device instance.
    All SSE clients connected to the same device subscribe to this broadcaster
    instead of each running their own VyOS query loop.

    Fast data (interface counters): fetched every 3 s.
    Slow data (load, RAM, disk, sensors, gated feature status): fetched every 15 s.
    WireGuard live peer status: background task, minimum 15 s between queries.

    A failed read keeps the card's last snapshot. When the router answered
    the read with a refusal, an ``error`` event tells the card, with the
    router's text or ``""``; a request that got no answer is only a missed
    poll. A feature the config read says is not configured gets its empty
    payload; before the first config read its gate is ``None`` and nothing is
    read or pushed for it.

    An edited instance gets a new VyOS service and the old one is retired
    (``session_vyos_service``). The pump then moves to the new one and starts
    over: what it knew may be another router's.
    """

    def __init__(self, key: str, service) -> None:
        self._key = key
        self._service = service
        self._subscribers: list[tuple[asyncio.Queue, frozenset[str]]] = []
        self._task: Optional[asyncio.Task] = None
        self._wg_task: Optional[asyncio.Task] = None
        self._openvpn_task: Optional[asyncio.Task] = None
        self._pppoe_task: Optional[asyncio.Task] = None
        self._transceiver_task: Optional[asyncio.Task] = None
        self._firewall_task: Optional[asyncio.Task] = None
        self._start_over()

    def _start_over(self) -> None:
        """Forget everything read through the current service."""
        # Counts the poll cycles; 0 is a slow one, which reads the config first.
        self._cycle: int = 0
        self._last_wg_status: dict = {}
        self._last_wg_query_time: float = 0.0
        # ``WireGuardMapper.parse_config`` of the cached config; None until the
        # first config read.
        self._wireguard_config: Optional[dict] = None
        # Last good disk list, so a failed Storage read does not stop the rest
        # of the system-info card.
        self._last_disk: Optional[list] = None
        # OpenVPN status runs on its own task (ShowOpenvpn is slow/erratic) so it
        # never stalls the fast counters/QoS query. The payload is None until the
        # first good read and after a refused one.
        self._openvpn_payload: Optional[dict] = None
        self._last_openvpn_query_time: float = 0.0
        # Shaper and cake interfaces (interface, policy) discovered from config;
        # refreshed on the slow cycle and used to build per-interface QoS aliases.
        # None until the first config read: no QoS read and no qos-stats push.
        self._cached_qos_targets: Optional[StatsTargets] = None
        # Config gates: None until the first config read.
        # Whether OpenVPN is configured (gates the ShowOpenvpn fetch).
        self._openvpn_configured: Optional[bool] = None
        # Whether any VRRP group is configured (gates the show vrrp fetch).
        self._vrrp_configured: Optional[bool] = None
        # Whether BGP is configured (gates the show bgp summary fetch).
        self._bgp_configured: Optional[bool] = None
        # ``BgpMapper.summary_peers``: names the peers of the BGP summary.
        self._bgp_summary_peers: Optional[Dict[str, List[str]]] = None
        # Whether IPSec is configured (gates the show ipsec connections fetch).
        self._ipsec_configured: Optional[bool] = None
        # Whether service pppoe-server is configured (gates the sessions fetch).
        self._pppoe_configured: Optional[bool] = None
        # Transceiver DDM runs on its own task: one ``ethtool --module-info`` per
        # physical port, so its cost grows with port count and must never ride
        # the shared query. Interest-gated like PPPoE sessions.
        # Physical Ethernet ports; None until the first config read.
        self._transceiver_interfaces: Optional[list[str]] = None
        self._transceiver_pending: list[str] = []
        self._last_transceiver_query_time: float = 0.0
        # Firewall statistics walks every nft ruleset. Interest-gated and kept
        # off the shared query so a dashboard without the hits card pays nothing.
        self._last_firewall_query_time: float = 0.0
        # Zone chain names; None until the first config read.
        self._zone_chains: Optional[dict[str, set[str]]] = None

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def subscribe(self, interests: Optional[set[str]] = None) -> asyncio.Queue:
        """Add a subscriber queue and ensure the background task is running.

        ``interests`` is an optional set of extra event types this subscriber
        wants fetched. Only names in ``_STREAM_INTERESTS`` are honoured. The
        PPPoE sessions GraphQL call runs only when at least one current
        subscriber asked for ``pppoe-sessions``.
        """
        q: asyncio.Queue = asyncio.Queue(maxsize=32)
        wanted = frozenset(i for i in (interests or set()) if i in _STREAM_INTERESTS)
        self._subscribers.append((q, wanted))
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._run())
            self._task.add_done_callback(self._on_task_done)
        return q

    def unsubscribe(self, q: asyncio.Queue) -> None:
        """Remove a subscriber queue; stop background tasks when the last one leaves."""
        self._subscribers = [item for item in self._subscribers if item[0] is not q]
        if not self._has_interest("pppoe-sessions") and self._pppoe_task and not self._pppoe_task.done():
            self._pppoe_task.cancel()
            self._pppoe_task = None
        if not self._has_interest("transceiver-health") and self._transceiver_task and not self._transceiver_task.done():
            self._transceiver_task.cancel()
            self._transceiver_task = None
        if not self._has_interest(FIREWALL_STATS_INTEREST) and self._firewall_task and not self._firewall_task.done():
            self._firewall_task.cancel()
            self._firewall_task = None
        if not self._subscribers:
            if self._task and not self._task.done():
                self._task.cancel()
            self._cancel_fetches()
            self._unregister()

    def _unregister(self) -> None:
        """Leave the registry, unless a newer pump of this instance took the place."""
        registry = self._registry()
        if registry.get(self._key) is self:
            del registry[self._key]

    def _registry(self) -> Dict[str, Any]:
        """The running pumps of this kind, by instance id."""
        return _broadcasters

    def _has_interest(self, name: str) -> bool:
        return any(name in interests for _, interests in self._subscribers)

    # ------------------------------------------------------------------
    # Internal helpers
    # ------------------------------------------------------------------

    def _cancel_fetches(self) -> None:
        """Drop the fetches that run on their own tasks, with whatever they would answer."""
        for name in ("_wg_task", "_openvpn_task", "_pppoe_task", "_transceiver_task", "_firewall_task"):
            task: Optional[asyncio.Task] = getattr(self, name)
            if task is not None:
                task.cancel()
                setattr(self, name, None)

    def use_service(self, service) -> None:
        """Poll through ``service`` from now on when the current one is retired."""
        if service is self._service or service.retired or not self._service.retired:
            return
        self._cancel_fetches()
        self._service = service
        self._start_over()

    def _service_is_current(self) -> bool:
        """Whether there is a service to poll with, after moving off a retired one.

        A retired service holds the instance's old address and key: no read
        starts with it any more, and those under way are cancelled here. Until
        a request builds the instance's new service there is none.
        """
        if self._service.retired:
            self._cancel_fetches()
            current = cached_session_service(self._key)
            if current is not None:
                self.use_service(current)
        return not self._service.retired

    def _push_error(self, channel: str, detail: str = "") -> None:
        """Tell a card its last read failed. ``detail`` is the router's text; the card has its own words."""
        self._push_to_all({"type": "error", "data": {"channel": channel, "message": detail}})

    def _push_to_all(self, event: dict) -> None:
        """Put an event into every subscriber queue. Drop oldest if full."""
        for q, _interests in list(self._subscribers):
            if q.full():
                try:
                    q.get_nowait()
                except asyncio.QueueEmpty:
                    pass  # The consumer drained it first; there is room now.
            try:
                q.put_nowait(event)
            except asyncio.QueueFull:
                logger.debug("Broadcaster queue still full after drop; skipping subscriber")

    def _broadcast_interface_counters(self, gql: dict) -> None:
        try:
            iface_list = gql_result(gql, "InterfaceCounters")
            if not isinstance(iface_list, list):
                # A failed read keeps the last counters; it is not zero interfaces.
                self._push_error("interface-counters", gql_errors(gql, "InterfaceCounters"))
                return
            interfaces = parse_gql_interface_counters(iface_list)
            self._push_to_all({
                "type": "interface-counters",
                "data": {"interfaces": [i.model_dump() for i in interfaces], "total": len(interfaces)},
            })
        except Exception:
            logger.exception("Broadcaster: interface-counters parse error")
            self._push_error("interface-counters")

    def _broadcast_system_info(self, gql: dict) -> None:
        """Push system-info from the slow query.

        Without load, memory or version the card keeps its last snapshot and
        gets the router's text for what failed. A failed Storage read reuses the
        last good disk list, or an empty one when there is none yet.
        """
        try:
            uptime, memory, version = (gql_result(gql, alias) for alias in _SYSTEM_ALIASES)
            storage_result = gql_result(gql, "Storage")
            if isinstance(storage_result, (dict, list)):
                self._last_disk = parse_gql_storage(storage_result)
            if not (isinstance(uptime, dict) and isinstance(memory, dict) and isinstance(version, dict)):
                # A refused key fails all three with the same text: say it once.
                errors = dict.fromkeys(gql_errors(gql, alias) for alias in _SYSTEM_ALIASES)
                self._push_error("system-info", "\n".join(filter(None, errors)))
                return
            self._push_to_all({
                "type": "system-info",
                "data": {
                    "memory": parse_gql_memory(memory),
                    "version": parse_gql_version(version),
                    "disk": self._last_disk if self._last_disk is not None else [],
                    "load": parse_gql_load(uptime),
                },
            })
        except Exception:
            logger.exception("Broadcaster: system-info parse error")
            self._push_error("system-info")

    def _handle_wg_cycle(self) -> None:
        """Push WireGuard peers and drive the live summary task.

        The interfaces and peers come from the cached config
        (``self._wireguard_config``); nothing is pushed before the first config
        read. Without WireGuard the card gets an empty list.
        """
        try:
            config = self._wireguard_config
            if config is None:
                return
            names = [iface["name"] for iface in config.get("interfaces") or []]
            if not names:
                if self._wg_task is not None:
                    self._wg_task.cancel()
                    self._wg_task = None
                self._last_wg_status = {}
                self._push_to_all({"type": "wireguard-peers", "data": {"interfaces": [], "total": 0}})
                return

            # Collect completed WG task. A failed request keeps the last good
            # status; a failed interface is already left out of the result.
            task = self._wg_task
            if task is not None and task.done():
                result = None
                if not task.cancelled():
                    try:
                        result = task.result()
                    except Exception:
                        logger.exception("Broadcaster: WireGuard status fetch error")
                if result is not None:
                    self._last_wg_status = {**self._last_wg_status, **result}
                self._wg_task = None
                self._last_wg_query_time = asyncio.get_event_loop().time()
            # Only the configured interfaces keep a summary.
            current = {_wg_alias(name) for name in names}
            self._last_wg_status = {
                alias: node for alias, node in self._last_wg_status.items() if alias in current
            }

            # Start new WG task if cooldown elapsed
            now = asyncio.get_event_loop().time()
            if self._wg_task is None and (now - self._last_wg_query_time) >= _WG_MIN_INTERVAL:
                self._wg_task = asyncio.create_task(_fetch_gql_wg_status(self._service, names))

            wg_payload = _collect_wg_from_gql(self._last_wg_status, config)
            self._push_to_all({"type": "wireguard-peers", "data": wg_payload})
        except Exception:
            logger.exception("Broadcaster: wireguard-peers error")
            self._push_error("wireguard-peers")

    def _broadcast_qos(self, gql: dict, qos_targets: StatsTargets) -> None:
        """Parse QoS stats from the shared GraphQL result and push a qos-stats event.

        ``qos_targets`` must be the ones the query was built with, so the
        per-interface aliases line up by index. A failed read keeps the last
        snapshot.
        """
        try:
            payload = build_qos_stats(gql, qos_targets)
            if payload is None:
                self._push_error("qos-stats", qos_read_errors(gql, qos_targets))
                return
            self._push_to_all({"type": "qos-stats", "data": payload})
        except Exception:
            logger.exception("Broadcaster: qos-stats parse error")
            self._push_error("qos-stats")

    async def _refresh_config_state(self) -> None:
        """Refresh every config-derived gate from the cached config.

        QoS stats targets (through ``QoSMapper.stats_targets``), the OpenVPN / VRRP /
        BGP / IPsec gates, the BGP peer names (through
        ``BgpMapper.summary_peers``), the PPPoE gate
        (through ``PPPoEServerMapper.parse_config``), the
        WireGuard interfaces (through ``WireGuardMapper.parse_config``), the
        physical Ethernet ports and the zone chain names. A failed read keeps
        the previous values.
        """
        service = self._service
        try:
            cfg = await run_in_threadpool(service.get_full_config, refresh=False)
            if self._service is not service:
                return  # the config of the router before the instance was edited
            version = service.get_version() or ""
            wireguard = cast(WireGuardMapper, CommandMapperRegistry.get_mapper("wireguard", version))
            self._cached_qos_targets = _qos_mapper(version).stats_targets(cfg)
            self._openvpn_configured = openvpn_configured(cfg)
            self._wireguard_config = wireguard.parse_config(cfg)
            self._vrrp_configured = vrrp_configured(cfg)
            self._bgp_configured = bgp_configured(cfg)
            self._bgp_summary_peers = _bgp_mapper(version).summary_peers(cfg)
            self._ipsec_configured = ipsec_configured(cfg)
            self._pppoe_configured = self._pppoe_mapper().parse_config(cfg)["configured"]
            # Physical Ethernet ports only — a VLAN sub-interface has no module.
            self._transceiver_interfaces = physical_ethernet_interfaces(cfg)
            self._zone_chains = zone_chain_names(cfg)
        except Exception:
            if service.retired:
                return  # The instance was edited: its old service refuses to read.
            logger.exception("Broadcaster: config-state refresh error")

    def _push_unconfigured(self) -> None:
        """Give each card whose feature is not configured its empty payload.

        A gate that is still ``None`` (no config read yet) pushes nothing.
        """
        if self._vrrp_configured is False:
            self._push_to_all({"type": "vrrp-status", "data": vrrp_status_payload([])})
        if self._bgp_configured is False:
            self._push_to_all({"type": "bgp-status", "data": bgp_status_payload([])})
        if self._ipsec_configured is False:
            self._push_to_all({"type": "ipsec-status", "data": empty_ipsec_status()})
        if self._openvpn_configured is False:
            if self._openvpn_task is not None:
                self._openvpn_task.cancel()
                self._openvpn_task = None
            self._openvpn_payload = None
            self._push_to_all({"type": "openvpn-status", "data": empty_openvpn_status()})

    def _handle_openvpn_cycle(self) -> None:
        """Drive the concurrent OpenVPN status fetch and push the latest snapshot.

        Mirrors ``_handle_wg_cycle``: collect a completed fetch, start a new one
        when the cooldown has elapsed, and push the last good snapshot every cycle.
        ``ShowOpenvpn`` is slow/erratic, so it runs off the shared query path here.
        Pushes no snapshot before the first good read, nor after a refused one:
        the card keeps what it shows with the error.
        """
        try:
            # Collect a completed fetch. A failed or cancelled one keeps the
            # last snapshot.
            task = self._openvpn_task
            if task is not None and task.done():
                result = None
                if not task.cancelled():
                    try:
                        result = task.result()
                    except Exception:
                        logger.exception("Broadcaster: OpenVPN status fetch error")
                # First: an answer that cannot be parsed must not be collected again.
                self._openvpn_task = None
                self._last_openvpn_query_time = asyncio.get_event_loop().time()
                if result is not None:
                    self._openvpn_payload = None
                    self._openvpn_payload = build_openvpn_status(result)
                    if self._openvpn_payload is None:
                        self._push_error("openvpn-status", openvpn_read_errors(result))

            # Start a new fetch if the cooldown has elapsed.
            now = asyncio.get_event_loop().time()
            if (self._openvpn_task is None
                    and (now - self._last_openvpn_query_time) >= _OPENVPN_MIN_INTERVAL):
                self._openvpn_task = asyncio.create_task(
                    _fetch_gql_openvpn_status(self._service)
                )

            if self._openvpn_payload is not None:
                self._push_to_all({"type": "openvpn-status", "data": self._openvpn_payload})
        except Exception:
            logger.exception("Broadcaster: openvpn-status error")
            self._push_error("openvpn-status")

    def _broadcast_vrrp(self, gql: dict) -> None:
        """Parse live VRRP group state from the shared GraphQL result and push an event.

        A failed ``show vrrp`` keeps the last snapshot.
        """
        try:
            payload = build_vrrp_status(gql)
            if payload is None:
                self._push_error("vrrp-status", gql_errors(gql, VRRP_ALIAS))
                return
            self._push_to_all({"type": "vrrp-status", "data": payload})
        except Exception:
            logger.exception("Broadcaster: vrrp-status parse error")
            self._push_error("vrrp-status")

    def _broadcast_bgp(self, gql: dict) -> None:
        """Parse live BGP session state from the shared GraphQL result and push an event.

        A failed read keeps the last snapshot.
        """
        try:
            payload = build_bgp_status(gql, self._bgp_summary_peers)
            if payload is None:
                self._push_error("bgp-status", gql_errors(gql, BGP_ALIAS))
                return
            self._push_to_all({"type": "bgp-status", "data": payload})
        except Exception:
            logger.exception("Broadcaster: bgp-status parse error")
            self._push_error("bgp-status")

    def _broadcast_ipsec(self, gql: dict) -> None:
        """Parse live IPSec tunnel state from the shared GraphQL result and push an event.

        A failed read keeps the last snapshot.
        """
        try:
            payload = build_ipsec_status(gql)
            if payload is None:
                self._push_error("ipsec-status", gql_errors(gql, IPSEC_ALIAS))
                return
            self._push_to_all({"type": "ipsec-status", "data": payload})
        except Exception:
            logger.exception("Broadcaster: ipsec-status parse error")
            self._push_error("ipsec-status")

    def _broadcast_hardware(self, gql: dict) -> None:
        """Parse hardware sensor readings from the shared GraphQL result and push an event.

        A failed ``show environment sensors`` keeps the last snapshot.
        """
        try:
            payload = build_hardware_status(gql)
            if payload is None:
                self._push_error("hardware-sensors", gql_errors(gql, HARDWARE_ALIAS))
                return
            self._push_to_all({"type": "hardware-sensors", "data": payload})
        except Exception:
            logger.exception("Broadcaster: hardware-sensors parse error")
            self._push_error("hardware-sensors")

    def _pppoe_mapper(self) -> PPPoEServerMapper:
        return cast(
            PPPoEServerMapper,
            CommandMapperRegistry.get_mapper("pppoe_server", self._service.get_version() or ""),
        )

    def _handle_pppoe_cycle(self, *, start: bool) -> None:
        """Collect a completed PPPoE sessions fetch; start a new one each cycle.

        ``ShowSessionsAccelppp`` is a ~2s GraphQL call, so it runs off the shared
        query path (same pattern as OpenVPN) and is only started when pppoe-server
        is configured and a subscriber asked for ``pppoe-sessions``. A failed
        fetch pushes a ``pppoe-sessions`` error; one that got no answer is a missed poll.
        """
        try:
            if self._pppoe_task is not None and self._pppoe_task.done():
                try:
                    sessions = self._pppoe_task.result() or []
                except asyncio.CancelledError:
                    self._pppoe_task = None
                    return
                except Exception as exc:
                    self._pppoe_task = None
                    if isinstance(exc, PPPoESessionsUnavailable):
                        # A device answer, not a fault: no traceback.
                        logger.warning("Broadcaster: pppoe-sessions unavailable: %s", exc.detail)
                    else:
                        _log_live_gql_failure("Broadcaster: pppoe-sessions fetch", exc)
                    if not _got_no_answer(exc):
                        self._push_error(
                            "pppoe-sessions", exc.detail if isinstance(exc, PPPoESessionsUnavailable) else ""
                        )
                    return
                self._pppoe_task = None
                payload = {
                    "sessions": [s.model_dump() for s in sessions],
                    "total": len(sessions),
                }
                self._push_to_all({"type": "pppoe-sessions", "data": payload})

            if not start:
                return
            if not self._has_interest("pppoe-sessions"):
                return
            if self._pppoe_configured is None:
                # No config read yet: nothing is known about the server.
                return
            if not self._pppoe_configured:
                self._push_to_all({
                    "type": "pppoe-sessions",
                    "data": {"sessions": [], "total": 0},
                })
                return
            if self._pppoe_task is None:
                self._pppoe_task = asyncio.create_task(
                    load_pppoe_sessions(self._service, self._pppoe_mapper())
                )
        except Exception:
            logger.exception("Broadcaster: pppoe-sessions error")
            self._push_error("pppoe-sessions")

    def _handle_transceiver_cycle(self, *, start: bool) -> None:
        """Collect a completed DDM sweep and start the next one when due.

        One ``ethtool --module-info`` per physical port makes this cost scale
        with port count (~0.42 s each, measured), so it runs off the shared query
        path on its own task, is gated on a subscriber asking for
        ``transceiver-health``, and re-sweeps at most every
        ``_TRANSCEIVER_MIN_INTERVAL`` seconds regardless of the 3 s cycle.

        VLAN sub-interfaces are never swept: ``physical_ethernet_interfaces``
        returns only the top-level ``interfaces ethernet`` keys.
        """
        try:
            if self._transceiver_task is not None and self._transceiver_task.done():
                swept = self._transceiver_pending
                try:
                    result = self._transceiver_task.result()
                except asyncio.CancelledError:
                    self._transceiver_task = None
                    return
                except Exception:
                    logger.exception("Broadcaster: transceiver-health fetch error")
                    result = None
                self._transceiver_task = None
                self._last_transceiver_query_time = asyncio.get_event_loop().time()
                if result is not None:
                    self._push_to_all({
                        "type": "transceiver-health",
                        "data": build_transceiver_status(result, swept),
                    })

            if not start:
                return
            if not self._has_interest("transceiver-health"):
                return
            if self._transceiver_task is not None:
                return
            now = asyncio.get_event_loop().time()
            if (now - self._last_transceiver_query_time) < _TRANSCEIVER_MIN_INTERVAL:
                return
            if self._transceiver_interfaces is None:
                # No config read yet: the port list is unknown.
                return
            if not self._transceiver_interfaces:
                # No physical Ethernet ports configured: nothing to sweep.
                self._push_to_all({
                    "type": "transceiver-health",
                    "data": {"interfaces": [], "total": 0},
                })
                self._last_transceiver_query_time = now
                return
            # Freeze the swept list so the aliases the reply is parsed against
            # match the query even if config changes mid-flight.
            self._transceiver_pending = list(self._transceiver_interfaces)
            self._transceiver_task = asyncio.create_task(
                _fetch_gql_transceivers(self._service, self._transceiver_pending)
            )
        except Exception:
            logger.exception("Broadcaster: transceiver-health error")
            self._push_error("transceiver-health")

    def _handle_firewall_cycle(self, *, start: bool) -> None:
        """Collect a completed firewall-statistics fetch and start the next when due.

        ``show firewall statistics`` walks every nft ruleset, so it stays off the
        shared dashboard query. It runs only while a subscriber asked for
        ``firewall-statistics``, and at most every ``_FIREWALL_STATS_MIN_INTERVAL``.
        """
        try:
            if self._firewall_task is not None and self._firewall_task.done():
                try:
                    text = self._firewall_task.result()
                except asyncio.CancelledError:
                    self._firewall_task = None
                    return
                except Exception:
                    logger.exception("Broadcaster: firewall-statistics fetch error")
                    text = None
                self._firewall_task = None
                self._last_firewall_query_time = asyncio.get_event_loop().time()
                if text is not None and self._zone_chains is not None:
                    zone_chains = self._zone_chains
                    parsed = parse_firewall_statistics(text)
                    self._push_to_all({
                        "type": FIREWALL_STATS_INTEREST,
                        "data": {
                            "rules": [rule.model_dump() for rule in parsed.rules],
                            "zone_chains": {
                                "ipv4": sorted(zone_chains.get("ipv4") or []),
                                "ipv6": sorted(zone_chains.get("ipv6") or []),
                            },
                        },
                    })

            if not start:
                return
            if not self._has_interest(FIREWALL_STATS_INTEREST):
                return
            if self._firewall_task is not None:
                return
            if self._zone_chains is None:
                # No config read yet: the zone chains are unknown.
                return
            now = asyncio.get_event_loop().time()
            if (now - self._last_firewall_query_time) < _FIREWALL_STATS_MIN_INTERVAL:
                return
            self._firewall_task = asyncio.create_task(
                fetch_firewall_statistics_text(self._service)
            )
        except Exception:
            logger.exception("Broadcaster: firewall-statistics error")
            self._push_error(FIREWALL_STATS_INTEREST)

    def _on_task_done(self, fut: asyncio.Future) -> None:
        """Clean up if _run() exits unexpectedly."""
        if fut.cancelled():
            return
        exc = fut.exception()
        if exc:
            logger.error("Broadcaster _run crashed for %s: %s", self._key, exc)
            self._unregister()
            self._cancel_fetches()

    # ------------------------------------------------------------------
    # Main loop
    # ------------------------------------------------------------------

    async def _poll(self) -> bool:
        """One poll cycle; False when the service was retired while it answered."""
        service = self._service
        slow = self._cycle % _SLOW_EVERY == 0
        if slow:
            # Refresh config-derived gates before building the query.
            await self._refresh_config_state()
        targets = self._cached_qos_targets
        vrrp = self._vrrp_configured is True
        bgp = self._bgp_configured is True
        ipsec = self._ipsec_configured is True
        if service.retired:
            return False
        if slow:
            # Full query: counters + system info + QoS + sensors + VRRP + BGP + IPSec
            gql = await _fetch_graphql_dashboard(service, qos_targets=targets, include_vrrp=vrrp, include_bgp=bgp, include_ipsec=ipsec)
        else:
            # Fast query: interface counters + QoS
            gql = await _fetch_graphql_fast(service, qos_targets=targets)
        if service.retired:
            return False

        # A missed sample (None) keeps the last snapshot. A timeout is not a card error.
        if gql is not None:
            self._broadcast_interface_counters(gql)
            if targets is not None:
                self._broadcast_qos(gql, targets)
            if slow:
                self._broadcast_system_info(gql)
                self._broadcast_hardware(gql)
            if slow and vrrp:
                self._broadcast_vrrp(gql)
            if slow and bgp:
                self._broadcast_bgp(gql)
            if slow and ipsec:
                self._broadcast_ipsec(gql)
        if slow:
            self._push_unconfigured()
            # WireGuard peers come from the config; the live summary
            # runs on its own task.
            self._handle_wg_cycle()

        # OpenVPN runs on its own concurrent task (slow/erratic op) so it
        # never blocks the shared queries above; driven every cycle.
        if self._openvpn_configured:
            self._handle_openvpn_cycle()

        # PPPoE traffic history needs a sample on every 3-second cycle.
        # The in-flight task guard prevents overlapping session queries.
        self._handle_pppoe_cycle(start=True)

        # Transceiver DDM is one ethtool per physical port, so its own
        # task re-sweeps on a 15 s floor rather than every cycle.
        self._handle_transceiver_cycle(start=True)
        self._handle_firewall_cycle(start=True)

        self._cycle += 1
        return True

    def _interval(self) -> float:
        """Seconds between two poll cycles."""
        return _FAST_INTERVAL

    async def _run(self) -> None:
        # The task starts inside whichever request subscribed first and would
        # inherit its staging marker: the dashboard shows the router itself.
        # Nor are its reads that request's (config_revisions).
        candidate_state.staging_feature.set(None)
        config_revisions.outside_request()
        try:
            while self._subscribers:
                if self._service_is_current() and not await self._poll():
                    continue  # the service changed: read the new one at once
                await asyncio.sleep(self._interval())
        except asyncio.CancelledError:
            raise
        finally:
            self._cancel_fetches()


# Global broadcaster registry: instance_id -> DeviceDataBroadcaster
# Entries are added on first subscribe and removed when the last subscriber leaves.
_broadcasters: dict[str, DeviceDataBroadcaster] = {}


def _get_broadcaster(service) -> DeviceDataBroadcaster:
    """Return the existing broadcaster for this device instance, creating one if needed.

    One that still holds a retired service goes on with ``service``.
    """
    key: str = service.config.instance_id
    if key not in _broadcasters:
        _broadcasters[key] = DeviceDataBroadcaster(key, service)
    _broadcasters[key].use_service(service)
    return _broadcasters[key]
