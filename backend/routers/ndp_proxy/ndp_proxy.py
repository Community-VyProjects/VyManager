"""
NDP Proxy Router

API endpoints for managing VyOS NDP proxy configuration.
No version differences between VyOS 1.4 and 1.5.

Config tree:
  service ndp-proxy/
    route-refresh          (10000-120000 ms, default 30000)
    interface/<IFACE>/
      disable
      enable-router-bit
      timeout              (500-120000 ms, default 500)
      ttl                  (10000-120000 ms, default 30000)
      prefix/<PREFIX>/
        disable
        mode               (static|auto|interface, default static)
        interface          (iface name, required for interface mode)
"""

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from typing import List, Dict, Optional, Any, cast
from session_vyos_service import get_session_vyos_service
from vyos_mappers.base import CommandMapperRegistry
from vyos_mappers.ndp_proxy import NdpProxyMapper
from vyos_builders.ndp_proxy import NdpProxyBatchBuilder
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
import inspect
import logging
from batch_dispatch import call_comma_batch_op, call_item_batch_op, resolve_batch_method

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/ndp-proxy", tags=["ndp-proxy"])


# ============================================================================
# Pydantic Models
# ============================================================================


class NdpProxyPrefix(BaseModel):
    """NDP proxy prefix configuration."""
    prefix: str
    disabled: bool = False
    mode: Optional[str] = None        # static | auto | interface
    interface: Optional[str] = None   # forwarding interface (interface mode only)


class NdpProxyInterface(BaseModel):
    """NDP proxy listener interface configuration."""
    name: str
    disabled: bool = False
    enable_router_bit: bool = False
    timeout: Optional[int] = None     # ms, 500-120000, default 500
    ttl: Optional[int] = None         # ms, 10000-120000, default 30000
    prefixes: List[NdpProxyPrefix] = []


class NdpProxyConfig(BaseModel):
    """Complete NDP proxy configuration."""
    configured: bool = False              # service ndp-proxy exists (a bare node counts)
    route_refresh: Optional[int] = None   # ms, 10000-120000, default 30000
    interfaces: List[NdpProxyInterface] = []


class NdpProxyBatchOperation(BaseModel):
    """Single operation in a batch request."""
    op: str = Field(..., description="Builder method name")
    value: Optional[str] = Field(None, description="The op's value after the group's interface and prefix")


class NdpProxyBatchGroup(BaseModel):
    """Operations scoped to a single interface + optional prefix."""
    interface: Optional[str] = Field(None, description="Listener interface name")
    prefix: Optional[str] = Field(None, description="IPv6 prefix (for prefix-level ops)")
    operations: List[NdpProxyBatchOperation]


class NdpProxyBatchRequest(BaseModel):
    """Batch configuration request. All groups are committed atomically."""
    groups: List[NdpProxyBatchGroup]


class VyOSResponse(BaseModel):
    """Standard response from VyOS operations."""
    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


# ============================================================================
# Endpoint 1: Capabilities
# ============================================================================


@router.get("/capabilities")
async def get_ndp_proxy_capabilities(request: Request):
    """Get NDP proxy feature capabilities."""
    await require_read_permission(request, FeatureGroup.NDP_PROXY)

    try:
        service = get_session_vyos_service(request)
        builder = NdpProxyBatchBuilder(version=service.get_version())
        capabilities = builder.get_capabilities()

        if hasattr(request.state, "instance") and request.state.instance:
            capabilities["instance_name"] = request.state.instance.get("name")
            capabilities["instance_id"] = request.state.instance.get("id")

        return capabilities
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_ndp_proxy_capabilities")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 2: Config
# ============================================================================


@router.get("/config", response_model=NdpProxyConfig)
async def get_ndp_proxy_config(http_request: Request, refresh: bool = False):
    """Get all NDP proxy configuration from VyOS in a normalized format."""
    await require_read_permission(http_request, FeatureGroup.NDP_PROXY)

    try:
        service = get_session_vyos_service(http_request)
        version = service.get_version()
        full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)
        mapper = cast(NdpProxyMapper, CommandMapperRegistry.get_mapper("ndp_proxy", version))
        return NdpProxyConfig(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_ndp_proxy_config")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 3: Batch Operations
# ============================================================================


def _trimmed(text: Optional[str]) -> Optional[str]:
    """A group's interface or prefix, or an op value, trimmed; blank counts as absent."""
    return text.strip() if text and text.strip() else None


@router.post("/batch", response_model=VyOSResponse)
async def ndp_proxy_batch_configure(http_request: Request, body: NdpProxyBatchRequest):
    """Execute a batch of NDP proxy configuration operations atomically.

    An op whose first builder parameter is ``interface`` takes the group's
    interface, a ``prefix`` parameter takes the group's prefix, and the op's
    value fills what is left. A global op takes neither. A missing or extra
    interface, prefix, or value is a 400.
    """
    await require_write_permission(http_request, FeatureGroup.NDP_PROXY)

    try:
        service = get_session_vyos_service(http_request)
        builder = NdpProxyBatchBuilder(version=service.get_version())

        try:
            for group in body.groups:
                interface = _trimmed(group.interface)
                prefix = _trimmed(group.prefix)
                for operation in group.operations:
                    value = _trimmed(operation.value)
                    method = resolve_batch_method(builder, operation.op)
                    params = list(inspect.signature(method).parameters)
                    if params[:1] == ["interface"]:
                        if interface is None:
                            raise HTTPException(
                                status_code=400,
                                detail=f"Operation {operation.op} requires interface",
                            )
                        call_item_batch_op(
                            builder,
                            operation.op,
                            interface,
                            value,
                            bound={"prefix": prefix},
                        )
                    else:
                        if interface is not None or prefix is not None:
                            extra = "interface" if interface is not None else "prefix"
                            raise HTTPException(
                                status_code=400,
                                detail=f"Operation {operation.op} takes no {extra}",
                            )
                        call_comma_batch_op(builder, operation.op, value)
        except ValueError as exc:
            # The mapper refuses a value that is not an interface name. execute_batch raises
            # ValueError for an empty batch, so it stays outside this block.
            raise HTTPException(status_code=400, detail=str(exc))

        if builder.is_empty():
            return VyOSResponse(success=True, data={"message": "No operations to execute"})

        response = await run_in_threadpool(service.execute_batch, builder)

        return VyOSResponse(
            success=response.status == 200,
            data={"message": "NDP proxy configuration updated"} if response.status == 200 else None,
            error=response.error if response.error else None,
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in ndp_proxy_batch_configure")
        raise HTTPException(status_code=500, detail="Internal server error")
