"""
Bonding Interface Configuration Endpoints

Capabilities, config read and the batch write for ``interfaces bonding``.
Paths come from the bonding mapper; version-only leaves are gated by the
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
from routers.interfaces.sub_interface_models import EAPoLConfig, SubInterfaceConfig, VIFConfig, VIFSConfig
from session_vyos_service import get_session_vyos_service
from vyos_builders.interfaces.bonding import BondingInterfaceBuilderMixin
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.bonding import BONDING_NAME_PATTERN, BondingInterfaceMapper

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/bonding", tags=["bonding-interface"])


# ============================================================================
# Response models (READ)
# ============================================================================


class BondingArpMonitor(BaseModel):
    interval: Optional[str] = None
    targets: List[str] = Field(default_factory=list)


class BondingEvpn(BaseModel):
    es_df_pref: Optional[str] = None
    es_id: Optional[str] = None
    es_sys_mac: Optional[str] = None
    uplink: bool = False


class BondingInterfaceConfig(SubInterfaceConfig):
    name: str
    type: str
    mode: Optional[str] = None
    hash_policy: Optional[str] = None
    lacp_rate: Optional[str] = None
    min_links: Optional[str] = None
    mii_mon_interval: Optional[str] = None
    primary: Optional[str] = None
    system_mac: Optional[str] = None
    members: List[str] = Field(default_factory=list)
    arp_monitor: BondingArpMonitor = Field(default_factory=BondingArpMonitor)
    evpn: BondingEvpn = Field(default_factory=BondingEvpn)
    eapol: EAPoLConfig = Field(default_factory=EAPoLConfig)
    vif: List[VIFConfig] = Field(default_factory=list)
    vif_s: List[VIFSConfig] = Field(default_factory=list)


class BondingConfigResponse(BaseModel):
    interfaces: List[BondingInterfaceConfig] = Field(default_factory=list)
    total: int = 0


# ============================================================================
# Endpoints
# ============================================================================


@router.get("/capabilities")
async def get_bonding_capabilities(request: Request) -> Dict[str, Any]:
    """Version-gated bonding features, value lists, ranges and defaults."""
    await require_read_permission(request, FeatureGroup.BONDING)
    service = get_session_vyos_service(request)
    builder = BondingInterfaceBuilderMixin(version=service.get_version())
    return builder.get_capabilities()


@router.get("/config", response_model=BondingConfigResponse)
async def get_bonding_config(http_request: Request, refresh: bool = False) -> BondingConfigResponse:
    """Every bonding interface with its vif, vif-s and vif-c sub-interfaces."""
    await require_read_permission(http_request, FeatureGroup.BONDING)
    try:
        service = get_session_vyos_service(http_request)
        full_config = await run_in_threadpool(service.get_full_config, refresh)
        mapper = cast(
            BondingInterfaceMapper,
            CommandMapperRegistry.get_mapper("interface_bonding", service.get_version()),
        )
        return BondingConfigResponse(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_bonding_config")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/batch", response_model=VyOSResponse)
async def configure_bonding_batch(http_request: Request, request: BatchRequest) -> VyOSResponse:
    """
    Configure one bonding interface with builder operations.

    Each op is a ``BondingInterfaceBuilderMixin`` method name. Parameters
    after ``interface`` come from ``value``, colon-separated in signature
    order; the last part keeps its own colons (an IPv6 address, a MAC).
    Sub-interface ops take the VLAN ids first: ``set_vif_mtu`` with
    ``"100:1500"``, ``set_vif_c_address`` with ``"200:30:10.0.0.1/24"``.
    Ops for leaves the device does not have (VyOS 1.5-only on a 1.4 device)
    are a 400.
    """
    await require_write_permission(http_request, FeatureGroup.BONDING)
    service = get_session_vyos_service(http_request)
    batch = BondingInterfaceBuilderMixin(version=service.get_version())
    return await run_in_threadpool(
        run_interface_batch, service, batch, request, name_pattern=BONDING_NAME_PATTERN
    )
