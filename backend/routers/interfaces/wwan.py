"""
WWAN (cellular modem) Interface Configuration Endpoints

Capabilities, config read and the batch write for ``interfaces wwan``. Paths
come from the wwan mapper; version-only leaves are gated by the mapper
allowlist, not the version string.
"""

import logging
from typing import Any, Dict, List, Optional, cast

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
from routers.interfaces.interface_batch import BatchRequest, VyOSResponse, run_interface_batch
from routers.interfaces.sub_interface_models import (
    DHCPOptionsConfig,
    DHCPv6OptionsConfig,
    IPConfig,
    IPv6Config,
    MirrorConfig,
)
from session_vyos_service import get_session_vyos_service
from vyos_builders.interfaces.wwan import WwanInterfaceBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.wwan import WWAN_NAME_PATTERN, WwanInterfaceMapper

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/wwan", tags=["wwan-interface"])


# ============================================================================
# Response models (READ)
# ============================================================================


class WwanAuthentication(BaseModel):
    username: Optional[str] = None
    # The mask ("***") when a password is stored, never the stored password.
    password: Optional[str] = None


class WwanInterfaceConfig(BaseModel):
    """The ethernet interface-level leaves without mac, plus apn, authentication and connect-on-demand."""

    name: str
    type: str
    addresses: List[str] = Field(default_factory=list)
    description: Optional[str] = None
    mtu: Optional[str] = None
    vrf: Optional[str] = None
    disable: bool = False
    disable_link_detect: bool = False
    redirect: Optional[str] = None
    mirror: MirrorConfig = Field(default_factory=MirrorConfig)
    dhcp_options: DHCPOptionsConfig = Field(default_factory=DHCPOptionsConfig)
    dhcpv6_options: DHCPv6OptionsConfig = Field(default_factory=DHCPv6OptionsConfig)
    ip: IPConfig = Field(default_factory=IPConfig)
    ipv6: IPv6Config = Field(default_factory=IPv6Config)
    apn: Optional[str] = None
    connect_on_demand: bool = False
    authentication: Optional[WwanAuthentication] = None


class WwanInterfacesConfigResponse(BaseModel):
    interfaces: List[WwanInterfaceConfig] = Field(default_factory=list)
    total: int = 0


# ============================================================================
# Endpoints
# ============================================================================


@router.get("/capabilities")
async def get_capabilities(request: Request) -> Dict[str, Any]:
    """Version-gated wwan features, value lists, ranges, defaults and limits."""
    await require_read_permission(request, FeatureGroup.WWAN)
    service = get_session_vyos_service(request)
    builder = WwanInterfaceBatchBuilder(version=service.get_version())
    return builder.get_capabilities()


@router.get("/config", response_model=WwanInterfacesConfigResponse)
async def get_config(http_request: Request, refresh: bool = False) -> WwanInterfacesConfigResponse:
    """Every wwan interface."""
    await require_read_permission(http_request, FeatureGroup.WWAN)
    try:
        service = get_session_vyos_service(http_request)
        full_config = await run_in_threadpool(service.get_full_config, refresh)
        mapper = cast(
            WwanInterfaceMapper,
            CommandMapperRegistry.get_mapper("interface_wwan", service.get_version()),
        )
        return WwanInterfacesConfigResponse(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_config")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/batch", response_model=VyOSResponse)
async def batch_configure(http_request: Request, request: BatchRequest) -> VyOSResponse:
    """
    Configure one wwan interface with builder operations.

    Each op is a ``WwanInterfaceBatchBuilder`` method name. Parameters after
    ``interface`` come from ``value``, colon-separated in signature order; the
    last part keeps its own colons (an IPv6 address, a password):
    ``set_dhcpv6_options_pd_interface_sla_id`` with ``"0:eth1:2"``,
    ``set_interface_address`` with ``"2001:db8::1/64"``. Ops for leaves the
    device does not have (VyOS 1.5-only on a 1.4 device) are a 400.
    """
    await require_write_permission(http_request, FeatureGroup.WWAN)
    service = get_session_vyos_service(http_request)
    batch = WwanInterfaceBatchBuilder(version=service.get_version())
    return await run_in_threadpool(
        run_interface_batch, service, batch, request, name_pattern=WWAN_NAME_PATTERN
    )
