"""TFTP Server Router.

API endpoints for managing VyOS TFTP server configuration.

Version differences:
  1.4 and 1.5 — identical TFTP server configuration paths; no version-specific behavior.

Endpoints:
  GET  /vyos/tftp-server/capabilities  — feature flags
  GET  /vyos/tftp-server/config        — normalized TFTP server configuration
  POST /vyos/tftp-server/batch         — atomic set/delete operations
"""

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any, cast
from session_vyos_service import get_session_vyos_service
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.tftp_server import TFTPServerMapper
from vyos_builders.tftp_server import TFTPServerBatchBuilder
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
import logging
from batch_dispatch import call_comma_batch_op

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/tftp-server", tags=["tftp-server"])


# ============================================================================
# Pydantic Models
# ============================================================================


class TFTPServerListenAddress(BaseModel):
    """An address the TFTP server listens on, optionally bound to a VRF."""
    address: str
    vrf: Optional[str] = None


class TFTPServerConfig(BaseModel):
    """Full TFTP server configuration."""
    configured: bool = False
    directory: Optional[str] = None
    allow_upload: bool = False
    port: Optional[str] = None
    listen_addresses: List[TFTPServerListenAddress] = []


class TFTPServerBatchOperation(BaseModel):
    op: str = Field(..., description="Builder method name")
    value: Optional[str] = Field(
        None,
        description=(
            "Argument(s) for the operation. "
            "Zero-arg methods: omit (a value is rejected). "
            "Single-arg methods: plain string. "
            "Multi-arg methods: comma-separated (e.g., '192.0.2.1,mgmt'); "
            "the last argument keeps any commas."
        ),
    )


class TFTPServerBatchRequest(BaseModel):
    operations: List[TFTPServerBatchOperation]


class VyOSResponse(BaseModel):
    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None

# ============================================================================
# Endpoint 1: Capabilities
# ============================================================================


@router.get("/capabilities")
async def get_tftp_server_capabilities(request: Request):
    """Return TFTP server feature capabilities."""
    await require_read_permission(request, FeatureGroup.TFTP_SERVER)
    try:
        service = get_session_vyos_service(request)
        builder = TFTPServerBatchBuilder(version=service.get_version())
        caps = builder.get_capabilities()
        if hasattr(request.state, "instance") and request.state.instance:
            caps["instance_name"] = request.state.instance.get("name")
            caps["instance_id"] = request.state.instance.get("id")
        return caps
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_tftp_server_capabilities")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 2: Config
# ============================================================================


@router.get("/config", response_model=TFTPServerConfig)
async def get_tftp_server_config(http_request: Request, refresh: bool = False):
    """Return the full TFTP server configuration in a normalized format."""
    await require_read_permission(http_request, FeatureGroup.TFTP_SERVER)
    try:
        service = get_session_vyos_service(http_request)
        version = service.get_version()
        full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)
        mapper = cast(TFTPServerMapper, CommandMapperRegistry.get_mapper("tftp_server", version))
        return TFTPServerConfig(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_tftp_server_config")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 3: Batch Operations
# ============================================================================


@router.post("/batch", response_model=VyOSResponse)
async def tftp_server_batch_configure(http_request: Request, body: TFTPServerBatchRequest):
    """Execute a batch of TFTP server configuration operations atomically."""
    await require_write_permission(http_request, FeatureGroup.TFTP_SERVER)
    try:
        service = get_session_vyos_service(http_request)
        builder = TFTPServerBatchBuilder(version=service.get_version())

        for operation in body.operations:
            call_comma_batch_op(builder, operation.op, operation.value)

        response = await run_in_threadpool(service.execute_batch, builder)
        return VyOSResponse(
            success=response.status == 200,
            data={"message": "TFTP server configuration updated"} if response.status == 200 else None,
            error=response.error if response.error else None,
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in tftp_server_batch_configure")
        raise HTTPException(status_code=500, detail="Internal server error")
