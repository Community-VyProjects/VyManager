"""System mapper shared by every VyOS version.

Commands both lab template trees have live on this class. A command only one
version has lives on that version's subclass in ``system_versions``, listed in
``_VERSIONED_NODES``; the builder calls ``require_node`` before it reads one of
those paths, so the other version gets a ``ValueError``.

Leaves both labs have in a different place are class constants each subclass
sets: the syslog targets (1.4 ``global`` and ``host``, 1.5 ``local`` and
``remote``), the parent of ``preserve-fqdn`` and ``marker`` (1.4 under
``global``, 1.5 under ``syslog``), the parent of the flow-accounting
``interface`` list (1.4 ``flow-accounting``, 1.5 ``flow-accounting netflow``).
Both labs have ``system sflow``; 1.4 also has ``flow-accounting sflow``, a
version-only node with ops of its own.

Value lists and ranges the screen reads are named without ``get_``, so
nothing mistakes them for a path: the 1.4 list here when 1.5 only adds or
changes values, an empty tuple here when the leaf does not exist on 1.4.
A leaf that holds one value on one version and is ``multi:`` on the other
has a bool method (``performance_is_multi``); so does a commit rule that only
one version has (``netflow_is_optional``). The base returns one version's
answer and the other version's subclass overrides it.
"""

from typing import Any, Dict, List, Tuple

from vyos_builders.value_checks import address_or_interface, choice, interface_name

from .archive_location import archive_locations as _archive_locations

from ..base import VersionedNodeMapper
from ..ip_protocols import IP_PROTOCOLS
from ..rule_tree import numbered_trees, tree_set_paths

SYSTEM = ["system"]
SYSLOG = SYSTEM + ["syslog"]
FLOW_ACCOUNTING = SYSTEM + ["flow-accounting"]
# The hsflowd tree. Both labs have it; 1.4 also has ``flow-accounting sflow``.
SFLOW = SYSTEM + ["sflow"]

# Version-only CLI nodes, below system.
# 1.4
SYSLOG_FILE_NODE = "syslog file"
SYSLOG_USER_NODE = "syslog user"
SYSLOG_VRF_NODE = "syslog vrf"
CONNTRACK_TIMEOUT_ICMP_NODE = "conntrack timeout icmp"
CONNTRACK_TIMEOUT_OTHER_NODE = "conntrack timeout other"
CONNTRACK_TIMEOUT_TCP_NODE = "conntrack timeout tcp"
CONNTRACK_TIMEOUT_UDP_NODE = "conntrack timeout udp"
# The 1.4 global ``conntrack timeout`` leaves (``custom`` beside them is on both labs).
CONNTRACK_GLOBAL_TIMEOUT_NODES: Tuple[str, ...] = (
    CONNTRACK_TIMEOUT_ICMP_NODE,
    CONNTRACK_TIMEOUT_OTHER_NODE,
    CONNTRACK_TIMEOUT_TCP_NODE,
    CONNTRACK_TIMEOUT_UDP_NODE,
)
FLOW_BUFFER_SIZE_NODE = "flow-accounting buffer-size"
FLOW_DISABLE_IMT_NODE = "flow-accounting disable-imt"
FLOW_PACKET_LENGTH_NODE = "flow-accounting packet-length"
FLOW_SYSLOG_FACILITY_NODE = "flow-accounting syslog-facility"
NETFLOW_SOURCE_ADDRESS_NODE = "flow-accounting netflow source-address"
NETFLOW_TIMEOUT_NODE = "flow-accounting netflow timeout"
FLOW_ACCOUNTING_SFLOW_NODE = "flow-accounting sflow"
# 1.5
SYSLOG_MARKER_DISABLE_NODE = "syslog marker disable"
SYSLOG_REMOTE_TLS_NODE = "syslog remote tls"
SYSLOG_REMOTE_VRF_NODE = "syslog remote vrf"
OPERATOR_GROUP_NODE = "login operator-group"
USER_OPERATOR_NODE = "login user operator"
USER_PRINCIPAL_NODE = "login user authentication principal"
NETFLOW_ACTIVE_TIMEOUT_NODE = "flow-accounting netflow active-timeout"
NETFLOW_INACTIVE_TIMEOUT_NODE = "flow-accounting netflow inactive-timeout"
NETFLOW_SERVER_SOURCE_ADDRESS_NODE = "flow-accounting netflow server source-address"
NETFLOW_SERVER_SOURCE_INTERFACE_NODE = "flow-accounting netflow server source-interface"
SFLOW_ENABLE_EGRESS_NODE = "sflow enable-egress"
SFLOW_VPP_NODE = "sflow vpp"
FRR_PROFILE_NODE = "frr profile"
KERNEL_CPU_NODE = "option kernel cpu"
KERNEL_MEMORY_NODE = "option kernel memory"
KERNEL_DISABLE_HPET_NODE = "option kernel disable-hpet"
KERNEL_DISABLE_MCE_NODE = "option kernel disable-mce"
KERNEL_DISABLE_SOFTLOCKUP_NODE = "option kernel disable-softlockup"
REBOOT_ON_UPGRADE_FAILURE_NODE = "option reboot-on-upgrade-failure"
RESOURCE_LIMITS_NODE = "option resource-limits"
WATCHDOG_NODE = "watchdog"
WIRELESS_NODE = "wireless"

# Lab `allowed:` lists and literal child nodes both labs share.
SYSLOG_FACILITIES: Tuple[str, ...] = (
    "auth",
    "authpriv",
    "cron",
    "daemon",
    "kern",
    "lpr",
    "mail",
    "mark",
    "news",
    "syslog",
    "user",
    "uucp",
    "local0",
    "local1",
    "local2",
    "local3",
    "local4",
    "local5",
    "local6",
    "local7",
    "all",
)
SYSLOG_LEVELS: Tuple[str, ...] = ("emerg", "alert", "crit", "err", "warning", "notice", "info", "debug", "all")
# The level a facility uses when none is set (lab val_help: "err; Error messages (default)").
SYSLOG_DEFAULT_LEVEL = "err"
SYSLOG_PROTOCOLS: Tuple[str, ...] = ("udp", "tcp")
CONNTRACK_MODULES: Tuple[str, ...] = ("ftp", "h323", "nfs", "pptp", "sip", "sqlnet", "tftp")
CONNTRACK_LOG_EVENTS: Tuple[str, ...] = ("destroy", "new", "update")
CONNTRACK_LOG_PROTOCOLS: Tuple[str, ...] = ("icmp", "other", "tcp", "udp")
CONNTRACK_LOG_LEVELS: Tuple[str, ...] = ("info", "debug")
CONNTRACK_TCP_LOOSE: Tuple[str, ...] = ("enable", "disable")
CONNTRACK_RULE_FAMILIES: Tuple[str, ...] = ("ipv4", "ipv6")
# Children of ``conntrack ignore <af> rule <n> source|destination group``.
CONNTRACK_IGNORE_GROUPS: Dict[str, Tuple[str, ...]] = {
    "ipv4": ("address-group", "domain-group", "network-group", "port-group"),
    "ipv6": ("address-group", "domain-group", "mac-group", "network-group", "port-group"),
}
# Children of ``conntrack ignore <af> rule <n> tcp flags`` and of its ``not``.
CONNTRACK_TCP_FLAGS: Tuple[str, ...] = ("ack", "cwr", "ecn", "fin", "psh", "rst", "syn", "urg")
CONNTRACK_TCP_STATES: Tuple[str, ...] = (
    "close",
    "close-wait",
    "established",
    "fin-wait",
    "last-ack",
    "syn-recv",
    "syn-sent",
    "time-wait",
)
CONNTRACK_RULE_UDP_STATES: Tuple[str, ...] = ("replied", "unreplied")
# Children of ``conntrack timeout custom <af> rule <n> protocol``.
CONNTRACK_RULE_PROTOCOLS: Tuple[str, ...] = ("tcp", "udp")
FRR_SNMP_DAEMONS: Tuple[str, ...] = ("bgpd", "isisd", "ldpd", "ospf6d", "ospfd", "ripd", "zebra")
TCP_MSS_PROBING: Tuple[str, ...] = ("on-icmp-black-hole", "force")
SECURITY_MODES: Tuple[str, ...] = ("mandatory", "optional")
SSH_KEY_TYPES: Tuple[str, ...] = (
    "ssh-dss",
    "ssh-rsa",
    "ecdsa-sha2-nistp256",
    "ecdsa-sha2-nistp384",
    "ecdsa-sha2-nistp521",
    "ssh-ed25519",
    "sk-ecdsa-sha2-nistp256@openssh.com",
    "sk-ssh-ed25519@openssh.com",
)
CONSOLE_SPEEDS: Tuple[str, ...] = ("1200", "2400", "4800", "9600", "19200", "38400", "57600", "115200")
# ``ip arp table-size`` and ``ipv6 neighbor table-size``.
TABLE_SIZES: Tuple[str, ...] = ("1024", "2048", "4096", "8192", "16384", "32768")
NETFLOW_VERSIONS: Tuple[str, ...] = ("5", "9", "10")
KEYBOARD_LAYOUTS: Tuple[str, ...] = (
    "us",
    "uk",
    "fr",
    "de",
    "es",
    "fi",
    "it",
    "jp106",
    "no",
    "dk",
    "se-latin1",
    "dvorak",
)
TIME_FORMATS: Tuple[str, ...] = ("12-hour", "24-hour")
CTRL_ALT_DELETE_ACTIONS: Tuple[str, ...] = ("ignore", "reboot", "poweroff")
AMD_PSTATE_DRIVERS: Tuple[str, ...] = ("active", "passive", "guided")
# ``lcd model`` on 1.4; 1.5 adds a model.
LCD_MODELS: Tuple[str, ...] = ("cfa-533", "cfa-631", "cfa-633", "cfa-635", "hd44780", "sdec")
# ``option performance`` on 1.4 (one value); 1.5 has other names and is ``multi:``.
PERFORMANCE_PROFILES: Tuple[str, ...] = ("throughput", "latency")
# ``user <u> authentication encrypted-password`` on 1.4: locked, DES, MD5, SHA-256, SHA-512. 1.5 adds yescrypt.
PASSWORD_HASHES: Tuple[str, ...] = (
    r"[*!]",
    r"[a-zA-Z0-9./]{13}",
    r"\$1\$[a-zA-Z0-9./]*\$[a-zA-Z0-9./]{22}",
    r"\$5\$(?:rounds=[0-9]+\$)?[a-zA-Z0-9./]*\$[a-zA-Z0-9./]{43}",
    r"\$6\$(?:rounds=[0-9]+\$)?[a-zA-Z0-9./]*\$[a-zA-Z0-9./]{86}",
)
# The rule tables a conntrack reorder walks, each with its CLI words between ``system conntrack``
# and the family (``conntrack ignore`` and ``conntrack timeout custom``).
CONNTRACK_RULE_TABLE_NODES: Dict[str, Tuple[str, ...]] = {"ignore": ("ignore",), "timeout": ("timeout", "custom")}
CONNTRACK_RULE_TABLES: Tuple[str, ...] = tuple(CONNTRACK_RULE_TABLE_NODES)

# Bounds of every numeric leaf a set op writes, from the lab ``syntax:expression``
# ranges (``numeric --range``), or val_help where it is tighter. Every leaf both labs
# have with the same bounds is here; a subclass adds its version-only leaves and
# overrides the bounds that differ.
RANGES: Dict[str, Dict[str, int]] = {
    "commit_revisions": {"min": 1, "max": 65535},
    "conntrack_expect_table_size": {"min": 1, "max": 50000000},
    "conntrack_hash_size": {"min": 1024, "max": 50000000},
    # ``conntrack ignore`` and ``conntrack timeout custom`` rule numbers.
    "conntrack_rule": {"min": 1, "max": 999999},
    "conntrack_table_size": {"min": 1, "max": 50000000},
    "conntrack_tcp_half_open": {"min": 1, "max": 2147483647},
    "conntrack_tcp_max_retrans": {"min": 1, "max": 255},
    # Every ``conntrack timeout`` state value: custom rule tcp/udp states (both labs) and the
    # 1.4 global icmp/other/tcp/udp leaves.
    "conntrack_timeout": {"min": 1, "max": 21474836},
    "frr_descriptors": {"min": 1024, "max": 8192},
    "ip_import_table": {"min": 1, "max": 252},
    "ip_tcp_mss_base": {"min": 48, "max": 1460},
    "ip_tcp_mss_floor": {"min": 48, "max": 1460},
    # ``user <u> authentication otp`` rate-limit, rate-time (seconds) and window-size.
    "login_otp_rate_limit": {"min": 1, "max": 10},
    "login_otp_rate_time": {"min": 15, "max": 600},
    "login_otp_window_size": {"min": 1, "max": 21},
    "login_timeout": {"min": 5, "max": 604800},
    "logrotate_atop_max_size": {"min": 1, "max": 1024},
    "logrotate_atop_rotate": {"min": 1, "max": 100},
    "logrotate_messages_max_size": {"min": 1, "max": 1024},
    "logrotate_messages_rotate": {"min": 1, "max": 100},
    "max_login_session": {"min": 1, "max": 65536},
    # ``netflow engine-id``: a u32, or ``<0-255>:<0-255>`` (each part ``netflow_engine_id_part``).
    "netflow_engine_id": {"min": 0, "max": 4294967295},
    "netflow_engine_id_part": {"min": 0, "max": 255},
    "netflow_max_flows": {"min": 0, "max": 4294967295},
    "netflow_sampling_rate": {"min": 0, "max": 4294967295},
    "netflow_server_port": {"min": 1025, "max": 65535},
    "proxy_port": {"min": 1, "max": 65535},
    "radius_server_port": {"min": 1, "max": 65535},
    "radius_server_priority": {"min": 1, "max": 255},
    "radius_server_timeout": {"min": 1, "max": 240},
    "sflow_sampling_rate": {"min": 1, "max": 65535},
    "sflow_polling": {"min": 1, "max": 600},
    "sflow_drop_monitor_limit": {"min": 1, "max": 65535},
    "sflow_server_port": {"min": 1, "max": 65535},
    "syslog_remote_port": {"min": 1, "max": 65535},
    "tacacs_server_port": {"min": 1, "max": 65535},
    "tacacs_timeout": {"min": 1, "max": 240},
}


class SystemMapper(VersionedNodeMapper):
    """Shared mapper for ``system``."""

    # Set by each version subclass from its lab template tree.
    # Syslog target nodes: the local log and the tag node of remote hosts.
    SYSLOG_LOCAL: str
    SYSLOG_REMOTE: str
    # Nodes between ``syslog`` and its ``preserve-fqdn`` and ``marker`` leaves.
    SYSLOG_SETTINGS_PARENT: Tuple[str, ...]
    # Nodes between ``flow-accounting`` and its ``interface`` list.
    FLOW_INTERFACE_PARENT: Tuple[str, ...]

    # Version-only CLI node -> every path method under it (on a subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        # 1.4
        SYSLOG_FILE_NODE: (
            "get_syslog_file_facility_path",
            "get_delete_syslog_file_facility_path",
            "get_delete_syslog_file_path",
            "get_syslog_file_archive_file_path",
            "get_delete_syslog_file_archive_file_path",
            "get_syslog_file_archive_size_path",
            "get_delete_syslog_file_archive_size_path",
        ),
        SYSLOG_USER_NODE: (
            "get_syslog_user_facility_path",
            "get_delete_syslog_user_facility_path",
            "get_delete_syslog_user_path",
        ),
        SYSLOG_VRF_NODE: ("get_syslog_vrf_path", "get_delete_syslog_vrf_path"),
        CONNTRACK_TIMEOUT_ICMP_NODE: ("get_conntrack_timeout_icmp_path", "get_delete_conntrack_timeout_icmp_path"),
        CONNTRACK_TIMEOUT_OTHER_NODE: ("get_conntrack_timeout_other_path", "get_delete_conntrack_timeout_other_path"),
        CONNTRACK_TIMEOUT_TCP_NODE: ("get_conntrack_timeout_tcp_path", "get_delete_conntrack_timeout_tcp_path"),
        CONNTRACK_TIMEOUT_UDP_NODE: ("get_conntrack_timeout_udp_path", "get_delete_conntrack_timeout_udp_path"),
        FLOW_BUFFER_SIZE_NODE: (
            "get_flow_accounting_buffer_size_path",
            "get_delete_flow_accounting_buffer_size_path",
        ),
        FLOW_DISABLE_IMT_NODE: ("get_flow_accounting_disable_imt_path",),
        FLOW_PACKET_LENGTH_NODE: (
            "get_flow_accounting_packet_length_path",
            "get_delete_flow_accounting_packet_length_path",
        ),
        FLOW_SYSLOG_FACILITY_NODE: (
            "get_flow_accounting_syslog_facility_path",
            "get_delete_flow_accounting_syslog_facility_path",
        ),
        NETFLOW_SOURCE_ADDRESS_NODE: (
            "get_flow_accounting_netflow_source_address_path",
            "get_delete_flow_accounting_netflow_source_address_path",
        ),
        NETFLOW_TIMEOUT_NODE: (
            "get_flow_accounting_netflow_timeout_path",
            "get_delete_flow_accounting_netflow_timeout_path",
        ),
        FLOW_ACCOUNTING_SFLOW_NODE: (
            "get_flow_accounting_sflow_agent_address_path",
            "get_delete_flow_accounting_sflow_agent_address_path",
            "get_flow_accounting_sflow_sampling_rate_path",
            "get_delete_flow_accounting_sflow_sampling_rate_path",
            "get_flow_accounting_sflow_source_address_path",
            "get_delete_flow_accounting_sflow_source_address_path",
            "get_flow_accounting_sflow_server_path",
            "get_flow_accounting_sflow_server_port_path",
            "get_delete_flow_accounting_sflow_server_port_path",
            "get_delete_flow_accounting_sflow_path",
        ),
        # 1.5
        SYSLOG_MARKER_DISABLE_NODE: ("get_syslog_marker_disable_path",),
        SYSLOG_REMOTE_TLS_NODE: (
            "get_syslog_remote_tls_path",
            "get_syslog_remote_tls_auth_mode_path",
            "get_delete_syslog_remote_tls_auth_mode_path",
            "get_syslog_remote_tls_ca_certificate_path",
            "get_delete_syslog_remote_tls_ca_certificate_path",
            "get_syslog_remote_tls_certificate_path",
            "get_delete_syslog_remote_tls_certificate_path",
            "get_syslog_remote_tls_permitted_peer_path",
        ),
        SYSLOG_REMOTE_VRF_NODE: ("get_syslog_remote_vrf_path", "get_delete_syslog_remote_vrf_path"),
        OPERATOR_GROUP_NODE: ("get_operator_group_allow_path", "get_delete_operator_group_path"),
        USER_OPERATOR_NODE: ("get_user_operator_group_path", "get_delete_user_operator_path"),
        USER_PRINCIPAL_NODE: ("get_user_principal_path",),
        NETFLOW_ACTIVE_TIMEOUT_NODE: (
            "get_flow_accounting_netflow_active_timeout_path",
            "get_delete_flow_accounting_netflow_active_timeout_path",
        ),
        NETFLOW_INACTIVE_TIMEOUT_NODE: (
            "get_flow_accounting_netflow_inactive_timeout_path",
            "get_delete_flow_accounting_netflow_inactive_timeout_path",
        ),
        NETFLOW_SERVER_SOURCE_ADDRESS_NODE: (
            "get_flow_accounting_netflow_server_source_address_path",
            "get_delete_flow_accounting_netflow_server_source_address_path",
        ),
        NETFLOW_SERVER_SOURCE_INTERFACE_NODE: (
            "get_flow_accounting_netflow_server_source_interface_path",
            "get_delete_flow_accounting_netflow_server_source_interface_path",
        ),
        SFLOW_ENABLE_EGRESS_NODE: ("get_sflow_enable_egress_path",),
        SFLOW_VPP_NODE: ("get_sflow_vpp_path",),
        FRR_PROFILE_NODE: ("get_frr_profile_path", "get_delete_frr_profile_path"),
        KERNEL_CPU_NODE: (
            "get_option_kernel_cpu_disable_nmi_watchdog_path",
            "get_option_kernel_cpu_isolate_path",
            "get_delete_option_kernel_cpu_isolate_path",
            "get_option_kernel_cpu_nohz_full_path",
            "get_delete_option_kernel_cpu_nohz_full_path",
            "get_option_kernel_cpu_rcu_no_cbs_path",
            "get_delete_option_kernel_cpu_rcu_no_cbs_path",
        ),
        KERNEL_MEMORY_NODE: (
            "get_option_kernel_memory_default_hugepage_size_path",
            "get_delete_option_kernel_memory_default_hugepage_size_path",
            "get_option_kernel_memory_disable_numa_balancing_path",
            "get_option_kernel_memory_hugepage_size_path",
            "get_option_kernel_memory_hugepage_count_path",
        ),
        KERNEL_DISABLE_HPET_NODE: ("get_option_kernel_disable_hpet_path",),
        KERNEL_DISABLE_MCE_NODE: ("get_option_kernel_disable_mce_path",),
        KERNEL_DISABLE_SOFTLOCKUP_NODE: ("get_option_kernel_disable_softlockup_path",),
        REBOOT_ON_UPGRADE_FAILURE_NODE: (
            "get_option_reboot_on_upgrade_failure_path",
            "get_delete_option_reboot_on_upgrade_failure_path",
        ),
        RESOURCE_LIMITS_NODE: (
            "get_option_resource_limits_max_map_count_path",
            "get_delete_option_resource_limits_max_map_count_path",
            "get_option_resource_limits_shmmax_path",
            "get_delete_option_resource_limits_shmmax_path",
        ),
        WATCHDOG_NODE: (
            "get_watchdog_timeout_path",
            "get_delete_watchdog_timeout_path",
            "get_watchdog_reboot_timeout_path",
            "get_delete_watchdog_reboot_timeout_path",
            "get_watchdog_shutdown_timeout_path",
            "get_delete_watchdog_shutdown_timeout_path",
            "get_watchdog_module_path",
            "get_delete_watchdog_module_path",
        ),
        WIRELESS_NODE: ("get_wireless_country_code_path", "get_delete_wireless_country_code_path"),
    }
    _NODE_LABEL = "system {node}"

    # =========================================================================
    # Version allowlist
    # =========================================================================

    def versioned_node_names(self) -> Tuple[str, ...]:
        """Every version-only node, on this device or not (sorted)."""
        return tuple(sorted(self._VERSIONED_NODES))

    # =========================================================================
    # Value lists (lab templates)
    # =========================================================================

    def syslog_facilities(self) -> Tuple[str, ...]:
        """``facility`` tags (``allowed:`` of every syslog target on both labs)."""
        return SYSLOG_FACILITIES

    def syslog_levels(self) -> Tuple[str, ...]:
        """``facility <f> level`` values (``allowed:`` on both labs)."""
        return SYSLOG_LEVELS

    def syslog_protocols(self) -> Tuple[str, ...]:
        """Remote host ``protocol`` values (``allowed:`` on both labs)."""
        return SYSLOG_PROTOCOLS

    def syslog_tls_auth_modes(self) -> Tuple[str, ...]:
        """Remote host ``tls auth-mode`` values. The leaf does not exist on 1.4."""
        return ()

    def conntrack_modules(self) -> Tuple[str, ...]:
        """Child nodes of ``conntrack modules``. 1.5 adds ``rtsp``."""
        return CONNTRACK_MODULES

    def frr_profiles(self) -> Tuple[str, ...]:
        """``frr profile`` values. The leaf does not exist on 1.4."""
        return ()

    def conntrack_timeout_udp_states(self) -> Tuple[str, ...]:
        """Child nodes of ``conntrack timeout udp``. The node does not exist on 1.5."""
        return ()

    def flow_syslog_facilities(self) -> Tuple[str, ...]:
        """``flow-accounting syslog-facility`` values. The leaf does not exist on 1.5."""
        return ()

    def netflow_timeouts(self) -> Tuple[str, ...]:
        """Child nodes of ``flow-accounting netflow timeout``. The node does not exist on 1.5."""
        return ()

    def lcd_models(self) -> Tuple[str, ...]:
        """``lcd model`` values. 1.5 adds a model."""
        return LCD_MODELS

    def conntrack_ignore_groups(self) -> Dict[str, Tuple[str, ...]]:
        """The ``conntrack ignore`` rule groups a rule can match by, per family.

        Both labs have three more IPv6 leaves that match nothing: the commit looks a
        domain-group or port-group up under a name no group has and refuses it, and a
        mac-group commits but is left out of the rule, which then matches more.
        """
        return {"ipv4": CONNTRACK_IGNORE_GROUPS["ipv4"], "ipv6": ("address-group", "network-group")}

    def conntrack_ignore_protocols(self) -> Tuple[str, ...]:
        """``conntrack ignore`` rule ``protocol`` values. 1.5 adds ``all`` and ``tcp_udp``."""
        return IP_PROTOCOLS

    def hugepage_sizes(self) -> Tuple[str, ...]:
        """``option kernel memory (default-)hugepage-size`` values. The leaves do not exist on 1.4."""
        return ()

    def wireless_country_codes(self) -> Tuple[str, ...]:
        """``wireless country-code`` values. The leaf does not exist on 1.4."""
        return ()

    def performance_profiles(self) -> Tuple[str, ...]:
        """``option performance`` values (1.4 lab ``allowed:``; 1.5 overrides)."""
        return PERFORMANCE_PROFILES

    def password_hashes(self) -> Tuple[str, ...]:
        """Regexes, one of which a whole ``encrypted-password`` matches. 1.5 adds yescrypt."""
        return PASSWORD_HASHES

    def performance_is_multi(self) -> bool:
        """True where ``option performance`` is ``multi:`` (several profiles at once)."""
        return False

    def netflow_is_optional(self) -> bool:
        """True where flow accounting commits without NetFlow and its servers (1.4).

        On 1.5 the interfaces sit under ``netflow``, which needs at least one server.
        """
        return False

    def conntrack_inbound_interface_keywords(self) -> List[str]:
        """What a conntrack rule's ``inbound-interface`` takes beside an interface name."""
        return ["any"]

    def ranges(self) -> Dict[str, Dict[str, int]]:
        """Bounds of the numeric leaves the screen and the builder check."""
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    # =========================================================================
    # Raw-tree readers (server side; never sent to a client as is)
    # =========================================================================

    def archive_locations(self, system_config: Dict[str, Any]) -> List[str]:
        """The real ``commit-archive location`` URLs, credentials included."""
        return _archive_locations(system_config)

    def conntrack_rule_table_path(self, table: str, af: str) -> List[str]:
        """The ``rule`` tag node of the ``ignore`` or ``timeout`` (custom) table of family ``af``."""
        node = CONNTRACK_RULE_TABLE_NODES[choice("conntrack rule table", table, CONNTRACK_RULE_TABLES)]
        return ["system", "conntrack", *node, af, "rule"]

    def conntrack_rules(self, full_config: Dict[str, Any], table: str, af: str) -> Dict[str, Any]:
        """Rule number -> raw subtree of one rule table (every child, parsed or not)."""
        node: Any = full_config
        for key in self.conntrack_rule_table_path(table, af):
            node = node.get(key) if isinstance(node, dict) else None
        return numbered_trees(node)

    def conntrack_rule_path(self, table: str, af: str, rule: str) -> List[str]:
        return self.conntrack_rule_table_path(table, af) + [rule]

    def conntrack_rule_tree_paths(self, table: str, af: str, rule: str, tree: Any) -> List[List[str]]:
        """Set paths that recreate a rule from its config subtree (reorder)."""
        return tree_set_paths(self.conntrack_rule_path(table, af, rule), tree)

    # =========================================================================
    # Config parsing (for READ)
    # =========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config

        return parse_config(self, full_config)

    # =========================================================================
    # General system settings
    # =========================================================================

    def get_hostname_path(self, hostname: str) -> List[str]:
        return ["system", "host-name", hostname]

    def get_delete_hostname_path(self) -> List[str]:
        return ["system", "host-name"]

    def get_domain_name_path(self, domain: str) -> List[str]:
        return ["system", "domain-name", domain]

    def get_delete_domain_name_path(self) -> List[str]:
        return ["system", "domain-name"]

    def get_name_server_path(self, ip: str) -> List[str]:
        return ["system", "name-server", address_or_interface("name-server", ip)]

    def get_delete_name_servers_path(self) -> List[str]:
        return ["system", "name-server"]

    def get_domain_search_path(self, domain: str) -> List[str]:
        return ["system", "domain-search", domain]

    def get_time_zone_path(self, tz: str) -> List[str]:
        return ["system", "time-zone", tz]

    def get_performance_path(self, profile: str) -> List[str]:
        """One profile: the set path, and the delete of that profile (1.5 ``multi:``)."""
        return self.get_delete_performance_path() + [profile]

    def get_delete_performance_path(self) -> List[str]:
        return ["system", "option", "performance"]

    def get_delete_time_zone_path(self) -> List[str]:
        return ["system", "time-zone"]

    # =========================================================================
    # Login / Users
    # =========================================================================

    def get_login_user_path(self, username: str) -> List[str]:
        return ["system", "login", "user", username]

    def get_user_full_name_path(self, username: str, full_name: str) -> List[str]:
        return self.get_delete_user_full_name_path(username) + [full_name]

    def get_delete_user_full_name_path(self, username: str) -> List[str]:
        return ["system", "login", "user", username, "full-name"]

    def get_user_disable_path(self, username: str) -> List[str]:
        return self.get_login_user_path(username) + ["disable"]

    def get_user_home_directory_path(self, username: str, directory: str) -> List[str]:
        return self.get_delete_user_home_directory_path(username) + [directory]

    def get_delete_user_home_directory_path(self, username: str) -> List[str]:
        return self.get_login_user_path(username) + ["home-directory"]

    def get_user_otp_key_path(self, username: str, key: str) -> List[str]:
        return self.get_delete_user_otp_key_path(username) + [key]

    def get_delete_user_otp_key_path(self, username: str) -> List[str]:
        return self.get_delete_user_otp_path(username) + ["key"]

    def get_user_otp_rate_limit_path(self, username: str, count: str) -> List[str]:
        return self.get_delete_user_otp_rate_limit_path(username) + [count]

    def get_delete_user_otp_rate_limit_path(self, username: str) -> List[str]:
        return self.get_delete_user_otp_path(username) + ["rate-limit"]

    def get_user_otp_rate_time_path(self, username: str, seconds: str) -> List[str]:
        return self.get_delete_user_otp_rate_time_path(username) + [seconds]

    def get_delete_user_otp_rate_time_path(self, username: str) -> List[str]:
        return self.get_delete_user_otp_path(username) + ["rate-time"]

    def get_user_otp_window_size_path(self, username: str, size: str) -> List[str]:
        return self.get_delete_user_otp_window_size_path(username) + [size]

    def get_delete_user_otp_window_size_path(self, username: str) -> List[str]:
        return self.get_delete_user_otp_path(username) + ["window-size"]

    def get_delete_user_otp_path(self, username: str) -> List[str]:
        return self.get_login_user_path(username) + ["authentication", "otp"]

    def get_user_plaintext_password_path(self, username: str, password: str) -> List[str]:
        return ["system", "login", "user", username, "authentication", "plaintext-password", password]

    def get_user_encrypted_password_path(self, username: str, enc_pw: str) -> List[str]:
        return ["system", "login", "user", username, "authentication", "encrypted-password", enc_pw]

    def get_user_public_key_type_path(self, username: str, key_name: str, key_type: str) -> List[str]:
        return ["system", "login", "user", username, "authentication", "public-keys", key_name, "type", key_type]

    def get_user_public_key_path(self, username: str, key_name: str, key_value: str) -> List[str]:
        return ["system", "login", "user", username, "authentication", "public-keys", key_name, "key", key_value]

    def get_user_public_key_options_path(self, username: str, key_name: str, options: str) -> List[str]:
        """No config value can hold a double quote; the router writes ``&quot;`` as one to authorized_keys."""
        return self.get_delete_user_public_key_options_path(username, key_name) + [options.replace('"', "&quot;")]

    def get_delete_user_public_key_options_path(self, username: str, key_name: str) -> List[str]:
        return self.get_delete_user_public_key_path(username, key_name) + ["options"]

    def get_delete_user_public_key_path(self, username: str, key_name: str) -> List[str]:
        return ["system", "login", "user", username, "authentication", "public-keys", key_name]

    def get_login_timeout_path(self, seconds: str) -> List[str]:
        return ["system", "login", "timeout", seconds]

    def get_delete_login_timeout_path(self) -> List[str]:
        return ["system", "login", "timeout"]

    def get_post_login_banner_path(self, banner: str) -> List[str]:
        return ["system", "login", "banner", "post-login", banner]

    def get_delete_post_login_banner_path(self) -> List[str]:
        return ["system", "login", "banner", "post-login"]

    def get_pre_login_banner_path(self, banner: str) -> List[str]:
        return ["system", "login", "banner", "pre-login", banner]

    def get_delete_pre_login_banner_path(self) -> List[str]:
        return ["system", "login", "banner", "pre-login"]

    def get_max_login_session_path(self, count: str) -> List[str]:
        return ["system", "login", "max-login-session", count]

    def get_delete_max_login_session_path(self) -> List[str]:
        return ["system", "login", "max-login-session"]

    # ---- RADIUS ----

    def get_radius_server_path(self, server: str) -> List[str]:
        return ["system", "login", "radius", "server", server]

    def get_radius_server_key_path(self, server: str, key: str) -> List[str]:
        return ["system", "login", "radius", "server", server, "key", key]

    def get_radius_server_port_path(self, server: str, port: str) -> List[str]:
        return self.get_delete_radius_server_port_path(server) + [port]

    def get_delete_radius_server_port_path(self, server: str) -> List[str]:
        return ["system", "login", "radius", "server", server, "port"]

    def get_radius_server_priority_path(self, server: str, priority: str) -> List[str]:
        return self.get_delete_radius_server_priority_path(server) + [priority]

    def get_delete_radius_server_priority_path(self, server: str) -> List[str]:
        return ["system", "login", "radius", "server", server, "priority"]

    def get_radius_server_timeout_path(self, server: str, timeout: str) -> List[str]:
        return self.get_delete_radius_server_timeout_path(server) + [timeout]

    def get_delete_radius_server_timeout_path(self, server: str) -> List[str]:
        return ["system", "login", "radius", "server", server, "timeout"]

    def get_radius_server_disable_path(self, server: str) -> List[str]:
        return ["system", "login", "radius", "server", server, "disable"]

    def get_radius_security_mode_path(self, mode: str) -> List[str]:
        return self.get_delete_radius_security_mode_path() + [mode]

    def get_delete_radius_security_mode_path(self) -> List[str]:
        return ["system", "login", "radius", "security-mode"]

    def get_radius_source_address_path(self, addr: str) -> List[str]:
        """``source-address`` is a multi leaf: the path names the value it sets or removes."""
        return ["system", "login", "radius", "source-address", addr]

    def get_radius_vrf_path(self, vrf: str) -> List[str]:
        return ["system", "login", "radius", "vrf", vrf]

    def get_delete_radius_vrf_path(self) -> List[str]:
        return ["system", "login", "radius", "vrf"]

    def get_delete_radius_path(self) -> List[str]:
        return ["system", "login", "radius"]

    # ---- TACACS ----

    def get_tacacs_server_path(self, server: str) -> List[str]:
        return ["system", "login", "tacacs", "server", server]

    def get_tacacs_server_key_path(self, server: str, key: str) -> List[str]:
        return ["system", "login", "tacacs", "server", server, "key", key]

    def get_tacacs_server_port_path(self, server: str, port: str) -> List[str]:
        return self.get_delete_tacacs_server_port_path(server) + [port]

    def get_delete_tacacs_server_port_path(self, server: str) -> List[str]:
        return ["system", "login", "tacacs", "server", server, "port"]

    def get_tacacs_server_disable_path(self, server: str) -> List[str]:
        return ["system", "login", "tacacs", "server", server, "disable"]

    def get_tacacs_security_mode_path(self, mode: str) -> List[str]:
        return self.get_delete_tacacs_security_mode_path() + [mode]

    def get_delete_tacacs_security_mode_path(self) -> List[str]:
        return ["system", "login", "tacacs", "security-mode"]

    def get_tacacs_source_address_path(self, addr: str) -> List[str]:
        return ["system", "login", "tacacs", "source-address", addr]

    def get_delete_tacacs_source_address_path(self) -> List[str]:
        return ["system", "login", "tacacs", "source-address"]

    def get_tacacs_timeout_path(self, timeout: str) -> List[str]:
        return ["system", "login", "tacacs", "timeout", timeout]

    def get_delete_tacacs_timeout_path(self) -> List[str]:
        return ["system", "login", "tacacs", "timeout"]

    def get_tacacs_vrf_path(self, vrf: str) -> List[str]:
        return ["system", "login", "tacacs", "vrf", vrf]

    def get_delete_tacacs_vrf_path(self) -> List[str]:
        return ["system", "login", "tacacs", "vrf"]

    def get_delete_tacacs_path(self) -> List[str]:
        return ["system", "login", "tacacs"]

    # =========================================================================
    # Syslog (target nodes and the settings parent come from the class constants)
    # =========================================================================

    def get_syslog_local_facility_path(self, facility: str, level: str) -> List[str]:
        return self.get_delete_syslog_local_facility_path(facility) + ["level", level]

    def get_delete_syslog_local_facility_path(self, facility: str) -> List[str]:
        return self.get_delete_syslog_local_path() + ["facility", facility]

    def get_delete_syslog_local_path(self) -> List[str]:
        return SYSLOG + [self.SYSLOG_LOCAL]

    def get_syslog_remote_facility_path(self, host: str, facility: str, level: str) -> List[str]:
        return self.get_delete_syslog_remote_facility_path(host, facility) + ["level", level]

    def get_delete_syslog_remote_facility_path(self, host: str, facility: str) -> List[str]:
        return self.get_delete_syslog_remote_path(host) + ["facility", facility]

    def get_syslog_remote_port_path(self, host: str, port: str) -> List[str]:
        return self.get_delete_syslog_remote_port_path(host) + [port]

    def get_delete_syslog_remote_port_path(self, host: str) -> List[str]:
        return self.get_delete_syslog_remote_path(host) + ["port"]

    def get_syslog_remote_protocol_path(self, host: str, protocol: str) -> List[str]:
        return self.get_delete_syslog_remote_protocol_path(host) + [protocol]

    def get_delete_syslog_remote_protocol_path(self, host: str) -> List[str]:
        return self.get_delete_syslog_remote_path(host) + ["protocol"]

    def get_syslog_remote_source_address_path(self, host: str, addr: str) -> List[str]:
        return self.get_delete_syslog_remote_source_address_path(host) + [addr]

    def get_delete_syslog_remote_source_address_path(self, host: str) -> List[str]:
        return self.get_delete_syslog_remote_path(host) + ["source-address"]

    def get_delete_syslog_remote_path(self, host: str) -> List[str]:
        return SYSLOG + [self.SYSLOG_REMOTE, host]

    def get_syslog_remote_format_include_timezone_path(self, host: str) -> List[str]:
        return self.get_delete_syslog_remote_path(host) + ["format", "include-timezone"]

    def get_syslog_remote_format_octet_counted_path(self, host: str) -> List[str]:
        return self.get_delete_syslog_remote_path(host) + ["format", "octet-counted"]

    def get_syslog_console_facility_path(self, facility: str, level: str) -> List[str]:
        return self.get_delete_syslog_console_facility_path(facility) + ["level", level]

    def get_delete_syslog_console_facility_path(self, facility: str) -> List[str]:
        return SYSLOG + ["console", "facility", facility]

    def get_syslog_preserve_fqdn_path(self) -> List[str]:
        return SYSLOG + [*self.SYSLOG_SETTINGS_PARENT, "preserve-fqdn"]

    def get_syslog_marker_interval_path(self, interval: str) -> List[str]:
        return self.get_delete_syslog_marker_interval_path() + [interval]

    def get_delete_syslog_marker_interval_path(self) -> List[str]:
        return SYSLOG + [*self.SYSLOG_SETTINGS_PARENT, "marker", "interval"]

    # =========================================================================
    # Conntrack
    # =========================================================================

    def get_conntrack_module_path(self, module: str) -> List[str]:
        return ["system", "conntrack", "modules", module]

    def get_conntrack_table_size_path(self, size: str) -> List[str]:
        return self.get_delete_conntrack_table_size_path() + [size]

    def get_delete_conntrack_table_size_path(self) -> List[str]:
        return ["system", "conntrack", "table-size"]

    def get_conntrack_hash_size_path(self, size: str) -> List[str]:
        return self.get_delete_conntrack_hash_size_path() + [size]

    def get_delete_conntrack_hash_size_path(self) -> List[str]:
        return ["system", "conntrack", "hash-size"]

    def get_conntrack_expect_table_size_path(self, size: str) -> List[str]:
        return self.get_delete_conntrack_expect_table_size_path() + [size]

    def get_delete_conntrack_expect_table_size_path(self) -> List[str]:
        return ["system", "conntrack", "expect-table-size"]

    def get_conntrack_tcp_loose_path(self, value: str) -> List[str]:
        return self.get_delete_conntrack_tcp_loose_path() + [value]

    def get_delete_conntrack_tcp_loose_path(self) -> List[str]:
        return ["system", "conntrack", "tcp", "loose"]

    def get_conntrack_tcp_half_open_path(self, count: str) -> List[str]:
        return self.get_delete_conntrack_tcp_half_open_path() + [count]

    def get_delete_conntrack_tcp_half_open_path(self) -> List[str]:
        return ["system", "conntrack", "tcp", "half-open-connections"]

    def get_conntrack_tcp_max_retrans_path(self, count: str) -> List[str]:
        return self.get_delete_conntrack_tcp_max_retrans_path() + [count]

    def get_delete_conntrack_tcp_max_retrans_path(self) -> List[str]:
        return ["system", "conntrack", "tcp", "max-retrans"]

    def get_conntrack_flow_accounting_path(self) -> List[str]:
        return ["system", "conntrack", "flow-accounting"]

    # Conntrack log
    def get_conntrack_log_event_path(self, event: str, protocol: str) -> List[str]:
        return ["system", "conntrack", "log", "event", event, protocol]

    def get_conntrack_log_level_path(self, level: str) -> List[str]:
        return ["system", "conntrack", "log", "log-level", level]

    def get_delete_conntrack_log_level_path(self) -> List[str]:
        return ["system", "conntrack", "log", "log-level"]

    def get_conntrack_log_queue_size_path(self, size: str) -> List[str]:
        return ["system", "conntrack", "log", "queue-size", size]

    def get_delete_conntrack_log_queue_size_path(self) -> List[str]:
        return ["system", "conntrack", "log", "queue-size"]

    def get_conntrack_log_timestamp_path(self) -> List[str]:
        return ["system", "conntrack", "log", "timestamp"]

    # Conntrack ignore rules
    def get_conntrack_ignore_rule_path(self, af: str, rule: str) -> List[str]:
        return self.conntrack_rule_path("ignore", af, rule)

    def get_conntrack_ignore_rule_description_path(self, af: str, rule: str, desc: str) -> List[str]:
        return self.get_delete_conntrack_ignore_rule_description_path(af, rule) + [desc]

    def get_delete_conntrack_ignore_rule_description_path(self, af: str, rule: str) -> List[str]:
        return self.get_conntrack_ignore_rule_path(af, rule) + ["description"]

    def get_conntrack_ignore_rule_src_address_path(self, af: str, rule: str, addr: str) -> List[str]:
        return self.get_delete_conntrack_ignore_rule_src_address_path(af, rule) + [addr]

    def get_delete_conntrack_ignore_rule_src_address_path(self, af: str, rule: str) -> List[str]:
        return self.get_conntrack_ignore_rule_path(af, rule) + ["source", "address"]

    def get_conntrack_ignore_rule_src_port_path(self, af: str, rule: str, port: str) -> List[str]:
        return self.get_delete_conntrack_ignore_rule_src_port_path(af, rule) + [port]

    def get_delete_conntrack_ignore_rule_src_port_path(self, af: str, rule: str) -> List[str]:
        return self.get_conntrack_ignore_rule_path(af, rule) + ["source", "port"]

    def get_conntrack_ignore_rule_dst_address_path(self, af: str, rule: str, addr: str) -> List[str]:
        return self.get_delete_conntrack_ignore_rule_dst_address_path(af, rule) + [addr]

    def get_delete_conntrack_ignore_rule_dst_address_path(self, af: str, rule: str) -> List[str]:
        return self.get_conntrack_ignore_rule_path(af, rule) + ["destination", "address"]

    def get_conntrack_ignore_rule_dst_port_path(self, af: str, rule: str, port: str) -> List[str]:
        return self.get_delete_conntrack_ignore_rule_dst_port_path(af, rule) + [port]

    def get_delete_conntrack_ignore_rule_dst_port_path(self, af: str, rule: str) -> List[str]:
        return self.get_conntrack_ignore_rule_path(af, rule) + ["destination", "port"]

    def get_conntrack_ignore_rule_protocol_path(self, af: str, rule: str, proto: str) -> List[str]:
        return self.get_delete_conntrack_ignore_rule_protocol_path(af, rule) + [proto]

    def get_delete_conntrack_ignore_rule_protocol_path(self, af: str, rule: str) -> List[str]:
        return self.get_conntrack_ignore_rule_path(af, rule) + ["protocol"]

    def get_conntrack_ignore_rule_inbound_interface_path(self, af: str, rule: str, iface: str) -> List[str]:
        return self.get_delete_conntrack_ignore_rule_inbound_interface_path(af, rule) + [interface_name("inbound-interface", iface)]

    def get_delete_conntrack_ignore_rule_inbound_interface_path(self, af: str, rule: str) -> List[str]:
        return self.get_conntrack_ignore_rule_path(af, rule) + ["inbound-interface"]

    def get_conntrack_ignore_rule_src_group_path(self, af: str, rule: str, group: str, name: str) -> List[str]:
        return self.get_delete_conntrack_ignore_rule_src_group_path(af, rule, group) + [name]

    def get_delete_conntrack_ignore_rule_src_group_path(self, af: str, rule: str, group: str) -> List[str]:
        return self.get_conntrack_ignore_rule_path(af, rule) + ["source", "group", group]

    def get_conntrack_ignore_rule_dst_group_path(self, af: str, rule: str, group: str, name: str) -> List[str]:
        return self.get_delete_conntrack_ignore_rule_dst_group_path(af, rule, group) + [name]

    def get_delete_conntrack_ignore_rule_dst_group_path(self, af: str, rule: str, group: str) -> List[str]:
        return self.get_conntrack_ignore_rule_path(af, rule) + ["destination", "group", group]

    def get_conntrack_ignore_rule_tcp_flag_path(self, af: str, rule: str, flag: str) -> List[str]:
        return self.get_conntrack_ignore_rule_tcp_flags_path(af, rule) + [flag]

    def get_conntrack_ignore_rule_tcp_flag_not_path(self, af: str, rule: str, flag: str) -> List[str]:
        return self.get_conntrack_ignore_rule_tcp_flags_not_path(af, rule) + [flag]

    def get_conntrack_ignore_rule_tcp_flags_path(self, af: str, rule: str) -> List[str]:
        return self.get_conntrack_ignore_rule_path(af, rule) + ["tcp", "flags"]

    def get_conntrack_ignore_rule_tcp_flags_not_path(self, af: str, rule: str) -> List[str]:
        return self.get_conntrack_ignore_rule_tcp_flags_path(af, rule) + ["not"]

    # Conntrack timeout custom rules
    def get_conntrack_timeout_custom_rule_path(self, af: str, rule: str) -> List[str]:
        return self.conntrack_rule_path("timeout", af, rule)

    def get_conntrack_timeout_custom_rule_description_path(self, af: str, rule: str, desc: str) -> List[str]:
        return self.get_delete_conntrack_timeout_custom_rule_description_path(af, rule) + [desc]

    def get_delete_conntrack_timeout_custom_rule_description_path(self, af: str, rule: str) -> List[str]:
        return self.get_conntrack_timeout_custom_rule_path(af, rule) + ["description"]

    def get_conntrack_timeout_custom_rule_src_address_path(self, af: str, rule: str, addr: str) -> List[str]:
        return self.get_delete_conntrack_timeout_custom_rule_src_address_path(af, rule) + [addr]

    def get_delete_conntrack_timeout_custom_rule_src_address_path(self, af: str, rule: str) -> List[str]:
        return self.get_conntrack_timeout_custom_rule_path(af, rule) + ["source", "address"]

    def get_conntrack_timeout_custom_rule_src_port_path(self, af: str, rule: str, port: str) -> List[str]:
        return self.get_delete_conntrack_timeout_custom_rule_src_port_path(af, rule) + [port]

    def get_delete_conntrack_timeout_custom_rule_src_port_path(self, af: str, rule: str) -> List[str]:
        return self.get_conntrack_timeout_custom_rule_path(af, rule) + ["source", "port"]

    def get_conntrack_timeout_custom_rule_dst_address_path(self, af: str, rule: str, addr: str) -> List[str]:
        return self.get_delete_conntrack_timeout_custom_rule_dst_address_path(af, rule) + [addr]

    def get_delete_conntrack_timeout_custom_rule_dst_address_path(self, af: str, rule: str) -> List[str]:
        return self.get_conntrack_timeout_custom_rule_path(af, rule) + ["destination", "address"]

    def get_conntrack_timeout_custom_rule_dst_port_path(self, af: str, rule: str, port: str) -> List[str]:
        return self.get_delete_conntrack_timeout_custom_rule_dst_port_path(af, rule) + [port]

    def get_delete_conntrack_timeout_custom_rule_dst_port_path(self, af: str, rule: str) -> List[str]:
        return self.get_conntrack_timeout_custom_rule_path(af, rule) + ["destination", "port"]

    def get_conntrack_timeout_custom_rule_inbound_interface_path(self, af: str, rule: str, iface: str) -> List[str]:
        return self.get_delete_conntrack_timeout_custom_rule_inbound_interface_path(af, rule) + [interface_name("inbound-interface", iface)]

    def get_delete_conntrack_timeout_custom_rule_inbound_interface_path(self, af: str, rule: str) -> List[str]:
        return self.get_conntrack_timeout_custom_rule_path(af, rule) + ["inbound-interface"]

    def get_conntrack_timeout_custom_rule_tcp_state_path(
        self, af: str, rule: str, state: str, value: str
    ) -> List[str]:
        return self.get_delete_conntrack_timeout_custom_rule_tcp_state_path(af, rule, state) + [value]

    def get_delete_conntrack_timeout_custom_rule_tcp_state_path(self, af: str, rule: str, state: str) -> List[str]:
        return self.get_delete_conntrack_timeout_custom_rule_protocol_path(af, rule, "tcp") + [state]

    def get_conntrack_timeout_custom_rule_udp_state_path(
        self, af: str, rule: str, subtype: str, value: str
    ) -> List[str]:
        return self.get_delete_conntrack_timeout_custom_rule_udp_state_path(af, rule, subtype) + [value]

    def get_delete_conntrack_timeout_custom_rule_udp_state_path(self, af: str, rule: str, subtype: str) -> List[str]:
        return self.get_delete_conntrack_timeout_custom_rule_protocol_path(af, rule, "udp") + [subtype]

    def get_delete_conntrack_timeout_custom_rule_protocol_path(self, af: str, rule: str, protocol: str) -> List[str]:
        return self.get_conntrack_timeout_custom_rule_path(af, rule) + ["protocol", protocol]

    # =========================================================================
    # Config management
    # =========================================================================

    def get_commit_revisions_path(self, count: str) -> List[str]:
        return self.get_delete_commit_revisions_path() + [count]

    def get_delete_commit_revisions_path(self) -> List[str]:
        return ["system", "config-management", "commit-revisions"]

    def get_commit_archive_location_path(self, url: str) -> List[str]:
        return ["system", "config-management", "commit-archive", "location", url]

    def get_delete_commit_archive_path(self) -> List[str]:
        return ["system", "config-management", "commit-archive"]

    # =========================================================================
    # Static host mapping
    # =========================================================================

    def get_static_host_inet_path(self, hostname: str, ip: str) -> List[str]:
        """``inet`` is a multi leaf: the path names the address it sets or removes."""
        return ["system", "static-host-mapping", "host-name", hostname, "inet", ip]

    def get_static_host_alias_path(self, hostname: str, alias: str) -> List[str]:
        return ["system", "static-host-mapping", "host-name", hostname, "alias", alias]

    def get_delete_static_host_path(self, hostname: str) -> List[str]:
        return ["system", "static-host-mapping", "host-name", hostname]

    # =========================================================================
    # Console
    # =========================================================================

    def get_console_speed_path(self, device: str, speed: str) -> List[str]:
        return self.get_delete_console_speed_path(device) + [speed]

    def get_delete_console_speed_path(self, device: str) -> List[str]:
        return ["system", "console", "device", device, "speed"]

    def get_console_powersave_path(self) -> List[str]:
        return ["system", "console", "powersave"]

    def get_delete_console_device_path(self, device: str) -> List[str]:
        return ["system", "console", "device", device]

    # =========================================================================
    # FRR extensions
    # =========================================================================

    def get_frr_bmp_path(self) -> List[str]:
        return ["system", "frr", "bmp"]

    def get_frr_descriptors_path(self, count: str) -> List[str]:
        return ["system", "frr", "descriptors", count]

    def get_delete_frr_descriptors_path(self) -> List[str]:
        return ["system", "frr", "descriptors"]

    def get_frr_irdp_path(self) -> List[str]:
        return ["system", "frr", "irdp"]

    def get_frr_snmp_daemon_path(self, daemon: str) -> List[str]:
        return ["system", "frr", "snmp", daemon]

    # =========================================================================
    # System options
    # =========================================================================

    def get_option_ctrl_alt_delete_path(self, action: str) -> List[str]:
        return ["system", "option", "ctrl-alt-delete", action]

    def get_delete_option_ctrl_alt_delete_path(self) -> List[str]:
        return ["system", "option", "ctrl-alt-delete"]

    def get_option_disable_usb_autosuspend_path(self) -> List[str]:
        return ["system", "option", "disable-usb-autosuspend"]

    def get_option_http_client_source_address_path(self, addr: str) -> List[str]:
        return ["system", "option", "http-client", "source-address", addr]

    def get_delete_option_http_client_source_address_path(self) -> List[str]:
        return ["system", "option", "http-client", "source-address"]

    def get_option_http_client_source_interface_path(self, iface: str) -> List[str]:
        return ["system", "option", "http-client", "source-interface", interface_name("source-interface", iface)]

    def get_delete_option_http_client_source_interface_path(self) -> List[str]:
        return ["system", "option", "http-client", "source-interface"]

    def get_option_ssh_client_source_address_path(self, addr: str) -> List[str]:
        return ["system", "option", "ssh-client", "source-address", addr]

    def get_delete_option_ssh_client_source_address_path(self) -> List[str]:
        return ["system", "option", "ssh-client", "source-address"]

    def get_option_ssh_client_source_interface_path(self, iface: str) -> List[str]:
        return ["system", "option", "ssh-client", "source-interface", interface_name("source-interface", iface)]

    def get_delete_option_ssh_client_source_interface_path(self) -> List[str]:
        return ["system", "option", "ssh-client", "source-interface"]

    def get_option_keyboard_layout_path(self, layout: str) -> List[str]:
        return ["system", "option", "keyboard-layout", layout]

    def get_delete_option_keyboard_layout_path(self) -> List[str]:
        return ["system", "option", "keyboard-layout"]

    def get_option_reboot_on_panic_path(self) -> List[str]:
        return ["system", "option", "reboot-on-panic"]

    def get_option_root_partition_auto_resize_path(self) -> List[str]:
        return ["system", "option", "root-partition-auto-resize"]

    def get_option_startup_beep_path(self) -> List[str]:
        return ["system", "option", "startup-beep"]

    def get_option_time_format_path(self, fmt: str) -> List[str]:
        return ["system", "option", "time-format", fmt]

    def get_delete_option_time_format_path(self) -> List[str]:
        return ["system", "option", "time-format"]

    # Kernel options both labs have
    def get_option_kernel_quiet_path(self) -> List[str]:
        return ["system", "option", "kernel", "quiet"]

    def get_option_kernel_disable_mitigations_path(self) -> List[str]:
        return ["system", "option", "kernel", "disable-mitigations"]

    def get_option_kernel_disable_power_saving_path(self) -> List[str]:
        return ["system", "option", "kernel", "disable-power-saving"]

    def get_option_kernel_debug_wireguard_path(self) -> List[str]:
        return ["system", "option", "kernel", "debug", "wireguard"]

    def get_option_kernel_amd_pstate_driver_path(self, driver: str) -> List[str]:
        return ["system", "option", "kernel", "amd-pstate-driver", driver]

    def get_delete_option_kernel_amd_pstate_driver_path(self) -> List[str]:
        return ["system", "option", "kernel", "amd-pstate-driver"]

    # =========================================================================
    # Proxy
    # =========================================================================

    def get_proxy_url_path(self, url: str) -> List[str]:
        return ["system", "proxy", "url", url]

    def get_delete_proxy_url_path(self) -> List[str]:
        return ["system", "proxy", "url"]

    def get_proxy_port_path(self, port: str) -> List[str]:
        return ["system", "proxy", "port", port]

    def get_delete_proxy_port_path(self) -> List[str]:
        return ["system", "proxy", "port"]

    def get_proxy_username_path(self, username: str) -> List[str]:
        return ["system", "proxy", "username", username]

    def get_delete_proxy_username_path(self) -> List[str]:
        return ["system", "proxy", "username"]

    def get_proxy_password_path(self, password: str) -> List[str]:
        return ["system", "proxy", "password", password]

    def get_delete_proxy_password_path(self) -> List[str]:
        return ["system", "proxy", "password"]

    def get_delete_proxy_path(self) -> List[str]:
        return ["system", "proxy"]

    # =========================================================================
    # Flow accounting (the interface list parent comes from the class constant)
    # =========================================================================

    def get_flow_accounting_enable_egress_path(self) -> List[str]:
        return ["system", "flow-accounting", "enable-egress"]

    def get_flow_accounting_interface_path(self, iface: str) -> List[str]:
        return FLOW_ACCOUNTING + [*self.FLOW_INTERFACE_PARENT, "interface", interface_name("interface", iface)]

    def get_flow_accounting_netflow_engine_id_path(self, engine_id: str) -> List[str]:
        return ["system", "flow-accounting", "netflow", "engine-id", engine_id]

    def get_delete_flow_accounting_netflow_engine_id_path(self) -> List[str]:
        return ["system", "flow-accounting", "netflow", "engine-id"]

    def get_flow_accounting_netflow_max_flows_path(self, count: str) -> List[str]:
        return ["system", "flow-accounting", "netflow", "max-flows", count]

    def get_delete_flow_accounting_netflow_max_flows_path(self) -> List[str]:
        return ["system", "flow-accounting", "netflow", "max-flows"]

    def get_flow_accounting_netflow_sampling_rate_path(self, rate: str) -> List[str]:
        return ["system", "flow-accounting", "netflow", "sampling-rate", rate]

    def get_delete_flow_accounting_netflow_sampling_rate_path(self) -> List[str]:
        return ["system", "flow-accounting", "netflow", "sampling-rate"]

    def get_flow_accounting_netflow_server_path(self, server: str) -> List[str]:
        return ["system", "flow-accounting", "netflow", "server", server]

    def get_flow_accounting_netflow_server_port_path(self, server: str, port: str) -> List[str]:
        return self.get_delete_flow_accounting_netflow_server_port_path(server) + [port]

    def get_delete_flow_accounting_netflow_server_port_path(self, server: str) -> List[str]:
        return ["system", "flow-accounting", "netflow", "server", server, "port"]

    def get_flow_accounting_netflow_version_path(self, version: str) -> List[str]:
        return ["system", "flow-accounting", "netflow", "version", version]

    def get_delete_flow_accounting_netflow_version_path(self) -> List[str]:
        return ["system", "flow-accounting", "netflow", "version"]

    def get_delete_flow_accounting_netflow_path(self) -> List[str]:
        return ["system", "flow-accounting", "netflow"]

    def get_flow_accounting_vrf_path(self, vrf: str) -> List[str]:
        return ["system", "flow-accounting", "vrf", vrf]

    def get_delete_flow_accounting_vrf_path(self) -> List[str]:
        return ["system", "flow-accounting", "vrf"]

    def get_delete_flow_accounting_path(self) -> List[str]:
        return ["system", "flow-accounting"]

    # =========================================================================
    # sFlow (``system sflow``, both labs; 1.4 ``flow-accounting sflow`` is on V1_4)
    # =========================================================================

    def get_sflow_agent_address_path(self, addr: str) -> List[str]:
        return self.get_delete_sflow_agent_address_path() + [addr]

    def get_delete_sflow_agent_address_path(self) -> List[str]:
        return SFLOW + ["agent-address"]

    def get_sflow_agent_interface_path(self, iface: str) -> List[str]:
        return ["system", "sflow", "agent-interface", interface_name("agent-interface", iface)]

    def get_delete_sflow_agent_interface_path(self) -> List[str]:
        return ["system", "sflow", "agent-interface"]

    def get_sflow_drop_monitor_limit_path(self, limit: str) -> List[str]:
        return ["system", "sflow", "drop-monitor-limit", limit]

    def get_delete_sflow_drop_monitor_limit_path(self) -> List[str]:
        return ["system", "sflow", "drop-monitor-limit"]

    def get_sflow_interface_path(self, iface: str) -> List[str]:
        return ["system", "sflow", "interface", interface_name("interface", iface)]

    def get_sflow_polling_path(self, interval: str) -> List[str]:
        return ["system", "sflow", "polling", interval]

    def get_delete_sflow_polling_path(self) -> List[str]:
        return ["system", "sflow", "polling"]

    def get_sflow_sampling_rate_path(self, rate: str) -> List[str]:
        return self.get_delete_sflow_sampling_rate_path() + [rate]

    def get_delete_sflow_sampling_rate_path(self) -> List[str]:
        return SFLOW + ["sampling-rate"]

    def get_sflow_server_path(self, server: str) -> List[str]:
        return SFLOW + ["server", server]

    def get_sflow_server_port_path(self, server: str, port: str) -> List[str]:
        return self.get_delete_sflow_server_port_path(server) + [port]

    def get_delete_sflow_server_port_path(self, server: str) -> List[str]:
        return self.get_sflow_server_path(server) + ["port"]

    def get_sflow_vrf_path(self, vrf: str) -> List[str]:
        return ["system", "sflow", "vrf", vrf]

    def get_delete_sflow_vrf_path(self) -> List[str]:
        return ["system", "sflow", "vrf"]

    def get_delete_sflow_path(self) -> List[str]:
        return ["system", "sflow"]

    # =========================================================================
    # IP settings
    # =========================================================================

    def get_ip_arp_table_size_path(self, size: str) -> List[str]:
        return ["system", "ip", "arp", "table-size", size]

    def get_delete_ip_arp_table_size_path(self) -> List[str]:
        return ["system", "ip", "arp", "table-size"]

    def get_ip_disable_forwarding_path(self) -> List[str]:
        return ["system", "ip", "disable-forwarding"]

    def get_ip_import_table_path(self, table: str) -> List[str]:
        """``import-table`` is a tag node: the path names the table it creates or removes."""
        return ["system", "ip", "import-table", table]

    def get_ip_multipath_layer4_hashing_path(self) -> List[str]:
        return ["system", "ip", "multipath", "layer4-hashing"]

    def get_ip_multipath_ignore_unreachable_path(self) -> List[str]:
        return ["system", "ip", "multipath", "ignore-unreachable-nexthops"]

    def get_ip_nht_no_resolve_via_default_path(self) -> List[str]:
        return ["system", "ip", "nht", "no-resolve-via-default"]

    def get_ip_tcp_mss_base_path(self, value: str) -> List[str]:
        return ["system", "ip", "tcp", "mss", "base", value]

    def get_delete_ip_tcp_mss_base_path(self) -> List[str]:
        return ["system", "ip", "tcp", "mss", "base"]

    def get_ip_tcp_mss_floor_path(self, value: str) -> List[str]:
        return ["system", "ip", "tcp", "mss", "floor", value]

    def get_delete_ip_tcp_mss_floor_path(self) -> List[str]:
        return ["system", "ip", "tcp", "mss", "floor"]

    def get_ip_tcp_mss_probing_path(self, mode: str) -> List[str]:
        return ["system", "ip", "tcp", "mss", "probing", mode]

    def get_delete_ip_tcp_mss_probing_path(self) -> List[str]:
        return ["system", "ip", "tcp", "mss", "probing"]

    # =========================================================================
    # IPv6 settings
    # =========================================================================

    def get_ipv6_disable_forwarding_path(self) -> List[str]:
        return ["system", "ipv6", "disable-forwarding"]

    def get_ipv6_neighbor_table_size_path(self, size: str) -> List[str]:
        return ["system", "ipv6", "neighbor", "table-size", size]

    def get_delete_ipv6_neighbor_table_size_path(self) -> List[str]:
        return ["system", "ipv6", "neighbor", "table-size"]

    def get_ipv6_multipath_layer4_hashing_path(self) -> List[str]:
        return ["system", "ipv6", "multipath", "layer4-hashing"]

    def get_ipv6_nht_no_resolve_via_default_path(self) -> List[str]:
        return ["system", "ipv6", "nht", "no-resolve-via-default"]

    def get_ipv6_strict_dad_path(self) -> List[str]:
        return ["system", "ipv6", "strict-dad"]

    # =========================================================================
    # LCD
    # =========================================================================

    def get_lcd_device_path(self, device: str) -> List[str]:
        return ["system", "lcd", "device", device]

    def get_delete_lcd_device_path(self) -> List[str]:
        return ["system", "lcd", "device"]

    def get_lcd_model_path(self, model: str) -> List[str]:
        return ["system", "lcd", "model", model]

    def get_delete_lcd_model_path(self) -> List[str]:
        return ["system", "lcd", "model"]

    def get_delete_lcd_path(self) -> List[str]:
        return ["system", "lcd"]

    # =========================================================================
    # Logs / logrotate
    # =========================================================================

    def get_logrotate_atop_max_size_path(self, size: str) -> List[str]:
        return ["system", "logs", "logrotate", "atop", "max-size", size]

    def get_delete_logrotate_atop_max_size_path(self) -> List[str]:
        return ["system", "logs", "logrotate", "atop", "max-size"]

    def get_logrotate_atop_rotate_path(self, count: str) -> List[str]:
        return ["system", "logs", "logrotate", "atop", "rotate", count]

    def get_delete_logrotate_atop_rotate_path(self) -> List[str]:
        return ["system", "logs", "logrotate", "atop", "rotate"]

    def get_logrotate_messages_max_size_path(self, size: str) -> List[str]:
        return ["system", "logs", "logrotate", "messages", "max-size", size]

    def get_delete_logrotate_messages_max_size_path(self) -> List[str]:
        return ["system", "logs", "logrotate", "messages", "max-size"]

    def get_logrotate_messages_rotate_path(self, count: str) -> List[str]:
        return ["system", "logs", "logrotate", "messages", "rotate", count]

    def get_delete_logrotate_messages_rotate_path(self) -> List[str]:
        return ["system", "logs", "logrotate", "messages", "rotate"]

    # =========================================================================
    # Task scheduler
    # =========================================================================

    def get_task_scheduler_task_path(self, name: str) -> List[str]:
        return ["system", "task-scheduler", "task", name]

    def get_task_crontab_spec_path(self, name: str, spec: str) -> List[str]:
        return ["system", "task-scheduler", "task", name, "crontab-spec", spec]

    def get_delete_task_crontab_spec_path(self, name: str) -> List[str]:
        return ["system", "task-scheduler", "task", name, "crontab-spec"]

    def get_task_interval_path(self, name: str, interval: str) -> List[str]:
        return ["system", "task-scheduler", "task", name, "interval", interval]

    def get_delete_task_interval_path(self, name: str) -> List[str]:
        return ["system", "task-scheduler", "task", name, "interval"]

    def get_task_executable_path_path(self, name: str, path: str) -> List[str]:
        return ["system", "task-scheduler", "task", name, "executable", "path", path]

    def get_delete_task_executable_path_path(self, name: str) -> List[str]:
        return ["system", "task-scheduler", "task", name, "executable", "path"]

    def get_task_executable_arguments_path(self, name: str, args: str) -> List[str]:
        return ["system", "task-scheduler", "task", name, "executable", "arguments", args]

    def get_delete_task_executable_arguments_path(self, name: str) -> List[str]:
        return ["system", "task-scheduler", "task", name, "executable", "arguments"]

    # =========================================================================
    # Update check
    # =========================================================================

    def get_update_check_auto_check_path(self) -> List[str]:
        return ["system", "update-check", "auto-check"]

    def get_update_check_url_path(self, url: str) -> List[str]:
        return ["system", "update-check", "url", url]

    def get_delete_update_check_url_path(self) -> List[str]:
        return ["system", "update-check", "url"]

    # =========================================================================
    # Acceleration
    # =========================================================================

    def get_acceleration_qat_path(self) -> List[str]:
        return ["system", "acceleration", "qat"]

    # =========================================================================
    # Sysctl
    # =========================================================================

    def get_sysctl_parameter_path(self, param: str, value: str) -> List[str]:
        return ["system", "sysctl", "parameter", param, "value", value]

    def get_delete_sysctl_parameter_path(self, param: str) -> List[str]:
        return ["system", "sysctl", "parameter", param]
