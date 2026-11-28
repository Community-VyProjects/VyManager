"""
Site Dashboard Router - one live stream for every router in a site.

Read-only. Rather than polling the routers itself, the stream subscribes to
each instance's shared ``DeviceDataBroadcaster`` (the same pump behind the
per-instance dashboard) and multiplexes the events, tagged with the instance
they came from. A router already open on someone's dashboard costs nothing
extra, and the pumps stop when their last subscriber leaves.

Security / safety notes:
- The instance list comes from ``site_access`` (the site updates rollup uses
  the same query). Each event type is then gated per instance on the same
  feature the per-instance stream uses: SYSTEM for system info, INTERFACES for
  interface counters, HIGH_AVAILABILITY for VRRP. An instance with none of
  them is left out. No active instance session is needed.
- Interface counters are reduced to per-router totals server side, so the
  stream never carries per-port detail.
- Browser sessions only. Every 30 s, and on a revocation notice for the user,
  the stream re-checks that the login session is alive and the user's access
  is unchanged, and closes otherwise (the client reconnects with the new set).
- API keys only build transient services and are never logged or sent.
"""

import asyncio
import json
import logging
import time
from datetime import datetime
from typing import Dict, List, Optional

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse

import revocation_bus
from dashboard_broadcaster import _get_broadcaster
from org_scope import org_id_from_state, request_scoped_conn
from rbac_permissions import FeatureGroup, PermissionLevel, check_permission
from session_vyos_service import cached_session_service
from site_access import site_instances_for_user
from stream_auth import fail_closed
from vyos_service import VyOSDeviceConfig, VyOSService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/sites", tags=["site-dashboard"])

# Broadcaster event type -> the feature a viewer needs to receive it.
_EVENT_FEATURES = {
    "system-info": FeatureGroup.SYSTEM,
    "interface-counters": FeatureGroup.INTERFACES,
    "vrrp-status": FeatureGroup.HIGH_AVAILABILITY,
}

# A router that has sent nothing for this long is reported unreachable. The
# broadcaster's fast cycle is 3 s plus a fetch that may take up to 15 s.
_STALE_AFTER_SECONDS = 30.0
# How often the stream re-checks the login session and the user's access.
_RECHECK_SECONDS = 30.0
# How often the loop wakes with no events, to notice stale routers.
_TICK_SECONDS = 5.0

_COUNTER_FIELDS = (
    "rx_bytes", "tx_bytes", "rx_packets", "tx_packets",
    "rx_errors", "tx_errors", "rx_dropped", "tx_dropped",
)


def interface_totals(counters: dict) -> dict:
    """Reduce an ``interface-counters`` payload to one router-wide total.

    Loopback is left out: it carries no transit traffic and would inflate
    the totals.
    """
    interfaces = [
        i for i in (counters or {}).get("interfaces") or []
        if i.get("interface") != "lo"
    ]
    totals = {f: sum(int(i.get(f) or 0) for i in interfaces) for f in _COUNTER_FIELDS}
    totals["interfaces"] = len(interfaces)
    return totals


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


async def _allowed_features(request: Request, site_id: str, user_id: str) -> Dict[str, dict]:
    """instance_id -> {"row": record, "events": set of permitted event types}."""
    async with request_scoped_conn(request) as conn:
        rows, sees_all = await site_instances_for_user(conn, site_id, user_id)
        org_id = org_id_from_state(request)
        allowed: Dict[str, dict] = {}
        for row in rows:
            events = set()
            for event, feature in _EVENT_FEATURES.items():
                if sees_all or await check_permission(
                    conn, user_id, row["id"], feature, PermissionLevel.READ, org_id=org_id
                ):
                    events.add(event)
            if events:
                allowed[row["id"]] = {"row": row, "events": events}
        return allowed


def _service_for(row) -> VyOSService:
    """The instance's session service if one exists, else a transient one.

    A transient service is never registered, so it cannot shadow the settings
    (commit-confirm and the like) a real session builds for this instance.
    """
    existing = cached_session_service(row["id"])
    if existing is not None:
        return existing
    return VyOSService(
        VyOSDeviceConfig(
            hostname=row["host"],
            apikey=row["apiKey"] or "",
            version=row["vyosVersion"] or "1.5",
            protocol=row["protocol"] or "https",
            port=row["port"] or 443,
            verify=row["verifySsl"] or False,
            timeout=row["timeout"] or 10,
            instance_id=row["id"],
        )
    )


async def _session_alive(request: Request, session_id: str) -> bool:
    async with request_scoped_conn(request) as conn:
        expires_at: Optional[datetime] = await conn.fetchval(
            'SELECT "expiresAt" FROM sessions WHERE id = $1', session_id
        )
    # Same comparison as the auth middleware: naive UTC timestamps.
    return expires_at is not None and expires_at > datetime.utcnow()


@router.get("/{site_id}/dashboard/stream")
async def stream_site_dashboard(request: Request, site_id: str):
    """
    Server-Sent Events stream with live data for every router in a site.

    Events (every payload carries ``instance_id`` except ``site``):

    - ``site``: the routers in this stream, sent once on connect.
    - ``instance-status``: ``connecting`` / ``online`` / ``unreachable`` / ``inactive``.
    - ``system-info``: version, uptime, load, memory and disk, every ~15 s.
    - ``interface-totals``: summed interface counters, every ~3 s.
    - ``vrrp-status``: VRRP groups and their state, when VRRP is configured.
    """
    user = getattr(request.state, "user", None)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")
    session_id = getattr(request.state, "session_id", None)
    if not session_id:
        raise HTTPException(status_code=403, detail="The site dashboard needs a browser session")
    user_id: str = user["id"]

    allowed = await _allowed_features(request, site_id, user_id)
    if not allowed:
        # Unknown site, foreign site, or nothing this user may read in it.
        raise HTTPException(status_code=404, detail="Site not found")
    granted = {iid: frozenset(a["events"]) for iid, a in allowed.items()}

    async def access_changed() -> bool:
        async def unchanged() -> bool:
            if not await _session_alive(request, session_id):
                return False
            now = await _allowed_features(request, site_id, user_id)
            return {iid: frozenset(a["events"]) for iid, a in now.items()} == granted

        return (await fail_closed(unchanged)).close_reason is not None

    async def event_generator():
        merged: asyncio.Queue = asyncio.Queue(maxsize=256)
        revocations = revocation_bus.subscribe()
        subscriptions = []
        pumps: List[asyncio.Task] = []
        status: Dict[str, str] = {}
        last_seen: Dict[str, float] = {}

        async def pump(instance_id: str, queue: asyncio.Queue, events: frozenset) -> None:
            while True:
                event = await queue.get()
                if event.get("type") in events:
                    await merged.put((instance_id, event))

        try:
            for iid, entry in allowed.items():
                row = entry["row"]
                if not row["isActive"]:
                    status[iid] = "inactive"
                    continue
                broadcaster = _get_broadcaster(_service_for(row))
                queue = broadcaster.subscribe()
                subscriptions.append((broadcaster, queue))
                pumps.append(asyncio.create_task(pump(iid, queue, granted[iid])))
                status[iid] = "connecting"

            yield _sse("site", {
                "site_id": site_id,
                "instances": [
                    {
                        "instance_id": iid,
                        "name": entry["row"]["name"],
                        "host": entry["row"]["host"],
                        "port": entry["row"]["port"],
                        "vyos_version": entry["row"]["vyosVersion"],
                        "is_active": entry["row"]["isActive"],
                        "events": sorted(granted[iid]),
                    }
                    for iid, entry in allowed.items()
                ],
            })
            for iid, state in status.items():
                yield _sse("instance-status", {"instance_id": iid, "status": state})

            started = last_check = time.monotonic()
            while True:
                if await request.is_disconnected():
                    break
                get_event = asyncio.ensure_future(merged.get())
                get_revoke = asyncio.ensure_future(revocations.get())
                done, pending = await asyncio.wait(
                    {get_event, get_revoke}, timeout=_TICK_SECONDS,
                    return_when=asyncio.FIRST_COMPLETED,
                )
                for fut in pending:
                    fut.cancel()
                now = time.monotonic()

                if get_revoke in done and revocation_bus.payload_matches(
                    get_revoke.result(), user_id=user_id
                ):
                    if await access_changed():
                        break
                    last_check = now

                if get_event in done:
                    iid, event = get_event.result()
                    last_seen[iid] = now
                    if status[iid] != "online":
                        status[iid] = "online"
                        yield _sse("instance-status", {"instance_id": iid, "status": "online"})
                    kind, data = event["type"], event.get("data") or {}
                    if kind == "interface-counters":
                        kind, data = "interface-totals", interface_totals(data)
                    yield _sse(kind, {"instance_id": iid, "data": data})

                for iid, state in status.items():
                    if state in ("inactive", "unreachable"):
                        continue
                    if now - last_seen.get(iid, started) > _STALE_AFTER_SECONDS:
                        status[iid] = "unreachable"
                        yield _sse("instance-status", {"instance_id": iid, "status": "unreachable"})

                if now - last_check >= _RECHECK_SECONDS:
                    if await access_changed():
                        break
                    last_check = now
                    yield ": keep-alive\n\n"
        finally:
            for task in pumps:
                task.cancel()
            for broadcaster, queue in subscriptions:
                broadcaster.unsubscribe(queue)
            revocation_bus.unsubscribe(revocations)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
