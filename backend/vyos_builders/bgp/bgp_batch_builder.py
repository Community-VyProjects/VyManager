"""
BGP Protocol Batch Builder

Provides all batch operations for BGP (Border Gateway Protocol) configuration.
Covers: system-as, parameters, timers, neighbors, peer-groups, address-families,
listen ranges, BMP, SID, SRv6, and interface MPLS settings.

Handles version-specific differences through the mapper layer.
"""

from typing import Any, Dict, List, cast
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.bgp.bgp import BgpMapper
from vyos_builders.base import BatchBuilder


class BgpBatchBuilder(BatchBuilder):
    """Complete batch builder for BGP protocol operations."""

    def __init__(self, version: str):
        super().__init__(version)
        self.mapper_key = "bgp"
        self.mappers = {self.mapper_key: CommandMapperRegistry.get_mapper(self.mapper_key, version)}

    @property
    def m(self) -> BgpMapper:
        return cast(BgpMapper, self.mappers[self.mapper_key])

    def _versioned_path(self, node: str, method: str, *args: Any) -> List[str]:
        """Path for a leaf only one VyOS version has; ValueError elsewhere."""
        mapper = self.m
        mapper.require_node(node)
        return getattr(mapper, method)(*args)

    # ========================================================================
    # System AS
    # ========================================================================

    def set_system_as(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_system_as(value))

    def delete_system_as(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_system_as_delete())

    def delete_bgp(self) -> "BgpBatchBuilder":
        """Remove BGP: the whole ``protocols bgp`` node."""
        return self.add_delete(self.m.get_bgp_delete())

    # ========================================================================
    # Timers
    # ========================================================================

    def set_timers_keepalive(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_timers_keepalive(value))

    def delete_timers_keepalive(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_timers_keepalive_delete())

    def set_timers_holdtime(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_timers_holdtime(value))

    def delete_timers_holdtime(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_timers_holdtime_delete())

    def delete_timers(self) -> "BgpBatchBuilder":
        """Delete the ``timers`` node."""
        return self.add_delete(self.m.get_timers_delete())

    # ========================================================================
    # Parameters - Value settings
    # ========================================================================

    def set_parameters_router_id(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_router_id(value))

    def delete_parameters_router_id(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_router_id_delete())

    def delete_parameters(self) -> "BgpBatchBuilder":
        """Delete the whole ``parameters`` node."""
        return self.add_delete(self.m.get_parameters_delete())

    def set_parameters_cluster_id(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_cluster_id(value))

    def delete_parameters_cluster_id(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_cluster_id_delete())

    def set_parameters_default_local_pref(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_default_local_pref(value))

    def delete_parameters_default_local_pref(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_default_local_pref_delete())

    def delete_parameters_default(self) -> "BgpBatchBuilder":
        """Delete the ``parameters default`` node."""
        return self.add_delete(self.m.get_parameters_default_delete())

    def set_parameters_minimum_holdtime(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_minimum_holdtime(value))

    def delete_parameters_minimum_holdtime(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_minimum_holdtime_delete())

    def set_parameters_labeled_unicast(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_labeled_unicast(value))

    def delete_parameters_labeled_unicast(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_labeled_unicast_delete())

    # ========================================================================
    # Parameters - Boolean flags
    # ========================================================================

    def set_parameters_log_neighbor_changes(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_flag("log-neighbor-changes"))

    def delete_parameters_log_neighbor_changes(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_flag("log-neighbor-changes"))

    def set_parameters_always_compare_med(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_flag("always-compare-med"))

    def delete_parameters_always_compare_med(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_flag("always-compare-med"))

    def set_parameters_deterministic_med(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_flag("deterministic-med"))

    def delete_parameters_deterministic_med(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_flag("deterministic-med"))

    def set_parameters_ebgp_requires_policy(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_flag("ebgp-requires-policy"))

    def delete_parameters_ebgp_requires_policy(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_flag("ebgp-requires-policy"))

    def set_parameters_graceful_shutdown(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_flag("graceful-shutdown"))

    def delete_parameters_graceful_shutdown(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_flag("graceful-shutdown"))

    def set_parameters_no_client_to_client_reflection(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_flag("no-client-to-client-reflection"))

    def delete_parameters_no_client_to_client_reflection(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_flag("no-client-to-client-reflection"))

    def set_parameters_no_fast_external_failover(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_flag("no-fast-external-failover"))

    def delete_parameters_no_fast_external_failover(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_flag("no-fast-external-failover"))

    def set_parameters_allow_martian_nexthop(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_flag("allow-martian-nexthop"))

    def delete_parameters_allow_martian_nexthop(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_flag("allow-martian-nexthop"))

    def set_parameters_disable_ebgp_connected_route_check(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_flag("disable-ebgp-connected-route-check"))

    def delete_parameters_disable_ebgp_connected_route_check(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_flag("disable-ebgp-connected-route-check"))

    def set_parameters_fast_convergence(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_flag("fast-convergence"))

    def delete_parameters_fast_convergence(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_flag("fast-convergence"))

    def set_parameters_network_import_check(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_flag("network-import-check"))

    def delete_parameters_network_import_check(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_flag("network-import-check"))

    def set_parameters_reject_as_sets(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_flag("reject-as-sets"))

    def delete_parameters_reject_as_sets(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_flag("reject-as-sets"))

    def set_parameters_route_reflector_allow_outbound_policy(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_flag("route-reflector-allow-outbound-policy"))

    def delete_parameters_route_reflector_allow_outbound_policy(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_flag("route-reflector-allow-outbound-policy"))

    def set_parameters_suppress_fib_pending(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_flag("suppress-fib-pending"))

    def delete_parameters_suppress_fib_pending(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_flag("suppress-fib-pending"))

    def set_parameters_shutdown(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_flag("shutdown"))

    def delete_parameters_shutdown(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_flag("shutdown"))

    def set_parameters_no_hard_administrative_reset(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_flag("no-hard-administrative-reset"))

    def delete_parameters_no_hard_administrative_reset(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_flag("no-hard-administrative-reset"))

    def set_parameters_as_notation(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self._versioned_path("as-notation", "get_parameters_as_notation", value))

    def delete_parameters_as_notation(self) -> "BgpBatchBuilder":
        return self.add_delete(self._versioned_path("as-notation", "get_parameters_as_notation_delete"))

    def set_parameters_input_queue_limit(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self._versioned_path(
            "input-queue-limit", "get_parameters_input_queue_limit", value))

    def delete_parameters_input_queue_limit(self) -> "BgpBatchBuilder":
        return self.add_delete(self._versioned_path(
            "input-queue-limit", "get_parameters_input_queue_limit_delete"))

    def set_parameters_output_queue_limit(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self._versioned_path(
            "output-queue-limit", "get_parameters_output_queue_limit", value))

    def delete_parameters_output_queue_limit(self) -> "BgpBatchBuilder":
        return self.add_delete(self._versioned_path(
            "output-queue-limit", "get_parameters_output_queue_limit_delete"))

    def set_parameters_update_delay_establish_wait(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self._versioned_path(
            "update-delay establish-wait",
            "get_parameters_update_delay_establish_wait",
            value,
        ))

    def delete_parameters_update_delay_establish_wait(self) -> "BgpBatchBuilder":
        return self.add_delete(self._versioned_path(
            "update-delay establish-wait",
            "get_parameters_update_delay_establish_wait_delete",
        ))

    def set_parameters_update_delay_max_delay(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self._versioned_path(
            "update-delay max-delay", "get_parameters_update_delay_max_delay", value))

    def delete_parameters_update_delay_max_delay(self) -> "BgpBatchBuilder":
        return self.add_delete(self._versioned_path(
            "update-delay max-delay", "get_parameters_update_delay_max_delay_delete"))

    def delete_parameters_update_delay(self) -> "BgpBatchBuilder":
        """Delete the ``parameters update-delay`` node."""
        return self.add_delete(self._versioned_path("update-delay", "get_parameters_update_delay_delete"))

    def set_parameters_no_suppress_duplicates(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_flag("no-suppress-duplicates"))

    def delete_parameters_no_suppress_duplicates(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_flag("no-suppress-duplicates"))

    def set_parameters_no_ipv6_auto_ra(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_flag("no-ipv6-auto-ra"))

    def delete_parameters_no_ipv6_auto_ra(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_flag("no-ipv6-auto-ra"))

    # ========================================================================
    # Parameters - Bestpath
    # ========================================================================

    def set_parameters_bestpath_as_path_confed(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_bestpath_as_path("confed"))

    def delete_parameters_bestpath_as_path_confed(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_bestpath_as_path("confed"))

    def set_parameters_bestpath_as_path_ignore(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_bestpath_as_path("ignore"))

    def delete_parameters_bestpath_as_path_ignore(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_bestpath_as_path("ignore"))

    def set_parameters_bestpath_as_path_multipath_relax(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_bestpath_as_path("multipath-relax"))

    def delete_parameters_bestpath_as_path_multipath_relax(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_bestpath_as_path("multipath-relax"))

    def set_parameters_bestpath_bandwidth(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_bestpath_bandwidth(value))

    def delete_parameters_bestpath_bandwidth(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_bestpath_bandwidth_delete())

    def set_parameters_bestpath_compare_routerid(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_bestpath_compare_routerid())

    def delete_parameters_bestpath_compare_routerid(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_bestpath_compare_routerid())

    def set_parameters_bestpath_med(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_bestpath_med(value))

    def delete_parameters_bestpath_med(self, value: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_bestpath_med(value))

    def set_parameters_bestpath_peer_type_multipath_relax(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_bestpath_peer_type_multipath_relax())

    def delete_parameters_bestpath_peer_type_multipath_relax(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_bestpath_peer_type_multipath_relax())

    def delete_parameters_bestpath_as_path(self) -> "BgpBatchBuilder":
        """Delete the ``parameters bestpath as-path`` node."""
        return self.add_delete(self.m.get_parameters_bestpath_as_path_delete())

    def delete_parameters_bestpath_peer_type(self) -> "BgpBatchBuilder":
        """Delete the ``parameters bestpath peer-type`` node."""
        return self.add_delete(self.m.get_parameters_bestpath_peer_type_delete())

    def delete_parameters_bestpath(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_bestpath_delete())

    # ========================================================================
    # Parameters - Confederation
    # ========================================================================

    def set_parameters_confederation_identifier(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_confederation_identifier(value))

    def delete_parameters_confederation_identifier(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_confederation_identifier_delete())

    def set_parameters_confederation_peers(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_confederation_peers(value))

    def delete_parameters_confederation_peers(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_confederation_peers_delete())

    def delete_parameters_confederation(self) -> "BgpBatchBuilder":
        """Delete the ``parameters confederation`` node."""
        return self.add_delete(self.m.get_parameters_confederation_delete())

    # ========================================================================
    # Parameters - Dampening
    # ========================================================================

    def set_parameters_dampening_half_life(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_dampening_half_life(value))

    def set_parameters_dampening_re_use(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_dampening_re_use(value))

    def set_parameters_dampening_start_suppress_time(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_dampening_start_suppress_time(value))

    def set_parameters_dampening_max_suppress_time(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_dampening_max_suppress_time(value))

    def delete_parameters_dampening(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_dampening_delete())

    # ========================================================================
    # Parameters - Distance
    # ========================================================================

    def set_parameters_distance_global_external(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_distance_global_external(value))

    def set_parameters_distance_global_internal(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_distance_global_internal(value))

    def set_parameters_distance_global_local(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_distance_global_local(value))

    def delete_parameters_distance_global(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_distance_global_delete())

    def set_parameters_distance_prefix(self, prefix: str, distance: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_distance_prefix(prefix, distance))

    def delete_parameters_distance_prefix(self, prefix: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_distance_prefix_delete(prefix))

    def delete_parameters_distance(self) -> "BgpBatchBuilder":
        """Delete the ``parameters distance`` node."""
        return self.add_delete(self.m.get_parameters_distance_delete())

    # ========================================================================
    # Parameters - Graceful restart
    # ========================================================================

    def set_parameters_graceful_restart_stalepath_time(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_graceful_restart_stalepath_time(value))

    def delete_parameters_graceful_restart(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_graceful_restart_delete())

    # ========================================================================
    # Parameters - Conditional advertisement timer
    # ========================================================================

    def set_parameters_conditional_advertisement_timer(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_conditional_advertisement_timer(value))

    def delete_parameters_conditional_advertisement_timer(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_conditional_advertisement_timer_delete())

    def delete_parameters_conditional_advertisement(self) -> "BgpBatchBuilder":
        """Delete the ``parameters conditional-advertisement`` node."""
        return self.add_delete(self.m.get_parameters_conditional_advertisement_delete())

    # ========================================================================
    # Parameters - TCP keepalive
    # ========================================================================

    def set_parameters_tcp_keepalive_idle(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_tcp_keepalive_idle(value))

    def set_parameters_tcp_keepalive_interval(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_tcp_keepalive_interval(value))

    def set_parameters_tcp_keepalive_probes(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_parameters_tcp_keepalive_probes(value))

    def delete_parameters_tcp_keepalive(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_parameters_tcp_keepalive_delete())

    # ========================================================================
    # Neighbor Operations
    # ========================================================================

    def set_neighbor(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor(neighbor))

    def delete_neighbor(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor(neighbor))

    def set_neighbor_remote_as(self, neighbor: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_remote_as(neighbor, value))

    def delete_neighbor_remote_as(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_remote_as_delete(neighbor))

    def set_neighbor_description(self, neighbor: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_description(neighbor, value))

    def delete_neighbor_description(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_description_delete(neighbor))

    def set_neighbor_peer_group(self, neighbor: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_peer_group(neighbor, value))

    def delete_neighbor_peer_group(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_peer_group_delete(neighbor))

    def set_neighbor_update_source(self, neighbor: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_update_source(neighbor, value))

    def delete_neighbor_update_source(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_update_source_delete(neighbor))

    def set_neighbor_password(self, neighbor: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_password(neighbor, value))

    def delete_neighbor_password(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_password_delete(neighbor))

    def set_neighbor_port(self, neighbor: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_port(neighbor, value))

    def delete_neighbor_port(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_port_delete(neighbor))

    # Neighbor boolean flags
    def set_neighbor_shutdown(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_shutdown(neighbor))

    def delete_neighbor_shutdown(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_shutdown(neighbor))

    def set_neighbor_passive(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_passive(neighbor))

    def delete_neighbor_passive(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_passive(neighbor))

    def set_neighbor_solo(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_solo(neighbor))

    def delete_neighbor_solo(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_solo(neighbor))

    def set_neighbor_enforce_first_as(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_enforce_first_as(neighbor))

    def delete_neighbor_enforce_first_as(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_enforce_first_as(neighbor))

    def set_neighbor_override_capability(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_override_capability(neighbor))

    def delete_neighbor_override_capability(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_override_capability(neighbor))

    def set_neighbor_strict_capability_match(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_strict_capability_match(neighbor))

    def delete_neighbor_strict_capability_match(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_strict_capability_match(neighbor))

    def set_neighbor_disable_capability_negotiation(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_disable_capability_negotiation(neighbor))

    def delete_neighbor_disable_capability_negotiation(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_disable_capability_negotiation(neighbor))

    def set_neighbor_disable_connected_check(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_disable_connected_check(neighbor))

    def delete_neighbor_disable_connected_check(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_disable_connected_check(neighbor))

    # Neighbor value settings
    def set_neighbor_ebgp_multihop(self, neighbor: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_ebgp_multihop(neighbor, value))

    def delete_neighbor_ebgp_multihop(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_ebgp_multihop_delete(neighbor))

    def set_neighbor_advertisement_interval(self, neighbor: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_advertisement_interval(neighbor, value))

    def delete_neighbor_advertisement_interval(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_advertisement_interval_delete(neighbor))

    # Neighbor BFD
    def set_neighbor_bfd(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_bfd(neighbor))

    def set_neighbor_bfd_check_control_plane_failure(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_bfd_check_control_plane_failure(neighbor))

    def set_neighbor_bfd_profile(self, neighbor: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_bfd_profile(neighbor, value))

    def delete_neighbor_bfd_profile(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_bfd_profile_delete(neighbor))

    def delete_neighbor_bfd_check_control_plane_failure(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_bfd_check_control_plane_failure(neighbor))

    def delete_neighbor_bfd(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_bfd_delete(neighbor))

    def set_neighbor_bfd_strict(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_set(self._versioned_path(
            "neighbor bfd strict", "get_neighbor_bfd_strict", neighbor))

    def delete_neighbor_bfd_strict(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self._versioned_path(
            "neighbor bfd strict", "get_neighbor_bfd_strict", neighbor))

    def set_neighbor_bfd_strict_hold_time(self, neighbor: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self._versioned_path(
            "neighbor bfd strict hold-time",
            "get_neighbor_bfd_strict_hold_time",
            neighbor,
            value,
        ))

    def delete_neighbor_bfd_strict_hold_time(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self._versioned_path(
            "neighbor bfd strict hold-time",
            "get_neighbor_bfd_strict_hold_time_delete",
            neighbor,
        ))

    def set_neighbor_link_state(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_set(self._versioned_path(
            "neighbor link-state", "get_neighbor_link_state", neighbor))

    def delete_neighbor_link_state(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self._versioned_path(
            "neighbor link-state", "get_neighbor_link_state", neighbor))

    # Neighbor capability
    def set_neighbor_capability_dynamic(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_capability_dynamic(neighbor))

    def delete_neighbor_capability_dynamic(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_capability_dynamic(neighbor))

    def set_neighbor_capability_extended_nexthop(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_capability_extended_nexthop(neighbor))

    def delete_neighbor_capability_extended_nexthop(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_capability_extended_nexthop(neighbor))

    def set_neighbor_capability_software_version(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_capability_software_version(neighbor))

    def delete_neighbor_capability_software_version(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_capability_software_version(neighbor))

    def delete_neighbor_capability(self, neighbor: str) -> "BgpBatchBuilder":
        """Delete the ``neighbor <x> capability`` node."""
        return self.add_delete(self.m.get_neighbor_capability_delete(neighbor))

    # Neighbor graceful-restart
    def set_neighbor_graceful_restart(self, neighbor: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_graceful_restart(neighbor, value))

    def delete_neighbor_graceful_restart(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_graceful_restart_delete(neighbor))

    # Neighbor local-as
    def set_neighbor_local_as(self, neighbor: str, asn: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_local_as(neighbor, asn))

    def set_neighbor_local_as_no_prepend_replace_as(self, neighbor: str, asn: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_local_as_no_prepend_replace_as(neighbor, asn))

    def set_neighbor_local_as_no_prepend(self, neighbor: str, asn: str) -> "BgpBatchBuilder":
        """Set ``neighbor <x> local-as <asn> no-prepend``."""
        return self.add_set(self.m.get_neighbor_local_as_no_prepend(neighbor, asn))

    def delete_neighbor_local_as_no_prepend(self, neighbor: str, asn: str) -> "BgpBatchBuilder":
        """Delete ``local-as <asn> no-prepend`` (and replace-as below it); the local-as stays."""
        return self.add_delete(self.m.get_neighbor_local_as_no_prepend(neighbor, asn))

    def delete_neighbor_local_as_no_prepend_replace_as(self, neighbor: str, asn: str) -> "BgpBatchBuilder":
        """Delete ``local-as <asn> no-prepend replace-as``; no-prepend stays."""
        return self.add_delete(self.m.get_neighbor_local_as_no_prepend_replace_as(neighbor, asn))

    def delete_neighbor_local_as(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_local_as_delete(neighbor))

    # Neighbor local-role
    def set_neighbor_local_role(self, neighbor: str, role: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_local_role(neighbor, role))

    def set_neighbor_local_role_strict(self, neighbor: str, role: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_local_role_strict(neighbor, role))

    def delete_neighbor_local_role(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_local_role_delete(neighbor))

    # Neighbor timers
    def set_neighbor_timers_connect(self, neighbor: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_timers_connect(neighbor, value))

    def set_neighbor_timers_keepalive(self, neighbor: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_timers_keepalive(neighbor, value))

    def set_neighbor_timers_holdtime(self, neighbor: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_timers_holdtime(neighbor, value))

    def delete_neighbor_timers(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_timers_delete(neighbor))

    # Neighbor TTL security
    def set_neighbor_ttl_security_hops(self, neighbor: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_ttl_security_hops(neighbor, value))

    def delete_neighbor_ttl_security(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_ttl_security_delete(neighbor))

    # Neighbor interface
    def set_neighbor_interface_remote_as(self, neighbor: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_interface_remote_as(neighbor, value))

    def set_neighbor_interface_peer_group(self, neighbor: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_interface_peer_group(neighbor, value))

    def set_neighbor_interface_v6only_remote_as(self, neighbor: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_interface_v6only_remote_as(neighbor, value))

    def set_neighbor_interface_v6only_peer_group(self, neighbor: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_interface_v6only_peer_group(neighbor, value))

    def set_neighbor_interface_source_interface(self, neighbor: str, value: str) -> "BgpBatchBuilder":
        """Set ``neighbor <x> interface source-interface``."""
        return self.add_set(self.m.get_neighbor_interface_source_interface(neighbor, value))

    def delete_neighbor_interface_source_interface(self, neighbor: str) -> "BgpBatchBuilder":
        """Delete ``neighbor <x> interface source-interface``."""
        return self.add_delete(self.m.get_neighbor_interface_source_interface_delete(neighbor))

    def delete_neighbor_interface(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_interface_delete(neighbor))

    def delete_neighbor_interface_remote_as(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_interface_remote_as_delete(neighbor))

    def delete_neighbor_interface_peer_group(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_interface_peer_group_delete(neighbor))

    def delete_neighbor_interface_v6only(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_interface_v6only_delete(neighbor))

    def delete_neighbor_interface_v6only_remote_as(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_interface_v6only_remote_as_delete(neighbor))

    def delete_neighbor_interface_v6only_peer_group(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_interface_v6only_peer_group_delete(neighbor))

    # Neighbor path-attribute
    def set_neighbor_path_attribute_discard(self, neighbor: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_path_attribute_discard(neighbor, value))

    def delete_neighbor_path_attribute_discard(self, neighbor: str, value: str) -> "BgpBatchBuilder":
        """Delete one ``neighbor <x> path-attribute discard`` value."""
        return self.add_delete(self.m.get_neighbor_path_attribute_discard_delete(neighbor, value))

    def set_neighbor_path_attribute_treat_as_withdraw(self, neighbor: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_path_attribute_treat_as_withdraw(neighbor, value))

    def delete_neighbor_path_attribute_treat_as_withdraw(self, neighbor: str) -> "BgpBatchBuilder":
        """Delete ``neighbor <x> path-attribute treat-as-withdraw``."""
        return self.add_delete(self.m.get_neighbor_path_attribute_treat_as_withdraw_delete(neighbor))

    def delete_neighbor_path_attribute(self, neighbor: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_path_attribute_delete(neighbor))

    # ========================================================================
    # Neighbor Address-Family Operations
    # Uses format: neighbor,afi for the first value and additional value after
    # ========================================================================

    def set_neighbor_af(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af(neighbor, afi))

    def delete_neighbor_af(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af(neighbor, afi))

    def delete_neighbor_address_family(self, neighbor: str) -> "BgpBatchBuilder":
        """Delete the ``neighbor <x> address-family`` node (every family)."""
        return self.add_delete(self.m.get_neighbor_address_family_delete(neighbor))

    def set_neighbor_af_route_map_export(self, neighbor: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_route_map_export(neighbor, afi, value))

    def set_neighbor_af_route_map_import(self, neighbor: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_route_map_import(neighbor, afi, value))

    def delete_neighbor_af_route_map(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_route_map_delete(neighbor, afi))

    def delete_neighbor_af_route_map_import(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_route_map_import_delete(neighbor, afi))

    def delete_neighbor_af_route_map_export(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_route_map_export_delete(neighbor, afi))

    def set_neighbor_af_prefix_list_export(self, neighbor: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_prefix_list_export(neighbor, afi, value))

    def set_neighbor_af_prefix_list_import(self, neighbor: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_prefix_list_import(neighbor, afi, value))

    def delete_neighbor_af_prefix_list(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_prefix_list_delete(neighbor, afi))

    def delete_neighbor_af_prefix_list_import(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_prefix_list_import_delete(neighbor, afi))

    def delete_neighbor_af_prefix_list_export(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_prefix_list_export_delete(neighbor, afi))

    def set_neighbor_af_filter_list_export(self, neighbor: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_filter_list_export(neighbor, afi, value))

    def set_neighbor_af_filter_list_import(self, neighbor: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_filter_list_import(neighbor, afi, value))

    def delete_neighbor_af_filter_list(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_filter_list_delete(neighbor, afi))

    def delete_neighbor_af_filter_list_import(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_filter_list_import_delete(neighbor, afi))

    def delete_neighbor_af_filter_list_export(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_filter_list_export_delete(neighbor, afi))

    def set_neighbor_af_distribute_list_export(self, neighbor: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_distribute_list_export(neighbor, afi, value))

    def set_neighbor_af_distribute_list_import(self, neighbor: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_distribute_list_import(neighbor, afi, value))

    def delete_neighbor_af_distribute_list(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_distribute_list_delete(neighbor, afi))

    def delete_neighbor_af_distribute_list_import(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_distribute_list_import_delete(neighbor, afi))

    def delete_neighbor_af_distribute_list_export(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_distribute_list_export_delete(neighbor, afi))

    def set_neighbor_af_soft_reconfiguration_inbound(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_soft_reconfiguration_inbound(neighbor, afi))

    def delete_neighbor_af_soft_reconfiguration_inbound(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_soft_reconfiguration_inbound(neighbor, afi))

    def delete_neighbor_af_soft_reconfiguration(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        """Delete the ``neighbor <x> address-family <afi> soft-reconfiguration`` node."""
        return self.add_delete(self.m.get_neighbor_af_soft_reconfiguration_delete(neighbor, afi))

    def set_neighbor_af_route_reflector_client(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_route_reflector_client(neighbor, afi))

    def delete_neighbor_af_route_reflector_client(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_route_reflector_client(neighbor, afi))

    def set_neighbor_af_route_server_client(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_route_server_client(neighbor, afi))

    def delete_neighbor_af_route_server_client(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_route_server_client(neighbor, afi))

    def set_neighbor_af_nexthop_self(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_nexthop_self(neighbor, afi))

    def set_neighbor_af_nexthop_self_force(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_nexthop_self_force(neighbor, afi))

    def delete_neighbor_af_nexthop_self_force(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_nexthop_self_force(neighbor, afi))

    def delete_neighbor_af_nexthop_self(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_nexthop_self(neighbor, afi))

    def set_neighbor_af_addpath_tx_all(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_addpath_tx_all(neighbor, afi))

    def delete_neighbor_af_addpath_tx_all(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_addpath_tx_all(neighbor, afi))

    def set_neighbor_af_addpath_tx_per_as(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_addpath_tx_per_as(neighbor, afi))

    def delete_neighbor_af_addpath_tx_per_as(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_addpath_tx_per_as(neighbor, afi))

    def set_neighbor_af_allowas_in_number(self, neighbor: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_allowas_in_number(neighbor, afi, value))

    def delete_neighbor_af_allowas_in(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_allowas_in_delete(neighbor, afi))

    def set_neighbor_af_as_override(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_as_override(neighbor, afi))

    def delete_neighbor_af_as_override(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_as_override(neighbor, afi))

    def set_neighbor_af_attribute_unchanged_as_path(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_attribute_unchanged_as_path(neighbor, afi))

    def set_neighbor_af_attribute_unchanged_med(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_attribute_unchanged_med(neighbor, afi))

    def set_neighbor_af_attribute_unchanged_next_hop(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_attribute_unchanged_next_hop(neighbor, afi))

    def delete_neighbor_af_attribute_unchanged_as_path(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_attribute_unchanged_as_path(neighbor, afi))

    def delete_neighbor_af_attribute_unchanged_med(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_attribute_unchanged_med(neighbor, afi))

    def delete_neighbor_af_attribute_unchanged_next_hop(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_attribute_unchanged_next_hop(neighbor, afi))

    def delete_neighbor_af_attribute_unchanged(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_attribute_unchanged_delete(neighbor, afi))

    def set_neighbor_af_default_originate(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_default_originate(neighbor, afi))

    def set_neighbor_af_default_originate_route_map(self, neighbor: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_default_originate_route_map(neighbor, afi, value))

    def delete_neighbor_af_default_originate_route_map(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_default_originate_route_map_delete(neighbor, afi))

    def delete_neighbor_af_default_originate(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_default_originate_delete(neighbor, afi))

    def set_neighbor_af_maximum_prefix(self, neighbor: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_maximum_prefix(neighbor, afi, value))

    def delete_neighbor_af_maximum_prefix(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_maximum_prefix_delete(neighbor, afi))

    def set_neighbor_af_maximum_prefix_out(self, neighbor: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_maximum_prefix_out(neighbor, afi, value))

    def delete_neighbor_af_maximum_prefix_out(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_maximum_prefix_out_delete(neighbor, afi))

    def set_neighbor_af_remove_private_as(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_remove_private_as(neighbor, afi))

    def set_neighbor_af_remove_private_as_all(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_remove_private_as_all(neighbor, afi))

    def delete_neighbor_af_remove_private_as_all(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_remove_private_as_all(neighbor, afi))

    def delete_neighbor_af_remove_private_as(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_remove_private_as_delete(neighbor, afi))

    def set_neighbor_af_disable_send_community_extended(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_disable_send_community_extended(neighbor, afi))

    def set_neighbor_af_disable_send_community_standard(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_disable_send_community_standard(neighbor, afi))

    def delete_neighbor_af_disable_send_community_extended(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_disable_send_community_extended(neighbor, afi))

    def delete_neighbor_af_disable_send_community_standard(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_disable_send_community_standard(neighbor, afi))

    def delete_neighbor_af_disable_send_community(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_disable_send_community_delete(neighbor, afi))

    def set_neighbor_af_weight(self, neighbor: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_weight(neighbor, afi, value))

    def delete_neighbor_af_weight(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_weight_delete(neighbor, afi))

    def set_neighbor_af_unsuppress_map(self, neighbor: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_unsuppress_map(neighbor, afi, value))

    def delete_neighbor_af_unsuppress_map(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_unsuppress_map_delete(neighbor, afi))

    def set_neighbor_af_conditionally_advertise_advertise_map(self, neighbor: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_conditionally_advertise_advertise_map(neighbor, afi, value))

    def set_neighbor_af_conditionally_advertise_exist_map(self, neighbor: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_conditionally_advertise_exist_map(neighbor, afi, value))

    def set_neighbor_af_conditionally_advertise_non_exist_map(self, neighbor: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_conditionally_advertise_non_exist_map(neighbor, afi, value))

    def delete_neighbor_af_conditionally_advertise(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_conditionally_advertise_delete(neighbor, afi))

    def delete_neighbor_af_conditionally_advertise_exist_map(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_conditionally_advertise_exist_map_delete(neighbor, afi))

    def delete_neighbor_af_conditionally_advertise_non_exist_map(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_conditionally_advertise_non_exist_map_delete(neighbor, afi))

    def set_neighbor_af_nexthop_local_unchanged(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_nexthop_local_unchanged(neighbor, afi))

    def delete_neighbor_af_nexthop_local_unchanged(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_nexthop_local_unchanged(neighbor, afi))

    def delete_neighbor_af_nexthop_local(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        """Delete the ``neighbor <x> address-family <afi> nexthop-local`` node."""
        return self.add_delete(self.m.get_neighbor_af_nexthop_local_delete(neighbor, afi))

    def set_neighbor_af_capability_orf_prefix_list_receive(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_capability_orf_prefix_list_receive(neighbor, afi))

    def set_neighbor_af_capability_orf_prefix_list_send(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_neighbor_af_capability_orf_prefix_list_send(neighbor, afi))

    def delete_neighbor_af_capability_orf_prefix_list(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        """Delete the ``neighbor <x> address-family <afi> capability orf prefix-list`` node."""
        return self.add_delete(self.m.get_neighbor_af_capability_orf_prefix_list_delete(neighbor, afi))

    def delete_neighbor_af_capability_orf(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_capability_orf_delete(neighbor, afi))

    def delete_neighbor_af_capability(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        """Delete the ``neighbor <x> address-family <afi> capability`` node."""
        return self.add_delete(self.m.get_neighbor_af_capability_delete(neighbor, afi))

    def delete_neighbor_af_capability_orf_prefix_list_receive(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_capability_orf_prefix_list_receive(neighbor, afi))

    def delete_neighbor_af_capability_orf_prefix_list_send(self, neighbor: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_neighbor_af_capability_orf_prefix_list_send(neighbor, afi))

    # ========================================================================
    # Peer-Group Operations
    # ========================================================================

    def set_peer_group(self, name: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group(name))

    def delete_peer_group(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group(name))

    def set_peer_group_remote_as(self, name: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_remote_as(name, value))

    def delete_peer_group_remote_as(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_remote_as_delete(name))

    def set_peer_group_description(self, name: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_description(name, value))

    def delete_peer_group_description(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_description_delete(name))

    def set_peer_group_update_source(self, name: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_update_source(name, value))

    def delete_peer_group_update_source(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_update_source_delete(name))

    def set_peer_group_password(self, name: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_password(name, value))

    def delete_peer_group_password(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_password_delete(name))

    def set_peer_group_port(self, name: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_port(name, value))

    def delete_peer_group_port(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_port_delete(name))

    def set_peer_group_shutdown(self, name: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_shutdown(name))

    def delete_peer_group_shutdown(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_shutdown(name))

    def set_peer_group_passive(self, name: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_passive(name))

    def delete_peer_group_passive(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_passive(name))

    def set_peer_group_override_capability(self, name: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_override_capability(name))

    def delete_peer_group_override_capability(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_override_capability(name))

    def set_peer_group_disable_capability_negotiation(self, name: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_disable_capability_negotiation(name))

    def delete_peer_group_disable_capability_negotiation(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_disable_capability_negotiation(name))

    def set_peer_group_disable_connected_check(self, name: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_disable_connected_check(name))

    def delete_peer_group_disable_connected_check(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_disable_connected_check(name))

    def set_peer_group_ebgp_multihop(self, name: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_ebgp_multihop(name, value))

    def delete_peer_group_ebgp_multihop(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_ebgp_multihop_delete(name))

    def set_peer_group_bfd(self, name: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_bfd(name))

    def set_peer_group_bfd_profile(self, name: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_bfd_profile(name, value))

    def delete_peer_group_bfd_profile(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_bfd_profile_delete(name))

    def delete_peer_group_bfd_check_control_plane_failure(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_bfd_check_control_plane_failure(name))

    def set_peer_group_bfd_check_control_plane_failure(self, name: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_bfd_check_control_plane_failure(name))

    def delete_peer_group_bfd(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_bfd_delete(name))

    def set_peer_group_bfd_strict(self, name: str) -> "BgpBatchBuilder":
        return self.add_set(self._versioned_path(
            "peer-group bfd strict", "get_peer_group_bfd_strict", name))

    def delete_peer_group_bfd_strict(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self._versioned_path(
            "peer-group bfd strict", "get_peer_group_bfd_strict", name))

    def set_peer_group_bfd_strict_hold_time(self, name: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self._versioned_path(
            "peer-group bfd strict hold-time",
            "get_peer_group_bfd_strict_hold_time",
            name,
            value,
        ))

    def delete_peer_group_bfd_strict_hold_time(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self._versioned_path(
            "peer-group bfd strict hold-time",
            "get_peer_group_bfd_strict_hold_time_delete",
            name,
        ))

    def set_peer_group_solo(self, name: str) -> "BgpBatchBuilder":
        return self.add_set(self._versioned_path("peer-group solo", "get_peer_group_solo", name))

    def delete_peer_group_solo(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self._versioned_path("peer-group solo", "get_peer_group_solo", name))

    def set_peer_group_link_state(self, name: str) -> "BgpBatchBuilder":
        return self.add_set(self._versioned_path(
            "peer-group link-state", "get_peer_group_link_state", name))

    def delete_peer_group_link_state(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self._versioned_path(
            "peer-group link-state", "get_peer_group_link_state", name))

    def set_peer_group_capability_dynamic(self, name: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_capability_dynamic(name))

    def delete_peer_group_capability_dynamic(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_capability_dynamic(name))

    def set_peer_group_capability_extended_nexthop(self, name: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_capability_extended_nexthop(name))

    def delete_peer_group_capability_extended_nexthop(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_capability_extended_nexthop(name))

    def set_peer_group_capability_software_version(self, name: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_capability_software_version(name))

    def delete_peer_group_capability_software_version(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_capability_software_version(name))

    def delete_peer_group_capability(self, name: str) -> "BgpBatchBuilder":
        """Delete the ``peer-group <x> capability`` node."""
        return self.add_delete(self.m.get_peer_group_capability_delete(name))

    def set_peer_group_graceful_restart(self, name: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_graceful_restart(name, value))

    def delete_peer_group_graceful_restart(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_graceful_restart_delete(name))

    def set_peer_group_local_as(self, name: str, asn: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_local_as(name, asn))

    def set_peer_group_local_as_no_prepend_replace_as(self, name: str, asn: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_local_as_no_prepend_replace_as(name, asn))

    def set_peer_group_local_as_no_prepend(self, name: str, asn: str) -> "BgpBatchBuilder":
        """Set ``peer-group <x> local-as <asn> no-prepend``."""
        return self.add_set(self.m.get_peer_group_local_as_no_prepend(name, asn))

    def delete_peer_group_local_as_no_prepend(self, name: str, asn: str) -> "BgpBatchBuilder":
        """Delete ``local-as <asn> no-prepend`` (and replace-as below it); the local-as stays."""
        return self.add_delete(self.m.get_peer_group_local_as_no_prepend(name, asn))

    def delete_peer_group_local_as_no_prepend_replace_as(self, name: str, asn: str) -> "BgpBatchBuilder":
        """Delete ``local-as <asn> no-prepend replace-as``; no-prepend stays."""
        return self.add_delete(self.m.get_peer_group_local_as_no_prepend_replace_as(name, asn))

    def delete_peer_group_local_as(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_local_as_delete(name))

    def set_peer_group_local_role(self, name: str, role: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_local_role(name, role))

    def set_peer_group_local_role_strict(self, name: str, role: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_local_role_strict(name, role))

    def delete_peer_group_local_role(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_local_role_delete(name))

    def set_peer_group_ttl_security_hops(self, name: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_ttl_security_hops(name, value))

    def delete_peer_group_ttl_security(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_ttl_security_delete(name))

    # Peer-group path-attribute
    def set_peer_group_path_attribute_discard(self, name: str, value: str) -> "BgpBatchBuilder":
        """Add one ``peer-group <x> path-attribute discard`` value."""
        return self.add_set(self.m.get_peer_group_path_attribute_discard(name, value))

    def delete_peer_group_path_attribute_discard(self, name: str, value: str) -> "BgpBatchBuilder":
        """Delete one ``peer-group <x> path-attribute discard`` value."""
        return self.add_delete(self.m.get_peer_group_path_attribute_discard_delete(name, value))

    def set_peer_group_path_attribute_treat_as_withdraw(self, name: str, value: str) -> "BgpBatchBuilder":
        """Set ``peer-group <x> path-attribute treat-as-withdraw``."""
        return self.add_set(self.m.get_peer_group_path_attribute_treat_as_withdraw(name, value))

    def delete_peer_group_path_attribute_treat_as_withdraw(self, name: str) -> "BgpBatchBuilder":
        """Delete ``peer-group <x> path-attribute treat-as-withdraw``."""
        return self.add_delete(self.m.get_peer_group_path_attribute_treat_as_withdraw_delete(name))

    def delete_peer_group_path_attribute(self, name: str) -> "BgpBatchBuilder":
        """Delete the ``peer-group <x> path-attribute`` node."""
        return self.add_delete(self.m.get_peer_group_path_attribute_delete(name))

    # ========================================================================
    # Peer-Group Address-Family Operations
    # ========================================================================

    def set_peer_group_af(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af(name, afi))

    def delete_peer_group_af(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af(name, afi))

    def delete_peer_group_address_family(self, name: str) -> "BgpBatchBuilder":
        """Delete the ``peer-group <x> address-family`` node (every family)."""
        return self.add_delete(self.m.get_peer_group_address_family_delete(name))

    def set_peer_group_af_route_map_export(self, name: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_route_map_export(name, afi, value))

    def set_peer_group_af_route_map_import(self, name: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_route_map_import(name, afi, value))

    def delete_peer_group_af_route_map(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_route_map_delete(name, afi))

    def delete_peer_group_af_route_map_import(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_route_map_import_delete(name, afi))

    def delete_peer_group_af_route_map_export(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_route_map_export_delete(name, afi))

    def set_peer_group_af_soft_reconfiguration_inbound(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_soft_reconfiguration_inbound(name, afi))

    def delete_peer_group_af_soft_reconfiguration_inbound(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_soft_reconfiguration_inbound(name, afi))

    def delete_peer_group_af_soft_reconfiguration(self, name: str, afi: str) -> "BgpBatchBuilder":
        """Delete the ``peer-group <x> address-family <afi> soft-reconfiguration`` node."""
        return self.add_delete(self.m.get_peer_group_af_soft_reconfiguration_delete(name, afi))

    def set_peer_group_af_route_reflector_client(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_route_reflector_client(name, afi))

    def delete_peer_group_af_route_reflector_client(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_route_reflector_client(name, afi))

    def set_peer_group_af_nexthop_self(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_nexthop_self(name, afi))

    def set_peer_group_af_nexthop_self_force(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_nexthop_self_force(name, afi))

    def delete_peer_group_af_nexthop_self(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_nexthop_self(name, afi))

    def set_peer_group_af_maximum_prefix(self, name: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_maximum_prefix(name, afi, value))

    def delete_peer_group_af_maximum_prefix(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_maximum_prefix_delete(name, afi))

    # Same leaves as the neighbor AF ops above, under the peer-group.
    def set_peer_group_af_prefix_list_export(self, name: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_prefix_list_export(name, afi, value))

    def set_peer_group_af_prefix_list_import(self, name: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_prefix_list_import(name, afi, value))

    def delete_peer_group_af_prefix_list(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_prefix_list_delete(name, afi))

    def delete_peer_group_af_prefix_list_import(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_prefix_list_import_delete(name, afi))

    def delete_peer_group_af_prefix_list_export(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_prefix_list_export_delete(name, afi))

    def set_peer_group_af_filter_list_export(self, name: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_filter_list_export(name, afi, value))

    def set_peer_group_af_filter_list_import(self, name: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_filter_list_import(name, afi, value))

    def delete_peer_group_af_filter_list(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_filter_list_delete(name, afi))

    def delete_peer_group_af_filter_list_import(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_filter_list_import_delete(name, afi))

    def delete_peer_group_af_filter_list_export(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_filter_list_export_delete(name, afi))

    def set_peer_group_af_distribute_list_export(self, name: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_distribute_list_export(name, afi, value))

    def set_peer_group_af_distribute_list_import(self, name: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_distribute_list_import(name, afi, value))

    def delete_peer_group_af_distribute_list(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_distribute_list_delete(name, afi))

    def delete_peer_group_af_distribute_list_import(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_distribute_list_import_delete(name, afi))

    def delete_peer_group_af_distribute_list_export(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_distribute_list_export_delete(name, afi))

    def set_peer_group_af_route_server_client(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_route_server_client(name, afi))

    def delete_peer_group_af_route_server_client(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_route_server_client(name, afi))

    def delete_peer_group_af_nexthop_self_force(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_nexthop_self_force(name, afi))

    def set_peer_group_af_addpath_tx_all(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_addpath_tx_all(name, afi))

    def delete_peer_group_af_addpath_tx_all(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_addpath_tx_all(name, afi))

    def set_peer_group_af_addpath_tx_per_as(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_addpath_tx_per_as(name, afi))

    def delete_peer_group_af_addpath_tx_per_as(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_addpath_tx_per_as(name, afi))

    def set_peer_group_af_allowas_in_number(self, name: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_allowas_in_number(name, afi, value))

    def delete_peer_group_af_allowas_in(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_allowas_in_delete(name, afi))

    def set_peer_group_af_as_override(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_as_override(name, afi))

    def delete_peer_group_af_as_override(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_as_override(name, afi))

    def set_peer_group_af_attribute_unchanged_as_path(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_attribute_unchanged_as_path(name, afi))

    def set_peer_group_af_attribute_unchanged_med(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_attribute_unchanged_med(name, afi))

    def set_peer_group_af_attribute_unchanged_next_hop(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_attribute_unchanged_next_hop(name, afi))

    def delete_peer_group_af_attribute_unchanged_as_path(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_attribute_unchanged_as_path(name, afi))

    def delete_peer_group_af_attribute_unchanged_med(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_attribute_unchanged_med(name, afi))

    def delete_peer_group_af_attribute_unchanged_next_hop(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_attribute_unchanged_next_hop(name, afi))

    def delete_peer_group_af_attribute_unchanged(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_attribute_unchanged_delete(name, afi))

    def set_peer_group_af_default_originate(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_default_originate(name, afi))

    def set_peer_group_af_default_originate_route_map(self, name: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_default_originate_route_map(name, afi, value))

    def delete_peer_group_af_default_originate_route_map(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_default_originate_route_map_delete(name, afi))

    def delete_peer_group_af_default_originate(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_default_originate_delete(name, afi))

    def set_peer_group_af_maximum_prefix_out(self, name: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_maximum_prefix_out(name, afi, value))

    def delete_peer_group_af_maximum_prefix_out(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_maximum_prefix_out_delete(name, afi))

    def set_peer_group_af_remove_private_as(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_remove_private_as(name, afi))

    def set_peer_group_af_remove_private_as_all(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_remove_private_as_all(name, afi))

    def delete_peer_group_af_remove_private_as_all(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_remove_private_as_all(name, afi))

    def delete_peer_group_af_remove_private_as(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_remove_private_as_delete(name, afi))

    def set_peer_group_af_disable_send_community_extended(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_disable_send_community_extended(name, afi))

    def set_peer_group_af_disable_send_community_standard(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_disable_send_community_standard(name, afi))

    def delete_peer_group_af_disable_send_community_extended(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_disable_send_community_extended(name, afi))

    def delete_peer_group_af_disable_send_community_standard(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_disable_send_community_standard(name, afi))

    def delete_peer_group_af_disable_send_community(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_disable_send_community_delete(name, afi))

    def set_peer_group_af_weight(self, name: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_weight(name, afi, value))

    def delete_peer_group_af_weight(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_weight_delete(name, afi))

    def set_peer_group_af_unsuppress_map(self, name: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_unsuppress_map(name, afi, value))

    def delete_peer_group_af_unsuppress_map(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_unsuppress_map_delete(name, afi))

    def set_peer_group_af_conditionally_advertise_advertise_map(self, name: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_conditionally_advertise_advertise_map(name, afi, value))

    def set_peer_group_af_conditionally_advertise_exist_map(self, name: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_conditionally_advertise_exist_map(name, afi, value))

    def set_peer_group_af_conditionally_advertise_non_exist_map(self, name: str, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_conditionally_advertise_non_exist_map(name, afi, value))

    def delete_peer_group_af_conditionally_advertise(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_conditionally_advertise_delete(name, afi))

    def delete_peer_group_af_conditionally_advertise_exist_map(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_conditionally_advertise_exist_map_delete(name, afi))

    def delete_peer_group_af_conditionally_advertise_non_exist_map(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_conditionally_advertise_non_exist_map_delete(name, afi))

    def set_peer_group_af_nexthop_local_unchanged(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_nexthop_local_unchanged(name, afi))

    def delete_peer_group_af_nexthop_local_unchanged(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_nexthop_local_unchanged(name, afi))

    def delete_peer_group_af_nexthop_local(self, name: str, afi: str) -> "BgpBatchBuilder":
        """Delete the ``peer-group <x> address-family <afi> nexthop-local`` node."""
        return self.add_delete(self.m.get_peer_group_af_nexthop_local_delete(name, afi))

    def set_peer_group_af_capability_orf_prefix_list_receive(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_capability_orf_prefix_list_receive(name, afi))

    def set_peer_group_af_capability_orf_prefix_list_send(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_peer_group_af_capability_orf_prefix_list_send(name, afi))

    def delete_peer_group_af_capability_orf_prefix_list(self, name: str, afi: str) -> "BgpBatchBuilder":
        """Delete the ``peer-group <x> address-family <afi> capability orf prefix-list`` node."""
        return self.add_delete(self.m.get_peer_group_af_capability_orf_prefix_list_delete(name, afi))

    def delete_peer_group_af_capability_orf(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_capability_orf_delete(name, afi))

    def delete_peer_group_af_capability(self, name: str, afi: str) -> "BgpBatchBuilder":
        """Delete the ``peer-group <x> address-family <afi> capability`` node."""
        return self.add_delete(self.m.get_peer_group_af_capability_delete(name, afi))

    def delete_peer_group_af_capability_orf_prefix_list_receive(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_capability_orf_prefix_list_receive(name, afi))

    def delete_peer_group_af_capability_orf_prefix_list_send(self, name: str, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_peer_group_af_capability_orf_prefix_list_send(name, afi))

    # ========================================================================
    # Global Address-Family Operations
    # ========================================================================

    # L2VPN EVPN
    def set_af_l2vpn_evpn_advertise_all_vni(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_l2vpn_evpn_flag("advertise-all-vni"))

    def delete_af_l2vpn_evpn_advertise_all_vni(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_l2vpn_evpn_flag("advertise-all-vni"))

    def set_af_l2vpn_evpn_advertise_default_gw(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_l2vpn_evpn_flag("advertise-default-gw"))

    def delete_af_l2vpn_evpn_advertise_default_gw(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_l2vpn_evpn_flag("advertise-default-gw"))

    def set_af_l2vpn_evpn_advertise_svi_ip(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_l2vpn_evpn_flag("advertise-svi-ip"))

    def delete_af_l2vpn_evpn_advertise_svi_ip(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_l2vpn_evpn_flag("advertise-svi-ip"))

    def set_af_l2vpn_evpn_rt_auto_derive(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_l2vpn_evpn_flag("rt-auto-derive"))

    def delete_af_l2vpn_evpn_rt_auto_derive(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_l2vpn_evpn_flag("rt-auto-derive"))

    def set_af_l2vpn_evpn_disable_ead_evi_rx(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_l2vpn_evpn_flag("disable-ead-evi-rx"))

    def delete_af_l2vpn_evpn_disable_ead_evi_rx(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_l2vpn_evpn_flag("disable-ead-evi-rx"))

    def set_af_l2vpn_evpn_disable_ead_evi_tx(self) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_l2vpn_evpn_flag("disable-ead-evi-tx"))

    def delete_af_l2vpn_evpn_disable_ead_evi_tx(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_l2vpn_evpn_flag("disable-ead-evi-tx"))

    def set_af_l2vpn_evpn_advertise_pip(self, value: str) -> "BgpBatchBuilder":
        """Set ``address-family l2vpn-evpn advertise-pip <ipv4>``."""
        return self.add_set(self.m.get_af_l2vpn_evpn_advertise_pip(value))

    def delete_af_l2vpn_evpn_advertise_pip(self) -> "BgpBatchBuilder":
        """Delete ``address-family l2vpn-evpn advertise-pip``."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_advertise_pip_delete())

    def set_af_l2vpn_evpn_advertise_ipv4_unicast(self) -> "BgpBatchBuilder":
        """Set ``address-family l2vpn-evpn advertise ipv4 unicast``."""
        return self.add_set(self.m.get_af_l2vpn_evpn_advertise_ipv4_unicast())

    def delete_af_l2vpn_evpn_advertise_ipv4_unicast(self) -> "BgpBatchBuilder":
        """Delete ``address-family l2vpn-evpn advertise ipv4 unicast``."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_advertise_ipv4_unicast())

    def set_af_l2vpn_evpn_advertise_ipv4_unicast_route_map(self, value: str) -> "BgpBatchBuilder":
        """Set ``address-family l2vpn-evpn advertise ipv4 unicast route-map``."""
        return self.add_set(self.m.get_af_l2vpn_evpn_advertise_ipv4_unicast_route_map(value))

    def delete_af_l2vpn_evpn_advertise_ipv4_unicast_route_map(self) -> "BgpBatchBuilder":
        """Delete ``address-family l2vpn-evpn advertise ipv4 unicast route-map``."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_advertise_ipv4_unicast_route_map_delete())

    def delete_af_l2vpn_evpn_advertise_ipv4(self) -> "BgpBatchBuilder":
        """Delete the ``address-family l2vpn-evpn advertise ipv4`` node."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_advertise_ipv4_delete())

    def set_af_l2vpn_evpn_advertise_ipv6_unicast(self) -> "BgpBatchBuilder":
        """Set ``address-family l2vpn-evpn advertise ipv6 unicast``."""
        return self.add_set(self.m.get_af_l2vpn_evpn_advertise_ipv6_unicast())

    def delete_af_l2vpn_evpn_advertise_ipv6_unicast(self) -> "BgpBatchBuilder":
        """Delete ``address-family l2vpn-evpn advertise ipv6 unicast``."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_advertise_ipv6_unicast())

    def set_af_l2vpn_evpn_advertise_ipv6_unicast_route_map(self, value: str) -> "BgpBatchBuilder":
        """Set ``address-family l2vpn-evpn advertise ipv6 unicast route-map``."""
        return self.add_set(self.m.get_af_l2vpn_evpn_advertise_ipv6_unicast_route_map(value))

    def delete_af_l2vpn_evpn_advertise_ipv6_unicast_route_map(self) -> "BgpBatchBuilder":
        """Delete ``address-family l2vpn-evpn advertise ipv6 unicast route-map``."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_advertise_ipv6_unicast_route_map_delete())

    def delete_af_l2vpn_evpn_advertise_ipv6(self) -> "BgpBatchBuilder":
        """Delete the ``address-family l2vpn-evpn advertise ipv6`` node."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_advertise_ipv6_delete())

    def delete_af_l2vpn_evpn_advertise(self) -> "BgpBatchBuilder":
        """Delete the ``address-family l2vpn-evpn advertise`` node."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_advertise_delete())

    def set_af_l2vpn_evpn_default_originate_ipv4(self) -> "BgpBatchBuilder":
        """Set ``address-family l2vpn-evpn default-originate ipv4``."""
        return self.add_set(self.m.get_af_l2vpn_evpn_default_originate_ipv4())

    def delete_af_l2vpn_evpn_default_originate_ipv4(self) -> "BgpBatchBuilder":
        """Delete ``address-family l2vpn-evpn default-originate ipv4``."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_default_originate_ipv4())

    def set_af_l2vpn_evpn_default_originate_ipv6(self) -> "BgpBatchBuilder":
        """Set ``address-family l2vpn-evpn default-originate ipv6``."""
        return self.add_set(self.m.get_af_l2vpn_evpn_default_originate_ipv6())

    def delete_af_l2vpn_evpn_default_originate_ipv6(self) -> "BgpBatchBuilder":
        """Delete ``address-family l2vpn-evpn default-originate ipv6``."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_default_originate_ipv6())

    def delete_af_l2vpn_evpn_default_originate(self) -> "BgpBatchBuilder":
        """Delete the ``address-family l2vpn-evpn default-originate`` node."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_default_originate_delete())

    def set_af_l2vpn_evpn_rd(self, value: str) -> "BgpBatchBuilder":
        """Set ``address-family l2vpn-evpn rd``."""
        return self.add_set(self.m.get_af_l2vpn_evpn_rd(value))

    def delete_af_l2vpn_evpn_rd(self) -> "BgpBatchBuilder":
        """Delete ``address-family l2vpn-evpn rd``."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_rd_delete())

    def set_af_l2vpn_evpn_route_target_both(self, value: str) -> "BgpBatchBuilder":
        """Add one ``address-family l2vpn-evpn route-target both`` value."""
        return self.add_set(self.m.get_af_l2vpn_evpn_route_target_both(value))

    def delete_af_l2vpn_evpn_route_target_both(self, value: str) -> "BgpBatchBuilder":
        """Delete one ``address-family l2vpn-evpn route-target both`` value."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_route_target_both(value))

    def set_af_l2vpn_evpn_route_target_import(self, value: str) -> "BgpBatchBuilder":
        """Add one ``address-family l2vpn-evpn route-target import`` value."""
        return self.add_set(self.m.get_af_l2vpn_evpn_route_target_import(value))

    def delete_af_l2vpn_evpn_route_target_import(self, value: str) -> "BgpBatchBuilder":
        """Delete one ``address-family l2vpn-evpn route-target import`` value."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_route_target_import(value))

    def set_af_l2vpn_evpn_route_target_export(self, value: str) -> "BgpBatchBuilder":
        """Add one ``address-family l2vpn-evpn route-target export`` value."""
        return self.add_set(self.m.get_af_l2vpn_evpn_route_target_export(value))

    def delete_af_l2vpn_evpn_route_target_export(self, value: str) -> "BgpBatchBuilder":
        """Delete one ``address-family l2vpn-evpn route-target export`` value."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_route_target_export(value))

    def delete_af_l2vpn_evpn_route_target(self) -> "BgpBatchBuilder":
        """Delete the ``address-family l2vpn-evpn route-target`` node."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_route_target_delete())

    def set_af_l2vpn_evpn_flooding_disable(self) -> "BgpBatchBuilder":
        """Set ``address-family l2vpn-evpn flooding disable``."""
        return self.add_set(self.m.get_af_l2vpn_evpn_flooding_disable())

    def delete_af_l2vpn_evpn_flooding_disable(self) -> "BgpBatchBuilder":
        """Delete ``address-family l2vpn-evpn flooding disable``."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_flooding_disable())

    def set_af_l2vpn_evpn_flooding_head_end_replication(self) -> "BgpBatchBuilder":
        """Set ``address-family l2vpn-evpn flooding head-end-replication``."""
        return self.add_set(self.m.get_af_l2vpn_evpn_flooding_head_end_replication())

    def delete_af_l2vpn_evpn_flooding_head_end_replication(self) -> "BgpBatchBuilder":
        """Delete ``address-family l2vpn-evpn flooding head-end-replication``."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_flooding_head_end_replication())

    def delete_af_l2vpn_evpn_flooding(self) -> "BgpBatchBuilder":
        """Delete the ``address-family l2vpn-evpn flooding`` node."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_flooding_delete())

    def set_af_l2vpn_evpn_mac_vrf_soo(self, value: str) -> "BgpBatchBuilder":
        """Set ``address-family l2vpn-evpn mac-vrf soo``."""
        return self.add_set(self.m.get_af_l2vpn_evpn_mac_vrf_soo(value))

    def delete_af_l2vpn_evpn_mac_vrf_soo(self) -> "BgpBatchBuilder":
        """Delete ``address-family l2vpn-evpn mac-vrf soo``."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_mac_vrf_soo_delete())

    def delete_af_l2vpn_evpn_mac_vrf(self) -> "BgpBatchBuilder":
        """Delete the ``address-family l2vpn-evpn mac-vrf`` node."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_mac_vrf_delete())

    def set_af_l2vpn_evpn_ead_es_frag_evi_limit(self, value: str) -> "BgpBatchBuilder":
        """Set ``address-family l2vpn-evpn ead-es-frag evi-limit``."""
        return self.add_set(self.m.get_af_l2vpn_evpn_ead_es_frag_evi_limit(value))

    def delete_af_l2vpn_evpn_ead_es_frag_evi_limit(self) -> "BgpBatchBuilder":
        """Delete ``address-family l2vpn-evpn ead-es-frag evi-limit``."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_ead_es_frag_evi_limit_delete())

    def delete_af_l2vpn_evpn_ead_es_frag(self) -> "BgpBatchBuilder":
        """Delete the ``address-family l2vpn-evpn ead-es-frag`` node."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_ead_es_frag_delete())

    def set_af_l2vpn_evpn_ead_es_route_target_export(self, value: str) -> "BgpBatchBuilder":
        """Add one ``address-family l2vpn-evpn ead-es-route-target export`` value."""
        return self.add_set(self.m.get_af_l2vpn_evpn_ead_es_route_target_export(value))

    def delete_af_l2vpn_evpn_ead_es_route_target_export(self, value: str) -> "BgpBatchBuilder":
        """Delete one ``address-family l2vpn-evpn ead-es-route-target export`` value."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_ead_es_route_target_export(value))

    def delete_af_l2vpn_evpn_ead_es_route_target(self) -> "BgpBatchBuilder":
        """Delete the ``address-family l2vpn-evpn ead-es-route-target`` node."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_ead_es_route_target_delete())

    def set_af_l2vpn_evpn_vni(self, vni: str) -> "BgpBatchBuilder":
        """Create ``address-family l2vpn-evpn vni <vni>``."""
        return self.add_set(self.m.get_af_l2vpn_evpn_vni(vni))

    def delete_af_l2vpn_evpn_vni(self, vni: str) -> "BgpBatchBuilder":
        """Delete ``address-family l2vpn-evpn vni <vni>``."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_vni_delete(vni))

    def set_af_l2vpn_evpn_vni_advertise_default_gw(self, vni: str) -> "BgpBatchBuilder":
        """Set ``address-family l2vpn-evpn vni <vni> advertise-default-gw``."""
        return self.add_set(self.m.get_af_l2vpn_evpn_vni_flag(vni, "advertise-default-gw"))

    def delete_af_l2vpn_evpn_vni_advertise_default_gw(self, vni: str) -> "BgpBatchBuilder":
        """Delete ``address-family l2vpn-evpn vni <vni> advertise-default-gw``."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_vni_flag(vni, "advertise-default-gw"))

    def set_af_l2vpn_evpn_vni_advertise_svi_ip(self, vni: str) -> "BgpBatchBuilder":
        """Set ``address-family l2vpn-evpn vni <vni> advertise-svi-ip``."""
        return self.add_set(self.m.get_af_l2vpn_evpn_vni_flag(vni, "advertise-svi-ip"))

    def delete_af_l2vpn_evpn_vni_advertise_svi_ip(self, vni: str) -> "BgpBatchBuilder":
        """Delete ``address-family l2vpn-evpn vni <vni> advertise-svi-ip``."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_vni_flag(vni, "advertise-svi-ip"))

    def set_af_l2vpn_evpn_vni_rd(self, vni: str, value: str) -> "BgpBatchBuilder":
        """Set ``address-family l2vpn-evpn vni <vni> rd``."""
        return self.add_set(self.m.get_af_l2vpn_evpn_vni_rd(vni, value))

    def delete_af_l2vpn_evpn_vni_rd(self, vni: str) -> "BgpBatchBuilder":
        """Delete ``address-family l2vpn-evpn vni <vni> rd``."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_vni_rd_delete(vni))

    def set_af_l2vpn_evpn_vni_route_target_both(self, vni: str, value: str) -> "BgpBatchBuilder":
        """Add one ``address-family l2vpn-evpn vni <vni> route-target both`` value."""
        return self.add_set(self.m.get_af_l2vpn_evpn_vni_route_target_both(vni, value))

    def delete_af_l2vpn_evpn_vni_route_target_both(self, vni: str, value: str) -> "BgpBatchBuilder":
        """Delete one ``address-family l2vpn-evpn vni <vni> route-target both`` value."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_vni_route_target_both(vni, value))

    def set_af_l2vpn_evpn_vni_route_target_import(self, vni: str, value: str) -> "BgpBatchBuilder":
        """Add one ``address-family l2vpn-evpn vni <vni> route-target import`` value."""
        return self.add_set(self.m.get_af_l2vpn_evpn_vni_route_target_import(vni, value))

    def delete_af_l2vpn_evpn_vni_route_target_import(self, vni: str, value: str) -> "BgpBatchBuilder":
        """Delete one ``address-family l2vpn-evpn vni <vni> route-target import`` value."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_vni_route_target_import(vni, value))

    def set_af_l2vpn_evpn_vni_route_target_export(self, vni: str, value: str) -> "BgpBatchBuilder":
        """Add one ``address-family l2vpn-evpn vni <vni> route-target export`` value."""
        return self.add_set(self.m.get_af_l2vpn_evpn_vni_route_target_export(vni, value))

    def delete_af_l2vpn_evpn_vni_route_target_export(self, vni: str, value: str) -> "BgpBatchBuilder":
        """Delete one ``address-family l2vpn-evpn vni <vni> route-target export`` value."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_vni_route_target_export(vni, value))

    def delete_af_l2vpn_evpn_vni_route_target(self, vni: str) -> "BgpBatchBuilder":
        """Delete the ``address-family l2vpn-evpn vni <vni> route-target`` node."""
        return self.add_delete(self.m.get_af_l2vpn_evpn_vni_route_target_delete(vni))

    def delete_af_l2vpn_evpn(self) -> "BgpBatchBuilder":
        """Delete the whole ``address-family l2vpn-evpn`` node."""
        return self.add_delete(self.m.get_af_l2vpn_evpn())

    # Network
    def set_af_network(self, afi: str, prefix: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_network(afi, prefix))

    def set_af_network_route_map(self, afi: str, prefix: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_network_route_map(afi, prefix, value))

    def delete_af_network_route_map(self, afi: str, prefix: str) -> "BgpBatchBuilder":
        """Delete ``address-family <afi> network <prefix> route-map``; the network stays."""
        return self.add_delete(self.m.get_af_network_route_map_delete(afi, prefix))

    def set_af_network_backdoor(self, afi: str, prefix: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_network_backdoor(afi, prefix))

    def delete_af_network_backdoor(self, afi: str, prefix: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_network_backdoor(afi, prefix))

    def set_af_network_path_limit(self, afi: str, prefix: str, value: str) -> "BgpBatchBuilder":
        """Set ``address-family <afi> network <prefix> path-limit``."""
        return self.add_set(self.m.get_af_network_path_limit(afi, prefix, value))

    def delete_af_network_path_limit(self, afi: str, prefix: str) -> "BgpBatchBuilder":
        """Delete ``address-family <afi> network <prefix> path-limit``."""
        return self.add_delete(self.m.get_af_network_path_limit_delete(afi, prefix))

    def set_af_network_label(self, afi: str, prefix: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_network_label(afi, prefix, value))

    def set_af_network_rd(self, afi: str, prefix: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_network_rd(afi, prefix, value))

    def delete_af_network(self, afi: str, prefix: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_network_delete(afi, prefix))

    # Aggregate address
    def set_af_aggregate_address(self, afi: str, prefix: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_aggregate_address(afi, prefix))

    def set_af_aggregate_address_as_set(self, afi: str, prefix: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_aggregate_address_as_set(afi, prefix))

    def set_af_aggregate_address_summary_only(self, afi: str, prefix: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_aggregate_address_summary_only(afi, prefix))

    def set_af_aggregate_address_route_map(self, afi: str, prefix: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_aggregate_address_route_map(afi, prefix, value))

    def delete_af_aggregate_address_as_set(self, afi: str, prefix: str) -> "BgpBatchBuilder":
        """Delete ``address-family <afi> aggregate-address <prefix> as-set``; the aggregate stays."""
        return self.add_delete(self.m.get_af_aggregate_address_as_set_delete(afi, prefix))

    def delete_af_aggregate_address_summary_only(self, afi: str, prefix: str) -> "BgpBatchBuilder":
        """Delete ``address-family <afi> aggregate-address <prefix> summary-only``; the aggregate stays."""
        return self.add_delete(self.m.get_af_aggregate_address_summary_only_delete(afi, prefix))

    def delete_af_aggregate_address_route_map(self, afi: str, prefix: str) -> "BgpBatchBuilder":
        """Delete ``address-family <afi> aggregate-address <prefix> route-map``; the aggregate stays."""
        return self.add_delete(self.m.get_af_aggregate_address_route_map_delete(afi, prefix))

    def delete_af_aggregate_address(self, afi: str, prefix: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_aggregate_address_delete(afi, prefix))

    # Maximum paths
    def set_af_maximum_paths_ebgp(self, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_maximum_paths_ebgp(afi, value))

    def set_af_maximum_paths_ibgp(self, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_maximum_paths_ibgp(afi, value))

    def delete_af_maximum_paths(self, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_maximum_paths_delete(afi))

    def delete_af_maximum_paths_ebgp(self, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_maximum_paths_ebgp_delete(afi))

    def delete_af_maximum_paths_ibgp(self, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_maximum_paths_ibgp_delete(afi))

    # Redistribute
    def set_af_redistribute(self, afi: str, protocol: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_redistribute(afi, protocol))

    def set_af_redistribute_metric(self, afi: str, protocol: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_redistribute_metric(afi, protocol, value))

    def set_af_redistribute_route_map(self, afi: str, protocol: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_redistribute_route_map(afi, protocol, value))

    def set_af_redistribute_table(self, afi: str, table: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_redistribute_table(afi, table))

    def set_af_redistribute_table_metric(self, afi: str, table: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_redistribute_table_metric(afi, table, value))

    def set_af_redistribute_table_route_map(self, afi: str, table: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_redistribute_table_route_map(afi, table, value))

    def delete_af_redistribute_metric(self, afi: str, protocol: str) -> "BgpBatchBuilder":
        """Delete ``address-family <afi> redistribute <protocol> metric``; the source stays."""
        return self.add_delete(self.m.get_af_redistribute_metric_delete(afi, protocol))

    def delete_af_redistribute_route_map(self, afi: str, protocol: str) -> "BgpBatchBuilder":
        """Delete ``address-family <afi> redistribute <protocol> route-map``; the source stays."""
        return self.add_delete(self.m.get_af_redistribute_route_map_delete(afi, protocol))

    def delete_af_redistribute_table_metric(self, afi: str, table: str) -> "BgpBatchBuilder":
        """Delete ``address-family <afi> redistribute table <table> metric``; the table stays."""
        return self.add_delete(self.m.get_af_redistribute_table_metric_delete(afi, table))

    def delete_af_redistribute_table_route_map(self, afi: str, table: str) -> "BgpBatchBuilder":
        """Delete ``address-family <afi> redistribute table <table> route-map``; the table stays."""
        return self.add_delete(self.m.get_af_redistribute_table_route_map_delete(afi, table))

    def delete_af_redistribute_table(self, afi: str, table: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_redistribute_table_delete(afi, table))

    def delete_af_redistribute(self, afi: str, protocol: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_redistribute_delete(afi, protocol))

    def delete_af_redistribute_all(self, afi: str) -> "BgpBatchBuilder":
        """Delete the ``address-family <afi> redistribute`` node (every source and table)."""
        return self.add_delete(self.m.get_af_redistribute_all_delete(afi))

    # VPN operations
    def set_af_export_vpn(self, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_export_vpn(afi))

    def delete_af_export_vpn(self, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_export_vpn(afi))

    def delete_af_export(self, afi: str) -> "BgpBatchBuilder":
        """Delete the ``address-family <afi> export`` node."""
        return self.add_delete(self.m.get_af_export_delete(afi))

    def set_af_import_vpn(self, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_import_vpn(afi))

    def delete_af_import_vpn(self, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_import_vpn(afi))

    def set_af_import_vrf(self, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_import_vrf(afi, value))

    def delete_af_import_vrf(self, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_import_vrf_delete(afi, value))

    def delete_af_import(self, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_import_delete(afi))

    def set_af_label_vpn_export(self, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_label_vpn_export(afi, value))

    def delete_af_label_vpn_export(self, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_label_vpn_export_delete(afi))

    def set_af_label_vpn_allocation_mode_per_nexthop(self, afi: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_label_vpn_allocation_mode_per_nexthop(afi))

    def delete_af_label_vpn_allocation_mode(self, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_label_vpn_allocation_mode_delete(afi))

    def delete_af_label_vpn(self, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_label_vpn_delete(afi))

    def delete_af_label(self, afi: str) -> "BgpBatchBuilder":
        """Delete the ``address-family <afi> label`` node."""
        return self.add_delete(self.m.get_af_label_delete(afi))

    def set_af_nexthop_vpn_export(self, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_nexthop_vpn_export(afi, value))

    def delete_af_nexthop_vpn_export(self, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_nexthop_vpn_export_delete(afi))

    def delete_af_nexthop_vpn(self, afi: str) -> "BgpBatchBuilder":
        """Delete the ``address-family <afi> nexthop vpn`` node."""
        return self.add_delete(self.m.get_af_nexthop_vpn_delete(afi))

    def delete_af_nexthop(self, afi: str) -> "BgpBatchBuilder":
        """Delete the ``address-family <afi> nexthop`` node."""
        return self.add_delete(self.m.get_af_nexthop_delete(afi))

    def set_af_rd_vpn_export(self, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_rd_vpn_export(afi, value))

    def delete_af_rd_vpn_export(self, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_rd_vpn_export_delete(afi))

    def delete_af_rd_vpn(self, afi: str) -> "BgpBatchBuilder":
        """Delete the ``address-family <afi> rd vpn`` node."""
        return self.add_delete(self.m.get_af_rd_vpn_delete(afi))

    def delete_af_rd(self, afi: str) -> "BgpBatchBuilder":
        """Delete the ``address-family <afi> rd`` node."""
        return self.add_delete(self.m.get_af_rd_delete(afi))

    def set_af_route_target_vpn_both(self, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_route_target_vpn_both(afi, value))

    def delete_af_route_target_vpn_both(self, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_route_target_vpn_both_delete(afi))

    def set_af_route_target_vpn_export(self, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_route_target_vpn_export(afi, value))

    def delete_af_route_target_vpn_export(self, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_route_target_vpn_export_delete(afi))

    def set_af_route_target_vpn_import(self, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_route_target_vpn_import(afi, value))

    def delete_af_route_target_vpn_import(self, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_route_target_vpn_import_delete(afi))

    def delete_af_route_target_vpn(self, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_route_target_vpn_delete(afi))

    def delete_af_route_target(self, afi: str) -> "BgpBatchBuilder":
        """Delete the ``address-family <afi> route-target`` node."""
        return self.add_delete(self.m.get_af_route_target_delete(afi))

    def set_af_route_map_vpn_export(self, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_route_map_vpn_export(afi, value))

    def delete_af_route_map_vpn_export(self, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_route_map_vpn_export_delete(afi))

    def set_af_route_map_vpn_import(self, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_route_map_vpn_import(afi, value))

    def delete_af_route_map_vpn_import(self, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_route_map_vpn_import_delete(afi))

    def set_af_route_map_vrf_import(self, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_route_map_vrf_import(afi, value))

    def delete_af_route_map_vrf_import(self, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_route_map_vrf_import_delete(afi))

    def delete_af_route_map_vpn(self, afi: str) -> "BgpBatchBuilder":
        """Delete the ``address-family <afi> route-map vpn`` node."""
        return self.add_delete(self.m.get_af_route_map_vpn_delete(afi))

    def delete_af_route_map_vrf(self, afi: str) -> "BgpBatchBuilder":
        """Delete the ``address-family <afi> route-map vrf`` node."""
        return self.add_delete(self.m.get_af_route_map_vrf_delete(afi))

    def delete_af_route_map(self, afi: str) -> "BgpBatchBuilder":
        """Delete the ``address-family <afi> route-map`` node."""
        return self.add_delete(self.m.get_af_route_map_delete(afi))

    def set_af_sid_vpn_export(self, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_sid_vpn_export(afi, value))

    def delete_af_sid_vpn_export(self, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_sid_vpn_export_delete(afi))

    def delete_af_sid_vpn(self, afi: str) -> "BgpBatchBuilder":
        """Delete the ``address-family <afi> sid vpn`` node."""
        return self.add_delete(self.m.get_af_sid_vpn_delete(afi))

    def delete_af_sid(self, afi: str) -> "BgpBatchBuilder":
        """Delete the ``address-family <afi> sid`` node."""
        return self.add_delete(self.m.get_af_sid_delete(afi))

    def delete_af(self, afi: str) -> "BgpBatchBuilder":
        """Delete one whole ``address-family <afi>``."""
        return self.add_delete(self.m.get_af_delete(afi))

    def delete_address_family(self) -> "BgpBatchBuilder":
        """Delete the ``address-family`` node (every family)."""
        return self.add_delete(self.m.get_address_family_delete())

    def set_af_distance_external(self, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_distance_external(afi, value))

    def set_af_distance_internal(self, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_distance_internal(afi, value))

    def set_af_distance_local(self, afi: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_distance_local(afi, value))

    def delete_af_distance_external(self, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_distance_external_delete(afi))

    def delete_af_distance_internal(self, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_distance_internal_delete(afi))

    def delete_af_distance_local(self, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_distance_local_delete(afi))

    def set_af_distance_prefix(self, afi: str, prefix: str, distance: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_af_distance_prefix(afi, prefix, distance))

    def delete_af_distance_prefix(self, afi: str, prefix: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_distance_prefix_delete(afi, prefix))

    def delete_af_distance(self, afi: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_af_distance_delete(afi))

    # Flowspec
    def set_af_local_install_interface(self, afi: str, value: str) -> "BgpBatchBuilder":
        """Add one ``address-family <afi> local-install interface``."""
        return self.add_set(self.m.get_af_local_install_interface(afi, value))

    def delete_af_local_install_interface(self, afi: str, value: str) -> "BgpBatchBuilder":
        """Delete one ``address-family <afi> local-install interface``."""
        return self.add_delete(self.m.get_af_local_install_interface_delete(afi, value))

    def delete_af_local_install(self, afi: str) -> "BgpBatchBuilder":
        """Delete the ``address-family <afi> local-install`` node."""
        return self.add_delete(self.m.get_af_local_install_delete(afi))

    # ========================================================================
    # Listen (Dynamic Neighbors)
    # ========================================================================

    def set_listen_limit(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_listen_limit(value))

    def delete_listen_limit(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_listen_limit_delete())

    def set_listen_range(self, prefix: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_listen_range(prefix))

    def set_listen_range_peer_group(self, prefix: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_listen_range_peer_group(prefix, value))

    def delete_listen_range(self, prefix: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_listen_range_delete(prefix))

    def delete_listen(self) -> "BgpBatchBuilder":
        """Delete the ``listen`` node (limit and every range)."""
        return self.add_delete(self.m.get_listen_delete())

    # ========================================================================
    # BMP
    # ========================================================================

    def set_bmp_mirror_buffer_limit(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_bmp_mirror_buffer_limit(value))

    def delete_bmp_mirror_buffer_limit(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_bmp_mirror_buffer_limit_delete())

    def set_bmp_target(self, name: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_bmp_target(name))

    def set_bmp_target_address(self, name: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_bmp_target_address(name, value))

    def set_bmp_target_port(self, name: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_bmp_target_port(name, value))

    def set_bmp_target_min_retry(self, name: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_bmp_target_min_retry(name, value))

    def set_bmp_target_max_retry(self, name: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_bmp_target_max_retry(name, value))

    def set_bmp_target_mirror(self, name: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_bmp_target_mirror(name))

    def set_bmp_target_monitor(self, name: str, afi: str, policy: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_bmp_target_monitor(name, afi, policy))

    def delete_bmp_target_monitor(self, name: str, afi: str, policy: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_bmp_target_monitor(name, afi, policy))

    def delete_bmp_target_monitor_afi(self, name: str, afi: str) -> "BgpBatchBuilder":
        """Delete ``bmp target <t> monitor <afi>`` (every policy of the family)."""
        return self.add_delete(self.m.get_bmp_target_monitor_afi_delete(name, afi))

    def delete_bmp_target_monitor_all(self, name: str) -> "BgpBatchBuilder":
        """Delete the ``bmp target <t> monitor`` node."""
        return self.add_delete(self.m.get_bmp_target_monitor_all_delete(name))

    def delete_bmp(self) -> "BgpBatchBuilder":
        """Delete the whole ``bmp`` node."""
        return self.add_delete(self.m.get_bmp_delete())

    def delete_bmp_target(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_bmp_target_delete(name))

    def delete_bmp_target_address(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_bmp_target_address_delete(name))

    def delete_bmp_target_port(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_bmp_target_port_delete(name))

    def delete_bmp_target_min_retry(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_bmp_target_min_retry_delete(name))

    def delete_bmp_target_max_retry(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_bmp_target_max_retry_delete(name))

    def delete_bmp_target_mirror(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_bmp_target_mirror_delete(name))

    def set_bmp_target_source_interface(self, name: str, value: str) -> "BgpBatchBuilder":
        return self.add_set(self._versioned_path(
            "bmp source-interface", "get_bmp_target_source_interface", name, value))

    def delete_bmp_target_source_interface(self, name: str) -> "BgpBatchBuilder":
        return self.add_delete(self._versioned_path(
            "bmp source-interface", "get_bmp_target_source_interface_delete", name))

    # ========================================================================
    # SID / SRv6
    # ========================================================================

    def set_sid_vpn_per_vrf_export(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_sid_vpn_per_vrf_export(value))

    def delete_sid_vpn_per_vrf_export(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_sid_vpn_per_vrf_export_delete())

    def delete_sid_vpn_per_vrf(self) -> "BgpBatchBuilder":
        """Delete the ``sid vpn per-vrf`` node."""
        return self.add_delete(self.m.get_sid_vpn_per_vrf_delete())

    def delete_sid_vpn(self) -> "BgpBatchBuilder":
        """Delete the ``sid vpn`` node."""
        return self.add_delete(self.m.get_sid_vpn_delete())

    def delete_sid(self) -> "BgpBatchBuilder":
        """Delete the ``sid`` node."""
        return self.add_delete(self.m.get_sid_delete())

    def set_srv6_locator(self, value: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_srv6_locator(value))

    def delete_srv6_locator(self) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_srv6_locator_delete())

    def delete_srv6(self) -> "BgpBatchBuilder":
        """Delete the ``srv6`` node."""
        return self.add_delete(self.m.get_srv6_delete())

    # ========================================================================
    # Interface MPLS
    # ========================================================================

    def set_interface_mpls_forwarding(self, interface: str) -> "BgpBatchBuilder":
        return self.add_set(self.m.get_interface_mpls_forwarding(interface))

    def delete_interface(self, interface: str) -> "BgpBatchBuilder":
        return self.add_delete(self.m.get_interface_delete(interface))

    def delete_interface_mpls(self, interface: str) -> "BgpBatchBuilder":
        """Delete the ``interface <if> mpls`` node."""
        return self.add_delete(self.m.get_interface_mpls_delete(interface))

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        nodes = self.m.versioned_nodes()
        return {
            "version": self.version,
            "features": {
                "neighbors": {
                    "supported": True,
                    "description": "BGP neighbor configuration",
                },
                "peer_groups": {
                    "supported": True,
                    "description": "BGP peer group templates",
                },
                "address_families": {
                    "supported": True,
                    "description": "Address family configuration (IPv4/IPv6 unicast, multicast, VPN, flowspec, L2VPN EVPN)",
                },
                "listen_ranges": {
                    "supported": True,
                    "description": "Dynamic neighbor listen ranges",
                },
                "bmp": {
                    "supported": True,
                    "description": "BGP Monitoring Protocol",
                    "monitor_policies": sorted(self.m.bmp_monitor_policies()),
                    "monitor_afis": self.m.bmp_monitor_afis(),
                    "source_interface": "bmp source-interface" in nodes,
                },
                "srv6": {
                    "supported": True,
                    "description": "Segment Routing v6",
                },
                "local_role": {
                    "supported": True,
                    "description": "RFC 9234 BGP role (customer/peer/provider)",
                    "values": self.m.local_roles(),
                },
                "path_attribute": {
                    "supported": True,
                    "description": "Path attribute filtering (treat-as-withdraw)",
                },
                "path_attribute_discard": {"supported": self.m.path_attribute_discard_safe()},
                "redistribute": {
                    "supported": True,
                    "description": "Route redistribution per address family",
                    "protocols": {
                        "ipv4-unicast": sorted(self.m.redistribute_ipv4_protocols()),
                        "ipv6-unicast": sorted(self.m.redistribute_ipv6_protocols()),
                    },
                },
                "l2vpn_evpn_control_flags": {
                    "supported": bool(self.m.l2vpn_evpn_control_flags()),
                    "flags": sorted(self.m.l2vpn_evpn_control_flags()),
                    "description": "L2VPN EVPN address-family control flags",
                },
                "l2vpn_evpn_advertise_pip": {"supported": True},
                "flowspec_local_install": {"supported": True},
                "l2vpn_evpn_vni_flags": {
                    "supported": bool(self.m.l2vpn_evpn_vni_flags()),
                    "flags": sorted(self.m.l2vpn_evpn_vni_flags()),
                },
                "remote_as": {
                    "supported": True,
                    "values": self.m.remote_as_keywords(),
                },
                "label_vpn_export": {
                    "supported": True,
                    "values": self.m.export_keywords(),
                },
                "sid_export": {
                    "supported": True,
                    "values": self.m.export_keywords(),
                },
                "neighbor_link_state": {"supported": "neighbor link-state" in nodes},
                "peer_group_link_state": {"supported": "peer-group link-state" in nodes},
                "neighbor_bfd_strict": {"supported": "neighbor bfd strict" in nodes},
                "peer_group_bfd_strict": {"supported": "peer-group bfd strict" in nodes},
                "peer_group_solo": {"supported": "peer-group solo" in nodes},
                "as_notation": {
                    "supported": "as-notation" in nodes,
                    "values": self.m.as_notation_values(),
                },
                "bestpath_bandwidth": {
                    "supported": True,
                    "values": self.m.bestpath_bandwidth_values(),
                },
                "bestpath_med": {
                    "supported": True,
                    "values": self.m.bestpath_med_values(),
                },
                "graceful_restart": {
                    "supported": True,
                    "values": self.m.graceful_restart_values(),
                },
                "labeled_unicast": {
                    "supported": True,
                    "values": self.m.labeled_unicast_values(),
                },
                "input_queue_limit": {"supported": "input-queue-limit" in nodes},
                "output_queue_limit": {"supported": "output-queue-limit" in nodes},
                "update_delay": {"supported": "update-delay establish-wait" in nodes},
                "remote_as_auto": {"supported": "remote-as auto" in nodes},
                "l2vpn_evpn_advertise_all_vni": {
                    "supported": "advertise-all-vni" in self.m.l2vpn_evpn_control_flags(),
                },
            },
            "values": {"import_vrf_keywords": self.m.import_vrf_keywords()},
            "ranges": self.m.ranges(),
            "redistribute_table_afis": sorted(self.m.redistribute_table_afis()),
            "maximum_paths_afis": sorted(self.m.maximum_paths_afis()),
            "address_family_types": {
                "neighbor": self.m.neighbor_address_families(),
                "peer_group": self.m.peer_group_address_families(),
                "global": self.m.address_families(),
            },
            "address_family_leaves": {
                "neighbor": {
                    afi: sorted(self.m.neighbor_af_leaves(afi))
                    for afi in self.m.neighbor_address_families()
                },
                "peer_group": {
                    afi: sorted(self.m.peer_group_af_leaves(afi))
                    for afi in self.m.peer_group_address_families()
                },
                "global": {
                    afi: sorted(self.m.af_leaves(afi))
                    for afi in self.m.address_families()
                },
            },
        }
