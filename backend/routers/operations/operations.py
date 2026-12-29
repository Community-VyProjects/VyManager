"""
Batch-operation discovery.

Exposes the write vocabulary of each feature's batch builder so that generic
API clients (e.g. the VyMCP server) can construct ``/vyos/<feature>/batch``
operations without hard-coding every op. The vocabulary is derived by
introspecting the builder classes, so it stays in sync with the builders
automatically.

The op vocabulary is static, non-sensitive metadata, so these endpoints require
only authentication (enforced by AuthenticationMiddleware) — not per-instance
RBAC or an active instance.
"""

import inspect
from typing import Any

from fastapi import APIRouter, HTTPException, Request

from batch_dispatch import internal_builder_methods

from vyos_builders.as_path_list import AsPathListBatchBuilder
from vyos_builders.babel import BabelBatchBuilder
from vyos_builders.bfd import BfdBatchBuilder
from vyos_builders.bgp import BgpBatchBuilder
from vyos_builders.broadcast_relay import BroadcastRelayBatchBuilder
from vyos_builders.community_list import CommunityListBatchBuilder
from vyos_builders.config_sync import ConfigSyncBatchBuilder
from vyos_builders.conntrack_sync import ConntrackSyncBatchBuilder
from vyos_builders.console_server import ConsoleServerBatchBuilder
from vyos_builders.container import ContainerBatchBuilder
from vyos_builders.dhcp_server import DHCPServerBatchBuilder
from vyos_builders.dhcp_relay import DHCPRelayBatchBuilder
from vyos_builders.dhcpv6_relay import DHCPv6RelayBatchBuilder
from vyos_builders.dhcpv6_server import DHCPv6ServerBatchBuilder
from vyos_builders.dns_dynamic import DNSDynamicBatchBuilder
from vyos_builders.dns_forwarding import DNSForwardingBatchBuilder
from vyos_builders.event_handler import EventHandlerBatchBuilder
from vyos_builders.extcommunity_list import ExtCommunityListBatchBuilder
from vyos_builders.failover import FailoverBatchBuilder
from vyos_builders.firewall import (
    FirewallFamilyBatchBuilder,
    FirewallGroupsBatchBuilder,
    FirewallZonesBatchBuilder,
    FlowtablesBatchBuilder,
)
from vyos_builders.firewall_global_options import FirewallGlobalOptionsBatchBuilder
from vyos_builders.high_availability import HighAvailabilityBatchBuilder
from vyos_builders.https import HTTPSBatchBuilder
from vyos_builders.igmp_proxy import IgmpProxyBatchBuilder
from vyos_builders.interfaces import (
    BondingInterfaceBuilderMixin,
    BridgeInterfaceBuilderMixin,
    DummyInterfaceBuilderMixin,
    EthernetInterfaceBuilderMixin,
    GeneveInterfaceBuilderMixin,
    InputInterfaceBuilderMixin,
    L2TPv3InterfaceBuilderMixin,
    LoopbackInterfaceBuilderMixin,
    MacsecInterfaceBuilderMixin,
    OpenvpnInterfaceBuilderMixin,
    PppoeInterfaceBuilderMixin,
    PseudoEthernetInterfaceBuilderMixin,
    SstpcInterfaceBuilderMixin,
    TunnelInterfaceBuilderMixin,
    VirtualEthernetInterfaceBuilderMixin,
    VppInterfaceBuilderMixin,
    VtiInterfaceBuilderMixin,
    VxlanInterfaceBuilderMixin,
    WirelessInterfaceBatchBuilder,
)
from vyos_builders.interfaces.wwan import WwanInterfaceBatchBuilder
from vyos_builders.ipoe_server import IPoEServerBatchBuilder
from vyos_builders.ipsec import IPSecBatchBuilder
from vyos_builders.isis import IsisBatchBuilder
from vyos_builders.l2tp import L2TPBatchBuilder
from vyos_builders.large_community_list import LargeCommunityListBatchBuilder
from vyos_builders.lldp import LLDPBatchBuilder
from vyos_builders.load_balancing import LoadBalancingBatchBuilder
from vyos_builders.mdns import MdnsBatchBuilder
from vyos_builders.mpls import MplsBatchBuilder
from vyos_builders.nat import NATBatchBuilder
from vyos_builders.nat64 import NAT64BatchBuilder
from vyos_builders.nat66 import NAT66BatchBuilder
from vyos_builders.ndp_proxy import NdpProxyBatchBuilder
from vyos_builders.nhrp import NhrpBatchBuilder
from vyos_builders.ntp import NTPBatchBuilder
from vyos_builders.openfabric import OpenfabricBatchBuilder
from vyos_builders.ospf import OspfBatchBuilder
from vyos_builders.ospfv3 import Ospfv3BatchBuilder
from vyos_builders.pim import PimBatchBuilder
from vyos_builders.pim6 import Pim6BatchBuilder
from vyos_builders.pki import PKIBatchBuilder
from vyos_builders.pppoe_server import PPPoEServerBatchBuilder
from vyos_builders.qos import QoSBatchBuilder
from vyos_builders.rip import RipBatchBuilder
from vyos_builders.ripng import RipNgBatchBuilder
from vyos_builders.router_advert import RouterAdvertBatchBuilder
from vyos_builders.rpki import RpkiBatchBuilder
from vyos_builders.salt_minion import SaltMinionBatchBuilder
from vyos_builders.segment_routing import SegmentRoutingBatchBuilder
from vyos_builders.service_monitoring import ServiceMonitoringBatchBuilder
from vyos_builders.sla import SLABatchBuilder
from vyos_builders.snmp import SNMPBatchBuilder
from vyos_builders.ssh import SSHBatchBuilder
from vyos_builders.static_routes import StaticRoutesBatchBuilder
from vyos_builders.suricata import SuricataBatchBuilder
from vyos_builders.system import SystemBatchBuilder
from vyos_builders.tftp_server import TFTPServerBatchBuilder
from vyos_builders.traffic_engineering import TrafficEngineeringBatchBuilder
from vyos_builders.vrf import VrfBatchBuilder
from vyos_builders.webproxy import WebProxyBatchBuilder

router = APIRouter(prefix="/vyos/operations", tags=["operations"])

# Interface types: slug -> the builder its routers/interfaces/<type>.py hands
# to run_interface_batch, which injects the body's "interface" as the first
# arg of every op. Every such router is listed here.
_INTERFACE_BUILDERS: dict[str, type] = {
    "bonding": BondingInterfaceBuilderMixin,
    "bridge": BridgeInterfaceBuilderMixin,
    "dummy": DummyInterfaceBuilderMixin,
    "ethernet": EthernetInterfaceBuilderMixin,
    "geneve": GeneveInterfaceBuilderMixin,
    "input": InputInterfaceBuilderMixin,
    "l2tpv3": L2TPv3InterfaceBuilderMixin,
    "loopback": LoopbackInterfaceBuilderMixin,
    "macsec": MacsecInterfaceBuilderMixin,
    "openvpn": OpenvpnInterfaceBuilderMixin,
    "pppoe": PppoeInterfaceBuilderMixin,
    "pseudo-ethernet": PseudoEthernetInterfaceBuilderMixin,
    "sstpc": SstpcInterfaceBuilderMixin,
    "tunnel": TunnelInterfaceBuilderMixin,
    "virtual-ethernet": VirtualEthernetInterfaceBuilderMixin,
    "vpp": VppInterfaceBuilderMixin,
    "vti": VtiInterfaceBuilderMixin,
    "vxlan": VxlanInterfaceBuilderMixin,
    "wireless": WirelessInterfaceBatchBuilder,
    "wwan": WwanInterfaceBatchBuilder,
}

# feature slug -> batch builder class; extend when a new feature router is added.
#
# Not registered: firewall/bridge, route, local-route, prefix-list,
# access-list, route-map and vpn/wireguard.
_BUILDER_REGISTRY: dict[str, type] = {
    "as-path-list": AsPathListBatchBuilder,
    "babel": BabelBatchBuilder,
    "bfd": BfdBatchBuilder,
    "bgp": BgpBatchBuilder,
    "broadcast-relay": BroadcastRelayBatchBuilder,
    "community-list": CommunityListBatchBuilder,
    "config-sync": ConfigSyncBatchBuilder,
    "conntrack-sync": ConntrackSyncBatchBuilder,
    "console-server": ConsoleServerBatchBuilder,
    "container": ContainerBatchBuilder,
    "dhcp-server": DHCPServerBatchBuilder,
    "dhcp-relay": DHCPRelayBatchBuilder,
    "dhcpv6-relay": DHCPv6RelayBatchBuilder,
    "dhcpv6-server": DHCPv6ServerBatchBuilder,
    "dns-dynamic": DNSDynamicBatchBuilder,
    "dns-forwarding": DNSForwardingBatchBuilder,
    "event-handler": EventHandlerBatchBuilder,
    "extcommunity-list": ExtCommunityListBatchBuilder,
    "failover": FailoverBatchBuilder,
    "firewall/flowtables": FlowtablesBatchBuilder,
    "firewall/global-options": FirewallGlobalOptionsBatchBuilder,
    # One builder serves both families; the ops do not differ by family.
    "firewall/ipv4": FirewallFamilyBatchBuilder,
    "firewall/ipv6": FirewallFamilyBatchBuilder,
    "firewall/zones": FirewallZonesBatchBuilder,
    "high-availability": HighAvailabilityBatchBuilder,
    "https": HTTPSBatchBuilder,
    "igmp-proxy": IgmpProxyBatchBuilder,
    "ipoe-server": IPoEServerBatchBuilder,
    "isis": IsisBatchBuilder,
    "large-community-list": LargeCommunityListBatchBuilder,
    "lldp": LLDPBatchBuilder,
    "load-balancing": LoadBalancingBatchBuilder,
    "mdns": MdnsBatchBuilder,
    "mpls": MplsBatchBuilder,
    "nat": NATBatchBuilder,
    "nat64": NAT64BatchBuilder,
    "nat66": NAT66BatchBuilder,
    "ndp-proxy": NdpProxyBatchBuilder,
    "nhrp": NhrpBatchBuilder,
    "ntp": NTPBatchBuilder,
    "openfabric": OpenfabricBatchBuilder,
    "ospf": OspfBatchBuilder,
    "ospfv3": Ospfv3BatchBuilder,
    "pim": PimBatchBuilder,
    "pim6": Pim6BatchBuilder,
    "pki": PKIBatchBuilder,
    "pppoe-server": PPPoEServerBatchBuilder,
    "qos": QoSBatchBuilder,
    "rip": RipBatchBuilder,
    "ripng": RipNgBatchBuilder,
    "router-advert": RouterAdvertBatchBuilder,
    "rpki": RpkiBatchBuilder,
    "salt-minion": SaltMinionBatchBuilder,
    "segment-routing": SegmentRoutingBatchBuilder,
    "service-monitoring": ServiceMonitoringBatchBuilder,
    "sla": SLABatchBuilder,
    "snmp": SNMPBatchBuilder,
    "ssh": SSHBatchBuilder,
    "suricata": SuricataBatchBuilder,
    "static-routes": StaticRoutesBatchBuilder,
    "system": SystemBatchBuilder,
    "tftp-server": TFTPServerBatchBuilder,
    "traffic-engineering": TrafficEngineeringBatchBuilder,
    "vpn/ipsec": IPSecBatchBuilder,
    "vpn/l2tp": L2TPBatchBuilder,
    # Only the ops defined as methods; the per-protocol ops the builder
    # resolves by name (set_vrf_bgp_..., set_vrf_ospf_...) are not listed.
    "vrf": VrfBatchBuilder,
    "webproxy": WebProxyBatchBuilder,
    "firewall/groups": FirewallGroupsBatchBuilder,
    **_INTERFACE_BUILDERS,
}

# Features whose batch handler injects one top-level body field as the first
# positional arg of every op (so an op's value supplies args AFTER the subject).
# A generic client must send this field and provide arg_count-1 value args.
# Every registered router that hands that one field to call_item_batch_op is
# listed, and every interface type.
_SUBJECT_FIELDS: dict[str, str] = {
    "failover": "destination",
    "firewall/flowtables": "flowtable_name",
    "firewall/groups": "group_name",
    "firewall/zones": "zone_name",
    "high-availability": "item_name",
    "ipoe-server": "item_name",
    # An op may carry its own item_name, which replaces the request's.
    "load-balancing": "item_name",
    "nat66": "rule_number",
    "pppoe-server": "item_name",
    "system": "item_name",
    "vpn/l2tp": "item_name",
    **dict.fromkeys(_INTERFACE_BUILDERS, "interface"),
}


def _public_operations(builder_cls: type) -> list[tuple[str, Any, list[str]]]:
    """Every method defined on a builder class that the batch dispatch resolves: name, function, parameter names."""
    rows: list[tuple[str, Any, list[str]]] = []
    internal = internal_builder_methods(builder_cls)
    for name, method in inspect.getmembers(builder_cls, inspect.isfunction):
        if name.startswith("_") or name in internal:
            continue
        rows.append((name, method, [p for p in inspect.signature(method).parameters if p != "self"]))
    return rows


def describe_batch_builder(builder_cls: type, max_args: int = 2) -> list[dict[str, Any]]:
    """Introspect a batch builder into its callable operation vocabulary.

    Features without a subject cap at 2 args. Subject features dispatch ops of
    any arity, so they pass a higher max_args.
    """
    operations: list[dict[str, Any]] = []
    for name, method, params in _public_operations(builder_cls):
        if len(params) > max_args:
            continue
        doc = inspect.getdoc(method)
        operations.append({
            "op": name,
            "args": params,
            "arg_count": len(params),
            "description": doc.splitlines()[0] if doc else None,
        })
    operations.sort(key=lambda o: o["op"])
    return operations


# Subject features dispatch every op whatever its arity, so their cap is the
# longest signature among their builders (the ethernet-family vif-c DHCPv6-PD
# ops take 6).
_SUBJECT_MAX_ARGS = max(
    len(params)
    for slug in _SUBJECT_FIELDS
    for _, _, params in _public_operations(_BUILDER_REGISTRY[slug])
)


@router.get("")
async def list_discoverable_features(request: Request) -> dict[str, Any]:
    """List the features whose batch operation vocabulary can be introspected."""
    return {"features": sorted(_BUILDER_REGISTRY)}


@router.get("/{feature:path}")
async def get_feature_operations(feature: str, request: Request) -> dict[str, Any]:
    """Return the batch operation vocabulary for a single feature.

    ``subject_field``, when present, is the top-level body field the handler
    injects as each op's first arg; an op's value then supplies the remaining args.
    """
    slug = feature.strip("/")
    builder_cls = _BUILDER_REGISTRY.get(slug)
    if builder_cls is None:
        raise HTTPException(
            status_code=404,
            detail=f"No operation vocabulary for feature '{feature}'.",
        )
    subject_field = _SUBJECT_FIELDS.get(slug)
    max_args = _SUBJECT_MAX_ARGS if subject_field else 2
    return {
        "feature": feature,
        "subject_field": subject_field,
        "operations": describe_batch_builder(builder_cls, max_args=max_args),
    }
