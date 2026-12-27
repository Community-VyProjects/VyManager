"""Authorization helpers for long-lived streams."""

import logging
import time
from dataclasses import dataclass

from fastapi import WebSocket
import revocation_bus
from org_scope import ws_org_conn
from rbac_permissions import FeatureGroup, PermissionLevel, check_permission

logger = logging.getLogger(__name__)

DENIED = "Permissions revoked"
FAILED = "Authorization check failed"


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


async def recheck_stream_permission(
    websocket: WebSocket,
    user_id: str,
    instance_id: str,
    feature: FeatureGroup,
) -> StreamRecheck:
    async def check() -> bool:
        async with ws_org_conn(websocket, user_id, instance_id) as conn:
            return await check_permission(
                conn,
                user_id,
                instance_id,
                feature,
                PermissionLevel.WRITE,
            )

    return await fail_closed(check)


async def watch_stream_revocation(
    websocket: WebSocket,
    user_id: str,
    instance_id: str,
    feature: FeatureGroup,
    on_close=None,
) -> None:
    """Close the stream when a matching revocation removes access or cannot be checked."""
    queue = revocation_bus.subscribe()
    try:
        while True:
            payload = await queue.get()
            if not revocation_bus.payload_matches(
                payload, user_id=user_id, instance_id=instance_id
            ):
                continue
            result = await recheck_stream_permission(
                websocket, user_id, instance_id, feature
            )
            if result.close_reason:
                if on_close is not None:
                    await on_close(result.close_reason)
                return
    finally:
        revocation_bus.unsubscribe(queue)
