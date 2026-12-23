"""The firewall change that limits a router's API and SSH ports on its WAN to VyManager (#2170).

One of the changes ``router_access`` offers. On the WAN interface the user
picks, the API port and the SSH ports accept the addresses the user lists
(VyManager's own and any extra) and drop everyone else, for IPv4 and IPv6. In
a family whose input filter already drops by default there is only the accept
rule. Every other interface is left as it is.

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
from vyos_builders.firewall.family_batch_builder import FirewallFamilyBatchBuilder
from vyos_builders.firewall.groups_batch_builder import FirewallGroupsBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.firewall.family import FirewallFamilyMapper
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


@dataclass(frozen=True)
class Source:
    """Where the router sees VyManager's API connection come from and arrive; None for what is not known."""

    address: Optional[str] = None
    interface: Optional[str] = None


@dataclass(frozen=True)
class Interface:
    name: str
    type: str
    description: Optional[str]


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

def _dict(node: Any) -> Dict[str, Any]:
    return node if isinstance(node, dict) else {}


def _values(leaf: Any) -> List[str]:
    if leaf is None:
        return []
    return [str(value) for value in leaf] if isinstance(leaf, (list, dict)) else [str(leaf)]


def _with_vlans(name: str, node: Dict[str, Any]) -> Iterator[Tuple[str, Dict[str, Any]]]:
    yield name, node
    for kind in ("vif", "vif-s", "vif-c"):
        for vlan, child in _dict(node.get(kind)).items():
            yield from _with_vlans(f"{name}.{vlan}", _dict(child))


def _interfaces(config: Config) -> Iterator[Tuple[str, str, Dict[str, Any]]]:
    """Every configured interface and VLAN, with the type it is configured under and its node."""
    for kind, named in _dict(config.get("interfaces")).items():
        for name, node in _dict(named).items():
            for full_name, full_node in _with_vlans(name, _dict(node)):
                yield kind, full_name, full_node


def interfaces(config: Config) -> List[Interface]:
    """The interfaces a rule on arriving traffic can name as the WAN.

    Not one in a VRF, where the input filter sees the VRF's own device, nor a
    member of a bridge or bond, where it sees that one.
    """
    every = list(_interfaces(config))
    members: Set[str] = set()
    for kind, _name, node in every:
        if kind in ("bridge", "bonding"):
            members.update(_values(_dict(node.get("member")).get("interface")))
    return sorted(
        (
            Interface(name, kind, node.get("description") or None)
            for kind, name, node in every
            if kind in WAN_TYPES and "vrf" not in node and name not in members
        ),
        key=lambda interface: interface.name,
    )


def _interface_holding(config: Config, address: Optional[str]) -> Optional[str]:
    """The interface with that address in the config; None for one it got from DHCP or PPPoE."""
    if address is None:
        return None
    for _kind, name, node in _interfaces(config):
        for value in _values(node.get("address")):
            try:
                if str(ipaddress.ip_interface(value).ip) == address:
                    return name
            except ValueError:
                continue  # "dhcp", "dhcpv6"
    return None


def _api_port(config: Config, version: str) -> str:
    https = cast(HTTPSMapper, CommandMapperRegistry.get_mapper("https", version)).parse_config(config)
    return str(https["port"] or DEFAULT_API_PORT)


def _ports(config: Config, version: str) -> List[str]:
    """The API port, then the SSH ports, as the router listens on them."""
    ssh = cast(SSHMapper, CommandMapperRegistry.get_mapper("ssh", version)).parse_config(config)
    return list(dict.fromkeys([_api_port(config, version), *(ssh["ports"] or [DEFAULT_SSH_PORT])]))


def source_of(service: VyOSService, config: Config) -> Source:
    """Where the router sees this very API connection come from.

    The router lists its connections while it answers the call, so the one
    the call runs on is among those on the API port. VyManager's address is
    known when they all come from one that is shown in full, and where it
    arrives when they all arrive on one. Waits for the router.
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
        return Source()
    if response.status != 200 or response.error or not isinstance(response.result, str):
        return Source()
    port = _api_port(config, version)
    on_api = [found for found in mapper.parse_established(response.result) if found.local_port == port]
    remote = {found.remote_address for found in on_api}
    local = {found.local_address for found in on_api}
    return Source(
        address=remote.pop() if len(remote) == 1 else None,
        interface=_interface_holding(config, local.pop()) if len(local) == 1 else None,
    )


# ============================================================================
# The router's firewall
# ============================================================================

@dataclass(frozen=True)
class _Family:
    """One address family of the router's firewall, as far as the change reads it."""

    name: str
    # The input filter drops what no rule matches.
    drops_by_default: bool
    rules: List[Dict[str, Any]]
    # The members of the group that are one address: as ``normalized`` writes them, to the router's own spelling.
    members: Dict[str, str]
    # Its other members, address ranges. The user's list does not show them, so they are left as they are.
    ranges: List[str]

    def lets_in(self, listed: Sequence[str]) -> bool:
        """Whether the group lets someone in once ``listed`` are its single addresses."""
        return bool(listed or self.ranges)

    def _covering(self, action: str, interface: str, ports: Sequence[str]) -> Iterator[Dict[str, Any]]:
        for rule in self.rules:
            if rule["disable"] or rule["action"] != action or rule["protocol"] != "tcp" or rule["state"]:
                continue
            listed = str((rule["destination"] or {}).get("port") or "").split(",")
            if (rule["interface"] or {}).get("inbound") == interface and set(ports) <= set(listed):
                yield rule

    def limited_on(self, interface: str, ports: Sequence[str], lets_in: bool) -> bool:
        """Whether the ports are limited there: with ``lets_in`` for the group's members, else for everyone."""
        accepts = [
            rule["rule_number"] for rule in self._covering("accept", interface, ports)
            if _dict((rule["source"] or {}).get("group")).get("address-group") == GROUP
        ]
        if lets_in and not accepts:
            return False
        if self.drops_by_default:
            return True
        # A drop rule above the accept rule would shut the members out as well.
        return any(
            rule["source"] is None and (not lets_in or rule["rule_number"] > min(accepts))
            for rule in self._covering("drop", interface, ports)
        )


def _families(config: Config, version: str) -> List[_Family]:
    groups = cast(
        FirewallGroupsMapper, CommandMapperRegistry.get_mapper("firewall_groups", version),
    ).parse_config(config)
    found = []
    for family, key in zip(FAMILIES, ("address_groups", "ipv6_address_groups")):
        mapper = cast(FirewallFamilyMapper, CommandMapperRegistry.get_mapper(f"firewall_{family}", version))
        chain = mapper.parse_config(config)[CHAIN]
        members: Dict[str, str] = {}
        ranges: List[str] = []
        for member in next((group["members"] for group in groups[key] if group["name"] == GROUP), []):
            try:
                members[normalized(member)] = member
            except ValueError:
                ranges.append(member)
        found.append(_Family(family, chain["default_action"] == "drop", chain["rules"], members, ranges))
    return found


def in_place(config: Config, version: str) -> bool:
    """Whether the ports are limited to the group's members on some interface already."""
    families = _families(config, version)
    ports = _ports(config, version)
    if not any(family.lets_in(list(family.members)) for family in families):
        return False
    return any(
        all(family.limited_on(interface.name, ports, family.lets_in(list(family.members))) for family in families)
        for interface in interfaces(config)
    )


def addresses(config: Config, version: str, source: Source) -> List[str]:
    """The addresses to start the user's list from: the group's members, and VyManager's when it is known."""
    listed = [member for family in _families(config, version) for member in family.members]
    if source.address is not None and source.address not in listed:
        listed.append(source.address)
    return listed


def refusal(config: Config, version: str, limit: Limit, source: Source) -> Optional[Refusal]:
    """Why this limit is not set, or None.

    VyManager must not lock itself out. When the router says where VyManager
    comes from, that address has to be listed, unless it arrives on another
    interface. When it does not say, the commit's rollback timer is what
    takes a wrong list back, so a VyOS version without one is refused.
    """
    if limit.interface not in {interface.name for interface in interfaces(config)}:
        return Refusal(INTERFACE)
    if source.interface is not None and source.interface != limit.interface:
        return None
    if source.address is None:
        return None if supports_commit_confirm(version) else Refusal(SOURCE_UNKNOWN)
    return None if source.address in limit.addresses else Refusal(CUT_OFF, source.address)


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
        [] if family.drops_by_default else [("drop", DROP_DESCRIPTION)]
    )
    if not actions or family.limited_on(limit.interface, ports, lets_in):
        return []
    first = min(rule["rule_number"] for rule in family.rules) - len(actions) if family.rules else FIRST_RULE
    if first < 1:
        return Refusal(NO_ROOM, f"firewall {family.name} {CHAIN} filter")
    builder = FirewallFamilyBatchBuilder(version, family.name)
    for number, (action, description) in enumerate(actions, first):
        builder.set_rule_description(CHAIN, number, description)
        builder.set_rule_action(CHAIN, number, action)
        builder.set_rule_inbound_interface(CHAIN, number, limit.interface)
        builder.set_rule_protocol(CHAIN, number, "tcp")
        builder.set_rule_destination_port(CHAIN, number, ",".join(ports))
        if action == "accept":
            builder.set_rule_source_group_address(CHAIN, number, GROUP)
    return builder.get_operations()


def operations(config: Config, version: str, limit: Limit, source: Source) -> Union[Operations, Refusal]:
    """What limits the ports as asked, given the router's config; nothing when it already does."""
    refused = refusal(config, version, limit, source)
    if refused is not None:
        return refused
    ports = _ports(config, version)
    found: Operations = []
    for family in _families(config, version):
        listed = [address for address in limit.addresses if _family_of(address) == family.name]
        found += _group_operations(version, family, listed)
        rules = _rule_operations(version, family, limit, ports, family.lets_in(listed))
        if isinstance(rules, Refusal):
            return rules
        found += rules
    return found
