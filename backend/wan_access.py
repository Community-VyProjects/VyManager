"""The firewall change that limits a router's API and SSH ports on its WAN to VyManager (#2170).

One of the changes ``router_access`` offers. On the WAN interface the user
picks, the API port and the SSH ports accept the addresses the user lists
(VyManager's own and any extra) and drop everyone else, for IPv4 and IPv6. In
a family whose input filter already drops by default there is only the accept
rule, unless another rule there lets someone else in. Every other interface
is left as it is.

The addresses are members of the group ``GROUP`` (one per family), so they can
be changed later without touching the rules. The rules go before every rule
the input filter has: a rule further up that accepts the ports would leave
them open.

This module decides and builds operations; reading, staging and committing
are ``router_access``'s.
"""

import ipaddress
import logging
from dataclasses import dataclass
from typing import Any, Dict, Iterator, List, NamedTuple, Optional, Sequence, Set, Tuple, Union, cast

import requests

from commit_confirm_state import supports_commit_confirm
from interface_show import InterfaceName
from system_connections import parse_established
from vyos_builders.firewall.family_batch_builder import FirewallFamilyBatchBuilder
from vyos_builders.firewall.groups_batch_builder import FirewallGroupsBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.firewall.groups import FirewallGroupsMapper
from vyos_mappers.https import HTTPSMapper
from vyos_mappers.ssh import SSHMapper
from vyos_mappers.system.connections import SystemConnectionsMapper
from vyos_service import VyOSService

logger = logging.getLogger(__name__)

# The names the docs page on hosted routers uses, so rules made by hand from it are found again.
GROUP = "VYMANAGER"
ACCEPT_DESCRIPTION = "VyManager API and SSH"
DROP_DESCRIPTION = "Nobody else on the WAN"

CHAIN = "input"
FAMILIES = ("ipv4", "ipv6")
# The first rule number in an input filter that has no rule.
FIRST_RULE = 10
DEFAULT_API_PORT = "443"
DEFAULT_SSH_PORT = "22"
# The interface types a WAN can be on. Tunnels, loopbacks and dummies are none.
WAN_TYPES = frozenset({
    "bonding", "bridge", "ethernet", "macsec", "pppoe", "pseudo-ethernet", "sstpc", "wireless", "wwan",
})

# Why the change cannot be made as asked: reason codes, as those of ``router_access``.
INTERFACE = "wan_interface"
NO_ROOM = "wan_no_room"
CUT_OFF = "wan_cut_off"
SOURCE_UNKNOWN = "wan_source_unknown"

Operations = List[Dict[str, Any]]
Config = Dict[str, Any]


class Refusal(NamedTuple):
    reason: str
    detail: Optional[str] = None


@dataclass(frozen=True)
class Limit:
    """What the user asked for: the WAN interface and the addresses that keep access, as ``normalized`` writes them."""

    interface: str
    addresses: Tuple[str, ...]


def normalized(address: str) -> str:
    """One IPv4 or IPv6 address as the router writes it; ValueError for anything else."""
    parsed = ipaddress.ip_address(address.strip())
    if isinstance(parsed, ipaddress.IPv6Address):
        if parsed.scope_id is not None:
            raise ValueError("an address with a zone cannot be a group member")
        if parsed.ipv4_mapped is not None:
            parsed = parsed.ipv4_mapped
    if parsed.is_unspecified or parsed.is_multicast:
        raise ValueError("not the address of a host")
    return str(parsed)


def _family_of(address: str) -> str:
    return "ipv6" if ":" in address else "ipv4"


# ============================================================================
# The router's interfaces
# ============================================================================

def as_dict(node: Any) -> Dict[str, Any]:
    return node if isinstance(node, dict) else {}


def as_values(leaf: Any) -> List[str]:
    if leaf is None:
        return []
    return [str(value) for value in leaf] if isinstance(leaf, (list, dict)) else [str(leaf)]


def _with_vlans(name: str, node: Dict[str, Any]) -> Iterator[Tuple[str, Dict[str, Any]]]:
    yield name, node
    for kind in ("vif", "vif-s", "vif-c"):
        for vlan, child in as_dict(node.get(kind)).items():
            yield from _with_vlans(f"{name}.{vlan}", as_dict(child))


def _interfaces(config: Config) -> Iterator[Tuple[str, str, Dict[str, Any]]]:
    """Every configured interface and VLAN, with the type it is configured under and its node."""
    for kind, named in as_dict(config.get("interfaces")).items():
        for name, node in as_dict(named).items():
            for full_name, full_node in _with_vlans(name, as_dict(node)):
                yield kind, full_name, full_node


def bridge_and_bond_members(config: Config) -> Set[str]:
    return {
        member
        for kind, _name, node in _interfaces(config) if kind in ("bridge", "bonding")
        for member in as_values(as_dict(node.get("member")).get("interface"))
    }


def interfaces(config: Config) -> List[InterfaceName]:
    """The interfaces a rule on arriving traffic can name as the WAN.

    Not one in a VRF, where the input filter sees the VRF's own device, nor a
    member of a bridge or bond or the port under a PPPoE, where it sees that
    one.
    """
    every = list(_interfaces(config))
    members = bridge_and_bond_members(config)
    for kind, _name, node in every:
        if kind == "pppoe":
            members.update(as_values(node.get("source-interface")))
    return sorted(
        (
            InterfaceName(name=name, type=kind, description=node.get("description") or None)
            for kind, name, node in every
            if kind in WAN_TYPES and "vrf" not in node and name not in members
        ),
        key=lambda interface: interface.name,
    )


def _api_port(config: Config, version: str) -> str:
    https = cast(HTTPSMapper, CommandMapperRegistry.get_mapper("https", version)).parse_config(config)
    return str(https["port"] or DEFAULT_API_PORT)


def management_ports(config: Config, version: str) -> List[str]:
    """The API port, then the SSH ports, as the router listens on them."""
    ssh = cast(SSHMapper, CommandMapperRegistry.get_mapper("ssh", version)).parse_config(config)
    return list(dict.fromkeys([_api_port(config, version), *(ssh["ports"] or [DEFAULT_SSH_PORT])]))


class ApiConnection(NamedTuple):
    """The two ends of VyManager's API connection as the router sees them; None for one that is not known."""

    source: Optional[str] = None
    # The router's own address it goes to.
    reached: Optional[str] = None


def source_of(service: VyOSService, config: Config) -> Optional[str]:
    """The address the router sees this very API connection come from (``api_connection``)."""
    return api_connection(service, config).source


def api_connection(service: VyOSService, config: Config) -> ApiConnection:
    """The addresses this very API connection runs between.

    The router lists its connections while it answers the call, so the one
    the call runs on is among those on the API port. An end is known when it
    is the same on all of them and shown in full. Waits for the router.
    """
    version = service.get_version()
    mapper = cast(SystemConnectionsMapper, CommandMapperRegistry.get_mapper("system_connections", version))
    try:
        response = service.device.show(path=mapper.get_connections_show_path())
    except requests.exceptions.RequestException as exc:
        logger.warning(
            "Connections of the router of instance %s could not be read: %s",
            service.config.instance_id, type(exc).__name__,
        )
        return ApiConnection()
    if response.status != 200 or response.error or not isinstance(response.result, str):
        return ApiConnection()
    port = _api_port(config, version)
    connections = [found for found in parse_established(response.result) if found.local_port == port]
    return ApiConnection(
        _only({found.remote_address for found in connections}), _only({found.local_address for found in connections}),
    )


def _only(addresses: Set[Optional[str]]) -> Optional[str]:
    return addresses.pop() if len(addresses) == 1 else None


# ============================================================================
# The router's firewall
# ============================================================================

# The leaves of a rule that do not narrow what it matches, and those _Rule reads. A rule with any
# other leaf matches some packets only, also when it is one a later VyOS adds.
_READ_LEAVES = frozenset({
    "action", "description", "destination", "disable", "inbound-interface", "last-used", "log", "log-options",
    "protocol", "source", "state",
})
_TCP = frozenset({"", "6", "all", "tcp", "tcp_udp"})
_CLOSING = frozenset({"drop", "reject"})
_FROM_GROUP = {"group": {"address-group": GROUP}}


def _port_range(text: str) -> Optional[Tuple[int, int]]:
    """A port or range of a rule; None for a service name or a negated port."""
    first, _, last = text.strip().partition("-")
    try:
        return int(first), int(last or first)
    except ValueError:
        return None


class _Rule:
    """One rule of an input filter as the router holds it, asked about new TCP connections."""

    def __init__(self, number: str, node: Dict[str, Any]):
        self.number = int(number)
        self.enabled = "disable" not in node
        self.action = str(node.get("action") or "")
        self._source = node.get("source") or None
        self._states = as_values(node.get("state"))
        self._protocol = str(node.get("protocol") or "")
        self._inbound = as_dict(node.get("inbound-interface"))
        self._destination = as_dict(node.get("destination"))
        # Nothing but the source, the interface, the protocol and the port narrows it.
        self._plain = (
            set(node) <= _READ_LEAVES and not self._states
            and set(self._inbound) <= {"name"} and set(self._destination) <= {"port"}
        )

    def _covers(self, interface: str, ports: Sequence[str]) -> bool:
        """Whether it matches every new connection to all of the ports on that interface, its source aside."""
        if not self._plain or self._protocol not in _TCP or self._inbound.get("name", interface) != interface:
            return False
        if "port" not in self._destination:
            return True
        ranges = [_port_range(part) for part in str(self._destination["port"]).split(",")]
        return all(any(found and found[0] <= int(port) <= found[1] for found in ranges) for port in ports)

    def accepts_group(self, interface: str, ports: Sequence[str]) -> bool:
        return self.action == "accept" and self._source == _FROM_GROUP and self._covers(interface, ports)

    def closes(self, interface: str, ports: Sequence[str]) -> bool:
        return self.action in _CLOSING and self._source is None and self._covers(interface, ports)

    def may_open(self, interface: str, ports: Sequence[str]) -> bool:
        """Whether it may let someone reach one of the ports there. What cannot be told counts as yes."""
        if self.action in _CLOSING or self.action == "continue" or (self._states and "new" not in self._states):
            return False
        if self._protocol not in _TCP and not self._protocol.startswith("!"):
            return False
        name = str(self._inbound.get("name") or interface)
        if name != interface and not name.startswith("!") and "*" not in name:
            return False
        if "port" not in self._destination:
            return True
        ranges = [_port_range(part) for part in str(self._destination["port"]).split(",")]
        return any(found is None or found[0] <= int(port) <= found[1] for found in ranges for port in ports)


@dataclass(frozen=True)
class _Family:
    """One address family of the router's firewall, as far as the change reads it."""

    name: str
    # The input filter drops what no rule matches.
    drops_by_default: bool
    # The rules in force, in their order, and the lowest number in use (a disabled rule holds one too).
    rules: List[_Rule]
    first_number: Optional[int]
    # The members of the group that are one address: as ``normalized`` writes them, to the router's own spelling.
    members: Dict[str, str]
    # The group holds more: address ranges or another group. The user's list does not show them, so they are left.
    has_others: bool

    def lets_in(self, listed: Sequence[str]) -> bool:
        """Whether the group lets someone in once ``listed`` are its single addresses."""
        return bool(listed) or self.has_others

    def limited_on(self, interface: str, ports: Sequence[str], lets_in: bool) -> bool:
        """Whether the ports are limited there: with ``lets_in`` to the group's members, else closed to everyone."""
        accepted = not lets_in
        for rule in self.rules:
            if rule.accepts_group(interface, ports):
                accepted = True
            elif rule.closes(interface, ports):
                return accepted
            elif rule.may_open(interface, ports):
                return False
        return accepted and self.drops_by_default

    def needs_drop(self, interface: str, ports: Sequence[str]) -> bool:
        """Whether an accept rule before all others leaves the ports open to someone else."""
        return not self.drops_by_default or any(
            rule.may_open(interface, ports) and not rule.accepts_group(interface, ports) for rule in self.rules
        )


def _input_filter(config: Config, family: str) -> Dict[str, Any]:
    return as_dict(as_dict(as_dict(as_dict(config.get("firewall")).get(family)).get(CHAIN)).get("filter"))


def _families(config: Config, version: str) -> List[_Family]:
    groups = cast(
        FirewallGroupsMapper, CommandMapperRegistry.get_mapper("firewall_groups", version),
    ).parse_config(config)
    found = []
    for family, key in zip(FAMILIES, ("address_groups", "ipv6_address_groups")):
        # Read as the router holds it: _Rule has to see every leaf of a rule, also one no parser knows.
        chain = _input_filter(config, family)
        rules = sorted(
            (_Rule(number, as_dict(node)) for number, node in as_dict(chain.get("rule")).items()),
            key=lambda rule: rule.number,
        )
        group = next((group for group in groups[key] if group["name"] == GROUP), {"members": [], "included_groups": []})
        members: Dict[str, str] = {}
        has_others = bool(group["included_groups"])
        for member in group["members"]:
            try:
                members[normalized(member)] = member
            except ValueError:
                has_others = True
        found.append(_Family(
            family, chain.get("default-action") == "drop", [rule for rule in rules if rule.enabled],
            rules[0].number if rules else None, members, has_others,
        ))
    return found


def limited_on(config: Config, version: str) -> List[str]:
    """The interfaces on which the ports are limited to the group's members already."""
    families = _families(config, version)
    ports = management_ports(config, version)
    if not any(family.lets_in(list(family.members)) for family in families):
        return []
    return [
        interface.name for interface in interfaces(config)
        if all(family.limited_on(interface.name, ports, family.lets_in(list(family.members))) for family in families)
    ]


def lets_in(config: Config, version: str) -> Set[str]:
    """The families whose group ``GROUP`` holds someone."""
    return {family.name for family in _families(config, version) if family.lets_in(list(family.members))}


def group_operations(config: Config, version: str, added: str) -> Operations:
    """What adds one address to the group and leaves the others in it; nothing when it is a member."""
    family = next(family for family in _families(config, version) if family.name == _family_of(added))
    return _group_operations(version, family, [*family.members, *([added] if added not in family.members else [])])


def own_rules(config: Config) -> Dict[str, List[int]]:
    """The input filter rules that carry the limit's own descriptions, by family."""
    return {
        family: sorted(
            int(number) for number, node in as_dict(_input_filter(config, family).get("rule")).items()
            if as_dict(node).get("description") in (ACCEPT_DESCRIPTION, DROP_DESCRIPTION)
        )
        for family in FAMILIES
    }


def addresses(config: Config, version: str, source: Optional[str]) -> List[str]:
    """The addresses to start the user's list from: the group's members, and VyManager's when it is known."""
    listed = [member for family in _families(config, version) for member in family.members]
    if source is not None and source not in listed:
        listed.append(source)
    return listed


def refusal(config: Config, version: str, limit: Limit, source: Optional[str]) -> Optional[Refusal]:
    """Why this limit is not set, or None.

    VyManager must not lock itself out. When the router says where VyManager
    comes from, that address has to be listed, also when it seems to be on the
    LAN: the config does not tell on which interface its traffic arrives.
    When the router does not say, the commit's rollback timer is what takes a
    wrong list back, so a VyOS version without one is refused.
    """
    if limit.interface not in {interface.name for interface in interfaces(config)}:
        return Refusal(INTERFACE)
    if source is None:
        return None if supports_commit_confirm(version) else Refusal(SOURCE_UNKNOWN)
    return None if source in limit.addresses else Refusal(CUT_OFF, source)


def _group_operations(version: str, family: _Family, listed: Sequence[str]) -> Operations:
    """Make the group's single addresses the listed ones."""
    builder = FirewallGroupsBatchBuilder(version)
    for address in listed:
        if address not in family.members:
            if family.name == "ipv4":
                builder.set_address_group_address(GROUP, address)
            else:
                builder.set_ipv6_address_group_address(GROUP, address)
    for address, member in family.members.items():
        if address not in listed:
            if family.name == "ipv4":
                builder.delete_address_group_address(GROUP, member)
            else:
                builder.delete_ipv6_address_group_address(GROUP, member)
    return builder.get_operations()


def _rule_operations(
    version: str, family: _Family, limit: Limit, ports: Sequence[str], lets_in: bool,
) -> Union[Operations, Refusal]:
    actions = ([("accept", ACCEPT_DESCRIPTION)] if lets_in else []) + (
        [("drop", DROP_DESCRIPTION)] if family.needs_drop(limit.interface, ports) else []
    )
    if not actions or family.limited_on(limit.interface, ports, lets_in):
        return []
    first = FIRST_RULE if family.first_number is None else family.first_number - len(actions)
    if first < 1:
        return Refusal(NO_ROOM, f"firewall {family.name} {CHAIN} filter")
    builder = FirewallFamilyBatchBuilder(version, family.name)
    for number, (action, description) in enumerate(actions, first):
        builder.set_rule_description(CHAIN, number, description)
        builder.set_rule_action(CHAIN, number, action)
        builder.set_rule_inbound_interface_name(CHAIN, number, limit.interface)
        builder.set_rule_protocol(CHAIN, number, "tcp")
        builder.set_rule_destination_port(CHAIN, number, ",".join(ports))
        if action == "accept":
            builder.set_rule_source_group_address(CHAIN, number, GROUP)
    return builder.get_operations()


def operations(config: Config, version: str, limit: Limit, source: Optional[str]) -> Union[Operations, Refusal]:
    """What limits the ports as asked, given the router's config; nothing when it already does."""
    refused = refusal(config, version, limit, source)
    if refused is not None:
        return refused
    ports = management_ports(config, version)
    found: Operations = []
    for family in _families(config, version):
        listed = [address for address in limit.addresses if _family_of(address) == family.name]
        found += _group_operations(version, family, listed)
        rules = _rule_operations(version, family, limit, ports, family.lets_in(listed))
        if isinstance(rules, Refusal):
            return rules
        found += rules
    return found
