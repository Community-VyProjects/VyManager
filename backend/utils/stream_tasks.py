"""Run the parts of one long-lived stream together."""

import asyncio
import logging
from typing import Coroutine

logger = logging.getLogger(__name__)


async def run_until_first_ends(*parts: Coroutine) -> None:
    """Run the parts at once until one ends, then end the others and raise what the first one raised.

    The others are ended too when the caller is cancelled: none runs on without its stream.
    A part limits a wait with ``asyncio.timeout``, never ``asyncio.wait_for``: on Python 3.11
    that one drops a cancel that arrives together with its result, and the part would run on.
    """
    tasks = [asyncio.create_task(part) for part in parts]
    ended = set()
    try:
        ended, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
    finally:
        running = [task for task in tasks if task not in ended]
        for task in running:
            task.cancel()
        for result in await asyncio.gather(*running, return_exceptions=True):
            if isinstance(result, Exception):
                logger.error("A stream task failed while it was ended", exc_info=result)
    for task in ended:
        if not task.cancelled():
            task.result()
