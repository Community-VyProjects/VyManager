"""
SSE Event Manager for Banner Status Updates

Manages per-instance event streams so the frontend receives instant
updates for config diff, commit-confirm, power status, pending changes
and commits instead of polling. Each subscriber names the events it is
sent (what its user may read, see routers/events.py).

Two update paths:
  1. Immediate — mutation endpoints call emit() after changes.
  2. Background — a poller detects external changes (e.g. CLI edits)
     and emits (emit_change) only when state differs from the last push.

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
from typing import Any, Collection, Dict, FrozenSet, List, Optional, Tuple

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


_Target = Tuple[asyncio.Queue, asyncio.AbstractEventLoop]


@dataclass
class _InstanceChannel:
    """Holds the subscribers and last-known state for one VyOS instance."""
    subscribers: Dict[asyncio.Queue, _Subscriber] = field(default_factory=dict)
    # Event type -> the state last told (as JSON), None when that is not known.
    last_state: Dict[str, Optional[str]] = field(default_factory=dict)

    def hears(self, event_type: str) -> bool:
        return any(event_type in subscriber.hears for subscriber in self.subscribers.values())


class EventManager:
    """
    Central pub/sub hub for banner SSE events.

    One channel per instance row. emit() fans an event out to every verified
    row on the same router (device_keys), a refetch signal also to the router
    an unverified row names; emit_to_router() does the first for a router
    named by its key; emit_to_instance() reaches one row. After any of them the
    poller's next emit_change() tells its state again, whatever it told last.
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
            # The newcomer was told none of it, and may start from another state.
            channel.last_state.clear()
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
        logger.info("SSE subscriber removed for instance %s (total: %d)", instance_id, total)

    # ------------------------------------------------------------------
    # Emit events
    # ------------------------------------------------------------------

    def emit(self, instance_id: str, event_type: str, data: Any) -> None:
        """
        Push an event to all subscribers of an instance.

        Called from mutation endpoints for instant updates (on the loop or
        from a threadpool worker).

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
            targets = self._told(instance_ids, event_type, None)
        self._queue(targets, event_type, data)

    def _told(self, instance_ids: Any, event_type: str, state: Optional[str]) -> List[_Target]:
        """Call with ``_lock`` held: note the state these rows are told of now, and give who is sent it."""
        targets: List[_Target] = []
        for iid in instance_ids:
            channel = self._channels.get(iid)
            if channel is None:
                continue
            channel.last_state[event_type] = state
            targets += [
                (queue, subscriber.loop) for queue, subscriber in channel.subscribers.items()
                if event_type in subscriber.hears
            ]
        return targets

    def _queue(self, targets: List[_Target], event_type: str, data: Any) -> None:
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

    def emit_change(self, instance_id: str, event_type: str, state: Any, data: Any) -> None:
        """Push an event to this one row's subscribers if ``state`` is not what they were last told."""
        told = json.dumps(state, sort_keys=True, default=str)
        with self._lock:
            channel = self._channels.get(instance_id)
            if channel is None or channel.last_state.get(event_type) == told:
                return
            # In one hold: a signal of another thread comes before it or after it, and is not lost in between.
            targets = self._told({instance_id}, event_type, told)
        self._queue(targets, event_type, data)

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
