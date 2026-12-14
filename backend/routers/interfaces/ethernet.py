"""
Ethernet Interface Configuration Endpoints

Capabilities, config read, transceiver diagnostics and the batch write for
``interfaces ethernet``. Paths come from the ethernet mapper; version-only
leaves are gated by the mapper allowlist, not the version string.
"""

import logging
from typing import Any, Dict, List, Optional, cast

from fastapi import APIRouter, HTTPException, Path, Request
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
from routers.interfaces.interface_batch import BatchRequest, VyOSResponse, run_interface_batch
from session_vyos_service import get_session_vyos_service
from transceiver_status import TransceiverStatus, parse_transceiver_output
from vyos_builders.interfaces.ethernet import EthernetInterfaceBuilderMixin
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.catalog import InterfaceCatalogMapper
from vyos_mappers.interfaces.ethernet import EthernetInterfaceMapper

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/ethernet", tags=["ethernet-interface"])

# ``interfaces ethernet`` tag syntax on both labs (node.def validate-value regex).
ETHERNET_NAME_PATTERN = r"(eth|lan)[0-9]+|(eno|ens|enp|enx).+"


# ============================================================================
# Response models (READ)
# ============================================================================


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


class OffloadConfig(BaseModel):
    gro: bool = False
    gso: bool = False
    hw_tc_offload: bool = False
    lro: bool = False
    rfs: bool = False
    rps: bool = False
    rx: bool = False
    sg: bool = False
    tso: bool = False


class RingBufferConfig(BaseModel):
    rx: Optional[str] = None
    tx: Optional[str] = None


class InterruptCoalescingConfig(BaseModel):
    adaptive_rx: bool = False
    adaptive_tx: bool = False
    cqe_mode_rx: bool = False
    cqe_mode_tx: bool = False
    pkt_rate_high: Optional[str] = None
    pkt_rate_low: Optional[str] = None
    rx_frame_high: Optional[str] = None
    rx_frame_low: Optional[str] = None
    rx_frames: Optional[str] = None
    rx_frames_irq: Optional[str] = None
    rx_usecs: Optional[str] = None
    rx_usecs_high: Optional[str] = None
    rx_usecs_irq: Optional[str] = None
    rx_usecs_low: Optional[str] = None
    sample_interval: Optional[str] = None
    stats_block_usecs: Optional[str] = None
    tx_aggr_max_bytes: Optional[str] = None
    tx_aggr_max_frames: Optional[str] = None
    tx_aggr_time_usecs: Optional[str] = None
    tx_frame_high: Optional[str] = None
    tx_frame_low: Optional[str] = None
    tx_frames: Optional[str] = None
    tx_frames_irq: Optional[str] = None
    tx_usecs: Optional[str] = None
    tx_usecs_high: Optional[str] = None
    tx_usecs_irq: Optional[str] = None
    tx_usecs_low: Optional[str] = None


class EAPoLConfig(BaseModel):
    configured: bool = False
    ca_certificate: List[str] = Field(default_factory=list)
    certificate: Optional[str] = None
    # "***" when the device holds a passphrase; the value is never returned.
    passphrase: Optional[str] = None


class EVPNConfig(BaseModel):
    uplink: bool = False


class EthernetInterfaceConfig(SubInterfaceConfig):
    name: str
    type: str
    hw_id: Optional[str] = None
    duplex: Optional[str] = None
    speed: Optional[str] = None
    disable_flow_control: bool = False
    offload: OffloadConfig = Field(default_factory=OffloadConfig)
    ring_buffer: RingBufferConfig = Field(default_factory=RingBufferConfig)
    switchdev: bool = False
    interrupt_coalescing: InterruptCoalescingConfig = Field(default_factory=InterruptCoalescingConfig)
    eapol: EAPoLConfig = Field(default_factory=EAPoLConfig)
    evpn: EVPNConfig = Field(default_factory=EVPNConfig)
    vif: List[VIFConfig] = Field(default_factory=list)
    vif_s: List[VIFSConfig] = Field(default_factory=list)


class EthernetInterfacesConfigResponse(BaseModel):
    interfaces: List[EthernetInterfaceConfig] = Field(default_factory=list)
    total: int = 0
    by_type: Dict[str, int] = Field(default_factory=dict)
    by_vrf: Dict[str, int] = Field(default_factory=dict)


# ============================================================================
# Endpoints
# ============================================================================


@router.get("/capabilities")
async def get_ethernet_capabilities(request: Request) -> Dict[str, Any]:
    """Version-gated ethernet features, value lists and numeric ranges.

    Bond VLANs share these vif value lists and ranges, so BONDING read is
    enough as well.
    """
    try:
        await require_read_permission(request, FeatureGroup.ETHERNET)
    except HTTPException as ethernet_denied:
        if ethernet_denied.status_code != 403:
            raise
        try:
            await require_read_permission(request, FeatureGroup.BONDING)
        except HTTPException as bonding_denied:
            if bonding_denied.status_code != 403:
                raise
            raise ethernet_denied from None
    service = get_session_vyos_service(request)
    builder = EthernetInterfaceBuilderMixin(version=service.get_version())
    return builder.get_capabilities()


@router.get("/config", response_model=EthernetInterfacesConfigResponse)
async def get_ethernet_config(http_request: Request, refresh: bool = False) -> EthernetInterfacesConfigResponse:
    """Every ethernet interface with its vif, vif-s and vif-c sub-interfaces."""
    await require_read_permission(http_request, FeatureGroup.ETHERNET)
    try:
        service = get_session_vyos_service(http_request)
        full_config = await run_in_threadpool(service.get_full_config, refresh)
        mapper = cast(
            EthernetInterfaceMapper,
            CommandMapperRegistry.get_mapper("interface_ethernet", service.get_version()),
        )
        return EthernetInterfacesConfigResponse(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_ethernet_config")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/{interface}/transceiver", response_model=TransceiverStatus)
async def get_ethernet_transceiver(
    http_request: Request,
    interface: str = Path(..., pattern=rf"^(?:{ETHERNET_NAME_PATTERN})$"),
) -> TransceiverStatus:
    """Return live SFP/SFP+ DDM diagnostics for one physical Ethernet port.

    Only physical ports are accepted. DDM comes from ``ethtool --module-info``,
    which addresses the NIC itself, so a VLAN sub-interface (``eth0.100``) has no
    module of its own and the router answers "No such device".
    """
    await require_read_permission(http_request, FeatureGroup.ETHERNET)
    try:
        service = get_session_vyos_service(http_request)
        catalog = cast(
            InterfaceCatalogMapper,
            CommandMapperRegistry.get_mapper("interface_catalog", service.get_version() or ""),
        )
        response = await run_in_threadpool(
            service.device.show,
            path=catalog.get_ethernet_transceiver_show_path(interface),
        )
        if response.status != 200 or response.error:
            raise HTTPException(status_code=502, detail=response.error or "Unable to read transceiver diagnostics")
        # pyvyos unwraps the reply's ``data`` into ``result``, a str for op
        # commands. Anything else is a reply we cannot read, not an empty cage.
        if not isinstance(response.result, str):
            raise HTTPException(status_code=502, detail="Unable to read transceiver diagnostics")
        return parse_transceiver_output(interface, response.result)
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Unable to read transceiver diagnostics for %s", interface)
        raise HTTPException(status_code=500, detail="Unable to read transceiver diagnostics") from e


@router.post("/batch", response_model=VyOSResponse)
async def configure_interface_batch(http_request: Request, request: BatchRequest) -> VyOSResponse:
    """
    Configure one ethernet interface with builder operations.

    Each op is an ``EthernetInterfaceBuilderMixin`` method name. Parameters
    after ``interface`` come from ``value``, colon-separated in signature
    order; the last part keeps its own colons (an IPv6 address, a MAC).
    Sub-interface ops take the VLAN ids first: ``set_vif_mtu`` with
    ``"100:1500"``, ``set_vif_c_address`` with ``"200:30:10.0.0.1/24"``.
    Ops for leaves the device does not have (VyOS 1.5-only on a 1.4 device)
    are a 400.
    """
    await require_write_permission(http_request, FeatureGroup.ETHERNET)
    service = get_session_vyos_service(http_request)
    batch = service.create_ethernet_batch()
    return await run_in_threadpool(
        run_interface_batch, service, batch, request, name_pattern=ETHERNET_NAME_PATTERN
    )
