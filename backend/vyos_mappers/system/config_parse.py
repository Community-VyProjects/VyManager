"""Read-model for system config.

Mappers own VyOS tree shape. Routers call parse_config and do not rebuild
the tree. Keys that sit in a different place per version come from the
mapper's class constants and ``versioned_nodes()``, never from the version
string.

Every leaf a builder op writes is returned under a stable key, so a screen
can show it and diff an edit against it, except secrets and key material:
RADIUS and TACACS server keys, user passwords (``has_password`` instead) and
SSH public-key bodies (the key name, type and options only) are never
returned; the optional proxy password and a user's one-time password key come
back as ``MASKED_SECRET`` when set, and a commit-archive location with a
password comes back masked (``scheme://user:***@host/path``). A flag leaf is key membership
(``"x" in raw``), never truthiness: a bare node parses as ``{}``.
"""

from typing import TYPE_CHECKING, Any, Dict, List, Optional, Sequence, Tuple

from ..masked_secret import mask_secret
from ..rule_tree import numbered_trees
from .archive_location import archive_locations, mask_archive_location
from .system import (
    CONNTRACK_GLOBAL_TIMEOUT_NODES,
    CONNTRACK_RULE_FAMILIES,
    CONNTRACK_RULE_UDP_STATES,
    CONNTRACK_TCP_STATES,
    FLOW_ACCOUNTING_SFLOW_NODE,
    SYSLOG_DEFAULT_LEVEL,
)

if TYPE_CHECKING:
    from .system import SystemMapper


def _as_list(val: Any) -> List[Any]:
    """A multi leaf or a node of flag children as a list (one value parses as a string)."""
    if not val:
        return []
    if isinstance(val, list):
        return val
    if isinstance(val, dict):
        return list(val.keys())
    return [val]


def _int(val: Any) -> Optional[int]:
    return int(val) if val else None


def _node(raw: Dict[str, Any], key: str) -> Dict[str, Any]:
    """A child node as a dict (empty when absent or bare)."""
    child = raw.get(key)
    return child if isinstance(child, dict) else {}


def _below(raw: Dict[str, Any], parents: Sequence[str]) -> Dict[str, Any]:
    """The node reached from ``raw`` through ``parents`` (empty when absent)."""
    for key in parents:
        raw = _node(raw, key)
    return raw


def _entries(raw: Dict[str, Any], key: str) -> Dict[str, Dict[str, Any]]:
    """The entries of a tag node, each as a dict (a bare entry parses as ``{}``)."""
    return {name: cfg if isinstance(cfg, dict) else {} for name, cfg in _node(raw, key).items()}


def parse_config(mapper: "SystemMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Normalise full VyOS config into the GET /vyos/system/config payload."""
    system_config = full_config.get("system", {}) or {}
    login_raw = _node(system_config, "login")
    return {
        "hostname": system_config.get("host-name"),
        "domain_name": system_config.get("domain-name"),
        "domain_search": _as_list(system_config.get("domain-search")),
        "name_servers": _as_list(system_config.get("name-server")),
        "time_zone": system_config.get("time-zone"),
        "performance": parse_performance_option(_node(system_config, "option")),
        "login": parse_login(system_config),
        "max_login_session": _int(login_raw.get("max-login-session")),
        "login_radius": parse_login_radius(system_config),
        "login_tacacs": parse_login_tacacs(system_config),
        "syslog": parse_syslog(system_config, mapper),
        "syslog_marker": parse_syslog_marker(system_config, mapper),
        "conntrack": parse_conntrack(system_config),
        "conntrack_log": parse_conntrack_log(system_config),
        "conntrack_ignore": parse_conntrack_ignore(system_config),
        "conntrack_global_timeouts": parse_conntrack_global_timeouts(system_config, mapper),
        "conntrack_timeout_custom": parse_conntrack_timeout_custom(system_config),
        "ip": parse_ip_settings(system_config),
        "ipv6": parse_ipv6_settings(system_config),
        "config_management": parse_config_management(system_config),
        "static_host_mapping": parse_static_host_mapping(system_config),
        "console_devices": parse_console(system_config),
        "console_powersave": "powersave" in _node(system_config, "console"),
        "sysctl_parameters": parse_sysctl(system_config),
        "watchdog": parse_watchdog(system_config),
        "wireless_country_code": _node(system_config, "wireless").get("country-code"),
        "frr": parse_frr(system_config),
        "lcd": parse_lcd(system_config),
        "logs": parse_logs(system_config),
        "options": parse_options(system_config),
        "proxy": parse_proxy(system_config),
        "flow_accounting": parse_flow_accounting(system_config, mapper),
        "sflow": parse_sflow(system_config),
        "task_scheduler": parse_task_scheduler(system_config),
        "update_check": parse_update_check(system_config),
        "acceleration": parse_acceleration(system_config),
    }


# =============================================================================
# Login
# =============================================================================


def parse_user_otp(auth: dict) -> Optional[Dict[str, Any]]:
    """The one-time password settings of a user; the key only as the mask."""
    if "otp" not in auth:
        return None
    otp_raw = _node(auth, "otp")
    return {
        "key": mask_secret(otp_raw.get("key")),
        "rate_limit": _int(otp_raw.get("rate-limit")),
        "rate_time": _int(otp_raw.get("rate-time")),
        "window_size": _int(otp_raw.get("window-size")),
    }


def parse_key_options(options: Optional[str]) -> Optional[str]:
    """Public key options as OpenSSH reads them: a double quote is stored as ``&quot;``."""
    return options.replace("&quot;", '"') if options else None


def parse_login(system_config: dict) -> Dict[str, Any]:
    login_raw = _node(system_config, "login")
    users = []
    for username, user_cfg in _entries(login_raw, "user").items():
        auth = _node(user_cfg, "authentication")
        has_password = bool(auth.get("encrypted-password") or auth.get("plaintext-password"))
        ssh_keys = [
            {
                "key_name": key_name,
                "key_type": key_cfg.get("type"),
                "options": parse_key_options(key_cfg.get("options")),
            }
            for key_name, key_cfg in _entries(auth, "public-keys").items()
        ]
        users.append(
            {
                "username": username,
                "full_name": user_cfg.get("full-name"),
                "has_password": has_password,
                "ssh_keys": ssh_keys,
                "disabled": "disable" in user_cfg,
                "home_directory": user_cfg.get("home-directory"),
                "otp": parse_user_otp(auth),
                "principals": _as_list(auth.get("principal")),
                "operator_groups": _as_list(_node(user_cfg, "operator").get("group")),
            }
        )
    banner_raw = _node(login_raw, "banner")
    operator_groups = [
        {"name": name, "allow": _as_list(_node(group_cfg, "command-policy").get("allow"))}
        for name, group_cfg in _entries(login_raw, "operator-group").items()
    ]
    return {
        "users": users,
        "timeout": _int(login_raw.get("timeout")),
        "banners": {
            "pre_login": banner_raw.get("pre-login"),
            "post_login": banner_raw.get("post-login"),
        },
        "operator_groups": operator_groups,
    }


def parse_login_radius(system_config: dict) -> Optional[Dict[str, Any]]:
    login_raw = _node(system_config, "login")
    if "radius" not in login_raw:
        return None
    radius_raw = _node(login_raw, "radius")
    servers = [
        {
            "server": server,
            "port": _int(cfg.get("port")),
            "priority": _int(cfg.get("priority")),
            "timeout": _int(cfg.get("timeout")),
            "disable": "disable" in cfg,
        }
        for server, cfg in _entries(radius_raw, "server").items()
    ]
    return {
        "servers": servers,
        "security_mode": radius_raw.get("security-mode"),
        "source_addresses": _as_list(radius_raw.get("source-address")),
        "vrf": radius_raw.get("vrf"),
    }


def parse_login_tacacs(system_config: dict) -> Optional[Dict[str, Any]]:
    login_raw = _node(system_config, "login")
    if "tacacs" not in login_raw:
        return None
    tacacs_raw = _node(login_raw, "tacacs")
    servers = [
        {"server": server, "port": _int(cfg.get("port")), "disable": "disable" in cfg}
        for server, cfg in _entries(tacacs_raw, "server").items()
    ]
    return {
        "servers": servers,
        "security_mode": tacacs_raw.get("security-mode"),
        "source_address": tacacs_raw.get("source-address"),
        "timeout": _int(tacacs_raw.get("timeout")),
        "vrf": tacacs_raw.get("vrf"),
    }


# =============================================================================
# Syslog
# =============================================================================


def parse_syslog_facilities(raw: dict) -> List[Dict[str, str]]:
    return [
        {"facility": name, "level": cfg.get("level") or SYSLOG_DEFAULT_LEVEL}
        for name, cfg in _entries(raw, "facility").items()
    ]


def parse_syslog_tls(host_cfg: dict) -> Optional[Dict[str, Any]]:
    """The TLS settings of a remote host; a bare node is TLS on with the defaults."""
    if "tls" not in host_cfg:
        return None
    tls_raw = _node(host_cfg, "tls")
    return {
        "auth_mode": tls_raw.get("auth-mode"),
        "ca_certificate": tls_raw.get("ca-certificate"),
        "certificate": tls_raw.get("certificate"),
        "permitted_peers": _as_list(tls_raw.get("permitted-peer")),
    }


def parse_syslog(system_config: dict, mapper: "SystemMapper") -> Dict[str, Any]:
    syslog_raw = _node(system_config, "syslog")
    remote_hosts = []
    for host, host_cfg in _entries(syslog_raw, mapper.SYSLOG_REMOTE).items():
        format_cfg = _node(host_cfg, "format")
        remote_hosts.append(
            {
                "host": host,
                "facilities": parse_syslog_facilities(host_cfg),
                "port": _int(host_cfg.get("port")),
                "protocol": host_cfg.get("protocol"),
                "source_address": host_cfg.get("source-address"),
                "vrf": host_cfg.get("vrf"),
                "tls": parse_syslog_tls(host_cfg),
                "format_include_timezone": "include-timezone" in format_cfg,
                "format_octet_counted": "octet-counted" in format_cfg,
            }
        )
    return {
        "local_facilities": parse_syslog_facilities(_node(syslog_raw, mapper.SYSLOG_LOCAL)),
        "preserve_fqdn": "preserve-fqdn" in _below(syslog_raw, mapper.SYSLOG_SETTINGS_PARENT),
        "remote_hosts": remote_hosts,
        "console_facilities": parse_syslog_facilities(_node(syslog_raw, "console")),
        "files": [
            {
                "filename": name,
                "facilities": parse_syslog_facilities(cfg),
                "archive_file": _int(_node(cfg, "archive").get("file")),
                "archive_size": _int(_node(cfg, "archive").get("size")),
            }
            for name, cfg in _entries(syslog_raw, "file").items()
        ],
        "users": [
            {"username": name, "facilities": parse_syslog_facilities(cfg)}
            for name, cfg in _entries(syslog_raw, "user").items()
        ],
        "vrf": syslog_raw.get("vrf"),
    }


def parse_syslog_marker(system_config: dict, mapper: "SystemMapper") -> Optional[Dict[str, Any]]:
    settings = _below(_node(system_config, "syslog"), mapper.SYSLOG_SETTINGS_PARENT)
    if "marker" not in settings:
        return None
    marker_raw = _node(settings, "marker")
    return {
        "interval": _int(marker_raw.get("interval")),
        "disabled": "disable" in marker_raw,
    }


# =============================================================================
# Conntrack
# =============================================================================


def parse_conntrack(system_config: dict) -> Dict[str, Any]:
    ct_raw = _node(system_config, "conntrack")
    tcp_raw = _node(ct_raw, "tcp")
    return {
        "modules": _as_list(ct_raw.get("modules")),
        "table_size": _int(ct_raw.get("table-size")),
        "hash_size": _int(ct_raw.get("hash-size")),
        "expect_table_size": _int(ct_raw.get("expect-table-size")),
        "tcp_loose": tcp_raw.get("loose"),
        "tcp_half_open_connections": _int(tcp_raw.get("half-open-connections")),
        "tcp_max_retrans": _int(tcp_raw.get("max-retrans")),
        "flow_accounting": "flow-accounting" in ct_raw,
    }


def parse_conntrack_log(system_config: dict) -> Optional[Dict[str, Any]]:
    ct_raw = _node(system_config, "conntrack")
    if "log" not in ct_raw:
        return None
    log_raw = _node(ct_raw, "log")
    entries = [
        {"event": event, "protocol": protocol}
        for event, protocols in _entries(log_raw, "event").items()
        for protocol in protocols
    ]
    return {
        "entries": entries,
        "level": log_raw.get("log-level"),
        "queue_size": _int(log_raw.get("queue-size")),
        "timestamp": "timestamp" in log_raw,
    }


def _rules(raw: Dict[str, Any]) -> List[Tuple[str, str, Dict[str, Any]]]:
    """``(family, rule number, rule node)`` for every rule under ``ipv4`` and ``ipv6``."""
    return [
        (family, rule_id, rule_cfg)
        for family in CONNTRACK_RULE_FAMILIES
        for rule_id, rule_cfg in numbered_trees(_entries(_node(raw, family), "rule")).items()
    ]


def _rule_match(rule_cfg: Dict[str, Any]) -> Dict[str, Any]:
    """The match leaves ignore and timeout rules share."""
    src_raw = _node(rule_cfg, "source")
    dst_raw = _node(rule_cfg, "destination")
    return {
        "description": rule_cfg.get("description"),
        "source_address": src_raw.get("address"),
        "source_port": str(src_raw["port"]) if src_raw.get("port") else None,
        "destination_address": dst_raw.get("address"),
        "destination_port": str(dst_raw["port"]) if dst_raw.get("port") else None,
        "inbound_interface": rule_cfg.get("inbound-interface"),
    }


def _tcp_flags(flags_raw: Dict[str, Any]) -> List[str]:
    """``syn`` for a flag matched as set, ``not ack`` for one matched as not set."""
    return [flag for flag in flags_raw if flag != "not"] + [f"not {flag}" for flag in _node(flags_raw, "not")]


def parse_conntrack_ignore(system_config: dict) -> List[Dict[str, Any]]:
    ignore_raw = _node(_node(system_config, "conntrack"), "ignore")
    return [
        {
            "rule_id": rule_id,
            "ip_version": family,
            "protocol": rule_cfg.get("protocol"),
            **_rule_match(rule_cfg),
            "source_groups": dict(_below(rule_cfg, ("source", "group"))),
            "destination_groups": dict(_below(rule_cfg, ("destination", "group"))),
            "tcp_flags": _tcp_flags(_below(rule_cfg, ("tcp", "flags"))),
        }
        for family, rule_id, rule_cfg in _rules(ignore_raw)
    ]


def _tcp_timeouts(tcp_raw: Dict[str, Any]) -> Dict[str, Optional[int]]:
    return {state.replace("-", "_"): _int(tcp_raw.get(state)) for state in CONNTRACK_TCP_STATES}


def _states(raw: Dict[str, Any], states: Sequence[str]) -> Dict[str, Optional[int]]:
    """Each state leaf of a ``udp`` node (the version's child names) as an int or None."""
    return {state: _int(raw.get(state)) for state in states}


def parse_conntrack_global_timeouts(system_config: dict, mapper: "SystemMapper") -> Optional[Dict[str, Any]]:
    if not mapper.versioned_nodes().intersection(CONNTRACK_GLOBAL_TIMEOUT_NODES):
        return None
    timeout_raw = _node(_node(system_config, "conntrack"), "timeout")
    icmp = timeout_raw.get("icmp")
    other = timeout_raw.get("other")
    tcp_raw = _node(timeout_raw, "tcp")
    udp_raw = _node(timeout_raw, "udp")
    if not any([icmp, other, tcp_raw, udp_raw]):
        return None
    return {
        "icmp": _int(icmp),
        "other": _int(other),
        "tcp": _tcp_timeouts(tcp_raw),
        "udp": _states(udp_raw, mapper.conntrack_timeout_udp_states()),
    }


def parse_conntrack_timeout_custom(system_config: dict) -> List[Dict[str, Any]]:
    custom_raw = _node(_node(_node(system_config, "conntrack"), "timeout"), "custom")
    rules = []
    for family, rule_id, rule_cfg in _rules(custom_raw):
        protocol_raw = _node(rule_cfg, "protocol")
        udp_raw = _node(protocol_raw, "udp")
        rules.append(
            {
                "rule_id": rule_id,
                "ip_version": family,
                **_rule_match(rule_cfg),
                "tcp": _tcp_timeouts(_node(protocol_raw, "tcp")) if "tcp" in protocol_raw else None,
                "udp": _states(udp_raw, CONNTRACK_RULE_UDP_STATES) if "udp" in protocol_raw else None,
            }
        )
    return rules


# =============================================================================
# IP / IPv6
# =============================================================================


def parse_ip_settings(system_config: dict) -> Optional[Dict[str, Any]]:
    if "ip" not in system_config:
        return None
    ip_raw = _node(system_config, "ip")
    multipath_raw = _node(ip_raw, "multipath")
    mss_raw = _node(_node(ip_raw, "tcp"), "mss")
    return {
        "arp_ndp_table_size": _int(_node(ip_raw, "arp").get("table-size")),
        "disable_forwarding": "disable-forwarding" in ip_raw,
        "import_tables": _as_list(ip_raw.get("import-table")),
        "multipath_ignore_unreachable": "ignore-unreachable-nexthops" in multipath_raw,
        "multipath_layer4_hashing": "layer4-hashing" in multipath_raw,
        "nht_no_resolve_via_default": "no-resolve-via-default" in _node(ip_raw, "nht"),
        "tcp_mss_base": _int(mss_raw.get("base")),
        "tcp_mss_floor": _int(mss_raw.get("floor")),
        "tcp_mss_probing": mss_raw.get("probing"),
    }


def parse_ipv6_settings(system_config: dict) -> Optional[Dict[str, Any]]:
    if "ipv6" not in system_config:
        return None
    ipv6_raw = _node(system_config, "ipv6")
    return {
        "disable_forwarding": "disable-forwarding" in ipv6_raw,
        "multipath_layer4_hashing": "layer4-hashing" in _node(ipv6_raw, "multipath"),
        "nht_no_resolve_via_default": "no-resolve-via-default" in _node(ipv6_raw, "nht"),
        "strict_dad": "strict-dad" in ipv6_raw,
        "neighbor_table_size": _int(_node(ipv6_raw, "neighbor").get("table-size")),
    }


# =============================================================================
# Config management, static hosts, console, sysctl
# =============================================================================


def parse_config_management(system_config: dict) -> Dict[str, Any]:
    """Archive locations come back masked; the routes resolve them with ``resolve_archive_location``."""
    cm_raw = _node(system_config, "config-management")
    return {
        "commit_revisions": _int(cm_raw.get("commit-revisions")),
        "archive_locations": [mask_archive_location(url) for url in archive_locations(system_config)],
    }


def parse_static_host_mapping(system_config: dict) -> List[Dict[str, Any]]:
    hosts = _entries(_node(system_config, "static-host-mapping"), "host-name")
    return [
        {"hostname": name, "inet": _as_list(cfg.get("inet")), "aliases": _as_list(cfg.get("alias"))}
        for name, cfg in hosts.items()
    ]


def parse_console(system_config: dict) -> List[Dict[str, Any]]:
    devices = _entries(_node(system_config, "console"), "device")
    return [{"device": name, "speed": cfg.get("speed")} for name, cfg in devices.items()]


def parse_sysctl(system_config: dict) -> List[Dict[str, str]]:
    params = _entries(_node(system_config, "sysctl"), "parameter")
    return [
        {"parameter": name, "value": str(cfg["value"])} for name, cfg in params.items() if cfg.get("value") is not None
    ]


def parse_watchdog(system_config: dict) -> Optional[Dict[str, Any]]:
    if "watchdog" not in system_config:
        return None
    wd_raw = _node(system_config, "watchdog")
    return {
        "timeout": _int(wd_raw.get("timeout")),
        "reboot_timeout": _int(wd_raw.get("reboot-timeout")),
        "shutdown_timeout": _int(wd_raw.get("shutdown-timeout")),
        "module": wd_raw.get("module"),
    }


def parse_performance_option(option_config: Dict[str, Any]) -> List[str]:
    """Every configured profile from the ``system option`` node, [] when unset.

    ``performance`` is a single value on 1.4 and ``multi:`` on 1.5; both parse
    as a list so no 1.5 profile is dropped.
    """
    return _as_list(option_config.get("performance"))


# =============================================================================
# FRR, LCD, logs
# =============================================================================


def parse_frr(system_config: dict) -> Optional[Dict[str, Any]]:
    if "frr" not in system_config:
        return None
    frr_raw = _node(system_config, "frr")
    return {
        "profile": frr_raw.get("profile"),
        "bmp": "bmp" in frr_raw,
        "descriptors": _int(frr_raw.get("descriptors")),
        "irdp": "irdp" in frr_raw,
        "snmp": _as_list(frr_raw.get("snmp")),
    }


def parse_lcd(system_config: dict) -> Optional[Dict[str, Any]]:
    if "lcd" not in system_config:
        return None
    lcd_raw = _node(system_config, "lcd")
    return {"device": lcd_raw.get("device"), "model": lcd_raw.get("model")}


def parse_logrotate_entry(raw: dict) -> Optional[Dict[str, Any]]:
    max_size = raw.get("max-size")
    rotate = raw.get("rotate")
    if max_size is None and rotate is None:
        return None
    return {"max_size": _int(max_size), "rotate_count": _int(rotate)}


def parse_logs(system_config: dict) -> Optional[Dict[str, Any]]:
    logrotate_raw = _node(_node(system_config, "logs"), "logrotate")
    atop = parse_logrotate_entry(_node(logrotate_raw, "atop"))
    messages = parse_logrotate_entry(_node(logrotate_raw, "messages"))
    if atop is None and messages is None:
        return None
    return {"atop": atop, "messages": messages}


# =============================================================================
# Options
# =============================================================================


def _client_options(raw: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    if not raw:
        return None
    return {"source_address": raw.get("source-address"), "source_interface": raw.get("source-interface")}


def parse_kernel_options(kernel_raw: Dict[str, Any]) -> Dict[str, Any]:
    cpu_raw = _node(kernel_raw, "cpu")
    mem_raw = _node(kernel_raw, "memory")
    cpu = (
        {
            "disable_nmi_watchdog": "disable-nmi-watchdog" in cpu_raw,
            "isolate_cpus": cpu_raw.get("isolate-cpus"),
            "nohz_full": cpu_raw.get("nohz-full"),
            "rcu_no_cbs": cpu_raw.get("rcu-no-cbs"),
        }
        if "cpu" in kernel_raw
        else None
    )
    memory = (
        {
            "default_hugepage_size": mem_raw.get("default-hugepage-size"),
            "disable_numa_balancing": "disable-numa-balancing" in mem_raw,
            "hugepage_sizes": [
                {"size": size, "count": _int(cfg.get("hugepage-count"))}
                for size, cfg in _entries(mem_raw, "hugepage-size").items()
            ],
        }
        if "memory" in kernel_raw
        else None
    )
    return {
        "quiet": "quiet" in kernel_raw,
        "disable_mitigations": "disable-mitigations" in kernel_raw,
        "disable_power_saving": "disable-power-saving" in kernel_raw,
        "debug_wireguard": "wireguard" in _node(kernel_raw, "debug"),
        "amd_pstate_driver": kernel_raw.get("amd-pstate-driver"),
        "disable_hpet": "disable-hpet" in kernel_raw,
        "disable_mce": "disable-mce" in kernel_raw,
        "disable_softlockup": "disable-softlockup" in kernel_raw,
        "cpu": cpu,
        "memory": memory,
    }


def parse_options(system_config: dict) -> Optional[Dict[str, Any]]:
    """Every ``system option`` leaf an op writes; None when none is set.

    ``performance`` has its own top-level key (``parse_performance_option``).
    """
    option_raw = {key: value for key, value in _node(system_config, "option").items() if key != "performance"}
    if not option_raw:
        return None
    rl_raw = _node(option_raw, "resource-limits")
    return {
        "keyboard_layout": option_raw.get("keyboard-layout"),
        "time_format": option_raw.get("time-format"),
        "ctrl_alt_delete": option_raw.get("ctrl-alt-delete"),
        "startup_beep": "startup-beep" in option_raw,
        "disable_usb_autosuspend": "disable-usb-autosuspend" in option_raw,
        "reboot_on_panic": "reboot-on-panic" in option_raw,
        "root_partition_auto_resize": "root-partition-auto-resize" in option_raw,
        "reboot_on_upgrade_failure": _int(option_raw.get("reboot-on-upgrade-failure")),
        "resource_limits": (
            {"max_map_count": rl_raw.get("max-map-count"), "shmmax": rl_raw.get("shmmax")}
            if "resource-limits" in option_raw
            else None
        ),
        "kernel": parse_kernel_options(_node(option_raw, "kernel")) if "kernel" in option_raw else None,
        "http_client": _client_options(_node(option_raw, "http-client")),
        "ssh_client": _client_options(_node(option_raw, "ssh-client")),
    }


def parse_proxy(system_config: dict) -> Optional[Dict[str, Any]]:
    if "proxy" not in system_config:
        return None
    proxy_raw = _node(system_config, "proxy")
    return {
        "url": proxy_raw.get("url"),
        "port": _int(proxy_raw.get("port")),
        "username": proxy_raw.get("username"),
        "password": mask_secret(proxy_raw.get("password")),
    }


# =============================================================================
# Flow accounting and sFlow
# =============================================================================


def _sflow_export(sflow_raw: Dict[str, Any]) -> Dict[str, Any]:
    """The leaves ``system sflow`` and 1.4 ``flow-accounting sflow`` share: agent address, sampling rate, servers."""
    return {
        "agent_address": sflow_raw.get("agent-address"),
        "sampling_rate": _int(sflow_raw.get("sampling-rate")),
        "servers": [
            {"server": server, "port": _int(cfg.get("port"))} for server, cfg in _entries(sflow_raw, "server").items()
        ],
    }


def _netflow_timeouts(timeout_raw: Dict[str, Any], timers: Sequence[str]) -> Optional[Dict[str, Any]]:
    """The 1.4 ``netflow timeout`` node; None while no timeout is set and where there is none (1.5)."""
    if not timers or not timeout_raw:
        return None
    return {timer.replace("-", "_"): _int(timeout_raw.get(timer)) for timer in timers}


def parse_flow_accounting(system_config: dict, mapper: "SystemMapper") -> Optional[Dict[str, Any]]:
    if "flow-accounting" not in system_config:
        return None
    fa_raw = _node(system_config, "flow-accounting")
    netflow = None
    if "netflow" in fa_raw:
        netflow_raw = _node(fa_raw, "netflow")
        netflow = {
            "engine_id": netflow_raw.get("engine-id"),
            "max_flows": _int(netflow_raw.get("max-flows")),
            "sampling_rate": _int(netflow_raw.get("sampling-rate")),
            "source_address": netflow_raw.get("source-address"),
            "version": netflow_raw.get("version"),
            "active_timeout": _int(netflow_raw.get("active-timeout")),
            "inactive_timeout": _int(netflow_raw.get("inactive-timeout")),
            "servers": [
                {
                    "server": server,
                    "port": _int(cfg.get("port")),
                    "source_address": cfg.get("source-address"),
                    "source_interface": cfg.get("source-interface"),
                }
                for server, cfg in _entries(netflow_raw, "server").items()
            ],
            "timeouts": _netflow_timeouts(_node(netflow_raw, "timeout"), mapper.netflow_timeouts()),
        }
    sflow = None
    if FLOW_ACCOUNTING_SFLOW_NODE in mapper.versioned_nodes() and "sflow" in fa_raw:
        sflow_raw = _node(fa_raw, "sflow")
        sflow = {**_sflow_export(sflow_raw), "source_address": sflow_raw.get("source-address")}
    return {
        "interfaces": _as_list(_below(fa_raw, mapper.FLOW_INTERFACE_PARENT).get("interface")),
        "enable_egress": "enable-egress" in fa_raw,
        "buffer_size": _int(fa_raw.get("buffer-size")),
        "disable_imt": "disable-imt" in fa_raw,
        "packet_length": _int(fa_raw.get("packet-length")),
        "syslog_facility": fa_raw.get("syslog-facility"),
        "vrf": fa_raw.get("vrf"),
        "netflow": netflow,
        "sflow": sflow,
    }


def parse_sflow(system_config: dict) -> Optional[Dict[str, Any]]:
    """``system sflow`` (both labs); 1.4 ``flow-accounting sflow`` is ``flow_accounting.sflow``."""
    if "sflow" not in system_config:
        return None
    sflow_raw = _node(system_config, "sflow")
    return {
        **_sflow_export(sflow_raw),
        "agent_interface": sflow_raw.get("agent-interface"),
        "drop_monitor_limit": _int(sflow_raw.get("drop-monitor-limit")),
        "enable_egress": "enable-egress" in sflow_raw,
        "interfaces": _as_list(sflow_raw.get("interface")),
        "polling": _int(sflow_raw.get("polling")),
        "vpp": "vpp" in sflow_raw,
        "vrf": sflow_raw.get("vrf"),
    }


# =============================================================================
# Task scheduler, update check, acceleration
# =============================================================================


def parse_task_scheduler(system_config: dict) -> List[Dict[str, Any]]:
    tasks = _entries(_node(system_config, "task-scheduler"), "task")
    return [
        {
            "name": name,
            "crontab_spec": cfg.get("crontab-spec"),
            "interval": cfg.get("interval"),
            "executable_path": _node(cfg, "executable").get("path"),
            "executable_arguments": _node(cfg, "executable").get("arguments"),
        }
        for name, cfg in tasks.items()
    ]


def parse_update_check(system_config: dict) -> Optional[Dict[str, Any]]:
    if "update-check" not in system_config:
        return None
    uc_raw = _node(system_config, "update-check")
    return {"url": uc_raw.get("url"), "auto_check": "auto-check" in uc_raw}


def parse_acceleration(system_config: dict) -> Optional[Dict[str, Any]]:
    if "acceleration" not in system_config:
        return None
    return {"qat": "qat" in _node(system_config, "acceleration")}
