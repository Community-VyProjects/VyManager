"""Run the parts of one long-lived stream together, and end it."""

import asyncio
import logging
from typing import Coroutine

import asyncssh
from fastapi import WebSocket

logger = logging.getLogger(__name__)

# What ``receive_json`` raises for a frame that is not JSON text: binary, malformed, nested too deep.
# Caught before RuntimeError, which it raises for a closed socket and RecursionError is one of.
NOT_JSON = (KeyError, ValueError, RecursionError)

FAREWELL_SECONDS = 2  # a client that has stopped reading must not hold up the end of its stream


class SshIdle(Exception):
    """The SSH process sent nothing for the time allowed."""


class SshLost(Exception):
    """The SSH connection ended under a running process."""


async def read_output(process: asyncssh.SSHClientProcess, idle_seconds: float) -> str:
    """The next output of the SSH process, empty at its end. Raises ``SshIdle`` or ``SshLost``."""
    idle = asyncio.timeout(idle_seconds)
    try:
        async with idle:
            return await process.stdout.read(4096)
    except (OSError, asyncssh.Error) as exc:
        # asyncssh raises the error of the transport as it is, a TimeoutError among them.
        raise (SshIdle if idle.expired() else SshLost) from exc


async def send_last(websocket: WebSocket, frame: dict) -> None:
    """Tell the client why its stream ends, as far as it still listens."""
    try:
        async with asyncio.timeout(FAREWELL_SECONDS):
            await websocket.send_json(frame)
    except Exception:
        pass  # Best effort: the client is gone, or does not read.


async def close_socket(websocket: WebSocket) -> None:
    """Close a WebSocket whose stream has ended."""
    try:
        async with asyncio.timeout(FAREWELL_SECONDS):
            await websocket.close()
    except Exception:
        pass  # Best effort: it is closed already, or the client does not read.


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
