"""
PIMv6 Command Mapper

Handles command path generation for `protocols pim6` configuration.
The protocols pim6 templates are the same on VyOS 1.4 and 1.5, so one class
holds every command and the registry returns it for both. An interface name
that cannot be one CLI word raises ValueError.

Config tree:
  protocols pim6/
    interface/<IFACE>/
      dr-priority        (1-4294967295)
      hello              (1-180)
      mld/
        disable
        interval                     (1-65535)
        join/<GROUP (ipv6)>/
          source                     (multi, ipv6)
        last-member-query-count      (1-255)
        last-member-query-interval   (100-6553500 ms)
        max-response-time            (100-6553500 ms)
        version                      (1|2, default 2)
      no-bsm
      no-unicast-bsm
      passive
    join-prune-interval  (1-65535)
    keep-alive-timer     (1-65535)
    packets              (1-255)
    register-suppress-time (1-65535)
    rp/
      address/<ADDR (ipv6)>/
        group            (multi, ipv6net)
        prefix-list6     (single, txt)
      keep-alive-timer   (1-65535)
"""

from typing import Any, Dict, List

from vyos_builders.value_checks import interface_name

from ..base import BaseFeatureMapper
from .config_parse import parse_config as parse_pim6_config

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


class Pim6Mapper(BaseFeatureMapper):
    """All PIMv6 commands (identical on VyOS 1.4 and 1.5)."""

    def parse_config(self, full_config: Any) -> Dict[str, Any]:
        return parse_pim6_config(self, full_config)

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    def _base(self) -> List[str]:
        return ["protocols", "pim6"]

    def _interface(self, iface: str) -> List[str]:
        return self._base() + ["interface", interface_name("interface", iface)]

    # ========================================================================
    # Global Paths
    # ========================================================================

    def get_pim6_path(self) -> List[str]:
        return self._base()

    def get_join_prune_interval(self, value: str) -> List[str]:
        return self._base() + ["join-prune-interval", value]

    def get_join_prune_interval_delete(self) -> List[str]:
        return self._base() + ["join-prune-interval"]

    def get_keep_alive_timer(self, value: str) -> List[str]:
        return self._base() + ["keep-alive-timer", value]

    def get_keep_alive_timer_delete(self) -> List[str]:
        return self._base() + ["keep-alive-timer"]

    def get_packets(self, value: str) -> List[str]:
        return self._base() + ["packets", value]

    def get_packets_delete(self) -> List[str]:
        return self._base() + ["packets"]

    def get_register_suppress_time(self, value: str) -> List[str]:
        return self._base() + ["register-suppress-time", value]

    def get_register_suppress_time_delete(self) -> List[str]:
        return self._base() + ["register-suppress-time"]

    # ========================================================================
    # RP (Rendezvous Point) Paths
    # ========================================================================

    def get_rp(self) -> List[str]:
        return self._base() + ["rp"]

    def get_rp_address(self, address: str) -> List[str]:
        return self._base() + ["rp", "address", address]

    def get_rp_address_group(self, address: str, group: str) -> List[str]:
        return self._base() + ["rp", "address", address, "group", group]

    def get_rp_address_prefix_list6(self, address: str, value: str) -> List[str]:
        return self._base() + ["rp", "address", address, "prefix-list6", value]

    def get_rp_address_prefix_list6_delete(self, address: str) -> List[str]:
        return self._base() + ["rp", "address", address, "prefix-list6"]

    def get_rp_keep_alive_timer(self, value: str) -> List[str]:
        return self._base() + ["rp", "keep-alive-timer", value]

    def get_rp_keep_alive_timer_delete(self) -> List[str]:
        return self._base() + ["rp", "keep-alive-timer"]

    # ========================================================================
    # Interface Paths
    # ========================================================================

    def get_interface(self, iface: str) -> List[str]:
        return self._interface(iface)

    def get_interface_dr_priority(self, iface: str, value: str) -> List[str]:
        return self._interface(iface) + ["dr-priority", value]

    def get_interface_dr_priority_delete(self, iface: str) -> List[str]:
        return self._interface(iface) + ["dr-priority"]

    def get_interface_hello(self, iface: str, value: str) -> List[str]:
        return self._interface(iface) + ["hello", value]

    def get_interface_hello_delete(self, iface: str) -> List[str]:
        return self._interface(iface) + ["hello"]

    def get_interface_no_bsm(self, iface: str) -> List[str]:
        return self._interface(iface) + ["no-bsm"]

    def get_interface_no_unicast_bsm(self, iface: str) -> List[str]:
        return self._interface(iface) + ["no-unicast-bsm"]

    def get_interface_passive(self, iface: str) -> List[str]:
        return self._interface(iface) + ["passive"]

    # ========================================================================
    # Interface MLD Paths
    # ========================================================================

    def get_interface_mld(self, iface: str) -> List[str]:
        return self._interface(iface) + ["mld"]

    def get_interface_mld_disable(self, iface: str) -> List[str]:
        return self._interface(iface) + ["mld", "disable"]

    def get_interface_mld_interval(self, iface: str, value: str) -> List[str]:
        return self._interface(iface) + ["mld", "interval", value]

    def get_interface_mld_interval_delete(self, iface: str) -> List[str]:
        return self._interface(iface) + ["mld", "interval"]

    def get_interface_mld_last_member_query_count(self, iface: str, value: str) -> List[str]:
        return self._interface(iface) + ["mld", "last-member-query-count", value]

    def get_interface_mld_last_member_query_count_delete(self, iface: str) -> List[str]:
        return self._interface(iface) + ["mld", "last-member-query-count"]

    def get_interface_mld_last_member_query_interval(self, iface: str, value: str) -> List[str]:
        return self._interface(iface) + ["mld", "last-member-query-interval", value]

    def get_interface_mld_last_member_query_interval_delete(self, iface: str) -> List[str]:
        return self._interface(iface) + ["mld", "last-member-query-interval"]

    def get_interface_mld_max_response_time(self, iface: str, value: str) -> List[str]:
        return self._interface(iface) + ["mld", "max-response-time", value]

    def get_interface_mld_max_response_time_delete(self, iface: str) -> List[str]:
        return self._interface(iface) + ["mld", "max-response-time"]

    def get_interface_mld_version(self, iface: str, value: str) -> List[str]:
        return self._interface(iface) + ["mld", "version", value]

    def get_interface_mld_version_delete(self, iface: str) -> List[str]:
        return self._interface(iface) + ["mld", "version"]

    def get_interface_mld_join(self, iface: str, group: str) -> List[str]:
        return self._interface(iface) + ["mld", "join", group]

    def get_interface_mld_join_source(self, iface: str, group: str, source: str) -> List[str]:
        return self._interface(iface) + ["mld", "join", group, "source", source]
