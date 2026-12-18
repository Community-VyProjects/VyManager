"""Console Server Router.

API endpoints for managing VyOS Serial Console Server configuration.
The template structure is identical between VyOS 1.4 and 1.5.

Endpoints:
  GET  /vyos/console-server/capabilities  — feature flags
  GET  /vyos/console-server/config        — normalized console-server configuration
  POST /vyos/console-server/batch         — atomic set/delete operations
"""

import inspect
import re

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any, cast
from session_vyos_service import get_session_vyos_service
from vyos_mappers.base import CommandMapperRegistry
from vyos_mappers.console_server import ConsoleServerMapper
from vyos_builders.console_server import ConsoleServerBatchBuilder
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
import logging
from batch_dispatch import call_comma_batch_op, call_item_batch_op, resolve_batch_method

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/console-server", tags=["console-server"])

# The device tag regex of service console-server (both labs). It allows a comma
# and a pipe, so the name never shares a field with the value. ASCII digits only,
# as the lab validator takes.
_DEVICE_NAME = re.compile(r"ttyS\d+|usb\d+b.*p.*", re.ASCII)


# ============================================================================
# Pydantic Models
# ============================================================================


class ConsoleDeviceSsh(BaseModel):
    port: Optional[int] = None


class ConsoleDevice(BaseModel):
    name: str
    alias: Optional[str] = None
    data_bits: Optional[str] = None
    description: Optional[str] = None
    parity: Optional[str] = None
    speed: Optional[str] = None
    ssh: Optional[ConsoleDeviceSsh] = None
    stop_bits: Optional[str] = None


class ConsoleServerConfig(BaseModel):
    configured: bool = False
    devices: List[ConsoleDevice] = []


class ConsoleServerBatchOperation(BaseModel):
    op: str = Field(..., description="Builder method name")
    device: Optional[str] = Field(
        None,
        description="Console device the op targets (ttyS0, usb0b2.4p1.0); omitted for delete_console_server",
    )
    value: Optional[str] = Field(
        None,
        description="The leaf value, taken whole; omitted for an op that takes only the device",
    )


class ConsoleServerBatchRequest(BaseModel):
    operations: List[ConsoleServerBatchOperation]


class VyOSResponse(BaseModel):
    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None

# ============================================================================
# Endpoint 1: Capabilities
# ============================================================================


@router.get("/capabilities")
async def get_console_server_capabilities(request: Request):
    """Return console-server feature capabilities."""
    await require_read_permission(request, FeatureGroup.CONSOLE_SERVER)
    try:
        service = get_session_vyos_service(request)
        builder = ConsoleServerBatchBuilder(version=service.get_version())
        caps = builder.get_capabilities()
        if hasattr(request.state, "instance") and request.state.instance:
            caps["instance_name"] = request.state.instance.get("name")
            caps["instance_id"] = request.state.instance.get("id")
        return caps
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_console_server_capabilities")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 2: Config
# ============================================================================


@router.get("/config", response_model=ConsoleServerConfig)
async def get_console_server_config(http_request: Request, refresh: bool = False):
    """Return the full console-server configuration in a normalized format."""
    await require_read_permission(http_request, FeatureGroup.CONSOLE_SERVER)
    try:
        service = get_session_vyos_service(http_request)
        version = service.get_version()
        full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)
        mapper = cast(
            ConsoleServerMapper, CommandMapperRegistry.get_mapper("console_server", version)
        )
        return ConsoleServerConfig(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_console_server_config")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 3: Batch Operations
# ============================================================================


def _call_batch_op(builder: ConsoleServerBatchBuilder, operation: ConsoleServerBatchOperation) -> None:
    """Run one op: a device op binds the op's device; the service delete takes none."""
    method = resolve_batch_method(builder, operation.op)
    if not inspect.signature(method).parameters:
        if operation.device is not None:
            raise HTTPException(status_code=400, detail=f"Operation {operation.op} takes no device")
        call_comma_batch_op(builder, operation.op, operation.value)
        return
    if operation.device is None or not _DEVICE_NAME.fullmatch(operation.device):
        raise HTTPException(status_code=400, detail=f"Invalid device in operation '{operation.op}'.")
    call_item_batch_op(builder, operation.op, operation.device, operation.value)


@router.post("/batch", response_model=VyOSResponse)
async def console_server_batch_configure(
    http_request: Request, body: ConsoleServerBatchRequest
):
    """Execute a batch of console-server configuration operations atomically."""
    await require_write_permission(http_request, FeatureGroup.CONSOLE_SERVER)
    try:
        service = get_session_vyos_service(http_request)
        builder = ConsoleServerBatchBuilder(version=service.get_version())

        for operation in body.operations:
            _call_batch_op(builder, operation)

        response = await run_in_threadpool(service.execute_batch, builder)
        return VyOSResponse(
            success=response.status == 200,
            data={"message": "Console Server configuration updated"} if response.status == 200 else None,
            error=response.error if response.error else None,
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in console_server_batch_configure")
        raise HTTPException(status_code=500, detail="Internal server error")

