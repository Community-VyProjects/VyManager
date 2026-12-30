"""
Batch-operation discovery.

Exposes the write vocabulary of each feature's batch builder so that generic
API clients (e.g. the VyMCP server) can construct ``/vyos/<feature>/batch``
operations without hard-coding every op. The vocabulary is derived by
introspecting the builder classes, so it stays in sync with the builders
automatically. What a signature cannot say, which arguments a batch handler
takes from the request body and how it splits an op's value, is in
``_BINDINGS``. tests/test_operations_router.py sends every op that is a
builder method through its real handler, and every VRF op resolved by name
through the VRF builder, so an entry that does not match them fails.

The op vocabulary is static, non-sensitive metadata, so these endpoints require
only authentication (enforced by AuthenticationMiddleware) — not per-instance
RBAC or an active instance.
"""

import inspect
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from functools import lru_cache
from typing import Any

from fastapi import APIRouter, HTTPException, Request

from batch_dispatch import internal_builder_methods

from vyos_builders.access_list import AccessListBatchBuilder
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
    BridgeFirewallBatchBuilder,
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
from vyos_builders.local_route import LocalRouteBatchBuilder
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
from vyos_builders.prefix_list import PrefixListBatchBuilder
from vyos_builders.qos import QoSBatchBuilder
from vyos_builders.rip import RipBatchBuilder
from vyos_builders.ripng import RipNgBatchBuilder
from vyos_builders.route import RouteBatchBuilder
from vyos_builders.route_map import RouteMapBatchBuilder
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
from vyos_builders.vrf.vrf_protocol import vrf_protocol_ops
from vyos_builders.webproxy import WebProxyBatchBuilder
from vyos_builders.wireguard import WireGuardBatchBuilder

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

# feature slug -> the builder its POST /batch handler runs; every feature router
# is listed. One whose handler does more than split the value on "," into the op's
# parameters also has an entry in _BINDINGS.
_BUILDER_REGISTRY: dict[str, type] = {
    "access-list": AccessListBatchBuilder,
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
    "firewall/bridge": BridgeFirewallBatchBuilder,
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
    "local-route": LocalRouteBatchBuilder,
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
    "prefix-list": PrefixListBatchBuilder,
    "qos": QoSBatchBuilder,
    "rip": RipBatchBuilder,
    "ripng": RipNgBatchBuilder,
    "route": RouteBatchBuilder,
    "route-map": RouteMapBatchBuilder,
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
    "vpn/wireguard": WireGuardBatchBuilder,
    "vrf": VrfBatchBuilder,
    "webproxy": WebProxyBatchBuilder,
    "firewall/groups": FirewallGroupsBatchBuilder,
    **_INTERFACE_BUILDERS,
}

# Builders that resolve ops in ``__getattr__``, with the function listing them.
_NAMED_OPERATIONS: dict[type, Callable[[], list[tuple[str, Any, list[str]]]]] = {
    VrfBatchBuilder: vrf_protocol_ops,
}


@dataclass(frozen=True)
class _Binding:
    """Where a feature's POST /batch handler takes the arguments of an op from.

    A body field is written as its path in the request: ``rule_number``,
    ``groups[].interface`` (of the group the op is in) or
    ``operations[].device`` (of the op itself).
    """

    # Body field handed to the first parameter of every op that has one.
    first: str | None = None
    # Body field handed to a first parameter of this name instead; the same name further on takes the value.
    first_named: Mapping[str, str] = field(default_factory=dict)
    # Body field handed to a parameter of this name, wherever it stands.
    named: Mapping[str, str] = field(default_factory=dict)
    # Field an op itself may carry for its first argument; it replaces ``first``.
    override: str | None = None
    # Joins the values of an op that takes several.
    separator: str = ","
    # The list an op is sent in; ``operations_of`` has the parameters whose op goes in another one.
    operations: str = "operations"
    operations_of: Mapping[str, str] = field(default_factory=dict)
    # Body field -> its value for the ops whose name continues, after the verb, with this prefix.
    scopes: Mapping[str, Mapping[str, str]] = field(default_factory=dict)

    def body_args(self, params: list[str]) -> dict[str, str]:
        """Parameter -> the body field that fills it."""
        fields = dict(self.named)
        if params:
            first = self.first_named.get(params[0], self.first)
            if first is not None:
                fields.setdefault(params[0], first)
        return {name: fields[name] for name in params if name in fields}

    def override_args(self, params: list[str]) -> dict[str, str]:
        """Parameter -> the field of the op that, when sent, fills it instead of the body field."""
        return {params[0]: self.override} if params and self.override is not None else {}

    def body_values(self, op: str) -> dict[str, str]:
        """Body field -> the one value the handler takes this op with."""
        scope = op.partition("_")[2]
        return {
            name: next(value for prefix, value in prefixes.items() if scope.startswith(prefix))
            for name, prefixes in self.scopes.items()
        }

    def operations_field(self, params: list[str]) -> str:
        return next((path for name, path in self.operations_of.items() if name in params), self.operations)


# Features whose handler does more than split the value on "," into the op's parameters.
_BINDINGS: dict[str, _Binding] = {
    "access-list": _Binding(first="list_type", named={"name": "name", "rule": "rule_number"}, separator="|"),
    **dict.fromkeys(
        ("as-path-list", "community-list", "extcommunity-list", "large-community-list"),
        _Binding(first="name", named={"rule": "rule_number"}, separator="|"),
    ),
    "console-server": _Binding(first="operations[].device", separator="|"),
    "dhcp-server": _Binding(named={"network_name": "network_name", "subnet": "subnet"}, separator="|"),
    "failover": _Binding(first="destination"),
    "firewall/bridge": _Binding(first="chain", named={"rule_number": "rule_number"}, separator="|"),
    "firewall/flowtables": _Binding(first="flowtable_name", separator="|"),
    "firewall/groups": _Binding(first="group_name", separator="|"),
    **dict.fromkeys(
        ("firewall/ipv4", "firewall/ipv6"),
        _Binding(
            named={
                "chain": "chain",
                "chain_name": "chain",
                "rule_number": "rule_number",
                "is_custom": "is_custom_chain",
            },
        ),
    ),
    "firewall/zones": _Binding(first="zone_name", separator=":"),
    "high-availability": _Binding(first="item_name", separator="|"),
    "igmp-proxy": _Binding(
        first_named={"interface": "groups[].interface"}, separator="|", operations="groups[].operations"
    ),
    "ipoe-server": _Binding(first="item_name", separator="|"),
    "load-balancing": _Binding(first="item_name", override="operations[].item_name", separator="|"),
    "local-route": _Binding(
        first="rule_number", separator="|", scopes={"rule_type": {"local_route6": "ipv6", "local_route": "ipv4"}}
    ),
    "nat": _Binding(
        first="rule_number",
        first_named={"pool_name": "item_name"},
        separator="|",
        scopes={
            "nat_type": {
                "source_rule": "source",
                "destination_rule": "destination",
                "static_rule": "static",
                "cgnat": "cgnat",
            }
        },
    ),
    "nat64": _Binding(first="rule_number", named={"pool_number": "pool_number"}, separator="|"),
    "nat66": _Binding(
        first="rule_number",
        separator=":",
        scopes={"rule_type": {"source_rule": "source", "destination_rule": "destination"}},
    ),
    "ndp-proxy": _Binding(
        first_named={"interface": "groups[].interface"},
        named={"prefix": "groups[].prefix"},
        separator="|",
        operations="groups[].operations",
    ),
    "pki": _Binding(first_named={"name": "item_name"}, separator="|"),
    "pppoe-server": _Binding(first="item_name", separator="|"),
    "prefix-list": _Binding(first="list_type", named={"name": "name", "rule": "rule_number"}, separator="|"),
    "route": _Binding(first="policy_type", named={"name": "name", "rule": "rule_number"}, separator="|"),
    "route-map": _Binding(first="name", named={"rule": "rule_number"}, separator="|"),
    "router-advert": _Binding(
        first_named={"interface": "groups[].interface"},
        named={
            "prefix": "groups[].prefix",
            "nat64prefix": "groups[].nat64prefix",
            "route": "groups[].route",
        },
        separator="|",
        operations="groups[].operations",
    ),
    "system": _Binding(first="item_name"),
    "vpn/ipsec": _Binding(first="item_name", override="operations[].item_name", separator="|"),
    "vpn/l2tp": _Binding(first="item_name", separator="|"),
    "vpn/wireguard": _Binding(
        first="interface",
        named={"peer": "peers[].peer"},
        separator="|",
        operations_of={"peer": "peers[].operations"},
    ),
    **dict.fromkeys(_INTERFACE_BUILDERS, _Binding(first="interface", separator=":")),
}


def _public_operations(builder_cls: type) -> list[tuple[str, Any, list[str]]]:
    """Every op the batch dispatch resolves on a builder: name, function, parameter names."""
    rows: list[tuple[str, Any, list[str]]] = []
    internal = internal_builder_methods(builder_cls)
    for name, method in inspect.getmembers(builder_cls, inspect.isfunction):
        if name.startswith("_") or name in internal:
            continue
        rows.append((name, method, [p for p in inspect.signature(method).parameters if p != "self"]))
    if builder_cls in _NAMED_OPERATIONS:
        rows.extend(_NAMED_OPERATIONS[builder_cls]())
    return rows


def _optional_parameters(method: Callable[..., Any]) -> list[str]:
    return [
        name
        for name, parameter in inspect.signature(method).parameters.items()
        if parameter.default is not inspect.Parameter.empty
    ]


def describe_batch_builder(builder_cls: type, binding: _Binding = _Binding()) -> list[dict[str, Any]]:
    """Introspect a batch builder into its callable operation vocabulary."""
    operations: list[dict[str, Any]] = []
    for name, method, params in _public_operations(builder_cls):
        doc = inspect.getdoc(method) if method is not None else None
        body_args = binding.body_args(params)
        optional = _optional_parameters(method) if method is not None else []
        operations.append({
            "op": name,
            "args": params,
            "arg_count": len(params),
            "body_args": body_args,
            "override_args": binding.override_args(params),
            "value_args": [param for param in params if param not in body_args],
            "optional_args": [param for param in optional if param not in body_args],
            "body_values": binding.body_values(name),
            "operations_field": binding.operations_field(params),
            "description": doc.splitlines()[0] if doc else None,
        })
    operations.sort(key=lambda o: o["op"])
    return operations


def _subject_field(binding: _Binding, operations: list[dict[str, Any]]) -> str | None:
    """The body field that is the only one every op takes, if there is one."""
    alone = all(list(row["body_args"].values()) == [binding.first] for row in operations)
    return binding.first if alone else None


@lru_cache(maxsize=None)
def _vocabulary(slug: str) -> dict[str, Any]:
    """What GET /vyos/operations/<slug> returns beside the name; it only changes with the code."""
    binding = _BINDINGS.get(slug, _Binding())
    operations = describe_batch_builder(_BUILDER_REGISTRY[slug], binding)
    packed = any(len(row["value_args"]) > 1 for row in operations)
    return {
        "subject_field": _subject_field(binding, operations),
        "value_separator": binding.separator if packed else None,
        "operations": operations,
    }


@router.get("")
async def list_discoverable_features(request: Request) -> dict[str, Any]:
    """List the features whose batch operation vocabulary can be introspected."""
    return {"features": sorted(_BUILDER_REGISTRY)}


@router.get("/{feature:path}")
async def get_feature_operations(feature: str, request: Request) -> dict[str, Any]:
    """Return the batch operation vocabulary for a single feature.

    Of each op, ``args`` are the builder's parameters:

    - ``body_args``: the parameters the handler fills from the request body,
      each with the path of its field (``groups[].interface`` is a field of
      the group the op is in, ``operations[].device`` one of the op itself).
    - ``override_args``: body arguments the op may also carry itself, each
      with the path of that field; it then replaces the request's.
    - ``value_args``: the parameters the op's ``value`` fills, in this order.
      With none, the op takes no ``value``.
    - ``optional_args``: the last of the ``value_args`` that some values of the
      op go without (a DHCP option that is a flag has no value).
    - ``body_values``: body fields that must hold this value for the op.
    - ``operations_field``: the list of the request body the op is sent in.

    ``value_separator`` joins the values of an op with several ``value_args``;
    it is null when no op of the feature has more than one. The last value may
    contain the separator.

    ``subject_field`` is the body field that fills the first argument of every
    op when that is the only argument taken from the body, else null.

    Fields the request needs whatever its ops are in the OpenAPI schema of
    ``POST /vyos/<feature>/batch``.
    """
    slug = feature.strip("/")
    if slug not in _BUILDER_REGISTRY:
        raise HTTPException(
            status_code=404,
            detail=f"No operation vocabulary for feature '{feature}'.",
        )
    return {"feature": feature, **_vocabulary(slug)}
