"""Write-through of in-memory router state to the database, in order.

Router state that the backend keeps in memory (the pending commit-confirm,
the staged changes) is changed on threadpool workers and, in a few handlers,
on the event loop itself, so a change cannot wait for the database. Each write
is handed to the app's event loop and not waited for: the in-memory state is
the authority while the process lives, and a failed write is logged. Writes
run one after another in the order they were scheduled (each waits for the
previous one), so a delete never overtakes the insert it follows. Whoever
schedules must do so in the order the memory was changed, that is, while still
holding the lock that guards it.
"""

import asyncio
import logging
from typing import Any, Awaitable, Callable, Optional, Set

logger = logging.getLogger(__name__)

Write = Callable[[Any], Awaitable[None]]


class OrderedWrites:
    def __init__(self, what: str) -> None:
        self._what = what  # names the state in log lines
        self._label = what[:1].upper() + what[1:]  # the same, to start a sentence
        self._pool: Any = None
        self._loop: Optional[asyncio.AbstractEventLoop] = None
        self._attached = 0  # counts attach and detach, so a write knows which attachment it was made under
        self._last: Optional[asyncio.Task] = None
        self._tasks: Set[asyncio.Task] = set()

    def attach(self, pool: Any, loop: asyncio.AbstractEventLoop) -> None:
        self._pool, self._loop = pool, loop
        self._attached += 1

    async def flush_and_detach(self) -> None:
        """Wait for the writes already made (shutdown, before the pool closes)."""
        await asyncio.sleep(0)  # let writes handed over from workers start
        last = self._last
        self.detach()
        if last is not None:
            await asyncio.wait({last}, timeout=5)

    def detach(self) -> None:
        # The chain belongs to this loop; a later attach starts a new one.
        self._pool, self._loop, self._last = None, None, None
        self._tasks = set()
        self._attached += 1

    def _start(self, pool: Any, write: Write, attached: int) -> None:
        """Runs on the loop: chain the write after the previous one."""
        if self._pool is not pool or self._attached != attached:
            # Detached since it was handed over (and maybe attached again): its
            # pool may be closing, and what it writes may have been reloaded.
            # Both are compared: a worker can read the pool just before a
            # detach and the count just after it.
            logger.warning("%s not persisted: no longer attached to the database", self._label)
            return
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

    def schedule(self, write: Write) -> None:
        """Queue ``write(pool)`` after every write queued before it. Never raises."""
        pool, loop, attached = self._pool, self._loop, self._attached
        if pool is None or loop is None:
            logger.warning("%s not persisted: not attached to the database", self._label)
            return
        try:
            # Also when called on the loop itself: a write started at once
            # there would overtake one a worker handed over a moment earlier.
            loop.call_soon_threadsafe(self._start, pool, write, attached)
        except RuntimeError:
            # The loop is closing (shutdown); the in-memory state still holds.
            logger.warning("%s not persisted: the event loop is closed", self._label)
