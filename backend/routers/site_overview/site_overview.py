"""
Site overview: one live stream for every router in a site.

Read-only. The routers are read by ``router_summary``, one shared pump per
router however many people have the overview open; the pumps stop when their
last subscriber leaves.

- The instances come from ``site_access``. Each kind of event is gated per
  instance on the feature that shows the same data elsewhere (``_FEATURES``),
  and an instance the user may read none of is left out. No connected instance
  is needed.
- For browsers only: an API token reads one router at a time.
- On a fixed deadline, and when a revocation names the user or an instance of
  the stream, the login and the grants are asked again. The stream ends when
  the login is over or anything it was opened with has changed; the browser
  opens it again and gets the new answer.
"""

import asyncio
import json
import logging
import time
from typing import Any, AsyncIterator, Dict, List, Mapping, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse

import device_keys
import revocation_bus
from fastapi_permissions import require_browser_login
from middleware.session import read_login, service_instance
from org_scope import request_scoped_conn
from rbac_permissions import FeatureGroup
from router_summary import RouterSummaryPump, summary_pump
from session_vyos_service import instance_service
from site_access import SiteInstance, readable_site_instances
from stream_auth import RecheckClock, fail_closed

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/sites", tags=["site-overview"])

# Event -> the feature a viewer needs to receive it. ``state`` goes to everyone the router is listed for.
_FEATURES = {
    "system": FeatureGroup.SYSTEM,
    "interfaces": FeatureGroup.INTERFACES,
    "vrrp": FeatureGroup.HIGH_AVAILABILITY,
}

# A quiet stream sends a comment this often, so that no proxy takes it for dead.
_KEEP_ALIVE_SECONDS = 10.0


def _sse(event: str, data: Any) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


def _described(one: SiteInstance) -> Dict[str, Any]:
    """What the page is told of a router before it answers. Never its API key."""
    return {
        "instance_id": one.row["instance_id"],
        "name": one.row["instance_name"],
        "host": one.row["host"],
        "port": one.row["port"],
        "is_active": one.row["is_active"],
        "shows": sorted(kind for kind, feature in _FEATURES.items() if feature in one.features),
    }


async def _read_site(request: Request, site_id: str, user_id: str) -> Tuple[List[SiteInstance], int]:
    """The site's readable instances, and when their rows were read (``device_keys.read_time``)."""
    row_read = device_keys.read_time()
    async with request_scoped_conn(request) as conn:
        return await readable_site_instances(conn, request, site_id, user_id, _FEATURES.values()), row_read


async def _login_is_good(request: Request) -> bool:
    async with request_scoped_conn(request) as conn:
        login = await read_login(conn, request)
    return login is not None and bool(login["in_date"])


def _pump_of(row: Mapping[str, Any], row_read: int) -> Optional[RouterSummaryPump]:
    """The row's pump, or None when there is none to be had: the next recheck tries again.

    One instance must not end the stream of all the others.
    """
    try:
        return summary_pump(instance_service(service_instance(row, row_read), row["org_id"]))
    except HTTPException:  # being edited, or logged where it was raised
        return None
    except Exception:
        logger.exception("Site overview: no service for instance %s", row["instance_id"])
        return None


class _Overview:
    """The pumps one stream listens to, joined into one queue of ``(instance_id, event)``."""

    def __init__(self) -> None:
        self.events: asyncio.Queue = asyncio.Queue(maxsize=256)
        self._joined: Dict[str, Tuple[RouterSummaryPump, asyncio.Queue, asyncio.Task]] = {}

    def join(self, instances: List[SiteInstance], row_read: int) -> None:
        """Listen to every active router, and give a pump whose instance was edited its new service."""
        for one in instances:
            if not one.row["is_active"]:
                continue
            instance_id = one.row["instance_id"]
            pump = _pump_of(one.row, row_read)
            joined = self._joined.get(instance_id)
            if pump is None or (joined and joined[0] is pump):
                continue
            if joined:  # that pump crashed, and this one took its place
                self._leave(*joined)
            kinds = {"state", *_described(one)["shows"]}
            queue = pump.subscribe()
            task = asyncio.create_task(self._forward(instance_id, queue, kinds))
            self._joined[instance_id] = (pump, queue, task)

    async def _forward(self, instance_id: str, queue: asyncio.Queue, kinds: set) -> None:
        while True:
            event = await queue.get()
            if event["type"] in kinds:
                await self.events.put((instance_id, event))

    def leave(self) -> None:
        for joined in self._joined.values():
            self._leave(*joined)
        self._joined.clear()

    @staticmethod
    def _leave(pump: RouterSummaryPump, queue: asyncio.Queue, task: asyncio.Task) -> None:
        task.cancel()
        pump.unsubscribe(queue)


@router.get("/{site_id}/overview/stream", dependencies=[Depends(require_browser_login)])
async def stream_site_overview(request: Request, site_id: str) -> StreamingResponse:
    """
    Server-Sent Events with the live state of every router in a site.

    - ``site``: the routers of the stream and the time here, once, first. No router for a site that is
      unknown, of another organization, or that the user may read nothing of: the three look alike.
    - ``state``: ``online``, ``no-answer`` or ``no-data`` with the time of the last answer.
    - ``system``: version, uptime, and load, memory and disk in percent.
    - ``interfaces``: byte counters per interface, the time they were read, and the default route's interface.
    - ``vrrp``: the running groups with their state and virtual addresses.

    Every event but ``site`` is ``{"instance_id", "data"}``. A value that was not read is null; a VRRP
    group that is configured and not running has the state null.
    """
    user = getattr(request.state, "user", None)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")
    user_id: str = user["id"]
    instances, row_read = await _read_site(request, site_id, user_id)
    described = [_described(one) for one in instances]
    ids = {one["instance_id"] for one in described}

    async def events() -> AsyncIterator[str]:
        overview = _Overview()
        revocations = revocation_bus.subscribe()
        clock = RecheckClock()

        async def unchanged() -> bool:
            if not await _login_is_good(request):
                return False
            now, read = await _read_site(request, site_id, user_id)
            if [_described(one) for one in now] != described:
                return False
            overview.join(now, read)
            return True

        next_event: Optional[asyncio.Task] = None
        next_revocation: Optional[asyncio.Task] = None
        try:
            yield _sse("site", {"now": time.time(), "instances": described})
            overview.join(instances, row_read)
            while not await request.is_disconnected():
                next_event = next_event or asyncio.create_task(overview.events.get())
                next_revocation = next_revocation or asyncio.create_task(revocations.get())
                await asyncio.wait(
                    {next_event, next_revocation},
                    timeout=min(clock.remaining(), _KEEP_ALIVE_SECONDS),
                    return_when=asyncio.FIRST_COMPLETED,
                )
                revoked = False
                if next_revocation.done():
                    payload, next_revocation = next_revocation.result(), None
                    revoked = any(
                        revocation_bus.payload_matches(payload, user_id=user_id, instance_id=one) for one in ids
                    )
                if (clock.due() or revoked) and (await fail_closed(unchanged)).close_reason is not None:
                    break
                if next_event.done():
                    (instance_id, event), next_event = next_event.result(), None
                    yield _sse(event["type"], {"instance_id": instance_id, "data": event["data"]})
                else:
                    yield ": keep-alive\n\n"
        finally:
            for task in (next_event, next_revocation):
                if task is not None:
                    task.cancel()
            overview.leave()
            revocation_bus.unsubscribe(revocations)

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
