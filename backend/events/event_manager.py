"""
SSE Event Manager for Banner Status Updates

Manages per-instance event streams so the frontend receives instant
updates for config diff, commit-confirm, and power status changes
instead of polling.

Two update paths:
  1. Immediate — mutation endpoints call emit() after changes.
  2. Background — a poller detects external changes (e.g. CLI edits)
     and emits only when state actually differs from the last push.

Subscriber queues are asyncio queues owned by the event loop that created
them. emit() is also called from threadpool workers (VyOSService.execute_batch
runs under run_in_threadpool), and asyncio queues are not thread-safe: a put
from a worker thread does not wake the SSE generator waiting in queue.get().
So each put is handed to the queue's own loop with call_soon_threadsafe when
emit() runs anywhere else, and a lock guards the channel table, which the
loop and the workers both read.
"""

import asyncio
import json
import logging
import threading
from dataclasses import dataclass, field
from typing import Any, Collection, Dict, FrozenSet

import device_keys

logger = logging.getLogger(__name__)

# ============================================================================
# Event types
# ============================================================================

EVENT_CONFIG_DIFF = "config_diff"
EVENT_COMMIT_CONFIRM = "commit_confirm"
EVENT_POWER_STATUS = "power_status"
# A router's pending (staged) changes changed: always a refetch signal, never the changes themselves.
EVENT_PENDING_CHANGES = "pending_changes"
# A commit was written to a router's history: {"id"}, the entry's. It names the entry and says
# nothing about it: a client asks the history for it and is shown what it may see.
EVENT_CONFIG_COMMITTED = "config_committed"


# ============================================================================
# Per-instance subscriber management
# ============================================================================

@dataclass(frozen=True)
class _Subscriber:
    """The event loop that owns a subscriber's queue, and the event types it is sent."""
    loop: asyncio.AbstractEventLoop
    hears: FrozenSet[str]


@dataclass
class _InstanceChannel:
    """Holds the subscribers and last-known state for one VyOS instance."""
    subscribers: Dict[asyncio.Queue, _Subscriber] = field(default_factory=dict)
    last_state: Dict[str, Any] = field(default_factory=dict)

    def hears(self, event_type: str) -> bool:
        return any(event_type in subscriber.hears for subscriber in self.subscribers.values())


class EventManager:
    """
    Central pub/sub hub for banner SSE events.

    One channel per instance row. emit() fans an event out to every verified
    row on the same router (device_keys), a refetch signal also to the router
    an unverified row names; emit_to_router() does the first for a router
    named by its key; emit_to_instance() reaches one row.
    """

    def __init__(self) -> None:
        self._channels: Dict[str, _InstanceChannel] = {}
        # Guards _channels: subscribe/unsubscribe run on the loop, emit may
        # run on a threadpool worker.
        self._lock = threading.Lock()

    # ------------------------------------------------------------------
    # Subscribe / unsubscribe
    # ------------------------------------------------------------------

    def subscribe(self, instance_id: str, hears: Collection[str]) -> asyncio.Queue:
        """Add a new subscriber for an instance, returning its queue. It is sent the events of the types in ``hears``.

        Called from the SSE route on the event loop that will read the queue.
        """
        loop = asyncio.get_running_loop()
        queue: asyncio.Queue = asyncio.Queue()
        with self._lock:
            channel = self._channels.setdefault(instance_id, _InstanceChannel())
            channel.subscribers[queue] = _Subscriber(loop, frozenset(hears))
            total = len(channel.subscribers)
        logger.info("SSE subscriber added for instance %s (total: %d)", instance_id, total)
        return queue

    def unsubscribe(self, instance_id: str, queue: asyncio.Queue) -> None:
        """Remove a subscriber queue."""
        with self._lock:
            channel = self._channels.get(instance_id)
            if not channel:
                return
            channel.subscribers.pop(queue, None)
            total = len(channel.subscribers)
            if not channel.subscribers:
                del self._channels[instance_id]
            else:
                # Nobody is told of these any more, so the poller stops following them.
                for event_type in [kind for kind in channel.last_state if not channel.hears(kind)]:
                    del channel.last_state[event_type]
        logger.info("SSE subscriber removed for instance %s (total: %d)", instance_id, total)

    # ------------------------------------------------------------------
    # Emit events
    # ------------------------------------------------------------------

    def emit(self, instance_id: str, event_type: str, data: Any) -> None:
        """
        Push an event to all subscribers of an instance.

        Called from mutation endpoints for instant updates (on the loop or
        from a threadpool worker) and from the background poller when
        external changes are detected.

        Router events reach every instance row that points at the same router
        (see ``device_keys``), so a second site or organization on that router
        sees the change too. Use :meth:`emit_to_instance` for one row only.

        A refetch signal (``data`` None) carries nothing, so it also reaches
        this row and the rows on the router it names when it is not verified
        (a commit that went there before any read verified it): each row
        refetches what it may see. Data reaches only the verified rows.
        """
        rows = device_keys.instances_on(device_keys.key_for(instance_id))
        if data is None:
            rows = rows | device_keys.instances_on(device_keys.candidate_key(instance_id)) | {instance_id}
        self._deliver(rows, event_type, data)

    def emit_to_router(self, device_key: str, event_type: str, data: Any) -> None:
        """Push an event to the subscribers of every verified instance row on this router."""
        self._deliver(device_keys.instances_on(device_key), event_type, data)

    def emit_to_instance(self, instance_id: str, event_type: str, data: Any) -> None:
        """Push an event to the subscribers of this one instance row."""
        self._deliver({instance_id}, event_type, data)

    def _deliver(self, instance_ids: Any, event_type: str, data: Any) -> None:
        with self._lock:
            targets = [
                (queue, subscriber.loop)
                for iid in instance_ids
                for queue, subscriber in (self._channels[iid].subscribers.items() if iid in self._channels else ())
                if event_type in subscriber.hears
            ]
        if not targets:
            return

        payload = json.dumps({"type": event_type, "data": data})
        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            running = None

        for queue, loop in targets:
            if loop is running:
                queue.put_nowait(payload)
                continue
            try:
                loop.call_soon_threadsafe(queue.put_nowait, payload)
            except RuntimeError:
                # That queue's loop is closed (shutdown); no stream is left to wake.
                logger.debug("Dropped %s event: event loop closed", event_type)

    # ------------------------------------------------------------------
    # Background poller
    # ------------------------------------------------------------------

    def update_last_state(self, instance_id: str, key: str, value: Any) -> bool:
        """
        Update cached state for an instance.
        Returns True if the value changed and a subscriber is sent this event
        (i.e. an event should be emitted).
        """
        serialized_new = json.dumps(value, sort_keys=True, default=str)
        with self._lock:
            channel = self._channels.get(instance_id)
            if not channel or not channel.hears(key):
                return False

            old = channel.last_state.get(key)
            serialized_old = json.dumps(old, sort_keys=True, default=str) if old is not None else None

            if serialized_new != serialized_old:
                channel.last_state[key] = value
                return True
            return False

    def get_subscribed_instance_ids(self) -> list[str]:
        """Return instance IDs that have at least one subscriber."""
        with self._lock:
            return [iid for iid, ch in self._channels.items() if ch.subscribers]

    def hears(self, instance_id: str, event_type: str) -> bool:
        """Whether any subscriber of this instance row is sent events of this type."""
        with self._lock:
            channel = self._channels.get(instance_id)
            return channel is not None and channel.hears(event_type)


# Singleton
event_manager = EventManager()
