"""VyOS 1.5 system mapper.

On 1.5 the local syslog target is ``local`` and remote hosts sit under
``remote``; ``preserve-fqdn`` and ``marker`` sit directly under ``syslog``; the
flow-accounting ``interface`` list sits under ``flow-accounting netflow``;
``conntrack modules`` has ``rtsp``; ``option performance`` has other profile
names and is ``multi:``; ``conntrack log queue-size`` goes up to 2147483647;
an encrypted login password may be a yescrypt hash;
and these nodes exist only here (lab template tree)::

  syslog marker disable
  syslog remote <host> vrf <name>
  syslog remote <host> tls               a bare node is TLS on, mode anon
  syslog remote <host> tls auth-mode <mode>, ca-certificate|certificate <name>
  syslog remote <host> tls permitted-peer <name>                  multi
  login operator-group <name> command-policy allow <command>      multi
  login user <name> operator group <operator-group>               multi
  login user <name> authentication principal <name>               multi
  flow-accounting netflow active-timeout|inactive-timeout <0-2147483647>
  flow-accounting netflow server <ip> source-address|source-interface <value>
  sflow enable-egress | vpp
  frr profile <traditional|datacenter>
  option kernel cpu disable-nmi-watchdog
  option kernel cpu isolate-cpus|nohz-full|rcu-no-cbs <cpu list>
  option kernel memory default-hugepage-size <2M|1G>
  option kernel memory disable-numa-balancing
  option kernel memory hugepage-size <2M|1G> hugepage-count <1-100000>  tag
  option kernel disable-hpet | disable-mce | disable-softlockup
  option reboot-on-upgrade-failure <5-30>
  option resource-limits max-map-count <65530-2147483647>
  option resource-limits shmmax <8589934592-18446744073709551615>
  watchdog timeout <1-65535>, reboot-timeout|shutdown-timeout <60-65535>, module <name>
  wireless country-code <iso code>

Path methods do not re-check the node: the builder already called
``require_node``.
"""

from typing import Dict, List, Tuple

from vyos_builders.value_checks import interface_name, vrf_name

from ...ip_protocols import IP_PROTOCOLS, PROTOCOL_KEYWORDS
from ...vrf_names import VRF_NAME_CHARACTERS_V1_5
from ..system import (
    CONNTRACK_MODULES,
    FLOW_ACCOUNTING,
    LCD_MODELS,
    PASSWORD_HASHES,
    SFLOW,
    SYSLOG,
    SystemMapper,
)

NETFLOW = FLOW_ACCOUNTING + ["netflow"]
OPTION = ["system", "option"]
KERNEL = OPTION + ["kernel"]
WATCHDOG = ["system", "watchdog"]

# Lab `allowed:` lines of the leaves only 1.5 has.
FRR_PROFILES: Tuple[str, ...] = ("traditional", "datacenter")
SYSLOG_TLS_AUTH_MODES: Tuple[str, ...] = ("anon", "fingerprint", "certvalid", "name")
HUGEPAGE_SIZES: Tuple[str, ...] = ("2M", "1G")
PERFORMANCE_PROFILES: Tuple[str, ...] = (
    "network-throughput",
    "network-latency",
    "power-save",
    "virtual-host",
    "virtual-guest",
)
WIRELESS_COUNTRY_CODES: Tuple[str, ...] = tuple(
    """
    00 ad ae af ai al am an ar as at au aw az ba bb bd be bf bg bh bl bm bn bo br bs bt by bz ca cf ch ci cl cn co
    cr cu cx cy cz de dk dm do dz ec ee eg es et fi fm fr gb gd ge gf gh gl gp gr gt gu gy hk hn hr ht hu id ie il
    in ir is it jm jo jp ke kh kn kp kr kw ky kz lb lc li lk ls lt lu lv ma mc md me mf mh mk mn mo mp mq mr mt mu
    mv mw mx my ng ni nl no np nz om pa pe pf pg ph pk pl pm pr pt pw py qa re ro rs ru rw sa se sg si sk sn sr sv
    sy tc td tg th tn tr tt tw tz ua ug us uy uz vc ve vi vn vu wf ws ye yt za zw
    """.split()
)

# Bounds of the 1.5-only leaves, and those 1.4 has with other bounds.
RANGES_V1_5: Dict[str, Dict[str, int]] = {
    "conntrack_log_queue_size": {"min": 100, "max": 2147483647},
    "hugepage_count": {"min": 1, "max": 100000},
    # Each CPU number of ``option kernel cpu`` isolate-cpus / nohz-full / rcu-no-cbs.
    "kernel_cpu": {"min": 0, "max": 511},
    "netflow_active_timeout": {"min": 0, "max": 2147483647},
    "netflow_inactive_timeout": {"min": 0, "max": 2147483647},
    # syntax ``numeric --range 5-30`` (val_help says 1-30; the commit refuses 4).
    "reboot_on_upgrade_failure": {"min": 5, "max": 30},
    # ``auto`` or a number in these ranges.
    "resource_limits_max_map_count": {"min": 65530, "max": 2147483647},
    "resource_limits_shmmax": {"min": 8589934592, "max": 18446744073709551615},
    "syslog_marker_interval": {"min": 1, "max": 65535},
    "watchdog_reboot_timeout": {"min": 60, "max": 65535},
    "watchdog_shutdown_timeout": {"min": 60, "max": 65535},
    "watchdog_timeout": {"min": 1, "max": 65535},
}


class SystemMapperV1_5(SystemMapper):
    """VyOS 1.5 system mapper."""

    SYSLOG_LOCAL = "local"
    SYSLOG_REMOTE = "remote"
    SYSLOG_SETTINGS_PARENT: Tuple[str, ...] = ()
    FLOW_INTERFACE_PARENT: Tuple[str, ...] = ("netflow",)

    # =========================================================================
    # Value lists
    # =========================================================================

    def conntrack_modules(self) -> Tuple[str, ...]:
        return tuple(sorted((*CONNTRACK_MODULES, "rtsp")))

    def frr_profiles(self) -> Tuple[str, ...]:
        return FRR_PROFILES

    def syslog_tls_auth_modes(self) -> Tuple[str, ...]:
        return SYSLOG_TLS_AUTH_MODES

    def lcd_models(self) -> Tuple[str, ...]:
        return (*LCD_MODELS, "mtc-s16209x")

    def conntrack_ignore_protocols(self) -> Tuple[str, ...]:
        return (*PROTOCOL_KEYWORDS, *IP_PROTOCOLS)

    def hugepage_sizes(self) -> Tuple[str, ...]:
        return HUGEPAGE_SIZES

    def wireless_country_codes(self) -> Tuple[str, ...]:
        return WIRELESS_COUNTRY_CODES

    def performance_profiles(self) -> Tuple[str, ...]:
        return PERFORMANCE_PROFILES

    def password_hashes(self) -> Tuple[str, ...]:
        return (*PASSWORD_HASHES, r"\$y\$[./A-Za-z0-9]+\$[./A-Za-z0-9]{0,86}\$[./A-Za-z0-9]{43}")

    def performance_is_multi(self) -> bool:
        return True

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {**super().ranges(), **{key: dict(bounds) for key, bounds in RANGES_V1_5.items()}}

    # =========================================================================
    # Syslog marker, and the VRF and TLS of a remote host
    # =========================================================================

    def get_syslog_marker_disable_path(self) -> List[str]:
        return SYSLOG + ["marker", "disable"]

    def get_syslog_remote_vrf_path(self, host: str, vrf: str) -> List[str]:
        return self.get_delete_syslog_remote_vrf_path(host) + [
            vrf_name("syslog remote vrf", vrf, VRF_NAME_CHARACTERS_V1_5)
        ]

    def get_delete_syslog_remote_vrf_path(self, host: str) -> List[str]:
        return self.get_delete_syslog_remote_path(host) + ["vrf"]

    def get_syslog_remote_tls_path(self, host: str) -> List[str]:
        """The bare node is TLS on; its delete is TLS off with every leaf below."""
        return self.get_delete_syslog_remote_path(host) + ["tls"]

    def get_syslog_remote_tls_auth_mode_path(self, host: str, mode: str) -> List[str]:
        return self.get_delete_syslog_remote_tls_auth_mode_path(host) + [mode]

    def get_delete_syslog_remote_tls_auth_mode_path(self, host: str) -> List[str]:
        return self.get_syslog_remote_tls_path(host) + ["auth-mode"]

    def get_syslog_remote_tls_ca_certificate_path(self, host: str, ca: str) -> List[str]:
        return self.get_delete_syslog_remote_tls_ca_certificate_path(host) + [ca]

    def get_delete_syslog_remote_tls_ca_certificate_path(self, host: str) -> List[str]:
        return self.get_syslog_remote_tls_path(host) + ["ca-certificate"]

    def get_syslog_remote_tls_certificate_path(self, host: str, certificate: str) -> List[str]:
        return self.get_delete_syslog_remote_tls_certificate_path(host) + [certificate]

    def get_delete_syslog_remote_tls_certificate_path(self, host: str) -> List[str]:
        return self.get_syslog_remote_tls_path(host) + ["certificate"]

    def get_syslog_remote_tls_permitted_peer_path(self, host: str, peer: str) -> List[str]:
        """``multi:``: the set and the delete of one peer."""
        return self.get_syslog_remote_tls_path(host) + ["permitted-peer", peer]

    # =========================================================================
    # Login operator group, and the operator groups and principals of a user
    # =========================================================================

    def get_operator_group_allow_path(self, group: str, value: str) -> List[str]:
        return self.get_delete_operator_group_path(group) + ["command-policy", "allow", value]

    def get_delete_operator_group_path(self, group: str) -> List[str]:
        return ["system", "login", "operator-group", group]

    def get_user_operator_group_path(self, username: str, group: str) -> List[str]:
        """``multi:``: the set and the delete of one group."""
        return self.get_delete_user_operator_path(username) + ["group", group]

    def get_delete_user_operator_path(self, username: str) -> List[str]:
        """The commit refuses ``operator`` without a group, so the last group goes with its node."""
        return self.get_login_user_path(username) + ["operator"]

    def get_user_principal_path(self, username: str, principal: str) -> List[str]:
        """``multi:``: the set and the delete of one principal."""
        return self.get_login_user_path(username) + ["authentication", "principal", principal]

    # =========================================================================
    # NetFlow flow timeouts and per-server source
    # =========================================================================

    def get_flow_accounting_netflow_active_timeout_path(self, timeout: str) -> List[str]:
        return self.get_delete_flow_accounting_netflow_active_timeout_path() + [timeout]

    def get_delete_flow_accounting_netflow_active_timeout_path(self) -> List[str]:
        return NETFLOW + ["active-timeout"]

    def get_flow_accounting_netflow_inactive_timeout_path(self, timeout: str) -> List[str]:
        return self.get_delete_flow_accounting_netflow_inactive_timeout_path() + [timeout]

    def get_delete_flow_accounting_netflow_inactive_timeout_path(self) -> List[str]:
        return NETFLOW + ["inactive-timeout"]

    def get_flow_accounting_netflow_server_source_address_path(self, server: str, addr: str) -> List[str]:
        return self.get_delete_flow_accounting_netflow_server_source_address_path(server) + [addr]

    def get_delete_flow_accounting_netflow_server_source_address_path(self, server: str) -> List[str]:
        return NETFLOW + ["server", server, "source-address"]

    def get_flow_accounting_netflow_server_source_interface_path(self, server: str, iface: str) -> List[str]:
        return self.get_delete_flow_accounting_netflow_server_source_interface_path(server) + [interface_name("source-interface", iface)]

    def get_delete_flow_accounting_netflow_server_source_interface_path(self, server: str) -> List[str]:
        return NETFLOW + ["server", server, "source-interface"]

    # =========================================================================
    # sFlow egress and VPP sampling
    # =========================================================================

    def get_sflow_enable_egress_path(self) -> List[str]:
        return SFLOW + ["enable-egress"]

    def get_sflow_vpp_path(self) -> List[str]:
        return SFLOW + ["vpp"]

    # =========================================================================
    # FRR profile
    # =========================================================================

    def get_frr_profile_path(self, profile: str) -> List[str]:
        return self.get_delete_frr_profile_path() + [profile]

    def get_delete_frr_profile_path(self) -> List[str]:
        return ["system", "frr", "profile"]

    # =========================================================================
    # Kernel options
    # =========================================================================

    def get_option_kernel_disable_hpet_path(self) -> List[str]:
        return KERNEL + ["disable-hpet"]

    def get_option_kernel_disable_mce_path(self) -> List[str]:
        return KERNEL + ["disable-mce"]

    def get_option_kernel_disable_softlockup_path(self) -> List[str]:
        return KERNEL + ["disable-softlockup"]

    def get_option_kernel_cpu_disable_nmi_watchdog_path(self) -> List[str]:
        return KERNEL + ["cpu", "disable-nmi-watchdog"]

    def get_option_kernel_cpu_isolate_path(self, cpus: str) -> List[str]:
        return self.get_delete_option_kernel_cpu_isolate_path() + [cpus]

    def get_delete_option_kernel_cpu_isolate_path(self) -> List[str]:
        return KERNEL + ["cpu", "isolate-cpus"]

    def get_option_kernel_cpu_nohz_full_path(self, cpus: str) -> List[str]:
        return self.get_delete_option_kernel_cpu_nohz_full_path() + [cpus]

    def get_delete_option_kernel_cpu_nohz_full_path(self) -> List[str]:
        return KERNEL + ["cpu", "nohz-full"]

    def get_option_kernel_cpu_rcu_no_cbs_path(self, cpus: str) -> List[str]:
        return self.get_delete_option_kernel_cpu_rcu_no_cbs_path() + [cpus]

    def get_delete_option_kernel_cpu_rcu_no_cbs_path(self) -> List[str]:
        return KERNEL + ["cpu", "rcu-no-cbs"]

    def get_option_kernel_memory_default_hugepage_size_path(self, size: str) -> List[str]:
        return self.get_delete_option_kernel_memory_default_hugepage_size_path() + [size]

    def get_delete_option_kernel_memory_default_hugepage_size_path(self) -> List[str]:
        return KERNEL + ["memory", "default-hugepage-size"]

    def get_option_kernel_memory_disable_numa_balancing_path(self) -> List[str]:
        return KERNEL + ["memory", "disable-numa-balancing"]

    def get_option_kernel_memory_hugepage_size_path(self, size: str) -> List[str]:
        """``hugepage-size`` is a tag node: the path names the size it creates or removes."""
        return KERNEL + ["memory", "hugepage-size", size]

    def get_option_kernel_memory_hugepage_count_path(self, size: str, count: str) -> List[str]:
        return self.get_option_kernel_memory_hugepage_size_path(size) + ["hugepage-count", count]

    # =========================================================================
    # Upgrade failure reboot and resource limits
    # =========================================================================

    def get_option_reboot_on_upgrade_failure_path(self, minutes: str) -> List[str]:
        return self.get_delete_option_reboot_on_upgrade_failure_path() + [minutes]

    def get_delete_option_reboot_on_upgrade_failure_path(self) -> List[str]:
        return OPTION + ["reboot-on-upgrade-failure"]

    def get_option_resource_limits_max_map_count_path(self, value: str) -> List[str]:
        return self.get_delete_option_resource_limits_max_map_count_path() + [value]

    def get_delete_option_resource_limits_max_map_count_path(self) -> List[str]:
        return OPTION + ["resource-limits", "max-map-count"]

    def get_option_resource_limits_shmmax_path(self, value: str) -> List[str]:
        return self.get_delete_option_resource_limits_shmmax_path() + [value]

    def get_delete_option_resource_limits_shmmax_path(self) -> List[str]:
        return OPTION + ["resource-limits", "shmmax"]

    # =========================================================================
    # Watchdog
    # =========================================================================

    def get_watchdog_timeout_path(self, timeout: str) -> List[str]:
        return self.get_delete_watchdog_timeout_path() + [timeout]

    def get_delete_watchdog_timeout_path(self) -> List[str]:
        return WATCHDOG + ["timeout"]

    def get_watchdog_reboot_timeout_path(self, timeout: str) -> List[str]:
        return self.get_delete_watchdog_reboot_timeout_path() + [timeout]

    def get_delete_watchdog_reboot_timeout_path(self) -> List[str]:
        return WATCHDOG + ["reboot-timeout"]

    def get_watchdog_shutdown_timeout_path(self, timeout: str) -> List[str]:
        return self.get_delete_watchdog_shutdown_timeout_path() + [timeout]

    def get_delete_watchdog_shutdown_timeout_path(self) -> List[str]:
        return WATCHDOG + ["shutdown-timeout"]

    def get_watchdog_module_path(self, module: str) -> List[str]:
        return self.get_delete_watchdog_module_path() + [module]

    def get_delete_watchdog_module_path(self) -> List[str]:
        return WATCHDOG + ["module"]

    # =========================================================================
    # Wireless
    # =========================================================================

    def get_wireless_country_code_path(self, code: str) -> List[str]:
        return self.get_delete_wireless_country_code_path() + [code]

    def get_delete_wireless_country_code_path(self) -> List[str]:
        return ["system", "wireless", "country-code"]
