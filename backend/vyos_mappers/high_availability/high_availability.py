"""High-availability command mapper.

The shared class holds the commands both labs have. The 1.5 subclass adds the
VRRP ``health-check timeout`` leaves and ``vrrp snmp trap``, and takes an IPv6
network address as a virtual address.
"""

from typing import Any, Dict, List, Tuple

from vyos_builders.value_checks import (
    choice,
    decimal_number,
    description,
    host_address,
    interface_name,
    ip_address,
    limited_text,
    number,
)

from ..base import VersionedNodeMapper

BASE = ["high-availability"]

# Numeric bounds from the lab validators.
RANGES: Dict[str, Dict[str, int]] = {
    "vrid": {"min": 1, "max": 255},
    "priority": {"min": 1, "max": 255},
    "advertise_interval": {"min": 1, "max": 255},
    "preempt_delay": {"min": 0, "max": 1000},
    "startup_delay": {"min": 1, "max": 600},
    # The one decimal leaf (`numeric --range 0.000-1000 --float`, any number of decimals).
    "garp_interval": {"min": 0, "max": 1000},
    "garp_master_delay": {"min": 1, "max": 1000},
    # val_help also lists 0 (no refresh), which the validator refuses.
    "garp_master_refresh": {"min": 1, "max": 255},
    "garp_master_refresh_repeat": {"min": 1, "max": 255},
    "garp_master_repeat": {"min": 1, "max": 255},
    # `numeric --positive` and no val_help on both labs, so the lab names no upper bound; u32 here.
    "health_check_failure_count": {"min": 1, "max": 4294967295},
    "health_check_interval": {"min": 1, "max": 4294967295},
    # The virtual server's and the real server's port.
    "port": {"min": 0, "max": 65535},
    # val_help says 1-600; the validator takes 1-3600.
    "delay_loop": {"min": 1, "max": 3600},
    "fwmark": {"min": 1, "max": 2147483647},
    "connection_timeout": {"min": 1, "max": 86400},
    "persistence_timeout": {"min": 1, "max": 86400},
}

# vrrp group authentication password (`.{1,8}`, which counts bytes).
PASSWORD_MAX_BYTES = 8


class HighAvailabilityMapper(VersionedNodeMapper):
    """Shared high-availability commands. 1.5-only path methods live on the subclass."""

    # virtual-server forward-method allowed values (both labs). `dr` is the
    # keepalived name, not a CLI value, and validate-value rejects it.
    _FORWARD_METHODS = ("direct", "nat", "tunnel")

    # virtual-server algorithm allowed values (both labs).
    _ALGORITHMS = (
        "round-robin",
        "weighted-round-robin",
        "least-connection",
        "weighted-least-connection",
        "source-hashing",
        "destination-hashing",
        "locality-based-least-connection",
    )

    # virtual-server protocol allowed values (both labs).
    _PROTOCOLS = ("tcp", "udp")

    # vrrp group authentication type allowed values (both labs).
    _AUTH_TYPES = ("plaintext-password", "ah")

    # vrrp global-parameters version: numeric --range 2-3 (both labs).
    _VRRP_VERSIONS = ("2", "3")

    # Version-only node -> every path method under it (on the subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        "vrrp group health-check timeout": (
            "get_vrrp_group_health_check_timeout_path",
            "get_vrrp_group_health_check_timeout_delete_path",
        ),
        "vrrp sync-group health-check timeout": (
            "get_vrrp_sync_group_health_check_timeout_path",
            "get_vrrp_sync_group_health_check_timeout_delete_path",
        ),
        "vrrp snmp trap": ("get_vrrp_snmp_trap_path",),
    }

    # ========================================================================
    # Core
    # ========================================================================

    def parse_config(self, full_config: Any) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_ha_config

        return parse_ha_config(self, full_config)

    def forward_methods(self) -> List[str]:
        return list(self._FORWARD_METHODS)

    def algorithms(self) -> List[str]:
        return list(self._ALGORITHMS)

    def protocols(self) -> List[str]:
        return list(self._PROTOCOLS)

    def auth_types(self) -> List[str]:
        return list(self._AUTH_TYPES)

    def vrrp_versions(self) -> List[str]:
        return list(self._VRRP_VERSIONS)

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    def address_allows_ipv6_network(self) -> bool:
        """1.4 validates a virtual address as ``ip-host``, which refuses an IPv6 address whose
        host bits are all zero below /127. The 1.5 subclass accepts it."""
        return False

    def _number(self, label: str, key: str, value: str) -> str:
        return number(label, value, self.ranges()[key])

    def _garp_interval(self, value: str) -> str:
        return decimal_number("garp interval", value, self.ranges()["garp_interval"])

    def _host(self, label: str, value: str) -> str:
        return host_address(label, value, self.address_allows_ipv6_network())

    # ========================================================================
    # HA global
    # ========================================================================

    def get_ha_disable_path(self) -> List[str]:
        return BASE + ["disable"]

    # ========================================================================
    # Operational commands
    # ========================================================================

    def get_vrrp_show_path(self) -> List[str]:
        """Op path of ``show vrrp`` (both labs)."""
        return ["vrrp"]

    def get_ha_config_path(self) -> List[str]:
        """Config path of the whole section: its own ``disable`` stops VRRP too."""
        return list(BASE)

    def enabled_vrrp_addresses(self, section: Dict[str, Any]) -> Dict[str, List[str]]:
        """Each VRRP group that should be running -> its virtual addresses, sorted.

        ``section`` is the configuration below ``high-availability``.
        """
        if "disable" in section:
            return {}
        raw = (section.get("vrrp") or {}).get("group") or {}
        return {
            group["name"]: sorted(entry["address"] for entry in group["addresses"])
            for group in self.parse_config({"high-availability": section})["vrrp"]["groups"]
            if "disable" not in (raw.get(group["name"]) or {})
        }

    # ========================================================================
    # VRRP global parameters
    # ========================================================================

    def get_vrrp_global_params_path(self) -> List[str]:
        return BASE + ["vrrp", "global-parameters"]

    def get_vrrp_global_startup_delay_path(self, value: str) -> List[str]:
        return BASE + ["vrrp", "global-parameters", "startup-delay", self._number("startup-delay", "startup_delay", value)]

    def get_vrrp_global_startup_delay_delete_path(self) -> List[str]:
        return BASE + ["vrrp", "global-parameters", "startup-delay"]

    def get_vrrp_global_version_path(self, value: str) -> List[str]:
        return BASE + ["vrrp", "global-parameters", "version", choice("version", value, self._VRRP_VERSIONS)]

    def get_vrrp_global_version_delete_path(self) -> List[str]:
        return BASE + ["vrrp", "global-parameters", "version"]

    def get_vrrp_global_garp_path(self) -> List[str]:
        return BASE + ["vrrp", "global-parameters", "garp"]

    def get_vrrp_global_garp_interval_path(self, value: str) -> List[str]:
        return BASE + ["vrrp", "global-parameters", "garp", "interval", self._garp_interval(value)]

    def get_vrrp_global_garp_interval_delete_path(self) -> List[str]:
        return BASE + ["vrrp", "global-parameters", "garp", "interval"]

    def get_vrrp_global_garp_master_delay_path(self, value: str) -> List[str]:
        return BASE + ["vrrp", "global-parameters", "garp", "master-delay", self._number("garp master-delay", "garp_master_delay", value)]

    def get_vrrp_global_garp_master_delay_delete_path(self) -> List[str]:
        return BASE + ["vrrp", "global-parameters", "garp", "master-delay"]

    def get_vrrp_global_garp_master_refresh_path(self, value: str) -> List[str]:
        return BASE + ["vrrp", "global-parameters", "garp", "master-refresh", self._number("garp master-refresh", "garp_master_refresh", value)]

    def get_vrrp_global_garp_master_refresh_delete_path(self) -> List[str]:
        return BASE + ["vrrp", "global-parameters", "garp", "master-refresh"]

    def get_vrrp_global_garp_master_refresh_repeat_path(self, value: str) -> List[str]:
        return BASE + ["vrrp", "global-parameters", "garp", "master-refresh-repeat", self._number("garp master-refresh-repeat", "garp_master_refresh_repeat", value)]

    def get_vrrp_global_garp_master_refresh_repeat_delete_path(self) -> List[str]:
        return BASE + ["vrrp", "global-parameters", "garp", "master-refresh-repeat"]

    def get_vrrp_global_garp_master_repeat_path(self, value: str) -> List[str]:
        return BASE + ["vrrp", "global-parameters", "garp", "master-repeat", self._number("garp master-repeat", "garp_master_repeat", value)]

    def get_vrrp_global_garp_master_repeat_delete_path(self) -> List[str]:
        return BASE + ["vrrp", "global-parameters", "garp", "master-repeat"]

    def get_vrrp_snmp_path(self) -> List[str]:
        return BASE + ["vrrp", "snmp"]

    # ========================================================================
    # VRRP group
    # ========================================================================

    def get_vrrp_group_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name]

    def get_vrrp_group_vrid_path(self, name: str, vrid: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "vrid", self._number("vrid", "vrid", vrid)]

    def get_vrrp_group_interface_path(self, name: str, interface: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "interface", interface_name("interface", interface)]

    def get_vrrp_group_address_path(self, name: str, address: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "address", self._host("address", address)]

    def get_vrrp_group_address_interface_path(self, name: str, address: str, interface: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "address", self._host("address", address), "interface", interface_name("address interface", interface)]

    def get_vrrp_group_address_interface_delete_path(self, name: str, address: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "address", self._host("address", address), "interface"]

    def get_vrrp_group_excluded_address_path(self, name: str, address: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "excluded-address", self._host("excluded-address", address)]

    def get_vrrp_group_excluded_address_interface_path(self, name: str, address: str, interface: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "excluded-address", self._host("excluded-address", address), "interface", interface_name("excluded-address interface", interface)]

    def get_vrrp_group_excluded_address_interface_delete_path(self, name: str, address: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "excluded-address", self._host("excluded-address", address), "interface"]

    def get_vrrp_group_priority_path(self, name: str, priority: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "priority", self._number("priority", "priority", priority)]

    def get_vrrp_group_priority_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "priority"]

    def get_vrrp_group_advertise_interval_path(self, name: str, interval: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "advertise-interval", self._number("advertise-interval", "advertise_interval", interval)]

    def get_vrrp_group_advertise_interval_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "advertise-interval"]

    def get_vrrp_group_auth_type_path(self, name: str, auth_type: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "authentication", "type", choice("authentication type", auth_type, self._AUTH_TYPES)]

    def get_vrrp_group_auth_password_path(self, name: str, password: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "authentication", "password", limited_text("authentication password", password, PASSWORD_MAX_BYTES)]

    def get_vrrp_group_auth_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "authentication"]

    def get_vrrp_group_preempt_delay_path(self, name: str, delay: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "preempt-delay", self._number("preempt-delay", "preempt_delay", delay)]

    def get_vrrp_group_preempt_delay_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "preempt-delay"]

    def get_vrrp_group_no_preempt_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "no-preempt"]

    def get_vrrp_group_peer_address_path(self, name: str, peer: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "peer-address", ip_address("peer-address", peer)]

    def get_vrrp_group_hello_source_address_path(self, name: str, addr: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "hello-source-address", ip_address("hello-source-address", addr)]

    def get_vrrp_group_hello_source_address_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "hello-source-address"]

    def get_vrrp_group_rfc3768_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "rfc3768-compatibility"]

    def get_vrrp_group_disable_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "disable"]

    def get_vrrp_group_description_path(self, name: str, desc: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "description", description(desc)]

    def get_vrrp_group_description_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "description"]

    def get_vrrp_group_garp_interval_path(self, name: str, value: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "garp", "interval", self._garp_interval(value)]

    def get_vrrp_group_garp_interval_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "garp", "interval"]

    def get_vrrp_group_garp_master_delay_path(self, name: str, value: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "garp", "master-delay", self._number("garp master-delay", "garp_master_delay", value)]

    def get_vrrp_group_garp_master_delay_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "garp", "master-delay"]

    def get_vrrp_group_garp_master_refresh_path(self, name: str, value: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "garp", "master-refresh", self._number("garp master-refresh", "garp_master_refresh", value)]

    def get_vrrp_group_garp_master_refresh_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "garp", "master-refresh"]

    def get_vrrp_group_garp_master_refresh_repeat_path(self, name: str, value: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "garp", "master-refresh-repeat", self._number("garp master-refresh-repeat", "garp_master_refresh_repeat", value)]

    def get_vrrp_group_garp_master_refresh_repeat_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "garp", "master-refresh-repeat"]

    def get_vrrp_group_garp_master_repeat_path(self, name: str, value: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "garp", "master-repeat", self._number("garp master-repeat", "garp_master_repeat", value)]

    def get_vrrp_group_garp_master_repeat_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "garp", "master-repeat"]

    def get_vrrp_group_garp_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "garp"]

    def get_vrrp_group_health_check_failure_count_path(self, name: str, value: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "health-check", "failure-count", self._number("health-check failure-count", "health_check_failure_count", value)]

    def get_vrrp_group_health_check_failure_count_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "health-check", "failure-count"]

    def get_vrrp_group_health_check_interval_path(self, name: str, value: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "health-check", "interval", self._number("health-check interval", "health_check_interval", value)]

    def get_vrrp_group_health_check_interval_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "health-check", "interval"]

    def get_vrrp_group_health_check_ping_path(self, name: str, value: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "health-check", "ping", ip_address("health-check ping", value)]

    def get_vrrp_group_health_check_ping_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "health-check", "ping"]

    def get_vrrp_group_health_check_script_path(self, name: str, value: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "health-check", "script", value]

    def get_vrrp_group_health_check_script_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "health-check", "script"]

    def get_vrrp_group_health_check_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "health-check"]

    def get_vrrp_group_track_interface_path(self, name: str, iface: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "track", "interface", interface_name("track interface", iface)]

    def get_vrrp_group_track_exclude_vrrp_interface_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "track", "exclude-vrrp-interface"]

    def get_vrrp_group_track_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "track"]

    def get_vrrp_group_transition_script_backup_path(self, name: str, script: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "transition-script", "backup", script]

    def get_vrrp_group_transition_script_backup_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "transition-script", "backup"]

    def get_vrrp_group_transition_script_fault_path(self, name: str, script: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "transition-script", "fault", script]

    def get_vrrp_group_transition_script_fault_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "transition-script", "fault"]

    def get_vrrp_group_transition_script_master_path(self, name: str, script: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "transition-script", "master", script]

    def get_vrrp_group_transition_script_master_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "transition-script", "master"]

    def get_vrrp_group_transition_script_stop_path(self, name: str, script: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "transition-script", "stop", script]

    def get_vrrp_group_transition_script_stop_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "transition-script", "stop"]

    def get_vrrp_group_transition_script_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "group", name, "transition-script"]

    # ========================================================================
    # VRRP sync group
    # ========================================================================

    def get_vrrp_sync_group_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "sync-group", name]

    def get_vrrp_sync_group_member_path(self, name: str, member: str) -> List[str]:
        return BASE + ["vrrp", "sync-group", name, "member", member]

    def get_vrrp_sync_group_health_check_failure_count_path(self, name: str, value: str) -> List[str]:
        return BASE + ["vrrp", "sync-group", name, "health-check", "failure-count", self._number("health-check failure-count", "health_check_failure_count", value)]

    def get_vrrp_sync_group_health_check_failure_count_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "sync-group", name, "health-check", "failure-count"]

    def get_vrrp_sync_group_health_check_interval_path(self, name: str, value: str) -> List[str]:
        return BASE + ["vrrp", "sync-group", name, "health-check", "interval", self._number("health-check interval", "health_check_interval", value)]

    def get_vrrp_sync_group_health_check_interval_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "sync-group", name, "health-check", "interval"]

    def get_vrrp_sync_group_health_check_ping_path(self, name: str, value: str) -> List[str]:
        return BASE + ["vrrp", "sync-group", name, "health-check", "ping", ip_address("health-check ping", value)]

    def get_vrrp_sync_group_health_check_ping_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "sync-group", name, "health-check", "ping"]

    def get_vrrp_sync_group_health_check_script_path(self, name: str, value: str) -> List[str]:
        return BASE + ["vrrp", "sync-group", name, "health-check", "script", value]

    def get_vrrp_sync_group_health_check_script_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "sync-group", name, "health-check", "script"]

    def get_vrrp_sync_group_health_check_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "sync-group", name, "health-check"]

    def get_vrrp_sync_group_transition_script_backup_path(self, name: str, script: str) -> List[str]:
        return BASE + ["vrrp", "sync-group", name, "transition-script", "backup", script]

    def get_vrrp_sync_group_transition_script_backup_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "sync-group", name, "transition-script", "backup"]

    def get_vrrp_sync_group_transition_script_fault_path(self, name: str, script: str) -> List[str]:
        return BASE + ["vrrp", "sync-group", name, "transition-script", "fault", script]

    def get_vrrp_sync_group_transition_script_fault_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "sync-group", name, "transition-script", "fault"]

    def get_vrrp_sync_group_transition_script_master_path(self, name: str, script: str) -> List[str]:
        return BASE + ["vrrp", "sync-group", name, "transition-script", "master", script]

    def get_vrrp_sync_group_transition_script_master_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "sync-group", name, "transition-script", "master"]

    def get_vrrp_sync_group_transition_script_stop_path(self, name: str, script: str) -> List[str]:
        return BASE + ["vrrp", "sync-group", name, "transition-script", "stop", script]

    def get_vrrp_sync_group_transition_script_stop_delete_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "sync-group", name, "transition-script", "stop"]

    def get_vrrp_sync_group_transition_script_path(self, name: str) -> List[str]:
        return BASE + ["vrrp", "sync-group", name, "transition-script"]

    # ========================================================================
    # Virtual server
    # ========================================================================

    def get_virtual_server_path(self, name: str) -> List[str]:
        return BASE + ["virtual-server", name]

    def get_virtual_server_address_path(self, name: str, address: str) -> List[str]:
        return BASE + ["virtual-server", name, "address", ip_address("address", address)]

    def get_virtual_server_address_delete_path(self, name: str) -> List[str]:
        return BASE + ["virtual-server", name, "address"]

    def get_virtual_server_algorithm_path(self, name: str, algorithm: str) -> List[str]:
        return BASE + ["virtual-server", name, "algorithm", choice("algorithm", algorithm, self._ALGORITHMS)]

    def get_virtual_server_algorithm_delete_path(self, name: str) -> List[str]:
        return BASE + ["virtual-server", name, "algorithm"]

    def get_virtual_server_delay_loop_path(self, name: str, value: str) -> List[str]:
        return BASE + ["virtual-server", name, "delay-loop", self._number("delay-loop", "delay_loop", value)]

    def get_virtual_server_delay_loop_delete_path(self, name: str) -> List[str]:
        return BASE + ["virtual-server", name, "delay-loop"]

    def get_virtual_server_forward_method_path(self, name: str, method: str) -> List[str]:
        return BASE + ["virtual-server", name, "forward-method", choice("forward-method", method, self._FORWARD_METHODS)]

    def get_virtual_server_forward_method_delete_path(self, name: str) -> List[str]:
        return BASE + ["virtual-server", name, "forward-method"]

    def get_virtual_server_fwmark_path(self, name: str, value: str) -> List[str]:
        return BASE + ["virtual-server", name, "fwmark", self._number("fwmark", "fwmark", value)]

    def get_virtual_server_fwmark_delete_path(self, name: str) -> List[str]:
        return BASE + ["virtual-server", name, "fwmark"]

    def get_virtual_server_persistence_timeout_path(self, name: str, value: str) -> List[str]:
        return BASE + ["virtual-server", name, "persistence-timeout", self._number("persistence-timeout", "persistence_timeout", value)]

    def get_virtual_server_persistence_timeout_delete_path(self, name: str) -> List[str]:
        return BASE + ["virtual-server", name, "persistence-timeout"]

    def get_virtual_server_port_path(self, name: str, port: str) -> List[str]:
        return BASE + ["virtual-server", name, "port", self._number("port", "port", port)]

    def get_virtual_server_port_delete_path(self, name: str) -> List[str]:
        return BASE + ["virtual-server", name, "port"]

    def get_virtual_server_protocol_path(self, name: str, protocol: str) -> List[str]:
        return BASE + ["virtual-server", name, "protocol", choice("protocol", protocol, self._PROTOCOLS)]

    def get_virtual_server_protocol_delete_path(self, name: str) -> List[str]:
        return BASE + ["virtual-server", name, "protocol"]

    # The template has no check on the ``real-server`` tag, so the router may hold a name or a
    # prefix there. The builder checks the address of a new one; the leaves below take what is stored.

    def get_virtual_server_real_server_path(self, name: str, real_server: str) -> List[str]:
        return BASE + ["virtual-server", name, "real-server", real_server]

    def get_virtual_server_real_server_port_path(self, name: str, real_server: str, port: str) -> List[str]:
        return BASE + ["virtual-server", name, "real-server", real_server, "port", self._number("port", "port", port)]

    def get_virtual_server_real_server_connection_timeout_path(self, name: str, real_server: str, value: str) -> List[str]:
        return BASE + ["virtual-server", name, "real-server", real_server, "connection-timeout", self._number("connection-timeout", "connection_timeout", value)]

    def get_virtual_server_real_server_connection_timeout_delete_path(self, name: str, real_server: str) -> List[str]:
        return BASE + ["virtual-server", name, "real-server", real_server, "connection-timeout"]

    def get_virtual_server_real_server_health_check_path(self, name: str, real_server: str) -> List[str]:
        return BASE + ["virtual-server", name, "real-server", real_server, "health-check"]

    def get_virtual_server_real_server_health_check_script_path(self, name: str, real_server: str, script: str) -> List[str]:
        return BASE + ["virtual-server", name, "real-server", real_server, "health-check", "script", script]
