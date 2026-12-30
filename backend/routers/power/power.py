"""
System Power Management Router

API endpoints for managing VyOS system power actions (reboot, poweroff).
Uses RBAC permission system - actions require WRITE and GET /status requires
READ permission on the POWER feature.

Uses session-based architecture - VyOS instance comes from user's active session.
"""

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from typing import Any, Callable, Literal, Optional, cast
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
import re
import uuid
from contextlib import AbstractAsyncContextManager

from session_vyos_service import get_live_vyos_service
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.power import PowerMapper
from vyos_service import VyOSService
from fastapi_permissions import require_read_permission, require_write_permission
from org_scope import request_scoped_conn
from rbac_permissions import FeatureGroup
from events.event_manager import event_manager, EVENT_POWER_STATUS
import logging
logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/power", tags=["power"])


def _utcnow() -> datetime:
    """Naive UTC now, the form scheduledTime is stored in."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _device_zone(vyos_timezone: Optional[str]) -> ZoneInfo:
    """The device's timezone; UTC, the VyOS default, when none is set or the name is unknown."""
    try:
        return ZoneInfo(vyos_timezone or "UTC")
    except (ValueError, OSError, ZoneInfoNotFoundError):
        return ZoneInfo("UTC")


def _current_offset(zone: ZoneInfo) -> timedelta:
    """The zone's UTC offset now.

    powerctrl.py schedules and reports with the offset in force when it runs,
    also for a date on the other side of a daylight-saving change.
    """
    return _utcnow().replace(tzinfo=timezone.utc).astimezone(zone).utcoffset() or timedelta()


def _utc(scheduled_time: Optional[datetime]) -> Optional[datetime]:
    """Timezone-aware UTC for JSON serialization."""
    return scheduled_time.replace(tzinfo=ZoneInfo("UTC")) if scheduled_time else None


# How long a cancelled action is still reported as cancelled, so the banner
# can show the notice; after that the row reads as nothing scheduled.
CANCELLED_NOTICE_WINDOW = timedelta(seconds=30)


# powerctrl.py parses 'at' with strptime("%H:%M") and hands 'in' to shutdown
# as a minute count; anything else comes back as a 200 with an error line.
_AT_TIME = re.compile(r"(?:[01]?\d|2[0-3]):[0-5]?\d", re.ASCII)
_AT_DATE = re.compile(r"\d{4}-\d{2}-\d{2}", re.ASCII)
# At most 7 significant digits (under 10 million minutes) once leading zeros
# are stripped, so int() and the timedelta below cannot fail. The modal uses
# the same bound.
_IN_MINUTES = re.compile(r"[1-9]\d{0,6}", re.ASCII)
_AT_DETAIL = "Time (HH:MM) required for 'at' action"
_DATE_DETAIL = "Date must be a calendar date (YYYY-MM-DD)"
_DATE_ACTION_DETAIL = "A date can only be given for the 'at' action"
_PASSED_DETAIL = "That date and time has already passed on the router"
_NO_TIMEZONE_DETAIL = "Could not read the router's timezone"
_IN_DETAIL = "Minutes (a whole number from 1 to 9999999) required for 'in' action"
# powerctrl.py answers a rejected request with HTTP 200 and one of these lines.
_TRACEBACK_MARKER = "Traceback (most recent call last)"
_REJECTED_MARKERS = ("Invalid", "Error", "Failed", "Could not", "Incorrect")


# ========================================================================
# Pydantic Models
# ========================================================================


class PowerActionRequest(BaseModel):
    """Request model for power actions."""

    action: Literal["now", "at", "in", "cancel"] = Field(
        ..., description="Action type: now, at, in, or cancel"
    )
    value: Optional[str] = Field(
        None, description="Value for 'at' (HH:MM) or 'in' (minutes)"
    )
    date: Optional[str] = Field(
        None,
        description="Day for 'at' (YYYY-MM-DD) in the router's timezone; without it the next time the clock reads 'value'",
    )


class PowerActionResponse(BaseModel):
    """Response from power action."""

    success: bool
    message: str
    scheduled_time: Optional[datetime] = None


class PowerStatusResponse(BaseModel):
    """Response for power status check."""

    scheduled: bool
    id: Optional[str] = None
    action_type: Optional[str] = None
    scheduled_time: Optional[datetime] = None
    scheduled_by: Optional[str] = None
    scheduled_by_name: Optional[str] = None
    cancelled: bool = False
    cancelled_by: Optional[str] = None
    cancelled_by_name: Optional[str] = None


# ========================================================================
# Helper: Power op paths
# ========================================================================


def _power_mapper(service: VyOSService) -> PowerMapper:
    """The power op paths for this device."""
    return cast(
        PowerMapper,
        CommandMapperRegistry.get_mapper("power", service.get_version() or ""),
    )


# ========================================================================
# Helper: Parse Scheduled Time from VyOS
# ========================================================================


def parse_scheduled_time(output: str, vyos_timezone: Optional[str] = None) -> Optional[datetime]:
    """
    Parse scheduled time from VyOS 'show reboot' output and convert to UTC.

    Example output: "Reboot is scheduled 2025-12-23 19:32:49"

    Args:
        output: VyOS command output
        vyos_timezone: VyOS timezone (e.g., "America/Chicago"). If provided,
                      the parsed time is treated as being in this timezone
                      and converted to UTC. UTC when it is not known.

    Returns:
        datetime in UTC, or None if parsing fails
    """
    if not output or not isinstance(output, str):
        return None

    # Match pattern: "Reboot is scheduled YYYY-MM-DD HH:MM:SS"
    # or "Poweroff is scheduled YYYY-MM-DD HH:MM:SS"
    match = re.search(
        r"(Reboot|Poweroff) is scheduled (\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})", output
    )

    if not match:
        return None
    try:
        reported = datetime.strptime(match.group(2), "%Y-%m-%d %H:%M:%S")
        return reported - _current_offset(_device_zone(vyos_timezone))
    except (ValueError, OverflowError):
        return None


async def get_scheduled_power_status(
    conn_factory: Callable[[], AbstractAsyncContextManager[Any]],
    instance_id: str,
    get_service: Callable[[], VyOSService],
) -> PowerStatusResponse:
    """Latest stored power action for the instance, checked against the device.

    Shared by GET /status, the SSE initial push and the banner poller.
    scheduledTime is stored as naive UTC (see parse_scheduled_time and the
    _utcnow() writes), so it is compared against NOW() AT TIME ZONE 'UTC', not
    a tz-aware NOW(): under a non-UTC database session timezone a bare NOW()
    shifts the comparison by the offset and hides pending actions.

    A cancelled row is reported as cancelled, without asking the device (the
    cancel already ran shutdown -c), for CANCELLED_NOTICE_WINDOW after the
    cancel, and as nothing scheduled after that. For a pending row,
    `show reboot` decides: nothing scheduled there drops that row (by id, and
    only while it is still not cancelled, so a cancel or a new schedule that
    lands during the device call survives); a failed check, or no service to
    check with, keeps it.
    """
    async with conn_factory() as conn:
        await conn.execute(
            """
            DELETE FROM scheduled_power_actions
            WHERE "instanceId" = $1
              AND "scheduledTime" < (NOW() AT TIME ZONE 'UTC')
            """,
            instance_id,
        )

        result = await conn.fetchrow(
            """
            SELECT id, "actionType", "scheduledTime", "scheduledBy", "scheduledByName",
                   cancelled, "cancelledBy", "cancelledByName", "cancelledAt"
            FROM scheduled_power_actions
            WHERE "instanceId" = $1
              AND "scheduledTime" > (NOW() AT TIME ZONE 'UTC')
            ORDER BY "createdAt" DESC
            LIMIT 1
            """,
            instance_id,
        )

    if not result:
        return PowerStatusResponse(scheduled=False)

    def status(scheduled: bool) -> PowerStatusResponse:
        return PowerStatusResponse(
            scheduled=scheduled,
            id=result["id"],
            action_type=result["actionType"],
            scheduled_time=_utc(result["scheduledTime"]),
            scheduled_by=result["scheduledBy"],
            scheduled_by_name=result["scheduledByName"],
            cancelled=result["cancelled"],
            cancelled_by=result["cancelledBy"],
            cancelled_by_name=result["cancelledByName"],
        )

    if result["cancelled"]:
        cancelled_at = result["cancelledAt"]
        if cancelled_at and cancelled_at > _utcnow() - CANCELLED_NOTICE_WINDOW:
            return status(scheduled=False)
        return PowerStatusResponse(scheduled=False)

    # The connection above is closed first so no DB connection is held across
    # the device call. Only whether a time is present matters here, so no
    # timezone conversion is needed.
    try:
        service = get_service()
        response = await run_in_threadpool(
            service.device.show, path=_power_mapper(service).get_status_show_path()
        )
        if response.status != 200 or response.error:
            raise RuntimeError(f"VyOS command failed: {response.error}")
        output = response.result if isinstance(response.result, str) else ""
        still_scheduled = parse_scheduled_time(output) is not None
    except Exception as exc:
        # The poller runs this every 10 s; log the expected failures (no
        # session yet, device unreachable) without a traceback.
        logger.debug("Could not check the scheduled power action: %r", exc)
        still_scheduled = True

    if not still_scheduled:
        async with conn_factory() as conn:
            await conn.execute(
                """
                DELETE FROM scheduled_power_actions
                WHERE id = $1
                  AND cancelled = false
                """,
                result["id"],
            )
        return PowerStatusResponse(scheduled=False)

    return status(scheduled=True)


async def get_vyos_timezone(service) -> Optional[str]:
    """
    Get the timezone configured on the VyOS device.

    Returns:
        Timezone string (e.g., "America/Chicago") or None when none is set.
        Raises when the config cannot be read.
    """
    full_config = await run_in_threadpool(service.get_full_config)
    return full_config.get("system", {}).get("time-zone")


def _dated_start(time: str, day: str, zone: ZoneInfo) -> datetime:
    """The device-local time to send so the action fires at ``time`` on ``day``; 400 when it cannot.

    The device counts the minutes to the given time with its current UTC
    offset, so a date after a daylight-saving change would fire an hour off;
    the time sent carries that difference. A time already passed is refused
    here: the device answers it with a traceback, or acts at once when it
    passed less than a minute ago. A time the clock reads twice, when
    daylight-saving time ends, means the first of the two still ahead.
    """
    if not _AT_DATE.fullmatch(day):
        raise HTTPException(status_code=400, detail=_DATE_DETAIL)
    now = _utcnow()
    try:
        wanted = datetime.strptime(f"{day} {time}", "%Y-%m-%d %H:%M")
        for fold in (0, 1):
            local = wanted.replace(tzinfo=zone, fold=fold)
            fires_at = local.astimezone(timezone.utc).replace(tzinfo=None)
            if fires_at > now:
                return fires_at + _current_offset(zone)
    except (ValueError, OverflowError):
        raise HTTPException(status_code=400, detail=_DATE_DETAIL)
    raise HTTPException(status_code=400, detail=_PASSED_DETAIL)


def _action_path(
    mapper: PowerMapper, body: PowerActionRequest, zone: ZoneInfo
) -> tuple[list[str], Optional[datetime]]:
    """Op path for the action and, for 'in', the UTC time it fires; 400 on a bad value."""
    if body.date is not None and body.action != "at":
        raise HTTPException(status_code=400, detail=_DATE_ACTION_DETAIL)
    if body.action == "at":
        if not body.value or not _AT_TIME.fullmatch(body.value):
            raise HTTPException(status_code=400, detail=_AT_DETAIL)
        if body.date is None:
            return mapper.get_at_path(body.value), None
        start = _dated_start(body.value, body.date, zone)
        return mapper.get_at_path(start.strftime("%H:%M"), start.date()), None
    if body.action == "in":
        minutes = (body.value or "").lstrip("0")
        if not _IN_MINUTES.fullmatch(minutes):
            raise HTTPException(status_code=400, detail=_IN_DETAIL)
        return mapper.get_in_path(minutes), _utcnow() + timedelta(minutes=int(minutes))
    if body.action == "cancel":
        return mapper.get_cancel_path(), None
    return mapper.get_now_path(), None


def _check_reply(response) -> None:
    """500 when the device call failed or powerctrl crashed, 400 when it rejected the request."""
    crashed = isinstance(response.result, str) and _TRACEBACK_MARKER in response.result
    if response.status != 200 or response.error or crashed:
        logger.warning(
            "Power action failed (status %s): %s",
            response.status,
            response.result if crashed else response.error,
        )
        raise HTTPException(status_code=500, detail="VyOS command failed")
    if isinstance(response.result, str) and any(
        marker in response.result for marker in _REJECTED_MARKERS
    ):
        raise HTTPException(status_code=400, detail=response.result.strip())


def _shown_name(user) -> Optional[str]:
    """The name an action is recorded under: a user without a name is shown by their email."""
    return user.get("name") or user.get("email")


async def _mark_cancelled(request: Request, user, instance_id) -> None:
    """Mark every pending action cancelled: powerctrl cancel runs shutdown -c,
    which drops whichever reboot or poweroff is scheduled."""
    async with request_scoped_conn(request) as conn:
        await conn.execute(
            """
            UPDATE scheduled_power_actions
            SET cancelled = true,
                "cancelledBy" = $1,
                "cancelledByName" = $2,
                "cancelledAt" = $4
            WHERE "instanceId" = $3
              AND cancelled = false
            """,
            user["id"],
            _shown_name(user),
            instance_id,
            _utcnow(),
        )


async def _store_schedule(request: Request, kind: str, scheduled_time: datetime, user, instance_id) -> None:
    """Replace the stored schedule for the instance: a new shutdown replaces
    whichever reboot or poweroff was pending."""
    async with request_scoped_conn(request) as conn:
        await conn.execute(
            """
            DELETE FROM scheduled_power_actions
            WHERE "instanceId" = $1
            """,
            instance_id,
        )

        # Generate CUID-like id
        action_id = f"c{uuid.uuid4().hex[:24]}"

        await conn.execute(
            """
            INSERT INTO scheduled_power_actions
            (id, "instanceId", "actionType", "scheduledTime", "scheduledBy", "scheduledByName")
            VALUES ($1, $2, $3, $4, $5, $6)
            """,
            action_id,
            instance_id,
            kind,
            scheduled_time,
            user["id"],
            _shown_name(user),
        )


async def _run_power_action(
    request: Request, body: PowerActionRequest, kind: Literal["reboot", "poweroff"]
) -> Optional[datetime]:
    """Send the action to the device and update the stored schedule.

    Returns the scheduled UTC time for 'at' and 'in', else None.
    """
    service = get_live_vyos_service(request)
    user = request.state.user
    instance_id = request.state.instance["id"]

    # 'at' takes and replies with the device-local time, so the timezone converts it.
    # Without it a date could fire at another hour, so that is refused; a time
    # alone is read by the device itself and only its stored copy may be off.
    vyos_timezone = None
    if body.action == "at":
        try:
            vyos_timezone = await get_vyos_timezone(service)
        except Exception as exc:
            logger.warning("Could not read the timezone for a scheduled %s: %r", kind, exc)
            if body.date is not None:
                raise HTTPException(status_code=502, detail=_NO_TIMEZONE_DETAIL)
    path, scheduled_time = _action_path(
        _power_mapper(service), body, _device_zone(vyos_timezone)
    )

    try:
        if kind == "reboot":
            response = await run_in_threadpool(service.device.reboot, path=path)
        else:
            response = await run_in_threadpool(service.device.poweroff, path=path)
        _check_reply(response)

        if body.action == "at":
            output = response.result if isinstance(response.result, str) else ""
            scheduled_time = parse_scheduled_time(output, vyos_timezone)
            if not scheduled_time:
                logger.warning("Could not read the scheduled %s time from %r", kind, response.result)
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")

    if body.action == "cancel":
        await _mark_cancelled(request, user, instance_id)
    elif scheduled_time:
        await _store_schedule(request, kind, scheduled_time, user, instance_id)

    # Notify SSE subscribers of power status change
    # Power actions are scheduled per instance row, not per router.
    event_manager.emit_to_instance(instance_id, EVENT_POWER_STATUS, None)
    return scheduled_time


# ========================================================================
# Endpoint: Reboot
# ========================================================================


@router.post("/reboot", response_model=PowerActionResponse)
async def reboot_system(request: Request, body: PowerActionRequest):
    """
    Reboot the VyOS system.

    Options:
    - now: Reboot immediately without confirmation
    - at: Reboot at specific time (HH:MM format), on a date when one is given
    - in: Reboot in X minutes
    - cancel: Cancel a pending reboot
    """
    await require_write_permission(request, FeatureGroup.POWER)

    scheduled_time = await _run_power_action(request, body, "reboot")

    if body.action == "now":
        message = "System is rebooting now"
    elif body.action == "cancel":
        message = "Reboot cancelled"
    elif scheduled_time:
        message = f"Reboot scheduled for {scheduled_time}"
    else:
        message = "Reboot scheduled"

    return PowerActionResponse(success=True, message=message, scheduled_time=_utc(scheduled_time))


# ========================================================================
# Endpoint: Poweroff
# ========================================================================


@router.post("/poweroff", response_model=PowerActionResponse)
async def poweroff_system(request: Request, body: PowerActionRequest):
    """
    Poweroff the VyOS system.

    Options:
    - now: Poweroff immediately without confirmation
    - at: Poweroff at specific time (HH:MM format), on a date when one is given
    - in: Poweroff in X minutes
    - cancel: Cancel a pending poweroff
    """
    await require_write_permission(request, FeatureGroup.POWER)

    scheduled_time = await _run_power_action(request, body, "poweroff")

    if body.action == "now":
        message = "System is powering off now"
    elif body.action == "cancel":
        message = "Poweroff cancelled"
    elif scheduled_time:
        message = f"Poweroff scheduled for {scheduled_time}"
    else:
        message = "Poweroff scheduled"

    return PowerActionResponse(success=True, message=message, scheduled_time=_utc(scheduled_time))


# ========================================================================
# Endpoint: Status Check
# ========================================================================


@router.get("/status", response_model=PowerStatusResponse)
async def get_power_status(request: Request):
    """
    Check if a reboot or poweroff is scheduled for the current instance.

    The banner re-reads this on the SSE power_status signal.
    Requires READ permission on POWER feature.
    """
    await require_read_permission(request, FeatureGroup.POWER)

    service = get_live_vyos_service(request)
    instance_id = request.state.instance["id"]
    return await get_scheduled_power_status(
        lambda: request_scoped_conn(request),
        instance_id,
        lambda: service,
    )
