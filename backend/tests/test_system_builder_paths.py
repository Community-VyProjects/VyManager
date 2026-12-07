"""Golden paths for every system builder op.

Every path was checked against the lab template trees (VyOS 1.4.3 and a 1.5
rolling build). ``COMMON_CASES`` are leaves both labs keep in the same place.
A leaf both labs have in a different place (the syslog targets, the syslog
settings parent, the flow-accounting interface list, the sFlow export root)
has a row in ``V14_CASES`` and one in ``V15_CASES`` with that version's path. A
leaf only one lab has is in that version's list only, and the other version
raises ``ValueError`` from the mapper allowlist.

The first argument of an op that ignores it (the batch route's ``item_name``
slot) is ``_``.
"""

import inspect

import pytest

from vyos_builders.system.system_batch_builder import SystemBatchBuilder

ROLLING = "2026.09.23-0027-rolling"
V14_VERSIONS = ["1.4", "1.4.3"]
V15_VERSIONS = ["1.5", ROLLING]

COMMON_CASES = [
    ("add_commit_archive_location", ("sftp://backup@192.0.2.9/cfg",), "set", ["system", "config-management", "commit-archive", "location", "sftp://backup@192.0.2.9/cfg"]),
    ("add_conntrack_module", ("sip",), "set", ["system", "conntrack", "modules", "sip"]),
    ("add_domain_search", ("example.net",), "set", ["system", "domain-search", "example.net"]),
    ("add_name_server", ("192.0.2.53",), "set", ["system", "name-server", "192.0.2.53"]),
    ("add_static_host_alias", ("gw.example.net", "gw"), "set", ["system", "static-host-mapping", "host-name", "gw.example.net", "alias", "gw"]),
    ("delete_acceleration_qat", ("_",), "delete", ["system", "acceleration", "qat"]),
    ("delete_all_name_servers", (), "delete", ["system", "name-server"]),
    ("delete_commit_archive", (), "delete", ["system", "config-management", "commit-archive"]),
    ("delete_commit_archive_location", ("sftp://backup@192.0.2.9/cfg",), "delete", ["system", "config-management", "commit-archive", "location", "sftp://backup@192.0.2.9/cfg"]),
    ("delete_conntrack_flow_accounting", ("_",), "delete", ["system", "conntrack", "flow-accounting"]),
    ("delete_conntrack_ignore_rule", ("ipv4", "10"), "delete", ["system", "conntrack", "ignore", "ipv4", "rule", "10"]),
    ("delete_conntrack_log_event", ("new", "tcp"), "delete", ["system", "conntrack", "log", "event", "new", "tcp"]),
    ("delete_conntrack_log_level", ("_",), "delete", ["system", "conntrack", "log", "log-level"]),
    ("delete_conntrack_log_queue_size", ("_",), "delete", ["system", "conntrack", "log", "queue-size"]),
    ("delete_conntrack_log_timestamp", ("_",), "delete", ["system", "conntrack", "log", "timestamp"]),
    ("delete_conntrack_module", ("sip",), "delete", ["system", "conntrack", "modules", "sip"]),
    ("delete_conntrack_timeout_custom_rule", ("ipv4", "10"), "delete", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10"]),
    ("delete_console_device", ("ttyS0",), "delete", ["system", "console", "device", "ttyS0"]),
    ("delete_console_powersave", (), "delete", ["system", "console", "powersave"]),
    ("delete_domain_name", (), "delete", ["system", "domain-name"]),
    ("delete_domain_search", ("example.net",), "delete", ["system", "domain-search", "example.net"]),
    ("delete_flow_accounting", ("_",), "delete", ["system", "flow-accounting"]),
    ("delete_flow_accounting_enable_egress", ("_",), "delete", ["system", "flow-accounting", "enable-egress"]),
    ("delete_flow_accounting_netflow_engine_id", ("_",), "delete", ["system", "flow-accounting", "netflow", "engine-id"]),
    ("delete_flow_accounting_netflow_max_flows", ("_",), "delete", ["system", "flow-accounting", "netflow", "max-flows"]),
    ("delete_flow_accounting_netflow_sampling_rate", ("_",), "delete", ["system", "flow-accounting", "netflow", "sampling-rate"]),
    ("delete_flow_accounting_netflow_server", ("192.0.2.40",), "delete", ["system", "flow-accounting", "netflow", "server", "192.0.2.40"]),
    ("delete_flow_accounting_netflow_version", ("_",), "delete", ["system", "flow-accounting", "netflow", "version"]),
    ("delete_flow_accounting_vrf", ("_",), "delete", ["system", "flow-accounting", "vrf"]),
    ("delete_frr_bmp", ("_",), "delete", ["system", "frr", "bmp"]),
    ("delete_frr_descriptors", ("_",), "delete", ["system", "frr", "descriptors"]),
    ("delete_frr_irdp", ("_",), "delete", ["system", "frr", "irdp"]),
    ("delete_frr_snmp_daemon", ("bgpd",), "delete", ["system", "frr", "snmp", "bgpd"]),
    ("delete_hostname", (), "delete", ["system", "host-name"]),
    ("delete_ip_arp_table_size", ("_",), "delete", ["system", "ip", "arp", "table-size"]),
    ("delete_ip_disable_forwarding", ("_",), "delete", ["system", "ip", "disable-forwarding"]),
    ("delete_ip_import_table", ("_",), "delete", ["system", "ip", "import-table"]),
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
    ("delete_login_timeout", (), "delete", ["system", "login", "timeout"]),
    ("delete_login_user", ("alice",), "delete", ["system", "login", "user", "alice"]),
    ("delete_logrotate_atop_max_size", ("_",), "delete", ["system", "logs", "logrotate", "atop", "max-size"]),
    ("delete_logrotate_atop_rotate", ("_",), "delete", ["system", "logs", "logrotate", "atop", "rotate"]),
    ("delete_logrotate_messages_max_size", ("_",), "delete", ["system", "logs", "logrotate", "messages", "max-size"]),
    ("delete_logrotate_messages_rotate", ("_",), "delete", ["system", "logs", "logrotate", "messages", "rotate"]),
    ("delete_max_login_session", (), "delete", ["system", "login", "max-login-session"]),
    ("delete_name_server", ("2001:db8::53",), "delete", ["system", "name-server", "2001:db8::53"]),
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
    ("delete_post_login_banner", (), "delete", ["system", "login", "banner", "post-login"]),
    ("delete_pre_login_banner", (), "delete", ["system", "login", "banner", "pre-login"]),
    ("delete_proxy", ("_",), "delete", ["system", "proxy"]),
    ("delete_proxy_password", ("_",), "delete", ["system", "proxy", "password"]),
    ("delete_proxy_port", ("_",), "delete", ["system", "proxy", "port"]),
    ("delete_proxy_url", ("_",), "delete", ["system", "proxy", "url"]),
    ("delete_proxy_username", ("_",), "delete", ["system", "proxy", "username"]),
    ("delete_radius", ("_",), "delete", ["system", "login", "radius"]),
    ("delete_radius_server", ("192.0.2.20",), "delete", ["system", "login", "radius", "server", "192.0.2.20"]),
    ("delete_radius_server_disable", ("192.0.2.20",), "delete", ["system", "login", "radius", "server", "192.0.2.20", "disable"]),
    ("delete_radius_source_address", ("_",), "delete", ["system", "login", "radius", "source-address"]),
    ("delete_radius_vrf", ("_",), "delete", ["system", "login", "radius", "vrf"]),
    ("delete_sflow", ("_",), "delete", ["system", "sflow"]),
    ("delete_sflow_agent_interface", ("_",), "delete", ["system", "sflow", "agent-interface"]),
    ("delete_sflow_drop_monitor_limit", ("_",), "delete", ["system", "sflow", "drop-monitor-limit"]),
    ("delete_sflow_interface", ("eth0",), "delete", ["system", "sflow", "interface", "eth0"]),
    ("delete_sflow_polling", ("_",), "delete", ["system", "sflow", "polling"]),
    ("delete_sflow_vrf", ("_",), "delete", ["system", "sflow", "vrf"]),
    ("delete_static_host", ("gw.example.net",), "delete", ["system", "static-host-mapping", "host-name", "gw.example.net"]),
    ("delete_static_host_alias", ("gw.example.net", "gw"), "delete", ["system", "static-host-mapping", "host-name", "gw.example.net", "alias", "gw"]),
    ("delete_static_host_inet", ("gw.example.net",), "delete", ["system", "static-host-mapping", "host-name", "gw.example.net", "inet"]),
    ("delete_sysctl_parameter", ("net.ipv4.tcp_syncookies",), "delete", ["system", "sysctl", "parameter", "net.ipv4.tcp_syncookies"]),
    ("delete_syslog_console_facility", ("kern",), "delete", ["system", "syslog", "console", "facility", "kern"]),
    ("delete_tacacs", ("_",), "delete", ["system", "login", "tacacs"]),
    ("delete_tacacs_server", ("192.0.2.30",), "delete", ["system", "login", "tacacs", "server", "192.0.2.30"]),
    ("delete_tacacs_server_disable", ("192.0.2.30",), "delete", ["system", "login", "tacacs", "server", "192.0.2.30", "disable"]),
    ("delete_tacacs_source_address", ("_",), "delete", ["system", "login", "tacacs", "source-address"]),
    ("delete_tacacs_timeout", ("_",), "delete", ["system", "login", "tacacs", "timeout"]),
    ("delete_tacacs_vrf", ("_",), "delete", ["system", "login", "tacacs", "vrf"]),
    ("delete_task_crontab_spec", ("backup",), "delete", ["system", "task-scheduler", "task", "backup", "crontab-spec"]),
    ("delete_task_executable_arguments", ("backup",), "delete", ["system", "task-scheduler", "task", "backup", "executable", "arguments"]),
    ("delete_task_executable_path", ("backup",), "delete", ["system", "task-scheduler", "task", "backup", "executable", "path"]),
    ("delete_task_interval", ("backup",), "delete", ["system", "task-scheduler", "task", "backup", "interval"]),
    ("delete_task_scheduler_task", ("backup",), "delete", ["system", "task-scheduler", "task", "backup"]),
    ("delete_time_zone", (), "delete", ["system", "time-zone"]),
    ("delete_update_check_auto_check", ("_",), "delete", ["system", "update-check", "auto-check"]),
    ("delete_update_check_url", ("_",), "delete", ["system", "update-check", "url"]),
    ("delete_user_public_key", ("alice", "laptop"), "delete", ["system", "login", "user", "alice", "authentication", "public-keys", "laptop"]),
    ("set_acceleration_qat", ("_",), "set", ["system", "acceleration", "qat"]),
    ("set_commit_revisions", ("100",), "set", ["system", "config-management", "commit-revisions", "100"]),
    ("set_conntrack_expect_table_size", ("2048",), "set", ["system", "conntrack", "expect-table-size", "2048"]),
    ("set_conntrack_flow_accounting", ("_",), "set", ["system", "conntrack", "flow-accounting"]),
    ("set_conntrack_hash_size", ("32768",), "set", ["system", "conntrack", "hash-size", "32768"]),
    ("set_conntrack_ignore_rule", ("ipv4", "10"), "set", ["system", "conntrack", "ignore", "ipv4", "rule", "10"]),
    ("set_conntrack_ignore_rule_description", ("ipv4", "10", "skip mgmt"), "set", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "description", "skip mgmt"]),
    ("set_conntrack_ignore_rule_dst_address", ("ipv4", "10", "198.51.100.7"), "set", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "destination", "address", "198.51.100.7"]),
    ("set_conntrack_ignore_rule_dst_port", ("ipv4", "10", "443"), "set", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "destination", "port", "443"]),
    ("set_conntrack_ignore_rule_inbound_interface", ("ipv4", "10", "eth0"), "set", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "inbound-interface", "eth0"]),
    ("set_conntrack_ignore_rule_protocol", ("ipv4", "10", "tcp"), "set", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "protocol", "tcp"]),
    ("set_conntrack_ignore_rule_src_address", ("ipv4", "10", "192.0.2.0/24"), "set", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "source", "address", "192.0.2.0/24"]),
    ("set_conntrack_ignore_rule_src_port", ("ipv4", "10", "1024"), "set", ["system", "conntrack", "ignore", "ipv4", "rule", "10", "source", "port", "1024"]),
    ("set_conntrack_log_event", ("new", "tcp"), "set", ["system", "conntrack", "log", "event", "new", "tcp"]),
    ("set_conntrack_log_level", ("_", "info"), "set", ["system", "conntrack", "log", "log-level", "info"]),
    ("set_conntrack_log_queue_size", ("_", "4096"), "set", ["system", "conntrack", "log", "queue-size", "4096"]),
    ("set_conntrack_log_timestamp", ("_",), "set", ["system", "conntrack", "log", "timestamp"]),
    ("set_conntrack_table_size", ("262144",), "set", ["system", "conntrack", "table-size", "262144"]),
    ("set_conntrack_tcp_half_open", ("512",), "set", ["system", "conntrack", "tcp", "half-open-connections", "512"]),
    ("set_conntrack_tcp_loose", ("enable",), "set", ["system", "conntrack", "tcp", "loose", "enable"]),
    ("set_conntrack_tcp_max_retrans", ("3",), "set", ["system", "conntrack", "tcp", "max-retrans", "3"]),
    ("set_conntrack_timeout_custom_rule", ("ipv4", "10"), "set", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10"]),
    ("set_conntrack_timeout_custom_rule_description", ("ipv4", "10", "skip mgmt"), "set", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "description", "skip mgmt"]),
    ("set_conntrack_timeout_custom_rule_dst_address", ("ipv4", "10", "198.51.100.0/24"), "set", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "destination", "address", "198.51.100.0/24"]),
    ("set_conntrack_timeout_custom_rule_dst_port", ("ipv4", "10", "443"), "set", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "destination", "port", "443"]),
    ("set_conntrack_timeout_custom_rule_inbound_interface", ("ipv4", "10", "eth0"), "set", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "inbound-interface", "eth0"]),
    ("set_conntrack_timeout_custom_rule_src_address", ("ipv4", "10", "192.0.2.0/24"), "set", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "source", "address", "192.0.2.0/24"]),
    ("set_conntrack_timeout_custom_rule_src_port", ("ipv4", "10", "1024"), "set", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "source", "port", "1024"]),
    ("set_conntrack_timeout_custom_rule_tcp_state", ("ipv4", "10", "established", "7200"), "set", ["system", "conntrack", "timeout", "custom", "ipv4", "rule", "10", "protocol", "tcp", "established", "7200"]),
    ("set_conntrack_timeout_custom_rule_udp_state", ("ipv6", "10", "unreplied", "30"), "set", ["system", "conntrack", "timeout", "custom", "ipv6", "rule", "10", "protocol", "udp", "unreplied", "30"]),
    ("set_console_powersave", (), "set", ["system", "console", "powersave"]),
    ("set_console_speed", ("ttyS0", "115200"), "set", ["system", "console", "device", "ttyS0", "speed", "115200"]),
    ("set_domain_name", ("example.net",), "set", ["system", "domain-name", "example.net"]),
    ("set_flow_accounting_enable_egress", ("_",), "set", ["system", "flow-accounting", "enable-egress"]),
    ("set_flow_accounting_netflow_engine_id", ("_", "100"), "set", ["system", "flow-accounting", "netflow", "engine-id", "100"]),
    ("set_flow_accounting_netflow_max_flows", ("_", "50000"), "set", ["system", "flow-accounting", "netflow", "max-flows", "50000"]),
    ("set_flow_accounting_netflow_sampling_rate", ("_", "1024"), "set", ["system", "flow-accounting", "netflow", "sampling-rate", "1024"]),
    ("set_flow_accounting_netflow_server", ("192.0.2.40",), "set", ["system", "flow-accounting", "netflow", "server", "192.0.2.40"]),
    ("set_flow_accounting_netflow_server_port", ("192.0.2.40", "2055"), "set", ["system", "flow-accounting", "netflow", "server", "192.0.2.40", "port", "2055"]),
    ("set_flow_accounting_netflow_version", ("_", "9"), "set", ["system", "flow-accounting", "netflow", "version", "9"]),
    ("set_flow_accounting_vrf", ("_", "MGMT"), "set", ["system", "flow-accounting", "vrf", "MGMT"]),
    ("set_frr_bmp", ("_",), "set", ["system", "frr", "bmp"]),
    ("set_frr_descriptors", ("_", "4096"), "set", ["system", "frr", "descriptors", "4096"]),
    ("set_frr_irdp", ("_",), "set", ["system", "frr", "irdp"]),
    ("set_frr_snmp_daemon", ("bgpd",), "set", ["system", "frr", "snmp", "bgpd"]),
    ("set_hostname", ("edge1",), "set", ["system", "host-name", "edge1"]),
    ("set_ip_arp_table_size", ("_", "4096"), "set", ["system", "ip", "arp", "table-size", "4096"]),
    ("set_ip_disable_forwarding", ("_",), "set", ["system", "ip", "disable-forwarding"]),
    ("set_ip_import_table", ("_", "100"), "set", ["system", "ip", "import-table", "100"]),
    ("set_ip_multipath_ignore_unreachable", ("_",), "set", ["system", "ip", "multipath", "ignore-unreachable-nexthops"]),
    ("set_ip_multipath_layer4_hashing", ("_",), "set", ["system", "ip", "multipath", "layer4-hashing"]),
    ("set_ip_nht_no_resolve_via_default", ("_",), "set", ["system", "ip", "nht", "no-resolve-via-default"]),
    ("set_ip_tcp_mss_base", ("_", "1024"), "set", ["system", "ip", "tcp", "mss", "base", "1024"]),
    ("set_ip_tcp_mss_floor", ("_", "536"), "set", ["system", "ip", "tcp", "mss", "floor", "536"]),
    ("set_ip_tcp_mss_probing", ("_", "on-icmp-black-hole"), "set", ["system", "ip", "tcp", "mss", "probing", "on-icmp-black-hole"]),
    ("set_ipv6_disable_forwarding", ("_",), "set", ["system", "ipv6", "disable-forwarding"]),
    ("set_ipv6_multipath_layer4_hashing", ("_",), "set", ["system", "ipv6", "multipath", "layer4-hashing"]),
    ("set_ipv6_neighbor_table_size", ("_", "8192"), "set", ["system", "ipv6", "neighbor", "table-size", "8192"]),
    ("set_ipv6_nht_no_resolve_via_default", ("_",), "set", ["system", "ipv6", "nht", "no-resolve-via-default"]),
    ("set_ipv6_strict_dad", ("_",), "set", ["system", "ipv6", "strict-dad"]),
    ("set_lcd_device", ("_", "ttyS1"), "set", ["system", "lcd", "device", "ttyS1"]),
    ("set_lcd_model", ("_", "cfa-533"), "set", ["system", "lcd", "model", "cfa-533"]),
    ("set_login_timeout", ("600",), "set", ["system", "login", "timeout", "600"]),
    ("set_login_user", ("alice",), "set", ["system", "login", "user", "alice"]),
    ("set_logrotate_atop_max_size", ("_", "10"), "set", ["system", "logs", "logrotate", "atop", "max-size", "10"]),
    ("set_logrotate_atop_rotate", ("_", "5"), "set", ["system", "logs", "logrotate", "atop", "rotate", "5"]),
    ("set_logrotate_messages_max_size", ("_", "20"), "set", ["system", "logs", "logrotate", "messages", "max-size", "20"]),
    ("set_logrotate_messages_rotate", ("_", "7"), "set", ["system", "logs", "logrotate", "messages", "rotate", "7"]),
    ("set_max_login_session", ("20",), "set", ["system", "login", "max-login-session", "20"]),
    ("set_option_ctrl_alt_delete", ("_", "ignore"), "set", ["system", "option", "ctrl-alt-delete", "ignore"]),
    ("set_option_disable_usb_autosuspend", ("_",), "set", ["system", "option", "disable-usb-autosuspend"]),
    ("set_option_http_client_source_address", ("_", "192.0.2.1"), "set", ["system", "option", "http-client", "source-address", "192.0.2.1"]),
    ("set_option_http_client_source_interface", ("_", "eth0"), "set", ["system", "option", "http-client", "source-interface", "eth0"]),
    ("set_option_kernel_amd_pstate_driver", ("_", "active"), "set", ["system", "option", "kernel", "amd-pstate-driver", "active"]),
    ("set_option_kernel_debug_wireguard", ("_",), "set", ["system", "option", "kernel", "debug", "wireguard"]),
    ("set_option_kernel_disable_mitigations", ("_",), "set", ["system", "option", "kernel", "disable-mitigations"]),
    ("set_option_kernel_disable_power_saving", ("_",), "set", ["system", "option", "kernel", "disable-power-saving"]),
    ("set_option_kernel_quiet", ("_",), "set", ["system", "option", "kernel", "quiet"]),
    ("set_option_keyboard_layout", ("_", "us"), "set", ["system", "option", "keyboard-layout", "us"]),
    ("set_option_reboot_on_panic", ("_",), "set", ["system", "option", "reboot-on-panic"]),
    ("set_option_root_partition_auto_resize", ("_",), "set", ["system", "option", "root-partition-auto-resize"]),
    ("set_option_ssh_client_source_address", ("_", "192.0.2.1"), "set", ["system", "option", "ssh-client", "source-address", "192.0.2.1"]),
    ("set_option_ssh_client_source_interface", ("_", "eth0"), "set", ["system", "option", "ssh-client", "source-interface", "eth0"]),
    ("set_option_startup_beep", ("_",), "set", ["system", "option", "startup-beep"]),
    ("set_option_time_format", ("_", "24-hour"), "set", ["system", "option", "time-format", "24-hour"]),
    ("set_post_login_banner", ("Authorized use only",), "set", ["system", "login", "banner", "post-login", "Authorized use only"]),
    ("set_pre_login_banner", ("Authorized use only",), "set", ["system", "login", "banner", "pre-login", "Authorized use only"]),
    ("set_proxy_password", ("_", "proxypass"), "set", ["system", "proxy", "password", "proxypass"]),
    ("set_proxy_port", ("_", "3128"), "set", ["system", "proxy", "port", "3128"]),
    ("set_proxy_url", ("_", "http://proxy.example.net"), "set", ["system", "proxy", "url", "http://proxy.example.net"]),
    ("set_proxy_username", ("_", "proxyuser"), "set", ["system", "proxy", "username", "proxyuser"]),
    ("set_radius_security_mode", ("_", "mandatory"), "set", ["system", "login", "radius", "security-mode", "mandatory"]),
    ("set_radius_server", ("192.0.2.20",), "set", ["system", "login", "radius", "server", "192.0.2.20"]),
    ("set_radius_server_disable", ("192.0.2.20",), "set", ["system", "login", "radius", "server", "192.0.2.20", "disable"]),
    ("set_radius_server_key", ("192.0.2.20", "s3cret"), "set", ["system", "login", "radius", "server", "192.0.2.20", "key", "s3cret"]),
    ("set_radius_server_port", ("192.0.2.20", "1812"), "set", ["system", "login", "radius", "server", "192.0.2.20", "port", "1812"]),
    ("set_radius_server_priority", ("192.0.2.20", "10"), "set", ["system", "login", "radius", "server", "192.0.2.20", "priority", "10"]),
    ("set_radius_server_timeout", ("192.0.2.20", "5"), "set", ["system", "login", "radius", "server", "192.0.2.20", "timeout", "5"]),
    ("set_radius_source_address", ("_", "192.0.2.1"), "set", ["system", "login", "radius", "source-address", "192.0.2.1"]),
    ("set_radius_vrf", ("_", "MGMT"), "set", ["system", "login", "radius", "vrf", "MGMT"]),
    ("set_sflow_agent_interface", ("_", "eth0"), "set", ["system", "sflow", "agent-interface", "eth0"]),
    ("set_sflow_drop_monitor_limit", ("_", "100"), "set", ["system", "sflow", "drop-monitor-limit", "100"]),
    ("set_sflow_interface", ("eth0",), "set", ["system", "sflow", "interface", "eth0"]),
    ("set_sflow_polling", ("_", "30"), "set", ["system", "sflow", "polling", "30"]),
    ("set_sflow_vrf", ("_", "MGMT"), "set", ["system", "sflow", "vrf", "MGMT"]),
    ("set_static_host", ("gw.example.net", "192.0.2.1"), "set", ["system", "static-host-mapping", "host-name", "gw.example.net", "inet", "192.0.2.1"]),
    ("set_sysctl_parameter", ("net.ipv4.tcp_syncookies", "1"), "set", ["system", "sysctl", "parameter", "net.ipv4.tcp_syncookies", "value", "1"]),
    ("set_syslog_console_facility", ("kern", "warning"), "set", ["system", "syslog", "console", "facility", "kern", "level", "warning"]),
    ("set_tacacs_security_mode", ("_", "mandatory"), "set", ["system", "login", "tacacs", "security-mode", "mandatory"]),
    ("set_tacacs_server", ("192.0.2.30",), "set", ["system", "login", "tacacs", "server", "192.0.2.30"]),
    ("set_tacacs_server_disable", ("192.0.2.30",), "set", ["system", "login", "tacacs", "server", "192.0.2.30", "disable"]),
    ("set_tacacs_server_key", ("192.0.2.30", "s3cret"), "set", ["system", "login", "tacacs", "server", "192.0.2.30", "key", "s3cret"]),
    ("set_tacacs_server_port", ("192.0.2.30", "49"), "set", ["system", "login", "tacacs", "server", "192.0.2.30", "port", "49"]),
    ("set_tacacs_source_address", ("_", "192.0.2.1"), "set", ["system", "login", "tacacs", "source-address", "192.0.2.1"]),
    ("set_tacacs_timeout", ("_", "8"), "set", ["system", "login", "tacacs", "timeout", "8"]),
    ("set_tacacs_vrf", ("_", "MGMT"), "set", ["system", "login", "tacacs", "vrf", "MGMT"]),
    ("set_task_crontab_spec", ("backup", "0 2 * * *"), "set", ["system", "task-scheduler", "task", "backup", "crontab-spec", "0 2 * * *"]),
    ("set_task_executable_arguments", ("backup", "--full"), "set", ["system", "task-scheduler", "task", "backup", "executable", "arguments", "--full"]),
    ("set_task_executable_path", ("backup", "/config/scripts/backup.sh"), "set", ["system", "task-scheduler", "task", "backup", "executable", "path", "/config/scripts/backup.sh"]),
    ("set_task_interval", ("backup", "5m"), "set", ["system", "task-scheduler", "task", "backup", "interval", "5m"]),
    ("set_task_scheduler_task", ("backup",), "set", ["system", "task-scheduler", "task", "backup"]),
    ("set_time_zone", ("Europe/Amsterdam",), "set", ["system", "time-zone", "Europe/Amsterdam"]),
    ("set_update_check_auto_check", ("_",), "set", ["system", "update-check", "auto-check"]),
    ("set_update_check_url", ("_", "https://example.net/version.json"), "set", ["system", "update-check", "url", "https://example.net/version.json"]),
    ("set_user_encrypted_password", ("alice", "$6$salt$hash"), "set", ["system", "login", "user", "alice", "authentication", "encrypted-password", "$6$salt$hash"]),
    ("set_user_full_name", ("alice", "Alice Example"), "set", ["system", "login", "user", "alice", "full-name", "Alice Example"]),
    ("set_user_plaintext_password", ("alice", "S3cret-pass"), "set", ["system", "login", "user", "alice", "authentication", "plaintext-password", "S3cret-pass"]),
    ("set_user_public_key", ("alice", "laptop", "AAAAC3NzaC1lZDI1NTE5AAAAIGtest"), "set", ["system", "login", "user", "alice", "authentication", "public-keys", "laptop", "key", "AAAAC3NzaC1lZDI1NTE5AAAAIGtest"]),
    ("set_user_public_key_type", ("alice", "laptop", "ssh-ed25519"), "set", ["system", "login", "user", "alice", "authentication", "public-keys", "laptop", "type", "ssh-ed25519"]),
]

V14_CASES = [
    ("delete_conntrack_timeout_icmp", ("_",), "delete", ["system", "conntrack", "timeout", "icmp"]),
    ("delete_conntrack_timeout_other", ("_",), "delete", ["system", "conntrack", "timeout", "other"]),
    ("delete_conntrack_timeout_tcp", ("established",), "delete", ["system", "conntrack", "timeout", "tcp", "established"]),
    ("delete_conntrack_timeout_udp", ("stream",), "delete", ["system", "conntrack", "timeout", "udp", "stream"]),
    ("delete_flow_accounting_interface", ("eth0",), "delete", ["system", "flow-accounting", "interface", "eth0"]),
    ("delete_flow_accounting_netflow_source_address", ("_",), "delete", ["system", "flow-accounting", "netflow", "source-address"]),
    ("delete_sflow_agent_address", ("_",), "delete", ["system", "flow-accounting", "sflow", "agent-address"]),
    ("delete_sflow_sampling_rate", ("_",), "delete", ["system", "flow-accounting", "sflow", "sampling-rate"]),
    ("delete_sflow_server", ("192.0.2.8",), "delete", ["system", "flow-accounting", "sflow", "server", "192.0.2.8"]),
    ("delete_syslog_file", ("router.log",), "delete", ["system", "syslog", "file", "router.log"]),
    ("delete_syslog_local", (), "delete", ["system", "syslog", "global"]),
    ("delete_syslog_local_facility", ("kern",), "delete", ["system", "syslog", "global", "facility", "kern"]),
    ("delete_syslog_marker_interval", ("_",), "delete", ["system", "syslog", "global", "marker", "interval"]),
    ("delete_syslog_preserve_fqdn", (), "delete", ["system", "syslog", "global", "preserve-fqdn"]),
    ("delete_syslog_remote", ("192.0.2.10",), "delete", ["system", "syslog", "host", "192.0.2.10"]),
    ("delete_syslog_remote_format_include_timezone", ("192.0.2.10",), "delete", ["system", "syslog", "host", "192.0.2.10", "format", "include-timezone"]),
    ("delete_syslog_remote_format_octet_counted", ("192.0.2.10",), "delete", ["system", "syslog", "host", "192.0.2.10", "format", "octet-counted"]),
    ("delete_syslog_user", ("alice",), "delete", ["system", "syslog", "user", "alice"]),
    ("set_conntrack_timeout_icmp", ("_", "60"), "set", ["system", "conntrack", "timeout", "icmp", "60"]),
    ("set_conntrack_timeout_other", ("_", "60"), "set", ["system", "conntrack", "timeout", "other", "60"]),
    ("set_conntrack_timeout_tcp", ("established", "60"), "set", ["system", "conntrack", "timeout", "tcp", "established", "60"]),
    ("set_conntrack_timeout_udp", ("stream", "180"), "set", ["system", "conntrack", "timeout", "udp", "stream", "180"]),
    ("set_flow_accounting_interface", ("eth0",), "set", ["system", "flow-accounting", "interface", "eth0"]),
    ("set_flow_accounting_netflow_source_address", ("_", "192.0.2.1"), "set", ["system", "flow-accounting", "netflow", "source-address", "192.0.2.1"]),
    ("set_sflow_agent_address", ("_", "192.0.2.1"), "set", ["system", "flow-accounting", "sflow", "agent-address", "192.0.2.1"]),
    ("set_sflow_sampling_rate", ("_", "1024"), "set", ["system", "flow-accounting", "sflow", "sampling-rate", "1024"]),
    ("set_sflow_server", ("192.0.2.8",), "set", ["system", "flow-accounting", "sflow", "server", "192.0.2.8"]),
    ("set_sflow_server_port", ("192.0.2.8", "6343"), "set", ["system", "flow-accounting", "sflow", "server", "192.0.2.8", "port", "6343"]),
    ("set_syslog_file_facility", ("router.log", "kern", "warning"), "set", ["system", "syslog", "file", "router.log", "facility", "kern", "level", "warning"]),
    ("set_syslog_local_facility", ("kern", "warning"), "set", ["system", "syslog", "global", "facility", "kern", "level", "warning"]),
    ("set_syslog_marker_interval", ("_", "1200"), "set", ["system", "syslog", "global", "marker", "interval", "1200"]),
    ("set_syslog_preserve_fqdn", (), "set", ["system", "syslog", "global", "preserve-fqdn"]),
    ("set_syslog_remote_facility", ("192.0.2.10", "kern", "warning"), "set", ["system", "syslog", "host", "192.0.2.10", "facility", "kern", "level", "warning"]),
    ("set_syslog_remote_format_include_timezone", ("192.0.2.10",), "set", ["system", "syslog", "host", "192.0.2.10", "format", "include-timezone"]),
    ("set_syslog_remote_format_octet_counted", ("192.0.2.10",), "set", ["system", "syslog", "host", "192.0.2.10", "format", "octet-counted"]),
    ("set_syslog_remote_port", ("192.0.2.10", "6514"), "set", ["system", "syslog", "host", "192.0.2.10", "port", "6514"]),
    ("set_syslog_user_facility", ("alice", "kern", "warning"), "set", ["system", "syslog", "user", "alice", "facility", "kern", "level", "warning"]),
]

V15_CASES = [
    ("delete_flow_accounting_interface", ("eth0",), "delete", ["system", "flow-accounting", "netflow", "interface", "eth0"]),
    ("delete_frr_profile", (), "delete", ["system", "frr", "profile"]),
    ("delete_operator_group", ("noc",), "delete", ["system", "login", "operator-group", "noc"]),
    ("delete_option_kernel_cpu_disable_nmi_watchdog", ("_",), "delete", ["system", "option", "kernel", "cpu", "disable-nmi-watchdog"]),
    ("delete_option_kernel_cpu_isolate", ("_",), "delete", ["system", "option", "kernel", "cpu", "isolate-cpus"]),
    ("delete_option_kernel_cpu_nohz_full", ("_",), "delete", ["system", "option", "kernel", "cpu", "nohz-full"]),
    ("delete_option_kernel_cpu_rcu_no_cbs", ("_",), "delete", ["system", "option", "kernel", "cpu", "rcu-no-cbs"]),
    ("delete_option_kernel_disable_hpet", ("_",), "delete", ["system", "option", "kernel", "disable-hpet"]),
    ("delete_option_kernel_disable_mce", ("_",), "delete", ["system", "option", "kernel", "disable-mce"]),
    ("delete_option_kernel_disable_softlockup", ("_",), "delete", ["system", "option", "kernel", "disable-softlockup"]),
    ("delete_option_kernel_memory_default_hugepage_size", ("_",), "delete", ["system", "option", "kernel", "memory", "default-hugepage-size"]),
    ("delete_option_kernel_memory_disable_numa_balancing", ("_",), "delete", ["system", "option", "kernel", "memory", "disable-numa-balancing"]),
    ("delete_option_kernel_memory_hugepage_size", ("_",), "delete", ["system", "option", "kernel", "memory", "hugepage-size"]),
    ("delete_option_reboot_on_upgrade_failure", ("_",), "delete", ["system", "option", "reboot-on-upgrade-failure"]),
    ("delete_option_resource_limits_max_map_count", ("_",), "delete", ["system", "option", "resource-limits", "max-map-count"]),
    ("delete_option_resource_limits_shmmax", ("_",), "delete", ["system", "option", "resource-limits", "shmmax"]),
    ("delete_sflow_agent_address", ("_",), "delete", ["system", "sflow", "agent-address"]),
    ("delete_sflow_enable_egress", ("_",), "delete", ["system", "sflow", "enable-egress"]),
    ("delete_sflow_sampling_rate", ("_",), "delete", ["system", "sflow", "sampling-rate"]),
    ("delete_sflow_server", ("192.0.2.8",), "delete", ["system", "sflow", "server", "192.0.2.8"]),
    ("delete_syslog_local", (), "delete", ["system", "syslog", "local"]),
    ("delete_syslog_local_facility", ("kern",), "delete", ["system", "syslog", "local", "facility", "kern"]),
    ("delete_syslog_marker_disable", ("_",), "delete", ["system", "syslog", "marker", "disable"]),
    ("delete_syslog_marker_interval", ("_",), "delete", ["system", "syslog", "marker", "interval"]),
    ("delete_syslog_preserve_fqdn", (), "delete", ["system", "syslog", "preserve-fqdn"]),
    ("delete_syslog_remote", ("192.0.2.10",), "delete", ["system", "syslog", "remote", "192.0.2.10"]),
    ("delete_syslog_remote_format_include_timezone", ("192.0.2.10",), "delete", ["system", "syslog", "remote", "192.0.2.10", "format", "include-timezone"]),
    ("delete_syslog_remote_format_octet_counted", ("192.0.2.10",), "delete", ["system", "syslog", "remote", "192.0.2.10", "format", "octet-counted"]),
    ("delete_watchdog_timeout", (), "delete", ["system", "watchdog", "timeout"]),
    ("delete_wireless_country_code", (), "delete", ["system", "wireless", "country-code"]),
    ("set_flow_accounting_interface", ("eth0",), "set", ["system", "flow-accounting", "netflow", "interface", "eth0"]),
    ("set_flow_accounting_netflow_active_timeout", ("_", "1800"), "set", ["system", "flow-accounting", "netflow", "active-timeout", "1800"]),
    ("set_flow_accounting_netflow_inactive_timeout", ("_", "15"), "set", ["system", "flow-accounting", "netflow", "inactive-timeout", "15"]),
    ("set_flow_accounting_netflow_server_source_address", ("192.0.2.40", "192.0.2.1"), "set", ["system", "flow-accounting", "netflow", "server", "192.0.2.40", "source-address", "192.0.2.1"]),
    ("set_flow_accounting_netflow_server_source_interface", ("192.0.2.40", "eth0"), "set", ["system", "flow-accounting", "netflow", "server", "192.0.2.40", "source-interface", "eth0"]),
    ("set_frr_profile", ("datacenter",), "set", ["system", "frr", "profile", "datacenter"]),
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
    ("set_option_kernel_memory_hugepage_size", ("_", "1G"), "set", ["system", "option", "kernel", "memory", "hugepage-size", "1G"]),
    ("set_option_reboot_on_upgrade_failure", ("_", "10"), "set", ["system", "option", "reboot-on-upgrade-failure", "10"]),
    ("set_option_resource_limits_max_map_count", ("_", "262144"), "set", ["system", "option", "resource-limits", "max-map-count", "262144"]),
    ("set_option_resource_limits_shmmax", ("_", "8589934592"), "set", ["system", "option", "resource-limits", "shmmax", "8589934592"]),
    ("set_sflow_agent_address", ("_", "192.0.2.1"), "set", ["system", "sflow", "agent-address", "192.0.2.1"]),
    ("set_sflow_enable_egress", ("_",), "set", ["system", "sflow", "enable-egress"]),
    ("set_sflow_sampling_rate", ("_", "1024"), "set", ["system", "sflow", "sampling-rate", "1024"]),
    ("set_sflow_server", ("192.0.2.8",), "set", ["system", "sflow", "server", "192.0.2.8"]),
    ("set_sflow_server_port", ("192.0.2.8", "6343"), "set", ["system", "sflow", "server", "192.0.2.8", "port", "6343"]),
    ("set_syslog_local_facility", ("kern", "warning"), "set", ["system", "syslog", "local", "facility", "kern", "level", "warning"]),
    ("set_syslog_marker_disable", ("_",), "set", ["system", "syslog", "marker", "disable"]),
    ("set_syslog_marker_interval", ("_", "1200"), "set", ["system", "syslog", "marker", "interval", "1200"]),
    ("set_syslog_preserve_fqdn", (), "set", ["system", "syslog", "preserve-fqdn"]),
    ("set_syslog_remote_facility", ("192.0.2.10", "kern", "warning"), "set", ["system", "syslog", "remote", "192.0.2.10", "facility", "kern", "level", "warning"]),
    ("set_syslog_remote_format_include_timezone", ("192.0.2.10",), "set", ["system", "syslog", "remote", "192.0.2.10", "format", "include-timezone"]),
    ("set_syslog_remote_format_octet_counted", ("192.0.2.10",), "set", ["system", "syslog", "remote", "192.0.2.10", "format", "octet-counted"]),
    ("set_syslog_remote_port", ("192.0.2.10", "6514"), "set", ["system", "syslog", "remote", "192.0.2.10", "port", "6514"]),
    ("set_watchdog_module", ("softdog",), "set", ["system", "watchdog", "module", "softdog"]),
    ("set_watchdog_reboot_timeout", ("120",), "set", ["system", "watchdog", "reboot-timeout", "120"]),
    ("set_watchdog_shutdown_timeout", ("90",), "set", ["system", "watchdog", "shutdown-timeout", "90"]),
    ("set_watchdog_timeout", ("30",), "set", ["system", "watchdog", "timeout", "30"]),
    ("set_wireless_country_code", ("nl",), "set", ["system", "wireless", "country-code", "nl"]),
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


def test_a_leaf_in_both_version_lists_has_a_different_path_per_version():
    v14 = {case[0]: case[3] for case in V14_CASES}
    v15 = {case[0]: case[3] for case in V15_CASES}
    moved = sorted(set(v14) & set(v15))
    assert "set_syslog_local_facility" in moved
    assert "set_flow_accounting_interface" in moved
    assert "set_sflow_server" in moved
    for method in moved:
        assert v14[method] != v15[method], method


def test_every_builder_op_has_a_golden_row():
    ops = {
        name
        for name, _ in inspect.getmembers(SystemBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_", "add_")) and name not in ("add_set", "add_delete")
    }
    assert ops == {case[0] for case in COMMON_CASES + V14_CASES + V15_CASES}


def test_a_row_is_in_the_common_list_or_in_a_version_list_never_both():
    common = {case[0] for case in COMMON_CASES}
    assert not common & {case[0] for case in V14_CASES + V15_CASES}


def test_every_path_starts_at_system():
    for case in COMMON_CASES + V14_CASES + V15_CASES:
        assert case[3][0] == "system", case[0]


# Sets whose argument is a child node or a tag with a fixed lab list.
BAD_VALUES = [
    ("add_conntrack_module", ("gre",)),
    ("set_conntrack_tcp_loose", ("on",)),
    ("set_conntrack_log_event", ("drop", "tcp")),
    ("set_conntrack_log_event", ("new", "sctp")),
    ("set_conntrack_log_level", ("_", "warning")),
    ("set_conntrack_ignore_rule", ("ip", "10")),
    ("delete_conntrack_ignore_rule", ("ip", "10")),
    ("set_conntrack_ignore_rule_protocol", ("inet", "10", "tcp")),
    ("set_conntrack_timeout_custom_rule", ("ip", "10")),
    ("delete_conntrack_timeout_custom_rule", ("ip", "10")),
    ("set_conntrack_timeout_custom_rule_tcp_state", ("ipv4", "10", "open", "60")),
    ("set_conntrack_timeout_custom_rule_udp_state", ("ipv4", "10", "stream", "60")),
    ("set_frr_snmp_daemon", ("staticd",)),
    ("set_ip_tcp_mss_probing", ("_", "always")),
    ("set_syslog_local_facility", ("security", "info")),
    ("set_syslog_local_facility", ("kern", "verbose")),
    ("set_syslog_remote_facility", ("192.0.2.10", "protocols", "info")),
    ("set_syslog_console_facility", ("kern", "trace")),
]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("method, args", BAD_VALUES)
def test_a_value_outside_the_lab_list_is_rejected(version, method, args):
    builder = SystemBatchBuilder(version=version)
    with pytest.raises(ValueError, match="Invalid "):
        getattr(builder, method)(*args)
    assert builder.is_empty()


def test_version_lists_reject_the_other_versions_values():
    with pytest.raises(ValueError, match="Invalid conntrack module: rtsp"):
        SystemBatchBuilder(version="1.4").add_conntrack_module("rtsp")
    assert _run("1.5", "add_conntrack_module", ("rtsp",)) == [("set", ["system", "conntrack", "modules", "rtsp"])]
    with pytest.raises(ValueError, match="Invalid conntrack udp state: replied"):
        SystemBatchBuilder(version="1.4").set_conntrack_timeout_udp("replied", "30")
    with pytest.raises(ValueError, match="Invalid conntrack tcp state"):
        SystemBatchBuilder(version="1.4").set_conntrack_timeout_tcp("open", "30")
    with pytest.raises(ValueError, match="Invalid FRR profile: traditional-with-members"):
        SystemBatchBuilder(version="1.5").set_frr_profile("traditional-with-members")
    with pytest.raises(ValueError, match="Invalid syslog facility"):
        SystemBatchBuilder(version="1.4").set_syslog_file_facility("router.log", "security", "info")


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_a_stale_value_stays_deletable(version):
    assert _run(version, "delete_conntrack_module", ("gre",)) == [
        ("delete", ["system", "conntrack", "modules", "gre"])
    ]
    assert _run(version, "delete_frr_snmp_daemon", ("staticd",)) == [
        ("delete", ["system", "frr", "snmp", "staticd"])
    ]
    assert _run(version, "delete_syslog_console_facility", ("security",)) == [
        ("delete", ["system", "syslog", "console", "facility", "security"])
    ]
    assert _run(version, "delete_conntrack_log_event", ("drop", "sctp")) == [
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
    ],
)
def test_ops_for_paths_no_lab_has_are_gone(method):
    """``system frr bmp target`` and ``system proxy no-proxy`` exist on neither lab."""
    assert not hasattr(SystemBatchBuilder, method)


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_domain_search_is_a_multi_leaf(version):
    """Both labs have ``system domain-search <domain>``, with no ``domain`` node."""
    assert _run(version, "add_domain_search", ("example.net",)) == [
        ("set", ["system", "domain-search", "example.net"])
    ]


def test_typed_leaves_carry_their_value():
    """``ip tcp mss probing`` and ``option reboot-on-upgrade-failure`` are value leaves."""
    assert inspect.signature(SystemBatchBuilder.set_ip_tcp_mss_probing).parameters.keys() >= {"mode"}
    assert inspect.signature(SystemBatchBuilder.set_option_reboot_on_upgrade_failure).parameters.keys() >= {
        "minutes"
    }
    with pytest.raises(TypeError):
        getattr(SystemBatchBuilder(version="1.5"), "set_option_reboot_on_upgrade_failure")("_")
