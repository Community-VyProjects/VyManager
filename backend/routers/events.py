"""
SSE Events Router

Provides a Server-Sent Events endpoint that streams banner status updates
(config diff, commit-confirm, power status, pending changes, commits) to
connected clients in real time. Each client is sent the events it may read
(EVENT_READS).

Replaces frontend polling of /vyos/config/diff, /vyos/config/commit-confirm/status,
and /vyos/power/status with a single persistent connection.
"""

import asyncio
import json
import logging
from collections import Counter
from typing import Any, Dict, FrozenSet, Optional

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse
from starlette.concurrency import run_in_threadpool

from session_vyos_service import cached_session_service, get_live_vyos_service, _session_device_registry
from fastapi_permissions import instance_permissions, require_instance
from middleware.session import active_instance, still_acts_on, uses_api_token
from org_scope import request_scoped_conn
from rbac_permissions import FeatureGroup, PermissionLevel
from stream_auth import RECHECK_EVERY, RecheckClock, fail_closed
import revocation_bus
from events.event_manager import (
    event_manager,
    EVENT_CONFIG_COMMITTED,
    EVENT_CONFIG_DIFF,
    EVENT_COMMIT_CONFIRM,
    EVENT_PENDING_CHANGES,
    EVENT_POWER_STATUS,
)
import commit_confirm_state
import device_keys
from config_state import ReadMetWrite
from routers.power.power import get_scheduled_power_status

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/events", tags=["events"])

# Background poller task reference
_poller_task: Optional[asyncio.Task] = None
POLL_INTERVAL = 10  # seconds


# ============================================================================
# Access rechecks and who is watching
# ============================================================================

# The feature a user needs read on to be sent each event: the one its REST route asks for.
# None: anyone on the instance. Pending changes are such a signal: it carries nothing, and the
# list it makes the page fetch gives a user without read on the configuration their own.
# An event that is not named here is sent to nobody.
EVENT_READS: Dict[str, Optional[FeatureGroup]] = {
    EVENT_CONFIG_DIFF: FeatureGroup.CONFIGURATION,
    EVENT_COMMIT_CONFIRM: FeatureGroup.CONFIGURATION,
    EVENT_CONFIG_COMMITTED: FeatureGroup.CONFIGURATION,
    EVENT_POWER_STATUS: FeatureGroup.POWER,
    EVENT_PENDING_CHANGES: None,
}


async def heard_events(conn, request: Request) -> FrozenSet[str]:
    """The banner events this request's user may be sent on its instance."""
    permissions = await instance_permissions(request, conn, require_instance(request))
    return frozenset(
        event for event, feature in EVENT_READS.items()
        if feature is None or permissions.get(feature) in (PermissionLevel.READ, PermissionLevel.WRITE)
    )


async def stream_access_holds(conn, request: Request, user_id: str, instance_id: str, hears: FrozenSet[str]) -> bool:
    """True only while the request still acts on this instance and its user may be sent the same events.

    A stream whose user gained or lost one of them ends too: the client
    connects again and gets the state and the events it may read now.
    """
    if not await still_acts_on(conn, request, user_id, instance_id):
        return False
    return await heard_events(conn, request) == hears


async def banner_access_revoked(check) -> bool:
    """Close the banner stream when its access is gone, differs or cannot be checked."""
    result = await fail_closed(check)
    return result.close_reason is not None


# Open banner streams of API token clients, per instance. A token client has no row in
# ``active_sessions``, so its open stream is what says someone still watches the instance.
_token_streams: Counter[str] = Counter()


async def _watched_instance_ids(conn, instance_ids: list[str]) -> list[str]:
    """The subset of instance_ids someone still acts on: a browser session, or a token client's open stream."""
    signed_in = set(await _get_instance_ids_with_active_sessions(conn, instance_ids))
    return [iid for iid in instance_ids if iid in signed_in or _token_streams[iid] > 0]


async def _get_instance_ids_with_active_sessions(conn, instance_ids: list[str]) -> list[str]:
    """Return the subset of instance_ids that have at least one active session."""
    if not instance_ids:
        return []
    rows = await conn.fetch(
        'SELECT DISTINCT "instanceId" FROM active_sessions WHERE "instanceId" = ANY($1)',
        instance_ids,
    )
    return [row["instanceId"] for row in rows]


# ============================================================================
# SSE Endpoint
# ============================================================================

@router.get("/banners")
async def banner_events(request: Request):
    """
    SSE stream for banner status updates.

    Sends events when config diff, commit-confirm, power status or pending
    changes change, and when a commit is written to the history. The client
    receives instant updates from mutations and periodic checks for external
    changes (e.g. CLI config edits).

    Open to every user of the instance: which events they are sent goes by
    what they may read (EVENT_READS).
    """
    instance = active_instance(request)
    if not instance:
        if uses_api_token(request):
            require_instance(request)  # the 404 that says to name one in the request
        # No active instance yet. Return an idle stream instead of erroring, so the
        # client's EventSource doesn't spin in an error/reconnect loop. It ends after a
        # while: the client connects again and gets the real one if there is an instance by then.
        async def idle_stream():
            try:
                yield _format_sse("banner_state", {})
                await asyncio.sleep(RECHECK_EVERY)
            except asyncio.CancelledError:
                pass  # Client disconnected; end the idle stream.

        return StreamingResponse(
            idle_stream(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "X-Accel-Buffering": "no",
                "Connection": "keep-alive",
            },
        )

    instance_id = instance["id"]
    user_id = request.state.user["id"]
    by_token = uses_api_token(request)

    async def _access_revoked(hears: FrozenSet[str]) -> bool:
        """Re-check the user still acts on this instance and may be sent these events."""
        async def check() -> bool:
            async with request_scoped_conn(request) as conn:
                return await stream_access_holds(conn, request, user_id, instance_id, hears)

        return await banner_access_revoked(check)

    async def event_stream():
        # Subscribed when the body starts, not when the handler returns: a client that
        # leaves before the first frame never runs this generator, and would leave the
        # subscription and the count behind for the poller. The first frame is the whole
        # state, so nothing emitted before this point is missed.
        queue: Optional[asyncio.Queue] = None
        revocations = revocation_bus.subscribe()
        if by_token:
            _token_streams[instance_id] += 1
        clock = RecheckClock()
        waiting: set = set()

        def concerns_us(payload: str) -> bool:
            return revocation_bus.payload_matches(payload, user_id=user_id, instance_id=instance_id)

        try:
            # Asked after the stream listens for revocations: one from here on is heard.
            try:
                async with request_scoped_conn(request) as conn:
                    hears = await heard_events(conn, request)
            except Exception:
                logger.exception("Permissions of a banner stream could not be read; it ends, and its client asks again")
                return
            queue = event_manager.subscribe(instance_id, hears)
            # Send initial state immediately on connect
            initial = await _gather_banner_state(request, hears)
            # Reading it can take as long as the router does: not sent to a user who lost access meanwhile.
            meanwhile = [revocations.get_nowait() for _ in range(revocations.qsize())]
            if any(concerns_us(payload) for payload in meanwhile) and await _access_revoked(hears):
                return
            yield _format_sse("banner_state", initial)

            while True:
                # Wake on a banner event, a revocation notification, or the
                # recheck deadline — whichever comes first.
                get_event = asyncio.ensure_future(queue.get())
                get_revoke = asyncio.ensure_future(revocations.get())
                waiting = {get_event, get_revoke}
                done, pending = await asyncio.wait(
                    waiting, timeout=clock.remaining(),
                    return_when=asyncio.FIRST_COMPLETED)
                for fut in pending:
                    fut.cancel()

                if get_revoke in done and concerns_us(get_revoke.result()):
                    if await _access_revoked(hears):
                        break
                # Both can be done in one wake-up. The event is off the queue by then, so it
                # is sent here or lost; the recheck above comes first, so that a user who
                # just lost access does not get it.
                if get_event in done:
                    yield f"data: {get_event.result()}\n\n"

                # The deadline re-checks access even if no notification arrived, and
                # however many events did (a stream must never hold a transaction
                # open between checks).
                if clock.due():
                    if await _access_revoked(hears):
                        break
                    if not done:
                        yield ": keepalive\n\n"
        except asyncio.CancelledError:
            pass  # Client disconnected; finally unsubscribes.
        finally:
            # A client that left during the wait leaves both reads pending on queues
            # nobody will write to again.
            for fut in waiting:
                fut.cancel()
            if queue is not None:
                event_manager.unsubscribe(instance_id, queue)
            revocation_bus.unsubscribe(revocations)
            if by_token:
                _token_streams[instance_id] -= 1
                if _token_streams[instance_id] <= 0:
                    del _token_streams[instance_id]

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )


def _format_sse(event_type: str, data: Any) -> str:
    """Format a payload as an SSE data frame."""
    payload = json.dumps({"type": event_type, "data": data}, default=str)
    return f"data: {payload}\n\n"


# ============================================================================
# State Gathering (shared by SSE initial push and background poller)
# ============================================================================

def _reached_its_router(instance_id: str) -> bool:
    """Whether the row shares its router's state (device_keys): not before the router answered it, as after a restart."""
    return device_keys.key_for(instance_id) != instance_id


async def _gather_banner_state(request: Request, hears: FrozenSet[str]) -> Dict[str, Any]:
    """Collect current config_diff, commit_confirm, and power_status for an instance: those of the events heard."""
    instance_id = require_instance(request)["id"]
    state: Dict[str, Any] = {}
    if EVENT_CONFIG_DIFF in hears:
        state["config_diff"] = await _get_config_diff_state(request)
    elif not _reached_its_router(instance_id):
        # Read for what it does, not for what it says: the pending changes the page asks for
        # next are kept from the row until its router has answered it.
        await _get_config_diff_state(request)
    if EVENT_COMMIT_CONFIRM in hears:
        state["commit_confirm"] = _get_commit_confirm_state(instance_id)
    if EVENT_POWER_STATUS in hears:
        state["power_status"] = await _get_power_status_state(request)
    return state


def _no_config_changes() -> Dict[str, Any]:
    return {
        "has_changes": False,
        "added": [],
        "removed": [],
        "modified": [],
        "summary": {"added": 0, "removed": 0, "modified": 0},
        "discard_keeps": False,
    }


async def _config_diff_for(instance_id: str, service: Any, during_a_write: str = "raise") -> Dict[str, Any]:
    """Diff the device config against the saved baseline (SSE push and poller).

    ``during_a_write``: see ``saved_config.banner_trees``.
    """
    from routers.config.config import read_unsaved_changes

    return await run_in_threadpool(read_unsaved_changes, service, instance_id, during_a_write=during_a_write)


async def _get_config_diff_state(request: Request) -> Dict[str, Any]:
    """Get config diff state without going through the HTTP endpoint."""
    try:
        service = get_live_vyos_service(request)
        return await _config_diff_for(require_instance(request)["id"], service, during_a_write="known")
    except Exception:
        logger.exception("Failed to get config diff for SSE")
        return _no_config_changes()


def _get_commit_confirm_state(instance_id: str) -> Dict[str, Any]:
    """Get the row's commit-confirm state (commit_confirm_state.status), no device I/O."""
    return commit_confirm_state.status(instance_id, cached_session_service(instance_id))


async def _get_power_status_state(request: Request) -> Dict[str, Any]:
    """Get power status: the stored row, checked against the device."""
    try:
        status = await get_scheduled_power_status(
            lambda: request_scoped_conn(request),
            require_instance(request)["id"],
            lambda: get_live_vyos_service(request),
        )
        return status.model_dump(mode="json")
    except Exception:
        logger.exception("Failed to get power status for SSE")
        return {"scheduled": False}


# ============================================================================
# Background Poller
# ============================================================================

async def _poll_banner_state_for_device(
    instance_ids: list[str],
    app_state: Any,
) -> None:
    """
    Poll the banner state of one router and emit events to each of its
    subscribed instance rows only if that row's state has changed
    (``emit_change``).

    ``instance_ids`` are the subscribed rows verified on one router (see
    ``device_keys``; an unverified row is polled alone). The config diff is
    router state, so it is read once, through one row; only that row gets
    the data. The others get a refetch signal when it changed and read it
    with their own key, so a key revoked since it was verified is refused.

    What no subscriber of a row may be sent is not read for it, but for one
    config read that a row not verified yet needs to be shown its router's
    pending changes.
    """
    group_key = device_keys.key_for(instance_ids[0])

    # --- Config diff: read once, through the first row whose read works ---
    services = []
    for iid in instance_ids:
        try:
            services.append((iid, _session_device_registry.get(iid)))
        except KeyError:
            continue
    config_diff_data = None
    fresh = None
    reader = None
    for iid, service in services:
        if not event_manager.hears(iid, EVENT_CONFIG_DIFF) and _reached_its_router(iid):
            continue
        try:
            config_diff_data = await _config_diff_for(iid, service)
            fresh = getattr(service, "_cached_config", None)
            reader = iid
            break
        except ReadMetWrite:
            # VyManager is committing to this router: what was read may be half
            # of it. Nothing is pushed; the write's own events and the next
            # tick tell the pages.
            break
        except Exception:
            logger.debug("Poller: failed to get config diff through instance %s", iid)
    # A row whose key the router refused during this tick (device_keys.rejected)
    # is no longer on the router's key: it gets nothing read with another key.
    instance_ids = [iid for iid in instance_ids if device_keys.key_for(iid) == group_key]
    if config_diff_data is not None:
        if fresh is not None:
            # The router changed under the other rows' cached reads: drop them,
            # so each row's next read goes out with its own credentials.
            for _iid, service in services:
                if getattr(service, "_cached_config", None) is not fresh:
                    service._cached_config = None
        for iid in instance_ids:
            # Only the row whose key made this read gets its data. The
            # others get the refetch signal and read with their own key,
            # so a key revoked on the router is refused, not served.
            payload = {"config_diff": config_diff_data} if iid == reader else None
            event_manager.emit_change(iid, EVENT_CONFIG_DIFF, config_diff_data, payload)

    # --- Commit confirm (per row: whether the row arms one is a row setting) ---
    for iid in instance_ids:
        if not event_manager.hears(iid, EVENT_COMMIT_CONFIRM):
            continue
        if cached_session_service(iid) is None:
            # Without the row's service its settings are unknown here; the
            # status route (which reads the instance row) stays the source.
            continue
        try:
            cc_data = _get_commit_confirm_state(iid)
            event_manager.emit_change(iid, EVENT_COMMIT_CONFIRM, cc_data, {"commit_confirm": cc_data})
        except Exception:
            logger.debug("Poller: failed to get commit-confirm for instance %s", iid)

    # --- Power status (scheduled per instance row) ---
    db_pool = app_state.db_pool
    if not db_pool:
        return
    for instance_id in instance_ids:
        if not event_manager.hears(instance_id, EVENT_POWER_STATUS):
            continue
        try:
            status = await get_scheduled_power_status(
                db_pool.acquire,
                instance_id,
                lambda iid=instance_id: _session_device_registry.get(iid),
            )
            # Only the refetch signal: each client reads the status through GET /status.
            event_manager.emit_change(instance_id, EVENT_POWER_STATUS, status.model_dump(mode="json"), None)
        except Exception:
            logger.debug("Poller: failed to get power status for instance %s", instance_id)


async def start_banner_poller(app_state: Any) -> None:
    """
    Background task that periodically checks banner state for all instances
    with active SSE subscribers and emits events when state changes.
    """
    logger.info("Banner SSE poller started (interval: %ds)", POLL_INTERVAL)

    while True:
        try:
            await asyncio.sleep(POLL_INTERVAL)

            instance_ids = event_manager.get_subscribed_instance_ids()
            if not instance_ids:
                continue

            # Skip instances that have no active VyOS sessions so we never hit
            # the VyOS API (and its FUSE filesystem) for signed-out users. A token
            # client's open stream counts as one: it has no session row.
            db_pool = getattr(app_state, "db_pool", None)
            if db_pool:
                try:
                    async with db_pool.acquire() as conn:
                        instance_ids = await _watched_instance_ids(conn, instance_ids)
                except Exception:
                    pass  # assume all valid when DB is unavailable
            if not instance_ids:
                continue

            # Poll each router once, concurrently.
            by_device: Dict[str, list[str]] = {}
            for iid in instance_ids:
                by_device.setdefault(device_keys.key_for(iid), []).append(iid)
            tasks = [
                _poll_banner_state_for_device(sorted(iids), app_state)
                for iids in by_device.values()
            ]
            await asyncio.gather(*tasks, return_exceptions=True)

        except asyncio.CancelledError:
            logger.info("Banner SSE poller stopped")
            break
        except Exception:
            logger.exception("Banner poller error")


def start_poller(app_state: Any) -> asyncio.Task:
    """Start the background poller and return the task."""
    global _poller_task
    _poller_task = asyncio.create_task(start_banner_poller(app_state))
    return _poller_task


def stop_poller() -> None:
    """Cancel the background poller task."""
    global _poller_task
    if _poller_task and not _poller_task.done():
        _poller_task.cancel()
