"""
IGMP Proxy Router

API endpoints for managing VyOS IGMP proxy configuration.
No version differences between VyOS 1.4 and 1.5.

Config tree:
  protocols igmp-proxy/
    disable
    disable-quickleave
    interface/<IFACE>/
      role           (upstream|downstream|disabled)
      threshold      (1-255)
      alt-subnet     (multi-value, IPv4 prefix)
      whitelist      (multi-value, IPv4 prefix)
"""

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from typing import List, Dict, Optional, Any, cast
from session_vyos_service import get_session_vyos_service
from vyos_mappers.base import CommandMapperRegistry
from vyos_mappers.igmp_proxy import IgmpProxyMapper
from vyos_builders.igmp_proxy import IgmpProxyBatchBuilder
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
import inspect
import logging
from batch_dispatch import call_comma_batch_op, call_item_batch_op, resolve_batch_method
logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/igmp-proxy", tags=["igmp-proxy"])


# ============================================================================
# Pydantic Models
# ============================================================================


class IgmpProxyInterface(BaseModel):
    """IGMP proxy interface configuration."""
    name: str
    role: Optional[str] = None  # upstream, downstream, disabled
    threshold: Optional[int] = None  # 1-255
    alt_subnets: List[str] = []  # IPv4 prefixes
    whitelists: List[str] = []  # IPv4 prefixes


class IgmpProxyConfig(BaseModel):
    """Complete IGMP proxy configuration."""
    configured: bool = False  # a `protocols igmp-proxy` node exists, even a bare one
    disabled: bool = False
    disable_quickleave: bool = False
    interfaces: List[IgmpProxyInterface] = []


class IgmpProxyBatchOperation(BaseModel):
    """Single operation in a batch request."""
    op: str = Field(..., description="Operation name")
    value: Optional[str] = Field(None, description="Operation value")


class IgmpProxyBatchGroup(BaseModel):
    """A group of operations scoped to a single interface (or global)."""
    interface: Optional[str] = Field(
        None, pattern=r"^\S+$", description="Interface name; omitted for global operations"
    )
    operations: List[IgmpProxyBatchOperation]


class IgmpProxyBatchRequest(BaseModel):
    """Model for batch configuration. Supports multiple interface groups in a single atomic commit."""
    groups: List[IgmpProxyBatchGroup]


class VyOSResponse(BaseModel):
    """Standard response from VyOS operations."""
    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


# ============================================================================
# Endpoint 1: Capabilities
# ============================================================================


@router.get("/capabilities")
async def get_igmp_proxy_capabilities(request: Request):
    """Get IGMP proxy feature capabilities based on device VyOS version."""
    await require_read_permission(request, FeatureGroup.IGMP_PROXY)

    try:
        service = get_session_vyos_service(request)
        builder = IgmpProxyBatchBuilder(version=service.get_version())
        capabilities = builder.get_capabilities()

        if hasattr(request.state, "instance") and request.state.instance:
            capabilities["instance_name"] = request.state.instance.get("name")
            capabilities["instance_id"] = request.state.instance.get("id")
        return capabilities
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_igmp_proxy_capabilities")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 2: Config
# ============================================================================


@router.get("/config", response_model=IgmpProxyConfig)
async def get_igmp_proxy_config(http_request: Request, refresh: bool = False):
    """Get all IGMP proxy configuration from VyOS in a generalized format."""
    await require_read_permission(http_request, FeatureGroup.IGMP_PROXY)

    try:
        service = get_session_vyos_service(http_request)
        full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)
        mapper = cast(IgmpProxyMapper, CommandMapperRegistry.get_mapper("igmp_proxy", service.get_version()))
        return IgmpProxyConfig(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_igmp_proxy_config")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 3: Batch Operations
# ============================================================================


@router.post("/batch", response_model=VyOSResponse)
async def igmp_proxy_batch_configure(http_request: Request, body: IgmpProxyBatchRequest):
    """Execute a batch of IGMP proxy configuration operations.

    Accepts multiple groups, each scoped to a single interface (or global).
    All groups are processed into a single builder and committed atomically.
    This allows setting up upstream + downstream interfaces in one commit.
    """
    await require_write_permission(http_request, FeatureGroup.IGMP_PROXY)

    try:
        service = get_session_vyos_service(http_request)
        builder = IgmpProxyBatchBuilder(version=service.get_version())

        try:
            for group in body.groups:
                for operation in group.operations:
                    method = resolve_batch_method(builder, operation.op)
                    if list(inspect.signature(method).parameters)[:1] == ["interface"]:
                        # Interface ops: the group's interface, then the op value.
                        if group.interface is None:
                            raise HTTPException(
                                status_code=400,
                                detail=f"Operation {operation.op} requires an interface",
                            )
                        call_item_batch_op(builder, operation.op, group.interface, operation.value)
                    else:
                        if group.interface is not None:
                            raise HTTPException(
                                status_code=400,
                                detail=f"Operation {operation.op} takes no interface",
                            )
                        call_comma_batch_op(builder, operation.op, operation.value)
        except ValueError as exc:
            # The mapper raises ValueError for an interface name the lab refuses.
            raise HTTPException(status_code=400, detail=str(exc))

        if builder.is_empty():
            return VyOSResponse(success=True, data={"message": "No operations to execute"})

        response = await run_in_threadpool(service.execute_batch, builder)

        return VyOSResponse(
            success=response.status == 200,
            data={"message": "IGMP proxy configuration updated"} if response.status == 200 else None,
            error=response.error if response.error else None,
        )
    except HTTPException:
        # Includes the 409 execute_batch raises while a commit-confirm is pending.
        raise
    except Exception:
        logger.exception("Unhandled error in igmp_proxy_batch_configure")
        raise HTTPException(status_code=500, detail="Internal server error")
