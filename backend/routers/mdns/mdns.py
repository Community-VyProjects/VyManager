"""mDNS Repeater Router.

API endpoints for the VyOS mDNS repeater (``service mdns repeater``). The
command tree is the same on VyOS 1.4 and 1.5 and lives on the mapper
(vyos_mappers/mdns); this router does not build CLI paths.

Endpoints:
  GET  /vyos/mdns/capabilities  — value lists, bounds and defaults
  GET  /vyos/mdns/config        — normalized mDNS repeater configuration
  POST /vyos/mdns/batch         — atomic set/delete operations
"""

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any, cast
from session_vyos_service import get_session_vyos_service
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.mdns import MdnsMapper
from vyos_builders.mdns import MdnsBatchBuilder
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
import logging
from batch_dispatch import call_comma_batch_op

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/mdns", tags=["mdns"])


# ============================================================================
# Pydantic Models
# ============================================================================


class MdnsConfig(BaseModel):
    """The mDNS repeater configuration."""
    configured: bool = False
    repeater_configured: bool = False
    disable: bool = False
    vrrp_disable: bool = False
    interfaces: List[str] = []
    allow_services: List[str] = []
    browse_domains: List[str] = []
    cache_entries: Optional[str] = None
    ip_version: Optional[str] = None


class MdnsBatchOperation(BaseModel):
    op: str = Field(..., description="Builder method name")
    value: Optional[str] = Field(
        None,
        description="The argument of a one-argument operation; omitted for the others.",
    )


class MdnsBatchRequest(BaseModel):
    operations: List[MdnsBatchOperation]


class VyOSResponse(BaseModel):
    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


# ============================================================================
# Endpoint 1: Capabilities
# ============================================================================


@router.get("/capabilities")
async def get_mdns_capabilities(request: Request):
    """Return the value lists, bounds and defaults of the mDNS repeater."""
    await require_read_permission(request, FeatureGroup.MDNS)
    try:
        service = get_session_vyos_service(request)
        return MdnsBatchBuilder(version=service.get_version()).get_capabilities()
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_mdns_capabilities")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 2: Config
# ============================================================================


@router.get("/config", response_model=MdnsConfig)
async def get_mdns_config(http_request: Request, refresh: bool = False):
    """Return the mDNS repeater configuration in a normalized format."""
    await require_read_permission(http_request, FeatureGroup.MDNS)
    try:
        service = get_session_vyos_service(http_request)
        version = service.get_version()
        full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)
        mapper = cast(MdnsMapper, CommandMapperRegistry.get_mapper("mdns", version))
        return MdnsConfig(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_mdns_config")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 3: Batch Operations
# ============================================================================


@router.post("/batch", response_model=VyOSResponse)
async def mdns_batch_configure(http_request: Request, body: MdnsBatchRequest):
    """Execute a batch of mDNS repeater configuration operations atomically."""
    await require_write_permission(http_request, FeatureGroup.MDNS)
    try:
        service = get_session_vyos_service(http_request)
        builder = MdnsBatchBuilder(version=service.get_version())

        try:
            for operation in body.operations:
                call_comma_batch_op(builder, operation.op, operation.value)
        except ValueError as exc:
            # The mapper refuses a value the labs do not take.
            raise HTTPException(status_code=400, detail=str(exc))

        response = await run_in_threadpool(service.execute_batch, builder)
        return VyOSResponse(
            success=response.status == 200,
            data={"message": "mDNS repeater configuration updated"} if response.status == 200 else None,
            error=response.error if response.error else None,
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in mdns_batch_configure")
        raise HTTPException(status_code=500, detail="Internal server error")
