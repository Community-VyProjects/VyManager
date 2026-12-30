"""
Console Router

Provides an interactive SSH PTY shell console for VyOS devices.

Architecture:
  Browser <--WebSocket--> FastAPI <--SSH PTY (asyncssh)--> VyOS Device

WebSocket protocol:
  Client → Server:
    {"type": "input", "data": "<text>"}          — raw keystrokes / stdin
    {"type": "resize", "cols": N, "rows": N}      — terminal resize

  Server → Client:
    {"type": "output", "data": "<text>"}        — PTY stdout/stderr
    {"type": "connected"}                       — SSH session ready
    {"type": "error", "message": "..."}         — fatal error (connection closed)
    {"type": "disconnected", "reason": "..."}  — session ended normally
"""

import asyncio
import logging
from typing import Optional

import asyncssh
from fastapi import APIRouter, HTTPException, Request, WebSocket, WebSocketDisconnect
from pydantic import BaseModel

from fastapi_permissions import require_read_permission
from middleware.session import active_instance
from org_scope import request_scoped_conn, ws_org_conn
from rbac_permissions import FeatureGroup, PermissionLevel, check_permission
from ssh_key_manager import open_private_key
from stream_auth import SignInRefused, sign_in_websocket, watch_stream_access
from trusted_origins import websocket_origin_allowed
from utils.ssh import SshHostKeyRejected, connect as connect_ssh
from utils.stream_tasks import run_until_first_ends

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/console", tags=["console"])

# Active console sessions: user_id -> asyncio.Task
_active_console_sessions: dict[str, asyncio.Task | None] = {}

IDLE_TIMEOUT_SECONDS = 600    # 10 minutes of inactivity disconnects the session
MAX_DURATION_SECONDS = 14400  # 4 hour hard cap

DEFAULT_COLS = 220
DEFAULT_ROWS = 50
MAX_COLS = 500
MAX_ROWS = 500

# Hard cap on a single inbound WebSocket "input" payload (raw stdin bytes).
# Real keystrokes and pastes are tiny; anything larger is almost certainly abuse.
MAX_INPUT_BYTES = 64 * 1024  # 64 KB


# ============================================================================
# Response Models
# ============================================================================

class ConsoleStatusResponse(BaseModel):
    configured: bool
    ssh_port: int = 22
    ssh_username: Optional[str] = None


# ============================================================================
# REST Status Endpoint
# ============================================================================

@router.get("/status", response_model=ConsoleStatusResponse)
async def get_console_status(request: Request):
    """Check if the active instance has SSH configured for console access."""
    await require_read_permission(request, FeatureGroup.SSH_CONSOLE)

    active = active_instance(request)
    if not active:
        raise HTTPException(status_code=404, detail="No active instance")

    async with request_scoped_conn(request) as conn:
        instance = await conn.fetchrow(
            """
            SELECT "sshKeyConfigured", "sshPort", "sshUsername"
            FROM instances
            WHERE id = $1
            """,
            active["id"],
        )

    if not instance:
        raise HTTPException(status_code=404, detail="Instance not found")

    return ConsoleStatusResponse(
        configured=bool(instance["sshKeyConfigured"]),
        ssh_port=instance["sshPort"],
        ssh_username=instance["sshUsername"],
    )


# ============================================================================
# WebSocket Console Endpoint
# ============================================================================

@router.websocket("/ws/shell")
async def websocket_console(websocket: WebSocket):
    """
    WebSocket endpoint for an interactive SSH PTY shell.

    Full bash shell access to the VyOS device. Requires SSH_CONSOLE WRITE
    permission. One session per user. Idle timeout: 10 min. Max: 4 hours.
    """
    # Origin allowlist (defense against Cross-Site WebSocket Hijacking). Done
    # BEFORE accept() so a forged cross-origin handshake never gets upgraded.

    origin = websocket.headers.get("origin")

    if not websocket_origin_allowed(origin):
        logger.warning(
            "Rejected console WebSocket from untrusted origin: %r",
            origin,
        )

        await websocket.close(code=1008)
        return

    await websocket.accept()

    try:
        signed_in = await sign_in_websocket(websocket)

    except SignInRefused as refused:
        await websocket.send_json({
            "type": "error",
            "message": refused.reason,
        })

        await websocket.close()
        return

    user_id = signed_in.user_id
    instance_id = signed_in.instance_id

    # If the user has an existing console session, cancel it so this new one can
    # take over. This handles browser refreshes, React Strict Mode double-mount in
    # dev, navigating away and back, etc. — all of which would otherwise hit a
    # race where the previous task hasn't cleaned up yet.
    # A loop: another new session can take over while this one waits.
    this_session = asyncio.current_task()

    while True:
        existing = _active_console_sessions.get(user_id)

        if existing is None or existing.done():
            break

        existing.cancel()
        await asyncio.wait([existing])

    # No await since the check above: a session opened at the same moment finds this one.
    _active_console_sessions[user_id] = this_session

    ssh_conn = None
    ssh_process = None

    try:
        # RBAC: require SSH_CONSOLE WRITE permission
        async with ws_org_conn(websocket, user_id, instance_id) as conn:
            has_perm = await check_permission(
                conn,
                user_id,
                instance_id,
                FeatureGroup.SSH_CONSOLE,
                PermissionLevel.WRITE,
            )

        if not has_perm:
            await websocket.send_json({
                "type": "error",
                "message": "You do not have permission to access the SSH console.",
            })

            await websocket.close()
            return

        async with ws_org_conn(websocket, user_id, instance_id) as conn:
            instance = await conn.fetchrow(
                """
                SELECT host,
                       "sshPort",
                       "sshUsername",
                       "sshEncryptedPrivKey",
                       "sshKeyNonce",
                       "sshKeyConfigured"
                FROM instances
                WHERE id = $1
                """,
                instance_id,
            )

        if not instance:
            await websocket.send_json({
                "type": "error",
                "message": "Instance not found",
            })

            await websocket.close()
            return

        if not instance["sshKeyConfigured"]:
            await websocket.send_json({
                "type": "error",
                "message": (
                    "SSH key not configured. "
                    "Set it up in instance SSH settings."
                ),
            })

            await websocket.close()
            return

        if not instance["sshEncryptedPrivKey"] or not instance["sshKeyNonce"]:
            await websocket.send_json({
                "type": "error",
                "message": (
                    "SSH private key not found. "
                    "Regenerate the SSH key in instance settings."
                ),
            })

            await websocket.close()
            return

        ssh_username = instance["sshUsername"] or "vyos"

        private_key = open_private_key(instance["sshEncryptedPrivKey"], instance["sshKeyNonce"], instance_id)
        if private_key is None:
            logger.warning("Console: the stored SSH key of instance %s does not open", instance_id)

            await websocket.send_json({
                "type": "error",
                "message": (
                    "SSH key could not be loaded. "
                    "Regenerate the SSH key in instance settings."
                ),
            })

            await websocket.close()
            return

        try:
            async with asyncio.timeout(15):
                ssh_conn = await connect_ssh(
                    open_conn=lambda: ws_org_conn(websocket, user_id, instance_id),
                    instance_id=instance_id,
                    host=instance["host"],
                    port=instance["sshPort"],
                    username=ssh_username,
                    client_keys=[private_key],
                )

        except TimeoutError:
            await websocket.send_json({
                "type": "error",
                "message": "SSH connection timed out",
            })

            await websocket.close()
            return

        except SshHostKeyRejected as exc:
            await websocket.send_json({
                "type": "error",
                "message": str(exc),
            })

            await websocket.close()
            return

        except (OSError, asyncssh.Error):
            logger.exception(
                "Console: SSH connection failed for instance %s",
                instance_id,
            )

            await websocket.send_json({
                "type": "error",
                "message": "SSH connection failed",
            })

            await websocket.close()
            return

        # Open interactive PTY shell (empty command = default login shell).
        # With request_pty=True the PTY merges stderr into stdout at the OS
        # level, so we do not pass stderr=asyncssh.STDOUT.
        try:
            ssh_process = await ssh_conn.create_process(
                term_type="xterm-256color",
                term_size=(DEFAULT_COLS, DEFAULT_ROWS),
                request_pty=True,
            )

        except asyncssh.Error:
            logger.exception(
                "Console: failed to open shell on instance %s",
                instance_id,
            )

            await websocket.send_json({
                "type": "error",
                "message": "Failed to open shell",
            })

            await websocket.close()
            return

        await websocket.send_json({"type": "connected"})

        start_time = asyncio.get_event_loop().time()
        last_activity = start_time

        async def stream_output():
            """Forward SSH stdout to WebSocket."""
            nonlocal last_activity

            try:
                while True:
                    async with asyncio.timeout(IDLE_TIMEOUT_SECONDS):
                        data = await ssh_process.stdout.read(4096)

                    if not data:
                        break

                    last_activity = asyncio.get_event_loop().time()

                    if isinstance(data, bytes):
                        data = data.decode("utf-8", errors="replace")

                    await websocket.send_json({
                        "type": "output",
                        "data": data,
                    })

            except TimeoutError:
                await _safe_send(websocket, {
                    "type": "disconnected",
                    "reason": (
                        "Session timed out due to inactivity (10 minutes)"
                    ),
                })

            except (ConnectionError, WebSocketDisconnect):
                return  # Client disconnected normally; stop forwarding output.

        async def forward_input():
            nonlocal last_activity

            while True:
                try:
                    msg = await websocket.receive_json()

                except (WebSocketDisconnect, RuntimeError):
                    return  # Closed: receive_json raises RuntimeError at once from then on.

                except (KeyError, ValueError):
                    continue  # Not a JSON text frame: drop it, keep the session alive.

                last_activity = asyncio.get_event_loop().time()

                if not isinstance(msg, dict):
                    continue

                msg_type = msg.get("type")

                if msg_type == "input":
                    data = msg.get("data")

                    if not isinstance(data, str) or not data:
                        continue
                    # Reject absurd payloads to prevent memory abuse by an
                    # authenticated-but-malicious client.

                    if len(data.encode("utf-8", errors="replace")) > MAX_INPUT_BYTES:
                        logger.warning(
                            "Console: dropped oversized input from user %s",
                            user_id,
                        )

                        continue

                    try:
                        ssh_process.stdin.write(data)

                    except Exception:
                        # SSH channel closed — let stream_output detect EOF and end the session.
                        return

                elif msg_type == "resize":
                    try:
                        cols = max(
                            1,
                            min(int(msg.get("cols", DEFAULT_COLS)), MAX_COLS),
                        )

                        rows = max(
                            1,
                            min(int(msg.get("rows", DEFAULT_ROWS)), MAX_ROWS),
                        )

                    except (TypeError, ValueError):
                        continue

                    try:
                        ssh_process.change_terminal_size(cols, rows)

                    except (OSError, asyncssh.Error):
                        # Terminal resize is best-effort; ignore if the channel is already closing.
                        pass
                # Unknown msg_type: silently ignore (forwards-compat).

        async def check_max_duration():
            """Enforce the maximum session duration hard cap."""
            while True:
                await asyncio.sleep(60)

                elapsed = asyncio.get_event_loop().time() - start_time

                if elapsed >= MAX_DURATION_SECONDS:
                    await _safe_send(websocket, {
                        "type": "disconnected",
                        "reason": (
                            "Maximum session duration reached (4 hours)"
                        ),
                    })

                    return

        async def watch_access():
            """End the shell once the login, the connection to the instance or the permission is gone."""
            async def on_close(reason):
                await _safe_send(websocket, {
                    "type": "disconnected",
                    "reason": reason,
                })

            await watch_stream_access(
                websocket,
                user_id,
                instance_id,
                FeatureGroup.SSH_CONSOLE,
                on_close,
            )

        await run_until_first_ends(
            stream_output(),
            forward_input(),
            check_max_duration(),
            watch_access(),
        )

    except WebSocketDisconnect:
        pass  # Client left; the finally block below does the cleanup.

    except Exception:
        logger.exception("Unexpected error in console WebSocket")

        await _safe_send(websocket, {
            "type": "error",
            "message": "Internal server error",
        })

    finally:
        # A new session need not wait for the SSH cleanup below.
        if _active_console_sessions.get(user_id) is this_session:
            del _active_console_sessions[user_id]

        if ssh_process:
            try:
                ssh_process.terminate()

                try:
                    async with asyncio.timeout(5):
                        await ssh_process.wait_closed()

                except TimeoutError:
                    logger.warning(
                        "Console: forcing zombie shell kill for user %s",
                        user_id,
                    )

                    ssh_process.kill()

                    try:
                        async with asyncio.timeout(5):
                            await ssh_process.wait_closed()

                    except TimeoutError:
                        logger.warning(
                            "Console: shell still not closed after SIGKILL",
                        )

            except Exception:
                logger.exception(
                    "Console: failed during SSH process cleanup",
                )

        if ssh_conn:
            try:
                ssh_conn.close()

                try:
                    async with asyncio.timeout(5):
                        await ssh_conn.wait_closed()

                except TimeoutError:
                    logger.warning(
                        "Console: SSH connection close timed out",
                    )

            except Exception:
                logger.exception(
                    "Console: failed during SSH connection cleanup",
                )

        await _safe_send(websocket, {
            "type": "disconnected",
            "reason": "Session ended",
        })

        try:
            await websocket.close()

        except Exception:
            pass  # Best effort: the socket may already be closed.


# ============================================================================
# Helper Functions
# ============================================================================

async def _safe_send(websocket: WebSocket, data: dict) -> None:
    try:
        await websocket.send_json(data)

    except Exception:
        pass  # Best effort: the client may already be gone.
