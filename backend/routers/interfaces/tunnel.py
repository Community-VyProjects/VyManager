"""
Tunnel Interface Configuration Endpoints

All tunnel interface endpoints (`interfaces tunnel tunN`: GRE, GRETAP, IPIP,
SIT, ERSPAN and their IPv6 variants) for VyOS configuration.
"""

import logging
from typing import Any, Dict, List, Optional, cast

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
from session_vyos_service import get_session_vyos_service
from vyos_builders.interfaces.tunnel import TunnelInterfaceBuilderMixin
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.tunnel import TUNNEL_NAME_PATTERN, TunnelInterfaceMapper
from routers.interfaces.interface_batch import (
    BatchRequest,
    VyOSResponse,
    run_interface_batch,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/tunnel", tags=["tunnel-interface"])


# ============================================================================
# Response Models
# ============================================================================


class TunnelInterfaceConfig(BaseModel):
    name: str
    type: str
    encapsulation: Optional[str] = None
    remote: Optional[str] = None
    source_address: Optional[str] = None
    source_interface: Optional[str] = None
    addresses: List[str] = Field(default_factory=list)
    description: Optional[str] = None
    mtu: Optional[str] = None
    disable: bool = False
    disable_link_detect: bool = False
    enable_multicast: bool = False
    vrf: Optional[str] = None
    sixrd_prefix: Optional[str] = None
    sixrd_relay_prefix: Optional[str] = None
    redirect: Optional[str] = None
    # Mirror
    mirror_configured: bool = False
    mirror_ingress: Optional[str] = None
    mirror_egress: Optional[str] = None
    # IP settings
    ip_adjust_mss: Optional[str] = None
    ip_arp_cache_timeout: Optional[str] = None
    ip_disable_arp_filter: bool = False
    ip_disable_forwarding: bool = False
    ip_enable_arp_accept: bool = False
    ip_enable_arp_announce: bool = False
    ip_enable_arp_ignore: bool = False
    ip_enable_directed_broadcast: bool = False
    ip_enable_proxy_arp: bool = False
    ip_proxy_arp_pvlan: bool = False
    ip_source_validation: Optional[str] = None
    # IPv6 settings
    ipv6_accept_dad: Optional[str] = None
    ipv6_address_autoconf: bool = False
    ipv6_address_eui64: List[str] = Field(default_factory=list)
    ipv6_address_no_default_link_local: bool = False
    ipv6_adjust_mss: Optional[str] = None
    ipv6_base_reachable_time: Optional[str] = None
    ipv6_disable_forwarding: bool = False
    ipv6_dup_addr_detect_transmits: Optional[str] = None
    ipv6_source_validation: Optional[str] = None
    # Tunnel parameters
    parameters_erspan_direction: Optional[str] = None
    parameters_erspan_hw_id: Optional[str] = None
    parameters_erspan_index: Optional[str] = None
    parameters_erspan_version: Optional[str] = None
    parameters_ip_ignore_df: bool = False
    parameters_ip_key: Optional[str] = None
    parameters_ip_no_pmtu_discovery: bool = False
    parameters_ip_tos: Optional[str] = None
    parameters_ip_ttl: Optional[str] = None
    parameters_ipv6_encaplimit: Optional[str] = None
    parameters_ipv6_flowlabel: Optional[str] = None
    parameters_ipv6_hoplimit: Optional[str] = None
    parameters_ipv6_tclass: Optional[str] = None


class TunnelInterfacesConfigResponse(BaseModel):
    interfaces: List[TunnelInterfaceConfig] = Field(default_factory=list)
    total: int = 0


# ============================================================================
# Endpoints
# ============================================================================


@router.get("/capabilities")
async def get_capabilities(request: Request) -> Dict[str, Any]:
    """Return version-aware feature capabilities for tunnel interfaces."""
    await require_read_permission(request, FeatureGroup.TUNNEL)
    service = get_session_vyos_service(request)
    builder = TunnelInterfaceBuilderMixin(version=service.get_version())
    return builder.get_capabilities()


@router.get("/config", response_model=TunnelInterfacesConfigResponse)
async def get_config(http_request: Request, refresh: bool = False) -> TunnelInterfacesConfigResponse:
    """Get all tunnel interface configurations from VyOS."""
    await require_read_permission(http_request, FeatureGroup.TUNNEL)
    try:
        service = get_session_vyos_service(http_request)
        full_config = await run_in_threadpool(service.get_full_config, refresh)
        mapper = cast(
            TunnelInterfaceMapper,
            CommandMapperRegistry.get_mapper("interface_tunnel", service.get_version()),
        )
        return TunnelInterfacesConfigResponse(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_config")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/batch", response_model=VyOSResponse)
async def batch_configure(http_request: Request, request: BatchRequest) -> VyOSResponse:
    """Configure one tunnel interface with a batch of operations.

    Every op takes the interface name from ``interface``; an op with a value
    takes it from ``value``. The op names are the builder's methods.
    """
    await require_write_permission(http_request, FeatureGroup.TUNNEL)

    service = get_session_vyos_service(http_request)
    batch = TunnelInterfaceBuilderMixin(version=service.get_version())
    return await run_in_threadpool(
        run_interface_batch, service, batch, request, name_pattern=TUNNEL_NAME_PATTERN
    )
