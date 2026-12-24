"""The first-run setup of a router (#2176): when it is offered, and what one choice of the user sends.

It takes a router that routes nothing yet to one with a WAN, a LAN with DHCP
and DNS, NAT and a firewall, as one change. It is offered while the router
has at least two free ports and no firewall, no NAT and no DHCP server of its
own; on an appliance the rules with which the installer publishes VyManager
and the DHCP server it gives a new home network do not count.

This module decides and builds operations with the features' own builders.
Reading, staging and committing are ``router_access``'s.
"""

import re
from dataclasses import dataclass
from enum import Enum
from ipaddress import IPv4Interface, IPv4Network, ip_address, ip_interface
from typing import Any, Dict, FrozenSet, List, NamedTuple, Optional, Sequence, Set, Tuple, Union, cast

import requests

import router_setup_firewall as firewall
import wan_access
from appliance_mode import STACK_NETWORK_NAME, is_appliance
from commit_confirm_state import supports_commit_confirm
from interface_show import parse_connected_interfaces, parse_interface_addresses, parse_offload_settings
from rbac_permissions import FeatureGroup
from vyos_builders.dhcp_server.dhcp_server_batch_builder import DHCPServerBatchBuilder
from vyos_builders.dns_forwarding.dns_forwarding_batch_builder import DNSForwardingBatchBuilder
from vyos_builders.interfaces.ethernet import EthernetInterfaceBuilderMixin
from vyos_builders.interfaces.pppoe import PppoeInterfaceBuilderMixin
from vyos_builders.nat.nat_batch_builder import NATBatchBuilder
from vyos_builders.ntp.ntp_batch_builder import NTPBatchBuilder
from vyos_builders.router_advert.router_advert_batch_builder import RouterAdvertBatchBuilder
from vyos_builders.static_routes.static_routes_batch_builder import StaticRoutesBatchBuilder
from vyos_builders.system.system_batch_builder import GLOBAL_ITEM, SystemBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.dhcp_server.dhcp_server import DHCPServerMapper
from vyos_mappers.interfaces.catalog import InterfaceCatalogMapper
from vyos_mappers.nat.nat import NATMapper
from vyos_mappers.ntp.ntp import NTPMapper
from vyos_mappers.system.system import SystemMapper
from vyos_service import VyOSService

Operations = List[Dict[str, Any]]
Config = Dict[str, Any]

# The page the staged change is filed under.
FEATURE = "router-setup"
# Every group whose settings the setup may write, and the one that keeps a commit with a rollback timer.
FEATURES: Tuple[FeatureGroup, ...] = (
    FeatureGroup.ETHERNET, FeatureGroup.PPPOE, FeatureGroup.STATIC_ROUTES, FeatureGroup.DHCP,
    FeatureGroup.DNS_FORWARDING, FeatureGroup.ROUTER_ADVERT, FeatureGroup.NAT, FeatureGroup.SYSTEM,
    FeatureGroup.NTP, FeatureGroup.FIREWALL_GROUPS, FeatureGroup.FIREWALL_POLICIES,
    FeatureGroup.FIREWALL_ZONES, FeatureGroup.FIREWALL_GLOBAL_OPTIONS, FeatureGroup.FIREWALL_FLOWTABLES,
    FeatureGroup.CONFIGURATION,
)

DEFAULT_ROUTE = "0.0.0.0/0"
NETWORK_NAME = "LAN"
NAT_RULE = 100
PD_ID = "0"
HW_OFFLOAD = "hw-tc-offload"
# The time servers of VyOS's own default configuration, for a router that has none.
NTP_SERVERS = ("time1.vyos.net", "time2.vyos.net", "time3.vyos.net")
# The rules install-vyos.sh publishes VyManager with: their descriptions there.
INSTALLER_NAT = frozenset({"VyManager UI", "VyManager API"})
# The DHCP server install-vyos.sh gives a new home network: its name there.
INSTALLER_DHCP = "VyManager-LAN"
# The longest DHCP range the setup makes: the lease database of a /16 is nobody's first need.
LARGEST_RANGE = 1000

# Why a choice cannot be set: reason codes, beside those of ``router_access``.
NOT_OFFERED = "not_offered"
WAN_PORT = "wan_port"
LAN_PORT = "lan_port"
LAN_OVERLAP = "lan_overlap"
CUT_OFF = "cut_off"
SOURCE_LAN = "source_lan"
ROUTE_UNSAFE = "route_unsafe"
SOURCE_UNKNOWN = "source_unknown"
UNZONED = "unzoned"
OUTSIDE_ZONES = "outside_zones"
UI_ELSEWHERE = "ui_elsewhere"
NO_HARDWARE_OFFLOAD = "no_hardware_offload"


class Refusal(NamedTuple):
    reason: str
    detail: Optional[str] = None


class WanMode(str, Enum):
    DHCP = "dhcp"
    STATIC = "static"
    PPPOE = "pppoe"


@dataclass(frozen=True)
class Wan:
    port: str
    mode: WanMode
    vlan: Optional[int] = None
    # Of a static WAN.
    address: Optional[IPv4Interface] = None
    gateway: Optional[str] = None
    name_servers: Tuple[str, ...] = ()
    # Of a PPPoE WAN.
    username: str = ""
    password: str = ""
    # The length of the prefix asked of the provider; None: no IPv6.
    prefix_length: Optional[int] = None

    @property
    def link(self) -> str:
        """The port, or the VLAN on it."""
        return self.port if self.vlan is None else f"{self.port}.{self.vlan}"


@dataclass(frozen=True)
class Choice:
    wan: Wan
    lan_port: str
    lan_address: IPv4Interface
    host_name: str
    time_zone: str
    zones: bool = False
    hardware_offload: bool = False


@dataclass(frozen=True)
class Port:
    name: str
    description: Optional[str]
    # As configured (``dhcp`` among them), and as the router has them now.
    configured: List[str]
    addresses: List[str]


@dataclass(frozen=True)
class Router:
    """A router as the setup reads it."""

    config: Config
    version: str
    # Every interface the router has now, with its addresses.
    shown: Dict[str, List[str]]
    # Those whose networks it reaches directly.
    connected: FrozenSet[str]
    connection: wan_access.ApiConnection = wan_access.ApiConnection()


class Section(NamedTuple):
    """One part of the setup, named for the screen it is edited on later."""

    id: str
    operations: Operations


# ============================================================================
# The router as it is
# ============================================================================

def _catalog(version: str) -> InterfaceCatalogMapper:
    return cast(InterfaceCatalogMapper, CommandMapperRegistry.get_mapper("interface_catalog", version))


def _show(service: VyOSService, path: List[str]) -> Optional[str]:
    """The text of an op-mode command; None when the router did not give it. Waits for the router."""
    try:
        response = service.device.show(path=path)
    except requests.exceptions.RequestException:
        return None
    if response.status != 200 or response.error or not isinstance(response.result, str):
        return None
    return response.result


def read_interfaces(service: VyOSService) -> Optional[Tuple[Dict[str, List[str]], FrozenSet[str]]]:
    """``Router.shown`` and ``Router.connected``; None when the router does not say. Waits for the router."""
    text = _show(service, _catalog(service.get_version()).get_summary_show_path())
    return None if text is None else (parse_interface_addresses(text), parse_connected_interfaces(text))


def hardware_offload(service: VyOSService, ports: Sequence[str]) -> Optional[bool]:
    """Whether the driver of each port can offload to hardware; None when the router does not say. Waits for the router."""
    catalog = _catalog(service.get_version())
    shown = [_show(service, catalog.get_ethernet_offload_show_path(port)) for port in ports]
    if any(text is None for text in shown):
        return None
    return all(HW_OFFLOAD in parse_offload_settings(text or "") for text in shown)


def _ethernet(config: Config, name: str) -> Dict[str, Any]:
    return wan_access.as_dict(wan_access.as_dict(wan_access.as_dict(config.get("interfaces")).get("ethernet")).get(name))


def ports(router: Router) -> List[Port]:
    """The physical ports the setup can use: not one in a VRF, a bridge or a bond."""
    configured = wan_access.as_dict(wan_access.as_dict(router.config.get("interfaces")).get("ethernet"))
    names = set(configured) | {name for name in router.shown if re.fullmatch(r"eth\d+", name)}
    names -= wan_access.bridge_and_bond_members(router.config)
    return [
        Port(name, node.get("description") or None, wan_access.as_values(node.get("address")), router.shown.get(name, []))
        for name in sorted(names, key=lambda name: (len(name), name))
        for node in [_ethernet(router.config, name)] if "vrf" not in node
    ]


def _has_nat(config: Config, version: str) -> bool:
    nat = cast(NATMapper, CommandMapperRegistry.get_mapper("nat", version)).parse_config(config)
    published = [
        rule for rule in nat["destination_rules"]
        if not (is_appliance() and rule["description"] in INSTALLER_NAT)
    ]
    if wan_access.as_dict(config.get("nat66")) or wan_access.as_dict(config.get("nat64")):
        return True
    return bool(published or nat["source_rules"] or nat["static_rules"] or wan_access.as_dict(wan_access.as_dict(config.get("nat")).get("cgnat")))


def _has_dhcp_server(config: Config, version: str) -> bool:
    mapper = cast(DHCPServerMapper, CommandMapperRegistry.get_mapper("dhcp_server", version))
    v6 = wan_access.as_dict(config.get("service")).get("dhcpv6-server")
    own = [
        network for network in mapper.parse_config(config).get("shared_networks") or []
        if not (is_appliance() and network["name"] == INSTALLER_DHCP)
    ]
    return bool(own or v6)


def _installer_dhcp(config: Config) -> bool:
    server = wan_access.as_dict(wan_access.as_dict(config.get("service")).get("dhcp-server"))
    return is_appliance() and INSTALLER_DHCP in wan_access.as_dict(server.get("shared-network-name"))


def _stack_network(config: Config) -> Dict[str, Any]:
    return wan_access.as_dict(wan_access.as_dict(wan_access.as_dict(config.get("container")).get("network")).get(STACK_NETWORK_NAME))


def unconfigured(config: Config, version: str) -> bool:
    """Whether the router has no firewall, no NAT and no DHCP server of its own.

    An appliance whose containers are in a VRF is set up by hand already: the
    rules here name interfaces of the default one.
    """
    return not (
        firewall.own_firewall(config) or _has_nat(config, version) or _has_dhcp_server(config, version)
        or (is_appliance() and "vrf" in _stack_network(config))
    )


def offered(router: Router) -> bool:
    return unconfigured(router.config, router.version) and len(ports(router)) > 1


def of_the_setup(name: str) -> bool:
    """Whether an interface is of a kind the setup writes. The addresses of others are for those who may read their pages."""
    return name.startswith(("eth", "pppoe"))


def name_server_addresses(name_servers: Sequence[str]) -> List[str]:
    """The name servers that are addresses: an interface among them stands for those its provider names."""
    found = []
    for server in name_servers:
        try:
            found.append(str(ip_address(server)))
        except ValueError:
            continue
    return found


def _static_default(config: Config) -> Any:
    return wan_access.as_dict(wan_access.as_dict(wan_access.as_dict(wan_access.as_dict(config.get("protocols")).get("static")).get("route"))).get(DEFAULT_ROUTE)


def default_gateway(config: Config) -> Optional[str]:
    """The next hop of the static default route when it has one."""
    gateways = list(wan_access.as_dict(wan_access.as_dict(_static_default(config)).get("next-hop")))
    return gateways[0] if len(gateways) == 1 else None


def _published(config: Config, version: str) -> List[Dict[str, Any]]:
    """The rules the installer publishes VyManager with; none but on an appliance."""
    if not is_appliance():
        return []
    nat = cast(NATMapper, CommandMapperRegistry.get_mapper("nat", version)).parse_config(config)
    return [rule for rule in nat["destination_rules"] if rule["description"] in INSTALLER_NAT]


def published_on(config: Config, version: str) -> Optional[str]:
    """On an appliance the interface the installer publishes VyManager on; None when it does not tell, and elsewhere."""
    found = {wan_access.as_dict(rule["inbound_interface"]).get("name") for rule in _published(config, version)}
    return found.pop() if len(found) == 1 else None


# ============================================================================
# What a choice sends
# ============================================================================

class _Link:
    """The settings of a port, or of one VLAN on it, written with the ethernet builder."""

    def __init__(self, config: Config, version: str, port: str, vlan: Optional[int] = None) -> None:
        self.builder = EthernetInterfaceBuilderMixin(version)
        self._at = (port,) if vlan is None else (port, str(vlan))
        self._kind = "interface" if vlan is None else "vif"
        node = _ethernet(config, port)
        self._present = port in wan_access.as_dict(wan_access.as_dict(config.get("interfaces")).get("ethernet"))
        self.node = node if vlan is None else wan_access.as_dict(wan_access.as_dict(node.get("vif")).get(str(vlan)))

    def _call(self, port_op: str, vlan_op: str, *values: str) -> None:
        getattr(self.builder, port_op if self._kind == "interface" else vlan_op)(*self._at, *values)

    def enable(self) -> None:
        if "disable" in self.node:
            self._call("delete_interface_disable", "delete_vif_disable")

    def create(self) -> None:
        """Put it in the config by itself: a PPPoE link has no other setting."""
        if self._kind == "vif":
            self.builder.set_vif(*self._at)
        elif not self._present:
            self.builder.set_interface(*self._at)

    def address(self, wanted: Optional[str]) -> None:
        """Give it this IPv4 address or ``dhcp`` in place of what it has, None for none. IPv6 addresses stay."""
        present = [value for value in wan_access.as_values(self.node.get("address")) if ":" not in value and value != "dhcpv6"]
        for value in present:
            if value != wanted:
                self._call("delete_interface_address", "delete_vif_address", value)
        if wanted is not None and wanted not in present:
            self._call("set_interface_address", "set_vif_address", wanted)

    def ipv6(self, lan: str, length: int) -> None:
        """Take an address from the provider's router and a prefix from its DHCPv6, with a /64 of it on the LAN."""
        self._call("set_ipv6_address_autoconf", "set_vif_ipv6_address_autoconf")
        self._call("set_dhcpv6_options_pd_length", "set_vif_dhcpv6_options_pd_length", PD_ID, str(length))
        for leaf, value in (("address", "1"), ("sla_id", "0")):
            op = f"dhcpv6_options_pd_interface_{leaf}"
            self._call(f"set_{op}", f"set_vif_{op}", PD_ID, lan, value)


def wan_name(config: Config, wan: Wan) -> str:
    """The interface the internet is on: for PPPoE the one already on that link, else the first free name."""
    if wan.mode is not WanMode.PPPOE:
        return wan.link
    present = wan_access.as_dict(wan_access.as_dict(config.get("interfaces")).get("pppoe"))
    for name, node in present.items():
        if wan_access.as_dict(node).get("source-interface") == wan.link:
            return name
    return next(name for name in (f"pppoe{number}" for number in range(len(present) + 1)) if name not in present)


def _default_route(config: Config, version: str, gateway: Optional[str]) -> Operations:
    """Make the static default route go to this gateway, or take it away for a WAN that brings its own."""
    present = _static_default(config)
    builder = StaticRoutesBatchBuilder(version)
    if gateway is not None and present == {"next-hop": {gateway: {}}}:
        return []
    if present is not None:
        builder.delete_ipv4_route(DEFAULT_ROUTE)
    if gateway is not None:
        builder.set_ipv4_route_next_hop(DEFAULT_ROUTE, gateway)
    return builder.get_operations()


def _wan_operations(router: Router, choice: Choice) -> Operations:
    wan, config, version = choice.wan, router.config, router.version
    port = _Link(config, version, wan.port)
    port.enable()
    link = port
    if wan.vlan is not None:
        port.address(None)
        link = _Link(config, version, wan.port, wan.vlan)
        link.enable()
    if wan.mode is WanMode.PPPOE:
        link.create()
    link.address({WanMode.DHCP: "dhcp", WanMode.STATIC: str(wan.address)}.get(wan.mode))
    found: Operations = port.builder.get_operations()
    if wan.mode is WanMode.PPPOE:
        if link is not port:
            found += link.builder.get_operations()
        return found + _pppoe_operations(config, version, choice)
    if wan.prefix_length is not None:
        link.ipv6(choice.lan_port, wan.prefix_length)
    return link.builder.get_operations() if link is port else [*found, *link.builder.get_operations()]


def _pppoe_operations(config: Config, version: str, choice: Choice) -> Operations:
    wan, name = choice.wan, wan_name(config, choice.wan)
    builder = PppoeInterfaceBuilderMixin(version)
    builder.set_source_interface(name, wan.link)
    builder.set_authentication_username(name, wan.username)
    builder.set_authentication_password(name, wan.password)
    builder.set_ip_adjust_mss(name, "clamp-mss-to-pmtu")
    builder.set_ipv6_adjust_mss(name, "clamp-mss-to-pmtu")
    if "disable" in wan_access.as_dict(wan_access.as_dict(wan_access.as_dict(config.get("interfaces")).get("pppoe")).get(name)):
        builder.delete_interface_disable(name)
    if wan.prefix_length is not None:
        builder.set_ipv6_address_autoconf(name)
        builder.set_dhcpv6_pd_length(name, PD_ID, str(wan.prefix_length))
        builder.set_dhcpv6_pd_interface_address(name, PD_ID, choice.lan_port, "1")
        builder.set_dhcpv6_pd_interface_sla_id(name, PD_ID, choice.lan_port, "0")
    return builder.get_operations()


def _lan_operations(router: Router, choice: Choice) -> Operations:
    link = _Link(router.config, router.version, choice.lan_port)
    link.enable()
    link.address(str(choice.lan_address))
    return link.builder.get_operations()


def dhcp_range(address: IPv4Interface) -> Tuple[str, str]:
    """The addresses handed out: the upper half of the longer side of the router's own, the rest is for fixed ones."""
    network = address.network
    first, last, own = int(network.network_address) + 1, int(network.broadcast_address) - 1, int(address.ip)
    low, high = max(((first, own - 1), (own + 1, last)), key=lambda side: side[1] - side[0])
    start = max(low + (high - low) // 2, high - LARGEST_RANGE + 1)
    return str(ip_address(start)), str(ip_address(high))


def _dhcp_operations(router: Router, choice: Choice) -> Operations:
    lan, subnet = str(choice.lan_address.ip), str(choice.lan_address.network)
    builder = DHCPServerBatchBuilder(router.version)
    mapper = cast(DHCPServerMapper, CommandMapperRegistry.get_mapper("dhcp_server", router.version))
    if _installer_dhcp(router.config):
        builder.delete_shared_network(INSTALLER_DHCP)
    builder.set_shared_network_authoritative(NETWORK_NAME)
    if "subnet-id" in mapper.versioned_nodes():
        builder.set_subnet_subnet_id(NETWORK_NAME, subnet, 1)
    builder.set_subnet_default_router(NETWORK_NAME, subnet, lan)
    builder.set_subnet_name_server(NETWORK_NAME, subnet, lan)
    start, stop = dhcp_range(choice.lan_address)
    builder.set_subnet_range_start(NETWORK_NAME, subnet, "0", start)
    builder.set_subnet_range_stop(NETWORK_NAME, subnet, "0", stop)
    return builder.get_operations()


def _dns_operations(router: Router, choice: Choice) -> Operations:
    """DNS on the LAN address, asked of the router's own name servers (``_system_operations``)."""
    return (
        DNSForwardingBatchBuilder(router.version)
        .set_listen_address(str(choice.lan_address.ip))
        .set_allow_from(str(choice.lan_address.network))
        .set_system()
        .get_operations()
    )


def _nat_operations(router: Router, choice: Choice) -> Operations:
    return (
        NATBatchBuilder(router.version)
        .set_source_rule_description(NAT_RULE, "To the internet")
        .set_source_rule_outbound_interface_name(NAT_RULE, wan_name(router.config, choice.wan))
        .set_source_rule_translation_address(NAT_RULE, "masquerade")
        .get_operations()
    )


def _router_advert_operations(router: Router, choice: Choice) -> Operations:
    """Announce whatever prefix the LAN has: with none from the provider the LAN stays on IPv4."""
    return RouterAdvertBatchBuilder(router.version).set_prefix(choice.lan_port, "::/64").get_operations()


def _system_operations(router: Router, choice: Choice) -> Operations:
    system = cast(SystemMapper, CommandMapperRegistry.get_mapper("system", router.version)).parse_config(router.config)
    builder = SystemBatchBuilder(router.version)
    builder.set_hostname(GLOBAL_ITEM, choice.host_name)
    builder.set_time_zone(GLOBAL_ITEM, choice.time_zone)
    present = system["name_servers"]
    if choice.wan.mode is WanMode.STATIC:
        wanted: Sequence[str] = choice.wan.name_servers
        for server in present:
            if server not in wanted:
                builder.delete_name_server(GLOBAL_ITEM, server)
    else:
        # An interface as name server: those its provider names.
        wanted = [wan_name(router.config, choice.wan)]
    for server in wanted:
        if server not in present:
            builder.add_name_server(GLOBAL_ITEM, server)
    return builder.get_operations()


def _ntp_operations(router: Router) -> Operations:
    if cast(NTPMapper, CommandMapperRegistry.get_mapper("ntp", router.version)).parse_config(router.config)["servers"]:
        return []
    builder = NTPBatchBuilder(router.version)
    for server in NTP_SERVERS:
        builder.set_server(server)
    return builder.get_operations()


# ============================================================================
# Whether a choice can be set
# ============================================================================

def _networks(router: Router, besides: Set[str]) -> List[Tuple[str, IPv4Network]]:
    """The IPv4 networks the router is on now, with the interface each is on."""
    return [
        (name, interface.network)
        for name, addresses in router.shown.items() if name not in besides
        for interface in map(ip_interface, addresses) if isinstance(interface, IPv4Interface)
    ]


def _lan_overlap(router: Router, choice: Choice) -> Optional[Refusal]:
    wan, lan = choice.wan, choice.lan_address.network
    # The WAN port keeps no address of its own beside the new one, unless it goes on with DHCP on the same link.
    besides = {choice.lan_port, "lo", wan.port, wan.link}
    if wan.mode is WanMode.DHCP:
        besides.discard(wan.link)
    networks = _networks(router, besides)
    if wan.address is not None:
        networks.append((wan.link, wan.address.network))
    for name, network in networks:
        if network.overlaps(lan):
            # Another page's interface is named without its network: see ``of_the_setup``.
            return Refusal(LAN_OVERLAP, f"{name}: {network}" if of_the_setup(name) else name)
    return None


def _holder(router: Router) -> Optional[str]:
    """The interface with the address VyManager reaches the router on."""
    return next(
        (
            name for name, addresses in router.shown.items()
            if router.connection.reached in {address.partition("/")[0] for address in addresses}
        ),
        None,
    )


def _cut_off(router: Router, choice: Choice) -> Optional[Refusal]:
    """Why the choice would take away the address or the way VyManager reaches the router on, or None.

    An address VyManager uses has to stay, whatever the version: the commit
    would be sure to lose the router. What cannot be told is left to the
    commit's rollback timer, so a version without one is refused.
    """
    gone = _published_address_gone(router, choice)
    if gone is not None:
        return gone
    source, reached = router.connection
    has_timer = supports_commit_confirm(router.version)
    if source is None or reached is None:
        return None if has_timer else Refusal(SOURCE_UNKNOWN)
    holder = _holder(router)
    # IPv6 addresses stay on their ports, and the setup changes no IPv6 route there is.
    if ":" not in reached:
        if not _keeps(router, choice, holder, reached):
            return Refusal(CUT_OFF, f"{holder}: {reached}")
        way = _way_back(router, choice, source)
        if way is not None:
            return way
    # The zone's member is the interface the internet is on: with PPPoE not the port under it.
    if choice.zones and not is_appliance() and holder not in (choice.lan_port, wan_name(router.config, choice.wan)):
        return Refusal(UNZONED, f"{holder}: {reached}" if holder else reached)
    return None


def _published_address_gone(router: Router, choice: Choice) -> Optional[Refusal]:
    """An appliance's page is published on one address of the LAN port, which has to stay."""
    for rule in _published(router.config, router.version):
        address = wan_access.as_dict(rule["destination"]).get("address")
        if address and ":" not in address and address != str(choice.lan_address.ip):
            return Refusal(CUT_OFF, f"{choice.lan_port}: {address}")
    return None


def _keeps(router: Router, choice: Choice, holder: Optional[str], reached: str) -> bool:
    """Whether the interface keeps the IPv4 address VyManager uses."""
    wan = choice.wan
    if holder == choice.lan_port:
        return reached == str(choice.lan_address.ip)
    if wan.mode is WanMode.PPPOE and holder == wan_name(router.config, wan):
        # Another account restarts the session, which may bring another address.
        return supports_commit_confirm(router.version)
    if holder not in (wan.port, wan.link):
        return True
    if holder != wan.link:
        return False
    if wan.address is not None:
        return reached == str(wan.address.ip)
    link = _Link(router.config, router.version, wan.port, wan.vlan)
    configured = {value.partition("/")[0] for value in wan_access.as_values(link.node.get("address"))}
    # A lease goes on; an address set by hand gives way to DHCP.
    return wan.mode is WanMode.DHCP and reached not in configured


def _connected_networks(router: Router, besides: Set[str]) -> List[Tuple[str, IPv4Network]]:
    return [(name, network) for name, network in _networks(router, besides) if name in router.connected]


def _answers_on(networks: Sequence[Tuple[str, IPv4Network]], source: str) -> Optional[str]:
    """The interface a router on these networks answers a neighbour on; None for a source it has to route to."""
    near = [(network.prefixlen, name) for name, network in networks if ip_address(source) in network]
    return max(near)[1] if near else None


def _networks_after(router: Router, choice: Choice) -> List[Tuple[str, IPv4Network]]:
    """The networks the router is on once the choice is set, as far as that is known: a new lease is not."""
    wan, config = choice.wan, router.config
    found = _connected_networks(router, {choice.lan_port, wan.port, wan.link})
    found.append((choice.lan_port, choice.lan_address.network))
    if wan.address is not None:
        found.append((wan.link, wan.address.network))
    elif wan.mode is WanMode.DHCP:
        by_hand = set(wan_access.as_values(_Link(config, router.version, wan.port, wan.vlan).node.get("address")))
        leased = [address for address in router.shown.get(wan.link, []) if address not in by_hand]
        found += [
            (wan.link, interface.network) for interface in map(ip_interface, leased)
            if isinstance(interface, IPv4Interface) and wan.link in router.connected
        ]
    return found


# What a router that does nothing yet beside its WAN may have set: the parts of the config, the
# kinds of interface, and the settings of a port nothing uses. None of it holds a route, a
# session or an address that a new address on the LAN port could wake.
_FRESH_CONFIG = frozenset({"interfaces", "protocols", "service", "system", "firewall", "pki"})
_FRESH_INTERFACES = frozenset({"ethernet", "loopback"})
_FRESH_PORT = frozenset({
    "hw-id", "mac", "description", "disable", "disable-flow-control", "disable-link-detect", "duplex", "speed", "mtu",
    "offload", "ring-buffer",
})


def _does_nothing_yet(router: Router, lan_port: str) -> bool:
    """Whether the router has nothing set up beside its WAN, and this port is unused."""
    protocols = wan_access.as_dict(router.config.get("protocols"))
    static = wan_access.as_dict(protocols.get("static"))
    return (
        set(router.config) <= _FRESH_CONFIG
        and set(wan_access.as_dict(router.config.get("interfaces"))) <= _FRESH_INTERFACES
        and set(protocols) <= {"static"} and set(static) <= {"route", "route6"}
        and set(wan_access.as_dict(static.get("route"))) <= {DEFAULT_ROUTE}
        and set(_ethernet(router.config, lan_port)) <= _FRESH_PORT
        and not router.shown.get(lan_port)
    )


def _leaves_ipv4_routing(router: Router, choice: Choice) -> bool:
    """Whether the setup sends nothing that could change how the router reaches an IPv4 source beyond its networks.

    Not worked out from what is sent: a route depends on leases, sessions,
    next hops and what is disabled. So the WAN has to stay as it is but for
    IPv6, and the LAN port too, except on a router that does nothing yet.
    """
    wan = [*_wan_operations(router, choice), *_default_route(router.config, router.version, choice.wan.gateway)]
    if any("ipv6" not in operation["path"] and "dhcpv6-options" not in operation["path"] for operation in wan):
        return False
    return not _lan_operations(router, choice) or _does_nothing_yet(router, choice.lan_port)


def _way_back(router: Router, choice: Choice, source: str) -> Optional[Refusal]:
    """Why the router's answers to an IPv4 source would, or on a version without a rollback timer could, go another way."""
    before = _answers_on(_connected_networks(router, set()), source)
    after = _answers_on(_networks_after(router, choice), source)
    # On or off the LAN is sure to lose it, whatever the version. The rest is for the rollback timer.
    if before != after and choice.lan_port in (before, after):
        return Refusal(SOURCE_LAN, source)
    if supports_commit_confirm(router.version):
        return None
    same = before == after and (before is not None or _leaves_ipv4_routing(router, choice))
    return None if same else Refusal(ROUTE_UNSAFE, source)


def _outside_zones(router: Router, choice: Choice) -> Optional[Refusal]:
    """The interfaces with an address that no zone would have as a member.

    A zone's rules are for traffic into it: what the WAN sends to an
    interface in none would be forwarded unfiltered.
    """
    wan = choice.wan
    inside = {choice.lan_port, wan.port, wan.link, wan_name(router.config, wan), f"pod-{STACK_NETWORK_NAME}"}
    left = [
        name for name, addresses in router.shown.items()
        if name not in inside and any(not ip_interface(address).is_loopback for address in addresses)
    ]
    return Refusal(OUTSIDE_ZONES, ", ".join(left)) if choice.zones and left else None


def refusal(router: Router, choice: Choice) -> Optional[Refusal]:
    """Why this choice is not set on this router, or None."""
    if not offered(router):
        return Refusal(NOT_OFFERED)
    names = {port.name for port in ports(router)}
    if choice.wan.port not in names:
        return Refusal(WAN_PORT)
    if choice.lan_port not in names or choice.lan_port == choice.wan.port:
        return Refusal(LAN_PORT)
    published = published_on(router.config, router.version)
    if published is not None and published != choice.lan_port:
        return Refusal(UI_ELSEWHERE, published)
    return _lan_overlap(router, choice) or _cut_off(router, choice) or _outside_zones(router, choice)


def _firewall_operations(router: Router, choice: Choice) -> Operations:
    config, version = router.config, router.version
    source = router.connection.source
    groups: Operations = []
    families = wan_access.lets_in(config, version)
    # One that comes in on the LAN port has the LAN's rules, and an appliance's own containers have theirs.
    if source is not None and not is_appliance() and _holder(router) != choice.lan_port:
        groups = wan_access.group_operations(config, version, source)
        families.add(firewall.IPV6 if ":" in source else firewall.IPV4)
    network = firewall.Network(
        wan=wan_name(config, choice.wan),
        lan=choice.lan_port,
        management_ports=wan_access.management_ports(config, version),
        group_families=families,
        ipv6=choice.wan.prefix_length is not None,
        stack=f"pod-{STACK_NETWORK_NAME}" if is_appliance() else None,
    )
    return [*groups, *firewall.filter_operations(config, version, network, choice.zones)]


def _offload_operations(router: Router, choice: Choice) -> Operations:
    ports_used = (choice.wan.port, choice.lan_port)
    builder = EthernetInterfaceBuilderMixin(router.version)
    if choice.hardware_offload:
        for port in ports_used:
            if HW_OFFLOAD not in wan_access.as_dict(_ethernet(router.config, port).get("offload")):
                builder.set_offload_hw_tc_offload(port)
    return [
        *builder.get_operations(),
        *firewall.offload_operations(router.version, ports_used, choice.hardware_offload),
    ]


def sections(router: Router, choice: Choice) -> Union[List[Section], Refusal]:
    """What this choice sends, part by part, or why it is not set. A part with nothing to send is left out."""
    refused = refusal(router, choice)
    if refused is not None:
        return refused
    found = [
        Section("wan", _wan_operations(router, choice)),
        Section("route", _default_route(router.config, router.version, choice.wan.gateway)),
        Section("lan", _lan_operations(router, choice)),
        Section("dhcp", _dhcp_operations(router, choice)),
        Section("dns", _dns_operations(router, choice)),
        Section("nat", _nat_operations(router, choice)),
        Section("offload", _offload_operations(router, choice)),
        Section("firewall", _firewall_operations(router, choice)),
        Section("ipv6", _router_advert_operations(router, choice) if choice.wan.prefix_length is not None else []),
        Section("system", _system_operations(router, choice)),
        Section("ntp", _ntp_operations(router)),
    ]
    return [section for section in found if section.operations]
