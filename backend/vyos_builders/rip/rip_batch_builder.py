"""RIP Protocol Batch Builder.

Provides all batch operations for RIP (Routing Information Protocol) configuration.
Covers: global settings, networks, neighbors, static routes, passive interfaces,
distribute lists, interface settings, network distance, redistribute, and timers.

A value the lab refuses (a number outside its range, an address or prefix that
is not IPv4, a malformed list or route-map name, a password over 16 bytes)
raises ValueError before the op is queued.
"""

from typing import Any, Dict, cast
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.rip.rip import PASSWORD_MAX_BYTES, RipMapper
from vyos_builders.base import BatchBuilder
from vyos_builders.value_checks import (
    choice,
    ipv4_address,
    number,
    prefix as prefix_value,
    prefix_list_name,
    route_map_name,
    stored_number,
    word,
)


def _ipv4_prefix(value: str) -> str:
    return prefix_value("prefix", str(value).strip(), "ipv4")


def _neighbor(value: str) -> str:
    return ipv4_address("neighbor", str(value).strip())


def _route_map(value: str) -> str:
    return route_map_name("route_map name", str(value).strip())


def _prefix_list(value: str) -> str:
    return prefix_list_name("prefix-list name", str(value).strip())


def _password(value: str) -> str:
    """An interface password as typed: one CLI word (no whitespace, quote or control character) of at most 16 bytes."""
    word("password", value)
    if len(value.encode("utf-8")) > PASSWORD_MAX_BYTES:
        raise ValueError(f"password must be at most {PASSWORD_MAX_BYTES} bytes")
    return value


class RipBatchBuilder(BatchBuilder):
    """Complete batch builder for RIP protocol operations."""

    def __init__(self, version: str):
        super().__init__(version)
        self.mapper_key = "rip"
        self.mappers = {self.mapper_key: CommandMapperRegistry.get_mapper(self.mapper_key, version)}

    @property
    def m(self) -> RipMapper:
        return cast(RipMapper, self.mappers[self.mapper_key])

    def _ranged_number(self, key: str, value: str) -> str:
        """A number the op writes, inside the bounds this version commits."""
        return number(key, str(value).strip(), self.m.ranges()[key])

    def _version(self, value: str) -> str:
        return choice("version", str(value).strip(), tuple(self.m.version_values()))

    def _key_id(self, value: str) -> str:
        """An MD5 key id: a tag, in the spelling it was stored with."""
        return stored_number("md5_key_id", str(value).strip(), self.m.ranges()["md5_key_id"])

    def _access_list(self, value: str) -> str:
        """The number of a `policy access-list`, in the spelling of its tag. The network-distance leaf
        is free text on the lab, but no access list can have a name (the policy commit fails)."""
        return stored_number("access-list", str(value).strip(), self.m.ranges()["access_list"])

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        return {
            "version": self.version,
            "features": {
                "global_settings": {
                    "supported": True,
                    "description": "RIP global settings (distance, metric, version, route-map)",
                },
                "networks": {
                    "supported": True,
                    "description": "RIP network announcements",
                },
                "neighbors": {
                    "supported": True,
                    "description": "Unicast neighbor peering",
                },
                "static_routes": {
                    "supported": True,
                    "description": "RIP static route injection",
                },
                "passive_interfaces": {
                    "supported": True,
                    "description": "Suppress RIP updates on interfaces",
                },
                "distribute_lists": {
                    "supported": True,
                    "description": "Filter RIP updates with access/prefix lists",
                },
                "interface_settings": {
                    "supported": True,
                    "description": "Per-interface authentication, version, and split-horizon",
                },
                "network_distance": {
                    "supported": True,
                    "description": "Per-source-network administrative distance",
                },
                "redistribute": {
                    "supported": True,
                    "description": "Redistribute routes from other protocols into RIP",
                    "protocols": self.m.redistribute_protocol_list(),
                },
                "timers": {
                    "supported": True,
                    "description": "RIP update, timeout, and garbage-collection timers",
                },
            },
            "values": {
                "version": self.m.version_values(),
                "passive_interface_keywords": self.m.passive_interface_keywords(),
            },
            "ranges": self.m.ranges(),
        }

    # ========================================================================
    # Global Settings
    # ========================================================================

    def set_default_distance(self, value: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_default_distance(self._ranged_number("distance", value)))

    def delete_default_distance(self) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_default_distance_delete())

    def set_default_information_originate(self) -> "RipBatchBuilder":
        return self.add_set(self.m.get_default_information_originate())

    def delete_default_information_originate(self) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_default_information_originate_delete())

    def set_default_metric(self, value: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_default_metric(self._ranged_number("metric", value)))

    def delete_default_metric(self) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_default_metric_delete())

    def set_route_map(self, value: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_route_map(_route_map(value)))

    def delete_route_map(self) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_route_map_delete())

    def set_version(self, value: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_version(self._version(value)))

    def delete_version(self) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_version_delete())

    # ========================================================================
    # Networks
    # ========================================================================

    def set_network(self, network: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_network(_ipv4_prefix(network)))

    def delete_network(self, network: str) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_network_delete(_ipv4_prefix(network)))

    # ========================================================================
    # Neighbors
    # ========================================================================

    def set_neighbor(self, address: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_neighbor(_neighbor(address)))

    def delete_neighbor(self, address: str) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_neighbor_delete(_neighbor(address)))

    # ========================================================================
    # Static Routes
    # ========================================================================

    def set_route(self, prefix: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_route(_ipv4_prefix(prefix)))

    def delete_route(self, prefix: str) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_route_delete(_ipv4_prefix(prefix)))

    # ========================================================================
    # Passive Interface
    # ========================================================================

    def set_passive_interface(self, iface: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_passive_interface(iface))

    def delete_passive_interface(self, iface: str) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_passive_interface_delete(iface))

    # ========================================================================
    # Distribute List - Global
    # ========================================================================

    def set_distribute_list_access_list_in(self, acl: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_distribute_list_access_list_in(self._access_list(acl)))

    def delete_distribute_list_access_list_in(self) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_distribute_list_access_list_in_delete())

    def set_distribute_list_access_list_out(self, acl: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_distribute_list_access_list_out(self._access_list(acl)))

    def delete_distribute_list_access_list_out(self) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_distribute_list_access_list_out_delete())

    def set_distribute_list_prefix_list_in(self, prefix_list: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_distribute_list_prefix_list_in(_prefix_list(prefix_list)))

    def delete_distribute_list_prefix_list_in(self) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_distribute_list_prefix_list_in_delete())

    def set_distribute_list_prefix_list_out(self, prefix_list: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_distribute_list_prefix_list_out(_prefix_list(prefix_list)))

    def delete_distribute_list_prefix_list_out(self) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_distribute_list_prefix_list_out_delete())

    # ========================================================================
    # Distribute List - Per Interface
    # ========================================================================

    def set_distribute_list_interface_access_list_in(self, iface: str, acl: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_distribute_list_interface_access_list_in(iface, self._access_list(acl)))

    def delete_distribute_list_interface_access_list_in(self, iface: str) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_distribute_list_interface_access_list_in_delete(iface))

    def set_distribute_list_interface_access_list_out(self, iface: str, acl: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_distribute_list_interface_access_list_out(iface, self._access_list(acl)))

    def delete_distribute_list_interface_access_list_out(self, iface: str) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_distribute_list_interface_access_list_out_delete(iface))

    def set_distribute_list_interface_prefix_list_in(self, iface: str, prefix_list: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_distribute_list_interface_prefix_list_in(iface, _prefix_list(prefix_list)))

    def delete_distribute_list_interface_prefix_list_in(self, iface: str) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_distribute_list_interface_prefix_list_in_delete(iface))

    def set_distribute_list_interface_prefix_list_out(self, iface: str, prefix_list: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_distribute_list_interface_prefix_list_out(iface, _prefix_list(prefix_list)))

    def delete_distribute_list_interface_prefix_list_out(self, iface: str) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_distribute_list_interface_prefix_list_out_delete(iface))

    def delete_distribute_list_interface(self, iface: str) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_distribute_list_interface_delete(iface))

    # ========================================================================
    # Interface Settings
    # ========================================================================

    def set_interface(self, iface: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_interface(iface))

    def delete_interface(self, iface: str) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_interface_delete(iface))

    def set_interface_authentication_md5_key(self, iface: str, key_id: str, password: str) -> "RipBatchBuilder":
        return self.add_set(
            self.m.get_interface_authentication_md5_key(iface, self._key_id(key_id), _password(password)))

    def delete_interface_authentication_md5(self, iface: str, key_id: str) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_interface_authentication_md5_delete(iface, self._key_id(key_id)))

    def set_interface_authentication_plaintext(self, iface: str, password: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_interface_authentication_plaintext(iface, _password(password)))

    def delete_interface_authentication_plaintext(self, iface: str) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_interface_authentication_plaintext_delete(iface))

    def delete_interface_authentication(self, iface: str) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_interface_authentication_delete(iface))

    def set_interface_receive_version(self, iface: str, value: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_interface_receive_version(iface, self._version(value)))

    def delete_interface_receive_version(self, iface: str) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_interface_receive_version_delete(iface))

    def set_interface_send_version(self, iface: str, value: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_interface_send_version(iface, self._version(value)))

    def delete_interface_send_version(self, iface: str) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_interface_send_version_delete(iface))

    def set_interface_split_horizon_disable(self, iface: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_interface_split_horizon_disable(iface))

    def set_interface_split_horizon_poison_reverse(self, iface: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_interface_split_horizon_poison_reverse(iface))

    def delete_interface_split_horizon(self, iface: str) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_interface_split_horizon_delete(iface))

    # ========================================================================
    # Network Distance
    # ========================================================================

    def set_network_distance(self, prefix: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_network_distance(_ipv4_prefix(prefix)))

    def set_network_distance_value(self, prefix: str, value: str) -> "RipBatchBuilder":
        return self.add_set(
            self.m.get_network_distance_value(_ipv4_prefix(prefix), self._ranged_number("distance", value)))

    def set_network_distance_access_list(self, prefix: str, acl: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_network_distance_access_list(_ipv4_prefix(prefix), self._access_list(acl)))

    def delete_network_distance_access_list(self, prefix: str) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_network_distance_access_list_delete(_ipv4_prefix(prefix)))

    def delete_network_distance(self, prefix: str) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_network_distance_delete(_ipv4_prefix(prefix)))

    # ========================================================================
    # Redistribute
    # ========================================================================

    def set_redistribute(self, protocol: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_redistribute(protocol))

    def set_redistribute_metric(self, protocol: str, value: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_redistribute_metric(protocol, self._ranged_number("metric", value)))

    def delete_redistribute_metric(self, protocol: str) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_redistribute_metric_delete(protocol))

    def set_redistribute_route_map(self, protocol: str, value: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_redistribute_route_map(protocol, _route_map(value)))

    def delete_redistribute_route_map(self, protocol: str) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_redistribute_route_map_delete(protocol))

    def delete_redistribute(self, protocol: str) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_redistribute_delete(protocol))

    # ========================================================================
    # Timers
    # ========================================================================

    def set_timers_update(self, value: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_timers_update(self._ranged_number("timer", value)))

    def delete_timers_update(self) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_timers_update_delete())

    def set_timers_timeout(self, value: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_timers_timeout(self._ranged_number("timer", value)))

    def delete_timers_timeout(self) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_timers_timeout_delete())

    def set_timers_garbage_collection(self, value: str) -> "RipBatchBuilder":
        return self.add_set(self.m.get_timers_garbage_collection(self._ranged_number("timer", value)))

    def delete_timers_garbage_collection(self) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_timers_garbage_collection_delete())

    def delete_timers(self) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_timers_delete())

    # ========================================================================
    # Delete entire RIP
    # ========================================================================

    def delete_rip(self) -> "RipBatchBuilder":
        return self.add_delete(self.m.get_rip_delete())
