"""The firewall of the first-run router setup (#2176): the rules, and the ways to hang them up.

"Simple" puts them on the input and forward filters; "zones" puts the same
rules in one ruleset per pair of zones. IPv4 and IPv6 get the same shape.

What passes for connections that are let in already differs by version. The
offload of the global state policy exists where the global options mapper has
it, and there that policy does it for every chain. A router without it gets
the state rules in every chain: its forward filter jumps to the global policy
first, so a rule that offloads would never be reached behind one. An accept
in the forward filter does not end the zones' own chains, so with zones each
ruleset holds the state rules as well.
"""

from dataclasses import dataclass
from typing import Any, Dict, Iterable, List, Optional, Sequence, Set, Tuple, cast

import wan_access
from vyos_builders.firewall.family_batch_builder import FirewallFamilyBatchBuilder
from vyos_builders.firewall.flowtables_batch_builder import FlowtablesBatchBuilder
from vyos_builders.firewall.zones_batch_builder import FirewallZonesBatchBuilder
from vyos_builders.firewall_global_options.firewall_global_options_batch_builder import (
    FirewallGlobalOptionsBatchBuilder,
)
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.firewall_global_options.firewall_global_options import FirewallGlobalOptionsMapper

Operations = List[Dict[str, Any]]
Config = Dict[str, Any]

IPV4, IPV6 = FAMILIES = wan_access.FAMILIES
FLOWTABLE = "FT-SETUP"
RULE_STEP = 10
PING_RATE = "5/second"

LAN, WAN, LOCAL, STACK = "LAN", "WAN", "LOCAL", "VYMANAGER"

# What neighbour discovery, router advertisements and path MTU discovery need (RFC 4890, 4.4.1).
_ICMPV6_TYPES = (
    "nd-router-solicit", "nd-router-advert", "nd-neighbor-solicit", "nd-neighbor-advert",
    "packet-too-big", "destination-unreachable", "time-exceeded", "parameter-problem",
)


@dataclass(frozen=True)
class Network:
    """What the rules name. ``stack`` is the interface of an appliance's own containers, None elsewhere."""

    wan: str
    lan: str
    # The API port and the SSH ports.
    management_ports: Sequence[str]
    # The families whose group ``wan_access.GROUP`` holds someone who keeps access from anywhere.
    group_families: Set[str]
    ipv6: bool
    stack: Optional[str] = None


@dataclass(frozen=True)
class _Rule:
    description: str
    action: str = "accept"
    inbound: str = ""
    outbound: str = ""
    protocol: str = ""
    port: str = ""
    icmp: str = ""
    limit: str = ""
    destination: str = ""
    # Only connections a destination NAT rule sent here.
    published: bool = False
    states: Tuple[str, ...] = ()
    group: bool = False


def own_firewall(config: Config) -> bool:
    """Whether the router filters already: groups, the WAN limit's rules and global options other than a state policy do not count."""
    firewall = config.get("firewall")
    if not isinstance(firewall, dict):
        return False
    options = firewall.get("global-options")
    if isinstance(options, dict) and options.get("state-policy"):
        return True
    limit = wan_access.own_rules(config)
    for name, node in firewall.items():
        if name in ("group", "global-options") or not node:
            continue
        if name not in FAMILIES or not isinstance(node, dict) or set(node) != {wan_access.CHAIN}:
            return True
        chain = (node[wan_access.CHAIN] or {}).get("filter") or {}
        if set(chain) - {"rule"} or len(chain.get("rule") or {}) != len(limit[name]):
            return True
    return False


def _has_global_offload(version: str) -> bool:
    mapper = cast(
        FirewallGlobalOptionsMapper, CommandMapperRegistry.get_mapper("firewall_global_options", version),
    )
    return "state-policy offload" in mapper.versioned_nodes()


_STATES = (
    _Rule("Connections let in already", states=("established", "related")),
    _Rule("Packets of no connection", action="drop", states=("invalid",)),
)
_OFFLOAD = _Rule("Offload connections let in already", action="offload", states=("established", "related"))


def _discovery(family: str) -> List[_Rule]:
    if family == IPV4:
        return []
    return [_Rule(f"IPv6 {name}", protocol="ipv6-icmp", icmp=name) for name in _ICMPV6_TYPES]


def _ping(family: str, description: str, limit: str = "") -> _Rule:
    return _Rule(
        description, protocol="icmp" if family == IPV4 else "ipv6-icmp", icmp="echo-request", limit=limit,
    )


def _management(network: Network, family: str) -> List[_Rule]:
    """The addresses that keep access to the API and SSH wherever they come from."""
    if family not in network.group_families:
        return []
    ports = ",".join(network.management_ports)
    return [_Rule(wan_access.ACCEPT_DESCRIPTION, protocol="tcp", port=ports, group=True)]


def _from_lan(network: Network, family: str) -> List[_Rule]:
    rules = [
        _Rule("API and SSH from the LAN", protocol="tcp", port=",".join(network.management_ports)),
        _Rule("DNS from the LAN", protocol="tcp_udp", port="53"),
    ]
    if family == IPV4:
        rules.append(_Rule("DHCP from the LAN", protocol="udp", port="67"))
    return [*rules, _ping(family, "Ping from the LAN")]


def _from_wan(network: Network, family: str) -> List[_Rule]:
    rules = [_ping(family, "Ping from the WAN", PING_RATE)]
    if family == IPV6 and network.ipv6:
        # They come to the link-local address, which nobody beyond the provider's link can send to.
        # The provider's server may answer from any address of its own.
        rules.append(_Rule("DHCPv6 replies from the WAN", protocol="udp", port="546", destination="fe80::/10"))
    return rules


def _on(rules: Iterable[_Rule], inbound: str) -> List[_Rule]:
    return [_Rule(**{**vars(rule), "inbound": inbound}) for rule in rules]


def _write(builder: FirewallFamilyBatchBuilder, chain: str, rules: Sequence[_Rule], custom: bool = False) -> None:
    for number, rule in enumerate(rules, 1):
        at = (chain, number * RULE_STEP)
        builder.set_rule_description(*at, rule.description, custom)
        builder.set_rule_action(*at, rule.action, custom)
        if rule.action == "offload":
            builder.set_rule_offload_target(*at, FLOWTABLE, custom)
        for state in rule.states:
            getattr(builder, f"set_rule_state_{state}")(*at, custom)
        if rule.inbound:
            builder.set_rule_inbound_interface_name(*at, rule.inbound, custom)
        if rule.outbound:
            builder.set_rule_outbound_interface_name(*at, rule.outbound, custom)
        if rule.protocol:
            builder.set_rule_protocol(*at, rule.protocol, custom)
        if rule.port:
            builder.set_rule_destination_port(*at, rule.port, custom)
        if rule.icmp:
            builder.set_rule_icmp_type_name(*at, rule.icmp, custom)
        if rule.destination:
            builder.set_rule_destination_address(*at, rule.destination, custom)
        if rule.published:
            builder.set_rule_connection_status_nat(*at, "destination", custom)
        if rule.limit:
            builder.set_rule_limit_rate(*at, rule.limit, custom)
        if rule.group:
            builder.set_rule_source_group_address(*at, wan_access.GROUP, custom)


def _simple(builder: FirewallFamilyBatchBuilder, network: Network, states: Sequence[_Rule]) -> None:
    family = builder.family
    to_router = [
        *states,
        _Rule("The router itself", inbound="lo"),
        *_management(network, family),
        *_discovery(family),
        *_on(_from_lan(network, family), network.lan),
        *_on(_from_wan(network, family), network.wan),
    ]
    through = [
        *([_OFFLOAD] if states else []),
        *states,
        _Rule("LAN to WAN", inbound=network.lan, outbound=network.wan),
    ]
    if network.stack:
        to_router.append(_Rule("VyManager on this router", inbound=network.stack))
        through += [
            _Rule("VyManager on this router", inbound=network.stack),
            # What the installer publishes, not the database and the other ports beside it.
            _Rule(
                "LAN to VyManager on this router", inbound=network.lan, outbound=network.stack, protocol="tcp",
                published=True,
            ),
        ]
    for chain, rules in (("input", to_router), ("forward", through)):
        builder.set_base_chain_default_action(chain, "drop")
        _write(builder, chain, rules)


def _rulesets(network: Network, family: str) -> Dict[Tuple[str, str], Optional[List[_Rule]]]:
    """The rules from one zone to another, None for all of it; a pair that is not named is dropped."""
    everything = _Rule("Everything")
    pairs: Dict[Tuple[str, str], Optional[List[_Rule]]] = {
        (LAN, WAN): [everything],
        (WAN, LAN): [],
        (LAN, LOCAL): [*_management(network, family), *_discovery(family), *_from_lan(network, family)],
        (WAN, LOCAL): [*_management(network, family), *_discovery(family), *_from_wan(network, family)],
        (LOCAL, LAN): None,
        (LOCAL, WAN): None,
    }
    if network.stack:
        pairs.update({
            (STACK, LOCAL): None, (STACK, WAN): None, (STACK, LAN): None, (LOCAL, STACK): None,
            (WAN, STACK): [],  # the answers to what the containers ask of the internet
            (LAN, STACK): [_Rule("VyManager page and API", protocol="tcp", published=True)],
        })
    return pairs


def _zoned(builder: FirewallFamilyBatchBuilder, network: Network, states: Sequence[_Rule]) -> None:
    if states:
        _write(builder, "forward", [_OFFLOAD])
    for (source, target), rules in _rulesets(network, builder.family).items():
        name = f"{source}-{target}"
        builder.set_custom_chain_default_action(name, "accept" if rules is None else "drop")
        _write(builder, name, [] if rules is None else [*states, *rules], custom=True)


def _zones(version: str, network: Network) -> Operations:
    builder = FirewallZonesBatchBuilder(version)
    members = {LAN: network.lan, WAN: network.wan, **({STACK: network.stack} if network.stack else {})}
    for zone in (*members, LOCAL):
        builder.set_zone_default_action(zone, "drop")
        if zone == LOCAL:
            builder.set_zone_local_zone(zone)
        else:
            builder.set_zone_interface(zone, members[zone])
    for source, target in _rulesets(network, IPV4):
        builder.set_zone_from_firewall_name(target, source, f"{source}-{target}")
        builder.set_zone_from_firewall_ipv6_name(target, source, f"{source}-{target}")
    return builder.get_operations()


def filter_operations(config: Config, version: str, network: Network, zones: bool) -> Operations:
    """The filter itself, in place of the WAN limit's rules: those would let nobody else in, also not on a LAN there."""
    states = () if _has_global_offload(version) else _STATES
    found: Operations = []
    for family, numbers in wan_access.own_rules(config).items():
        builder = FirewallFamilyBatchBuilder(version, family)
        for number in numbers:
            builder.delete_base_chain_rule(wan_access.CHAIN, number)
        (_zoned if zones else _simple)(builder, network, states)
        found += builder.get_operations()
    if zones:
        found += _zones(version, network)
    return found


def offload_operations(version: str, ports: Sequence[str], hardware: bool) -> Operations:
    """The flowtable on the physical ports, and the global state policy that fills it where the router has that.

    The ports, not a VLAN or PPPoE interface on them: the kernel finds the
    port under those by itself, and a flowtable that names an interface that
    is not up fails the whole firewall at boot.
    """
    flowtable = FlowtablesBatchBuilder(version)
    for port in ports:
        flowtable.set_flowtable_interface(FLOWTABLE, port)
    flowtable.set_flowtable_offload(FLOWTABLE, "hardware" if hardware else "software")
    if not _has_global_offload(version):
        return flowtable.get_operations()
    options = FirewallGlobalOptionsBatchBuilder(version)
    options.set_state_policy_established_action("accept")
    options.set_state_policy_related_action("accept")
    options.set_state_policy_invalid_action("drop")
    options.set_state_policy_offload_target(FLOWTABLE)
    return [*flowtable.get_operations(), *options.get_operations()]
