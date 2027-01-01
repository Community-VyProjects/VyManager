"""RIPng Protocol Command Mapper.

The protocols ripng templates are the same on VyOS 1.4 and 1.5, so one class
holds every command and the registry returns it for both.
"""

from typing import Any, Dict, List

from vyos_builders.value_checks import interface_name, supported

from ..base import BaseFeatureMapper

# Lab bounds (protocols ripng, identical on 1.4 and 1.5).
RANGES: Dict[str, Dict[str, int]] = {
    # default-metric and redistribute <proto> metric
    "metric": {"min": 1, "max": 16},
    # timers update, timeout and garbage-collection. The template takes up to 2147483647,
    # but the routing daemon at most 65535: the commit of a larger one fails.
    "timer": {"min": 5, "max": 65535},
}


class RipNgMapper(BaseFeatureMapper):
    """All RIPng commands (identical on VyOS 1.4 and 1.5)."""

    def parse_config(self, full_config: Any) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_ripng_config

        return parse_ripng_config(self, full_config)

    def passive_interface_keywords(self) -> List[str]:
        """What ``passive-interface`` takes beside an interface name."""
        return ["default"]

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    def redistribute_protocol_list(self) -> List[str]:
        """protocols ripng redistribute children (lab node.def list)."""
        return ["babel", "bgp", "connected", "kernel", "ospfv3", "static"]

    def _ripng(self) -> List[str]:
        return ["protocols", "ripng"]

    def _redistribute(self, protocol: str) -> List[str]:
        supported("redistribute", protocol, self.redistribute_protocol_list())
        return self._ripng() + ["redistribute", protocol]

    def _interface(self, iface: str) -> List[str]:
        return self._ripng() + ["interface", interface_name("interface", iface)]

    def _distribute_list_interface(self, iface: str) -> List[str]:
        return self._ripng() + ["distribute-list", "interface", interface_name("distribute-list interface", iface)]

    # ========================================================================
    # Global settings
    # ========================================================================

    def get_default_information_originate(self) -> List[str]:
        return self._ripng() + ["default-information", "originate"]

    def get_default_information_originate_delete(self) -> List[str]:
        return self._ripng() + ["default-information", "originate"]

    def get_default_metric(self, value: str) -> List[str]:
        return self._ripng() + ["default-metric", value]

    def get_default_metric_delete(self) -> List[str]:
        return self._ripng() + ["default-metric"]

    def get_route_map(self, value: str) -> List[str]:
        return self._ripng() + ["route-map", value]

    def get_route_map_delete(self) -> List[str]:
        return self._ripng() + ["route-map"]

    # ========================================================================
    # Aggregate addresses
    # ========================================================================

    def get_aggregate_address(self, prefix: str) -> List[str]:
        return self._ripng() + ["aggregate-address", prefix]

    def get_aggregate_address_delete(self, prefix: str) -> List[str]:
        return self._ripng() + ["aggregate-address", prefix]

    # ========================================================================
    # Networks
    # ========================================================================

    def get_network(self, network: str) -> List[str]:
        return self._ripng() + ["network", network]

    def get_network_delete(self, network: str) -> List[str]:
        return self._ripng() + ["network", network]

    # ========================================================================
    # Static routes
    # ========================================================================

    def get_route(self, prefix: str) -> List[str]:
        return self._ripng() + ["route", prefix]

    def get_route_delete(self, prefix: str) -> List[str]:
        return self._ripng() + ["route", prefix]

    # ========================================================================
    # Passive interface
    # ========================================================================

    def get_passive_interface(self, iface: str) -> List[str]:
        return self._ripng() + ["passive-interface", interface_name("passive-interface", iface)]

    def get_passive_interface_delete(self, iface: str) -> List[str]:
        return self._ripng() + ["passive-interface", interface_name("passive-interface", iface)]

    # ========================================================================
    # Distribute list - global
    # ========================================================================

    def get_distribute_list_access_list_in(self, acl: str) -> List[str]:
        return self._ripng() + ["distribute-list", "access-list", "in", acl]

    def get_distribute_list_access_list_in_delete(self) -> List[str]:
        return self._ripng() + ["distribute-list", "access-list", "in"]

    def get_distribute_list_access_list_out(self, acl: str) -> List[str]:
        return self._ripng() + ["distribute-list", "access-list", "out", acl]

    def get_distribute_list_access_list_out_delete(self) -> List[str]:
        return self._ripng() + ["distribute-list", "access-list", "out"]

    def get_distribute_list_prefix_list_in(self, prefix_list: str) -> List[str]:
        return self._ripng() + ["distribute-list", "prefix-list", "in", prefix_list]

    def get_distribute_list_prefix_list_in_delete(self) -> List[str]:
        return self._ripng() + ["distribute-list", "prefix-list", "in"]

    def get_distribute_list_prefix_list_out(self, prefix_list: str) -> List[str]:
        return self._ripng() + ["distribute-list", "prefix-list", "out", prefix_list]

    def get_distribute_list_prefix_list_out_delete(self) -> List[str]:
        return self._ripng() + ["distribute-list", "prefix-list", "out"]

    # ========================================================================
    # Distribute list - per interface
    # ========================================================================

    def get_distribute_list_interface_access_list_in(self, iface: str, acl: str) -> List[str]:
        return self._distribute_list_interface(iface) + ["access-list", "in", acl]

    def get_distribute_list_interface_access_list_in_delete(self, iface: str) -> List[str]:
        return self._distribute_list_interface(iface) + ["access-list", "in"]

    def get_distribute_list_interface_access_list_out(self, iface: str, acl: str) -> List[str]:
        return self._distribute_list_interface(iface) + ["access-list", "out", acl]

    def get_distribute_list_interface_access_list_out_delete(self, iface: str) -> List[str]:
        return self._distribute_list_interface(iface) + ["access-list", "out"]

    def get_distribute_list_interface_prefix_list_in(self, iface: str, prefix_list: str) -> List[str]:
        return self._distribute_list_interface(iface) + ["prefix-list", "in", prefix_list]

    def get_distribute_list_interface_prefix_list_in_delete(self, iface: str) -> List[str]:
        return self._distribute_list_interface(iface) + ["prefix-list", "in"]

    def get_distribute_list_interface_prefix_list_out(self, iface: str, prefix_list: str) -> List[str]:
        return self._distribute_list_interface(iface) + ["prefix-list", "out", prefix_list]

    def get_distribute_list_interface_prefix_list_out_delete(self, iface: str) -> List[str]:
        return self._distribute_list_interface(iface) + ["prefix-list", "out"]

    def get_distribute_list_interface_delete(self, iface: str) -> List[str]:
        return self._distribute_list_interface(iface)

    # ========================================================================
    # Interface settings (split-horizon only; RIPng has no authentication)
    # ========================================================================

    def get_interface(self, iface: str) -> List[str]:
        return self._interface(iface)

    def get_interface_delete(self, iface: str) -> List[str]:
        return self._interface(iface)

    def get_interface_split_horizon_disable(self, iface: str) -> List[str]:
        return self._interface(iface) + ["split-horizon", "disable"]

    def get_interface_split_horizon_poison_reverse(self, iface: str) -> List[str]:
        return self._interface(iface) + ["split-horizon", "poison-reverse"]

    def get_interface_split_horizon_delete(self, iface: str) -> List[str]:
        return self._interface(iface) + ["split-horizon"]

    # ========================================================================
    # Redistribute
    # ========================================================================

    def get_redistribute(self, protocol: str) -> List[str]:
        return self._redistribute(protocol)

    def get_redistribute_metric(self, protocol: str, value: str) -> List[str]:
        return self._redistribute(protocol) + ["metric", value]

    def get_redistribute_metric_delete(self, protocol: str) -> List[str]:
        return self._redistribute(protocol) + ["metric"]

    def get_redistribute_route_map(self, protocol: str, value: str) -> List[str]:
        return self._redistribute(protocol) + ["route-map", value]

    def get_redistribute_route_map_delete(self, protocol: str) -> List[str]:
        return self._redistribute(protocol) + ["route-map"]

    def get_redistribute_delete(self, protocol: str) -> List[str]:
        return self._redistribute(protocol)

    # ========================================================================
    # Timers
    # ========================================================================

    def get_timers_update(self, value: str) -> List[str]:
        return self._ripng() + ["timers", "update", value]

    def get_timers_update_delete(self) -> List[str]:
        return self._ripng() + ["timers", "update"]

    def get_timers_timeout(self, value: str) -> List[str]:
        return self._ripng() + ["timers", "timeout", value]

    def get_timers_timeout_delete(self) -> List[str]:
        return self._ripng() + ["timers", "timeout"]

    def get_timers_garbage_collection(self, value: str) -> List[str]:
        return self._ripng() + ["timers", "garbage-collection", value]

    def get_timers_garbage_collection_delete(self) -> List[str]:
        return self._ripng() + ["timers", "garbage-collection"]

    def get_timers_delete(self) -> List[str]:
        return self._ripng() + ["timers"]

    # ========================================================================
    # Delete entire RIPng
    # ========================================================================

    def get_ripng_delete(self) -> List[str]:
        return self._ripng()
