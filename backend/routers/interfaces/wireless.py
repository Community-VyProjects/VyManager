"""
Wireless (WiFi) Interface Configuration Endpoints

Capabilities, config read and the batch write for ``interfaces wireless``.
Paths come from the wireless mapper; version-only leaves are gated by the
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
from routers.interfaces.sub_interface_models import (
    DHCPOptionsConfig,
    DHCPv6OptionsConfig,
    IPConfig,
    IPv6Config,
    MirrorConfig,
    VIFConfig,
    VIFSConfig,
)
from session_vyos_service import get_session_vyos_service
from vyos_builders.interfaces.wireless import WirelessInterfaceBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.wireless import WIRELESS_NAME_PATTERN, WirelessInterfaceMapper

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/wireless", tags=["wireless-interface"])


# ============================================================================
# Response models (READ)
# ============================================================================
#
# ``configured`` is true while the device holds that node, also when it is
# empty. It is served only where the bare node changes what the device accepts.


class WpaRadiusServer(BaseModel):
    server: str
    # The mask ("***") when a key is stored, never the stored key.
    key: Optional[str] = None
    port: Optional[str] = None
    accounting: bool = False
    disable: bool = False


class WpaRadius(BaseModel):
    configured: bool = False
    source_address: Optional[str] = None
    servers: List[WpaRadiusServer] = Field(default_factory=list)


class WpaSecurity(BaseModel):
    configured: bool = False
    mode: Optional[str] = None
    # The mask ("***") when a passphrase is stored, never the stored passphrase.
    passphrase: Optional[str] = None
    username: Optional[str] = None
    cipher: List[str] = Field(default_factory=list)
    group_cipher: Optional[str] = None
    group_mgmt_cipher: Optional[str] = None
    radius: WpaRadius = Field(default_factory=WpaRadius)


class WepSecurity(BaseModel):
    # One mask ("***") per stored key, never the stored keys.
    keys: List[str] = Field(default_factory=list)


class StationAddressSecurity(BaseModel):
    mode: Optional[str] = None
    accept_mac: List[str] = Field(default_factory=list)
    deny_mac: List[str] = Field(default_factory=list)


class WirelessSecurity(BaseModel):
    wpa: WpaSecurity = Field(default_factory=WpaSecurity)
    wep: WepSecurity = Field(default_factory=WepSecurity)
    station_address: StationAddressSecurity = Field(default_factory=StationAddressSecurity)


class HtCapabilities(BaseModel):
    configured: bool = False
    mhz_incapable_40: bool = False
    auto_powersave: bool = False
    delayed_block_ack: bool = False
    dsss_cck_40: bool = False
    greenfield: bool = False
    ldpc: bool = False
    lsig_protection: bool = False
    channel_set_width: List[str] = Field(default_factory=list)
    max_amsdu: Optional[str] = None
    short_gi: List[str] = Field(default_factory=list)
    smps: Optional[str] = None
    stbc_rx: Optional[str] = None
    stbc_tx: bool = False


class VhtCapabilities(BaseModel):
    configured: bool = False
    antenna_pattern_fixed: bool = False
    ldpc: bool = False
    tx_powersave: bool = False
    vht_cf: bool = False
    antenna_count: Optional[str] = None
    beamform: List[str] = Field(default_factory=list)
    center_channel_freq_1: Optional[str] = None
    center_channel_freq_2: Optional[str] = None
    channel_set_width: Optional[str] = None
    link_adaptation: Optional[str] = None
    max_mpdu_exp: Optional[str] = None
    max_mpdu: Optional[str] = None
    short_gi: List[str] = Field(default_factory=list)
    stbc_rx: Optional[str] = None
    stbc_tx: bool = False


class HeCapabilities(BaseModel):
    configured: bool = False
    antenna_pattern_fixed: bool = False
    beamform: List[str] = Field(default_factory=list)
    bss_color: Optional[str] = None
    center_channel_freq_1: Optional[str] = None
    center_channel_freq_2: Optional[str] = None
    channel_set_width: Optional[str] = None
    coding_scheme: Optional[str] = None


class WirelessCapabilities(BaseModel):
    configured: bool = False
    require_ht: bool = False
    require_vht: bool = False
    require_he: bool = False
    ht: HtCapabilities = Field(default_factory=HtCapabilities)
    vht: VhtCapabilities = Field(default_factory=VhtCapabilities)
    he: HeCapabilities = Field(default_factory=HeCapabilities)


class WirelessInterfaceConfig(BaseModel):
    """The ethernet interface-level leaves without mtu, the radio, security and capabilities leaves, and the VLANs."""

    name: str
    type: str
    addresses: List[str] = Field(default_factory=list)
    description: Optional[str] = None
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
    wireless_type: Optional[str] = None
    mode: Optional[str] = None
    ssid: Optional[str] = None
    channel: Optional[str] = None
    hw_id: Optional[str] = None
    physical_device: Optional[str] = None
    country_code: Optional[str] = None
    bssid: Optional[str] = None
    disable_broadcast_ssid: bool = False
    expunge_failing_stations: bool = False
    isolate_stations: bool = False
    max_stations: Optional[str] = None
    mgmt_frame_protection: Optional[str] = None
    per_client_thread: bool = False
    reduce_transmit_power: Optional[str] = None
    stationary_ap: bool = False
    enable_bf_protection: bool = False
    security: WirelessSecurity = Field(default_factory=WirelessSecurity)
    capabilities: WirelessCapabilities = Field(default_factory=WirelessCapabilities)
    vif: List[VIFConfig] = Field(default_factory=list)
    vif_s: List[VIFSConfig] = Field(default_factory=list)


class WirelessInterfacesConfigResponse(BaseModel):
    interfaces: List[WirelessInterfaceConfig] = Field(default_factory=list)
    total: int = 0


# ============================================================================
# Endpoints
# ============================================================================


@router.get("/capabilities")
async def get_capabilities(request: Request) -> Dict[str, Any]:
    """Version-gated wireless features, value lists, patterns, ranges, defaults and limits."""
    await require_read_permission(request, FeatureGroup.WIRELESS)
    service = get_session_vyos_service(request)
    builder = WirelessInterfaceBatchBuilder(version=service.get_version())
    return builder.get_capabilities()


@router.get("/config", response_model=WirelessInterfacesConfigResponse)
async def get_config(http_request: Request, refresh: bool = False) -> WirelessInterfacesConfigResponse:
    """Every wireless interface with its vif, vif-s and vif-c sub-interfaces."""
    await require_read_permission(http_request, FeatureGroup.WIRELESS)
    try:
        service = get_session_vyos_service(http_request)
        full_config = await run_in_threadpool(service.get_full_config, refresh)
        mapper = cast(
            WirelessInterfaceMapper,
            CommandMapperRegistry.get_mapper("interface_wireless", service.get_version()),
        )
        return WirelessInterfacesConfigResponse(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_config")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/batch", response_model=VyOSResponse)
async def batch_configure(http_request: Request, request: BatchRequest) -> VyOSResponse:
    """
    Configure one wireless interface with builder operations.

    Each op is a ``WirelessInterfaceBatchBuilder`` method name. Parameters
    after ``interface`` come from ``value``, colon-separated in signature
    order; the last part keeps its own colons (an IPv6 address, a MAC address,
    a RADIUS key): ``set_security_wpa_radius_server_key`` with
    ``"192.0.2.1:secret"``, ``set_interface_address`` with
    ``"2001:db8::1/64"``. Sub-interface ops take the VLAN ids first:
    ``set_vif_mtu`` with ``"100:1500"``, ``set_vif_c_address`` with
    ``"200:30:10.0.0.1/24"``. Ops for leaves the device does not have (a VyOS
    1.5-only leaf on a 1.4 device, ``country-code`` on 1.5) are a 400.
    """
    await require_write_permission(http_request, FeatureGroup.WIRELESS)
    service = get_session_vyos_service(http_request)
    batch = WirelessInterfaceBatchBuilder(version=service.get_version())
    return await run_in_threadpool(
        run_interface_batch, service, batch, request, name_pattern=WIRELESS_NAME_PATTERN
    )
