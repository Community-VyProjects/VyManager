"""Response models of the leaves every ethernet-like level shares.

``interfaces ethernet``, ``interfaces pseudo-ethernet`` and ``interfaces
bonding`` have the same leaf tree on the interface and on each vif, vif-s and
vif-c; ethernet and bonding also share ``eapol`` (``EAPoLConfig``).
``interfaces bridge`` has that tree on the interface and on each vif (it has
no vif-s / vif-c).
``interfaces virtual-ethernet`` has that tree on each vif, vif-s and vif-c; its
interface has only address, description, mtu, vrf, disable and the DHCP
sections of it. ``interfaces wireless`` has that tree on each vif, vif-s and
vif-c, and on the interface without ``mtu``. ``interfaces wwan`` has no
sub-interfaces; its interface has that tree without ``mac``. One config walk
(``vyos_mappers/interfaces/ethernet_config_parse.py``) fills these models for
the seven routers.
"""

from typing import List, Optional

from pydantic import BaseModel, Field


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


class EAPoLConfig(BaseModel):
    configured: bool = False
    ca_certificate: List[str] = Field(default_factory=list)
    certificate: Optional[str] = None
    # "***" when the device holds a passphrase; the value is never returned.
    passphrase: Optional[str] = None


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
