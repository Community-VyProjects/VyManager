"""PIMv6 Batch Builder.

Provides all batch operations for PIMv6 (Protocol Independent Multicast for
IPv6) configuration: global timers, rendezvous points, and per-interface PIMv6
and MLD settings.

The protocols pim6 templates are the same on VyOS 1.4 and 1.5. A number
outside the lab range, a malformed IPv6 address or prefix (host bits set), an
rp group outside ff00::/8, an mld join group that is not a multicast address,
or a malformed prefix-list6 name raises ValueError before the op is queued;
the mapper checks the interface name. The checks are the shared ones of
``vyos_builders.value_checks``, on the trimmed value.
"""

import ipaddress
from typing import Any, Dict, cast

from vyos_mappers import CommandMapperRegistry
from vyos_mappers.pim6.pim6 import Pim6Mapper
from vyos_builders.base import BatchBuilder
from vyos_builders.value_checks import ipv6_address, padded_number, prefix, prefix_list_name

# Lab syntax bounds (protocols pim6, identical on 1.4 and 1.5).
RANGES: Dict[str, Dict[str, int]] = {
    # join-prune-interval, keep-alive-timer, register-suppress-time, rp keep-alive-timer
    "timer": {"min": 1, "max": 65535},
    "packets": {"min": 1, "max": 255},
    "dr_priority": {"min": 1, "max": 4294967295},
    "hello": {"min": 1, "max": 180},
    "mld_interval": {"min": 1, "max": 65535},
    "last_member_query_count": {"min": 1, "max": 255},
    "last_member_query_interval": {"min": 100, "max": 6553500},
    "max_response_time": {"min": 100, "max": 6553500},
    "mld_version": {"min": 1, "max": 2},
}

_MULTICAST = ipaddress.IPv6Network("ff00::/8")


def _ranged_number(key: str, value: str) -> str:
    return padded_number(key, str(value).strip(), RANGES[key])


def _ipv6(label: str, value: str) -> str:
    return ipv6_address(label, str(value).strip())


def _multicast_group(value: str) -> str:
    """rp group: an IPv6 prefix with no host bits inside ff00::/8 (lab verify)."""
    text = str(value).strip()
    try:
        if not ipaddress.IPv6Network(prefix("rp group", text, "ipv6")).subnet_of(_MULTICAST):
            raise ValueError
    except ValueError:
        raise ValueError("rp group must be an IPv6 multicast prefix inside ff00::/8 with no host bits set") from None
    return text


def _join_group(value: str) -> str:
    """mld join group: an IPv6 multicast address inside ff00::/8 (lab verify)."""
    text = _ipv6("mld join", value)
    if ipaddress.IPv6Address(text) not in _MULTICAST:
        raise ValueError("mld join group must be an IPv6 multicast address inside ff00::/8")
    return text


# rp address prefix-list6 takes a `policy prefix-list6` name.
def _prefix_list6(value: str) -> str:
    return prefix_list_name("prefix-list6 name", str(value).strip())


class Pim6BatchBuilder(BatchBuilder):
    """Complete batch builder for PIMv6 operations."""

    def __init__(self, version: str):
        super().__init__(version)
        self.mapper_key = "pim6"
        self.mappers = {self.mapper_key: CommandMapperRegistry.get_mapper(self.mapper_key, version)}

    @property
    def m(self) -> Pim6Mapper:
        return cast(Pim6Mapper, self.mappers[self.mapper_key])

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        return {
            "version": self.version,
            "features": {
                "pim6": {"supported": True, "description": "Protocol Independent Multicast for IPv6 (PIMv6)"},
                "interface": {"supported": True, "description": "PIMv6 interface configuration"},
                "interface_mld": {"supported": True, "description": "MLD (Multicast Listener Discovery) per-interface settings"},
                "mld_join": {"supported": True, "description": "MLD join multicast group with optional sources"},
                "join_prune_interval": {"supported": True, "description": "Join/prune send interval"},
                "keep_alive_timer": {"supported": True, "description": "Keep alive timer"},
                "packets": {"supported": True, "description": "Packets to process at once"},
                "register_suppress_time": {"supported": True, "description": "Register suppress timer"},
                "rp": {"supported": True, "description": "Rendezvous Point configuration"},
                "rp_prefix_list6": {"supported": True, "description": "RP selection by IPv6 prefix-list"},
            },
            "ranges": RANGES,
        }

    # ========================================================================
    # Global Operations
    # ========================================================================

    def set_join_prune_interval(self, value: str) -> "Pim6BatchBuilder":
        return self.add_set(self.m.get_join_prune_interval(_ranged_number("timer", value)))

    def delete_join_prune_interval(self) -> "Pim6BatchBuilder":
        return self.add_delete(self.m.get_join_prune_interval_delete())

    def set_keep_alive_timer(self, value: str) -> "Pim6BatchBuilder":
        return self.add_set(self.m.get_keep_alive_timer(_ranged_number("timer", value)))

    def delete_keep_alive_timer(self) -> "Pim6BatchBuilder":
        return self.add_delete(self.m.get_keep_alive_timer_delete())

    def set_packets(self, value: str) -> "Pim6BatchBuilder":
        return self.add_set(self.m.get_packets(_ranged_number("packets", value)))

    def delete_packets(self) -> "Pim6BatchBuilder":
        return self.add_delete(self.m.get_packets_delete())

    def set_register_suppress_time(self, value: str) -> "Pim6BatchBuilder":
        return self.add_set(self.m.get_register_suppress_time(_ranged_number("timer", value)))

    def delete_register_suppress_time(self) -> "Pim6BatchBuilder":
        return self.add_delete(self.m.get_register_suppress_time_delete())

    # ========================================================================
    # RP (Rendezvous Point) Operations
    # ========================================================================

    def delete_rp(self) -> "Pim6BatchBuilder":
        # An `rp` node left with no address fails the commit, so the last address goes with it.
        return self.add_delete(self.m.get_rp())

    def set_rp_address(self, address: str) -> "Pim6BatchBuilder":
        return self.add_set(self.m.get_rp_address(_ipv6("rp address", address)))

    def delete_rp_address(self, address: str) -> "Pim6BatchBuilder":
        return self.add_delete(self.m.get_rp_address(_ipv6("rp address", address)))

    def set_rp_address_group(self, address: str, group: str) -> "Pim6BatchBuilder":
        return self.add_set(
            self.m.get_rp_address_group(_ipv6("rp address", address), _multicast_group(group)))

    def delete_rp_address_group(self, address: str, group: str) -> "Pim6BatchBuilder":
        return self.add_delete(
            self.m.get_rp_address_group(_ipv6("rp address", address), _multicast_group(group)))

    # The lab requires at least one group on every rp address; a prefix-list6 is
    # an extra next to the groups, not a replacement for them.
    def set_rp_address_prefix_list6(self, address: str, value: str) -> "Pim6BatchBuilder":
        return self.add_set(
            self.m.get_rp_address_prefix_list6(_ipv6("rp address", address), _prefix_list6(value)))

    def delete_rp_address_prefix_list6(self, address: str) -> "Pim6BatchBuilder":
        return self.add_delete(self.m.get_rp_address_prefix_list6_delete(_ipv6("rp address", address)))

    def set_rp_keep_alive_timer(self, value: str) -> "Pim6BatchBuilder":
        return self.add_set(self.m.get_rp_keep_alive_timer(_ranged_number("timer", value)))

    def delete_rp_keep_alive_timer(self) -> "Pim6BatchBuilder":
        return self.add_delete(self.m.get_rp_keep_alive_timer_delete())

    # ========================================================================
    # Interface Operations
    # ========================================================================

    def set_interface(self, iface: str) -> "Pim6BatchBuilder":
        return self.add_set(self.m.get_interface(iface))

    def delete_interface(self, iface: str) -> "Pim6BatchBuilder":
        return self.add_delete(self.m.get_interface(iface))

    def set_interface_dr_priority(self, iface: str, value: str) -> "Pim6BatchBuilder":
        return self.add_set(self.m.get_interface_dr_priority(iface, _ranged_number("dr_priority", value)))

    def delete_interface_dr_priority(self, iface: str) -> "Pim6BatchBuilder":
        return self.add_delete(self.m.get_interface_dr_priority_delete(iface))

    def set_interface_hello(self, iface: str, value: str) -> "Pim6BatchBuilder":
        return self.add_set(self.m.get_interface_hello(iface, _ranged_number("hello", value)))

    def delete_interface_hello(self, iface: str) -> "Pim6BatchBuilder":
        return self.add_delete(self.m.get_interface_hello_delete(iface))

    def set_interface_no_bsm(self, iface: str) -> "Pim6BatchBuilder":
        return self.add_set(self.m.get_interface_no_bsm(iface))

    def delete_interface_no_bsm(self, iface: str) -> "Pim6BatchBuilder":
        return self.add_delete(self.m.get_interface_no_bsm(iface))

    def set_interface_no_unicast_bsm(self, iface: str) -> "Pim6BatchBuilder":
        return self.add_set(self.m.get_interface_no_unicast_bsm(iface))

    def delete_interface_no_unicast_bsm(self, iface: str) -> "Pim6BatchBuilder":
        return self.add_delete(self.m.get_interface_no_unicast_bsm(iface))

    def set_interface_passive(self, iface: str) -> "Pim6BatchBuilder":
        return self.add_set(self.m.get_interface_passive(iface))

    def delete_interface_passive(self, iface: str) -> "Pim6BatchBuilder":
        return self.add_delete(self.m.get_interface_passive(iface))

    # ========================================================================
    # Interface MLD Operations
    # ========================================================================

    def set_interface_mld(self, iface: str) -> "Pim6BatchBuilder":
        return self.add_set(self.m.get_interface_mld(iface))

    def delete_interface_mld(self, iface: str) -> "Pim6BatchBuilder":
        return self.add_delete(self.m.get_interface_mld(iface))

    def set_interface_mld_disable(self, iface: str) -> "Pim6BatchBuilder":
        return self.add_set(self.m.get_interface_mld_disable(iface))

    def delete_interface_mld_disable(self, iface: str) -> "Pim6BatchBuilder":
        return self.add_delete(self.m.get_interface_mld_disable(iface))

    def set_interface_mld_interval(self, iface: str, value: str) -> "Pim6BatchBuilder":
        return self.add_set(self.m.get_interface_mld_interval(iface, _ranged_number("mld_interval", value)))

    def delete_interface_mld_interval(self, iface: str) -> "Pim6BatchBuilder":
        return self.add_delete(self.m.get_interface_mld_interval_delete(iface))

    def set_interface_mld_last_member_query_count(self, iface: str, value: str) -> "Pim6BatchBuilder":
        return self.add_set(self.m.get_interface_mld_last_member_query_count(
            iface, _ranged_number("last_member_query_count", value)))

    def delete_interface_mld_last_member_query_count(self, iface: str) -> "Pim6BatchBuilder":
        return self.add_delete(self.m.get_interface_mld_last_member_query_count_delete(iface))

    # last-member-query-interval and max-response-time are lab leaves, but on 1.4
    # and 1.5 any set value crashes the FRR render (pim6d.frr.j2 floor-divides
    # the string), so no set commits. The screen only emits their deletes.
    def set_interface_mld_last_member_query_interval(self, iface: str, value: str) -> "Pim6BatchBuilder":
        return self.add_set(self.m.get_interface_mld_last_member_query_interval(
            iface, _ranged_number("last_member_query_interval", value)))

    def delete_interface_mld_last_member_query_interval(self, iface: str) -> "Pim6BatchBuilder":
        return self.add_delete(self.m.get_interface_mld_last_member_query_interval_delete(iface))

    def set_interface_mld_max_response_time(self, iface: str, value: str) -> "Pim6BatchBuilder":
        return self.add_set(self.m.get_interface_mld_max_response_time(
            iface, _ranged_number("max_response_time", value)))

    def delete_interface_mld_max_response_time(self, iface: str) -> "Pim6BatchBuilder":
        return self.add_delete(self.m.get_interface_mld_max_response_time_delete(iface))

    def set_interface_mld_version(self, iface: str, value: str) -> "Pim6BatchBuilder":
        return self.add_set(self.m.get_interface_mld_version(iface, _ranged_number("mld_version", value)))

    def delete_interface_mld_version(self, iface: str) -> "Pim6BatchBuilder":
        return self.add_delete(self.m.get_interface_mld_version_delete(iface))

    def set_interface_mld_join(self, iface: str, group: str) -> "Pim6BatchBuilder":
        return self.add_set(self.m.get_interface_mld_join(iface, _join_group(group)))

    def delete_interface_mld_join(self, iface: str, group: str) -> "Pim6BatchBuilder":
        return self.add_delete(self.m.get_interface_mld_join(iface, _join_group(group)))

    def set_interface_mld_join_source(self, iface: str, group: str, source: str) -> "Pim6BatchBuilder":
        return self.add_set(self.m.get_interface_mld_join_source(
            iface, _join_group(group), _ipv6("mld join source", source)))

    def delete_interface_mld_join_source(self, iface: str, group: str, source: str) -> "Pim6BatchBuilder":
        return self.add_delete(self.m.get_interface_mld_join_source(
            iface, _join_group(group), _ipv6("mld join source", source)))

    # ========================================================================
    # Delete Entire PIMv6
    # ========================================================================

    def delete_pim6(self) -> "Pim6BatchBuilder":
        return self.add_delete(self.m.get_pim6_path())
