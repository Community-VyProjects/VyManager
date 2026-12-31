"""The little a site overview shows of one router, read by one shared pump per router.

The dashboard's pump reads every feature of the one router somebody works on.
An overview has every router of a site open at once, so this pump asks only for
what a row shows: the interface byte counters every ``_COUNTERS_EVERY`` seconds
and, every ``_SLOW_EVERY`` polls, load, memory, disk, the default route and the
VRRP configuration. All of it is GraphQL, and never the whole configuration.

The ops are the cheap ones, measured on both labs: ``SystemStatus`` takes 0.3 to
0.5 s where ``ShowUptime``, ``ShowMemory`` and ``ShowVersion`` take 0.05 s together.
``show vrrp`` has no cheap form (over 2 s, most of it CPU), so only a router
with VRRP groups is asked, less often, and in a request of its own that holds
up nothing else.
"""

import asyncio
import json
import logging
import time
from typing import Any, Dict, List, Optional, Tuple, cast

import httpx

from dashboard_broadcaster import DeviceDataBroadcaster, _interface_counters_field, _wraps, parse_gql_load
from gql_show import gql_errors, gql_result, gql_succeeded, gql_text, op_field
from utils.vyos_config_parser import parse_vyos_config
from vrrp_status import build_vrrp_status, vrrp_gql_fields
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.high_availability import HighAvailabilityMapper
from vyos_mappers.system.default_route import DefaultRouteMapper

logger = logging.getLogger(__name__)

_COUNTERS_EVERY = 5.0  # seconds between two polls
_SLOW_EVERY = 3  # every third poll also reads load, memory, disk, route and VRRP configuration
_VRRP_EVERY = 2  # every second slow poll also runs ``show vrrp``, where VRRP is configured
# A router that is off must be told from a slow one: connecting is quick, an answer may take a while.
_TIMEOUT = httpx.Timeout(15.0, connect=5.0)
# An answered router counts as lost after this many polls in a row without an answer.
_MISSES_TO_LOSE = 2

ONLINE = "online"
NO_ANSWER = "no-answer"  # not reached, or no reply in time
NO_DATA = "no-data"  # it replied, but not with live data: GraphQL is off or the key is refused


def _high_availability(version: str) -> HighAvailabilityMapper:
    return cast(HighAvailabilityMapper, CommandMapperRegistry.get_mapper("high_availability", version))


def _default_route(version: str) -> DefaultRouteMapper:
    return cast(DefaultRouteMapper, CommandMapperRegistry.get_mapper("default_route", version))


_VRRP_CONFIG = "VrrpConfig"
# What ``ShowConfig`` answers for a path without configuration (both labs).
_EMPTY_CONFIG = "Configuration under specified path is empty"


def _document(fields: List[str]) -> dict:
    return {"query": "{ " + " ".join(fields) + " }"}


def build_summary_query(api_key: str, version: str, *, slow: bool) -> dict:
    """The GraphQL body of one poll."""
    k = json.dumps(api_key)
    fields = [_interface_counters_field(k)]
    if slow:
        fields += [
            op_field("Uptime", "ShowUptime", k),
            op_field("Memory", "ShowMemory", k),
            op_field("Version", "ShowVersion", k),
            op_field("Storage", "ShowStorage", k),
            *_default_route(version).gql_fields(k),
            op_field(_VRRP_CONFIG, "ShowConfig", k, {"path": _high_availability(version).get_vrrp_config_path()}),
        ]
    return _document(fields)


def build_vrrp_query(api_key: str, version: str) -> dict:
    """The GraphQL body that reads the running state of the VRRP groups."""
    return _document(vrrp_gql_fields(json.dumps(api_key), _high_availability(version)))


async def _ask(service, payload: dict) -> Tuple[Optional[dict], str]:
    """One request: the answered fields with ``ONLINE``, or None with why there are none."""
    config = service.config
    url = f"{config.protocol}://{config.hostname}:{config.port}/graphql"
    try:
        async with httpx.AsyncClient(verify=config.verify, timeout=_TIMEOUT) as client:
            resp = await client.post(url, json=payload, auth=("vyos", str(config.apikey)))
        data = resp.json().get("data") if resp.status_code == 200 else None
    except Exception as exc:
        if _wraps(exc, (httpx.TransportError,)):
            logger.debug("Site overview: no answer from %s (%s)", config.hostname, type(exc).__name__)
            return None, NO_ANSWER
        logger.warning("Site overview: unreadable answer from %s (%s)", config.hostname, type(exc).__name__)
        return None, NO_DATA
    if not isinstance(data, dict) or not any(gql_succeeded(data, alias) for alias in data):
        logger.debug("Site overview: no live data from %s (HTTP %d)", config.hostname, resp.status_code)
        return None, NO_DATA
    return data, ONLINE


async def fetch_summary(service, *, slow: bool) -> Tuple[Optional[dict], str]:
    """One poll."""
    return await _ask(service, build_summary_query(str(service.config.apikey), service.get_version() or "", slow=slow))


async def fetch_vrrp(service) -> Optional[dict]:
    """The answer to ``show vrrp``, or None."""
    gql, _outcome = await _ask(service, build_vrrp_query(str(service.config.apikey), service.get_version() or ""))
    return gql


def _percent(part: Any, whole: Any) -> Optional[float]:
    if not isinstance(part, (int, float)) or not isinstance(whole, (int, float)) or whole <= 0:
        return None
    return round(part / whole * 100, 1)


def build_system(gql: dict) -> Optional[dict]:
    """Version, uptime, load, memory and disk as percentages; None when none of them was read."""
    uptime, memory, version, storage = (
        result if isinstance(result, dict) else None
        for result in (gql_result(gql, alias) for alias in ("Uptime", "Memory", "Version", "Storage"))
    )
    if uptime is None and memory is None and version is None and storage is None:
        return None
    load = parse_gql_load(uptime or {})
    memory = memory or {}
    try:
        disk = float(storage["use_percentage"]) if storage else None
    except (KeyError, TypeError, ValueError):
        disk = None
    return {
        "version": (version or {}).get("version"),
        "uptime": load["uptime"],
        "cpu": load["load_1min"],
        "memory": _percent(memory.get("used"), memory.get("total")),
        "disk": disk,
    }


def build_interfaces(gql: dict) -> Optional[List[dict]]:
    """The byte counters of every interface but the loopback; None when the read failed."""
    rows = gql_result(gql, "InterfaceCounters")
    if not isinstance(rows, list):
        return None
    return [
        {"name": row["ifname"], "rx_bytes": row.get("rx_bytes") or 0, "tx_bytes": row.get("tx_bytes") or 0}
        for row in rows
        if row.get("ifname") and row["ifname"] != "lo"
    ]


def virtual_addresses(gql: dict, version: str) -> Optional[Dict[str, List[str]]]:
    """Configured group name -> its virtual addresses, which ``show vrrp`` does not name.

    Empty without VRRP, None when the read failed. ``ShowConfig`` answers in
    config text whatever format it is asked for (both labs).
    """
    text = gql_text(gql, _VRRP_CONFIG)
    if text is None:
        return {} if _EMPTY_CONFIG in gql_errors(gql, _VRRP_CONFIG) else None
    parsed = _high_availability(version).parse_config({"high-availability": {"vrrp": parse_vyos_config(text)}})
    return {
        group["name"]: sorted(entry["address"] for entry in group["addresses"])
        for group in parsed["vrrp"]["groups"]
    }


def build_vrrp(gql: dict, addresses: Dict[str, List[str]]) -> Optional[List[dict]]:
    """The running groups with their virtual addresses; None when ``show vrrp`` failed."""
    status = build_vrrp_status(gql)
    if status is None:
        return None
    return [
        {"name": g["name"], "vrid": g["vrid"], "state": g["state"], "addresses": addresses.get(g["name"], [])}
        for g in status["groups"]
    ]


class RouterSummaryPump(DeviceDataBroadcaster):
    """The dashboard pump's lifecycle with a small poll.

    Events: ``state`` (``ONLINE``, ``NO_ANSWER`` or ``NO_DATA``) when it changes,
    ``interfaces`` on every poll, ``system`` on the slow ones, ``vrrp`` on some of those. A
    failed part keeps what was last sent. A new subscriber is sent the latest
    of each first, so it does not wait for the next slow poll.
    """

    def _start_over(self) -> None:
        super()._start_over()
        self._latest: Dict[str, dict] = {}
        self._state: Optional[str] = None
        self._misses = 0
        self._last_answer: Optional[float] = None
        self._default_interface: Optional[str] = None
        self._virtual_addresses: Dict[str, List[str]] = {}
        self._slow_polls = 0

    def _registry(self) -> Dict[str, Any]:
        return _pumps

    def _interval(self) -> float:
        return _COUNTERS_EVERY

    def subscribe(self, interests: Optional[set[str]] = None) -> asyncio.Queue:
        queue = super().subscribe(interests)
        for event in self._latest.values():
            queue.put_nowait(event)
        return queue

    def _send(self, kind: str, data: Any) -> None:
        self._latest[kind] = {"type": kind, "data": data}
        self._push_to_all(self._latest[kind])

    def _set_state(self, state: str) -> None:
        if state != self._state:
            self._state = state
            self._send("state", {"state": state, "last_answer": self._last_answer})

    async def _poll(self) -> bool:
        service = self._service
        slow = self._cycle % _SLOW_EVERY == 0
        gql, outcome = await fetch_summary(service, slow=slow)
        if service.retired:
            return False
        if gql is None:
            # The next poll is a slow one, so a router that comes back is shown whole at once.
            self._cycle = 0
            self._slow_polls = 0
            self._misses += 1
            if outcome != NO_ANSWER or self._state != ONLINE or self._misses >= _MISSES_TO_LOSE:
                self._set_state(outcome)
            return True
        self._misses = 0
        self._last_answer = time.time()
        self._set_state(ONLINE)
        self._cycle += 1
        try:
            version = service.get_version() or ""
            self._broadcast(gql, version, slow)
            if slow:
                return await self._poll_vrrp(service, virtual_addresses(gql, version))
        except Exception:
            logger.exception("Site overview: unreadable summary of instance %s", self._key)
        return True

    async def _poll_vrrp(self, service, addresses: Optional[Dict[str, List[str]]]) -> bool:
        """Sends the groups when it is their turn or their configuration changed; False when the service retired."""
        due = self._slow_polls % _VRRP_EVERY == 0
        self._slow_polls += 1
        if addresses is None:  # unread: the last ones hold
            addresses = self._virtual_addresses
        elif addresses != self._virtual_addresses:
            self._virtual_addresses = addresses
            due = True
        if not due:
            return True
        if not addresses:
            self._send("vrrp", {"groups": []})
            return True
        gql = await fetch_vrrp(service)
        if service.retired:
            return False
        groups = build_vrrp(gql, addresses) if gql is not None else None
        if groups is not None:
            self._send("vrrp", {"groups": groups})
        return True

    def _broadcast(self, gql: dict, version: str, slow: bool) -> None:
        if slow:
            system = build_system(gql)
            if system is not None:
                self._send("system", system)
            routes = _default_route(version)
            if routes.answered(gql):
                self._default_interface = routes.interface(gql)
        interfaces = build_interfaces(gql)
        if interfaces is not None:
            self._send(
                "interfaces",
                {"at": self._last_answer, "default": self._default_interface, "interfaces": interfaces},
            )


# instance_id -> its running pump; added on first use, removed with the last subscriber.
_pumps: Dict[str, RouterSummaryPump] = {}


def summary_pump(service) -> RouterSummaryPump:
    """The instance's pump, polling through ``service`` when the one it holds is retired."""
    key: str = service.config.instance_id
    if key not in _pumps:
        _pumps[key] = RouterSummaryPump(key, service)
    _pumps[key].use_service(service)
    return _pumps[key]
