"""
Pseudo-Ethernet (MACVLAN) Interface Configuration Endpoints

Capabilities, config read and the batch write for
``interfaces pseudo-ethernet``. Paths come from the pseudo-ethernet mapper;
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
from session_vyos_service import get_session_vyos_service
from vyos_builders.interfaces.pseudo_ethernet import PseudoEthernetInterfaceBuilderMixin
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.pseudo_ethernet import PseudoEthernetInterfaceMapper

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/pseudo-ethernet", tags=["pseudo-ethernet-interface"])

# ``interfaces pseudo-ethernet`` tag syntax on both labs (node.def validate-value regex).
PSEUDO_ETHERNET_NAME_PATTERN = r"peth[0-9]+"


# ============================================================================
# Response models (READ)
# ============================================================================
#
# Same per-level shape as the ethernet router returns for the leaves both
# types have (the walk is shared in ``ethernet_config_parse``).


class MirrorConfig(BaseModel):
    configured: bool = False
    ingress: Optional[str] = None
    egress: Optional[str] = None


class DHCPOptionsConfig(BaseModel):
    client_id: Optional[str] = None
    default_route_distance: Optional[str] = None
    host_name: Optional[str] = None
    mtu: bool = False
    no_default_route: bool = False
    reject: List[str] = Field(default_factory=list)
    user_class: Optional[str] = None
    vendor_class_id: Optional[str] = None


class PrefixDelegationInterface(BaseModel):
    name: str
    address: Optional[str] = None
    sla_id: Optional[str] = None


class PrefixDelegation(BaseModel):
    id: str
    length: Optional[str] = None
    interfaces: List[PrefixDelegationInterface] = Field(default_factory=list)


class DHCPv6OptionsConfig(BaseModel):
    duid: Optional[str] = None
    no_release: bool = False
    no_request_dns: bool = False
    no_request_domain_name: bool = False
    parameters_only: bool = False
    rapid_commit: bool = False
    temporary: bool = False
    pd: List[PrefixDelegation] = Field(default_factory=list)


class IPConfig(BaseModel):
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


class IPv6Config(BaseModel):
    accept_dad: Optional[str] = None
    address_autoconf: bool = False
    address_eui64: List[str] = Field(default_factory=list)
    address_interface_identifier: Optional[str] = None
    address_no_default_link_local: bool = False
    adjust_mss: Optional[str] = None
    base_reachable_time: Optional[str] = None
    disable_forwarding: bool = False
    dup_addr_detect_transmits: Optional[str] = None
    source_validation: Optional[str] = None


class SubInterfaceConfig(BaseModel):
    """Leaves the interface and every vif, vif-s and vif-c share."""

    addresses: List[str] = Field(default_factory=list)
    description: Optional[str] = None
    mtu: Optional[str] = None
    mac: Optional[str] = None
    vrf: Optional[str] = None
    disable: bool = False
    disable_link_detect: bool = False
    redirect: Optional[str] = None
    mirror: MirrorConfig = Field(default_factory=MirrorConfig)
    dhcp_options: DHCPOptionsConfig = Field(default_factory=DHCPOptionsConfig)
    dhcpv6_options: DHCPv6OptionsConfig = Field(default_factory=DHCPv6OptionsConfig)
    ip: IPConfig = Field(default_factory=IPConfig)
    ipv6: IPv6Config = Field(default_factory=IPv6Config)


class VIFCConfig(SubInterfaceConfig):
    vlan_id: str


class VIFConfig(SubInterfaceConfig):
    vlan_id: str
    egress_qos: Optional[str] = None
    ingress_qos: Optional[str] = None


class VIFSConfig(SubInterfaceConfig):
    vlan_id: str
    protocol: Optional[str] = None
    vif_c: List[VIFCConfig] = Field(default_factory=list)


class PseudoEthernetInterfaceConfig(SubInterfaceConfig):
    name: str
    type: str
    source_interface: Optional[str] = None
    mode: Optional[str] = None
    anycast_gateway: bool = False
    vif: List[VIFConfig] = Field(default_factory=list)
    vif_s: List[VIFSConfig] = Field(default_factory=list)


class PseudoEthernetConfigResponse(BaseModel):
    interfaces: List[PseudoEthernetInterfaceConfig] = Field(default_factory=list)
    total: int = 0


# ============================================================================
# Endpoints
# ============================================================================


@router.get("/capabilities")
async def get_capabilities(request: Request) -> Dict[str, Any]:
    """Version-gated pseudo-ethernet features, value lists, ranges and defaults."""
    await require_read_permission(request, FeatureGroup.PSEUDO_ETHERNET)
    service = get_session_vyos_service(request)
    builder = PseudoEthernetInterfaceBuilderMixin(version=service.get_version())
    return builder.get_capabilities()


@router.get("/config", response_model=PseudoEthernetConfigResponse)
async def get_config(http_request: Request, refresh: bool = False) -> PseudoEthernetConfigResponse:
    """Every pseudo-ethernet interface with its vif, vif-s and vif-c sub-interfaces."""
    await require_read_permission(http_request, FeatureGroup.PSEUDO_ETHERNET)
    try:
        service = get_session_vyos_service(http_request)
        full_config = await run_in_threadpool(service.get_full_config, refresh)
        mapper = cast(
            PseudoEthernetInterfaceMapper,
            CommandMapperRegistry.get_mapper("interface_pseudo_ethernet", service.get_version()),
        )
        return PseudoEthernetConfigResponse(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_config")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/batch", response_model=VyOSResponse)
async def batch_configure(http_request: Request, request: BatchRequest) -> VyOSResponse:
    """
    Configure one pseudo-ethernet interface with builder operations.

    Each op is a ``PseudoEthernetInterfaceBuilderMixin`` method name.
    Parameters after ``interface`` come from ``value``, colon-separated in
    signature order; the last part keeps its own colons (an IPv6 address, a
    MAC). Sub-interface ops take the VLAN ids first: ``set_vif_mtu`` with
    ``"100:1500"``, ``set_vif_c_address`` with ``"200:30:10.0.0.1/24"``.
    Ops for leaves the device does not have (VyOS 1.5-only on a 1.4 device)
    are a 400.
    """
    await require_write_permission(http_request, FeatureGroup.PSEUDO_ETHERNET)
    service = get_session_vyos_service(http_request)
    batch = service.create_pseudo_ethernet_batch()
    return await run_in_threadpool(
        run_interface_batch, service, batch, request, name_pattern=PSEUDO_ETHERNET_NAME_PATTERN
    )
