"""
Monitoring Router

Provides SSH-based real-time monitoring for VyOS devices.
- REST endpoints for SSH key management (instance-id based, admin-accessible)
- WebSocket endpoint for streaming command output (session-based)

Architecture:
  Browser <--WebSocket--> FastAPI <--SSH (asyncssh)--> VyOS Device
"""

import asyncio
import logging
from typing import Any, Dict, List, Optional

import asyncssh
from fastapi import APIRouter, HTTPException, Request, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

from monitoring_commands import build_command, get_available_commands
from rbac_permissions import FeatureGroup, check_permission, PermissionLevel
from fastapi_permissions import require_read_permission
from middleware.session import active_instance
from managed_instance import NOT_FOUND, managed_instance, write_ssh_key
from org_scope import request_scoped_conn, ws_org_conn
from ssh_key_manager import Keypair, generate_keypair, open_private_key
from stream_auth import SignInRefused, sign_in_websocket, watch_stream_access
from trusted_origins import websocket_origin_allowed
from utils.ssh import SshHostKeyRejected, connect as connect_ssh, forget_instance_pins
from utils.stream_tasks import (
    SshIdle,
    SshLost,
    close_socket,
    read_output,
    run_until_first_ends,
    send_last,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/monitoring", tags=["monitoring"])

# Track active monitoring sessions: user_id -> asyncio.Task
_active_sessions: dict[str, asyncio.Task | None] = {}

# Timeouts
SSH_TIMEOUT_SECONDS = 15      # for the login, and again for starting the command
COMMAND_TIMEOUT_SECONDS = 30  # from "ready" to the command
IDLE_TIMEOUT_SECONDS = 300   # 5 minutes
MAX_DURATION_SECONDS = 1800  # 30 minutes


# ============================================================================
# Request/Response Models
# ============================================================================

class SSHKeyResponse(BaseModel):
    has_key: bool
    public_key: Optional[str] = None
    configured: bool = False
    ssh_port: int = 22
    ssh_username: Optional[str] = None


class SSHKeyGenerateResponse(BaseModel):
    success: bool
    public_key: str


class MarkConfiguredRequest(BaseModel):
    configured: bool = Field(default=True)


class GenericResponse(BaseModel):
    success: bool
    message: Optional[str] = None


class MonitoringStatusResponse(BaseModel):
    configured: bool


class CommandsListResponse(BaseModel):
    commands: List[Dict[str, Any]]


class MonitorCommand(BaseModel):
    """The first frame a client sends on the monitoring WebSocket."""
    command: str
    params: Dict[str, str] = Field(default_factory=dict)


# ============================================================================
# SSH Key Management Endpoints (instance-id based, site ADMIN required)
# ============================================================================

@router.post("/instances/{instance_id}/ssh-key/generate", response_model=SSHKeyGenerateResponse)
async def generate_ssh_key(instance_id: str, request: Request):
    """Generate a new SSH keypair for an instance. Requires site ADMIN."""
    async with request_scoped_conn(request) as conn:
        await managed_instance(request, conn, instance_id, lock=True)
        keypair = Keypair(**generate_keypair(instance_id))
        if not await write_ssh_key(conn, instance_id, keypair=keypair, configured=False):
            raise HTTPException(status_code=404, detail=NOT_FOUND)

    return SSHKeyGenerateResponse(
        success=True,
        public_key=keypair.public_key,
    )


@router.get("/instances/{instance_id}/ssh-key/status", response_model=SSHKeyResponse)
async def get_ssh_key_status(instance_id: str, request: Request):
    """Get SSH key status for an instance. Requires site ADMIN."""
    async with request_scoped_conn(request) as conn:
        row = await managed_instance(request, conn, instance_id)

    return SSHKeyResponse(
        has_key=row["sshPublicKey"] is not None,
        public_key=row["sshPublicKey"],
        configured=row["sshKeyConfigured"],
        ssh_port=row["sshPort"],
        ssh_username=row["sshUsername"],
    )


@router.post("/instances/{instance_id}/ssh-key/mark-configured", response_model=GenericResponse)
async def mark_ssh_key_configured(instance_id: str, request: Request, body: MarkConfiguredRequest):
    """Mark SSH key as configured on the VyOS device. Requires site ADMIN."""
    async with request_scoped_conn(request) as conn:
        row = await managed_instance(request, conn, instance_id, lock=True)
        if row["sshPublicKey"] is None:
            raise HTTPException(
                status_code=400,
                detail="No SSH key generated yet. Generate a key first.",
            )
        await write_ssh_key(conn, instance_id, configured=body.configured)

    return GenericResponse(success=True, message="SSH key status updated")


@router.delete("/instances/{instance_id}/ssh-key", response_model=GenericResponse)
async def delete_ssh_key(instance_id: str, request: Request):
    """Remove SSH key from an instance. Requires site ADMIN."""
    async with request_scoped_conn(request) as conn:
        await managed_instance(request, conn, instance_id, lock=True)
        if not await write_ssh_key(conn, instance_id, keypair=None, configured=False):
            raise HTTPException(status_code=404, detail=NOT_FOUND)

    return GenericResponse(success=True, message="SSH key removed")


@router.post("/instances/{instance_id}/ssh-host-key/reset", response_model=GenericResponse)
async def reset_ssh_host_key(instance_id: str, request: Request):
    """Forget pinned server host keys for an instance. Requires site ADMIN.

    The next connection to each endpoint accepts the key that server presents.
    """
    async with request_scoped_conn(request) as conn:
        await managed_instance(request, conn, instance_id, lock=True)
        await forget_instance_pins(conn, instance_id)

    return GenericResponse(success=True, message="SSH host key pin removed")


@router.get("/status", response_model=MonitoringStatusResponse)
async def get_monitoring_status(request: Request):
    """Get SSH monitoring availability for the current user's active instance. Requires MONITORING read permission."""
    await require_read_permission(request, FeatureGroup.MONITORING)
    active = active_instance(request)
    if not active:
        raise HTTPException(status_code=404, detail="No active instance")

    async with request_scoped_conn(request) as conn:
        instance = await conn.fetchrow(
            'SELECT "sshKeyConfigured" FROM instances WHERE id = $1',
            active["id"],
        )

    if not instance:
        raise HTTPException(status_code=404, detail="Instance not found")

    return MonitoringStatusResponse(configured=bool(instance["sshKeyConfigured"]))


@router.get("/commands", response_model=CommandsListResponse)
async def list_commands(request: Request):
    """List available monitoring commands."""
    await require_read_permission(request, FeatureGroup.MONITORING)
    return CommandsListResponse(commands=get_available_commands())


# ============================================================================
# WebSocket Monitoring Endpoint (session-based)
# ============================================================================

@router.websocket("/ws/monitor")
async def websocket_monitor(websocket: WebSocket):
    """
    WebSocket endpoint for real-time monitoring.

    Protocol:
    1. Client connects (authenticated via session cookie)
    2. Client sends: {"command": "monitor_traffic", "params": {"iface": "eth0"}}
    3. Server streams: {"type": "output", "data": "..."}
    4. Client sends: {"type": "stop"} to terminate
    5. Server sends: {"type": "stopped"} when done
    """
    # Origin allowlist (defense against Cross-Site WebSocket Hijacking). Done
    # BEFORE accept() so a forged cross-origin handshake never gets upgraded.
    origin = websocket.headers.get("origin")
    if not websocket_origin_allowed(origin):
        logger.warning("Rejected monitoring WebSocket from untrusted origin: %r", origin)
        await websocket.close(code=1008)  # Policy Violation
        return

    await websocket.accept()

    try:
        signed_in = await sign_in_websocket(websocket)
    except SignInRefused as refused:
        await send_last(websocket, {"type": "error", "data": refused.reason})
        await close_socket(websocket)
        return

    user_id = signed_in.user_id
    instance_id = signed_in.instance_id

    # Check if user already has an active monitoring session
    existing = _active_sessions.get(user_id)
    if existing is not None and not existing.done():
        await send_last(websocket, {
            "type": "error",
            "data": "You already have an active monitoring session. Stop it first.",
        })
        await close_socket(websocket)
        return

    # Before the first await: a second socket opened at the same moment finds this one.
    this_session = asyncio.current_task()
    _active_sessions[user_id] = this_session

    ssh_conn = None
    ssh_process = None

    try:
        # Check WRITE permission for MONITORING on a short org-scoped connection.
        async with ws_org_conn(websocket, user_id, instance_id) as conn:
            has_permission = await check_permission(
                conn, user_id, instance_id,
                FeatureGroup.MONITORING, PermissionLevel.WRITE,
            )
        if not has_permission:
            await websocket.send_json({
                "type": "error",
                "data": "Insufficient permissions for monitoring.",
            })
            await websocket.close()
            return

        # Signal ready to receive command
        await websocket.send_json({"type": "ready"})

        try:
            command_str = await _receive_command(websocket)
        except ValueError as refused:
            await websocket.send_json({"type": "error", "data": str(refused)})
            await websocket.close()
            return

        # Get instance SSH config (short org-scoped connection)
        async with ws_org_conn(websocket, user_id, instance_id) as conn:
            instance = await conn.fetchrow(
                """
                SELECT host, "sshPort", "sshUsername", "sshEncryptedPrivKey",
                       "sshKeyNonce", "sshKeyConfigured"
                FROM instances WHERE id = $1
                """,
                instance_id,
            )

        if not instance:
            await websocket.send_json({"type": "error", "data": "Instance not found"})
            await websocket.close()
            return

        if not instance["sshKeyConfigured"]:
            await websocket.send_json({
                "type": "error",
                "data": "SSH key not configured. Set it up in instance SSH settings.",
            })
            await websocket.close()
            return

        if not instance["sshEncryptedPrivKey"] or not instance["sshKeyNonce"]:
            await websocket.send_json({
                "type": "error",
                "data": "SSH private key not found. Regenerate the SSH key in instance settings.",
            })
            await websocket.close()
            return

        ssh_username = instance["sshUsername"] or "vyos"

        private_key = open_private_key(instance["sshEncryptedPrivKey"], instance["sshKeyNonce"], instance_id)
        if private_key is None:
            logger.warning("Monitoring: the stored SSH key of instance %s does not open", instance_id)
            await websocket.send_json({
                "type": "error",
                "data": "SSH key could not be loaded. Regenerate the SSH key in instance settings.",
            })
            await websocket.close()
            return

        # Connect via SSH
        await websocket.send_json({"type": "status", "data": "Connecting via SSH..."})

        try:
            async with asyncio.timeout(SSH_TIMEOUT_SECONDS):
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
                "data": "SSH connection timed out",
            })
            await websocket.close()
            return
        except SshHostKeyRejected as exc:
            await websocket.send_json({
                "type": "error",
                "data": str(exc),
            })
            await websocket.close()
            return
        except (OSError, asyncssh.Error):
            logger.exception("Monitoring: SSH connection failed for instance %s", instance_id)
            await websocket.send_json({
                "type": "error",
                "data": "SSH connection failed",
            })
            await websocket.close()
            return

        await websocket.send_json({"type": "status", "data": f"Running: vbash -ic '{command_str}'"})

        # Start SSH command - wrap in vbash for VyOS operational mode
        vbash_command = f"vbash -ic '{command_str}'"
        try:
            async with asyncio.timeout(SSH_TIMEOUT_SECONDS):
                ssh_process = await ssh_conn.create_process(
                    vbash_command,
                    stderr=asyncssh.STDOUT,
                    errors="replace",  # a byte that is not UTF-8 must not end the capture
                )
        except (OSError, asyncssh.Error):
            logger.exception("Monitoring: failed to start the command on instance %s", instance_id)
            await websocket.send_json({"type": "error", "data": "Failed to start the command"})
            await websocket.close()
            return

        async def stream_output():
            """Read SSH stdout and send to WebSocket."""
            try:
                while True:
                    data = await read_output(ssh_process, IDLE_TIMEOUT_SECONDS)
                    if not data:
                        break
                    await websocket.send_json({"type": "output", "data": data})
            except SshIdle:
                await send_last(websocket, {
                    "type": "status",
                    "data": "Session timed out due to inactivity",
                })
            except SshLost:
                logger.warning("Monitoring: SSH connection to instance %s lost", instance_id)
                await send_last(websocket, {"type": "error", "data": "SSH connection lost"})
            except WebSocketDisconnect:
                pass  # The client left; the caller tears down.

        async def listen_for_stop():
            """Return when the client sends stop or leaves."""
            while True:
                try:
                    msg = await websocket.receive_json()
                except (WebSocketDisconnect, RuntimeError):
                    return  # Closed: receive_json raises RuntimeError at once from then on.
                except (KeyError, ValueError):
                    continue  # Not a JSON text frame: drop it, keep the capture running.
                if isinstance(msg, dict) and msg.get("type") == "stop":
                    return

        async def check_max_duration():
            """Enforce maximum session duration."""
            await asyncio.sleep(MAX_DURATION_SECONDS)
            await send_last(websocket, {
                "type": "status",
                "data": "Maximum session duration reached (30 minutes)",
            })

        async def watch_access():
            """End the capture once the login, the connection to the instance or the permission is gone."""
            async def on_close(reason):
                # An "error" frame: the page keeps showing it after the capture has ended.
                await send_last(websocket, {"type": "error", "data": reason})

            await watch_stream_access(
                websocket,
                user_id,
                instance_id,
                FeatureGroup.MONITORING,
                on_close,
            )

        await run_until_first_ends(
            stream_output(),
            listen_for_stop(),
            check_max_duration(),
            watch_access(),
        )

    except WebSocketDisconnect:
        pass  # Client left; the finally block below does the cleanup.
    except Exception:
        logger.exception("Unexpected error in monitoring WebSocket")
        await send_last(websocket, {"type": "error", "data": "Internal server error"})
    finally:
        if _active_sessions.get(user_id) is this_session:
            del _active_sessions[user_id]

        if ssh_process:
            try:
                ssh_process.terminate()
            except Exception:
                pass  # Best effort: the process may already have exited.

        if ssh_conn:
            try:
                ssh_conn.close()
            except Exception:
                pass  # Best effort: the connection may already be closed.

        await send_last(websocket, {"type": "stopped"})

        await close_socket(websocket)


# ============================================================================
# Helper Functions
# ============================================================================

async def _receive_command(websocket: WebSocket) -> str:
    """The validated command line of the client's first frame. Raises ``ValueError`` with what the client is told."""
    try:
        async with asyncio.timeout(COMMAND_TIMEOUT_SECONDS):
            start = MonitorCommand.model_validate(await websocket.receive_json())
    except TimeoutError as exc:
        raise ValueError("No command received") from exc
    except (KeyError, ValueError) as exc:
        raise ValueError("Invalid command message") from exc
    return build_command(start.command, start.params)
