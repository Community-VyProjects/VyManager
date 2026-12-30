"""Sign-in and authorization helpers for long-lived streams."""

import asyncio
import logging
import time
from dataclasses import dataclass

from fastapi import WebSocket
import revocation_bus
from middleware.session import connected_instance_id, login_token, read_login, still_acts_on
from org_scope import ws_conn, ws_org_conn
from rbac_permissions import FeatureGroup, PermissionLevel, check_permission

logger = logging.getLogger(__name__)

DENIED = "Permissions revoked"
FAILED = "Authorization check failed"
LOGIN_GONE = "Session revoked"
LOGIN_EXPIRED = "Session expired"
INSTANCE_LEFT = "Active instance removed"


@dataclass(frozen=True)
class StreamRecheck:
    allowed: bool
    failed: bool = False

    @property
    def close_reason(self) -> str | None:
        if self.failed:
            return FAILED
        if not self.allowed:
            return DENIED
        return None


RECHECK_EVERY = 30.0  # seconds


class RecheckClock:
    """When a stream's access is next asked again: on a fixed deadline, however busy the stream is.

    A recheck that waits for the stream to fall quiet never runs on a stream that keeps sending.
    """

    def __init__(self, every: float = RECHECK_EVERY, now=time.monotonic) -> None:
        self._every = every
        self._now = now
        self._due_at = now() + every

    def remaining(self) -> float:
        """Seconds until the next recheck is due, never below zero."""
        return max(0.0, self._due_at - self._now())

    def due(self) -> bool:
        """True once per deadline: the caller rechecks now, and the next deadline starts."""
        if self._now() < self._due_at:
            return False
        self._due_at = self._now() + self._every
        return True


async def fail_closed(check) -> StreamRecheck:
    """Run an access check. An error closes the stream instead of leaving it open."""
    try:
        return StreamRecheck(allowed=bool(await check()))
    except Exception:
        logger.exception("Authorization recheck failed")
        return StreamRecheck(allowed=False, failed=True)


class SignInRefused(Exception):
    """A WebSocket was not signed in; ``reason`` is what its client is told."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


@dataclass(frozen=True)
class SignedIn:
    user_id: str
    instance_id: str


async def _signed_in_user(conn, websocket: WebSocket) -> str:
    """The user whose login the WebSocket's cookie carries. Raises ``SignInRefused`` when it is over."""
    login = await read_login(conn, websocket)
    if login is None:
        raise SignInRefused(LOGIN_GONE)
    if not login["in_date"]:
        raise SignInRefused(LOGIN_EXPIRED)
    return login["user_id"]


async def sign_in_websocket(websocket: WebSocket) -> SignedIn:
    """Who opened this WebSocket, and the instance that login is connected to.

    The HTTP middlewares do not run for a WebSocket, so this is their answer for one. The
    caller still checks the permission its feature needs. Raises ``SignInRefused``.
    """
    if getattr(websocket.app.state, "db_pool", None) is None:
        raise SignInRefused("Database not available")
    if login_token(websocket) is None:
        raise SignInRefused("Not authenticated")
    try:
        async with ws_conn(websocket) as conn:
            user_id = await _signed_in_user(conn, websocket)
            instance_id = await connected_instance_id(conn, websocket, user_id)
    except SignInRefused:
        raise
    except Exception as exc:
        logger.exception("WebSocket sign-in failed")
        raise SignInRefused(FAILED) from exc
    if instance_id is None:
        raise SignInRefused("No active instance. Connect to an instance first.")
    return SignedIn(user_id=user_id, instance_id=instance_id)


async def stream_close_reason(
    websocket: WebSocket,
    user_id: str,
    instance_id: str,
    feature: FeatureGroup,
) -> str | None:
    """Why this WebSocket may not go on, or None: its sign-in and its permission, asked again."""
    reason = None

    async def check() -> bool:
        nonlocal reason
        async with ws_org_conn(websocket, user_id, instance_id) as conn:
            try:
                await _signed_in_user(conn, websocket)
            except SignInRefused as refused:
                reason = refused.reason
                return False
            # The permission first: a removed grant also ends the hold on the instance.
            if not await check_permission(conn, user_id, instance_id, feature, PermissionLevel.WRITE):
                reason = DENIED
            elif not await still_acts_on(conn, websocket, user_id, instance_id):
                reason = INSTANCE_LEFT
        return reason is None

    result = await fail_closed(check)
    return FAILED if result.failed else reason


async def watch_stream_access(
    websocket: WebSocket,
    user_id: str,
    instance_id: str,
    feature: FeatureGroup,
    on_close,
) -> None:
    """Return, after ``on_close(reason)``, once the WebSocket may not go on.

    Asked every ``RECHECK_EVERY`` seconds, and at once when a matching revocation arrives.
    """
    queue = revocation_bus.subscribe()
    clock = RecheckClock()
    try:
        while True:
            try:
                # Not wait_for: see run_until_first_ends.
                async with asyncio.timeout(clock.remaining()):
                    payload = await queue.get()
                revoked = revocation_bus.payload_matches(
                    payload, user_id=user_id, instance_id=instance_id
                )
            except TimeoutError:
                revoked = False
            if not (clock.due() or revoked):
                continue
            reason = await stream_close_reason(websocket, user_id, instance_id, feature)
            if reason:
                logger.warning(
                    "Closing the %s stream of user %s on instance %s: %s",
                    feature.value, user_id, instance_id, reason,
                )
                await on_close(reason)
                return
    finally:
        revocation_bus.unsubscribe(queue)
