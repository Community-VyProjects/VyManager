"""
VXLAN Interface Configuration Endpoints

All VXLAN interface endpoints (`interfaces vxlan vxlanN`) for VyOS configuration.
"""

import logging
from typing import Any, Dict, List, Optional, cast

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
from session_vyos_service import get_session_vyos_service
from vyos_builders.interfaces.vxlan import VxlanInterfaceBuilderMixin
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.vxlan import VXLAN_NAME_PATTERN, VxlanInterfaceMapper
from routers.interfaces.interface_batch import (
    BatchRequest,
    VyOSResponse,
    run_interface_batch,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/vxlan", tags=["vxlan-interface"])


# ============================================================================
# Response Models
# ============================================================================


class VxlanIpSettings(BaseModel):
    """IPv4 settings for a VXLAN interface."""
    adjust_mss: Optional[str] = None
    arp_cache_timeout: Optional[str] = None
    disable_arp_filter: bool = False
    disable_forwarding: bool = False
    enable_arp_accept: bool = False
    enable_arp_announce: bool = False
    enable_arp_ignore: bool = False
    enable_directed_broadcast: bool = False
    enable_proxy_arp: bool = False
    proxy_arp_pvlan: bool = False
    source_validation: Optional[str] = None


class VxlanIpv6Address(BaseModel):
    """IPv6 address settings."""
    autoconf: bool = False
    eui64: List[str] = Field(default_factory=list)
    interface_identifier: Optional[str] = None  # VyOS 1.5+ only
    no_default_link_local: bool = False


class VxlanIpv6Settings(BaseModel):
    """IPv6 settings for a VXLAN interface."""
    accept_dad: Optional[str] = None
    address: VxlanIpv6Address = Field(default_factory=VxlanIpv6Address)
    adjust_mss: Optional[str] = None
    base_reachable_time: Optional[str] = None
    disable_forwarding: bool = False
    dup_addr_detect_transmits: Optional[str] = None
    source_validation: Optional[str] = None


class VxlanMirror(BaseModel):
    """Mirror settings."""
    egress: Optional[str] = None
    ingress: Optional[str] = None


class VxlanParametersIp(BaseModel):
    """VXLAN tunnel IPv4 parameters."""
    df: Optional[str] = None
    tos: Optional[str] = None
    ttl: Optional[str] = None


class VxlanParametersIpv6(BaseModel):
    """VXLAN tunnel IPv6 parameters."""
    flowlabel: Optional[str] = None


class VxlanParameters(BaseModel):
    """VXLAN tunnel parameters."""
    external: bool = False
    ip: VxlanParametersIp = Field(default_factory=VxlanParametersIp)
    ipv6: VxlanParametersIpv6 = Field(default_factory=VxlanParametersIpv6)
    neighbor_suppress: bool = False
    nolearning: bool = False
    vni_filter: bool = False


class VxlanVlanToVniEntry(BaseModel):
    """A single VLAN-to-VNI mapping."""
    vlan_id: str
    vni: Optional[str] = None
    description: Optional[str] = None  # VyOS 1.5+ only


class VxlanInterfaceConfig(BaseModel):
    """Complete VXLAN interface configuration."""
    name: str
    addresses: List[str] = Field(default_factory=list)
    description: Optional[str] = None
    disabled: bool = False
    gpe: bool = False
    group: Optional[str] = None
    ip: VxlanIpSettings = Field(default_factory=VxlanIpSettings)
    ipv6: VxlanIpv6Settings = Field(default_factory=VxlanIpv6Settings)
    mac: Optional[str] = None
    mirror: VxlanMirror = Field(default_factory=VxlanMirror)
    mirror_configured: bool = False
    mtu: Optional[str] = None
    parameters: VxlanParameters = Field(default_factory=VxlanParameters)
    port: Optional[str] = None
    redirect: Optional[str] = None
    remotes: List[str] = Field(default_factory=list)
    source_address: Optional[str] = None
    source_interface: Optional[str] = None
    vlan_to_vni: List[VxlanVlanToVniEntry] = Field(default_factory=list)
    vni: Optional[str] = None
    vrf: Optional[str] = None


class VxlanInterfacesConfigResponse(BaseModel):
    """Response for VXLAN config endpoint."""
    interfaces: List[VxlanInterfaceConfig] = Field(default_factory=list)
    total: int = 0


# ============================================================================
# Endpoints
# ============================================================================


@router.get("/capabilities")
async def get_capabilities(request: Request) -> Dict[str, Any]:
    """Return version-aware feature capabilities for VXLAN interfaces."""
    await require_read_permission(request, FeatureGroup.VXLAN)
    service = get_session_vyos_service(request)
    builder = VxlanInterfaceBuilderMixin(version=service.get_version())
    return builder.get_capabilities()


@router.get("/config", response_model=VxlanInterfacesConfigResponse)
async def get_config(http_request: Request, refresh: bool = False) -> VxlanInterfacesConfigResponse:
    """Get all VXLAN interface configurations from VyOS."""
    await require_read_permission(http_request, FeatureGroup.VXLAN)
    try:
        service = get_session_vyos_service(http_request)
        full_config = await run_in_threadpool(service.get_full_config, refresh)
        mapper = cast(
            VxlanInterfaceMapper,
            CommandMapperRegistry.get_mapper("interface_vxlan", service.get_version()),
        )
        return VxlanInterfacesConfigResponse(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_config")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/batch", response_model=VyOSResponse)
async def batch_configure(http_request: Request, request: BatchRequest) -> VyOSResponse:
    """Configure one VXLAN interface with a batch of operations.

    Every op takes the interface name from ``interface``; an op with a value
    takes it from ``value``. A VLAN-to-VNI vni or description op takes
    ``vlan_id:value``. The op names are the builder's methods.
    """
    await require_write_permission(http_request, FeatureGroup.VXLAN)

    service = get_session_vyos_service(http_request)
    batch = VxlanInterfaceBuilderMixin(version=service.get_version())
    return await run_in_threadpool(
        run_interface_batch, service, batch, request, name_pattern=VXLAN_NAME_PATTERN
    )
