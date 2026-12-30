"""LLDP Service Router.

API endpoints for managing VyOS LLDP (Link Layer Discovery Protocol)
configuration. The command tree and its version differences (1.4 interface
``disable``, 1.5 interface ``mode``) live on the mapper (vyos_mappers/lldp);
this router does not build CLI paths.

Endpoints:
  GET  /vyos/lldp/capabilities  — version-only leaves and value lists
  GET  /vyos/lldp/config        — normalized LLDP configuration
  POST /vyos/lldp/batch         — atomic set/delete operations
"""

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any, cast
from session_vyos_service import get_session_vyos_service
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.lldp import LLDPMapper
from vyos_builders.lldp import LLDPBatchBuilder
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
import logging
from batch_dispatch import call_comma_batch_op

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/lldp", tags=["lldp"])


# ============================================================================
# Pydantic Models
# ============================================================================


class LLDPLocationCoordinate(BaseModel):
    """Coordinate-based LLDP-MED location."""
    altitude: Optional[str] = None
    datum: Optional[str] = None
    latitude: Optional[str] = None
    longitude: Optional[str] = None


class LLDPLocation(BaseModel):
    """LLDP-MED location data for an interface."""
    coordinate_based: Optional[LLDPLocationCoordinate] = None
    elin: Optional[str] = None


class LLDPInterface(BaseModel):
    """Per-interface LLDP configuration."""
    name: str
    mode: Optional[str] = None
    disable: bool = False
    location: Optional[LLDPLocation] = None


class LLDPLegacyProtocols(BaseModel):
    """Legacy vendor-specific discovery protocol flags."""
    cdp: bool = False
    edp: bool = False
    fdp: bool = False
    sonmp: bool = False


class LLDPConfig(BaseModel):
    """Full LLDP service configuration."""
    configured: bool = False
    management_addresses: List[str] = []
    snmp_enabled: bool = False
    legacy_protocols: LLDPLegacyProtocols = Field(default_factory=LLDPLegacyProtocols)
    interfaces: List[LLDPInterface] = []


class LLDPBatchOperation(BaseModel):
    op: str = Field(..., description="Builder method name")
    value: Optional[str] = Field(
        None,
        description=(
            "Argument(s) for the operation. "
            "Single-arg methods: plain string. "
            "Multi-arg methods: comma-separated (e.g., 'eth0,rx-tx')."
        ),
    )


class LLDPBatchRequest(BaseModel):
    operations: List[LLDPBatchOperation]


class VyOSResponse(BaseModel):
    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None

# ============================================================================
# Endpoint 1: Capabilities
# ============================================================================


@router.get("/capabilities")
async def get_lldp_capabilities(request: Request):
    """Return the version-only leaves and value lists for this device."""
    await require_read_permission(request, FeatureGroup.LLDP)
    try:
        service = get_session_vyos_service(request)
        builder = LLDPBatchBuilder(version=service.get_version())
        caps = builder.get_capabilities()
        if hasattr(request.state, "instance") and request.state.instance:
            caps["instance_name"] = request.state.instance.get("name")
            caps["instance_id"] = request.state.instance.get("id")
        return caps
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_lldp_capabilities")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 2: Config
# ============================================================================


@router.get("/config", response_model=LLDPConfig)
async def get_lldp_config(http_request: Request, refresh: bool = False):
    """Return the full LLDP configuration in a normalized format."""
    await require_read_permission(http_request, FeatureGroup.LLDP)
    try:
        service = get_session_vyos_service(http_request)
        version = service.get_version()
        full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)
        mapper = cast(LLDPMapper, CommandMapperRegistry.get_mapper("lldp", version))
        return LLDPConfig(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_lldp_config")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 3: Batch Operations
# ============================================================================


@router.post("/batch", response_model=VyOSResponse)
async def lldp_batch_configure(http_request: Request, body: LLDPBatchRequest):
    """Execute a batch of LLDP configuration operations atomically."""
    await require_write_permission(http_request, FeatureGroup.LLDP)
    try:
        service = get_session_vyos_service(http_request)
        builder = LLDPBatchBuilder(version=service.get_version())

        try:
            for operation in body.operations:
                call_comma_batch_op(builder, operation.op, operation.value)
        except ValueError as exc:
            # The mapper rejects a leaf this device version does not have, and a value that is not an interface name.
            raise HTTPException(status_code=400, detail=str(exc))

        response = await run_in_threadpool(service.execute_batch, builder)
        return VyOSResponse(
            success=response.status == 200,
            data={"message": "LLDP configuration updated"} if response.status == 200 else None,
            error=response.error if response.error else None,
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in lldp_batch_configure")
        raise HTTPException(status_code=500, detail="Internal server error")
