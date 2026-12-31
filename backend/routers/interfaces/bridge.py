"""
Bridge Interface Configuration Endpoints

Capabilities, config read and the batch write for ``interfaces bridge``.
Paths come from the bridge mapper; version-only leaves are gated by the
mapper allowlist, not the version string.
"""

import logging
from typing import Any, Dict, List, Optional, cast

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
from routers.interfaces.interface_batch import BatchRequest, VyOSResponse, run_interface_batch
from routers.interfaces.sub_interface_models import SubInterfaceConfig, VIFConfig
from session_vyos_service import get_session_vyos_service
from vyos_builders.interfaces.bridge import BridgeInterfaceBuilderMixin
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.bridge import BRIDGE_NAME_PATTERN, BridgeInterfaceMapper

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/bridge", tags=["bridge-interface"])


# ============================================================================
# Response models (READ)
# ============================================================================


class BridgeIgmp(BaseModel):
    snooping: bool = False
    querier: bool = False


class BridgeMember(BaseModel):
    name: str
    cost: Optional[str] = None
    priority: Optional[str] = None
    native_vlan: Optional[str] = None
    allowed_vlan: List[str] = Field(default_factory=list)
    isolated: bool = False
    bpdu_guard: bool = False
    root_guard: bool = False
    disable_learning: bool = False


class BridgeInterfaceConfig(SubInterfaceConfig):
    name: str
    type: str
    aging: Optional[str] = None
    forwarding_delay: Optional[str] = None
    hello_time: Optional[str] = None
    max_age: Optional[str] = None
    priority: Optional[str] = None
    protocol: Optional[str] = None
    stp: bool = False
    enable_vlan: bool = False
    igmp: BridgeIgmp = Field(default_factory=BridgeIgmp)
    members: List[BridgeMember] = Field(default_factory=list)
    vif: List[VIFConfig] = Field(default_factory=list)


class BridgeConfigResponse(BaseModel):
    interfaces: List[BridgeInterfaceConfig] = Field(default_factory=list)
    total: int = 0


# ============================================================================
# Endpoints
# ============================================================================


@router.get("/capabilities")
async def get_bridge_capabilities(request: Request) -> Dict[str, Any]:
    """Version-gated bridge features, value lists, ranges and defaults."""
    await require_read_permission(request, FeatureGroup.BRIDGE)
    service = get_session_vyos_service(request)
    builder = BridgeInterfaceBuilderMixin(version=service.get_version())
    return builder.get_capabilities()


@router.get("/config", response_model=BridgeConfigResponse)
async def get_bridge_config(http_request: Request, refresh: bool = False) -> BridgeConfigResponse:
    """Every bridge interface with its members and vif sub-interfaces."""
    await require_read_permission(http_request, FeatureGroup.BRIDGE)
    try:
        service = get_session_vyos_service(http_request)
        full_config = await run_in_threadpool(service.get_full_config, refresh)
        mapper = cast(
            BridgeInterfaceMapper,
            CommandMapperRegistry.get_mapper("interface_bridge", service.get_version()),
        )
        return BridgeConfigResponse(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_bridge_config")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/batch", response_model=VyOSResponse)
async def configure_bridge_batch(http_request: Request, request: BatchRequest) -> VyOSResponse:
    """
    Configure one bridge interface with builder operations.

    Each op is a ``BridgeInterfaceBuilderMixin`` method name. Parameters
    after ``interface`` come from ``value``, colon-separated in signature
    order; the last part keeps its own colons (an IPv6 address, a MAC).
    Member ops take the member name first (``set_member_interface_cost`` with
    ``"eth1:200"``); vif ops take the VLAN id first (``set_vif_mtu`` with
    ``"10:1500"``). Ops for leaves the device does not have (VyOS 1.5-only
    on a 1.4 device) are a 400.
    """
    await require_write_permission(http_request, FeatureGroup.BRIDGE)
    service = get_session_vyos_service(http_request)
    batch = BridgeInterfaceBuilderMixin(version=service.get_version())
    return await run_in_threadpool(
        run_interface_batch, service, batch, request, name_pattern=BRIDGE_NAME_PATTERN
    )
