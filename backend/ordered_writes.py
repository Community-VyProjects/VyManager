"""Write-through of in-memory router state to the database, in order.

Router state that the backend keeps in memory (the pending commit-confirm,
the staged changes) is changed on threadpool workers and, in a few handlers,
on the event loop itself, so a change cannot wait for the database. Each write
is handed to the app's event loop and not waited for: the in-memory state is
the authority while the process lives, and a failed write is logged. Writes
run one after another in the order they were scheduled (each waits for the
previous one), so a delete never overtakes the insert it follows. Whoever
schedules must do so in the order the memory was changed, that is, while still
holding the lock that guards it. So ``schedule`` does nothing slow there: it
does not log, it returns why a write was not queued and the caller logs that
once the lock is released.
"""

import asyncio
import logging
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable, Optional, Set, Tuple

logger = logging.getLogger(__name__)

Write = Callable[[Any], Awaitable[None]]


def column_time(moment: datetime) -> datetime:
    """A time as a Prisma DateTime column holds it: TIMESTAMP(3) without a zone, in UTC.

    Cut to milliseconds here (the database would round), so a time written by
    one module is found again by the same value by another, also after it was
    read back from its row.
    """
    moment = moment.astimezone(timezone.utc).replace(tzinfo=None)
    return moment.replace(microsecond=moment.microsecond // 1000 * 1000)


class OrderedWrites:
    def __init__(self, what: str) -> None:
        self._what = what  # names the state in log lines
        self._label = what[:1].upper() + what[1:]  # the same, to start a sentence
        # (pool, loop), a new tuple for each attach: a write is tied to the
        # attachment it was scheduled under by this one object, read once.
        self._attachment: Optional[Tuple[Any, asyncio.AbstractEventLoop]] = None
        self._last: Optional[asyncio.Task] = None
        # Keeps a running write alive until it is done, also after a detach:
        # the loop itself holds tasks only weakly.
        self._tasks: Set[asyncio.Task] = set()

    def attach(self, pool: Any, loop: asyncio.AbstractEventLoop) -> None:
        self._attachment = (pool, loop)

    async def flush_and_detach(self) -> None:
        """Wait for the writes already made (shutdown, before the pool closes)."""
        await asyncio.sleep(0)  # let every write queued so far start
        last = self._last
        self.detach()
        if last is not None:
            await asyncio.wait({last}, timeout=5)

    def detach(self) -> None:
        # The chain belongs to this loop; a later attach starts a new one.
        # A write already running is left to finish (see _tasks).
        self._attachment, self._last = None, None

    def _start(self, attachment: Tuple[Any, asyncio.AbstractEventLoop], write: Write) -> None:
        """Runs on the loop: chain the write after the previous one."""
        if self._attachment is not attachment:
            # Detached since it was handed over (and maybe attached again, even
            # to the same pool): its pool may be closing, and what it writes
            # may have been reloaded.
            logger.warning("%s not persisted: no longer attached to the database", self._label)
            return
        pool = attachment[0]
        previous = self._last

        async def ordered():
            if previous is not None:
                await asyncio.wait({previous})
            await write(pool)

        task = asyncio.get_running_loop().create_task(ordered())
        self._last = task
        self._tasks.add(task)
        task.add_done_callback(self._done)

    def _done(self, task: asyncio.Task) -> None:
        self._tasks.discard(task)
        if not task.cancelled() and task.exception() is not None:
            logger.error("Could not persist %s: %s", self._what, task.exception())

    def schedule(self, write: Write) -> Optional[str]:
        """Queue ``write(pool)`` after every write queued before it.

        Never raises, blocks or logs. Returns None when queued, otherwise why
        not, for the caller to pass to ``warn`` outside its lock.
        """
        attachment = self._attachment
        if attachment is None:
            return f"{self._label} not persisted: not attached to the database"
        try:
            # Also when called on the loop itself: a write started at once
            # there would overtake one a worker handed over a moment earlier.
            attachment[1].call_soon_threadsafe(self._start, attachment, write)
        except RuntimeError:
            # The loop is closing (shutdown); the in-memory state still holds.
            return f"{self._label} not persisted: the event loop is closed"
        return None

    @staticmethod
    def warn(not_queued: Optional[str]) -> None:
        """Log what ``schedule`` returned, if it returned a reason."""
        if not_queued:
            logger.warning(not_queued)
