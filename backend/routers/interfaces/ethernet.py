"""
Ethernet Interface Configuration Endpoints

All ethernet-specific endpoints for VyOS configuration.
"""

from fastapi import APIRouter, HTTPException, Request, Path
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field, ConfigDict
from typing import Dict, List, Optional, Any, cast

from session_vyos_service import get_session_vyos_service
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces import EthernetInterfaceMapper
from vyos_mappers.interfaces.catalog import InterfaceCatalogMapper
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
from transceiver_status import TransceiverStatus, parse_transceiver_output
import logging
logger = logging.getLogger(__name__)

# Router for ethernet interface endpoints
router = APIRouter(prefix="/vyos/ethernet", tags=["ethernet-interface"])


# ============================================================================
# Request Models (for WRITE operations)
# ============================================================================


class InterfaceDescription(BaseModel):
    """Model for setting interface description."""

    interface: str = Field(..., description="Interface name (e.g., eth0)")
    description: str = Field(..., description="Interface description")


class InterfaceDelete(BaseModel):
    """Model for deleting an interface."""

    interface: str = Field(..., description="Interface name (e.g., eth0)")


class InterfaceAddress(BaseModel):
    """Model for interface address operations."""

    interface: str = Field(..., description="Interface name (e.g., eth0)")
    address: str = Field(..., description="IP address in CIDR notation (e.g., 10.0.0.1/24)")


class InterfaceMTU(BaseModel):
    """Model for setting interface MTU."""

    interface: str = Field(..., description="Interface name (e.g., eth0)")
    mtu: str = Field(..., description="MTU value (e.g., 1500)")


class InterfaceVRF(BaseModel):
    """Model for VRF assignment."""

    interface: str = Field(..., description="Interface name (e.g., eth0)")
    vrf: str = Field(..., description="VRF name")


class InterfaceDisable(BaseModel):
    """Model for disabling an interface."""

    interface: str = Field(..., description="Interface name (e.g., eth0)")


class InterfaceBatchRequest(BaseModel):
    """Model for batch interface configuration."""

    interface: str = Field(..., description="Interface name (e.g., eth0)")
    operations: List[Dict[str, str]] = Field(
        ...,
        description="List of interface operations",
        json_schema_extra={
            "example": [
                {"op": "set_description", "value": "WAN Interface"},
                {"op": "set_address", "value": "10.0.0.1/24"},
                {"op": "set_mtu", "value": "1500"}
            ]
        }
    )


class VyOSResponse(BaseModel):
    """Standard response from VyOS operations."""

    success: bool
    data: Optional[Dict] = None
    error: Optional[str] = None


# ============================================================================
# Response Models (for READ operations)
# ============================================================================


# Nested models for complex configuration sections
class OffloadConfig(BaseModel):
    """Hardware offload settings"""
    gro: Optional[str] = None
    gso: Optional[str] = None
    lro: Optional[str] = None
    rps: Optional[str] = None
    sg: Optional[str] = None
    tso: Optional[str] = None
    hw_tc_offload: Optional[str] = None
    rfs: Optional[str] = None

class RingBufferConfig(BaseModel):
    """Ring buffer settings"""
    rx: Optional[str] = None
    tx: Optional[str] = None

class IPConfig(BaseModel):
    """IP configuration settings"""
    adjust_mss: Optional[str] = None
    arp_cache_timeout: Optional[str] = None
    disable_arp_filter: Optional[bool] = None
    enable_arp_accept: Optional[bool] = None
    enable_arp_announce: Optional[bool] = None
    enable_arp_ignore: Optional[bool] = None
    enable_proxy_arp: Optional[bool] = None
    proxy_arp_pvlan: Optional[bool] = None
    source_validation: Optional[str] = None
    enable_directed_broadcast: Optional[bool] = None
    disable_forwarding: Optional[bool] = None

class IPv6Config(BaseModel):
    """IPv6 configuration settings"""
    address: Optional[List[str]] = None
    adjust_mss: Optional[str] = None
    disable_forwarding: Optional[bool] = None
    dup_addr_detect_transmits: Optional[str] = None
    accept_dad: Optional[str] = None
    no_default_link_local: Optional[bool] = None
    base_reachable_time: Optional[str] = None
    source_validation: Optional[str] = None

class DHCPOptionsConfig(BaseModel):
    """DHCP options"""
    client_id: Optional[str] = None
    host_name: Optional[str] = None
    vendor_class_id: Optional[str] = None
    no_default_route: Optional[bool] = None
    default_route_distance: Optional[str] = None
    reject: Optional[Any] = None
    user_class: Optional[str] = None
    mtu: Optional[bool] = None

class DHCPv6OptionsConfig(BaseModel):
    """DHCPv6 options"""
    duid: Optional[str] = None
    rapid_commit: Optional[bool] = None
    pd: Optional[Dict] = None
    no_release: Optional[bool] = None
    parameters_only: Optional[bool] = None
    temporary: Optional[bool] = None

class VIFConfig(BaseModel):
    """VLAN sub-interface (VIF) configuration"""
    vlan_id: str
    addresses: List[str] = Field(default_factory=list)
    description: Optional[str] = None
    mtu: Optional[str] = None
    mac: Optional[str] = None
    vrf: Optional[str] = None
    disable: Optional[bool] = None
    mss_clamping: Optional[bool] = None

class VIFSConfig(BaseModel):
    """QinQ service VLAN (VIF-S) configuration"""
    vlan_id: str
    addresses: List[str] = Field(default_factory=list)
    description: Optional[str] = None
    mtu: Optional[str] = None
    mac: Optional[str] = None
    vrf: Optional[str] = None
    disable: Optional[bool] = None
    vif_c: Optional[List[VIFConfig]] = None

class MirrorConfig(BaseModel):
    """Port mirroring configuration"""
    ingress: Optional[str] = None
    egress: Optional[str] = None

class EAPoLConfig(BaseModel):
    """802.1X EAPoL configuration"""
    ca_cert_file: Optional[str] = None
    cert_file: Optional[str] = None
    key_file: Optional[str] = None
    passphrase: Optional[str] = None

class EVPNConfig(BaseModel):
    """EVPN configuration"""
    uplink: Optional[bool] = None

class InterruptCoalescingConfig(BaseModel):
    """Interrupt coalescing configuration (VyOS 1.5+)"""
    adaptive_rx: Optional[bool] = None
    adaptive_tx: Optional[bool] = None
    cqe_mode_rx: Optional[bool] = None
    cqe_mode_tx: Optional[bool] = None
    rx_usecs: Optional[str] = None
    rx_frames: Optional[str] = None
    tx_usecs: Optional[str] = None
    tx_frames: Optional[str] = None
    rx_usecs_irq: Optional[str] = None
    rx_usecs_low: Optional[str] = None
    rx_usecs_high: Optional[str] = None
    tx_usecs_irq: Optional[str] = None
    tx_usecs_low: Optional[str] = None
    tx_usecs_high: Optional[str] = None
    rx_frames_irq: Optional[str] = None
    rx_frame_low: Optional[str] = None
    rx_frame_high: Optional[str] = None
    tx_frames_irq: Optional[str] = None
    tx_frame_low: Optional[str] = None
    tx_frame_high: Optional[str] = None
    pkt_rate_low: Optional[str] = None
    pkt_rate_high: Optional[str] = None
    sample_interval: Optional[str] = None
    stats_block_usecs: Optional[str] = None
    tx_aggr_max_bytes: Optional[str] = None
    tx_aggr_max_frames: Optional[str] = None
    tx_aggr_time_usecs: Optional[str] = None

class EthernetInterfaceConfigResponse(BaseModel):
    """Ethernet interface configuration from VyOS (read operation)"""

    name: str = Field(..., description="Interface name (e.g., eth0)")
    type: str = Field(..., description="Interface type (ethernet)")
    addresses: List[str] = Field(default_factory=list, description="IP addresses with CIDR notation")
    description: Optional[str] = Field(None, description="Interface description")
    vrf: Optional[str] = Field(None, description="VRF assignment")
    mtu: Optional[str] = Field(None, description="MTU value")

    # Ethernet-specific fields
    hw_id: Optional[str] = Field(None, description="Hardware MAC address")
    mac: Optional[str] = Field(None, description="Configured MAC address")
    duplex: Optional[str] = Field(None, description="Duplex setting (auto/half/full)")
    speed: Optional[str] = Field(None, description="Speed setting (auto/10/100/1000/etc)")

    # Administrative state
    disable: Optional[bool] = Field(None, description="Whether interface is administratively disabled")
    disable_flow_control: Optional[bool] = Field(None, description="Flow control disabled")
    disable_link_detect: Optional[bool] = Field(None, description="Link detection disabled")

    # Advanced configuration
    offload: Optional[OffloadConfig] = Field(None, description="Hardware offload settings")
    ring_buffer: Optional[RingBufferConfig] = Field(None, description="Ring buffer settings")
    ip: Optional[IPConfig] = Field(None, description="IP configuration")
    ipv6: Optional[IPv6Config] = Field(None, description="IPv6 configuration")
    dhcp_options: Optional[DHCPOptionsConfig] = Field(None, description="DHCP options")
    dhcpv6_options: Optional[DHCPv6OptionsConfig] = Field(None, description="DHCPv6 options")

    # VLAN sub-interfaces
    vif: Optional[List[VIFConfig]] = Field(None, description="802.1q VLAN sub-interfaces")
    vif_s: Optional[List[VIFSConfig]] = Field(None, description="QinQ service VLAN sub-interfaces")

    # Other features
    mirror: Optional[MirrorConfig] = Field(None, description="Port mirroring configuration")
    eapol: Optional[EAPoLConfig] = Field(None, description="802.1X EAPoL configuration")
    evpn: Optional[EVPNConfig] = Field(None, description="EVPN configuration")
    redirect: Optional[str] = Field(None, description="Traffic redirect target")
    interrupt_coalescing: Optional[InterruptCoalescingConfig] = Field(None, description="Interrupt coalescing configuration (1.5+)")
    switchdev: Optional[bool] = Field(None, description="Switchdev mode (1.5+)")

    model_config = ConfigDict(populate_by_name=True)


class EthernetInterfacesConfigResponse(BaseModel):
    """Response containing all ethernet interface configurations"""

    interfaces: List[EthernetInterfaceConfigResponse] = Field(
        default_factory=list,
        description="List of all ethernet interfaces"
    )
    total: int = Field(0, description="Total number of ethernet interfaces")

    # Statistics
    by_type: Dict[str, int] = Field(
        default_factory=dict,
        description="Count of interfaces by type (should be 'ethernet': N)"
    )
    by_vrf: Dict[str, int] = Field(
        default_factory=dict,
        description="Count of interfaces by VRF"
    )

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "interfaces": [
                    {
                        "name": "eth0",
                        "type": "ethernet",
                        "addresses": ["192.168.1.1/24"],
                        "description": "WAN Interface",
                        "hw_id": "00:50:56:00:00:01",
                        "duplex": "auto",
                        "speed": "1000",
                        "vif": [
                            {
                                "vlan_id": "100",
                                "addresses": ["10.100.0.1/24"],
                                "description": "VLAN 100"
                            }
                        ]
                    }
                ],
                "total": 1,
                "by_type": {"ethernet": 1},
                "by_vrf": {}
            }
        }
    )


# ============================================================================
# READ Operations (GET)
# ============================================================================


@router.get("/capabilities")
async def get_ethernet_capabilities(request: Request) -> Dict[str, Any]:
    """
    Get available ethernet features based on device VyOS version.

    Returns feature flags indicating which operations are supported.
    This allows frontends to conditionally enable/disable features based on version.

    Example response:
    ```json
    {
      "version": "1.5",
      "features": {
        "basic": { "address": true, "description": true, ... },
        "ip": { "directed_broadcast": true }
      }
    }
    ```
    """
    # Check RBAC permission
    await require_read_permission(request, FeatureGroup.ETHERNET)

    try:
        service = get_session_vyos_service(request)
        version = service.get_version()

        # Parse version for comparison (e.g., "1.4" -> 1.4, "1.5" -> 1.5)
        try:
            version_float = float(version)
        except (ValueError, TypeError):
            # Default to 1.4 if version parsing fails
            version_float = 1.4

        # Base capabilities (available in all supported versions)
        capabilities = {
            "version": version,
            "version_number": version_float,

            # Feature availability flags
            "features": {
                # Basic interface operations (all versions)
                "basic": {
                    "address": True,
                    "description": True,
                    "mtu": True,
                    "disable": True,
                    "vrf": True,
                },

                # Ethernet-specific (all versions)
                "ethernet": {
                    "duplex": True,
                    "speed": True,
                    "mac": True,
                    "hw_id": True,
                },

                # Hardware offloading (all versions)
                "offload": {
                    "gro": True,
                    "gso": True,
                    "lro": True,
                    "rps": True,
                    "sg": True,
                    "tso": True,
                    "hw_tc_offload": True,
                    "rfs": True,
                },

                # Ring buffer (all versions)
                "ring_buffer": {
                    "rx": True,
                    "tx": True,
                },

                # TCP MSS (all versions)
                "tcp_mss": {
                    "ipv4_adjust": True,
                    "ipv6_adjust": True,
                    "clamp_to_pmtu_ipv4": True,
                    "clamp_to_pmtu_ipv6": True,
                },

                # ARP settings (all versions)
                "arp": {
                    "cache_timeout": True,
                    "disable_filter": True,
                    "enable_accept": True,
                    "enable_announce": True,
                    "enable_ignore": True,
                    "enable_proxy_arp": True,
                    "proxy_arp_pvlan": True,
                },

                # IP features (version-aware)
                "ip": {
                    "source_validation": True,
                    "directed_broadcast": version_float >= 1.5,  # 1.5+ only
                    "disable_forwarding": True,
                },

                # IPv6 (all versions)
                "ipv6": {
                    "autoconf": True,
                    "eui64": True,
                    "disable_forwarding": True,
                    "dup_addr_detect_transmits": True,
                    "accept_dad": True,
                    "no_default_link_local": True,
                    "base_reachable_time": True,
                    "source_validation": True,
                    "interface_identifier": version_float >= 1.5,
                },

                # Flow control & link detection (all versions)
                "flow_control": True,
                "link_detect": True,

                # DHCP (all versions)
                "dhcp": {
                    "client_id": True,
                    "host_name": True,
                    "vendor_class_id": True,
                    "no_default_route": True,
                    "default_route_distance": True,
                    "reject": True,
                    "user_class": True,
                    "mtu": True,
                },

                # DHCPv6 (all versions)
                "dhcpv6": {
                    "duid": True,
                    "rapid_commit": True,
                    "prefix_delegation": True,
                    "no_release": True,
                    "parameters_only": True,
                    "temporary": True,
                    "no_request_dns": version_float >= 1.5,
                    "no_request_domain_name": version_float >= 1.5,
                },

                # VLANs (all versions)
                "vlan": {
                    "vif": True,
                    "vif_s": True,
                    "vif_c": True,
                    "vif_address": True,
                    "vif_description": True,
                    "vif_mtu": True,
                    "vif_mac": True,
                    "vif_vrf": True,
                    "vif_disable": True,
                    "vif_disable_link_detect": True,
                    "vif_egress_qos": True,
                    "vif_ingress_qos": True,
                    "vif_redirect": True,
                    "vif_mirror": True,
                    "vif_dhcp_options": True,
                    "vif_dhcp_options_default_route_distance": True,
                    "vif_dhcp_options_mtu": True,
                    "vif_dhcp_options_no_default_route": True,
                    "vif_dhcp_options_reject": True,
                    "vif_dhcp_options_user_class": True,
                    "vif_dhcp_options_vendor_class_id": True,
                    "vif_dhcpv6_options": True,
                    "vif_dhcpv6_options_duid": True,
                    "vif_dhcpv6_options_no_release": True,
                    "vif_dhcpv6_options_parameters_only": True,
                    "vif_dhcpv6_options_rapid_commit": True,
                    "vif_dhcpv6_options_temporary": True,
                    "vif_dhcpv6_options_pd": True,
                    "vif_dhcpv6_options_no_request_dns": version_float >= 1.5,
                    "vif_dhcpv6_options_no_request_domain_name": version_float >= 1.5,
                    "vif_ip": True,
                    "vif_ip_adjust_mss": True,
                    "vif_ip_arp_cache_timeout": True,
                    "vif_ip_disable_arp_filter": True,
                    "vif_ip_disable_forwarding": True,
                    "vif_ip_enable_arp_accept": True,
                    "vif_ip_enable_arp_announce": True,
                    "vif_ip_enable_arp_ignore": True,
                    "vif_ip_enable_directed_broadcast": True,
                    "vif_ip_enable_proxy_arp": True,
                    "vif_ip_proxy_arp_pvlan": True,
                    "vif_ip_source_validation": True,
                    "vif_ipv6": True,
                    "vif_ipv6_address_autoconf": True,
                    "vif_ipv6_address_eui64": True,
                    "vif_ipv6_address_interface_identifier": version_float >= 1.5,
                    "vif_ipv6_address_no_default_link_local": True,
                    "vif_ipv6_accept_dad": True,
                    "vif_ipv6_adjust_mss": True,
                    "vif_ipv6_base_reachable_time": True,
                    "vif_ipv6_disable_forwarding": True,
                    "vif_ipv6_dup_addr_detect_transmits": True,
                    "vif_ipv6_source_validation": True,
                    "vif_s_protocol": True,
                },

                # Port mirroring (all versions)
                "port_mirror": {
                    "ingress": True,
                    "egress": True,
                },

                # 802.1X EAPoL (all versions)
                "eapol": {
                    "enabled": True,
                    "ca_cert_file": True,
                    "cert_file": True,
                    "key_file": True,
                    "passphrase": True,
                },

                # EVPN (all versions)
                "evpn": {
                    "uplink_tracking": True,
                },

                # Redirect (all versions)
                "redirect": True,

                # Interrupt Coalescing (1.5+ only)
                "interrupt_coalescing": {
                    "supported": version_float >= 1.5,
                },

                # Switchdev (1.5+ only)
                "switchdev": {
                    "supported": version_float >= 1.5,
                },
            },

            # Supported operations by category
            "operations": {
                "basic": [
                    "set_description",
                    "delete_description",
                    "set_address",
                    "delete_address",
                    "set_mtu",
                    "delete_mtu",
                    "set_vrf",
                    "delete_vrf",
                    "disable",
                    "enable",
                    "delete_interface",
                ],
                "ethernet_specific": [
                    "set_duplex",
                    "delete_duplex",
                    "set_speed",
                    "delete_speed",
                    "set_mac",
                    "delete_mac",
                ],
                "offload": [
                    "set_offload_gro",
                    "delete_offload_gro",
                    "set_offload_gso",
                    "delete_offload_gso",
                    "set_offload_lro",
                    "delete_offload_lro",
                    "set_offload_rps",
                    "delete_offload_rps",
                    "set_offload_sg",
                    "delete_offload_sg",
                    "set_offload_tso",
                    "delete_offload_tso",
                    "set_offload_hw_tc_offload", "delete_offload_hw_tc_offload",
                    "set_offload_rfs", "delete_offload_rfs",
                ],
                "ring_buffer": [
                    "set_ring_buffer_rx",
                    "set_ring_buffer_tx",
                    "delete_ring_buffer",
                ],
                "tcp_mss": [
                    "set_ip_adjust_mss",
                    "set_ip_adjust_mss_clamp_to_pmtu",
                    "set_ipv6_adjust_mss",
                    "set_ipv6_adjust_mss_clamp_to_pmtu",
                ],
                "arp": [
                    "set_ip_arp_cache_timeout",
                    "set_ip_disable_arp_filter",
                    "set_ip_enable_arp_accept",
                    "set_ip_enable_arp_announce",
                    "set_ip_enable_arp_ignore",
                    "set_ip_enable_proxy_arp",
                    "set_ip_proxy_arp_pvlan",
                ],
                "ip": [
                    "set_ip_source_validation",
                    "delete_ip_source_validation",
                    "set_ip_disable_forwarding", "delete_ip_disable_forwarding",
                ] + (["set_ip_enable_directed_broadcast"] if version_float >= 1.5 else []),
                "ipv6": [
                    "set_ipv6_address_autoconf",
                    "set_ipv6_address_eui64",
                    "set_ipv6_disable_forwarding",
                    "set_ipv6_dup_addr_detect_transmits",
                    "set_ipv6_accept_dad",
                    "set_ipv6_address_no_default_link_local", "delete_ipv6_address_no_default_link_local",
                    "set_ipv6_base_reachable_time",
                    "set_ipv6_source_validation", "delete_ipv6_source_validation",
                ] + (["set_ipv6_address_interface_identifier"] if version_float >= 1.5 else []),
                "flow_link": [
                    "set_disable_flow_control",
                    "delete_disable_flow_control",
                    "set_disable_link_detect",
                    "delete_disable_link_detect",
                ],
                "dhcp": [
                    "set_dhcp_options_client_id",
                    "set_dhcp_options_host_name",
                    "set_dhcp_options_vendor_class_id",
                    "set_dhcp_options_no_default_route",
                    "set_dhcp_options_default_route_distance",
                    "set_dhcp_options_reject",
                    "set_dhcp_options_user_class",
                    "set_dhcp_options_mtu",
                    "delete_dhcp_options",
                ],
                "dhcpv6": [
                    "set_dhcpv6_options_duid",
                    "set_dhcpv6_options_rapid_commit",
                    "set_dhcpv6_options_pd",
                    "set_dhcpv6_options_no_release",
                    "set_dhcpv6_options_parameters_only",
                    "set_dhcpv6_options_temporary",
                    "set_dhcpv6_options_pd_length",
                    "set_dhcpv6_options_pd_interface",
                    "set_dhcpv6_options_pd_interface_address",
                    "set_dhcpv6_options_pd_interface_sla_id",
                    "delete_dhcpv6_options",
                ] + (["set_dhcpv6_options_no_request_dns", "set_dhcpv6_options_no_request_domain_name"] if version_float >= 1.5 else []),
                "vlan_vif": [
                    "set_vif",
                    "delete_vif",
                    "set_vif_address",
                    "delete_vif_address",
                    "set_vif_description",
                    "delete_vif_description",
                    "set_vif_mtu",
                    "delete_vif_mtu",
                    "set_vif_disable",
                    "delete_vif_disable",
                    "set_vif_disable_link_detect",
                    "delete_vif_disable_link_detect",
                    "set_vif_vrf",
                    "delete_vif_vrf",
                    "set_vif_mac",
                    "delete_vif_mac",
                    "set_vif_egress_qos", "delete_vif_egress_qos",
                    "set_vif_ingress_qos", "delete_vif_ingress_qos",
                    "set_vif_redirect", "delete_vif_redirect",
                    "set_vif_mirror_ingress", "set_vif_mirror_egress", "delete_vif_mirror",
                    "set_vif_dhcp_options_client_id",
                    "set_vif_dhcp_options_host_name",
                    "set_vif_dhcp_options_default_route_distance",
                    "set_vif_dhcp_options_mtu",
                    "set_vif_dhcp_options_no_default_route",
                    "set_vif_dhcp_options_reject",
                    "set_vif_dhcp_options_user_class",
                    "set_vif_dhcp_options_vendor_class_id",
                    "delete_vif_dhcp_options",
                    "set_vif_dhcpv6_options_duid",
                    "set_vif_dhcpv6_options_no_release",
                    "set_vif_dhcpv6_options_parameters_only",
                    "set_vif_dhcpv6_options_rapid_commit",
                    "set_vif_dhcpv6_options_temporary",
                    "set_vif_dhcpv6_options_pd",
                    "set_vif_dhcpv6_options_pd_length",
                    "set_vif_dhcpv6_options_pd_interface",
                    "set_vif_dhcpv6_options_pd_interface_address",
                    "set_vif_dhcpv6_options_pd_interface_sla_id",
                    "set_vif_dhcpv6_options_no_request_dns",
                    "set_vif_dhcpv6_options_no_request_domain_name",
                    "delete_vif_dhcpv6_options",
                    "set_vif_ip_adjust_mss", "set_vif_ip_adjust_mss_clamp_to_pmtu", "set_vif_ip_disable_forwarding",
                    "set_vif_ip_source_validation", "set_vif_ip_enable_proxy_arp",
                    "set_vif_ip_arp_cache_timeout",
                    "set_vif_ip_disable_arp_filter",
                    "set_vif_ip_enable_arp_accept",
                    "set_vif_ip_enable_arp_announce",
                    "set_vif_ip_enable_arp_ignore",
                    "set_vif_ip_enable_directed_broadcast",
                    "set_vif_ip_proxy_arp_pvlan",
                    "delete_vif_ip",
                    "set_vif_ipv6_address_autoconf",
                    "set_vif_ipv6_address_eui64",
                    "set_vif_ipv6_address_interface_identifier",
                    "set_vif_ipv6_address_no_default_link_local",
                    "set_vif_ipv6_disable_forwarding", "set_vif_ipv6_adjust_mss", "set_vif_ipv6_adjust_mss_clamp_to_pmtu",
                    "set_vif_ipv6_accept_dad", "set_vif_ipv6_dup_addr_detect_transmits",
                    "set_vif_ipv6_base_reachable_time",
                    "set_vif_ipv6_source_validation",
                ],
                "vlan_vif_s": [
                    "set_vif_s",
                    "delete_vif_s",
                    "set_vif_s_address",
                    "delete_vif_s_address",
                    "set_vif_s_description",
                    "delete_vif_s_description",
                    "set_vif_s_mtu",
                    "delete_vif_s_mtu",
                    "set_vif_s_disable",
                    "delete_vif_s_disable",
                    "set_vif_s_disable_link_detect",
                    "delete_vif_s_disable_link_detect",
                    "set_vif_s_vrf",
                    "delete_vif_s_vrf",
                    "set_vif_s_mac",
                    "delete_vif_s_mac",
                    "set_vif_s_egress_qos", "delete_vif_s_egress_qos",
                    "set_vif_s_ingress_qos", "delete_vif_s_ingress_qos",
                    "set_vif_s_redirect", "delete_vif_s_redirect",
                    "set_vif_s_mirror_ingress", "set_vif_s_mirror_egress", "delete_vif_s_mirror",
                    "set_vif_s_protocol", "delete_vif_s_protocol",
                    "set_vif_s_dhcp_options_client_id",
                    "set_vif_s_dhcp_options_host_name",
                    "set_vif_s_dhcp_options_default_route_distance",
                    "set_vif_s_dhcp_options_mtu",
                    "set_vif_s_dhcp_options_no_default_route",
                    "set_vif_s_dhcp_options_reject",
                    "set_vif_s_dhcp_options_user_class",
                    "set_vif_s_dhcp_options_vendor_class_id",
                    "delete_vif_s_dhcp_options",
                    "set_vif_s_dhcpv6_options_duid",
                    "set_vif_s_dhcpv6_options_no_release",
                    "set_vif_s_dhcpv6_options_parameters_only",
                    "set_vif_s_dhcpv6_options_rapid_commit",
                    "set_vif_s_dhcpv6_options_temporary",
                    "set_vif_s_dhcpv6_options_pd",
                    "set_vif_s_dhcpv6_options_pd_length",
                    "set_vif_s_dhcpv6_options_pd_interface",
                    "set_vif_s_dhcpv6_options_pd_interface_address",
                    "set_vif_s_dhcpv6_options_pd_interface_sla_id",
                    "set_vif_s_dhcpv6_options_no_request_dns",
                    "set_vif_s_dhcpv6_options_no_request_domain_name",
                    "delete_vif_s_dhcpv6_options",
                    "set_vif_s_ip_adjust_mss", "set_vif_s_ip_disable_forwarding",
                    "set_vif_s_ip_source_validation", "set_vif_s_ip_enable_proxy_arp",
                    "set_vif_s_ip_arp_cache_timeout",
                    "set_vif_s_ip_disable_arp_filter",
                    "set_vif_s_ip_enable_arp_accept",
                    "set_vif_s_ip_enable_arp_announce",
                    "set_vif_s_ip_enable_arp_ignore",
                    "set_vif_s_ip_enable_directed_broadcast",
                    "set_vif_s_ip_proxy_arp_pvlan",
                    "delete_vif_s_ip",
                    "set_vif_s_ipv6_address_autoconf",
                    "set_vif_s_ipv6_address_eui64",
                    "set_vif_s_ipv6_address_interface_identifier",
                    "set_vif_s_ipv6_address_no_default_link_local",
                    "set_vif_s_ipv6_disable_forwarding", "set_vif_s_ipv6_adjust_mss",
                    "set_vif_s_ipv6_accept_dad", "set_vif_s_ipv6_dup_addr_detect_transmits",
                    "set_vif_s_ipv6_base_reachable_time",
                    "set_vif_s_ipv6_source_validation",
                ],
                "vlan_vif_c": [
                    "set_vif_c",
                    "delete_vif_c",
                    "set_vif_c_address",
                    "delete_vif_c_address",
                    "set_vif_c_description",
                    "delete_vif_c_description",
                    "set_vif_c_mtu",
                    "delete_vif_c_mtu",
                    "set_vif_c_disable",
                    "delete_vif_c_disable",
                    "set_vif_c_disable_link_detect",
                    "delete_vif_c_disable_link_detect",
                    "set_vif_c_vrf",
                    "delete_vif_c_vrf",
                    "set_vif_c_mac",
                    "delete_vif_c_mac",
                    "set_vif_c_egress_qos", "delete_vif_c_egress_qos",
                    "set_vif_c_ingress_qos", "delete_vif_c_ingress_qos",
                    "set_vif_c_redirect", "delete_vif_c_redirect",
                    "set_vif_c_mirror_ingress", "set_vif_c_mirror_egress", "delete_vif_c_mirror",
                    "set_vif_c_dhcp_options_client_id",
                    "set_vif_c_dhcp_options_host_name",
                    "set_vif_c_dhcp_options_default_route_distance",
                    "set_vif_c_dhcp_options_mtu",
                    "set_vif_c_dhcp_options_no_default_route",
                    "set_vif_c_dhcp_options_reject",
                    "set_vif_c_dhcp_options_user_class",
                    "set_vif_c_dhcp_options_vendor_class_id",
                    "delete_vif_c_dhcp_options",
                    "set_vif_c_dhcpv6_options_duid",
                    "set_vif_c_dhcpv6_options_no_release",
                    "set_vif_c_dhcpv6_options_parameters_only",
                    "set_vif_c_dhcpv6_options_rapid_commit",
                    "set_vif_c_dhcpv6_options_temporary",
                    "set_vif_c_dhcpv6_options_pd",
                    "set_vif_c_dhcpv6_options_pd_length",
                    "set_vif_c_dhcpv6_options_pd_interface",
                    "set_vif_c_dhcpv6_options_pd_interface_address",
                    "set_vif_c_dhcpv6_options_pd_interface_sla_id",
                    "set_vif_c_dhcpv6_options_no_request_dns",
                    "set_vif_c_dhcpv6_options_no_request_domain_name",
                    "delete_vif_c_dhcpv6_options",
                    "set_vif_c_ip_adjust_mss", "set_vif_c_ip_disable_forwarding",
                    "set_vif_c_ip_source_validation", "set_vif_c_ip_enable_proxy_arp",
                    "set_vif_c_ip_arp_cache_timeout",
                    "set_vif_c_ip_disable_arp_filter",
                    "set_vif_c_ip_enable_arp_accept",
                    "set_vif_c_ip_enable_arp_announce",
                    "set_vif_c_ip_enable_arp_ignore",
                    "set_vif_c_ip_enable_directed_broadcast",
                    "set_vif_c_ip_proxy_arp_pvlan",
                    "delete_vif_c_ip",
                    "set_vif_c_ipv6_address_autoconf",
                    "set_vif_c_ipv6_address_eui64",
                    "set_vif_c_ipv6_address_interface_identifier",
                    "set_vif_c_ipv6_address_no_default_link_local",
                    "set_vif_c_ipv6_disable_forwarding", "set_vif_c_ipv6_adjust_mss",
                    "set_vif_c_ipv6_accept_dad", "set_vif_c_ipv6_dup_addr_detect_transmits",
                    "set_vif_c_ipv6_base_reachable_time",
                    "set_vif_c_ipv6_source_validation",
                ],
                "port_mirror": [
                    "set_mirror_ingress",
                    "set_mirror_egress",
                    "delete_mirror",
                ],
                "eapol": [
                    "set_eapol_ca_cert_file",
                    "set_eapol_cert_file",
                    "set_eapol_key_file",
                    "set_eapol_passphrase",
                    "delete_eapol",
                ],
                "evpn": [
                    "set_evpn_uplink",
                    "delete_evpn",
                ],
                "redirect": [
                    "set_redirect",
                    "delete_redirect",
                ],
                "switchdev": (["set_switchdev", "delete_switchdev"] if version_float >= 1.5 else []),
                "interrupt_coalescing": ([
                    "set_interrupt_coalescing_adaptive_rx", "delete_interrupt_coalescing_adaptive_rx",
                    "set_interrupt_coalescing_adaptive_tx", "delete_interrupt_coalescing_adaptive_tx",
                    "set_interrupt_coalescing_cqe_mode_rx", "delete_interrupt_coalescing_cqe_mode_rx",
                    "set_interrupt_coalescing_cqe_mode_tx", "delete_interrupt_coalescing_cqe_mode_tx",
                    "set_interrupt_coalescing_rx_usecs", "set_interrupt_coalescing_rx_frames",
                    "set_interrupt_coalescing_tx_usecs", "set_interrupt_coalescing_tx_frames",
                    "set_interrupt_coalescing_rx_usecs_irq", "set_interrupt_coalescing_rx_usecs_low", "set_interrupt_coalescing_rx_usecs_high",
                    "set_interrupt_coalescing_tx_usecs_irq", "set_interrupt_coalescing_tx_usecs_low", "set_interrupt_coalescing_tx_usecs_high",
                    "set_interrupt_coalescing_rx_frames_irq", "set_interrupt_coalescing_rx_frame_low", "set_interrupt_coalescing_rx_frame_high",
                    "set_interrupt_coalescing_tx_frames_irq", "set_interrupt_coalescing_tx_frame_low", "set_interrupt_coalescing_tx_frame_high",
                    "set_interrupt_coalescing_pkt_rate_low", "set_interrupt_coalescing_pkt_rate_high",
                    "set_interrupt_coalescing_sample_interval", "set_interrupt_coalescing_stats_block_usecs",
                    "set_interrupt_coalescing_tx_aggr_max_bytes", "set_interrupt_coalescing_tx_aggr_max_frames",
                    "set_interrupt_coalescing_tx_aggr_time_usecs",
                    "delete_interrupt_coalescing",
                ] if version_float >= 1.5 else []),
            },

            # Version-specific feature notes
            "version_info": {
                "current": version,
                "supported_versions": ["1.4", "1.5"],
                "differences": {
                    "1.4": {
                        "description": "Base VyOS 1.4 feature set",
                        "limitations": [
                            "Directed broadcast not available",
                            "Interrupt coalescing not available",
                            "Switchdev not available",
                            "DHCPv6 no-request-dns/no-request-domain-name not available",
                            "IPv6 interface-identifier not available",
                        ]
                    },
                    "1.5": {
                        "description": "VyOS 1.5 with enhanced features",
                        "new_features": [
                            "IP directed broadcast support",
                            "Interrupt coalescing support",
                            "Switchdev mode",
                            "DHCPv6 no-request-dns and no-request-domain-name",
                            "IPv6 interface-identifier",
                        ]
                    }
                }
            },

            # Total operation count
            "statistics": {
                "total_operations": sum(len(ops) for ops in capabilities.get("operations", {}).values()) if "operations" in locals() else 0,
                "version_specific_operations": 1 if version_float >= 1.5 else 0,
            }
        }

        # Calculate total operations
        total_ops = sum(len(ops) for ops in capabilities["operations"].values())
        capabilities["statistics"]["total_operations"] = total_ops

        # Add instance info
        if hasattr(request.state, "instance") and request.state.instance:
            capabilities["instance_name"] = request.state.instance.get("name")
            capabilities["instance_id"] = request.state.instance.get("id")

        return capabilities

    except HTTPException:
        raise
    except KeyError as e:
        raise HTTPException(status_code=404, detail=f"Device not found: {str(e)}")
    except Exception as e:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/config", response_model=EthernetInterfacesConfigResponse)
async def get_ethernet_config(http_request: Request) -> EthernetInterfacesConfigResponse:
    """
    Get all ethernet interface configurations from VyOS.

    Returns configuration details including addresses, description, speed, duplex, hw_id, etc.
    """
    # Check RBAC permission
    await require_read_permission(http_request, FeatureGroup.ETHERNET)

    try:
        # Get service and retrieve raw config from cache
        service = get_session_vyos_service(http_request)
        full_config = await run_in_threadpool(service.get_full_config)
        raw_config = full_config.get("interfaces", {}).get("ethernet", {})

        # Use mapper to parse config
        mapper = EthernetInterfaceMapper(service.get_version())
        parsed_data = mapper.parse_interfaces_of_type(raw_config)

        # Return as Pydantic model
        return EthernetInterfacesConfigResponse(**parsed_data)
    except HTTPException:
        raise
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/{interface}/transceiver", response_model=TransceiverStatus)
async def get_ethernet_transceiver(
    http_request: Request,
    interface: str = Path(..., pattern=r"^eth\d+$"),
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
        # pyvyos unwraps the reply's ``data`` into ``result``, a str for op commands.
        output = response.result if isinstance(response.result, str) else ""
        return parse_transceiver_output(interface, output)
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Unable to read transceiver diagnostics for %s", interface)
        raise HTTPException(status_code=500, detail="Unable to read transceiver diagnostics") from e


# ============================================================================
# Ethernet Interface Batch Endpoint
# ============================================================================


@router.post("/batch")
async def configure_interface_batch(http_request: Request, request: InterfaceBatchRequest) -> VyOSResponse:
    """
    Configure ethernet interface using batch operations.

    This is the main endpoint for configuring ethernet interfaces. All operations
    are version-aware and sent to VyOS in a single batch for efficiency.

    **Supported Operations:**

    | Operation | Value Required | Description |
    |-----------|----------------|-------------|
    | `set_description` | Yes | Set interface description |
    | `delete_description` | No | Remove interface description |
    | `set_address` | Yes | Add IP address (CIDR notation) |
    | `delete_address` | Yes | Remove IP address |
    | `set_mtu` | Yes | Set MTU value |
    | `delete_mtu` | No | Remove MTU (reset to default) |
    | `set_duplex` | Yes | Set duplex mode (auto/half/full) |
    | `delete_duplex` | No | Remove duplex (reset to default) |
    | `set_speed` | Yes | Set speed (auto/10/100/1000/etc) |
    | `delete_speed` | No | Remove speed (reset to default) |
    | `set_vrf` | Yes | Assign interface to VRF |
    | `delete_vrf` | Yes | Remove interface from VRF |
    | `disable` | No | Administratively disable interface |
    | `enable` | No | Enable interface (remove disable flag) |
    | `delete_interface` | No | Delete entire interface configuration |
    | `set_mac` | Yes | Set MAC address |
    | `delete_mac` | No | Reset MAC address to default |
    | `set_offload_gro` | No | Enable Generic Receive Offload |
    | `delete_offload_gro` | No | Delete Generic Receive Offload |
    | `set_offload_gso` | No | Enable Generic Segmentation Offload |
    | `delete_offload_gso` | No | Delete Generic Segmentation Offload |
    | `set_offload_lro` | No | Enable Large Receive Offload |
    | `delete_offload_lro` | No | Delete Large Receive Offload |
    | `set_offload_rps` | No | Enable Receive Packet Steering |
    | `delete_offload_rps` | No | Delete Receive Packet Steering |
    | `set_offload_sg` | No | Enable Scatter-Gather |
    | `delete_offload_sg` | No | Delete Scatter-Gather |
    | `set_offload_tso` | No | Enable TCP Segmentation Offload |
    | `delete_offload_tso` | No | Delete TCP Segmentation Offload |
    | `set_ring_buffer_rx` | Yes | Set RX ring buffer size |
    | `set_ring_buffer_tx` | Yes | Set TX ring buffer size |
    | `delete_ring_buffer` | No | Delete ring buffer settings |
    | `set_ip_adjust_mss` | Yes | Set IPv4 TCP MSS |
    | `set_ip_adjust_mss_clamp_to_pmtu` | No | Enable IPv4 MSS clamping to PMTU |
    | `set_ipv6_adjust_mss` | Yes | Set IPv6 TCP MSS |
    | `set_ipv6_adjust_mss_clamp_to_pmtu` | No | Enable IPv6 MSS clamping to PMTU |
    | `set_ip_arp_cache_timeout` | Yes | Set ARP cache timeout |
    | `set_ip_disable_arp_filter` | No | Disable ARP filter |
    | `set_ip_enable_arp_accept` | No | Enable ARP accept |
    | `set_ip_enable_arp_announce` | No | Enable ARP announce |
    | `set_ip_enable_arp_ignore` | No | Enable ARP ignore |
    | `set_ip_enable_proxy_arp` | No | Enable proxy ARP |
    | `set_ip_proxy_arp_pvlan` | No | Enable private VLAN proxy ARP |
    | `set_ip_source_validation` | Yes | Set source validation (strict/loose/disable) |
    | `delete_ip_source_validation` | No | Delete source validation |
    | `set_ip_enable_directed_broadcast` | No | Enable directed broadcast (1.5+ only) |
    | `set_ipv6_address_autoconf` | No | Enable IPv6 SLAAC autoconfiguration |
    | `set_ipv6_address_eui64` | Yes | Set IPv6 EUI-64 address |
    | `set_ipv6_disable_forwarding` | No | Disable IPv6 forwarding |
    | `set_ipv6_dup_addr_detect_transmits` | Yes | Set IPv6 DAD transmits |
    | `set_disable_flow_control` | No | Disable flow control |
    | `delete_disable_flow_control` | No | Enable flow control |
    | `set_disable_link_detect` | No | Disable link detection |
    | `delete_disable_link_detect` | No | Enable link detection |
    | `set_dhcp_options_client_id` | Yes | Set DHCP client ID |
    | `set_dhcp_options_host_name` | Yes | Set DHCP hostname |
    | `set_dhcp_options_vendor_class_id` | Yes | Set DHCP vendor class ID |
    | `set_dhcp_options_no_default_route` | No | Reject DHCP default route |
    | `set_dhcp_options_default_route_distance` | Yes | Set DHCP default route distance |
    | `set_dhcpv6_options_duid` | Yes | Set DHCPv6 DUID |
    | `set_dhcpv6_options_rapid_commit` | No | Enable DHCPv6 rapid commit |
    | `set_dhcpv6_options_pd` | Yes (pd_id,prefix) | Set DHCPv6 prefix delegation |
    | `set_vif` | Yes | Configure 802.1q VLAN |
    | `delete_vif` | Yes (vlan_id) | Remove 802.1q VLAN |
    | `set_vif_s` | Yes | Configure QinQ service VLAN |
    | `set_vif_c` | Yes (s_vlan,c_vlan) | Configure QinQ customer VLAN |
    | `set_mirror_ingress` | Yes | Configure ingress port mirroring |
    | `set_mirror_egress` | Yes | Configure egress port mirroring |
    | `delete_mirror` | No | Delete port mirroring |
    | `set_eapol_ca_cert_file` | Yes | Set EAPoL CA certificate |
    | `set_eapol_cert_file` | Yes | Set EAPoL client certificate |
    | `set_eapol_key_file` | Yes | Set EAPoL private key |
    | `set_evpn_uplink` | No | Enable EVPN uplink tracking |
    | `delete_evpn` | No | Delete EVPN configuration |

    **VLAN Sub-interface Operations (VIF - 802.1q):**

    | Operation | Value Required | Description |
    |-----------|----------------|-------------|
    | `set_vif_address` | Yes (vlan_id,address) | Set VIF address |
    | `delete_vif_address` | Yes (vlan_id,address) | Delete VIF address |
    | `set_vif_description` | Yes (vlan_id,description) | Set VIF description |
    | `delete_vif_description` | Yes (vlan_id) | Delete VIF description |
    | `set_vif_mtu` | Yes (vlan_id,mtu) | Set VIF MTU |
    | `delete_vif_mtu` | Yes (vlan_id) | Delete VIF MTU |
    | `set_vif_disable` | Yes (vlan_id) | Disable VIF |
    | `delete_vif_disable` | Yes (vlan_id) | Enable VIF |
    | `set_vif_vrf` | Yes (vlan_id,vrf) | Set VIF VRF |
    | `delete_vif_vrf` | Yes (vlan_id,vrf) | Delete VIF VRF |
    | `set_vif_mac` | Yes (vlan_id,mac) | Set VIF MAC |
    | `delete_vif_mac` | Yes (vlan_id) | Delete VIF MAC |
    | `set_vif_dhcp_options_client_id` | Yes (vlan_id,client_id) | Set VIF DHCP client ID |
    | `set_vif_dhcp_options_host_name` | Yes (vlan_id,hostname) | Set VIF DHCP hostname |
    | `set_vif_ipv6_address_autoconf` | Yes (vlan_id) | Enable VIF IPv6 autoconf |
    | `set_vif_ipv6_address_eui64` | Yes (vlan_id,prefix) | Set VIF IPv6 EUI-64 |
    | `set_vif_ip_adjust_mss` | Yes (vlan_id,mss) | Set VIF IPv4 TCP MSS |
    | `set_vif_ip_adjust_mss_clamp_to_pmtu` | Yes (vlan_id) | Enable VIF IPv4 MSS clamping to PMTU |
    | `set_vif_ipv6_adjust_mss` | Yes (vlan_id,mss) | Set VIF IPv6 TCP MSS |
    | `set_vif_ipv6_adjust_mss_clamp_to_pmtu` | Yes (vlan_id) | Enable VIF IPv6 MSS clamping to PMTU |

    **VLAN Sub-interface Operations (VIF-S - QinQ Service):**

    | Operation | Value Required | Description |
    |-----------|----------------|-------------|
    | `set_vif_s_address` | Yes (vlan_id,address) | Set VIF-S address |
    | `delete_vif_s_address` | Yes (vlan_id,address) | Delete VIF-S address |
    | `set_vif_s_description` | Yes (vlan_id,description) | Set VIF-S description |
    | `delete_vif_s_description` | Yes (vlan_id) | Delete VIF-S description |
    | `set_vif_s_mtu` | Yes (vlan_id,mtu) | Set VIF-S MTU |
    | `delete_vif_s_mtu` | Yes (vlan_id) | Delete VIF-S MTU |
    | `set_vif_s_disable` | Yes (vlan_id) | Disable VIF-S |
    | `delete_vif_s_disable` | Yes (vlan_id) | Enable VIF-S |
    | `set_vif_s_vrf` | Yes (vlan_id,vrf) | Set VIF-S VRF |
    | `delete_vif_s_vrf` | Yes (vlan_id,vrf) | Delete VIF-S VRF |
    | `set_vif_s_mac` | Yes (vlan_id,mac) | Set VIF-S MAC |
    | `delete_vif_s_mac` | Yes (vlan_id) | Delete VIF-S MAC |
    | `set_vif_s_dhcp_options_client_id` | Yes (vlan_id,client_id) | Set VIF-S DHCP client ID |
    | `set_vif_s_dhcp_options_host_name` | Yes (vlan_id,hostname) | Set VIF-S DHCP hostname |
    | `set_vif_s_ipv6_address_autoconf` | Yes (vlan_id) | Enable VIF-S IPv6 autoconf |
    | `set_vif_s_ipv6_address_eui64` | Yes (vlan_id,prefix) | Set VIF-S IPv6 EUI-64 |

    **VLAN Sub-interface Operations (VIF-C - QinQ Customer):**

    | Operation | Value Required | Description |
    |-----------|----------------|-------------|
    | `set_vif_c_address` | Yes (s_vlan,c_vlan,address) | Set VIF-C address |
    | `delete_vif_c_address` | Yes (s_vlan,c_vlan,address) | Delete VIF-C address |
    | `set_vif_c_description` | Yes (s_vlan,c_vlan,description) | Set VIF-C description |
    | `delete_vif_c_description` | Yes (s_vlan,c_vlan) | Delete VIF-C description |
    | `set_vif_c_mtu` | Yes (s_vlan,c_vlan,mtu) | Set VIF-C MTU |
    | `delete_vif_c_mtu` | Yes (s_vlan,c_vlan) | Delete VIF-C MTU |
    | `set_vif_c_disable` | Yes (s_vlan,c_vlan) | Disable VIF-C |
    | `delete_vif_c_disable` | Yes (s_vlan,c_vlan) | Enable VIF-C |
    | `set_vif_c_vrf` | Yes (s_vlan,c_vlan,vrf) | Set VIF-C VRF |
    | `delete_vif_c_vrf` | Yes (s_vlan,c_vlan,vrf) | Delete VIF-C VRF |
    | `set_vif_c_mac` | Yes (s_vlan,c_vlan,mac) | Set VIF-C MAC |
    | `delete_vif_c_mac` | Yes (s_vlan,c_vlan) | Delete VIF-C MAC |
    | `set_vif_c_dhcp_options_client_id` | Yes (s_vlan,c_vlan,client_id) | Set VIF-C DHCP client ID |
    | `set_vif_c_dhcp_options_host_name` | Yes (s_vlan,c_vlan,hostname) | Set VIF-C DHCP hostname |
    | `set_vif_c_ipv6_address_autoconf` | Yes (s_vlan,c_vlan) | Enable VIF-C IPv6 autoconf |
    | `set_vif_c_ipv6_address_eui64` | Yes (s_vlan,c_vlan,prefix) | Set VIF-C IPv6 EUI-64 |

    **Example Request:**
    ```json
    {
        "interface": "eth0",
        "operations": [
            {"op": "set_description", "value": "WAN Interface"},
            {"op": "set_address", "value": "10.0.0.1/24"},
            {"op": "set_address", "value": "2001:db8::1/64"},
            {"op": "delete_address", "value": "192.168.1.1/24"},
            {"op": "set_mtu", "value": "9000"},
            {"op": "set_duplex", "value": "full"},
            {"op": "set_speed", "value": "1000"},
            {"op": "set_vrf", "value": "MGMT"},
            {"op": "enable"}
        ]
    }
    ```

    **Example with Delete Operations:**
    ```json
    {
        "interface": "eth1",
        "operations": [
            {"op": "delete_description"},
            {"op": "delete_mtu"},
            {"op": "delete_duplex"},
            {"op": "delete_speed"}
        ]
    }
    ```
    """
    # Check RBAC permission
    await require_write_permission(http_request, FeatureGroup.ETHERNET)

    try:
        service = get_session_vyos_service(http_request)
        batch = service.create_ethernet_batch()

        # Process each operation
        for operation in request.operations:
            op_type = operation.get("op")
            value = operation.get("value")

            if not op_type:
                raise HTTPException(
                    status_code=400,
                    detail=f"Invalid operation: {operation}. Must have 'op' key"
                )

            # Map operation to batch method
            if op_type == "set_description":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interface_description(request.interface, value)
            elif op_type == "delete_description":
                # Delete description - no value needed
                batch.delete_interface_description(request.interface)
            elif op_type == "set_address":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interface_address(request.interface, value)
            elif op_type == "delete_address":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.delete_interface_address(request.interface, value)
            elif op_type == "set_mtu":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interface_mtu(request.interface, value)
            elif op_type == "delete_mtu":
                # Delete MTU - no value needed
                batch.delete_interface_mtu(request.interface)
            elif op_type == "set_duplex":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interface_duplex(request.interface, value)
            elif op_type == "delete_duplex":
                # Delete duplex - no value needed
                batch.delete_interface_duplex(request.interface)
            elif op_type == "set_speed":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interface_speed(request.interface, value)
            elif op_type == "delete_speed":
                # Delete speed - no value needed
                batch.delete_interface_speed(request.interface)
            elif op_type == "set_vrf":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interface_vrf(request.interface, value)
            elif op_type == "delete_vrf":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.delete_interface_vrf(request.interface, value)
            elif op_type == "disable":
                # Disable interface - no value needed
                batch.set_interface_disable(request.interface)
            elif op_type == "enable":
                # Enable interface - no value needed
                batch.delete_interface_disable(request.interface)
            elif op_type == "delete_interface":
                # Delete entire interface - no value needed
                batch.delete_interface(request.interface)
            # MAC Address
            elif op_type == "set_mac":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interface_mac(request.interface, value)
            elif op_type == "delete_mac":
                batch.delete_interface_mac(request.interface)
            # Hardware Offloading
            elif op_type == "set_offload_gro":
                batch.set_offload_gro(request.interface)
            elif op_type == "delete_offload_gro":
                batch.delete_offload_gro(request.interface)
            elif op_type == "set_offload_gso":
                batch.set_offload_gso(request.interface)
            elif op_type == "delete_offload_gso":
                batch.delete_offload_gso(request.interface)
            elif op_type == "set_offload_lro":
                batch.set_offload_lro(request.interface)
            elif op_type == "delete_offload_lro":
                batch.delete_offload_lro(request.interface)
            elif op_type == "set_offload_rps":
                batch.set_offload_rps(request.interface)
            elif op_type == "delete_offload_rps":
                batch.delete_offload_rps(request.interface)
            elif op_type == "set_offload_sg":
                batch.set_offload_sg(request.interface)
            elif op_type == "delete_offload_sg":
                batch.delete_offload_sg(request.interface)
            elif op_type == "set_offload_tso":
                batch.set_offload_tso(request.interface)
            elif op_type == "delete_offload_tso":
                batch.delete_offload_tso(request.interface)
            # Ring Buffer
            elif op_type == "set_ring_buffer_rx":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_ring_buffer_rx(request.interface, value)
            elif op_type == "set_ring_buffer_tx":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_ring_buffer_tx(request.interface, value)
            elif op_type == "delete_ring_buffer":
                batch.delete_ring_buffer(request.interface)
            # TCP MSS
            elif op_type == "set_ip_adjust_mss":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_ip_adjust_mss(request.interface, value)
            elif op_type == "set_ip_adjust_mss_clamp_to_pmtu":
                batch.set_ip_adjust_mss_clamp_to_pmtu(request.interface)
            elif op_type == "set_ipv6_adjust_mss":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_ipv6_adjust_mss(request.interface, value)
            elif op_type == "set_ipv6_adjust_mss_clamp_to_pmtu":
                batch.set_ipv6_adjust_mss_clamp_to_pmtu(request.interface)
            # ARP Settings
            elif op_type == "set_ip_arp_cache_timeout":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_ip_arp_cache_timeout(request.interface, value)
            elif op_type == "set_ip_disable_arp_filter":
                batch.set_ip_disable_arp_filter(request.interface)
            elif op_type == "set_ip_enable_arp_accept":
                batch.set_ip_enable_arp_accept(request.interface)
            elif op_type == "set_ip_enable_arp_announce":
                batch.set_ip_enable_arp_announce(request.interface)
            elif op_type == "set_ip_enable_arp_ignore":
                batch.set_ip_enable_arp_ignore(request.interface)
            elif op_type == "set_ip_enable_proxy_arp":
                batch.set_ip_enable_proxy_arp(request.interface)
            elif op_type == "set_ip_proxy_arp_pvlan":
                batch.set_ip_proxy_arp_pvlan(request.interface)
            # Source Validation
            elif op_type == "set_ip_source_validation":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_ip_source_validation(request.interface, value)
            elif op_type == "delete_ip_source_validation":
                batch.delete_ip_source_validation(request.interface)
            # Directed Broadcast (1.5+)
            elif op_type == "set_ip_enable_directed_broadcast":
                batch.set_ip_enable_directed_broadcast(request.interface)
            # IPv6 Settings
            elif op_type == "set_ipv6_address_autoconf":
                batch.set_ipv6_address_autoconf(request.interface)
            elif op_type == "set_ipv6_address_eui64":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_ipv6_address_eui64(request.interface, value)
            elif op_type == "set_ipv6_disable_forwarding":
                batch.set_ipv6_disable_forwarding(request.interface)
            elif op_type == "set_ipv6_dup_addr_detect_transmits":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_ipv6_dup_addr_detect_transmits(request.interface, value)
            # Flow Control
            elif op_type == "set_disable_flow_control":
                batch.set_disable_flow_control(request.interface)
            elif op_type == "delete_disable_flow_control":
                batch.delete_disable_flow_control(request.interface)
            # Link Detection
            elif op_type == "set_disable_link_detect":
                batch.set_disable_link_detect(request.interface)
            elif op_type == "delete_disable_link_detect":
                batch.delete_disable_link_detect(request.interface)
            # DHCP Options
            elif op_type == "set_dhcp_options_client_id":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_dhcp_options_client_id(request.interface, value)
            elif op_type == "set_dhcp_options_host_name":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_dhcp_options_host_name(request.interface, value)
            elif op_type == "set_dhcp_options_vendor_class_id":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_dhcp_options_vendor_class_id(request.interface, value)
            elif op_type == "set_dhcp_options_no_default_route":
                batch.set_dhcp_options_no_default_route(request.interface)
            elif op_type == "set_dhcp_options_default_route_distance":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_dhcp_options_default_route_distance(request.interface, value)
            # DHCPv6 Options
            elif op_type == "set_dhcpv6_options_duid":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_dhcpv6_options_duid(request.interface, value)
            elif op_type == "set_dhcpv6_options_rapid_commit":
                batch.set_dhcpv6_options_rapid_commit(request.interface)
            elif op_type == "set_dhcpv6_options_pd":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (pd_id,prefix)")
                # Parse value as "pd_id,prefix"
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'pd_id,prefix'")
                batch.set_dhcpv6_options_pd(request.interface, parts[0], parts[1])
            # VLANs
            elif op_type == "set_vif":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_vif(request.interface, value)
            elif op_type == "delete_vif":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.delete_vif(request.interface, value)
            elif op_type == "set_vif_s":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_vif_s(request.interface, value)
            elif op_type == "delete_vif_s":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.delete_vif_s(request.interface, value)
            elif op_type == "set_vif_c":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                # Parse value as "s_vlan,c_vlan"
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.set_vif_c(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_c":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.delete_vif_c(request.interface, parts[0], parts[1])
            # Port Mirroring
            elif op_type == "set_mirror_ingress":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_mirror_ingress(request.interface, value)
            elif op_type == "set_mirror_egress":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_mirror_egress(request.interface, value)
            elif op_type == "delete_mirror":
                batch.delete_mirror(request.interface)
            # EAPoL (802.1X)
            elif op_type == "set_eapol_ca_cert_file":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_eapol_ca_cert_file(request.interface, value)
            elif op_type == "set_eapol_cert_file":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_eapol_cert_file(request.interface, value)
            elif op_type == "set_eapol_key_file":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_eapol_key_file(request.interface, value)
            # EVPN
            elif op_type == "set_evpn_uplink":
                batch.set_evpn_uplink(request.interface)
            elif op_type == "delete_evpn":
                batch.delete_evpn(request.interface)
            # DHCP Options (additional)
            elif op_type == "set_dhcp_options_reject":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_dhcp_options_reject(request.interface, value)
            elif op_type == "set_dhcp_options_user_class":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_dhcp_options_user_class(request.interface, value)
            elif op_type == "set_dhcp_options_mtu":
                batch.set_dhcp_options_mtu(request.interface)
            elif op_type == "delete_dhcp_options":
                batch.delete_dhcp_options(request.interface)
            # DHCPv6 Options (additional)
            elif op_type == "set_dhcpv6_options_no_release":
                batch.set_dhcpv6_options_no_release(request.interface)
            elif op_type == "set_dhcpv6_options_parameters_only":
                batch.set_dhcpv6_options_parameters_only(request.interface)
            elif op_type == "set_dhcpv6_options_temporary":
                batch.set_dhcpv6_options_temporary(request.interface)
            elif op_type == "set_dhcpv6_options_pd_length":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (pd_id,length)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'pd_id,length'")
                batch.set_dhcpv6_options_pd_length(request.interface, parts[0], parts[1])
            elif op_type == "set_dhcpv6_options_pd_interface":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (pd_id,interface)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'pd_id,interface'")
                batch.set_dhcpv6_options_pd_interface(request.interface, parts[0], parts[1])
            elif op_type == "set_dhcpv6_options_pd_interface_address":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (pd_id,interface,address)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'pd_id,interface,address'")
                batch.set_dhcpv6_options_pd_interface_address(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "set_dhcpv6_options_pd_interface_sla_id":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (pd_id,interface,sla_id)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'pd_id,interface,sla_id'")
                batch.set_dhcpv6_options_pd_interface_sla_id(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "delete_dhcpv6_options":
                batch.delete_dhcpv6_options(request.interface)
            elif op_type == "set_dhcpv6_options_no_request_dns":
                batch.set_dhcpv6_options_no_request_dns(request.interface)
            elif op_type == "set_dhcpv6_options_no_request_domain_name":
                batch.set_dhcpv6_options_no_request_domain_name(request.interface)
            # IP (additional)
            elif op_type == "set_ip_disable_forwarding":
                batch.set_ip_disable_forwarding(request.interface)
            elif op_type == "delete_ip_disable_forwarding":
                batch.delete_ip_disable_forwarding(request.interface)
            # IPv6 (additional)
            elif op_type == "set_ipv6_accept_dad":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_ipv6_accept_dad(request.interface, value)
            elif op_type == "set_ipv6_address_no_default_link_local":
                batch.set_ipv6_address_no_default_link_local(request.interface)
            elif op_type == "delete_ipv6_address_no_default_link_local":
                batch.delete_ipv6_address_no_default_link_local(request.interface)
            elif op_type == "set_ipv6_base_reachable_time":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_ipv6_base_reachable_time(request.interface, value)
            elif op_type == "set_ipv6_source_validation":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_ipv6_source_validation(request.interface, value)
            elif op_type == "delete_ipv6_source_validation":
                batch.delete_ipv6_source_validation(request.interface)
            elif op_type == "set_ipv6_address_interface_identifier":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_ipv6_address_interface_identifier(request.interface, value)
            # Offload (additional)
            elif op_type == "set_offload_hw_tc_offload":
                batch.set_offload_hw_tc_offload(request.interface)
            elif op_type == "delete_offload_hw_tc_offload":
                batch.delete_offload_hw_tc_offload(request.interface)
            elif op_type == "set_offload_rfs":
                batch.set_offload_rfs(request.interface)
            elif op_type == "delete_offload_rfs":
                batch.delete_offload_rfs(request.interface)
            # Redirect
            elif op_type == "set_redirect":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_redirect(request.interface, value)
            elif op_type == "delete_redirect":
                batch.delete_redirect(request.interface)
            # EAPoL (additional)
            elif op_type == "set_eapol_passphrase":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_eapol_passphrase(request.interface, value)
            elif op_type == "delete_eapol":
                batch.delete_eapol(request.interface)
            # Switchdev (1.5+)
            elif op_type == "set_switchdev":
                batch.set_switchdev(request.interface)
            elif op_type == "delete_switchdev":
                batch.delete_switchdev(request.interface)
            # Interrupt Coalescing (1.5+)
            elif op_type == "set_interrupt_coalescing_adaptive_rx":
                batch.set_interrupt_coalescing_adaptive_rx(request.interface)
            elif op_type == "delete_interrupt_coalescing_adaptive_rx":
                batch.delete_interrupt_coalescing_adaptive_rx(request.interface)
            elif op_type == "set_interrupt_coalescing_adaptive_tx":
                batch.set_interrupt_coalescing_adaptive_tx(request.interface)
            elif op_type == "delete_interrupt_coalescing_adaptive_tx":
                batch.delete_interrupt_coalescing_adaptive_tx(request.interface)
            elif op_type == "set_interrupt_coalescing_cqe_mode_rx":
                batch.set_interrupt_coalescing_cqe_mode_rx(request.interface)
            elif op_type == "delete_interrupt_coalescing_cqe_mode_rx":
                batch.delete_interrupt_coalescing_cqe_mode_rx(request.interface)
            elif op_type == "set_interrupt_coalescing_cqe_mode_tx":
                batch.set_interrupt_coalescing_cqe_mode_tx(request.interface)
            elif op_type == "delete_interrupt_coalescing_cqe_mode_tx":
                batch.delete_interrupt_coalescing_cqe_mode_tx(request.interface)
            elif op_type == "set_interrupt_coalescing_rx_usecs":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interrupt_coalescing_rx_usecs(request.interface, value)
            elif op_type == "set_interrupt_coalescing_rx_frames":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interrupt_coalescing_rx_frames(request.interface, value)
            elif op_type == "set_interrupt_coalescing_tx_usecs":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interrupt_coalescing_tx_usecs(request.interface, value)
            elif op_type == "set_interrupt_coalescing_tx_frames":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interrupt_coalescing_tx_frames(request.interface, value)
            elif op_type == "set_interrupt_coalescing_rx_usecs_irq":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interrupt_coalescing_rx_usecs_irq(request.interface, value)
            elif op_type == "set_interrupt_coalescing_rx_usecs_low":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interrupt_coalescing_rx_usecs_low(request.interface, value)
            elif op_type == "set_interrupt_coalescing_rx_usecs_high":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interrupt_coalescing_rx_usecs_high(request.interface, value)
            elif op_type == "set_interrupt_coalescing_tx_usecs_irq":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interrupt_coalescing_tx_usecs_irq(request.interface, value)
            elif op_type == "set_interrupt_coalescing_tx_usecs_low":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interrupt_coalescing_tx_usecs_low(request.interface, value)
            elif op_type == "set_interrupt_coalescing_tx_usecs_high":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interrupt_coalescing_tx_usecs_high(request.interface, value)
            elif op_type == "set_interrupt_coalescing_rx_frames_irq":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interrupt_coalescing_rx_frames_irq(request.interface, value)
            elif op_type == "set_interrupt_coalescing_rx_frame_low":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interrupt_coalescing_rx_frame_low(request.interface, value)
            elif op_type == "set_interrupt_coalescing_rx_frame_high":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interrupt_coalescing_rx_frame_high(request.interface, value)
            elif op_type == "set_interrupt_coalescing_tx_frames_irq":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interrupt_coalescing_tx_frames_irq(request.interface, value)
            elif op_type == "set_interrupt_coalescing_tx_frame_low":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interrupt_coalescing_tx_frame_low(request.interface, value)
            elif op_type == "set_interrupt_coalescing_tx_frame_high":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interrupt_coalescing_tx_frame_high(request.interface, value)
            elif op_type == "set_interrupt_coalescing_pkt_rate_low":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interrupt_coalescing_pkt_rate_low(request.interface, value)
            elif op_type == "set_interrupt_coalescing_pkt_rate_high":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interrupt_coalescing_pkt_rate_high(request.interface, value)
            elif op_type == "set_interrupt_coalescing_sample_interval":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interrupt_coalescing_sample_interval(request.interface, value)
            elif op_type == "set_interrupt_coalescing_stats_block_usecs":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interrupt_coalescing_stats_block_usecs(request.interface, value)
            elif op_type == "set_interrupt_coalescing_tx_aggr_max_bytes":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interrupt_coalescing_tx_aggr_max_bytes(request.interface, value)
            elif op_type == "set_interrupt_coalescing_tx_aggr_max_frames":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interrupt_coalescing_tx_aggr_max_frames(request.interface, value)
            elif op_type == "set_interrupt_coalescing_tx_aggr_time_usecs":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value")
                batch.set_interrupt_coalescing_tx_aggr_time_usecs(request.interface, value)
            elif op_type == "delete_interrupt_coalescing":
                batch.delete_interrupt_coalescing(request.interface)
            # VIF (802.1q VLAN) Sub-interface Operations
            elif op_type == "set_vif_address":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,address)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,address'")
                batch.set_vif_address(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_address":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,address)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,address'")
                batch.delete_vif_address(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_description":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,description)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,description'")
                batch.set_vif_description(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_description":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_description(request.interface, value)
            elif op_type == "set_vif_mtu":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,mtu)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,mtu'")
                batch.set_vif_mtu(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_mtu":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_mtu(request.interface, value)
            elif op_type == "set_vif_disable":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_disable(request.interface, value)
            elif op_type == "delete_vif_disable":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_disable(request.interface, value)
            elif op_type == "set_vif_vrf":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,vrf)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,vrf'")
                batch.set_vif_vrf(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_vrf":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,vrf)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,vrf'")
                batch.delete_vif_vrf(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_mac":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,mac)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,mac'")
                batch.set_vif_mac(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_mac":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_mac(request.interface, value)
            elif op_type == "set_vif_dhcp_options_client_id":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,client_id)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,client_id'")
                batch.set_vif_dhcp_options_client_id(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_dhcp_options_host_name":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,hostname)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,hostname'")
                batch.set_vif_dhcp_options_host_name(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_ipv6_address_autoconf":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_ipv6_address_autoconf(request.interface, value)
            elif op_type == "set_vif_ipv6_address_eui64":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,prefix)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,prefix'")
                batch.set_vif_ipv6_address_eui64(request.interface, parts[0], parts[1])
            # VIF DHCP Options (extended)
            elif op_type == "set_vif_dhcp_options_default_route_distance":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,distance)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,distance'")
                batch.set_vif_dhcp_options_default_route_distance(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_dhcp_options_mtu":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_dhcp_options_mtu(request.interface, value)
            elif op_type == "set_vif_dhcp_options_no_default_route":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_dhcp_options_no_default_route(request.interface, value)
            elif op_type == "set_vif_dhcp_options_reject":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,address)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,address'")
                batch.set_vif_dhcp_options_reject(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_dhcp_options_user_class":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,user_class)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,user_class'")
                batch.set_vif_dhcp_options_user_class(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_dhcp_options_vendor_class_id":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,vendor_class_id)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,vendor_class_id'")
                batch.set_vif_dhcp_options_vendor_class_id(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_dhcp_options":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_dhcp_options(request.interface, value)
            # VIF DHCPv6 Options
            elif op_type == "set_vif_dhcpv6_options_duid":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,duid)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,duid'")
                batch.set_vif_dhcpv6_options_duid(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_dhcpv6_options_no_release":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_dhcpv6_options_no_release(request.interface, value)
            elif op_type == "set_vif_dhcpv6_options_parameters_only":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_dhcpv6_options_parameters_only(request.interface, value)
            elif op_type == "set_vif_dhcpv6_options_rapid_commit":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_dhcpv6_options_rapid_commit(request.interface, value)
            elif op_type == "set_vif_dhcpv6_options_temporary":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_dhcpv6_options_temporary(request.interface, value)
            elif op_type == "set_vif_dhcpv6_options_pd":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,pd_id,prefix)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,pd_id,prefix'")
                batch.set_vif_dhcpv6_options_pd(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "set_vif_dhcpv6_options_pd_length":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,pd_id,length)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,pd_id,length'")
                batch.set_vif_dhcpv6_options_pd_length(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "set_vif_dhcpv6_options_pd_interface":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,pd_id,interface)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,pd_id,interface'")
                batch.set_vif_dhcpv6_options_pd_interface(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "set_vif_dhcpv6_options_pd_interface_address":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,pd_id,interface,address)")
                parts = value.split(",", 3)
                if len(parts) != 4:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,pd_id,interface,address'")
                batch.set_vif_dhcpv6_options_pd_interface_address(request.interface, parts[0], parts[1], parts[2], parts[3])
            elif op_type == "set_vif_dhcpv6_options_pd_interface_sla_id":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,pd_id,interface,sla_id)")
                parts = value.split(",", 3)
                if len(parts) != 4:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,pd_id,interface,sla_id'")
                batch.set_vif_dhcpv6_options_pd_interface_sla_id(request.interface, parts[0], parts[1], parts[2], parts[3])
            elif op_type == "set_vif_dhcpv6_options_no_request_dns":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_dhcpv6_options_no_request_dns(request.interface, value)
            elif op_type == "set_vif_dhcpv6_options_no_request_domain_name":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_dhcpv6_options_no_request_domain_name(request.interface, value)
            elif op_type == "delete_vif_dhcpv6_options":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_dhcpv6_options(request.interface, value)
            # VIF IP Options
            elif op_type == "set_vif_ip_adjust_mss":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,mss)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,mss'")
                batch.set_vif_ip_adjust_mss(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_ip_adjust_mss_clamp_to_pmtu":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_ip_adjust_mss_clamp_to_pmtu(request.interface, value)
            elif op_type == "set_vif_ip_arp_cache_timeout":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,timeout)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,timeout'")
                batch.set_vif_ip_arp_cache_timeout(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_ip_disable_arp_filter":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_ip_disable_arp_filter(request.interface, value)
            elif op_type == "set_vif_ip_disable_forwarding":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_ip_disable_forwarding(request.interface, value)
            elif op_type == "set_vif_ip_enable_arp_accept":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_ip_enable_arp_accept(request.interface, value)
            elif op_type == "set_vif_ip_enable_arp_announce":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_ip_enable_arp_announce(request.interface, value)
            elif op_type == "set_vif_ip_enable_arp_ignore":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_ip_enable_arp_ignore(request.interface, value)
            elif op_type == "set_vif_ip_enable_directed_broadcast":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_ip_enable_directed_broadcast(request.interface, value)
            elif op_type == "set_vif_ip_enable_proxy_arp":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_ip_enable_proxy_arp(request.interface, value)
            elif op_type == "set_vif_ip_proxy_arp_pvlan":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_ip_proxy_arp_pvlan(request.interface, value)
            elif op_type == "set_vif_ip_source_validation":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,mode)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,mode'")
                batch.set_vif_ip_source_validation(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_ip":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_ip(request.interface, value)
            # VIF IPv6 Options
            elif op_type == "set_vif_ipv6_address_interface_identifier":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,identifier)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,identifier'")
                batch.set_vif_ipv6_address_interface_identifier(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_ipv6_address_no_default_link_local":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_ipv6_address_no_default_link_local(request.interface, value)
            elif op_type == "set_vif_ipv6_accept_dad":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,dad)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,dad'")
                batch.set_vif_ipv6_accept_dad(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_ipv6_adjust_mss":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,mss)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,mss'")
                batch.set_vif_ipv6_adjust_mss(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_ipv6_adjust_mss_clamp_to_pmtu":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_ipv6_adjust_mss_clamp_to_pmtu(request.interface, value)
            elif op_type == "set_vif_ipv6_base_reachable_time":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,time)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,time'")
                batch.set_vif_ipv6_base_reachable_time(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_ipv6_disable_forwarding":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_ipv6_disable_forwarding(request.interface, value)
            elif op_type == "set_vif_ipv6_dup_addr_detect_transmits":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,transmits)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,transmits'")
                batch.set_vif_ipv6_dup_addr_detect_transmits(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_ipv6_source_validation":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,mode)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,mode'")
                batch.set_vif_ipv6_source_validation(request.interface, parts[0], parts[1])
            # VIF Other (redirect, mirror, QoS, disable-link-detect)
            elif op_type == "set_vif_redirect":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,target)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,target'")
                batch.set_vif_redirect(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_redirect":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_redirect(request.interface, value)
            elif op_type == "set_vif_mirror_ingress":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,target)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,target'")
                batch.set_vif_mirror_ingress(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_mirror_egress":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,target)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,target'")
                batch.set_vif_mirror_egress(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_mirror":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_mirror(request.interface, value)
            elif op_type == "set_vif_egress_qos":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,qos)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,qos'")
                batch.set_vif_egress_qos(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_egress_qos":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_egress_qos(request.interface, value)
            elif op_type == "set_vif_ingress_qos":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,qos)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,qos'")
                batch.set_vif_ingress_qos(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_ingress_qos":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_ingress_qos(request.interface, value)
            elif op_type == "set_vif_disable_link_detect":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_disable_link_detect(request.interface, value)
            elif op_type == "delete_vif_disable_link_detect":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_disable_link_detect(request.interface, value)
            # VIF-S (QinQ Service VLAN) Sub-interface Operations
            elif op_type == "set_vif_s_address":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,address)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,address'")
                batch.set_vif_s_address(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_s_address":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,address)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,address'")
                batch.delete_vif_s_address(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_s_description":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,description)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,description'")
                batch.set_vif_s_description(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_s_description":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_s_description(request.interface, value)
            elif op_type == "set_vif_s_mtu":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,mtu)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,mtu'")
                batch.set_vif_s_mtu(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_s_mtu":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_s_mtu(request.interface, value)
            elif op_type == "set_vif_s_disable":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_s_disable(request.interface, value)
            elif op_type == "delete_vif_s_disable":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_s_disable(request.interface, value)
            elif op_type == "set_vif_s_vrf":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,vrf)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,vrf'")
                batch.set_vif_s_vrf(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_s_vrf":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,vrf)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,vrf'")
                batch.delete_vif_s_vrf(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_s_mac":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,mac)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,mac'")
                batch.set_vif_s_mac(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_s_mac":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_s_mac(request.interface, value)
            elif op_type == "set_vif_s_dhcp_options_client_id":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,client_id)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,client_id'")
                batch.set_vif_s_dhcp_options_client_id(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_s_dhcp_options_host_name":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,hostname)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,hostname'")
                batch.set_vif_s_dhcp_options_host_name(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_s_ipv6_address_autoconf":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_s_ipv6_address_autoconf(request.interface, value)
            elif op_type == "set_vif_s_ipv6_address_eui64":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,prefix)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,prefix'")
                batch.set_vif_s_ipv6_address_eui64(request.interface, parts[0], parts[1])
            # VIF-S DHCP Options (extended)
            elif op_type == "set_vif_s_dhcp_options_default_route_distance":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,distance)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,distance'")
                batch.set_vif_s_dhcp_options_default_route_distance(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_s_dhcp_options_mtu":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_s_dhcp_options_mtu(request.interface, value)
            elif op_type == "set_vif_s_dhcp_options_no_default_route":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_s_dhcp_options_no_default_route(request.interface, value)
            elif op_type == "set_vif_s_dhcp_options_reject":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,address)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,address'")
                batch.set_vif_s_dhcp_options_reject(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_s_dhcp_options_user_class":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,user_class)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,user_class'")
                batch.set_vif_s_dhcp_options_user_class(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_s_dhcp_options_vendor_class_id":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,vendor_class_id)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,vendor_class_id'")
                batch.set_vif_s_dhcp_options_vendor_class_id(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_s_dhcp_options":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_s_dhcp_options(request.interface, value)
            # VIF-S DHCPv6 Options
            elif op_type == "set_vif_s_dhcpv6_options_duid":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,duid)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,duid'")
                batch.set_vif_s_dhcpv6_options_duid(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_s_dhcpv6_options_no_release":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_s_dhcpv6_options_no_release(request.interface, value)
            elif op_type == "set_vif_s_dhcpv6_options_parameters_only":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_s_dhcpv6_options_parameters_only(request.interface, value)
            elif op_type == "set_vif_s_dhcpv6_options_rapid_commit":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_s_dhcpv6_options_rapid_commit(request.interface, value)
            elif op_type == "set_vif_s_dhcpv6_options_temporary":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_s_dhcpv6_options_temporary(request.interface, value)
            elif op_type == "set_vif_s_dhcpv6_options_pd":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,pd_id,prefix)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,pd_id,prefix'")
                batch.set_vif_s_dhcpv6_options_pd(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "set_vif_s_dhcpv6_options_pd_length":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,pd_id,length)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,pd_id,length'")
                batch.set_vif_s_dhcpv6_options_pd_length(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "set_vif_s_dhcpv6_options_pd_interface":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,pd_id,interface)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,pd_id,interface'")
                batch.set_vif_s_dhcpv6_options_pd_interface(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "set_vif_s_dhcpv6_options_pd_interface_address":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,pd_id,interface,address)")
                parts = value.split(",", 3)
                if len(parts) != 4:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,pd_id,interface,address'")
                batch.set_vif_s_dhcpv6_options_pd_interface_address(request.interface, parts[0], parts[1], parts[2], parts[3])
            elif op_type == "set_vif_s_dhcpv6_options_pd_interface_sla_id":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,pd_id,interface,sla_id)")
                parts = value.split(",", 3)
                if len(parts) != 4:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,pd_id,interface,sla_id'")
                batch.set_vif_s_dhcpv6_options_pd_interface_sla_id(request.interface, parts[0], parts[1], parts[2], parts[3])
            elif op_type == "set_vif_s_dhcpv6_options_no_request_dns":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_s_dhcpv6_options_no_request_dns(request.interface, value)
            elif op_type == "set_vif_s_dhcpv6_options_no_request_domain_name":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_s_dhcpv6_options_no_request_domain_name(request.interface, value)
            elif op_type == "delete_vif_s_dhcpv6_options":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_s_dhcpv6_options(request.interface, value)
            # VIF-S IP Options
            elif op_type == "set_vif_s_ip_adjust_mss":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,mss)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,mss'")
                batch.set_vif_s_ip_adjust_mss(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_s_ip_arp_cache_timeout":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,timeout)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,timeout'")
                batch.set_vif_s_ip_arp_cache_timeout(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_s_ip_disable_arp_filter":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_s_ip_disable_arp_filter(request.interface, value)
            elif op_type == "set_vif_s_ip_disable_forwarding":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_s_ip_disable_forwarding(request.interface, value)
            elif op_type == "set_vif_s_ip_enable_arp_accept":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_s_ip_enable_arp_accept(request.interface, value)
            elif op_type == "set_vif_s_ip_enable_arp_announce":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_s_ip_enable_arp_announce(request.interface, value)
            elif op_type == "set_vif_s_ip_enable_arp_ignore":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_s_ip_enable_arp_ignore(request.interface, value)
            elif op_type == "set_vif_s_ip_enable_directed_broadcast":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_s_ip_enable_directed_broadcast(request.interface, value)
            elif op_type == "set_vif_s_ip_enable_proxy_arp":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_s_ip_enable_proxy_arp(request.interface, value)
            elif op_type == "set_vif_s_ip_proxy_arp_pvlan":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_s_ip_proxy_arp_pvlan(request.interface, value)
            elif op_type == "set_vif_s_ip_source_validation":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,mode)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,mode'")
                batch.set_vif_s_ip_source_validation(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_s_ip":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_s_ip(request.interface, value)
            # VIF-S IPv6 Options
            elif op_type == "set_vif_s_ipv6_address_interface_identifier":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,identifier)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,identifier'")
                batch.set_vif_s_ipv6_address_interface_identifier(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_s_ipv6_address_no_default_link_local":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_s_ipv6_address_no_default_link_local(request.interface, value)
            elif op_type == "set_vif_s_ipv6_accept_dad":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,dad)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,dad'")
                batch.set_vif_s_ipv6_accept_dad(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_s_ipv6_adjust_mss":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,mss)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,mss'")
                batch.set_vif_s_ipv6_adjust_mss(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_s_ipv6_base_reachable_time":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,time)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,time'")
                batch.set_vif_s_ipv6_base_reachable_time(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_s_ipv6_disable_forwarding":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_s_ipv6_disable_forwarding(request.interface, value)
            elif op_type == "set_vif_s_ipv6_dup_addr_detect_transmits":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,transmits)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,transmits'")
                batch.set_vif_s_ipv6_dup_addr_detect_transmits(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_s_ipv6_source_validation":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,mode)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,mode'")
                batch.set_vif_s_ipv6_source_validation(request.interface, parts[0], parts[1])
            # VIF-S Other (redirect, mirror, QoS, protocol, disable-link-detect)
            elif op_type == "set_vif_s_redirect":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,target)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,target'")
                batch.set_vif_s_redirect(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_s_redirect":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_s_redirect(request.interface, value)
            elif op_type == "set_vif_s_mirror_ingress":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,target)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,target'")
                batch.set_vif_s_mirror_ingress(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_s_mirror_egress":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,target)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,target'")
                batch.set_vif_s_mirror_egress(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_s_mirror":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_s_mirror(request.interface, value)
            elif op_type == "set_vif_s_egress_qos":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,qos)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,qos'")
                batch.set_vif_s_egress_qos(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_s_egress_qos":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_s_egress_qos(request.interface, value)
            elif op_type == "set_vif_s_ingress_qos":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,qos)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,qos'")
                batch.set_vif_s_ingress_qos(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_s_ingress_qos":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_s_ingress_qos(request.interface, value)
            elif op_type == "set_vif_s_protocol":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id,protocol)")
                parts = value.split(",", 1)
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 'vlan_id,protocol'")
                batch.set_vif_s_protocol(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_s_protocol":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_s_protocol(request.interface, value)
            elif op_type == "set_vif_s_disable_link_detect":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.set_vif_s_disable_link_detect(request.interface, value)
            elif op_type == "delete_vif_s_disable_link_detect":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (vlan_id)")
                batch.delete_vif_s_disable_link_detect(request.interface, value)
            # VIF-C (QinQ Customer VLAN) Sub-interface Operations
            elif op_type == "set_vif_c_address":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,address)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,address'")
                batch.set_vif_c_address(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "delete_vif_c_address":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,address)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,address'")
                batch.delete_vif_c_address(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "set_vif_c_description":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,description)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,description'")
                batch.set_vif_c_description(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "delete_vif_c_description":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.delete_vif_c_description(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_mtu":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,mtu)")
                parts = value.split(",")
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,mtu'")
                batch.set_vif_c_mtu(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "delete_vif_c_mtu":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.delete_vif_c_mtu(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_disable":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.set_vif_c_disable(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_c_disable":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.delete_vif_c_disable(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_vrf":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,vrf)")
                parts = value.split(",")
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,vrf'")
                batch.set_vif_c_vrf(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "delete_vif_c_vrf":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,vrf)")
                parts = value.split(",")
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,vrf'")
                batch.delete_vif_c_vrf(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "set_vif_c_mac":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,mac)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,mac'")
                batch.set_vif_c_mac(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "delete_vif_c_mac":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.delete_vif_c_mac(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_dhcp_options_client_id":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,client_id)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,client_id'")
                batch.set_vif_c_dhcp_options_client_id(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "set_vif_c_dhcp_options_host_name":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,hostname)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,hostname'")
                batch.set_vif_c_dhcp_options_host_name(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "set_vif_c_ipv6_address_autoconf":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.set_vif_c_ipv6_address_autoconf(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_ipv6_address_eui64":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,prefix)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,prefix'")
                batch.set_vif_c_ipv6_address_eui64(request.interface, parts[0], parts[1], parts[2])
            # VIF-C DHCP Options (new)
            elif op_type == "set_vif_c_dhcp_options_default_route_distance":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,distance)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,distance'")
                batch.set_vif_c_dhcp_options_default_route_distance(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "set_vif_c_dhcp_options_mtu":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.set_vif_c_dhcp_options_mtu(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_dhcp_options_no_default_route":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.set_vif_c_dhcp_options_no_default_route(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_dhcp_options_reject":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,address)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,address'")
                batch.set_vif_c_dhcp_options_reject(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "set_vif_c_dhcp_options_user_class":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,user_class)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,user_class'")
                batch.set_vif_c_dhcp_options_user_class(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "set_vif_c_dhcp_options_vendor_class_id":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,vendor_class_id)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,vendor_class_id'")
                batch.set_vif_c_dhcp_options_vendor_class_id(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "delete_vif_c_dhcp_options":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.delete_vif_c_dhcp_options(request.interface, parts[0], parts[1])
            # VIF-C DHCPv6 Options (new)
            elif op_type == "set_vif_c_dhcpv6_options_duid":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,duid)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,duid'")
                batch.set_vif_c_dhcpv6_options_duid(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "set_vif_c_dhcpv6_options_no_release":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.set_vif_c_dhcpv6_options_no_release(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_dhcpv6_options_parameters_only":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.set_vif_c_dhcpv6_options_parameters_only(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_dhcpv6_options_rapid_commit":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.set_vif_c_dhcpv6_options_rapid_commit(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_dhcpv6_options_temporary":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.set_vif_c_dhcpv6_options_temporary(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_dhcpv6_options_pd":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,pd_id,prefix)")
                parts = value.split(",", 3)
                if len(parts) != 4:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,pd_id,prefix'")
                batch.set_vif_c_dhcpv6_options_pd(request.interface, parts[0], parts[1], parts[2], parts[3])
            elif op_type == "set_vif_c_dhcpv6_options_pd_length":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,pd_id,length)")
                parts = value.split(",", 3)
                if len(parts) != 4:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,pd_id,length'")
                batch.set_vif_c_dhcpv6_options_pd_length(request.interface, parts[0], parts[1], parts[2], parts[3])
            elif op_type == "set_vif_c_dhcpv6_options_pd_interface":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,pd_id,interface)")
                parts = value.split(",", 3)
                if len(parts) != 4:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,pd_id,interface'")
                batch.set_vif_c_dhcpv6_options_pd_interface(request.interface, parts[0], parts[1], parts[2], parts[3])
            elif op_type == "set_vif_c_dhcpv6_options_pd_interface_address":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,pd_id,interface,address)")
                parts = value.split(",", 4)
                if len(parts) != 5:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,pd_id,interface,address'")
                batch.set_vif_c_dhcpv6_options_pd_interface_address(request.interface, parts[0], parts[1], parts[2], parts[3], parts[4])
            elif op_type == "set_vif_c_dhcpv6_options_pd_interface_sla_id":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,pd_id,interface,sla_id)")
                parts = value.split(",", 4)
                if len(parts) != 5:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,pd_id,interface,sla_id'")
                batch.set_vif_c_dhcpv6_options_pd_interface_sla_id(request.interface, parts[0], parts[1], parts[2], parts[3], parts[4])
            elif op_type == "set_vif_c_dhcpv6_options_no_request_dns":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.set_vif_c_dhcpv6_options_no_request_dns(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_dhcpv6_options_no_request_domain_name":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.set_vif_c_dhcpv6_options_no_request_domain_name(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_c_dhcpv6_options":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.delete_vif_c_dhcpv6_options(request.interface, parts[0], parts[1])
            # VIF-C IP Options (new)
            elif op_type == "set_vif_c_ip_adjust_mss":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,mss)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,mss'")
                batch.set_vif_c_ip_adjust_mss(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "set_vif_c_ip_arp_cache_timeout":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,timeout)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,timeout'")
                batch.set_vif_c_ip_arp_cache_timeout(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "set_vif_c_ip_disable_arp_filter":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.set_vif_c_ip_disable_arp_filter(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_ip_disable_forwarding":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.set_vif_c_ip_disable_forwarding(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_ip_enable_arp_accept":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.set_vif_c_ip_enable_arp_accept(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_ip_enable_arp_announce":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.set_vif_c_ip_enable_arp_announce(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_ip_enable_arp_ignore":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.set_vif_c_ip_enable_arp_ignore(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_ip_enable_directed_broadcast":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.set_vif_c_ip_enable_directed_broadcast(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_ip_enable_proxy_arp":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.set_vif_c_ip_enable_proxy_arp(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_ip_proxy_arp_pvlan":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.set_vif_c_ip_proxy_arp_pvlan(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_ip_source_validation":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,mode)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,mode'")
                batch.set_vif_c_ip_source_validation(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "delete_vif_c_ip":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.delete_vif_c_ip(request.interface, parts[0], parts[1])
            # VIF-C IPv6 Options (new)
            elif op_type == "set_vif_c_ipv6_address_interface_identifier":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,identifier)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,identifier'")
                batch.set_vif_c_ipv6_address_interface_identifier(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "set_vif_c_ipv6_address_no_default_link_local":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.set_vif_c_ipv6_address_no_default_link_local(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_ipv6_accept_dad":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,count)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,count'")
                batch.set_vif_c_ipv6_accept_dad(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "set_vif_c_ipv6_adjust_mss":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,mss)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,mss'")
                batch.set_vif_c_ipv6_adjust_mss(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "set_vif_c_ipv6_base_reachable_time":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,time)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,time'")
                batch.set_vif_c_ipv6_base_reachable_time(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "set_vif_c_ipv6_disable_forwarding":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.set_vif_c_ipv6_disable_forwarding(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_ipv6_dup_addr_detect_transmits":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,count)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,count'")
                batch.set_vif_c_ipv6_dup_addr_detect_transmits(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "set_vif_c_ipv6_source_validation":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,mode)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,mode'")
                batch.set_vif_c_ipv6_source_validation(request.interface, parts[0], parts[1], parts[2])
            # VIF-C Redirect, Mirror, QoS, Disable-link-detect (new)
            elif op_type == "set_vif_c_redirect":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,target)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,target'")
                batch.set_vif_c_redirect(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "delete_vif_c_redirect":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.delete_vif_c_redirect(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_mirror_ingress":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,target)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,target'")
                batch.set_vif_c_mirror_ingress(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "set_vif_c_mirror_egress":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan,target)")
                parts = value.split(",", 2)
                if len(parts) != 3:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan,target'")
                batch.set_vif_c_mirror_egress(request.interface, parts[0], parts[1], parts[2])
            elif op_type == "delete_vif_c_mirror":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.delete_vif_c_mirror(request.interface, parts[0], parts[1])
            elif op_type == "set_vif_c_disable_link_detect":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.set_vif_c_disable_link_detect(request.interface, parts[0], parts[1])
            elif op_type == "delete_vif_c_disable_link_detect":
                if not value:
                    raise HTTPException(status_code=400, detail=f"{op_type} requires a value (s_vlan,c_vlan)")
                parts = value.split(",")
                if len(parts) != 2:
                    raise HTTPException(status_code=400, detail=f"{op_type} value must be 's_vlan,c_vlan'")
                batch.delete_vif_c_disable_link_detect(request.interface, parts[0], parts[1])
            else:
                raise HTTPException(
                    status_code=400,
                    detail=f"Unsupported operation: {op_type}"
                )

        # Execute the batch
        response = await run_in_threadpool(service.execute_batch, batch)

        # Handle empty string result (convert to None for Pydantic validation)
        result_data = response.result
        if result_data == '' or result_data is None:
            result_data = None
        elif not isinstance(result_data, dict):
            # If it's not a dict and not empty, wrap it
            result_data = {"result": result_data}

        return VyOSResponse(
            success=response.status == 200,
            data=result_data,
            error=response.error if response.error else None
        )
    except HTTPException:
        # Includes the 409 execute_batch raises while a commit-confirm is pending.
        raise
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")
