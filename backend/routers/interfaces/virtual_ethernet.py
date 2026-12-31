"""
Virtual-Ethernet (veth pair) Interface Configuration Endpoints

Capabilities, config read and the batch write for
``interfaces virtual-ethernet``. Paths come from the virtual-ethernet mapper;
version-only leaves are gated by the mapper allowlist, not the version string.
"""

import logging
from typing import Any, Dict, List, Optional, cast

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
from routers.interfaces.interface_batch import BatchRequest, VyOSResponse, run_interface_batch
from routers.interfaces.sub_interface_models import DHCPOptionsConfig, DHCPv6OptionsConfig, VIFConfig, VIFSConfig
from session_vyos_service import get_session_vyos_service
from vyos_builders.interfaces.virtual_ethernet import VirtualEthernetInterfaceBuilderMixin
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.virtual_ethernet import VIRTUAL_ETHERNET_NAME_PATTERN, VirtualEthernetInterfaceMapper

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/virtual-ethernet", tags=["virtual-ethernet-interface"])


# ============================================================================
# Response models (READ)
# ============================================================================


class VirtualEthernetInterfaceConfig(BaseModel):
    """The interface's own leaves: it has no mac, mirror, redirect, ip or ipv6."""

    name: str
    type: str
    addresses: List[str] = Field(default_factory=list)
    description: Optional[str] = None
    mtu: Optional[str] = None
    vrf: Optional[str] = None
    disable: bool = False
    dhcp_options: DHCPOptionsConfig = Field(default_factory=DHCPOptionsConfig)
    dhcpv6_options: DHCPv6OptionsConfig = Field(default_factory=DHCPv6OptionsConfig)
    peer_name: Optional[str] = None
    netns: Optional[str] = None
    vif: List[VIFConfig] = Field(default_factory=list)
    vif_s: List[VIFSConfig] = Field(default_factory=list)


class VirtualEthernetConfigResponse(BaseModel):
    interfaces: List[VirtualEthernetInterfaceConfig] = Field(default_factory=list)
    total: int = 0
    netns_names: List[str] = Field(default_factory=list)


# ============================================================================
# Endpoints
# ============================================================================


@router.get("/capabilities")
async def get_capabilities(request: Request) -> Dict[str, Any]:
    """Version-gated virtual-ethernet features, value lists and ranges."""
    await require_read_permission(request, FeatureGroup.VIRTUAL_ETHERNET)
    service = get_session_vyos_service(request)
    builder = VirtualEthernetInterfaceBuilderMixin(version=service.get_version())
    return builder.get_capabilities()


@router.get("/config", response_model=VirtualEthernetConfigResponse)
async def get_config(http_request: Request, refresh: bool = False) -> VirtualEthernetConfigResponse:
    """Every virtual-ethernet interface with its vif, vif-s and vif-c sub-interfaces."""
    await require_read_permission(http_request, FeatureGroup.VIRTUAL_ETHERNET)
    try:
        service = get_session_vyos_service(http_request)
        full_config = await run_in_threadpool(service.get_full_config, refresh)
        mapper = cast(
            VirtualEthernetInterfaceMapper,
            CommandMapperRegistry.get_mapper("interface_virtual_ethernet", service.get_version()),
        )
        return VirtualEthernetConfigResponse(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_config")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/batch", response_model=VyOSResponse)
async def batch_configure(http_request: Request, request: BatchRequest) -> VyOSResponse:
    """
    Configure one virtual-ethernet interface with builder operations.

    Each op is a ``VirtualEthernetInterfaceBuilderMixin`` method name.
    Parameters after ``interface`` come from ``value``, colon-separated in
    signature order; the last part keeps its own colons (an IPv6 address, a
    MAC). Sub-interface ops take the VLAN ids first: ``set_vif_mtu`` with
    ``"100:1500"``, ``set_vif_c_address`` with ``"200:30:10.0.0.1/24"``.
    Ops for leaves the device does not have (VyOS 1.5-only on a 1.4 device)
    are a 400.

    A pair commits only with both ends in one commit, so two ops write the
    other end from this request: ``set_peer_interface`` with the peer name
    sets ``peer-name <interface>`` on the peer, and ``delete_peer_interface``
    with the peer name deletes the peer. A peer that is not another ``vethN``
    is a 400.
    """
    await require_write_permission(http_request, FeatureGroup.VIRTUAL_ETHERNET)
    service = get_session_vyos_service(http_request)
    batch = VirtualEthernetInterfaceBuilderMixin(version=service.get_version())
    return await run_in_threadpool(
        run_interface_batch, service, batch, request, name_pattern=VIRTUAL_ETHERNET_NAME_PATTERN
    )
