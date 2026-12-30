"""
Router Advertisement Router

API endpoints for managing VyOS Router Advertisement (RA / radvd) configuration.
The command tree and its version differences live on the mapper
(vyos_mappers/router_advert); this router does not build CLI paths.
"""

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from typing import List, Dict, Optional, Any, cast
from session_vyos_service import get_session_vyos_service
from vyos_mappers.base import CommandMapperRegistry
from vyos_mappers.router_advert import RouterAdvertMapper
from vyos_builders.router_advert import RouterAdvertBatchBuilder
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
import inspect
import logging
from batch_dispatch import call_comma_batch_op, call_item_batch_op, resolve_batch_method

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/router-advert", tags=["router-advert"])


# ============================================================================
# Pydantic Models
# ============================================================================


class RAPrefix(BaseModel):
    prefix: str
    base_interface: Optional[str] = None
    decrement_lifetime: bool = False
    deprecate_prefix: bool = False
    no_autonomous_flag: bool = False
    no_on_link_flag: bool = False
    preferred_lifetime: Optional[str] = None
    valid_lifetime: Optional[str] = None


class NAT64Prefix(BaseModel):
    prefix: str
    valid_lifetime: Optional[str] = None


class RARoute(BaseModel):
    route: str
    no_remove_route: bool = False
    route_preference: Optional[str] = None
    valid_lifetime: Optional[str] = None


class RouterAdvertInterface(BaseModel):
    name: str
    auto_ignore: List[str] = []
    captive_portal: Optional[str] = None
    default_lifetime: Optional[str] = None
    default_preference: Optional[str] = None
    dnssl: List[str] = []
    hop_limit: Optional[int] = None
    interval_max: Optional[int] = None
    interval_min: Optional[int] = None
    link_mtu: Optional[int] = None
    managed_flag: bool = False
    name_server: List[str] = []
    name_server_lifetime: Optional[int] = None
    nat64_prefixes: List[NAT64Prefix] = []
    no_send_advert: bool = False
    no_send_interval: bool = False
    other_config_flag: bool = False
    prefixes: List[RAPrefix] = []
    reachable_time: Optional[int] = None
    retrans_timer: Optional[int] = None
    routes: List[RARoute] = []
    source_address: List[str] = []


class RouterAdvertConfig(BaseModel):
    configured: bool = False
    interfaces: List[RouterAdvertInterface] = []


class RouterAdvertBatchOperation(BaseModel):
    op: str = Field(..., description="Builder method name")
    value: Optional[str] = Field(None, description="The op's value after the group's interface, prefix, NAT64 prefix or route")


class RouterAdvertBatchGroup(BaseModel):
    interface: Optional[str] = Field(None, description="RA interface name (every op except delete_router_advert)")
    prefix: Optional[str] = Field(None, description="RA IPv6 prefix (for prefix-level ops)")
    nat64prefix: Optional[str] = Field(None, description="NAT64 IPv6 prefix (for nat64prefix-level ops)")
    route: Optional[str] = Field(None, description="IPv6 route (for route-level ops)")
    operations: List[RouterAdvertBatchOperation]


class RouterAdvertBatchRequest(BaseModel):
    groups: List[RouterAdvertBatchGroup]


class VyOSResponse(BaseModel):
    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


# ============================================================================
# Endpoint 1: Capabilities
# ============================================================================


@router.get("/capabilities")
async def get_router_advert_capabilities(request: Request):
    await require_read_permission(request, FeatureGroup.ROUTER_ADVERT)
    try:
        service = get_session_vyos_service(request)
        builder = RouterAdvertBatchBuilder(version=service.get_version())
        capabilities = builder.get_capabilities()

        if hasattr(request.state, "instance") and request.state.instance:
            capabilities["instance_name"] = request.state.instance.get("name")
            capabilities["instance_id"] = request.state.instance.get("id")

        return capabilities
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_router_advert_capabilities")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 2: Config
# ============================================================================


@router.get("/config", response_model=RouterAdvertConfig)
async def get_router_advert_config(http_request: Request, refresh: bool = False):
    await require_read_permission(http_request, FeatureGroup.ROUTER_ADVERT)
    try:
        service = get_session_vyos_service(http_request)
        version = service.get_version()
        full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)
        mapper = cast(RouterAdvertMapper, CommandMapperRegistry.get_mapper("router_advert", version))
        return RouterAdvertConfig(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_router_advert_config")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 3: Batch
# ============================================================================


def _trimmed(text: Optional[str]) -> Optional[str]:
    """A group's interface, prefix, NAT64 prefix or route, or an op value, trimmed; blank counts as absent."""
    return text.strip() if text and text.strip() else None


@router.post("/batch", response_model=VyOSResponse)
async def router_advert_batch_configure(http_request: Request, body: RouterAdvertBatchRequest):
    """Execute a batch of router-advert configuration operations atomically.

    An op whose first builder parameter is ``interface`` takes the group's
    interface; a ``prefix``, ``nat64prefix`` or ``route`` parameter takes the
    group's value of that name, and the op's value fills what is left. The
    service op takes none of them. A missing or extra interface, prefix,
    NAT64 prefix, route, or value is a 400.
    """
    await require_write_permission(http_request, FeatureGroup.ROUTER_ADVERT)

    try:
        service = get_session_vyos_service(http_request)
        builder = RouterAdvertBatchBuilder(version=service.get_version())

        for group in body.groups:
            interface = _trimmed(group.interface)
            bound = {
                "prefix": _trimmed(group.prefix),
                "nat64prefix": _trimmed(group.nat64prefix),
                "route": _trimmed(group.route),
            }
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
                    call_item_batch_op(builder, operation.op, interface, value, bound=bound)
                else:
                    extra = next(
                        (name for name, given in [("interface", interface), *bound.items()] if given is not None),
                        None,
                    )
                    if extra is not None:
                        raise HTTPException(
                            status_code=400,
                            detail=f"Operation {operation.op} takes no {extra}",
                        )
                    call_comma_batch_op(builder, operation.op, value)
    except HTTPException:
        raise
    except ValueError as e:
        # The mapper rejects a leaf this device version does not have, and a value that is not an interface name.
        raise HTTPException(status_code=400, detail=str(e))
    except Exception:
        logger.exception("Unhandled error in router_advert_batch_configure")
        raise HTTPException(status_code=500, detail="Internal server error")

    if builder.is_empty():
        return VyOSResponse(success=True, data={"message": "No operations to execute"})

    try:
        response = await run_in_threadpool(service.execute_batch, builder)

        return VyOSResponse(
            success=response.status == 200,
            data={"message": "Router advertisement configuration updated"} if response.status == 200 else None,
            error=response.error if response.error else None,
        )
    except HTTPException:
        # execute_batch raises 409 while a commit-confirm is pending.
        raise
    except Exception:
        logger.exception("Unhandled error in router_advert_batch_configure")
        raise HTTPException(status_code=500, detail="Internal server error")
