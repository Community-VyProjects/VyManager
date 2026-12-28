"""
OSPF Protocol Batch Builder

Provides all batch operations for OSPF (Open Shortest Path First) configuration.
Covers: parameters, areas, interfaces, redistribute, default-information,
distance, timers, max-metric, graceful-restart, neighbors, access-list,
auto-cost, log-adjacency-changes, passive-interface, maximum-paths,
ldp-sync, mpls-te, summary-address, segment-routing, aggregation, capability.

Handles version-specific differences through the mapper layer.
"""

from typing import Any, Dict, List, cast

from vyos_mappers import CommandMapperRegistry
from vyos_mappers.ospf.ospf import OspfMapper
from vyos_builders.base import BatchBuilder
from vyos_builders.value_checks import bfd_profile_name, choice, ospf_area_id, padded_number, route_map_name

# area export-list / import-list and the access-list tag name an IPv4
# access-list by number: the lab takes 0-4294967295.
ACCESS_LIST_NUMBER = {"min": 0, "max": 4294967295}


# Lab syntax bounds (protocols ospf, identical on 1.4 and 1.5; retransmit-window is a 1.5 leaf).
RANGES: Dict[str, Dict[str, int]] = {
    "area_id": {"min": 0, "max": 4294967295},
    "reference_bandwidth": {"min": 1, "max": 4294967},
    "metric": {"min": 0, "max": 16777214},
    "maximum_paths": {"min": 1, "max": 64},
    "distance": {"min": 1, "max": 255},
    "area_cost": {"min": 0, "max": 16777215},
    "cost": {"min": 1, "max": 65535},
    "priority": {"min": 0, "max": 255},
    "bandwidth": {"min": 1, "max": 100000},
    "dead_interval": {"min": 1, "max": 65535},
    "hello_interval": {"min": 1, "max": 65535},
    "hello_multiplier": {"min": 1, "max": 10},
    "retransmit_interval": {"min": 1, "max": 65535},
    "retransmit_window": {"min": 20, "max": 1000},
    "transmit_delay": {"min": 1, "max": 65535},
    "md5_key_id": {"min": 1, "max": 255},
    "ldp_sync_holddown": {"min": 0, "max": 10000},
    "poll_interval": {"min": 1, "max": 65535},
    "summary_tag": {"min": 1, "max": 4294967295},
    "spf_timer": {"min": 0, "max": 600000},
    "max_metric_on_shutdown": {"min": 5, "max": 100},
    "max_metric_on_startup": {"min": 5, "max": 86400},
    "grace_period": {"min": 5, "max": 1800},
    "supported_grace_time": {"min": 10, "max": 1800},
    "refresh_timers": {"min": 10, "max": 1800},
    "aggregation_timer": {"min": 5, "max": 1800},
    "sr_label": {"min": 16, "max": 1048575},
    "sr_label_depth": {"min": 1, "max": 16},
    "sr_prefix_index": {"min": 0, "max": 65535},
}


def _ranged_number(key: str, value: str) -> str:
    return padded_number(key, str(value).strip(), RANGES[key])


def _area_id(value: str) -> str:
    return ospf_area_id(value, RANGES["area_id"])


def _route_map(value: str) -> str:
    return route_map_name("route_map name", str(value).strip())


def _access_list(value: str) -> str:
    return padded_number("access-list", str(value).strip(), ACCESS_LIST_NUMBER)


def _bfd_profile(value: str) -> str:
    # The ospf leaf itself is free text; the name is a `protocols bfd profile`.
    return bfd_profile_name("bfd profile name", str(value).strip())


class OspfBatchBuilder(BatchBuilder):
    """Complete batch builder for OSPF protocol operations."""

    def __init__(self, version: str):
        super().__init__(version)
        self.mapper_key = "ospf"
        self.mappers = {self.mapper_key: CommandMapperRegistry.get_mapper(self.mapper_key, version)}

    @property
    def m(self) -> OspfMapper:
        return cast(OspfMapper, self.mappers[self.mapper_key])

    def _versioned_path(self, node: str, method: str, *args: Any) -> List[str]:
        """Path for a leaf only one VyOS version has; ValueError elsewhere."""
        mapper = self.m
        mapper.require_node(node)
        return getattr(mapper, method)(*args)

    def _metric_type(self, value: str) -> str:
        return choice("metric_type", str(value).strip(), tuple(self.m.metric_types()))

    # ========================================================================
    # Parameters
    # ========================================================================

    def set_router_id(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_router_id(value))

    def delete_router_id(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_router_id_delete())

    def set_abr_type(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_abr_type(choice("abr_type", str(value).strip(), tuple(self.m.abr_types()))))

    def delete_abr_type(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_abr_type_delete())

    def set_opaque_lsa(self) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_opaque_lsa())

    def delete_opaque_lsa(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_opaque_lsa())

    def set_rfc1583_compatibility(self) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_rfc1583_compatibility())

    def delete_rfc1583_compatibility(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_rfc1583_compatibility())

    # ========================================================================
    # Areas
    # ========================================================================

    def set_area(self, area_id: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area(_area_id(area_id)))

    def delete_area(self, area_id: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_delete(area_id))

    def set_area_type_stub(self, area_id: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_type_stub(_area_id(area_id)))

    def set_area_type_stub_no_summary(self, area_id: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_type_stub_no_summary(_area_id(area_id)))

    def delete_area_type_stub_no_summary(self, area_id: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_type_stub_no_summary(area_id))

    def set_area_type_stub_default_cost(self, area_id: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_type_stub_default_cost(
            _area_id(area_id), _ranged_number("area_cost", value)))

    def delete_area_type_stub_default_cost(self, area_id: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_type_stub_default_cost_delete(area_id))

    def set_area_type_nssa(self, area_id: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_type_nssa(_area_id(area_id)))

    def set_area_type_nssa_no_summary(self, area_id: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_type_nssa_no_summary(_area_id(area_id)))

    def delete_area_type_nssa_no_summary(self, area_id: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_type_nssa_no_summary(area_id))

    def set_area_type_nssa_default_cost(self, area_id: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_type_nssa_default_cost(
            _area_id(area_id), _ranged_number("area_cost", value)))

    def delete_area_type_nssa_default_cost(self, area_id: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_type_nssa_default_cost_delete(area_id))

    def set_area_type_nssa_translate(self, area_id: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_type_nssa_translate(
            _area_id(area_id), choice("translate", str(value).strip(), tuple(self.m.nssa_translate_values()))
        ))

    def delete_area_type_nssa_translate(self, area_id: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_type_nssa_translate_delete(area_id))

    def set_area_type_normal(self, area_id: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_type_normal(_area_id(area_id)))

    def delete_area_type(self, area_id: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_type_delete(area_id))

    def set_area_network(self, area_id: str, network: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_network(_area_id(area_id), network))

    def delete_area_network(self, area_id: str, network: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_network_delete(area_id, network))

    def set_area_range(self, area_id: str, prefix: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_range(_area_id(area_id), prefix))

    def set_area_range_cost(self, area_id: str, prefix: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_range_cost(_area_id(area_id), prefix, _ranged_number("area_cost", value)))

    def delete_area_range_cost(self, area_id: str, prefix: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_range_cost_delete(area_id, prefix))

    def set_area_range_not_advertise(self, area_id: str, prefix: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_range_not_advertise(_area_id(area_id), prefix))

    def delete_area_range_not_advertise(self, area_id: str, prefix: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_range_not_advertise(area_id, prefix))

    def set_area_range_substitute(self, area_id: str, prefix: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_range_substitute(_area_id(area_id), prefix, value))

    def delete_area_range_substitute(self, area_id: str, prefix: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_range_substitute_delete(area_id, prefix))

    def delete_area_range(self, area_id: str, prefix: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_range_delete(area_id, prefix))

    def set_area_authentication(self, area_id: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_authentication(
            _area_id(area_id), choice("authentication", str(value).strip(), tuple(self.m.area_authentication_values()))
        ))

    def delete_area_authentication(self, area_id: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_authentication_delete(area_id))

    def set_area_shortcut(self, area_id: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_shortcut(
            _area_id(area_id), choice("shortcut", str(value).strip(), tuple(self.m.area_shortcut_values()))
        ))

    def delete_area_shortcut(self, area_id: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_shortcut_delete(area_id))

    def set_area_export_list(self, area_id: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_export_list(_area_id(area_id), _access_list(value)))

    def delete_area_export_list(self, area_id: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_export_list_delete(area_id))

    def set_area_import_list(self, area_id: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_import_list(_area_id(area_id), _access_list(value)))

    def delete_area_import_list(self, area_id: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_import_list_delete(area_id))

    # Area virtual-link
    def set_area_virtual_link(self, area_id: str, address: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_virtual_link(_area_id(area_id), address))

    def delete_area_virtual_link(self, area_id: str, address: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_virtual_link_delete(area_id, address))

    def set_area_virtual_link_dead_interval(self, area_id: str, address: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_virtual_link_dead_interval(
            _area_id(area_id), address, _ranged_number("dead_interval", value)))

    def delete_area_virtual_link_dead_interval(self, area_id: str, address: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_virtual_link_dead_interval_delete(area_id, address))

    def set_area_virtual_link_hello_interval(self, area_id: str, address: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_virtual_link_hello_interval(
            _area_id(area_id), address, _ranged_number("hello_interval", value)))

    def delete_area_virtual_link_hello_interval(self, area_id: str, address: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_virtual_link_hello_interval_delete(area_id, address))

    def set_area_virtual_link_retransmit_interval(self, area_id: str, address: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_virtual_link_retransmit_interval(
            _area_id(area_id), address, _ranged_number("retransmit_interval", value)))

    def delete_area_virtual_link_retransmit_interval(self, area_id: str, address: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_virtual_link_retransmit_interval_delete(area_id, address))

    def set_area_virtual_link_transmit_delay(self, area_id: str, address: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_virtual_link_transmit_delay(
            _area_id(area_id), address, _ranged_number("transmit_delay", value)))

    def delete_area_virtual_link_transmit_delay(self, area_id: str, address: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_virtual_link_transmit_delay_delete(area_id, address))

    def set_area_virtual_link_retransmit_window(self, area_id: str, address: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self._versioned_path(
            "virtual-link retransmit-window", "get_area_virtual_link_retransmit_window", _area_id(area_id), address,
            _ranged_number("retransmit_window", value)))

    def delete_area_virtual_link_retransmit_window(self, area_id: str, address: str) -> "OspfBatchBuilder":
        return self.add_delete(self._versioned_path(
            "virtual-link retransmit-window", "get_area_virtual_link_retransmit_window_delete", area_id, address))

    # Virtual-link authentication
    def delete_area_virtual_link_authentication(self, area_id: str, address: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_virtual_link_authentication_delete(area_id, address))

    def set_area_virtual_link_authentication_md5_key_id_md5_key(
        self, area_id: str, address: str, key_id: str, value: str
    ) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_virtual_link_authentication_md5_key_id_md5_key(
            _area_id(area_id), address, _ranged_number("md5_key_id", key_id), value))

    def delete_area_virtual_link_authentication_md5_key_id(
        self, area_id: str, address: str, key_id: str
    ) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_virtual_link_authentication_md5_key_id(area_id, address, key_id))

    def delete_area_virtual_link_authentication_md5(self, area_id: str, address: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_virtual_link_authentication_md5_delete(area_id, address))

    def set_area_virtual_link_authentication_plaintext_password(
        self, area_id: str, address: str, value: str
    ) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_area_virtual_link_authentication_plaintext_password(
            _area_id(area_id), address, value))

    def delete_area_virtual_link_authentication_plaintext_password(self, area_id: str, address: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_area_virtual_link_authentication_plaintext_password_delete(area_id, address))

    def set_area_virtual_link_authentication_null(self, area_id: str, address: str) -> "OspfBatchBuilder":
        return self.add_set(self._versioned_path(
            "virtual-link authentication null", "get_area_virtual_link_authentication_null",
            _area_id(area_id), address))

    def delete_area_virtual_link_authentication_null(self, area_id: str, address: str) -> "OspfBatchBuilder":
        return self.add_delete(self._versioned_path(
            "virtual-link authentication null", "get_area_virtual_link_authentication_null", area_id, address))

    # ========================================================================
    # Interfaces
    # ========================================================================

    def set_interface(self, iface: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_interface(iface))

    def delete_interface(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_interface_delete(iface))

    def set_interface_area(self, iface: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_interface_area(iface, _area_id(value)))

    def delete_interface_area(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_interface_area_delete(iface))

    def set_interface_cost(self, iface: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_interface_cost(iface, _ranged_number("cost", value)))

    def delete_interface_cost(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_interface_cost_delete(iface))

    def set_interface_priority(self, iface: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_interface_priority(iface, _ranged_number("priority", value)))

    def delete_interface_priority(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_interface_priority_delete(iface))

    def set_interface_hello_interval(self, iface: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_interface_hello_interval(iface, _ranged_number("hello_interval", value)))

    def delete_interface_hello_interval(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_interface_hello_interval_delete(iface))

    def set_interface_dead_interval(self, iface: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_interface_dead_interval(iface, _ranged_number("dead_interval", value)))

    def delete_interface_dead_interval(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_interface_dead_interval_delete(iface))

    def set_interface_retransmit_interval(self, iface: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_interface_retransmit_interval(
            iface, _ranged_number("retransmit_interval", value)))

    def delete_interface_retransmit_interval(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_interface_retransmit_interval_delete(iface))

    def set_interface_retransmit_window(self, iface: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self._versioned_path(
            "interface retransmit-window", "get_interface_retransmit_window", iface,
            _ranged_number("retransmit_window", value)))

    def delete_interface_retransmit_window(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self._versioned_path(
            "interface retransmit-window", "get_interface_retransmit_window_delete", iface))

    def set_interface_transmit_delay(self, iface: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_interface_transmit_delay(iface, _ranged_number("transmit_delay", value)))

    def delete_interface_transmit_delay(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_interface_transmit_delay_delete(iface))

    def set_interface_network(self, iface: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_interface_network(
            iface, choice("network", str(value).strip(), tuple(self.m.network_types()))
        ))

    def delete_interface_network(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_interface_network_delete(iface))

    def set_interface_passive(self, iface: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_interface_passive(iface))

    def set_interface_passive_disable(self, iface: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_interface_passive_disable(iface))

    def delete_interface_passive_disable(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_interface_passive_disable(iface))

    def delete_interface_passive(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_interface_passive_delete(iface))

    def set_interface_bfd(self, iface: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_interface_bfd(iface))

    def delete_interface_bfd(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_interface_bfd_delete(iface))

    def set_interface_bfd_profile(self, iface: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_interface_bfd_profile(iface, _bfd_profile(value)))

    def delete_interface_bfd_profile(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_interface_bfd_profile_delete(iface))

    def set_interface_mtu_ignore(self, iface: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_interface_mtu_ignore(iface))

    def delete_interface_mtu_ignore(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_interface_mtu_ignore_delete(iface))

    def set_interface_bandwidth(self, iface: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_interface_bandwidth(iface, _ranged_number("bandwidth", value)))

    def delete_interface_bandwidth(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_interface_bandwidth_delete(iface))

    def set_interface_hello_multiplier(self, iface: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_interface_hello_multiplier(iface, _ranged_number("hello_multiplier", value)))

    def delete_interface_hello_multiplier(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_interface_hello_multiplier_delete(iface))

    # Interface authentication
    def delete_interface_authentication(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_interface_authentication_delete(iface))

    def set_interface_authentication_md5_key_id(self, iface: str, key_id: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_interface_authentication_md5_key_id(iface, _ranged_number("md5_key_id", key_id)))

    def set_interface_authentication_md5_key_id_md5_key(self, iface: str, key_id: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_interface_authentication_md5_key_id_md5_key(
            iface, _ranged_number("md5_key_id", key_id), value))

    def delete_interface_authentication_md5_key_id(self, iface: str, key_id: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_interface_authentication_md5_key_id(iface, key_id))

    def delete_interface_authentication_md5(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_interface_authentication_md5_delete(iface))

    def set_interface_authentication_plaintext_password(self, iface: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_interface_authentication_plaintext_password(iface, value))

    def delete_interface_authentication_plaintext_password(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_interface_authentication_plaintext_password_delete(iface))

    def set_interface_authentication_null(self, iface: str) -> "OspfBatchBuilder":
        return self.add_set(self._versioned_path(
            "interface authentication null", "get_interface_authentication_null", iface))

    def delete_interface_authentication_null(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self._versioned_path(
            "interface authentication null", "get_interface_authentication_null", iface))

    # Interface LDP sync
    def set_interface_ldp_sync(self, iface: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_interface_ldp_sync(iface))

    def delete_interface_ldp_sync(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_interface_ldp_sync_delete(iface))

    def set_interface_ldp_sync_disable(self, iface: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_interface_ldp_sync_disable(iface))

    def delete_interface_ldp_sync_disable(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_interface_ldp_sync_disable_delete(iface))

    def set_interface_ldp_sync_holddown(self, iface: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_interface_ldp_sync_holddown(iface, _ranged_number("ldp_sync_holddown", value)))

    def delete_interface_ldp_sync_holddown(self, iface: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_interface_ldp_sync_holddown_delete(iface))

    # ========================================================================
    # Redistribute
    # ========================================================================

    def set_redistribute(self, protocol: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_redistribute(protocol))

    def set_redistribute_metric(self, protocol: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_redistribute_metric(protocol, _ranged_number("metric", value)))

    def set_redistribute_metric_type(self, protocol: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_redistribute_metric_type(
            protocol, self._metric_type(value)
        ))

    def set_redistribute_route_map(self, protocol: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_redistribute_route_map(protocol, _route_map(value)))

    def delete_redistribute_metric(self, protocol: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_redistribute_metric_delete(protocol))

    def delete_redistribute_metric_type(self, protocol: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_redistribute_metric_type_delete(protocol))

    def delete_redistribute_route_map(self, protocol: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_redistribute_route_map_delete(protocol))

    def delete_redistribute(self, protocol: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_redistribute_delete(protocol))

    def set_redistribute_table(self, table: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_redistribute_table(table))

    def set_redistribute_table_metric(self, table: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_redistribute_table_metric(table, _ranged_number("metric", value)))

    def set_redistribute_table_metric_type(self, table: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_redistribute_table_metric_type(
            table, self._metric_type(value)
        ))

    def set_redistribute_table_route_map(self, table: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_redistribute_table_route_map(table, _route_map(value)))

    def delete_redistribute_table_metric(self, table: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_redistribute_table_metric_delete(table))

    def delete_redistribute_table_metric_type(self, table: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_redistribute_table_metric_type_delete(table))

    def delete_redistribute_table_route_map(self, table: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_redistribute_table_route_map_delete(table))

    def delete_redistribute_table(self, table: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_redistribute_table_delete(table))

    # ========================================================================
    # Default Information
    # ========================================================================

    def set_default_information_originate(self) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_default_information_originate())

    def set_default_information_originate_always(self) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_default_information_originate_always())

    def set_default_information_originate_metric(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_default_information_originate_metric(_ranged_number("metric", value)))

    def set_default_information_originate_metric_type(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_default_information_originate_metric_type(
            self._metric_type(value)
        ))

    def set_default_information_originate_route_map(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_default_information_originate_route_map(_route_map(value)))

    def delete_default_information_originate_always(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_default_information_originate_always())

    def delete_default_information_originate_metric(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_default_information_originate_metric_delete())

    def delete_default_information_originate_metric_type(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_default_information_originate_metric_type_delete())

    def delete_default_information_originate_route_map(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_default_information_originate_route_map_delete())

    def delete_default_information_originate(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_default_information_originate_delete())

    # ========================================================================
    # Default Metric
    # ========================================================================

    def set_default_metric(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_default_metric(_ranged_number("metric", value)))

    def delete_default_metric(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_default_metric_delete())

    # ========================================================================
    # Distance
    # ========================================================================

    def set_distance_global(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_distance_global(_ranged_number("distance", value)))

    def delete_distance_global(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_distance_global_delete())

    def set_distance_ospf_external(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_distance_ospf_external(_ranged_number("distance", value)))

    def set_distance_ospf_inter_area(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_distance_ospf_inter_area(_ranged_number("distance", value)))

    def set_distance_ospf_intra_area(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_distance_ospf_intra_area(_ranged_number("distance", value)))

    def delete_distance_ospf_external(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_distance_ospf_external_delete())

    def delete_distance_ospf_inter_area(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_distance_ospf_inter_area_delete())

    def delete_distance_ospf_intra_area(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_distance_ospf_intra_area_delete())

    def delete_distance_ospf(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_distance_ospf_delete())

    # ========================================================================
    # Timers
    # ========================================================================

    def set_timers_throttle_spf_delay(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_timers_throttle_spf_delay(_ranged_number("spf_timer", value)))

    def set_timers_throttle_spf_initial_holdtime(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_timers_throttle_spf_initial_holdtime(_ranged_number("spf_timer", value)))

    def set_timers_throttle_spf_max_holdtime(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_timers_throttle_spf_max_holdtime(_ranged_number("spf_timer", value)))

    def delete_timers_throttle_spf_delay(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_timers_throttle_spf_delay_delete())

    def delete_timers_throttle_spf_initial_holdtime(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_timers_throttle_spf_initial_holdtime_delete())

    def delete_timers_throttle_spf_max_holdtime(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_timers_throttle_spf_max_holdtime_delete())

    def delete_timers_throttle_spf(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_timers_throttle_spf_delete())

    # ========================================================================
    # Max Metric
    # ========================================================================

    def set_max_metric_router_lsa_administrative(self) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_max_metric_router_lsa_administrative())

    def set_max_metric_router_lsa_on_shutdown(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_max_metric_router_lsa_on_shutdown(
            _ranged_number("max_metric_on_shutdown", value)))

    def set_max_metric_router_lsa_on_startup(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_max_metric_router_lsa_on_startup(_ranged_number("max_metric_on_startup", value)))

    def delete_max_metric_router_lsa_administrative(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_max_metric_router_lsa_administrative())

    def delete_max_metric_router_lsa_on_shutdown(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_max_metric_router_lsa_on_shutdown_delete())

    def delete_max_metric_router_lsa_on_startup(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_max_metric_router_lsa_on_startup_delete())

    def delete_max_metric_router_lsa(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_max_metric_router_lsa_delete())

    # ========================================================================
    # Graceful Restart
    # ========================================================================

    def set_graceful_restart(self) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_graceful_restart())

    def set_graceful_restart_grace_period(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_graceful_restart_grace_period(_ranged_number("grace_period", value)))

    def delete_graceful_restart_grace_period(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_graceful_restart_grace_period_delete())

    def set_graceful_restart_helper_enable(self) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_graceful_restart_helper_enable())

    def delete_graceful_restart_helper_enable(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_graceful_restart_helper_enable())

    def set_graceful_restart_helper_enable_router_id(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_graceful_restart_helper_enable_router_id(value))

    def delete_graceful_restart_helper_enable_router_id(self, value: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_graceful_restart_helper_enable_router_id_delete(value))

    def set_graceful_restart_helper_no_strict_lsa_checking(self) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_graceful_restart_helper_no_strict_lsa_checking())

    def delete_graceful_restart_helper_no_strict_lsa_checking(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_graceful_restart_helper_no_strict_lsa_checking())

    def set_graceful_restart_helper_planned_only(self) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_graceful_restart_helper_planned_only())

    def delete_graceful_restart_helper_planned_only(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_graceful_restart_helper_planned_only())

    def set_graceful_restart_helper_supported_grace_time(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_graceful_restart_helper_supported_grace_time(
            _ranged_number("supported_grace_time", value)))

    def delete_graceful_restart_helper_supported_grace_time(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_graceful_restart_helper_supported_grace_time_delete())

    def delete_graceful_restart_helper(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_graceful_restart_helper_delete())

    def delete_graceful_restart(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_graceful_restart_delete())

    # ========================================================================
    # Neighbors
    # ========================================================================

    def set_neighbor(self, address: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_neighbor(address))

    def set_neighbor_poll_interval(self, address: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_neighbor_poll_interval(address, _ranged_number("poll_interval", value)))

    def set_neighbor_priority(self, address: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_neighbor_priority(address, _ranged_number("priority", value)))

    def delete_neighbor_poll_interval(self, address: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_neighbor_poll_interval_delete(address))

    def delete_neighbor_priority(self, address: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_neighbor_priority_delete(address))

    def delete_neighbor(self, address: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_neighbor_delete(address))

    # ========================================================================
    # Access List
    # ========================================================================

    def set_access_list(self, acl: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_access_list(_access_list(acl)))

    def set_access_list_export(self, acl: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_access_list_export(
            _access_list(acl), choice("export", str(value).strip(), tuple(self.m.access_list_export_values()))
        ))

    def delete_access_list_export(self, acl: str, value: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_access_list_export(acl, value))

    def delete_access_list(self, acl: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_access_list_delete(acl))

    # ========================================================================
    # Auto Cost
    # ========================================================================

    def set_auto_cost_reference_bandwidth(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_auto_cost_reference_bandwidth(_ranged_number("reference_bandwidth", value)))

    def delete_auto_cost_reference_bandwidth(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_auto_cost_reference_bandwidth_delete())

    # ========================================================================
    # Log Adjacency Changes
    # ========================================================================

    def set_log_adjacency_changes(self) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_log_adjacency_changes())

    def set_log_adjacency_changes_detail(self) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_log_adjacency_changes_detail())

    def delete_log_adjacency_changes_detail(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_log_adjacency_changes_detail())

    def delete_log_adjacency_changes(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_log_adjacency_changes_delete())

    # ========================================================================
    # Passive Interface
    # ========================================================================

    def set_passive_interface_default(self) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_passive_interface_default())

    def delete_passive_interface_default(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_passive_interface_default_delete())

    # ========================================================================
    # Maximum Paths
    # ========================================================================

    def set_maximum_paths(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_maximum_paths(_ranged_number("maximum_paths", value)))

    def delete_maximum_paths(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_maximum_paths_delete())

    # ========================================================================
    # LDP Sync
    # ========================================================================

    def set_ldp_sync(self) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_ldp_sync())

    def delete_ldp_sync(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_ldp_sync())

    def set_ldp_sync_holddown(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_ldp_sync_holddown(_ranged_number("ldp_sync_holddown", value)))

    def delete_ldp_sync_holddown(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_ldp_sync_holddown_delete())

    # ========================================================================
    # MPLS-TE
    # ========================================================================

    def set_mpls_te_enable(self) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_mpls_te_enable())

    def set_mpls_te_router_address(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_mpls_te_router_address(value))

    def delete_mpls_te_enable(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_mpls_te_enable())

    def delete_mpls_te_router_address(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_mpls_te_router_address_delete())

    def delete_mpls_te(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_mpls_te_delete())

    # ========================================================================
    # Summary Address
    # ========================================================================

    def set_summary_address(self, prefix: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_summary_address(prefix))

    def set_summary_address_no_advertise(self, prefix: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_summary_address_no_advertise(prefix))

    def delete_summary_address_no_advertise(self, prefix: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_summary_address_no_advertise(prefix))

    def set_summary_address_tag(self, prefix: str, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_summary_address_tag(prefix, _ranged_number("summary_tag", value)))

    def delete_summary_address_tag(self, prefix: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_summary_address_tag_delete(prefix))

    def delete_summary_address(self, prefix: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_summary_address_delete(prefix))

    # ========================================================================
    # Refresh Timers
    # ========================================================================

    def set_refresh_timers(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_refresh_timers(_ranged_number("refresh_timers", value)))

    def delete_refresh_timers(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_refresh_timers_delete())

    # ========================================================================
    # Segment Routing
    # ========================================================================

    def set_segment_routing_global_block_low(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_segment_routing_global_block_low(_ranged_number("sr_label", value)))

    def set_segment_routing_global_block_high(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_segment_routing_global_block_high(_ranged_number("sr_label", value)))

    def set_segment_routing_local_block_low(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_segment_routing_local_block_low(_ranged_number("sr_label", value)))

    def set_segment_routing_local_block_high(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_segment_routing_local_block_high(_ranged_number("sr_label", value)))

    def delete_segment_routing_global_block(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_segment_routing_global_block_delete())

    def delete_segment_routing_local_block(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_segment_routing_local_block_delete())

    def set_segment_routing_maximum_label_depth(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_segment_routing_maximum_label_depth(_ranged_number("sr_label_depth", value)))

    def delete_segment_routing_maximum_label_depth(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_segment_routing_maximum_label_depth_delete())

    def set_segment_routing_prefix(self, prefix: str, index_value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_segment_routing_prefix(prefix, _ranged_number("sr_prefix_index", index_value)))

    def set_segment_routing_prefix_explicit_null(self, prefix: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_segment_routing_prefix_explicit_null(prefix))

    def delete_segment_routing_prefix_explicit_null(self, prefix: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_segment_routing_prefix_explicit_null(prefix))

    def set_segment_routing_prefix_no_php_flag(self, prefix: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_segment_routing_prefix_no_php_flag(prefix))

    def delete_segment_routing_prefix_no_php_flag(self, prefix: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_segment_routing_prefix_no_php_flag(prefix))

    def delete_segment_routing_prefix(self, prefix: str) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_segment_routing_prefix_delete(prefix))

    def delete_segment_routing(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_segment_routing_delete())

    # ========================================================================
    # Aggregation
    # ========================================================================

    def set_aggregation_timer(self, value: str) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_aggregation_timer(_ranged_number("aggregation_timer", value)))

    def delete_aggregation_timer(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_aggregation_timer_delete())

    # ========================================================================
    # Capability
    # ========================================================================

    def set_capability_opaque(self) -> "OspfBatchBuilder":
        return self.add_set(self.m.get_capability_opaque())

    def delete_capability_opaque(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_capability_opaque_delete())

    # ========================================================================
    # Delete entire OSPF
    # ========================================================================

    def delete_ospf(self) -> "OspfBatchBuilder":
        return self.add_delete(self.m.get_ospf_delete())

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        mapper = self.m
        nodes = mapper.versioned_nodes()
        return {
            "version": self.version,
            "ranges": RANGES,
            "features": {
                "parameters": {
                    "supported": True,
                    "description": "Router ID, ABR type, and global flags",
                    "abr_types": mapper.abr_types(),
                },
                "areas": {
                    "supported": True,
                    "description": "OSPF area configuration (stub, nssa, normal)",
                    "area_types": mapper.area_types(),
                    "authentication_values": mapper.area_authentication_values(),
                    "shortcut_values": mapper.area_shortcut_values(),
                    "nssa_translate_values": mapper.nssa_translate_values(),
                },
                "virtual_links": {
                    "supported": True,
                    "description": "Area virtual links",
                    "retransmit_window": "virtual-link retransmit-window" in nodes,
                    "authentication_modes": mapper.authentication_modes(),
                },
                "interfaces": {
                    "supported": True,
                    "description": "OSPF interface settings (cost, priority, timers, authentication)",
                    "network_types": mapper.network_types(),
                    "retransmit_window": "interface retransmit-window" in nodes,
                    "authentication_modes": mapper.authentication_modes(),
                },
                "redistribute": {
                    "supported": True,
                    "description": "Route redistribution",
                    "protocols": mapper.redistribute_protocol_list(),
                    "metric_types": mapper.metric_types(),
                },
                "access_list": {
                    "supported": True,
                    "description": "Access-list export filters",
                    "export_values": mapper.access_list_export_values(),
                },
                "neighbors": {
                    "supported": True,
                    "description": "Static neighbors for non-broadcast networks",
                },
                "summary_addresses": {
                    "supported": True,
                    "description": "External route summarisation",
                },
                "default_information": {
                    "supported": True,
                    "description": "Default route origination",
                    "metric_types": mapper.metric_types(),
                },
                "graceful_restart": {
                    "supported": True,
                    "description": "OSPF graceful restart and helper settings",
                },
                "segment_routing": {
                    "supported": True,
                    "description": "OSPF Segment Routing (SR-MPLS)",
                    "prefix_flags": mapper.segment_routing_prefix_flags(),
                },
                "mpls_te": {
                    "supported": True,
                    "description": "MPLS Traffic Engineering",
                },
                "max_metric": {
                    "supported": True,
                    "description": "Max-metric router-LSA settings",
                },
                "ldp_sync": {
                    "supported": True,
                    "description": "LDP-IGP synchronization (router and interfaces)",
                },
                "opaque_lsa": {
                    "supported": True,
                    "description": "Opaque LSAs (parameters opaque-lsa, capability opaque)",
                },
            },
        }
