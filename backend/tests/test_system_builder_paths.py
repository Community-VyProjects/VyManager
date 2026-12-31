"""Golden paths for every system builder op.

Every path was checked against the lab template trees (VyOS 1.4.3 and a 1.5
rolling build). ``COMMON_CASES`` are leaves both labs keep in the same place.
A leaf both labs have in a different place (the syslog targets, the syslog
settings parent, the flow-accounting interface list) has a row in
``V14_CASES`` and one in ``V15_CASES`` with that version's path; so does a
leaf whose allowed values differ (the performance profile). ``system sflow``
is common: 1.4 has it beside its own ``flow-accounting sflow``. A
leaf only one lab has is in that version's list only, and the other version
raises ``ValueError`` from the mapper allowlist.

The first argument of a global op (the batch route's ``item_name`` slot,
which the builder ignores) is ``_``.
"""

import inspect

import pytest

from batch_dispatch import internal_builder_methods
from tests.value_check_rows import check_stored_number_reaches_the_path
from vyos_builders.system.system_batch_builder import SystemBatchBuilder
from vyos_mappers.system.config_parse import parse_key_options

SHA512 = "$6$abc$" + "h" * 86
YESCRYPT = "$y$j9T$salt$" + "h" * 43

ROLLING = "2026.09.23-0027-rolling"
V14_VERSIONS = ["1.4", "1.4.3"]
V15_VERSIONS = ["1.5", ROLLING]

COMMON_CASES = [
    ("add_commit_archive_location", ("_", "sftp://backup@192.0.2.9/cfg"), "set", ["system", "config-management", "commit-archive", "location", "sftp://backup@192.0.2.9/cfg"]),
    ("add_conntrack_module", ("_", "sip"), "set", ["system", "conntrack", "modules", "sip"]),
    ("add_domain_search", ("_", "example.net"), "set", ["system", "domain-search", "example.net"]),
    ("add_name_server", ("_", "192.0.2.53"), "set", ["system", "name-server", "192.0.2.53"]),
    ("add_static_host_alias", ("gw.example.net", "gw"), "set", ["system", "static-host-mapping", "host-name", "gw.example.net", "alias", "gw"]),
    ("delete_acceleration_qat", ("_",), "delete", ["system", "acceleration", "qat"]),
    ("delete_all_name_servers", ("_",), "delete", ["system", "name-server"]),
    ("delete_commit_archive", ("_",), "delete", ["system", "config-management", "commit-archive"]),
    ("delete_commit_archive_location", ("_", "sftp://backup@192.0.2.9/cfg"), "delete", ["system", "config-management", "commit-archive", "location", "sftp://backup@192.0.2.9/cfg"]),
    ("delete_commit_revisions", ("_",), "delete", ["system", "config-management", "commit-revisions"]),
    ("delete_conntrack_expect_table_size", ("_",), "delete", ["system", "conntrack", "expect-table-size"]),
    ("delete_conntrack_flow_accounting", ("_",), "delete", ["system", "conntrack", "flow-accounting"]),
    ("delete_conntrack_hash_size", ("_",), "delete", ["system", "conntrack", "hash-size"]),
    ("delete_conntrack_ignore_rule", ("ipv4", "10"), "delete", ["system", "conntrack", "ignore", "ipv4", "rule", "10"]),
    ("delete_conntrack_ignore_rule_description", ("ipv4", "10"), "delete", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "description"]),
    ("delete_conntrack_ignore_rule_dst_address", ("ipv4", "10"), "delete", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "destination", "address"]),
    ("delete_conntrack_ignore_rule_dst_port", ("ipv4", "10"), "delete", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "destination", "port"]),
    ("delete_conntrack_ignore_rule_inbound_interface", ("ipv4", "10"), "delete", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "inbound-interface"]),
    ("delete_conntrack_ignore_rule_protocol", ("ipv4", "10"), "delete", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "protocol"]),
    ("delete_conntrack_ignore_rule_src_address", ("ipv4", "10"), "delete", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "source", "address"]),
    ("delete_conntrack_ignore_rule_src_port", ("ipv4", "10"), "delete", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "source", "port"]),
    ("delete_conntrack_ignore_rule_dst_group", ("ipv4", "10", "port-group"), "delete", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "destination", "group", "port-group"]),
    ("delete_conntrack_ignore_rule_src_group", ("ipv6", "10", "mac-group"), "delete", ["system", "conntrack", "ignore", "ipv6", "rule", "10", "source", "group", "mac-group"]),
    ("delete_conntrack_ignore_rule_tcp_flag", ("ipv4", "10", "syn"), "delete", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "tcp", "flags", "syn"]),
    ("delete_conntrack_ignore_rule_tcp_flag_not", ("ipv4", "10", "syn"), "delete", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "tcp", "flags", "not", "syn"]),
    ("delete_conntrack_ignore_rule_tcp_flags", ("ipv4", "10"), "delete", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "tcp", "flags"]),
    ("delete_conntrack_ignore_rule_tcp_flags_not", ("ipv4", "10"), "delete", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "tcp", "flags", "not"]),
    ("delete_conntrack_log_event", ("_", "new", "tcp"), "delete", ["system", "conntrack", "log", "event", "new", "tcp"]),
    ("delete_conntrack_log_level", ("_",), "delete", ["system", "conntrack", "log", "log-level"]),
    ("delete_conntrack_log_queue_size", ("_",), "delete", ["system", "conntrack", "log", "queue-size"]),
    ("delete_conntrack_log_timestamp", ("_",), "delete", ["system", "conntrack", "log", "timestamp"]),
    ("delete_conntrack_module", ("_", "sip"), "delete", ["system", "conntrack", "modules", "sip"]),
    ("delete_conntrack_table_size", ("_",), "delete", ["system", "conntrack", "table-size"]),
    ("delete_conntrack_tcp_half_open", ("_",), "delete", ["system", "conntrack", "tcp", "half-open-connections"]),
    ("delete_conntrack_tcp_loose", ("_",), "delete", ["system", "conntrack", "tcp", "loose"]),
    ("delete_conntrack_tcp_max_retrans", ("_",), "delete", ["system", "conntrack", "tcp", "max-retrans"]),
    ("delete_conntrack_timeout_custom_rule", ("ipv4", "10"), "delete", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10"]),
    ("delete_conntrack_timeout_custom_rule_description", ("ipv4", "10"), "delete", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "description"]),
    ("delete_conntrack_timeout_custom_rule_dst_address", ("ipv4", "10"), "delete", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "destination", "address"]),
    ("delete_conntrack_timeout_custom_rule_dst_port", ("ipv4", "10"), "delete", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "destination", "port"]),
    ("delete_conntrack_timeout_custom_rule_inbound_interface", ("ipv4", "10"), "delete", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "inbound-interface"]),
    ("delete_conntrack_timeout_custom_rule_protocol", ("ipv4", "10", "tcp"), "delete", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "protocol", "tcp"]),
    ("delete_conntrack_timeout_custom_rule_src_address", ("ipv4", "10"), "delete", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "source", "address"]),
    ("delete_conntrack_timeout_custom_rule_src_port", ("ipv4", "10"), "delete", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "source", "port"]),
    ("delete_conntrack_timeout_custom_rule_tcp_state", ("ipv4", "10", "established"), "delete", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "protocol", "tcp", "established"]),
    ("delete_conntrack_timeout_custom_rule_udp_state", ("ipv4", "10", "replied"), "delete", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "protocol", "udp", "replied"]),
    ("delete_console_device", ("ttyS0",), "delete", ["system", "console", "device", "ttyS0"]),
    ("delete_console_powersave", ("_",), "delete", ["system", "console", "powersave"]),
    ("delete_console_speed", ("ttyS0",), "delete", ["system", "console", "device", "ttyS0", "speed"]),
    ("delete_domain_name", ("_",), "delete", ["system", "domain-name"]),
    ("delete_domain_search", ("_", "example.net"), "delete", ["system", "domain-search", "example.net"]),
    ("delete_flow_accounting", ("_",), "delete", ["system", "flow-accounting"]),
    ("delete_flow_accounting_netflow", ("_",), "delete", ["system", "flow-accounting", "netflow"]),
    ("delete_flow_accounting_enable_egress", ("_",), "delete", ["system", "flow-accounting", "enable-egress"]),
    ("delete_flow_accounting_netflow_engine_id", ("_",), "delete", ["system", "flow-accounting", "netflow", "engine-id"]),
    ("delete_flow_accounting_netflow_max_flows", ("_",), "delete", ["system", "flow-accounting", "netflow", "max-flows"]),
    ("delete_flow_accounting_netflow_sampling_rate", ("_",), "delete", ["system", "flow-accounting", "netflow", "sampling-rate"]),
    ("delete_flow_accounting_netflow_server", ("192.0.2.40",), "delete", ["system", "flow-accounting", "netflow", "server", "192.0.2.40"]),
    ("delete_flow_accounting_netflow_server_port", ("192.0.2.40",), "delete", ["system", "flow-accounting", "netflow", "server", "192.0.2.40", "port"]),
    ("delete_flow_accounting_netflow_version", ("_",), "delete", ["system", "flow-accounting", "netflow", "version"]),
    ("delete_flow_accounting_vrf", ("_",), "delete", ["system", "flow-accounting", "vrf"]),
    ("delete_frr_bmp", ("_",), "delete", ["system", "frr", "bmp"]),
    ("delete_frr_descriptors", ("_",), "delete", ["system", "frr", "descriptors"]),
    ("delete_frr_irdp", ("_",), "delete", ["system", "frr", "irdp"]),
    ("delete_frr_snmp_daemon", ("_", "bgpd"), "delete", ["system", "frr", "snmp", "bgpd"]),
    ("delete_hostname", ("_",), "delete", ["system", "host-name"]),
    ("delete_ip_arp_table_size", ("_",), "delete", ["system", "ip", "arp", "table-size"]),
    ("delete_ip_disable_forwarding", ("_",), "delete", ["system", "ip", "disable-forwarding"]),
    ("delete_ip_import_table", ("100",), "delete", ["system", "ip", "import-table", "100"]),
    ("delete_ip_multipath_ignore_unreachable", ("_",), "delete", ["system", "ip", "multipath", "ignore-unreachable-nexthops"]),
    ("delete_ip_multipath_layer4_hashing", ("_",), "delete", ["system", "ip", "multipath", "layer4-hashing"]),
    ("delete_ip_nht_no_resolve_via_default", ("_",), "delete", ["system", "ip", "nht", "no-resolve-via-default"]),
    ("delete_ip_tcp_mss_base", ("_",), "delete", ["system", "ip", "tcp", "mss", "base"]),
    ("delete_ip_tcp_mss_floor", ("_",), "delete", ["system", "ip", "tcp", "mss", "floor"]),
    ("delete_ip_tcp_mss_probing", ("_",), "delete", ["system", "ip", "tcp", "mss", "probing"]),
    ("delete_ipv6_disable_forwarding", ("_",), "delete", ["system", "ipv6", "disable-forwarding"]),
    ("delete_ipv6_multipath_layer4_hashing", ("_",), "delete", ["system", "ipv6", "multipath", "layer4-hashing"]),
    ("delete_ipv6_neighbor_table_size", ("_",), "delete", ["system", "ipv6", "neighbor", "table-size"]),
    ("delete_ipv6_nht_no_resolve_via_default", ("_",), "delete", ["system", "ipv6", "nht", "no-resolve-via-default"]),
    ("delete_ipv6_strict_dad", ("_",), "delete", ["system", "ipv6", "strict-dad"]),
    ("delete_lcd", ("_",), "delete", ["system", "lcd"]),
    ("delete_lcd_device", ("_",), "delete", ["system", "lcd", "device"]),
    ("delete_lcd_model", ("_",), "delete", ["system", "lcd", "model"]),
    ("delete_login_timeout", ("_",), "delete", ["system", "login", "timeout"]),
    ("delete_login_user", ("alice",), "delete", ["system", "login", "user", "alice"]),
    ("delete_logrotate_atop_max_size", ("_",), "delete", ["system", "logs", "logrotate", "atop", "max-size"]),
    ("delete_logrotate_atop_rotate", ("_",), "delete", ["system", "logs", "logrotate", "atop", "rotate"]),
    ("delete_logrotate_messages_max_size", ("_",), "delete", ["system", "logs", "logrotate", "messages", "max-size"]),
    ("delete_logrotate_messages_rotate", ("_",), "delete", ["system", "logs", "logrotate", "messages", "rotate"]),
    ("delete_max_login_session", ("_",), "delete", ["system", "login", "max-login-session"]),
    ("delete_name_server", ("_", "192.0.2.53"), "delete", ["system", "name-server", "192.0.2.53"]),
    ("delete_option_ctrl_alt_delete", ("_",), "delete", ["system", "option", "ctrl-alt-delete"]),
    ("delete_option_disable_usb_autosuspend", ("_",), "delete", ["system", "option", "disable-usb-autosuspend"]),
    ("delete_option_http_client_source_address", ("_",), "delete", ["system", "option", "http-client", "source-address"]),
    ("delete_option_http_client_source_interface", ("_",), "delete", ["system", "option", "http-client", "source-interface"]),
    ("delete_option_kernel_amd_pstate_driver", ("_",), "delete", ["system", "option", "kernel", "amd-pstate-driver"]),
    ("delete_option_kernel_debug_wireguard", ("_",), "delete", ["system", "option", "kernel", "debug", "wireguard"]),
    ("delete_option_kernel_disable_mitigations", ("_",), "delete", ["system", "option", "kernel", "disable-mitigations"]),
    ("delete_option_kernel_disable_power_saving", ("_",), "delete", ["system", "option", "kernel", "disable-power-saving"]),
    ("delete_option_kernel_quiet", ("_",), "delete", ["system", "option", "kernel", "quiet"]),
    ("delete_option_keyboard_layout", ("_",), "delete", ["system", "option", "keyboard-layout"]),
    ("delete_option_reboot_on_panic", ("_",), "delete", ["system", "option", "reboot-on-panic"]),
    ("delete_option_root_partition_auto_resize", ("_",), "delete", ["system", "option", "root-partition-auto-resize"]),
    ("delete_option_ssh_client_source_address", ("_",), "delete", ["system", "option", "ssh-client", "source-address"]),
    ("delete_option_ssh_client_source_interface", ("_",), "delete", ["system", "option", "ssh-client", "source-interface"]),
    ("delete_option_startup_beep", ("_",), "delete", ["system", "option", "startup-beep"]),
    ("delete_option_time_format", ("_",), "delete", ["system", "option", "time-format"]),
    ("delete_performance", ("_",), "delete", ["system", "option", "performance"]),
    ("delete_post_login_banner", ("_",), "delete", ["system", "login", "banner", "post-login"]),
    ("delete_pre_login_banner", ("_",), "delete", ["system", "login", "banner", "pre-login"]),
    ("delete_proxy", ("_",), "delete", ["system", "proxy"]),
    ("delete_proxy_password", ("_",), "delete", ["system", "proxy", "password"]),
    ("delete_proxy_port", ("_",), "delete", ["system", "proxy", "port"]),
    ("delete_proxy_url", ("_",), "delete", ["system", "proxy", "url"]),
    ("delete_proxy_username", ("_",), "delete", ["system", "proxy", "username"]),
    ("delete_radius", ("_",), "delete", ["system", "login", "radius"]),
    ("delete_radius_security_mode", ("_",), "delete", ["system", "login", "radius", "security-mode"]),
    ("delete_radius_server", ("192.0.2.20",), "delete", ["system", "login", "radius", "server", "192.0.2.20"]),
    ("delete_radius_server_disable", ("192.0.2.20",), "delete", ["system", "login", "radius", "server", "192.0.2.20", "disable"]),
    ("delete_radius_server_port", ("192.0.2.20",), "delete", ["system", "login", "radius", "server", "192.0.2.20", "port"]),
    ("delete_radius_server_priority", ("192.0.2.20",), "delete", ["system", "login", "radius", "server", "192.0.2.20", "priority"]),
    ("delete_radius_server_timeout", ("192.0.2.20",), "delete", ["system", "login", "radius", "server", "192.0.2.20", "timeout"]),
    ("delete_radius_source_address", ("_", "192.0.2.1"), "delete", ["system", "login", "radius", "source-address", "192.0.2.1"]),
    ("delete_radius_vrf", ("_",), "delete", ["system", "login", "radius", "vrf"]),
    ("delete_sflow", ("_",), "delete", ["system", "sflow"]),
    ("delete_sflow_agent_address", ("_",), "delete", ["system", "sflow", "agent-address"]),
    ("delete_sflow_agent_interface", ("_",), "delete", ["system", "sflow", "agent-interface"]),
    ("delete_sflow_drop_monitor_limit", ("_",), "delete", ["system", "sflow", "drop-monitor-limit"]),
    ("delete_sflow_interface", ("_", "eth2"), "delete", ["system", "sflow", "interface", "eth2"]),
    ("delete_sflow_polling", ("_",), "delete", ["system", "sflow", "polling"]),
    ("delete_sflow_sampling_rate", ("_",), "delete", ["system", "sflow", "sampling-rate"]),
    ("delete_sflow_server", ("192.0.2.8",), "delete", ["system", "sflow", "server", "192.0.2.8"]),
    ("delete_sflow_server_port", ("192.0.2.8",), "delete", ["system", "sflow", "server", "192.0.2.8", "port"]),
    ("delete_sflow_vrf", ("_",), "delete", ["system", "sflow", "vrf"]),
    ("delete_static_host", ("gw.example.net",), "delete", ["system", "static-host-mapping", "host-name", "gw.example.net"]),
    ("delete_static_host_alias", ("gw.example.net", "gw"), "delete", ["system", "static-host-mapping", "host-name", "gw.example.net", "alias", "gw"]),
    ("delete_static_host_inet", ("gw.example.net", "192.0.2.53"), "delete", ["system", "static-host-mapping", "host-name", "gw.example.net", "inet", "192.0.2.53"]),
    ("delete_sysctl_parameter", ("net.ipv4.tcp_syncookies",), "delete", ["system", "sysctl", "parameter", "net.ipv4.tcp_syncookies"]),
    ("delete_syslog_console_facility", ("daemon",), "delete", ["system", "syslog", "console", "facility", "daemon"]),
    ("delete_tacacs", ("_",), "delete", ["system", "login", "tacacs"]),
    ("delete_tacacs_security_mode", ("_",), "delete", ["system", "login", "tacacs", "security-mode"]),
    ("delete_tacacs_server", ("192.0.2.30",), "delete", ["system", "login", "tacacs", "server", "192.0.2.30"]),
    ("delete_tacacs_server_disable", ("192.0.2.30",), "delete", ["system", "login", "tacacs", "server", "192.0.2.30", "disable"]),
    ("delete_tacacs_server_port", ("192.0.2.30",), "delete", ["system", "login", "tacacs", "server", "192.0.2.30", "port"]),
    ("delete_tacacs_source_address", ("_",), "delete", ["system", "login", "tacacs", "source-address"]),
    ("delete_tacacs_timeout", ("_",), "delete", ["system", "login", "tacacs", "timeout"]),
    ("delete_tacacs_vrf", ("_",), "delete", ["system", "login", "tacacs", "vrf"]),
    ("delete_task_crontab_spec", ("backup",), "delete", ["system", "task-scheduler", "task", "backup", "crontab-spec"]),
    ("delete_task_executable_arguments", ("backup",), "delete", ["system", "task-scheduler", "task", "backup", "executable", "arguments"]),
    ("delete_task_executable_path", ("backup",), "delete", ["system", "task-scheduler", "task", "backup", "executable", "path"]),
    ("delete_task_interval", ("backup",), "delete", ["system", "task-scheduler", "task", "backup", "interval"]),
    ("delete_task_scheduler_task", ("backup",), "delete", ["system", "task-scheduler", "task", "backup"]),
    ("delete_time_zone", ("_",), "delete", ["system", "time-zone"]),
    ("delete_update_check_auto_check", ("_",), "delete", ["system", "update-check", "auto-check"]),
    ("delete_update_check_url", ("_",), "delete", ["system", "update-check", "url"]),
    ("delete_user_disable", ("alice",), "delete", ["system", "login", "user", "alice", "disable"]),
    ("delete_user_home_directory", ("alice",), "delete", ["system", "login", "user", "alice", "home-directory"]),
    ("delete_user_otp", ("alice",), "delete", ["system", "login", "user", "alice", "authentication", "otp"]),
    ("delete_user_otp_key", ("alice",), "delete", ["system", "login", "user", "alice", "authentication", "otp", "key"]),
    ("delete_user_otp_rate_limit", ("alice",), "delete", ["system", "login", "user", "alice", "authentication", "otp", "rate-limit"]),
    ("delete_user_otp_rate_time", ("alice",), "delete", ["system", "login", "user", "alice", "authentication", "otp", "rate-time"]),
    ("delete_user_otp_window_size", ("alice",), "delete", ["system", "login", "user", "alice", "authentication", "otp", "window-size"]),
    ("delete_user_public_key_options", ("alice", "laptop"), "delete", ["system", "login", "user", "alice", "authentication", "public-keys", "laptop", "options"]),
    ("delete_user_full_name", ("alice",), "delete", ["system", "login", "user", "alice", "full-name"]),
    ("delete_user_public_key", ("alice", "laptop"), "delete", ["system", "login", "user", "alice", "authentication", "public-keys", "laptop"]),
    ("set_acceleration_qat", ("_",), "set", ["system", "acceleration", "qat"]),
    ("set_commit_revisions", ("_", "20"), "set", ["system", "config-management", "commit-revisions", "20"]),
    ("set_conntrack_expect_table_size", ("_", "2048"), "set", ["system", "conntrack", "expect-table-size", "2048"]),
    ("set_conntrack_flow_accounting", ("_",), "set", ["system", "conntrack", "flow-accounting"]),
    ("set_conntrack_hash_size", ("_", "32768"), "set", ["system", "conntrack", "hash-size", "32768"]),
    ("set_conntrack_ignore_rule", ("ipv4", "10"), "set", ["system", "conntrack", "ignore", "ipv4", "rule", "10"]),
    ("set_conntrack_ignore_rule_description", ("ipv4", "10", "skip"), "set", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "description", "skip"]),
    ("set_conntrack_ignore_rule_dst_address", ("ipv4", "10", "198.51.100.7"), "set", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "destination", "address", "198.51.100.7"]),
    ("set_conntrack_ignore_rule_dst_port", ("ipv4", "10", "443"), "set", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "destination", "port", "443"]),
    ("set_conntrack_ignore_rule_inbound_interface", ("ipv4", "10", "eth0"), "set", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "inbound-interface", "eth0"]),
    ("set_conntrack_ignore_rule_protocol", ("ipv4", "10", "tcp"), "set", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "protocol", "tcp"]),
    ("set_conntrack_ignore_rule_src_address", ("ipv4", "10", "192.0.2.0/24"), "set", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "source", "address", "192.0.2.0/24"]),
    ("set_conntrack_ignore_rule_src_port", ("ipv4", "10", "1024"), "set", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "source", "port", "1024"]),
    ("set_conntrack_ignore_rule_dst_group", ("ipv4", "10", "port-group", "!WEB"), "set", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "destination", "group", "port-group", "!WEB"]),
    ("set_conntrack_ignore_rule_src_group", ("ipv6", "10", "mac-group", "PHONES"), "set", ["system", "conntrack", "ignore", "ipv6", "rule", "10", "source", "group", "mac-group", "PHONES"]),
    ("set_conntrack_ignore_rule_tcp_flag", ("ipv4", "10", "syn"), "set", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "tcp", "flags", "syn"]),
    ("set_conntrack_ignore_rule_tcp_flag_not", ("ipv4", "10", "syn"), "set", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "tcp", "flags", "not", "syn"]),
    ("set_conntrack_log_event", ("_", "new", "tcp"), "set", ["system", "conntrack", "log", "event", "new", "tcp"]),
    ("set_conntrack_log_level", ("_", "debug"), "set", ["system", "conntrack", "log", "log-level", "debug"]),
    ("set_conntrack_log_queue_size", ("_", "1000"), "set", ["system", "conntrack", "log", "queue-size", "1000"]),
    ("set_conntrack_log_timestamp", ("_",), "set", ["system", "conntrack", "log", "timestamp"]),
    ("set_conntrack_table_size", ("_", "262144"), "set", ["system", "conntrack", "table-size", "262144"]),
    ("set_conntrack_tcp_half_open", ("_", "512"), "set", ["system", "conntrack", "tcp", "half-open-connections", "512"]),
    ("set_conntrack_tcp_loose", ("_", "disable"), "set", ["system", "conntrack", "tcp", "loose", "disable"]),
    ("set_conntrack_tcp_max_retrans", ("_", "3"), "set", ["system", "conntrack", "tcp", "max-retrans", "3"]),
    ("set_conntrack_timeout_custom_rule", ("ipv4", "10"), "set", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10"]),
    ("set_conntrack_timeout_custom_rule_description", ("ipv4", "10", "skip"), "set", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "description", "skip"]),
    ("set_conntrack_timeout_custom_rule_dst_address", ("ipv4", "10", "198.51.100.0/24"), "set", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "destination", "address", "198.51.100.0/24"]),
    ("set_conntrack_timeout_custom_rule_dst_port", ("ipv4", "10", "443"), "set", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "destination", "port", "443"]),
    ("set_conntrack_timeout_custom_rule_inbound_interface", ("ipv4", "10", "eth0"), "set", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "inbound-interface", "eth0"]),
    ("set_conntrack_timeout_custom_rule_src_address", ("ipv4", "10", "192.0.2.0/24"), "set", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "source", "address", "192.0.2.0/24"]),
    ("set_conntrack_timeout_custom_rule_src_port", ("ipv4", "10", "1024"), "set", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "source", "port", "1024"]),
    ("set_conntrack_timeout_custom_rule_tcp_state", ("ipv4", "10", "time-wait", "120"), "set", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "protocol", "tcp", "time-wait", "120"]),
    ("set_conntrack_timeout_custom_rule_udp_state", ("ipv4", "10", "replied", "30"), "set", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "protocol", "udp", "replied", "30"]),
    ("set_console_powersave", ("_",), "set", ["system", "console", "powersave"]),
    ("set_console_speed", ("ttyS0", "115200"), "set", ["system", "console", "device", "ttyS0", "speed", "115200"]),
    ("set_domain_name", ("_", "example.net"), "set", ["system", "domain-name", "example.net"]),
    ("set_flow_accounting_enable_egress", ("_",), "set", ["system", "flow-accounting", "enable-egress"]),
    ("set_flow_accounting_netflow_engine_id", ("_", "100"), "set", ["system", "flow-accounting", "netflow", "engine-id", "100"]),
    ("set_flow_accounting_netflow_max_flows", ("_", "50000"), "set", ["system", "flow-accounting", "netflow", "max-flows", "50000"]),
    ("set_flow_accounting_netflow_sampling_rate", ("_", "128"), "set", ["system", "flow-accounting", "netflow", "sampling-rate", "128"]),
    ("set_flow_accounting_netflow_server", ("192.0.2.40",), "set", ["system", "flow-accounting", "netflow", "server", "192.0.2.40"]),
    ("set_flow_accounting_netflow_server_port", ("192.0.2.40", "2055"), "set", ["system", "flow-accounting", "netflow", "server", "192.0.2.40", "port", "2055"]),
    ("set_flow_accounting_netflow_version", ("_", "9"), "set", ["system", "flow-accounting", "netflow", "version", "9"]),
    ("set_flow_accounting_vrf", ("_", "MGMT"), "set", ["system", "flow-accounting", "vrf", "MGMT"]),
    ("set_frr_bmp", ("_",), "set", ["system", "frr", "bmp"]),
    ("set_frr_descriptors", ("_", "4096"), "set", ["system", "frr", "descriptors", "4096"]),
    ("set_frr_irdp", ("_",), "set", ["system", "frr", "irdp"]),
    ("set_frr_snmp_daemon", ("_", "bgpd"), "set", ["system", "frr", "snmp", "bgpd"]),
    ("set_hostname", ("_", "gw.example.net"), "set", ["system", "host-name", "gw.example.net"]),
    ("set_ip_arp_table_size", ("_", "4096"), "set", ["system", "ip", "arp", "table-size", "4096"]),
    ("set_ip_disable_forwarding", ("_",), "set", ["system", "ip", "disable-forwarding"]),
    ("set_ip_import_table", ("100",), "set", ["system", "ip", "import-table", "100"]),
    ("set_ip_multipath_ignore_unreachable", ("_",), "set", ["system", "ip", "multipath", "ignore-unreachable-nexthops"]),
    ("set_ip_multipath_layer4_hashing", ("_",), "set", ["system", "ip", "multipath", "layer4-hashing"]),
    ("set_ip_nht_no_resolve_via_default", ("_",), "set", ["system", "ip", "nht", "no-resolve-via-default"]),
    ("set_ip_tcp_mss_base", ("_", "1024"), "set", ["system", "ip", "tcp", "mss", "base", "1024"]),
    ("set_ip_tcp_mss_floor", ("_", "536"), "set", ["system", "ip", "tcp", "mss", "floor", "536"]),
    ("set_ip_tcp_mss_probing", ("_", "force"), "set", ["system", "ip", "tcp", "mss", "probing", "force"]),
    ("set_ipv6_disable_forwarding", ("_",), "set", ["system", "ipv6", "disable-forwarding"]),
    ("set_ipv6_multipath_layer4_hashing", ("_",), "set", ["system", "ipv6", "multipath", "layer4-hashing"]),
    ("set_ipv6_neighbor_table_size", ("_", "8192"), "set", ["system", "ipv6", "neighbor", "table-size", "8192"]),
    ("set_ipv6_nht_no_resolve_via_default", ("_",), "set", ["system", "ipv6", "nht", "no-resolve-via-default"]),
    ("set_ipv6_strict_dad", ("_",), "set", ["system", "ipv6", "strict-dad"]),
    ("set_lcd_device", ("_", "ttyS1"), "set", ["system", "lcd", "device", "ttyS1"]),
    ("set_lcd_model", ("_", "cfa-533"), "set", ["system", "lcd", "model", "cfa-533"]),
    ("set_login_timeout", ("_", "600"), "set", ["system", "login", "timeout", "600"]),
    ("set_login_user", ("alice",), "set", ["system", "login", "user", "alice"]),
    ("set_logrotate_atop_max_size", ("_", "10"), "set", ["system", "logs", "logrotate", "atop", "max-size", "10"]),
    ("set_logrotate_atop_rotate", ("_", "5"), "set", ["system", "logs", "logrotate", "atop", "rotate", "5"]),
    ("set_logrotate_messages_max_size", ("_", "20"), "set", ["system", "logs", "logrotate", "messages", "max-size", "20"]),
    ("set_logrotate_messages_rotate", ("_", "7"), "set", ["system", "logs", "logrotate", "messages", "rotate", "7"]),
    ("set_max_login_session", ("_", "4"), "set", ["system", "login", "max-login-session", "4"]),
    ("set_option_ctrl_alt_delete", ("_", "reboot"), "set", ["system", "option", "ctrl-alt-delete", "reboot"]),
    ("set_option_disable_usb_autosuspend", ("_",), "set", ["system", "option", "disable-usb-autosuspend"]),
    ("set_option_http_client_source_address", ("_", "192.0.2.1"), "set", ["system", "option", "http-client", "source-address", "192.0.2.1"]),
    ("set_option_http_client_source_interface", ("_", "eth1"), "set", ["system", "option", "http-client", "source-interface", "eth1"]),
    ("set_option_kernel_amd_pstate_driver", ("_", "active"), "set", ["system", "option", "kernel", "amd-pstate-driver", "active"]),
    ("set_option_kernel_debug_wireguard", ("_",), "set", ["system", "option", "kernel", "debug", "wireguard"]),
    ("set_option_kernel_disable_mitigations", ("_",), "set", ["system", "option", "kernel", "disable-mitigations"]),
    ("set_option_kernel_disable_power_saving", ("_",), "set", ["system", "option", "kernel", "disable-power-saving"]),
    ("set_option_kernel_quiet", ("_",), "set", ["system", "option", "kernel", "quiet"]),
    ("set_option_keyboard_layout", ("_", "us"), "set", ["system", "option", "keyboard-layout", "us"]),
    ("set_option_reboot_on_panic", ("_",), "set", ["system", "option", "reboot-on-panic"]),
    ("set_option_root_partition_auto_resize", ("_",), "set", ["system", "option", "root-partition-auto-resize"]),
    ("set_option_ssh_client_source_address", ("_", "192.0.2.1"), "set", ["system", "option", "ssh-client", "source-address", "192.0.2.1"]),
    ("set_option_ssh_client_source_interface", ("_", "eth1"), "set", ["system", "option", "ssh-client", "source-interface", "eth1"]),
    ("set_option_startup_beep", ("_",), "set", ["system", "option", "startup-beep"]),
    ("set_option_time_format", ("_", "24-hour"), "set", ["system", "option", "time-format", "24-hour"]),
    ("set_post_login_banner", ("_", "Authorized use only"), "set", ["system", "login", "banner", "post-login", "Authorized use only"]),
    ("set_pre_login_banner", ("_", "Authorized use only"), "set", ["system", "login", "banner", "pre-login", "Authorized use only"]),
    ("set_proxy_password", ("_", "proxypass"), "set", ["system", "proxy", "password", "proxypass"]),
    ("set_proxy_port", ("_", "3128"), "set", ["system", "proxy", "port", "3128"]),
    ("set_proxy_url", ("_", "http://proxy.example.net"), "set", ["system", "proxy", "url", "http://proxy.example.net"]),
    ("set_proxy_username", ("_", "proxyuser"), "set", ["system", "proxy", "username", "proxyuser"]),
    ("set_radius_security_mode", ("_", "optional"), "set", ["system", "login", "radius", "security-mode", "optional"]),
    ("set_radius_server", ("192.0.2.20",), "set", ["system", "login", "radius", "server", "192.0.2.20"]),
    ("set_radius_server_disable", ("192.0.2.20",), "set", ["system", "login", "radius", "server", "192.0.2.20", "disable"]),
    ("set_radius_server_key", ("192.0.2.20", "secret"), "set", ["system", "login", "radius", "server", "192.0.2.20", "key", "secret"]),
    ("set_radius_server_port", ("192.0.2.20", "1812"), "set", ["system", "login", "radius", "server", "192.0.2.20", "port", "1812"]),
    ("set_radius_server_priority", ("192.0.2.20", "1"), "set", ["system", "login", "radius", "server", "192.0.2.20", "priority", "1"]),
    ("set_radius_server_timeout", ("192.0.2.20", "5"), "set", ["system", "login", "radius", "server", "192.0.2.20", "timeout", "5"]),
    ("set_radius_source_address", ("_", "192.0.2.1"), "set", ["system", "login", "radius", "source-address", "192.0.2.1"]),
    ("set_radius_vrf", ("_", "MGMT"), "set", ["system", "login", "radius", "vrf", "MGMT"]),
    ("set_sflow_agent_address", ("_", "10.0.0.1"), "set", ["system", "sflow", "agent-address", "10.0.0.1"]),
    ("set_sflow_agent_interface", ("_", "eth1"), "set", ["system", "sflow", "agent-interface", "eth1"]),
    ("set_sflow_drop_monitor_limit", ("_", "50"), "set", ["system", "sflow", "drop-monitor-limit", "50"]),
    ("set_sflow_interface", ("_", "eth2"), "set", ["system", "sflow", "interface", "eth2"]),
    ("set_sflow_polling", ("_", "30"), "set", ["system", "sflow", "polling", "30"]),
    ("set_sflow_sampling_rate", ("_", "512"), "set", ["system", "sflow", "sampling-rate", "512"]),
    ("set_sflow_server", ("192.0.2.8",), "set", ["system", "sflow", "server", "192.0.2.8"]),
    ("set_sflow_server_port", ("192.0.2.8", "6343"), "set", ["system", "sflow", "server", "192.0.2.8", "port", "6343"]),
    ("set_sflow_vrf", ("_", "MGMT"), "set", ["system", "sflow", "vrf", "MGMT"]),
    ("set_static_host", ("gw.example.net", "192.0.2.53"), "set", ["system", "static-host-mapping", "host-name", "gw.example.net", "inet", "192.0.2.53"]),
    ("set_sysctl_parameter", ("net.ipv4.tcp_syncookies", "1"), "set", ["system", "sysctl", "parameter", "net.ipv4.tcp_syncookies", "value", "1"]),
    ("set_syslog_console_facility", ("daemon", "warning"), "set", ["system", "syslog", "console", "facility", "daemon", "level", "warning"]),
    ("set_tacacs_security_mode", ("_", "optional"), "set", ["system", "login", "tacacs", "security-mode", "optional"]),
    ("set_tacacs_server", ("192.0.2.30",), "set", ["system", "login", "tacacs", "server", "192.0.2.30"]),
    ("set_tacacs_server_disable", ("192.0.2.30",), "set", ["system", "login", "tacacs", "server", "192.0.2.30", "disable"]),
    ("set_tacacs_server_key", ("192.0.2.30", "secret"), "set", ["system", "login", "tacacs", "server", "192.0.2.30", "key", "secret"]),
    ("set_tacacs_server_port", ("192.0.2.30", "49"), "set", ["system", "login", "tacacs", "server", "192.0.2.30", "port", "49"]),
    ("set_tacacs_source_address", ("_", "192.0.2.1"), "set", ["system", "login", "tacacs", "source-address", "192.0.2.1"]),
    ("set_tacacs_timeout", ("_", "5"), "set", ["system", "login", "tacacs", "timeout", "5"]),
    ("set_tacacs_vrf", ("_", "MGMT"), "set", ["system", "login", "tacacs", "vrf", "MGMT"]),
    ("set_task_crontab_spec", ("backup", "0 2 * * *"), "set", ["system", "task-scheduler", "task", "backup", "crontab-spec", "0 2 * * *"]),
    ("set_task_executable_arguments", ("backup", "--full"), "set", ["system", "task-scheduler", "task", "backup", "executable", "arguments", "--full"]),
    ("set_task_executable_path", ("backup", "/config/scripts/backup.sh"), "set", ["system", "task-scheduler", "task", "backup", "executable", "path", "/config/scripts/backup.sh"]),
    ("set_task_interval", ("backup", "5m"), "set", ["system", "task-scheduler", "task", "backup", "interval", "5m"]),
    ("set_task_scheduler_task", ("backup",), "set", ["system", "task-scheduler", "task", "backup"]),
    ("set_time_zone", ("_", "Europe/Amsterdam"), "set", ["system", "time-zone", "Europe/Amsterdam"]),
    ("set_update_check_auto_check", ("_",), "set", ["system", "update-check", "auto-check"]),
    ("set_update_check_url", ("_", "https://example.net/version.json"), "set", ["system", "update-check", "url", "https://example.net/version.json"]),
    ("set_user_encrypted_password", ("alice", SHA512), "set", ["system", "login", "user", "alice", "authentication", "encrypted-password", SHA512]),
    ("set_user_disable", ("alice",), "set", ["system", "login", "user", "alice", "disable"]),
    ("set_user_home_directory", ("alice", "/home/noc"), "set", ["system", "login", "user", "alice", "home-directory", "/home/noc"]),
    ("set_user_otp_key", ("alice", "ABCDEFGHIJKLMNOPQRSTUVWXYZ"), "set", ["system", "login", "user", "alice", "authentication", "otp", "key", "ABCDEFGHIJKLMNOPQRSTUVWXYZ"]),
    ("set_user_otp_rate_limit", ("alice", "5"), "set", ["system", "login", "user", "alice", "authentication", "otp", "rate-limit", "5"]),
    ("set_user_otp_rate_time", ("alice", "60"), "set", ["system", "login", "user", "alice", "authentication", "otp", "rate-time", "60"]),
    ("set_user_otp_window_size", ("alice", "4"), "set", ["system", "login", "user", "alice", "authentication", "otp", "window-size", "4"]),
    ("set_user_public_key_options", ("alice", "laptop", "no-pty"), "set", ["system", "login", "user", "alice", "authentication", "public-keys", "laptop", "options", "no-pty"]),
    ("set_user_full_name", ("alice", "Alice Example"), "set", ["system", "login", "user", "alice", "full-name", "Alice Example"]),
    ("set_user_plaintext_password", ("alice", "pw"), "set", ["system", "login", "user", "alice", "authentication", "plaintext-password", "pw"]),
    ("set_user_public_key", ("alice", "laptop", "AAAAC3NzaC1l"), "set", ["system", "login", "user", "alice", "authentication", "public-keys", "laptop", "key", "AAAAC3NzaC1l"]),
    ("set_user_public_key_type", ("alice", "laptop", "ssh-ed25519"), "set", ["system", "login", "user", "alice", "authentication", "public-keys", "laptop", "type", "ssh-ed25519"]),
]

V14_CASES = [
    ("delete_conntrack_timeout_icmp", ("_",), "delete", ["system", "conntrack", "timeout", "icmp"]),
    ("delete_conntrack_timeout_other", ("_",), "delete", ["system", "conntrack", "timeout", "other"]),
    ("delete_conntrack_timeout_tcp", ("_", "established"), "delete", ["system", "conntrack", "timeout", "tcp", "established"]),
    ("delete_conntrack_timeout_udp", ("_", "stream"), "delete", ["system", "conntrack", "timeout", "udp", "stream"]),
    ("delete_flow_accounting_interface", ("_", "eth1"), "delete", ["system", "flow-accounting", "interface", "eth1"]),
    ("delete_flow_accounting_buffer_size", ("_",), "delete", ["system", "flow-accounting", "buffer-size"]),
    ("delete_flow_accounting_disable_imt", ("_",), "delete", ["system", "flow-accounting", "disable-imt"]),
    ("delete_flow_accounting_packet_length", ("_",), "delete", ["system", "flow-accounting", "packet-length"]),
    ("delete_flow_accounting_syslog_facility", ("_",), "delete", ["system", "flow-accounting", "syslog-facility"]),
    ("delete_flow_accounting_netflow_timeout", ("_", "tcp-fin"), "delete", ["system", "flow-accounting", "netflow", "timeout", "tcp-fin"]),
    ("delete_flow_accounting_sflow_source_address", ("_",), "delete", ["system", "flow-accounting", "sflow", "source-address"]),
    ("delete_flow_accounting_netflow_source_address", ("_",), "delete", ["system", "flow-accounting", "netflow", "source-address"]),
    ("delete_flow_accounting_sflow_agent_address", ("_",), "delete", ["system", "flow-accounting", "sflow", "agent-address"]),
    ("delete_flow_accounting_sflow_sampling_rate", ("_",), "delete", ["system", "flow-accounting", "sflow", "sampling-rate"]),
    ("delete_flow_accounting_sflow_server", ("192.0.2.20",), "delete", ["system", "flow-accounting", "sflow", "server", "192.0.2.20"]),
    ("delete_flow_accounting_sflow_server_port", ("192.0.2.20",), "delete", ["system", "flow-accounting", "sflow", "server", "192.0.2.20", "port"]),
    ("delete_flow_accounting_sflow", ("_",), "delete", ["system", "flow-accounting", "sflow"]),
    ("delete_performance_profile", ("_", "throughput"), "delete", ["system", "option", "performance", "throughput"]),
    ("delete_syslog_file", ("router.log",), "delete", ["system", "syslog", "file", "router.log"]),
    ("delete_syslog_file_facility", ("router.log", "all"), "delete", ["system", "syslog", "file", "router.log", "facility", "all"]),
    ("delete_syslog_local", ("_",), "delete", ["system", "syslog", "global"]),
    ("delete_syslog_local_facility", ("all",), "delete", ["system", "syslog", "global", "facility", "all"]),
    ("delete_syslog_marker_interval", ("_",), "delete", ["system", "syslog", "global", "marker", "interval"]),
    ("delete_syslog_preserve_fqdn", ("_",), "delete", ["system", "syslog", "global", "preserve-fqdn"]),
    ("delete_syslog_remote", ("192.0.2.10",), "delete", ["system", "syslog", "host", "192.0.2.10"]),
    ("delete_syslog_remote_facility", ("192.0.2.10", "all"), "delete", ["system", "syslog", "host", "192.0.2.10", "facility", "all"]),
    ("delete_syslog_remote_format_include_timezone", ("192.0.2.10",), "delete", ["system", "syslog", "host", "192.0.2.10", "format", "include-timezone"]),
    ("delete_syslog_remote_format_octet_counted", ("192.0.2.10",), "delete", ["system", "syslog", "host", "192.0.2.10", "format", "octet-counted"]),
    ("delete_syslog_remote_port", ("192.0.2.10",), "delete", ["system", "syslog", "host", "192.0.2.10", "port"]),
    ("delete_syslog_remote_protocol", ("192.0.2.10",), "delete", ["system", "syslog", "host", "192.0.2.10", "protocol"]),
    ("delete_syslog_remote_source_address", ("192.0.2.10",), "delete", ["system", "syslog", "host", "192.0.2.10", "source-address"]),
    ("delete_syslog_vrf", ("_",), "delete", ["system", "syslog", "vrf"]),
    ("delete_syslog_file_archive_file", ("router.log",), "delete", ["system", "syslog", "file", "router.log", "archive", "file"]),
    ("delete_syslog_file_archive_size", ("router.log",), "delete", ["system", "syslog", "file", "router.log", "archive", "size"]),
    ("delete_syslog_user", ("alice",), "delete", ["system", "syslog", "user", "alice"]),
    ("delete_syslog_user_facility", ("alice", "auth"), "delete", ["system", "syslog", "user", "alice", "facility", "auth"]),
    ("set_conntrack_timeout_icmp", ("_", "30"), "set", ["system", "conntrack", "timeout", "icmp", "30"]),
    ("set_conntrack_timeout_other", ("_", "600"), "set", ["system", "conntrack", "timeout", "other", "600"]),
    ("set_conntrack_timeout_tcp", ("_", "established", "7440"), "set", ["system", "conntrack", "timeout", "tcp", "established", "7440"]),
    ("set_conntrack_timeout_udp", ("_", "stream", "180"), "set", ["system", "conntrack", "timeout", "udp", "stream", "180"]),
    ("set_flow_accounting_interface", ("_", "eth1"), "set", ["system", "flow-accounting", "interface", "eth1"]),
    ("set_flow_accounting_buffer_size", ("_", "20"), "set", ["system", "flow-accounting", "buffer-size", "20"]),
    ("set_flow_accounting_disable_imt", ("_",), "set", ["system", "flow-accounting", "disable-imt"]),
    ("set_flow_accounting_packet_length", ("_", "256"), "set", ["system", "flow-accounting", "packet-length", "256"]),
    ("set_flow_accounting_syslog_facility", ("_", "local3"), "set", ["system", "flow-accounting", "syslog-facility", "local3"]),
    ("set_flow_accounting_netflow_timeout", ("_", "tcp-fin", "301"), "set", ["system", "flow-accounting", "netflow", "timeout", "tcp-fin", "301"]),
    ("set_flow_accounting_sflow_source_address", ("_", "192.0.2.1"), "set", ["system", "flow-accounting", "sflow", "source-address", "192.0.2.1"]),
    ("set_flow_accounting_netflow_source_address", ("_", "192.0.2.1"), "set", ["system", "flow-accounting", "netflow", "source-address", "192.0.2.1"]),
    ("set_flow_accounting_sflow_agent_address", ("_", "192.0.2.1"), "set", ["system", "flow-accounting", "sflow", "agent-address", "192.0.2.1"]),
    ("set_flow_accounting_sflow_sampling_rate", ("_", "512"), "set", ["system", "flow-accounting", "sflow", "sampling-rate", "512"]),
    ("set_flow_accounting_sflow_server", ("192.0.2.20",), "set", ["system", "flow-accounting", "sflow", "server", "192.0.2.20"]),
    ("set_flow_accounting_sflow_server_port", ("192.0.2.20", "6343"), "set", ["system", "flow-accounting", "sflow", "server", "192.0.2.20", "port", "6343"]),
    ("set_performance", ("_", "throughput"), "set", ["system", "option", "performance", "throughput"]),
    ("set_syslog_file_facility", ("router.log", "all", "notice"), "set", ["system", "syslog", "file", "router.log", "facility", "all", "level", "notice"]),
    ("set_syslog_local_facility", ("all", "info"), "set", ["system", "syslog", "global", "facility", "all", "level", "info"]),
    ("set_syslog_marker_interval", ("_", "60"), "set", ["system", "syslog", "global", "marker", "interval", "60"]),
    ("set_syslog_preserve_fqdn", ("_",), "set", ["system", "syslog", "global", "preserve-fqdn"]),
    ("set_syslog_remote_facility", ("192.0.2.10", "auth", "err"), "set", ["system", "syslog", "host", "192.0.2.10", "facility", "auth", "level", "err"]),
    ("set_syslog_remote_format_include_timezone", ("192.0.2.10",), "set", ["system", "syslog", "host", "192.0.2.10", "format", "include-timezone"]),
    ("set_syslog_remote_format_octet_counted", ("192.0.2.10",), "set", ["system", "syslog", "host", "192.0.2.10", "format", "octet-counted"]),
    ("set_syslog_remote_port", ("192.0.2.10", "514"), "set", ["system", "syslog", "host", "192.0.2.10", "port", "514"]),
    ("set_syslog_remote_protocol", ("192.0.2.10", "tcp"), "set", ["system", "syslog", "host", "192.0.2.10", "protocol", "tcp"]),
    ("set_syslog_remote_source_address", ("192.0.2.10", "192.0.2.1"), "set", ["system", "syslog", "host", "192.0.2.10", "source-address", "192.0.2.1"]),
    ("set_syslog_vrf", ("_", "MGMT"), "set", ["system", "syslog", "vrf", "MGMT"]),
    ("set_syslog_file_archive_file", ("router.log", "10"), "set", ["system", "syslog", "file", "router.log", "archive", "file", "10"]),
    ("set_syslog_file_archive_size", ("router.log", "10"), "set", ["system", "syslog", "file", "router.log", "archive", "size", "10"]),
    ("set_syslog_user_facility", ("alice", "auth", "alert"), "set", ["system", "syslog", "user", "alice", "facility", "auth", "level", "alert"]),
]

V15_CASES = [
    ("delete_flow_accounting_interface", ("_", "eth1"), "delete", ["system", "flow-accounting", "netflow", "interface", "eth1"]),
    ("delete_flow_accounting_netflow_active_timeout", ("_",), "delete", ["system", "flow-accounting", "netflow", "active-timeout"]),
    ("delete_flow_accounting_netflow_inactive_timeout", ("_",), "delete", ["system", "flow-accounting", "netflow", "inactive-timeout"]),
    ("delete_flow_accounting_netflow_server_source_address", ("192.0.2.40",), "delete", ["system", "flow-accounting", "netflow", "server", "192.0.2.40", "source-address"]),
    ("delete_flow_accounting_netflow_server_source_interface", ("192.0.2.40",), "delete", ["system", "flow-accounting", "netflow", "server", "192.0.2.40", "source-interface"]),
    ("delete_frr_profile", ("_",), "delete", ["system", "frr", "profile"]),
    ("delete_operator_group", ("noc",), "delete", ["system", "login", "operator-group", "noc"]),
    ("delete_operator_group_allow", ("noc", "show *"), "delete", ["system", "login", "operator-group", "noc", "command-policy", "allow", "show *"]),
    ("delete_option_kernel_cpu_disable_nmi_watchdog", ("_",), "delete", ["system", "option", "kernel", "cpu", "disable-nmi-watchdog"]),
    ("delete_option_kernel_cpu_isolate", ("_",), "delete", ["system", "option", "kernel", "cpu", "isolate-cpus"]),
    ("delete_option_kernel_cpu_nohz_full", ("_",), "delete", ["system", "option", "kernel", "cpu", "nohz-full"]),
    ("delete_option_kernel_cpu_rcu_no_cbs", ("_",), "delete", ["system", "option", "kernel", "cpu", "rcu-no-cbs"]),
    ("delete_option_kernel_disable_hpet", ("_",), "delete", ["system", "option", "kernel", "disable-hpet"]),
    ("delete_option_kernel_disable_mce", ("_",), "delete", ["system", "option", "kernel", "disable-mce"]),
    ("delete_option_kernel_disable_softlockup", ("_",), "delete", ["system", "option", "kernel", "disable-softlockup"]),
    ("delete_option_kernel_memory_default_hugepage_size", ("_",), "delete", ["system", "option", "kernel", "memory", "default-hugepage-size"]),
    ("delete_option_kernel_memory_disable_numa_balancing", ("_",), "delete", ["system", "option", "kernel", "memory", "disable-numa-balancing"]),
    ("delete_option_kernel_memory_hugepage_size", ("1G",), "delete", ["system", "option", "kernel", "memory", "hugepage-size", "1G"]),
    ("delete_option_reboot_on_upgrade_failure", ("_",), "delete", ["system", "option", "reboot-on-upgrade-failure"]),
    ("delete_option_resource_limits_max_map_count", ("_",), "delete", ["system", "option", "resource-limits", "max-map-count"]),
    ("delete_option_resource_limits_shmmax", ("_",), "delete", ["system", "option", "resource-limits", "shmmax"]),
    ("delete_performance_profile", ("_", "network-throughput"), "delete", ["system", "option", "performance", "network-throughput"]),
    ("delete_sflow_enable_egress", ("_",), "delete", ["system", "sflow", "enable-egress"]),
    ("delete_sflow_vpp", ("_",), "delete", ["system", "sflow", "vpp"]),
    ("delete_syslog_local", ("_",), "delete", ["system", "syslog", "local"]),
    ("delete_syslog_local_facility", ("all",), "delete", ["system", "syslog", "local", "facility", "all"]),
    ("delete_syslog_marker_disable", ("_",), "delete", ["system", "syslog", "marker", "disable"]),
    ("delete_syslog_marker_interval", ("_",), "delete", ["system", "syslog", "marker", "interval"]),
    ("delete_syslog_preserve_fqdn", ("_",), "delete", ["system", "syslog", "preserve-fqdn"]),
    ("delete_syslog_remote", ("192.0.2.10",), "delete", ["system", "syslog", "remote", "192.0.2.10"]),
    ("delete_syslog_remote_facility", ("192.0.2.10", "all"), "delete", ["system", "syslog", "remote", "192.0.2.10", "facility", "all"]),
    ("delete_syslog_remote_format_include_timezone", ("192.0.2.10",), "delete", ["system", "syslog", "remote", "192.0.2.10", "format", "include-timezone"]),
    ("delete_syslog_remote_format_octet_counted", ("192.0.2.10",), "delete", ["system", "syslog", "remote", "192.0.2.10", "format", "octet-counted"]),
    ("delete_syslog_remote_port", ("192.0.2.10",), "delete", ["system", "syslog", "remote", "192.0.2.10", "port"]),
    ("delete_syslog_remote_protocol", ("192.0.2.10",), "delete", ["system", "syslog", "remote", "192.0.2.10", "protocol"]),
    ("delete_syslog_remote_source_address", ("192.0.2.10",), "delete", ["system", "syslog", "remote", "192.0.2.10", "source-address"]),
    ("delete_syslog_remote_vrf", ("192.0.2.10",), "delete", ["system", "syslog", "remote", "192.0.2.10", "vrf"]),
    ("delete_syslog_remote_tls", ("192.0.2.10",), "delete", ["system", "syslog", "remote", "192.0.2.10", "tls"]),
    ("delete_syslog_remote_tls_auth_mode", ("192.0.2.10",), "delete", ["system", "syslog", "remote", "192.0.2.10", "tls", "auth-mode"]),
    ("delete_syslog_remote_tls_ca_certificate", ("192.0.2.10",), "delete", ["system", "syslog", "remote", "192.0.2.10", "tls", "ca-certificate"]),
    ("delete_syslog_remote_tls_certificate", ("192.0.2.10",), "delete", ["system", "syslog", "remote", "192.0.2.10", "tls", "certificate"]),
    ("delete_syslog_remote_tls_permitted_peer", ("192.0.2.10", "logs.example.com"), "delete", ["system", "syslog", "remote", "192.0.2.10", "tls", "permitted-peer", "logs.example.com"]),
    ("delete_user_operator", ("alice",), "delete", ["system", "login", "user", "alice", "operator"]),
    ("delete_user_operator_group", ("alice", "noc"), "delete", ["system", "login", "user", "alice", "operator", "group", "noc"]),
    ("delete_user_principal", ("alice", "ann"), "delete", ["system", "login", "user", "alice", "authentication", "principal", "ann"]),
    ("delete_watchdog_module", ("_",), "delete", ["system", "watchdog", "module"]),
    ("delete_watchdog_reboot_timeout", ("_",), "delete", ["system", "watchdog", "reboot-timeout"]),
    ("delete_watchdog_shutdown_timeout", ("_",), "delete", ["system", "watchdog", "shutdown-timeout"]),
    ("delete_watchdog_timeout", ("_",), "delete", ["system", "watchdog", "timeout"]),
    ("delete_wireless_country_code", ("_",), "delete", ["system", "wireless", "country-code"]),
    ("set_flow_accounting_interface", ("_", "eth1"), "set", ["system", "flow-accounting", "netflow", "interface", "eth1"]),
    ("set_flow_accounting_netflow_active_timeout", ("_", "120"), "set", ["system", "flow-accounting", "netflow", "active-timeout", "120"]),
    ("set_flow_accounting_netflow_inactive_timeout", ("_", "15"), "set", ["system", "flow-accounting", "netflow", "inactive-timeout", "15"]),
    ("set_flow_accounting_netflow_server_source_address", ("192.0.2.40", "192.0.2.1"), "set", ["system", "flow-accounting", "netflow", "server", "192.0.2.40", "source-address", "192.0.2.1"]),
    ("set_flow_accounting_netflow_server_source_interface", ("192.0.2.40", "eth0"), "set", ["system", "flow-accounting", "netflow", "server", "192.0.2.40", "source-interface", "eth0"]),
    ("set_frr_profile", ("_", "datacenter"), "set", ["system", "frr", "profile", "datacenter"]),
    ("set_operator_group_allow", ("noc", "show *"), "set", ["system", "login", "operator-group", "noc", "command-policy", "allow", "show *"]),
    ("set_option_kernel_cpu_disable_nmi_watchdog", ("_",), "set", ["system", "option", "kernel", "cpu", "disable-nmi-watchdog"]),
    ("set_option_kernel_cpu_isolate", ("_", "2-3"), "set", ["system", "option", "kernel", "cpu", "isolate-cpus", "2-3"]),
    ("set_option_kernel_cpu_nohz_full", ("_", "2-3"), "set", ["system", "option", "kernel", "cpu", "nohz-full", "2-3"]),
    ("set_option_kernel_cpu_rcu_no_cbs", ("_", "2-3"), "set", ["system", "option", "kernel", "cpu", "rcu-no-cbs", "2-3"]),
    ("set_option_kernel_disable_hpet", ("_",), "set", ["system", "option", "kernel", "disable-hpet"]),
    ("set_option_kernel_disable_mce", ("_",), "set", ["system", "option", "kernel", "disable-mce"]),
    ("set_option_kernel_disable_softlockup", ("_",), "set", ["system", "option", "kernel", "disable-softlockup"]),
    ("set_option_kernel_memory_default_hugepage_size", ("_", "2M"), "set", ["system", "option", "kernel", "memory", "default-hugepage-size", "2M"]),
    ("set_option_kernel_memory_disable_numa_balancing", ("_",), "set", ["system", "option", "kernel", "memory", "disable-numa-balancing"]),
    ("set_option_kernel_memory_hugepage_count", ("1G", "4"), "set", ["system", "option", "kernel", "memory", "hugepage-size", "1G", "hugepage-count", "4"]),
    ("set_option_kernel_memory_hugepage_size", ("1G",), "set", ["system", "option", "kernel", "memory", "hugepage-size", "1G"]),
    ("set_option_reboot_on_upgrade_failure", ("_", "10"), "set", ["system", "option", "reboot-on-upgrade-failure", "10"]),
    ("set_option_resource_limits_max_map_count", ("_", "262144"), "set", ["system", "option", "resource-limits", "max-map-count", "262144"]),
    ("set_option_resource_limits_shmmax", ("_", "8589934592"), "set", ["system", "option", "resource-limits", "shmmax", "8589934592"]),
    ("set_performance", ("_", "network-throughput"), "set", ["system", "option", "performance", "network-throughput"]),
    ("set_sflow_enable_egress", ("_",), "set", ["system", "sflow", "enable-egress"]),
    ("set_sflow_vpp", ("_",), "set", ["system", "sflow", "vpp"]),
    ("set_syslog_local_facility", ("all", "info"), "set", ["system", "syslog", "local", "facility", "all", "level", "info"]),
    ("set_syslog_marker_disable", ("_",), "set", ["system", "syslog", "marker", "disable"]),
    ("set_syslog_marker_interval", ("_", "60"), "set", ["system", "syslog", "marker", "interval", "60"]),
    ("set_syslog_preserve_fqdn", ("_",), "set", ["system", "syslog", "preserve-fqdn"]),
    ("set_syslog_remote_facility", ("192.0.2.10", "auth", "err"), "set", ["system", "syslog", "remote", "192.0.2.10", "facility", "auth", "level", "err"]),
    ("set_syslog_remote_format_include_timezone", ("192.0.2.10",), "set", ["system", "syslog", "remote", "192.0.2.10", "format", "include-timezone"]),
    ("set_syslog_remote_format_octet_counted", ("192.0.2.10",), "set", ["system", "syslog", "remote", "192.0.2.10", "format", "octet-counted"]),
    ("set_syslog_remote_port", ("192.0.2.10", "514"), "set", ["system", "syslog", "remote", "192.0.2.10", "port", "514"]),
    ("set_syslog_remote_protocol", ("192.0.2.10", "tcp"), "set", ["system", "syslog", "remote", "192.0.2.10", "protocol", "tcp"]),
    ("set_syslog_remote_source_address", ("192.0.2.10", "192.0.2.1"), "set", ["system", "syslog", "remote", "192.0.2.10", "source-address", "192.0.2.1"]),
    ("set_syslog_remote_vrf", ("192.0.2.10", "MGMT"), "set", ["system", "syslog", "remote", "192.0.2.10", "vrf", "MGMT"]),
    ("set_syslog_remote_tls", ("192.0.2.10",), "set", ["system", "syslog", "remote", "192.0.2.10", "tls"]),
    ("set_syslog_remote_tls_auth_mode", ("192.0.2.10", "name"), "set", ["system", "syslog", "remote", "192.0.2.10", "tls", "auth-mode", "name"]),
    ("set_syslog_remote_tls_ca_certificate", ("192.0.2.10", "LOG-CA"), "set", ["system", "syslog", "remote", "192.0.2.10", "tls", "ca-certificate", "LOG-CA"]),
    ("set_syslog_remote_tls_certificate", ("192.0.2.10", "router"), "set", ["system", "syslog", "remote", "192.0.2.10", "tls", "certificate", "router"]),
    ("set_syslog_remote_tls_permitted_peer", ("192.0.2.10", "logs.example.com"), "set", ["system", "syslog", "remote", "192.0.2.10", "tls", "permitted-peer", "logs.example.com"]),
    ("set_user_operator_group", ("alice", "noc"), "set", ["system", "login", "user", "alice", "operator", "group", "noc"]),
    ("set_user_principal", ("alice", "ann"), "set", ["system", "login", "user", "alice", "authentication", "principal", "ann"]),
    ("set_watchdog_module", ("_", "softdog"), "set", ["system", "watchdog", "module", "softdog"]),
    ("set_watchdog_reboot_timeout", ("_", "120"), "set", ["system", "watchdog", "reboot-timeout", "120"]),
    ("set_watchdog_shutdown_timeout", ("_", "300"), "set", ["system", "watchdog", "shutdown-timeout", "300"]),
    ("set_watchdog_timeout", ("_", "30"), "set", ["system", "watchdog", "timeout", "30"]),
    ("set_wireless_country_code", ("_", "nl"), "set", ["system", "wireless", "country-code", "nl"]),
]


V14_ONLY = sorted({case[0] for case in V14_CASES} - {case[0] for case in V15_CASES})
V15_ONLY = sorted({case[0] for case in V15_CASES} - {case[0] for case in V14_CASES})
ARGS = {case[0]: case[1] for case in V14_CASES + V15_CASES}


def _run(version, method, args):
    builder = SystemBatchBuilder(version=version)
    assert getattr(builder, method)(*args) is builder
    return [(item["op"], item["path"]) for item in builder.get_operations()]


@pytest.mark.parametrize("version", V14_VERSIONS + V15_VERSIONS)
@pytest.mark.parametrize("method, args, op, path", COMMON_CASES)
def test_common_paths(version, method, args, op, path):
    assert _run(version, method, args) == [(op, path)]


@pytest.mark.parametrize("version", V14_VERSIONS)
@pytest.mark.parametrize("method, args, op, path", V14_CASES)
def test_v14_paths(version, method, args, op, path):
    assert _run(version, method, args) == [(op, path)]


@pytest.mark.parametrize("version", V15_VERSIONS)
@pytest.mark.parametrize("method, args, op, path", V15_CASES)
def test_v15_paths(version, method, args, op, path):
    assert _run(version, method, args) == [(op, path)]


@pytest.mark.parametrize("version", V15_VERSIONS)
@pytest.mark.parametrize("method", V14_ONLY)
def test_v14_only_ops_raise_on_1_5(version, method):
    with pytest.raises(ValueError, match="is not supported on this device"):
        _run(version, method, ARGS[method])


@pytest.mark.parametrize("version", V14_VERSIONS)
@pytest.mark.parametrize("method", V15_ONLY)
def test_v15_only_ops_raise_on_1_4(version, method):
    with pytest.raises(ValueError, match="is not supported on this device"):
        _run(version, method, ARGS[method])


def test_the_version_only_lists_are_not_empty():
    assert "set_syslog_file_facility" in V14_ONLY
    assert "set_conntrack_timeout_tcp" in V14_ONLY
    assert "set_flow_accounting_netflow_source_address" in V14_ONLY
    assert "set_watchdog_timeout" in V15_ONLY
    assert "set_frr_profile" in V15_ONLY
    assert "set_syslog_marker_disable" in V15_ONLY
    assert "delete_syslog_file_facility" in V14_ONLY
    assert "delete_syslog_user_facility" in V14_ONLY
    assert "set_flow_accounting_sflow_server_port" in V14_ONLY


def test_a_leaf_in_both_version_lists_has_a_different_path_per_version():
    v14 = {case[0]: case[3] for case in V14_CASES}
    v15 = {case[0]: case[3] for case in V15_CASES}
    moved = sorted(set(v14) & set(v15))
    assert "set_syslog_local_facility" in moved
    assert "set_flow_accounting_interface" in moved
    assert "delete_syslog_remote_facility" in moved
    assert "set_performance" in moved
    assert "delete_performance_profile" in moved
    for method in moved:
        assert v14[method] != v15[method], method


def test_every_builder_op_has_a_golden_row():
    ops = {
        name
        for name, _ in inspect.getmembers(SystemBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_", "add_")) and name not in internal_builder_methods(SystemBatchBuilder)
    }
    assert ops == {case[0] for case in COMMON_CASES + V14_CASES + V15_CASES}


def test_a_row_is_in_the_common_list_or_in_a_version_list_never_both():
    common = {case[0] for case in COMMON_CASES}
    assert not common & {case[0] for case in V14_CASES + V15_CASES}


def test_every_path_starts_at_system():
    for case in COMMON_CASES + V14_CASES + V15_CASES:
        assert case[3][0] == "system", case[0]


# Sets whose value the lab takes from a fixed ``allowed:`` list (or a fixed child node).
BAD_VALUES = [
    ("set_time_zone", ("_", "Mars/Olympus_Mons")),
    ("add_conntrack_module", ("_", "gre")),
    ("set_conntrack_tcp_loose", ("_", "on")),
    ("set_conntrack_log_event", ("_", "drop", "tcp")),
    ("set_conntrack_log_event", ("_", "new", "sctp")),
    ("set_conntrack_log_level", ("_", "warning")),
    ("set_conntrack_ignore_rule", ("ip", "10")),
    ("delete_conntrack_ignore_rule", ("ip", "10")),
    ("set_conntrack_ignore_rule_protocol", ("inet", "10", "tcp")),
    ("delete_conntrack_ignore_rule_description", ("ip", "10")),
    ("set_conntrack_timeout_custom_rule", ("ip", "10")),
    ("delete_conntrack_timeout_custom_rule", ("ip", "10")),
    ("set_conntrack_timeout_custom_rule_tcp_state", ("ipv4", "10", "open", "60")),
    ("set_conntrack_timeout_custom_rule_udp_state", ("ipv4", "10", "stream", "60")),
    ("delete_conntrack_timeout_custom_rule_udp_state", ("ip", "10", "replied")),
    ("set_frr_snmp_daemon", ("_", "staticd")),
    ("set_ip_tcp_mss_probing", ("_", "always")),
    ("set_ip_arp_table_size", ("_", "1000")),
    ("set_ipv6_neighbor_table_size", ("_", "65536")),
    ("set_radius_security_mode", ("_", "strict")),
    ("set_tacacs_security_mode", ("_", "strict")),
    ("set_user_public_key_type", ("alice", "laptop", "ssh-ed448")),
    ("set_console_speed", ("ttyS0", "4000")),
    ("set_lcd_model", ("_", "cfa-999")),
    ("set_option_keyboard_layout", ("_", "be")),
    ("set_option_time_format", ("_", "36-hour")),
    ("set_option_ctrl_alt_delete", ("_", "halt")),
    ("set_option_kernel_amd_pstate_driver", ("_", "auto")),
    ("set_flow_accounting_netflow_version", ("_", "7")),
    ("set_syslog_local_facility", ("security", "info")),
    ("set_syslog_local_facility", ("kern", "verbose")),
    ("set_syslog_remote_facility", ("192.0.2.10", "protocols", "info")),
    ("set_syslog_console_facility", ("kern", "trace")),
    ("set_syslog_remote_protocol", ("192.0.2.10", "tls")),
    ("delete_conntrack_timeout_custom_rule_protocol", ("ipv4", "10", "icmp")),
    ("delete_conntrack_timeout_custom_rule_protocol", ("ip", "10", "tcp")),
    ("set_performance", ("_", "turbo")),
    ("delete_performance_profile", ("_", "turbo")),
]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("method, args", BAD_VALUES)
def test_a_value_outside_the_lab_list_is_rejected(version, method, args):
    builder = SystemBatchBuilder(version=version)
    with pytest.raises(ValueError, match=" must be one of(: | the [0-9]+ allowed values$)"):
        getattr(builder, method)(*args)
    assert builder.is_empty()


# 1.5-only sets with a lab list: the 1.4 gate fires first, the list on 1.5.
V15_BAD_VALUES = [
    ("set_frr_profile", ("_", "traditional-with-members"), "FRR profile must be one of: "),
    ("set_syslog_remote_tls_auth_mode", ("192.0.2.10", "x509"), "syslog remote TLS auth mode must be one of: "),
    ("set_wireless_country_code", ("_", "xx"), "wireless country code must be one of: "),
    ("set_option_kernel_memory_default_hugepage_size", ("_", "4K"), "hugepage size must be one of: "),
    ("set_option_kernel_memory_hugepage_size", ("4K",), "hugepage size must be one of: "),
    ("set_option_kernel_memory_hugepage_count", ("4K", "2"), "hugepage size must be one of: "),
]


@pytest.mark.parametrize("method, args, message", V15_BAD_VALUES)
def test_a_1_5_value_outside_the_lab_list_is_rejected(method, args, message):
    builder = SystemBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match=f"^{message}") as refusal:
        getattr(builder, method)(*args)
    assert args[-2 if method.endswith("_count") else -1] not in str(refusal.value).split(": ", 1)[1].split(", ")
    assert builder.is_empty()
    with pytest.raises(ValueError, match="is not supported on this device"):
        getattr(SystemBatchBuilder(version="1.4"), method)(*args)


# Sets of the syslog leaves with a shape check: (version, method, args, refusal).
SYSLOG_BAD_SHAPES = [
    ("1.4", "set_syslog_remote_source_address", ("192.0.2.10", "192.0.2.1/24"), "must be an IPv4 or IPv6 address"),
    ("1.5", "set_syslog_remote_source_address", ("192.0.2.10", "eth0"), "must be an IPv4 or IPv6 address"),
    ("1.4", "set_syslog_vrf", ("_", "eth-logs"), "syslog vrf must be a VRF name"),
    ("1.5", "set_syslog_remote_vrf", ("192.0.2.10", "a.b"), "syslog remote vrf must be a VRF name"),
    ("1.5", "set_syslog_remote_tls_ca_certificate", ("192.0.2.10", "LOG CA"), "CA certificate must not be empty"),
    ("1.5", "set_syslog_remote_tls_certificate", ("192.0.2.10", "a'b"), "certificate must not contain a quote"),
    ("1.5", "set_syslog_remote_tls_permitted_peer", ("192.0.2.10", 'a"b'), "permitted peer must not contain a quote"),
]


@pytest.mark.parametrize("version, method, args, message", SYSLOG_BAD_SHAPES)
def test_a_syslog_value_the_lab_refuses_is_rejected(version, method, args, message):
    builder = SystemBatchBuilder(version=version)
    with pytest.raises(ValueError, match=message):
        getattr(builder, method)(*args)
    assert builder.is_empty()


def test_a_permitted_peer_keeps_its_spaces_and_commas():
    peer = "SHA1:AA:BB, logs one"
    path = ["system", "syslog", "remote", "192.0.2.10", "tls", "permitted-peer", peer]
    assert _run("1.5", "set_syslog_remote_tls_permitted_peer", ("192.0.2.10", peer)) == [("set", path)]
    assert _run("1.5", "delete_syslog_remote_tls_permitted_peer", ("192.0.2.10", peer)) == [("delete", path)]


@pytest.mark.parametrize(
    "method, args, message",
    [
        ("set_flow_accounting_syslog_facility", ("_", "local8"), "^flow-accounting syslog facility must be one of"),
        ("set_flow_accounting_netflow_timeout", ("_", "tcp", "60"), "^NetFlow timeout must be one of: "),
    ],
)
def test_a_1_4_flow_value_outside_the_lab_list_is_rejected(method, args, message):
    builder = SystemBatchBuilder(version="1.4")
    with pytest.raises(ValueError, match=message):
        getattr(builder, method)(*args)
    assert builder.is_empty()


# Every flow-accounting and sFlow address leaf or server tag: (versions, method, args with {} for the address, family).
FLOW_ADDRESSES = [
    (("1.4", "1.5"), "set_flow_accounting_netflow_server", ("{}",), "ip"),
    (("1.4", "1.5"), "set_flow_accounting_netflow_server_port", ("{}", "2055"), "ip"),
    (("1.4",), "set_flow_accounting_netflow_source_address", ("_", "{}"), "ip"),
    (("1.5",), "set_flow_accounting_netflow_server_source_address", ("{}", "192.0.2.1"), "ip"),
    (("1.5",), "set_flow_accounting_netflow_server_source_address", ("192.0.2.40", "{}"), "ip"),
    (("1.5",), "set_flow_accounting_netflow_server_source_interface", ("{}", "eth0"), "ip"),
    (("1.4",), "set_flow_accounting_sflow_agent_address", ("_", "{}"), "ipv4"),
    (("1.4",), "set_flow_accounting_sflow_source_address", ("_", "{}"), "ip"),
    (("1.4",), "set_flow_accounting_sflow_server", ("{}",), "ip"),
    (("1.4",), "set_flow_accounting_sflow_server_port", ("{}", "6343"), "ip"),
    (("1.4", "1.5"), "set_sflow_agent_address", ("_", "{}"), "ip"),
    (("1.4", "1.5"), "set_sflow_server", ("{}",), "ip"),
    (("1.4", "1.5"), "set_sflow_server_port", ("{}", "6343"), "ip"),
]


@pytest.mark.parametrize(
    "version, method, args, family",
    [(version, method, args, family) for versions, method, args, family in FLOW_ADDRESSES for version in versions],
)
def test_a_flow_address_is_checked(version, method, args, family):
    """The lab refuses ``auto`` too, although its completion lists it for an agent address."""
    good, bad = ["192.0.2.9"], ["auto", "eth0", "192.0.2.9/24", "", "fe80::1%eth0"]
    (good if family == "ip" else bad).append("2001:db8::9")
    for value in good:
        assert value in _run(version, method, tuple(arg.format(value) for arg in args))[0][1]
    kind = "an IPv4 or IPv6 address" if family == "ip" else "an IPv4 address"
    for value in bad:
        builder = SystemBatchBuilder(version=version)
        with pytest.raises(ValueError, match=f" must be {kind}$"):
            getattr(builder, method)(*[arg.format(value) for arg in args])
        assert builder.is_empty()


def test_a_flow_delete_takes_a_stored_value_as_it_is():
    """No check on a delete, so a stored value stays removable."""
    for method in ("delete_flow_accounting_netflow_server", "delete_flow_accounting_sflow_server", "delete_sflow_server"):
        assert _run("1.4", method, ("old.example.net",))[0][1][-1] == "old.example.net"


OTP_KEY_TEXT = "one-time password key must be 26 to 10000 letters or digits from 2 to 7"
# Sets of the login user leaves with a shape check: (versions, method, args, refusal).
LOGIN_USER_BAD_SHAPES = [
    *[
        (("1.4", "1.5"), "set_user_otp_key", ("alice", key), OTP_KEY_TEXT)
        for key in ("***", "A" * 25, "A" * 10001, "A" * 25 + "1", "A" * 26 + "=", "A" * 26 + "\n")
    ],
    *[
        (("1.4", "1.5"), "set_user_home_directory", ("alice", path), "home directory must be an absolute path")
        for path in ("/", "home/x", "/home/x/", "/home//x", "/home/../etc", "/home/.", "/home/a b", "/hom\u00e9", "/x\n")
    ],
    *[
        (("1.4", "1.5"), "set_user_public_key_options", ("alice", "laptop", options), "SSH key options must have spaces only")
        for options in (
            "no-pty\nssh-rsa AAAA", "command='x'", " ", "", 'from="192.0.2.0/24", no-pty', "no-pty no-X11-forwarding",
            'command="date', "command=&quot;date", 'command="date\\"', "#no-pty", 'command="a\nb"',
        )
    ],
    *[
        (("1.4", "1.5"), "set_user_public_key", ("alice", "laptop", body), "SSH key data must be one base64 text")
        for body in ("", "AAAA\nssh-rsa BBBB", "AAAA\n", "AAAA me@laptop", "AAAAA", "AAAA=", "AA=A")
    ],
    *[
        (("1.4", "1.5"), method, ("alice", name, value), "SSH key name must not")
        for method, value in (
            ("set_user_public_key_type", "ssh-ed25519"),
            ("set_user_public_key", "AAAA"),
            ("set_user_public_key_options", "no-pty"),
        )
        for name in ("lap\ntop", "lap'top", 'lap"top')
    ],
    *[
        (("1.4", "1.5"), method, ("192.0.2.1", key), "server key must be 1 to 128 ASCII characters without white space")
        for method in ("set_radius_server_key", "set_tacacs_server_key")
        for key in ("", "it's", 'a"b', "k" * 129, "cl\u00e9", "a key", "k 3\n198.51.100.9:1812 other", "k\nserver=198.51.100.9")
    ],
    (("1.4", "1.5"), "set_pre_login_banner", ("_", "Don't"), "pre-login banner must not contain a quote"),
    (("1.4", "1.5"), "set_post_login_banner", ("_", 'a "b"'), "post-login banner must not contain a quote"),
    *[(("1.5",), "set_operator_group_allow", (name, "show"), "operator group must be 1 to 100") for name in ("a b", "a" * 101)],
    (("1.5",), "set_operator_group_allow", ("noc", "show 'x'"), "allowed command must not contain a quote"),
    (("1.5",), "set_operator_group_allow", ("noc", "show\nx"), "control characters"),
    *[(("1.4", "1.5"), "set_login_user", (name,), "user name must be 1 to 100") for name in ("a b", "a/b", "a" * 101, "a\n")],
    (("1.4", "1.5"), "set_user_full_name", ("alice", "Ann: admin"), "full name must not contain a colon"),
    (("1.4", "1.5"), "set_user_full_name", ("alice", "O'Brien"), "full name must not contain a quote"),
    (("1.4", "1.5"), "set_user_plaintext_password", ("alice", "it's"), "password must not contain a quote"),
    *[
        (("1.4", "1.5"), "set_user_encrypted_password", ("alice", value), "must be a password hash this device takes")
        for value in ("***", "notahash", "$6$abc", SHA512 + "\n")
    ],
    (("1.4",), "set_user_encrypted_password", ("alice", YESCRYPT), "must be a password hash this device takes"),
    *[
        (("1.5",), "set_user_principal", ("alice", name), "principal must be 1 to 100")
        for name in ("a@b", "a b", "a" * 101, "a\n", "\u00e9")
    ],
    (("1.5",), "set_user_operator_group", ("alice", "a b"), "operator group must not be empty or contain whitespace"),
]


@pytest.mark.parametrize("versions, method, args, message", LOGIN_USER_BAD_SHAPES)
def test_a_login_user_value_the_lab_refuses_is_rejected(versions, method, args, message):
    for version in versions:
        builder = SystemBatchBuilder(version=version)
        with pytest.raises(ValueError, match=message) as caught:
            getattr(builder, method)(*args)
        assert builder.is_empty()
        if method == "set_user_otp_key":
            assert str(caught.value) == OTP_KEY_TEXT  # never the typed key


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_the_login_user_values_the_lab_takes(version):
    user = ["system", "login", "user", "alice"]
    hashes = ["!", "*", "a" * 13, "$1$s$" + "h" * 22, "$5$rounds=5000$s$" + "h" * 43, "$6$$" + "h" * 86, SHA512]
    for value in hashes + ([YESCRYPT] if version == "1.5" else []):
        path = [*user, "authentication", "encrypted-password", value]
        assert _run(version, "set_user_encrypted_password", ("alice", value)) == [("set", path)]
    for text in ("\u5f20\u3000\u4f1f", "Ann\u00a0B"):
        assert _run(version, "set_user_full_name", ("alice", text)) == [("set", [*user, "full-name", text])]
        path = [*user, "authentication", "plaintext-password", text]
        assert _run(version, "set_user_plaintext_password", ("alice", text)) == [("set", path)]
    banner = ["system", "login", "banner", "pre-login", "Line 1\nLine 2"]
    assert _run(version, "set_pre_login_banner", ("_", "Line 1\nLine 2")) == [("set", banner)]
    for protocol in ("radius", "tacacs"):
        path = ["system", "login", protocol, "server", "192.0.2.1", "key", "k!#=~" + "k" * 123]
        assert _run(version, f"set_{protocol}_server_key", ("192.0.2.1", path[-1])) == [("set", path)]
    for body in ("AAAA", "AAAAAA==", "AAAAAA+/AAA="):
        path = [*user, "authentication", "public-keys", "me@my laptop", "key", body]
        assert _run(version, "set_user_public_key", ("alice", "me@my laptop", body)) == [("set", path)]
    for key in ("a" * 26, "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", "A" * 10000):
        assert _run(version, "set_user_otp_key", ("alice", key)) == [("set", [*user, "authentication", "otp", "key", key])]
    for path in ("/home/noc", "/data", "/config/user-data/a.b_c-1", "/home/..x", "/home/.x"):
        assert _run(version, "set_user_home_directory", ("alice", path)) == [("set", [*user, "home-directory", path])]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_key_options_are_stored_as_the_router_takes_them_and_read_back_as_typed(version):
    typed = 'from="192.0.2.0/24,!192.0.2.9",command="/bin/date -u",no-pty'
    stored = "from=&quot;192.0.2.0/24,!192.0.2.9&quot;,command=&quot;/bin/date -u&quot;,no-pty"
    path = ["system", "login", "user", "alice", "authentication", "public-keys", "laptop", "options", stored]
    assert _run(version, "set_user_public_key_options", ("alice", "laptop", typed)) == [("set", path)]
    # Typed in the router's own spelling, the same value is stored.
    assert _run(version, "set_user_public_key_options", ("alice", "laptop", stored)) == [("set", path)]
    assert parse_key_options(stored) == typed
    escaped = 'command="echo \\"a b\\"",no-pty'
    assert _run(version, "set_user_public_key_options", ("alice", "laptop", escaped))[0][1][-1] == escaped.replace('"', "&quot;")


def test_version_lists_reject_the_other_versions_values():
    with pytest.raises(ValueError, match="^conntrack module must be one of: "):
        SystemBatchBuilder(version="1.4").add_conntrack_module("_", "rtsp")
    assert _run("1.5", "add_conntrack_module", ("_", "rtsp")) == [("set", ["system", "conntrack", "modules", "rtsp"])]
    with pytest.raises(ValueError, match="^LCD model must be one of: "):
        SystemBatchBuilder(version="1.4").set_lcd_model("_", "mtc-s16209x")
    assert _run("1.5", "set_lcd_model", ("_", "mtc-s16209x")) == [("set", ["system", "lcd", "model", "mtc-s16209x"])]
    with pytest.raises(ValueError, match="^conntrack udp state must be one of: "):
        SystemBatchBuilder(version="1.4").set_conntrack_timeout_udp("_", "replied", "30")
    with pytest.raises(ValueError, match="^conntrack tcp state must be one of: "):
        SystemBatchBuilder(version="1.4").set_conntrack_timeout_tcp("_", "open", "30")
    with pytest.raises(ValueError, match="^syslog facility must be one of: "):
        SystemBatchBuilder(version="1.4").set_syslog_file_facility("router.log", "security", "info")
    with pytest.raises(ValueError, match="^performance profile must be one of: throughput, latency$"):
        SystemBatchBuilder(version="1.4").set_performance("_", "network-latency")
    with pytest.raises(ValueError, match="^performance profile must be one of: ") as refusal:
        SystemBatchBuilder(version="1.5").set_performance("_", "latency")
    assert "latency" not in str(refusal.value).split(": ", 1)[1].split(", ")
    with pytest.raises(ValueError, match="^performance profile must be one of: throughput, latency$"):
        SystemBatchBuilder(version="1.4").delete_performance_profile("_", "power-save")


def test_system_sflow_is_written_on_both_versions():
    """1.4 has ``system sflow`` beside ``flow-accounting sflow``: the shared ops write ``system sflow``."""
    for version in V14_VERSIONS + V15_VERSIONS:
        assert _run(version, "set_sflow_server", ("192.0.2.8",)) == [("set", ["system", "sflow", "server", "192.0.2.8"])]


@pytest.mark.parametrize("version", V14_VERSIONS + V15_VERSIONS)
def test_performance_profiles_are_the_mappers(version):
    """``set_performance`` takes exactly the profiles the system mapper lists."""
    for profile in SystemBatchBuilder(version).mapper.performance_profiles():
        assert _run(version, "set_performance", ("_", profile)) == [
            ("set", ["system", "option", "performance", profile])
        ]
        assert _run(version, "delete_performance_profile", ("_", profile)) == [
            ("delete", ["system", "option", "performance", profile])
        ]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_a_stale_value_stays_deletable(version):
    assert _run(version, "delete_conntrack_module", ("_", "gre")) == [
        ("delete", ["system", "conntrack", "modules", "gre"])
    ]
    assert _run(version, "delete_frr_snmp_daemon", ("_", "staticd")) == [
        ("delete", ["system", "frr", "snmp", "staticd"])
    ]
    assert _run(version, "delete_syslog_console_facility", ("security",)) == [
        ("delete", ["system", "syslog", "console", "facility", "security"])
    ]
    assert _run(version, "delete_conntrack_log_event", ("_", "drop", "sctp")) == [
        ("delete", ["system", "conntrack", "log", "event", "drop", "sctp"])
    ]


@pytest.mark.parametrize(
    "method",
    [
        "set_frr_bmp_target",
        "delete_frr_bmp_target",
        "set_frr_bmp_target_address",
        "delete_frr_bmp_target_address",
        "set_frr_bmp_target_port",
        "delete_frr_bmp_target_port",
        "add_proxy_no_proxy",
        "delete_proxy_no_proxy",
        "set_tacacs_server_timeout",
    ],
)
def test_ops_for_paths_no_lab_has_are_gone(method):
    """``frr bmp target``, ``proxy no-proxy`` and ``tacacs server <s> timeout`` exist on neither lab."""
    assert not hasattr(SystemBatchBuilder, method)


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_domain_search_is_a_multi_leaf(version):
    """Both labs have ``system domain-search <domain>``, with no ``domain`` node."""
    assert _run(version, "add_domain_search", ("_", "example.net")) == [
        ("set", ["system", "domain-search", "example.net"])
    ]


# -----------------------------------------------------------------------------
# Op shape
# -----------------------------------------------------------------------------

OPS = {
    name: function
    for name, function in inspect.getmembers(SystemBatchBuilder, inspect.isfunction)
    if name.startswith(("set_", "delete_", "create_", "add_")) and name not in internal_builder_methods(SystemBatchBuilder)
}

# The first parameter of every op that writes under a named entry.
ENTRY_PARAMS = {
    "username", "server", "group", "host", "filename", "facility", "hostname", "device", "param",
    "name", "table", "size", "ip_version",
}  # fmt: skip


def _params(function):
    return list(inspect.signature(function).parameters)[1:]


def test_every_op_takes_the_item_first():
    """``call_item_batch_op`` binds item_name to the first parameter; an op without one would 400."""
    for name, function in OPS.items():
        params = _params(function)
        assert params, name
        assert params[0] == "scope" or params[0] in ENTRY_PARAMS, (name, params[0])


def test_a_global_op_writes_the_same_path_whatever_the_scope():
    for case in COMMON_CASES + V14_CASES + V15_CASES:
        method, args = case[0], case[1]
        if _params(OPS[method])[0] != "scope":
            continue
        version = "1.4" if case in V14_CASES else "1.5"
        assert _run(version, method, ("other",) + args[1:]) == _run(version, method, args), method


def test_a_conntrack_rule_op_takes_the_family_then_the_rule():
    for name, function in OPS.items():
        if "_rule" in name and name.startswith(("set_conntrack", "delete_conntrack")):
            assert _params(function)[:2] == ["ip_version", "rule"], name


def test_a_single_value_leaf_delete_takes_no_value():
    """``delete_x`` of a set op ``set_x(item, value)`` takes only what names the leaf."""
    for name, function in OPS.items():
        if not name.startswith("delete_"):
            continue
        setter = OPS.get("set_" + name[len("delete_"):])
        if setter is None:
            continue
        set_params, delete_params = _params(setter), _params(function)
        assert len(delete_params) in (len(set_params) - 1, len(set_params)), name
        if len(delete_params) == len(set_params):
            # A flag (same path), a multi value, a tag entry or a child node: the delete names it.
            assert delete_params == set_params, name


MULTI_VALUE_DELETES = {
    "delete_name_server": ("_", "192.0.2.53"),
    "delete_domain_search": ("_", "example.net"),
    "delete_radius_source_address": ("_", "192.0.2.1"),
    "delete_commit_archive_location": ("_", "sftp://backup@192.0.2.9/cfg"),
    "delete_static_host_inet": ("gw.example.net", "192.0.2.53"),
    "delete_static_host_alias": ("gw.example.net", "gw"),
    "delete_sflow_interface": ("_", "eth2"),
    "delete_operator_group_allow": ("noc", "show *"),
}


@pytest.mark.parametrize("method, args", sorted(MULTI_VALUE_DELETES.items()))
def test_a_multi_value_delete_removes_only_its_value(method, args):
    version = "1.5"
    ops = _run(version, method, args)
    assert ops[0][0] == "delete" and ops[0][1][-1] == args[-1], ops


def test_typed_leaves_carry_their_value():
    """``ip tcp mss probing`` and ``option reboot-on-upgrade-failure`` are value leaves."""
    assert _params(OPS["set_ip_tcp_mss_probing"]) == ["scope", "mode"]
    assert _params(OPS["set_option_reboot_on_upgrade_failure"]) == ["scope", "minutes"]
    with pytest.raises(TypeError):
        getattr(SystemBatchBuilder(version="1.5"), "set_option_reboot_on_upgrade_failure")("_")


def test_global_leaves_take_no_server():
    """RADIUS and TACACS ``security-mode``, ``vrf``, ``source-address`` and TACACS ``timeout`` are global."""
    for name in (
        "set_radius_security_mode",
        "set_radius_source_address",
        "set_radius_vrf",
        "set_tacacs_security_mode",
        "set_tacacs_source_address",
        "set_tacacs_timeout",
        "set_tacacs_vrf",
    ):
        assert _params(OPS[name])[0] == "scope", name


# -----------------------------------------------------------------------------
# Numeric ranges (capabilities ``ranges``; the builder checks the same bounds)
# -----------------------------------------------------------------------------

RANGE_OPS = [
    # (op, args with {} for the value, range key, the only lab version with the op or None)
    ("set_commit_revisions", ("_", "{}"), "commit_revisions", None),
    ("set_conntrack_expect_table_size", ("_", "{}"), "conntrack_expect_table_size", None),
    ("set_conntrack_hash_size", ("_", "{}"), "conntrack_hash_size", None),
    ("set_conntrack_log_queue_size", ("_", "{}"), "conntrack_log_queue_size", None),
    ("set_conntrack_table_size", ("_", "{}"), "conntrack_table_size", None),
    ("set_conntrack_tcp_half_open", ("_", "{}"), "conntrack_tcp_half_open", None),
    ("set_conntrack_tcp_max_retrans", ("_", "{}"), "conntrack_tcp_max_retrans", None),
    ("set_conntrack_timeout_custom_rule_tcp_state", ("ipv4", "10", "established", "{}"), "conntrack_timeout", None),
    ("set_conntrack_timeout_custom_rule_udp_state", ("ipv4", "10", "replied", "{}"), "conntrack_timeout", None),
    ("set_conntrack_timeout_icmp", ("_", "{}"), "conntrack_timeout", "1.4"),
    ("set_conntrack_timeout_other", ("_", "{}"), "conntrack_timeout", "1.4"),
    ("set_conntrack_timeout_tcp", ("_", "close", "{}"), "conntrack_timeout", "1.4"),
    ("set_conntrack_timeout_udp", ("_", "stream", "{}"), "conntrack_timeout", "1.4"),
    ("set_frr_descriptors", ("_", "{}"), "frr_descriptors", None),
    ("set_ip_import_table", ("{}",), "ip_import_table", None),
    ("set_ip_tcp_mss_base", ("_", "{}"), "ip_tcp_mss_base", None),
    ("set_ip_tcp_mss_floor", ("_", "{}"), "ip_tcp_mss_floor", None),
    ("set_login_timeout", ("_", "{}"), "login_timeout", None),
    ("set_user_otp_rate_limit", ("alice", "{}"), "login_otp_rate_limit", None),
    ("set_user_otp_rate_time", ("alice", "{}"), "login_otp_rate_time", None),
    ("set_user_otp_window_size", ("alice", "{}"), "login_otp_window_size", None),
    ("set_logrotate_atop_max_size", ("_", "{}"), "logrotate_atop_max_size", None),
    ("set_logrotate_atop_rotate", ("_", "{}"), "logrotate_atop_rotate", None),
    ("set_logrotate_messages_max_size", ("_", "{}"), "logrotate_messages_max_size", None),
    ("set_logrotate_messages_rotate", ("_", "{}"), "logrotate_messages_rotate", None),
    ("set_max_login_session", ("_", "{}"), "max_login_session", None),
    ("set_flow_accounting_netflow_engine_id", ("_", "{}"), "netflow_engine_id", None),
    ("set_flow_accounting_netflow_max_flows", ("_", "{}"), "netflow_max_flows", None),
    ("set_flow_accounting_netflow_sampling_rate", ("_", "{}"), "netflow_sampling_rate", None),
    ("set_flow_accounting_netflow_server_port", ("192.0.2.40", "{}"), "netflow_server_port", None),
    ("set_flow_accounting_netflow_active_timeout", ("_", "{}"), "netflow_active_timeout", "1.5"),
    ("set_flow_accounting_netflow_inactive_timeout", ("_", "{}"), "netflow_inactive_timeout", "1.5"),
    ("set_proxy_port", ("_", "{}"), "proxy_port", None),
    ("set_radius_server_port", ("192.0.2.5", "{}"), "radius_server_port", None),
    ("set_radius_server_priority", ("192.0.2.5", "{}"), "radius_server_priority", None),
    ("set_radius_server_timeout", ("192.0.2.5", "{}"), "radius_server_timeout", None),
    ("set_sflow_sampling_rate", ("_", "{}"), "sflow_sampling_rate", None),
    ("set_sflow_polling", ("_", "{}"), "sflow_polling", None),
    ("set_sflow_drop_monitor_limit", ("_", "{}"), "sflow_drop_monitor_limit", None),
    ("set_sflow_server_port", ("192.0.2.8", "{}"), "sflow_server_port", None),
    ("set_syslog_marker_interval", ("_", "{}"), "syslog_marker_interval", None),
    ("set_syslog_remote_port", ("192.0.2.30", "{}"), "syslog_remote_port", None),
    ("set_syslog_file_archive_file", ("router.log", "{}"), "syslog_file_archive_file", "1.4"),
    ("set_syslog_file_archive_size", ("router.log", "{}"), "syslog_file_archive_size", "1.4"),
    ("set_tacacs_server_port", ("192.0.2.6", "{}"), "tacacs_server_port", None),
    ("set_tacacs_timeout", ("_", "{}"), "tacacs_timeout", None),
    ("set_flow_accounting_buffer_size", ("_", "{}"), "flow_accounting_buffer_size", "1.4"),
    ("set_flow_accounting_packet_length", ("_", "{}"), "flow_accounting_packet_length", "1.4"),
    ("set_flow_accounting_netflow_timeout", ("_", "udp", "{}"), "netflow_timeout", "1.4"),
    ("set_flow_accounting_sflow_sampling_rate", ("_", "{}"), "flow_accounting_sflow_sampling_rate", "1.4"),
    ("set_flow_accounting_sflow_server_port", ("192.0.2.20", "{}"), "flow_accounting_sflow_server_port", "1.4"),
    ("set_option_kernel_cpu_isolate", ("_", "{}"), "kernel_cpu", "1.5"),
    ("set_option_kernel_cpu_nohz_full", ("_", "{}"), "kernel_cpu", "1.5"),
    ("set_option_kernel_cpu_rcu_no_cbs", ("_", "{}"), "kernel_cpu", "1.5"),
    ("set_option_kernel_memory_hugepage_count", ("2M", "{}"), "hugepage_count", "1.5"),
    ("set_option_reboot_on_upgrade_failure", ("_", "{}"), "reboot_on_upgrade_failure", "1.5"),
    ("set_option_resource_limits_max_map_count", ("_", "{}"), "resource_limits_max_map_count", "1.5"),
    ("set_option_resource_limits_shmmax", ("_", "{}"), "resource_limits_shmmax", "1.5"),
    ("set_watchdog_timeout", ("_", "{}"), "watchdog_timeout", "1.5"),
    ("set_watchdog_reboot_timeout", ("_", "{}"), "watchdog_reboot_timeout", "1.5"),
    ("set_watchdog_shutdown_timeout", ("_", "{}"), "watchdog_shutdown_timeout", "1.5"),
]

# Lab bounds both versions share (``syntax:expression`` ``numeric --range``, grep-4/grep-5.txt).
SHARED_RANGES = {
    "commit_revisions": (1, 65535),
    "conntrack_expect_table_size": (1, 50000000),
    "conntrack_hash_size": (1024, 50000000),
    "conntrack_rule": (1, 999999),
    "conntrack_table_size": (1, 50000000),
    "conntrack_tcp_half_open": (1, 2147483647),
    "conntrack_tcp_max_retrans": (1, 255),
    "conntrack_timeout": (1, 21474836),
    "frr_descriptors": (1024, 8192),
    "ip_import_table": (1, 252),
    "ip_tcp_mss_base": (48, 1460),
    "ip_tcp_mss_floor": (48, 1460),
    "login_otp_rate_limit": (1, 10),
    "login_otp_rate_time": (15, 600),
    "login_otp_window_size": (1, 21),
    "login_timeout": (5, 604800),
    "logrotate_atop_max_size": (1, 1024),
    "logrotate_atop_rotate": (1, 100),
    "logrotate_messages_max_size": (1, 1024),
    "logrotate_messages_rotate": (1, 100),
    "max_login_session": (1, 65536),
    "netflow_engine_id": (0, 4294967295),
    "netflow_engine_id_part": (0, 255),
    "netflow_max_flows": (0, 4294967295),
    "netflow_sampling_rate": (0, 4294967295),
    "netflow_server_port": (1025, 65535),
    "proxy_port": (1, 65535),
    "radius_server_port": (1, 65535),
    "radius_server_priority": (1, 255),
    "radius_server_timeout": (1, 240),
    "sflow_sampling_rate": (1, 65535),
    "sflow_polling": (1, 600),
    "sflow_drop_monitor_limit": (1, 65535),
    "sflow_server_port": (1, 65535),
    "syslog_remote_port": (1, 65535),
    "tacacs_server_port": (1, 65535),
    "tacacs_timeout": (1, 240),
}

# Lab val_help / syntax bounds per version; absent where the leaf does not exist.
LAB_RANGES = {
    "1.4": {
        **SHARED_RANGES,
        "conntrack_log_queue_size": (100, 999999),
        "flow_accounting_buffer_size": (0, 4294967295),
        "flow_accounting_packet_length": (128, 750),
        "flow_accounting_sflow_sampling_rate": (0, 4294967295),
        "flow_accounting_sflow_server_port": (1025, 65535),
        "netflow_timeout": (0, 2147483647),
        "syslog_file_archive_file": (0, 4294967295),
        "syslog_file_archive_size": (0, 4294967295),
        "syslog_marker_interval": (1, 4294967295),
    },
    "1.5": {
        **SHARED_RANGES,
        "conntrack_log_queue_size": (100, 2147483647),
        "hugepage_count": (1, 100000),
        "kernel_cpu": (0, 511),
        "netflow_active_timeout": (0, 2147483647),
        "netflow_inactive_timeout": (0, 2147483647),
        "reboot_on_upgrade_failure": (5, 30),
        "resource_limits_max_map_count": (65530, 2147483647),
        "resource_limits_shmmax": (8589934592, 18446744073709551615),
        "syslog_marker_interval": (1, 65535),
        "watchdog_reboot_timeout": (60, 65535),
        "watchdog_shutdown_timeout": (60, 65535),
        "watchdog_timeout": (1, 65535),
    },
}


@pytest.mark.parametrize("version", V14_VERSIONS + V15_VERSIONS)
def test_capabilities_ranges_are_the_lab_bounds(version):
    expected = LAB_RANGES["1.4" if "1.4" in version else "1.5"]
    ranges = SystemBatchBuilder(version).get_capabilities()["ranges"]
    assert ranges == {key: {"min": low, "max": high} for key, (low, high) in expected.items()}


RANGE_HELPERS = ("self._ranged_number(", "self._auto_or_range(", "self._cpu_set(", "self._engine_id(")


def test_range_helper_ops_match_the_range_rows():
    """The ops that call a range helper are exactly the RANGE_OPS rows, and every range key has a row.

    A rule-number check (``self._rule``) is locked by the conntrack rule test below.
    """
    checked = {
        name
        for name, method in inspect.getmembers(SystemBatchBuilder, inspect.isfunction)
        if not name.startswith("_") and any(helper in inspect.getsource(method) for helper in RANGE_HELPERS)
    }
    assert checked == {method for method, _, _, _ in RANGE_OPS}
    keys = {key for _, _, key, _ in RANGE_OPS} | {"netflow_engine_id_part", "conntrack_rule"}
    assert keys == set(LAB_RANGES["1.4"]) | set(LAB_RANGES["1.5"])


def _conntrack_rule_rows():
    """Golden rows of every op that takes ``(ip_version, rule, ...)``, one per op."""
    rows = {}
    for method, args, _, _ in COMMON_CASES:
        params = list(inspect.signature(getattr(SystemBatchBuilder, method)).parameters)
        if params[1:3] == ["ip_version", "rule"]:
            rows.setdefault(method, args)
    return sorted(rows.items())


def test_conntrack_rule_rows_cover_every_rule_op():
    rule_ops = {
        name
        for name, method in inspect.getmembers(SystemBatchBuilder, inspect.isfunction)
        if not name.startswith("_") and list(inspect.signature(method).parameters)[1:3] == ["ip_version", "rule"]
    }
    assert {method for method, _ in _conntrack_rule_rows()} == rule_ops


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("method, args", _conntrack_rule_rows())
def test_every_conntrack_rule_op_checks_the_rule_number(version, method, args):
    for rule in ("0", "000", "1000000", "0001000000", "1a", "\u0661", ""):
        builder = SystemBatchBuilder(version)
        with pytest.raises(ValueError, match="^conntrack rule number must be a number from 1 to 999999$"):
            getattr(builder, method)(args[0], rule, *args[2:])
        assert builder.get_operations() == []


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("method, args", _conntrack_rule_rows())
def test_every_conntrack_rule_op_names_the_rule_as_the_device_stores_it(version, method, args):
    """A rule is a tag: both labs keep ``010`` beside ``10``, so every op takes the padded spelling unchanged."""
    for stored in ("010", "0000000999999"):
        check_stored_number_reaches_the_path(SystemBatchBuilder(version), method, (args[0], stored, *args[2:]), stored)


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_conntrack_ignore_protocol_takes_a_lab_name_or_a_number(version):
    for value in ("tcp", "0", "6", "255"):
        assert _run(version, "set_conntrack_ignore_rule_protocol", ("ipv4", "10", value))[0][1][-1] == value
    # ``!tcp`` passes the validator but fails the commit on both labs; a number is written, so no leading zero.
    for value in ("-1", "!tcp", "\u0666", "nope", "", "256", "006", "00"):
        builder = SystemBatchBuilder(version)
        with pytest.raises(
            ValueError, match="^conntrack ignore protocol must be a number from 0 to 255, or a name, one of: .*, tcp, "
        ):
            builder.set_conntrack_ignore_rule_protocol("ipv4", "10", value)
        assert builder.get_operations() == []


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("side, node", [("src", "source"), ("dst", "destination")])
def test_a_conntrack_ignore_group_is_a_lab_leaf_of_the_family(version, side, node):
    shared = ["address-group", "domain-group", "network-group", "port-group"]
    for family, leaves in (("ipv4", shared), ("ipv6", shared + ["mac-group"])):
        root = ["system", "conntrack", "ignore", family, "rule", "10", node, "group"]
        for leaf in leaves:
            for name in ("LAN", "!LAN"):
                args = (family, "10", leaf, name)
                assert _run(version, f"set_conntrack_ignore_rule_{side}_group", args) == [("set", [*root, leaf, name])]
            args = (family, "10", leaf)
            assert _run(version, f"delete_conntrack_ignore_rule_{side}_group", args) == [("delete", [*root, leaf])]
    for family, leaf in (("ipv4", "mac-group"), ("ipv4", "interface-group"), ("ipv6", "ipv6-address-group")):
        for verb, name in (("set", ("LAN",)), ("delete", ())):
            builder = SystemBatchBuilder(version)
            with pytest.raises(ValueError, match=f"^conntrack ignore {family} group must be one of: address-group, "):
                getattr(builder, f"{verb}_conntrack_ignore_rule_{side}_group")(family, "10", leaf, *name)
            assert builder.get_operations() == []
    for name in ("", "!", "!!LAN", "a b"):
        builder = SystemBatchBuilder(version)
        with pytest.raises(ValueError, match="^address-group "):
            getattr(builder, f"set_conntrack_ignore_rule_{side}_group")("ipv4", "10", "address-group", name)
        assert builder.get_operations() == []


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("verb", ["set", "delete"])
@pytest.mark.parametrize("suffix", ["", "_not"])
def test_a_conntrack_ignore_tcp_flag_is_a_lab_flag(version, verb, suffix):
    method = f"{verb}_conntrack_ignore_rule_tcp_flag{suffix}"
    root = ["system", "conntrack", "ignore", "ipv6", "rule", "10", "tcp", "flags"] + (["not"] if suffix else [])
    for flag in ("ack", "cwr", "ecn", "fin", "psh", "rst", "syn", "urg"):
        assert _run(version, method, ("ipv6", "10", flag)) == [(verb, [*root, flag])]
    for flag in ("not", "not ack", "SYN", ""):
        builder = SystemBatchBuilder(version)
        with pytest.raises(ValueError, match="^tcp flag must be one of: ack, "):
            getattr(builder, method)("ipv6", "10", flag)
        assert builder.get_operations() == []


@pytest.mark.parametrize("version", V14_VERSIONS + V15_VERSIONS)
@pytest.mark.parametrize("method, args, key, only", RANGE_OPS)
def test_a_set_checks_its_range(version, method, args, key, only):
    lab = "1.4" if "1.4" in version else "1.5"
    if only not in (None, lab):
        with pytest.raises(ValueError, match="not supported on this device"):
            getattr(SystemBatchBuilder(version), method)(*[a.format(5) for a in args])
        return
    low, high = LAB_RANGES[lab][key]
    for value in (low, high):
        assert _run(version, method, tuple(a.format(value) for a in args))
    # A leaf is written, so either bound with a leading zero is refused like a value outside the range.
    for value in (str(low - 1) if low else "-1", str(high + 1), "ten", f"0{high}", f"0{low}"):
        builder = SystemBatchBuilder(version)
        with pytest.raises(ValueError, match=f"^[^:()]+ must be a number from {low} to {high}$"):
            getattr(builder, method)(*[a.format(value) for a in args])
        assert builder.get_operations() == []


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_netflow_engine_id_takes_a_pair_of_0_to_255(version):
    assert _run(version, "set_flow_accounting_netflow_engine_id", ("_", "255:0"))
    assert _run(version, "set_flow_accounting_netflow_engine_id", ("_", "0:0"))
    # The lab regex refuses a leading zero in either part too.
    for value in ("256:1", "1:256", "1:", ":1", "a:b", "01:2", "1:02", "00:1"):
        with pytest.raises(ValueError, match="^NetFlow engine-id must be a number from 0 to 255$"):
            SystemBatchBuilder(version).set_flow_accounting_netflow_engine_id("_", value)
    for value in ("007", "00", "4294967296", ""):
        with pytest.raises(ValueError, match="^NetFlow engine-id must be a number from 0 to 4294967295$"):
            SystemBatchBuilder(version).set_flow_accounting_netflow_engine_id("_", value)


def test_resource_limits_take_auto_and_cpu_lists_take_ranges():
    assert _run("1.5", "set_option_resource_limits_max_map_count", ("_", "auto"))
    assert _run("1.5", "set_option_resource_limits_shmmax", ("_", "auto"))
    assert _run("1.5", "set_option_kernel_cpu_isolate", ("_", "1,2-5,511"))
    assert _run("1.5", "set_option_kernel_cpu_isolate", ("_", "0,4-4"))
    # A CPU number is written: outside the range or with a leading zero, alone or in a range, it is refused.
    for value in ("1,512", "1-512", "1,", "1, 2", "\u0661", "01", "1,02", "01-3", "1-03", "00"):
        builder = SystemBatchBuilder("1.5")
        with pytest.raises(ValueError, match="^kernel CPU must be a number from 0 to 511$"):
            builder.set_option_kernel_cpu_isolate("_", value)
        assert builder.get_operations() == []
    # The lab ``cpu`` validator wants the named CPUs to rise strictly.
    for value in ("7-4", "1,1", "1-3,2", "5,4"):
        with pytest.raises(ValueError, match="CPUs must rise"):
            SystemBatchBuilder("1.5").set_option_kernel_cpu_isolate("_", value)


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_a_masked_archive_location_cannot_be_added(version):
    with pytest.raises(ValueError, match="real password"):
        SystemBatchBuilder(version).add_commit_archive_location("_", "sftp://backup:***@192.0.2.9/cfg")


# -----------------------------------------------------------------------------
# Conntrack rule reorder (the reorder route's builder method)
# -----------------------------------------------------------------------------

RULES = {
    "10": {"description": "ten", "protocol": "tcp", "source": {"group": {"address-group": "LAN"}}},
    "20": {"description": "twenty", "tcp": {"flags": {"syn": {}}}},
    "30": {"inbound-interface": {"name": "eth0"}},
}


def test_reorder_is_not_a_batch_op():
    assert "reorder_conntrack_rules" in SystemBatchBuilder._INTERNAL_BUILDER_METHODS


def test_reorder_moves_only_the_rules_whose_number_changes_with_every_child():
    builder = SystemBatchBuilder("1.5")
    assert builder.reorder_conntrack_rules("ignore", "ipv4", RULES, ["10", "30", "20"]) is True
    root = ["system", "conntrack", "ignore", "ipv4", "rule"]
    assert [(op["op"], op["path"]) for op in builder.get_operations()] == [
        ("delete", root + ["30"]),
        ("delete", root + ["20"]),
        ("set", root + ["20"]),
        ("set", root + ["20", "inbound-interface", "name", "eth0"]),
        ("set", root + ["30"]),
        ("set", root + ["30", "description", "twenty"]),
        ("set", root + ["30", "tcp", "flags", "syn"]),
    ]


def test_reorder_of_custom_timeout_rules_keeps_the_numbering_scheme():
    builder = SystemBatchBuilder("1.4")
    rules = {"5": {"protocol": {"udp": {"replied": "30"}}}, "100": {}}
    assert builder.reorder_conntrack_rules("timeout", "ipv6", rules, ["100", "5"]) is True
    root = ["system", "conntrack", "timeout", "custom", "ipv6", "rule"]
    assert [(op["op"], op["path"]) for op in builder.get_operations()] == [
        ("delete", root + ["100"]),
        ("delete", root + ["5"]),
        ("set", root + ["5"]),
        ("set", root + ["100"]),
        ("set", root + ["100", "protocol", "udp", "replied", "30"]),
    ]


def test_reorder_names_each_rule_as_the_device_stores_it():
    # Both labs keep ``010`` as written and refuse ``delete ... rule 10`` (nothing to delete).
    builder = SystemBatchBuilder("1.5")
    rules = {"010": {"description": "ten"}, "20": {"protocol": "tcp"}, "030": {}}
    assert builder.reorder_conntrack_rules("ignore", "ipv4", rules, ["20", "010", "030"]) is True
    root = ["system", "conntrack", "ignore", "ipv4", "rule"]
    assert [(op["op"], op["path"]) for op in builder.get_operations()] == [
        ("delete", root + ["20"]),
        ("delete", root + ["010"]),
        ("set", root + ["010"]),
        ("set", root + ["010", "protocol", "tcp"]),
        ("set", root + ["20"]),
        ("set", root + ["20", "description", "ten"]),
    ]


def test_two_stored_spellings_of_one_number_are_two_rules():
    rules = {"10": {"protocol": "tcp"}, "010": {}, "20": {}}
    builder = SystemBatchBuilder("1.5")
    assert builder.reorder_conntrack_rules("ignore", "ipv4", rules, ["10", "010", "20"]) is True
    root = ["system", "conntrack", "ignore", "ipv4", "rule"]
    assert [(op["op"], op["path"]) for op in builder.get_operations()] == [
        ("delete", root + ["10"]),
        ("delete", root + ["010"]),
        ("set", root + ["010"]),
        ("set", root + ["010", "protocol", "tcp"]),
        ("set", root + ["10"]),
    ]


def test_an_unchanged_order_adds_nothing():
    builder = SystemBatchBuilder("1.5")
    assert builder.reorder_conntrack_rules("ignore", "ipv4", RULES, ["10", "20", "30"]) is False
    assert builder.is_empty()


@pytest.mark.parametrize("order", [["10", "20"], ["10", "20", "30", "40"], ["10", "10", "30"], ["10", "20", "31"], ["010", "20", "30"]])
def test_an_order_that_is_not_the_configured_numbers_is_refused(order):
    with pytest.raises(ValueError, match="every configured rule number exactly once"):
        SystemBatchBuilder("1.5").reorder_conntrack_rules("ignore", "ipv4", RULES, order)


@pytest.mark.parametrize("table, family", [("custom", "ipv4"), ("ignore", "ip")])
def test_reorder_checks_the_table_and_family(table, family):
    with pytest.raises(ValueError, match="^conntrack rule (table|family) must be one of: "):
        SystemBatchBuilder("1.5").reorder_conntrack_rules(table, family, RULES, ["10", "20", "30"])


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_the_masked_proxy_password_is_never_written(version):
    """GET /config returns the proxy password as the mask; sending it back must not replace the secret."""
    builder = SystemBatchBuilder(version=version)
    with pytest.raises(ValueError, match="not the masked one"):
        builder.set_proxy_password("_", "***")
    assert builder.is_empty()


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_a_conntrack_rule_table_outside_the_two_is_refused_with_the_shared_sentence(version):
    mapper = SystemBatchBuilder(version=version).mapper
    with pytest.raises(ValueError, match="^conntrack rule table must be one of: ignore, timeout$"):
        mapper.conntrack_rule_table_path("custom", "ipv4")
    assert mapper.conntrack_rule_table_path("ignore", "ipv4") == ["system", "conntrack", "ignore", "ipv4", "rule"]
    assert mapper.conntrack_rule_table_path("timeout", "ipv6") == ["system", "conntrack", "timeout", "custom", "ipv6", "rule"]
