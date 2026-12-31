"""System Batch Builder.

Generates VyOS set/delete operations for ``system``.

Op shape. The batch route binds the request's ``item_name`` to the first
parameter of every op and splits the op's ``value`` on commas into the rest.

- An op under a named entry takes that entry's name first: a login user, a
  RADIUS or TACACS server, an operator group, a syslog remote host, file or
  user, a syslog local or console facility, a static host, a console device, a
  sysctl parameter, a task, a NetFlow or sFlow server, an IP import table, a
  hugepage size. Conntrack ignore and timeout rules take the rule family
  (``ipv4`` or ``ipv6``) first and the rule number second.
- Every other op is global and takes ``scope`` first: the item_name slot of a
  node with no name of its own. The builder ignores it; clients send
  ``GLOBAL_ITEM``. A value or flag leaf, a multi-value leaf (name servers,
  domain search, archive locations, interfaces, RADIUS source addresses) and
  the fixed child nodes of a global node (conntrack modules, log events and
  timeout states, NetFlow timeouts, FRR SNMP daemons) are all global, so one request can carry
  several of them.

A set writes its value; the delete of a single-value leaf takes no value; the
delete of a multi-value leaf or a child node takes the value it removes.

Leaves both labs have run on every version. Version-only nodes go through
``_versioned_path``: the mapper allowlist decides, and a node this device
lacks raises ``ValueError``, which the batch route answers with a 400. A set
whose value the lab takes from a fixed ``allowed:`` list or a numeric range
(``ranges()``) is checked and raises ``ValueError`` too. Deletes skip the
value lists and ranges, so a stale value stays deletable, with six
exceptions that name a fixed CLI node or a closed list: the conntrack rule
family and rule number, the ignore rule's group leaf and TCP flag, the
custom-rule protocol (``tcp``/``udp``) and the performance profile.
"""

import re
import unicodedata
from typing import Any, Dict, List, Sequence, Tuple, cast

from vyos_builders.base import BatchBuilder
from vyos_builders.value_checks import IP_PROTOCOL, choice, ip_address, ipv4_address, match_group, number, secret, stored_number, unquoted, word
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.masked_secret import MASKED_SECRET
from vyos_mappers.rule_tree import reorder_moves
from vyos_mappers.system.system import (
    AMD_PSTATE_DRIVERS,
    CONNTRACK_IGNORE_GROUPS,
    CONNTRACK_LOG_EVENTS,
    CONNTRACK_LOG_LEVELS,
    CONNTRACK_LOG_PROTOCOLS,
    CONNTRACK_RULE_FAMILIES,
    CONNTRACK_RULE_PROTOCOLS,
    CONNTRACK_RULE_UDP_STATES,
    CONNTRACK_TCP_FLAGS,
    CONNTRACK_TCP_LOOSE,
    CONNTRACK_TCP_STATES,
    CONNTRACK_TIMEOUT_ICMP_NODE,
    CONNTRACK_TIMEOUT_OTHER_NODE,
    CONNTRACK_TIMEOUT_TCP_NODE,
    CONNTRACK_TIMEOUT_UDP_NODE,
    CONNTRACK_RULE_TABLES,
    CONSOLE_SPEEDS,
    CTRL_ALT_DELETE_ACTIONS,
    FLOW_ACCOUNTING_SFLOW_NODE,
    FLOW_BUFFER_SIZE_NODE,
    FLOW_DISABLE_IMT_NODE,
    FLOW_PACKET_LENGTH_NODE,
    FLOW_SYSLOG_FACILITY_NODE,
    FRR_PROFILE_NODE,
    FRR_SNMP_DAEMONS,
    KERNEL_CPU_NODE,
    KERNEL_DISABLE_HPET_NODE,
    KERNEL_DISABLE_MCE_NODE,
    KERNEL_DISABLE_SOFTLOCKUP_NODE,
    KERNEL_MEMORY_NODE,
    KEYBOARD_LAYOUTS,
    NETFLOW_ACTIVE_TIMEOUT_NODE,
    NETFLOW_INACTIVE_TIMEOUT_NODE,
    NETFLOW_SERVER_SOURCE_ADDRESS_NODE,
    NETFLOW_SERVER_SOURCE_INTERFACE_NODE,
    NETFLOW_SOURCE_ADDRESS_NODE,
    NETFLOW_TIMEOUT_NODE,
    NETFLOW_VERSIONS,
    OPERATOR_GROUP_NODE,
    REBOOT_ON_UPGRADE_FAILURE_NODE,
    RESOURCE_LIMITS_NODE,
    SECURITY_MODES,
    SFLOW_ENABLE_EGRESS_NODE,
    SFLOW_VPP_NODE,
    SSH_KEY_TYPES,
    SYSLOG_FILE_NODE,
    SYSLOG_MARKER_DISABLE_NODE,
    SYSLOG_REMOTE_TLS_NODE,
    SYSLOG_REMOTE_VRF_NODE,
    SYSLOG_USER_NODE,
    SYSLOG_VRF_NODE,
    TABLE_SIZES,
    TCP_MSS_PROBING,
    TIME_FORMATS,
    USER_OPERATOR_NODE,
    USER_PRINCIPAL_NODE,
    WATCHDOG_NODE,
    WIRELESS_NODE,
    SystemMapper,
)
from vyos_mappers.system.time_zones import TIME_ZONES

# The item_name a client sends for a global op (the builder ignores it).
GLOBAL_ITEM = "_"

# Text leaves of a login user (lab ``syntax:expression``).
_OTP_KEY = re.compile(r"[a-zA-Z2-7]{26,10000}")
# A user name, a certificate principal and an operator group name.
_LOGIN_NAME = re.compile(r"[-_a-zA-Z0-9.]{1,100}")
# The lab ``base64`` validator skips characters outside the alphabet, a line break included, and the
# key is written to authorized_keys as it stands.
_BASE64 = re.compile(r"(?=.)(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?")
# A RADIUS or TACACS+ server key. Both labs also take white space at set, but the login modules read the
# key as one word of a line in a config file: the rest is lost, or a line break starts another server.
_SERVER_KEY = re.compile(r"(?:(?!['\"])[!-~]){1,128}")
# authorized_keys options: comma-separated, a space only inside double quotes (``\"`` is a quote in one). sshd
# reads a line with a bare space, an open quote or a leading ``#`` as no key at all; the labs commit it.
_KEY_OPTIONS = re.compile(r'''(?!#)(?:\\"|(?!\\")[^\s"']|"(?:\\"|(?!\\")[^"'])*")+''')
# The directories both labs take. Their regexes differ on a closing slash (1.5 only) and on ``/``
# and a relative path (1.4 only). The commit gives the user everything below the directory, so
# ``/`` and a ``.`` or ``..`` part, which can lead out of the path shown, are refused.
_HOME_DIRECTORY = re.compile(r"(?:/(?!\.{1,2}(?:/|$))[-_a-zA-Z0-9.]+)+")


def _has_control(value: str) -> bool:
    """A line break or another control character, or half of a surrogate pair."""
    return any(unicodedata.category(ch) in ("Cc", "Cs") for ch in value)


def _one_line(label: str, value: str) -> str:
    """Free text in one line. An ideographic or no-break space is part of a name or a password."""
    if not value or _has_control(value):
        raise ValueError(f"{label} must not be empty or contain control characters")
    return unquoted(label, value)


def _server_key(label: str, key: str) -> str:
    if not _SERVER_KEY.fullmatch(key):
        raise ValueError(f"{label} must be 1 to 128 ASCII characters without white space or quotes")
    return key


class SystemBatchBuilder(BatchBuilder):
    """Batch builder for system configuration operations."""

    # Public, but not a batch op: the reorder route calls it.
    _INTERNAL_BUILDER_METHODS = frozenset({"reorder_conntrack_rules"})

    def __init__(self, version: str):
        super().__init__(version)
        self.mapper = cast(SystemMapper, CommandMapperRegistry.get_mapper("system", version))

    # =========================================================================
    # Core helpers
    # =========================================================================

    def _versioned_path(self, node: str, method: str, *args: str) -> List[str]:
        """Path for a node only one VyOS version has; ValueError elsewhere."""
        self.mapper.require_node(node)
        return getattr(self.mapper, method)(*args)

    def _ranged_number(self, value: str, key: str, label: str) -> str:
        """A number the op writes, inside this version's ``ranges()[key]``."""
        return number(label, value, self.mapper.ranges()[key])

    def _auto_or_range(self, value: str, key: str, label: str) -> str:
        """``auto`` (the kernel decides) or a number inside ``ranges()[key]``."""
        return value if value == "auto" else self._ranged_number(value, key, label)

    def _cpu_set(self, cpus: str) -> str:
        """A CPU list (``1``, ``4-7``, ``1,2-5,7``), checked like the lab ``cpu`` validator.

        Every CPU number is inside ``kernel_cpu``, a range does not run backwards,
        and the CPUs the list names rise strictly (no repeat, no overlap).
        """
        last = -1
        for part in cpus.split(","):
            bounds = [int(self._ranged_number(cpu, "kernel_cpu", "kernel CPU")) for cpu in part.split("-", 1)]
            if bounds[0] <= last or bounds[0] > bounds[-1]:
                raise ValueError(f"Invalid kernel CPU list: {cpus} (CPUs must rise, no repeats)")
            last = bounds[-1]
        return cpus

    def _engine_id(self, engine_id: str) -> str:
        """``netflow engine-id``: a u32, or two numbers 0-255 joined by a colon (the lab regex takes no leading zero)."""
        parts = engine_id.split(":", 1)
        key = "netflow_engine_id_part" if len(parts) == 2 else "netflow_engine_id"
        for part in parts:
            self._ranged_number(part, key, "NetFlow engine-id")
        return engine_id

    def _protocol(self, proto: str) -> str:
        """Conntrack ignore ``protocol``: a lab protocol name or an IP protocol number 0-255.

        Both labs commit a number (``6``); a negated name (``!tcp``) passes the
        validator but fails the commit on both, so it is refused here.
        """
        try:
            if proto.isdecimal():
                return number("conntrack ignore protocol", proto, IP_PROTOCOL)
            return choice("conntrack ignore protocol", proto, self.mapper.conntrack_ignore_protocols())
        except ValueError:
            raise ValueError(
                f"conntrack ignore protocol must be a number from {IP_PROTOCOL['min']} to {IP_PROTOCOL['max']}, "
                f"or a name, one of: {', '.join(self.mapper.conntrack_ignore_protocols())}"
            ) from None

    def _rule(self, ip_version: str, rule: str) -> Tuple[str, str]:
        """(family, rule number) of a conntrack ignore or timeout custom rule, both checked."""
        return self._family(ip_version), stored_number("conntrack rule number", rule, self.mapper.ranges()["conntrack_rule"])

    def _family(self, ip_version: str) -> str:
        return choice("conntrack rule family", ip_version, CONNTRACK_RULE_FAMILIES)

    def _ignore_group(self, family: str, group: str) -> str:
        return choice(f"conntrack ignore {family} group", group, CONNTRACK_IGNORE_GROUPS[family])

    def _facility(self, facility: str) -> str:
        return choice("syslog facility", facility, self.mapper.syslog_facilities())

    def _level(self, level: str) -> str:
        return choice("syslog level", level, self.mapper.syslog_levels())

    # =========================================================================
    # Capabilities
    # =========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        """Version-only nodes, target names, value lists and ranges, read from the mapper.

        ``versioned_nodes`` maps every version-only CLI node to whether this
        device has it; it is the only on/off answer for a version-only node.
        ``syslog`` holds the target node names and the facility, level, protocol
        and TLS auth mode lists (the last empty where a host has no TLS),
        ``conntrack`` the module list and the groups an ignore rule can match by per family, ``features.frr_profile`` the ``frr profile``
        values; ``values`` holds the lab ``allowed:`` list of every other leaf a
        set op checks (``performance_profiles`` included);
        ``ranges`` the ``{min, max}`` of every numeric leaf a set op checks on
        this version; ``password_hashes`` the regexes of an encrypted password
        (a value matches one of them whole); ``performance_multi`` whether ``option performance``
        takes several profiles (1.5) or one (1.4); ``netflow_optional``
        whether flow accounting commits without NetFlow (1.4) or NetFlow,
        holding the interfaces, needs a server (1.5).
        """
        m = self.mapper
        nodes = m.versioned_nodes()
        return {
            "syslog": {
                "local_target": m.SYSLOG_LOCAL,
                "remote_target": m.SYSLOG_REMOTE,
                "facilities": list(m.syslog_facilities()),
                "levels": list(m.syslog_levels()),
                "protocols": list(m.syslog_protocols()),
                "tls_auth_modes": list(m.syslog_tls_auth_modes()),
            },
            "conntrack": {
                "available_modules": list(m.conntrack_modules()),
                "ignore_groups": {family: list(groups) for family, groups in m.conntrack_ignore_groups().items()},
            },
            "features": {
                "frr_profile": {"profiles": list(m.frr_profiles())},
            },
            "versioned_nodes": {node: node in nodes for node in m.versioned_node_names()},
            "values": {
                "security_modes": list(SECURITY_MODES),
                "ssh_key_types": list(SSH_KEY_TYPES),
                "conntrack_log_events": list(CONNTRACK_LOG_EVENTS),
                "conntrack_log_protocols": list(CONNTRACK_LOG_PROTOCOLS),
                "conntrack_log_levels": list(CONNTRACK_LOG_LEVELS),
                "conntrack_tcp_loose": list(CONNTRACK_TCP_LOOSE),
                "conntrack_rule_families": list(CONNTRACK_RULE_FAMILIES),
                "conntrack_tcp_flags": list(CONNTRACK_TCP_FLAGS),
                "conntrack_tcp_states": list(CONNTRACK_TCP_STATES),
                "conntrack_rule_udp_states": list(CONNTRACK_RULE_UDP_STATES),
                "conntrack_timeout_udp_states": list(m.conntrack_timeout_udp_states()),
                "console_speeds": list(CONSOLE_SPEEDS),
                "frr_snmp_daemons": list(FRR_SNMP_DAEMONS),
                "table_sizes": list(TABLE_SIZES),
                "tcp_mss_probing": list(TCP_MSS_PROBING),
                "lcd_models": list(m.lcd_models()),
                "conntrack_inbound_interface_keywords": m.conntrack_inbound_interface_keywords(),
                "conntrack_ignore_protocols": list(m.conntrack_ignore_protocols()),
                "keyboard_layouts": list(KEYBOARD_LAYOUTS),
                "time_formats": list(TIME_FORMATS),
                "time_zones": list(TIME_ZONES),
                "ctrl_alt_delete_actions": list(CTRL_ALT_DELETE_ACTIONS),
                "amd_pstate_drivers": list(AMD_PSTATE_DRIVERS),
                "hugepage_sizes": list(m.hugepage_sizes()),
                "flow_syslog_facilities": list(m.flow_syslog_facilities()),
                "netflow_timeouts": list(m.netflow_timeouts()),
                "netflow_versions": list(NETFLOW_VERSIONS),
                "wireless_country_codes": list(m.wireless_country_codes()),
                "performance_profiles": list(m.performance_profiles()),
            },
            "ranges": m.ranges(),
            "password_hashes": list(m.password_hashes()),
            "performance_multi": m.performance_is_multi(),
            "netflow_optional": m.netflow_is_optional(),
        }

    # =========================================================================
    # General system settings
    # =========================================================================

    def set_hostname(self, scope: str, hostname: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_hostname_path(hostname))

    def delete_hostname(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_hostname_path())

    def add_name_server(self, scope: str, ip: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_name_server_path(ip))

    def delete_name_server(self, scope: str, ip: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_name_server_path(ip))

    def delete_all_name_servers(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_name_servers_path())

    def set_domain_name(self, scope: str, domain: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_domain_name_path(domain))

    def delete_domain_name(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_domain_name_path())

    def add_domain_search(self, scope: str, domain: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_domain_search_path(domain))

    def delete_domain_search(self, scope: str, domain: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_domain_search_path(domain))

    def set_time_zone(self, scope: str, tz: str) -> "SystemBatchBuilder":
        choice("time zone", tz, TIME_ZONES)
        return self.add_set(self.mapper.get_time_zone_path(tz))

    def delete_time_zone(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_time_zone_path())

    # ``system option performance``: one profile on 1.4, ``multi:`` on 1.5.
    def set_performance(self, scope: str, profile: str) -> "SystemBatchBuilder":
        choice("performance profile", profile, self.mapper.performance_profiles())
        return self.add_set(self.mapper.get_performance_path(profile))

    def delete_performance(self, scope: str) -> "SystemBatchBuilder":
        """Every profile (the whole leaf)."""
        return self.add_delete(self.mapper.get_delete_performance_path())

    def delete_performance_profile(self, scope: str, profile: str) -> "SystemBatchBuilder":
        """One profile; on 1.5 (``multi:``) the others stay."""
        choice("performance profile", profile, self.mapper.performance_profiles())
        return self.add_delete(self.mapper.get_performance_path(profile))

    # =========================================================================
    # Login / Users
    # =========================================================================

    def set_login_user(self, username: str) -> "SystemBatchBuilder":
        if not _LOGIN_NAME.fullmatch(username):
            raise ValueError("user name must be 1 to 100 letters, digits, '.', '_' or '-'")
        return self.add_set(self.mapper.get_login_user_path(username))

    def delete_login_user(self, username: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_login_user_path(username))

    def set_user_full_name(self, username: str, full_name: str) -> "SystemBatchBuilder":
        if ":" in full_name:
            raise ValueError("full name must not contain a colon")
        return self.add_set(self.mapper.get_user_full_name_path(username, _one_line("full name", full_name)))

    def delete_user_full_name(self, username: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_user_full_name_path(username))

    def set_user_disable(self, username: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_user_disable_path(username))

    def delete_user_disable(self, username: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_user_disable_path(username))

    def set_user_home_directory(self, username: str, directory: str) -> "SystemBatchBuilder":
        if not _HOME_DIRECTORY.fullmatch(directory):
            raise ValueError(
                "home directory must be an absolute path of letters, digits, '.', '_' and '-', "
                "without a closing slash or a '.' or '..' part"
            )
        return self.add_set(self.mapper.get_user_home_directory_path(username, directory))

    def delete_user_home_directory(self, username: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_user_home_directory_path(username))

    def set_user_otp_key(self, username: str, key: str) -> "SystemBatchBuilder":
        if not _OTP_KEY.fullmatch(key):
            raise ValueError("one-time password key must be 26 to 10000 letters or digits from 2 to 7")
        return self.add_set(self.mapper.get_user_otp_key_path(username, key))

    def delete_user_otp_key(self, username: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_user_otp_key_path(username))

    def set_user_otp_rate_limit(self, username: str, count: str) -> "SystemBatchBuilder":
        self._ranged_number(count, "login_otp_rate_limit", "one-time password rate limit")
        return self.add_set(self.mapper.get_user_otp_rate_limit_path(username, count))

    def delete_user_otp_rate_limit(self, username: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_user_otp_rate_limit_path(username))

    def set_user_otp_rate_time(self, username: str, seconds: str) -> "SystemBatchBuilder":
        self._ranged_number(seconds, "login_otp_rate_time", "one-time password rate time")
        return self.add_set(self.mapper.get_user_otp_rate_time_path(username, seconds))

    def delete_user_otp_rate_time(self, username: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_user_otp_rate_time_path(username))

    def set_user_otp_window_size(self, username: str, size: str) -> "SystemBatchBuilder":
        self._ranged_number(size, "login_otp_window_size", "one-time password window size")
        return self.add_set(self.mapper.get_user_otp_window_size_path(username, size))

    def delete_user_otp_window_size(self, username: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_user_otp_window_size_path(username))

    def delete_user_otp(self, username: str) -> "SystemBatchBuilder":
        """The key with its limits; deleting the last leaf alone leaves an empty node."""
        return self.add_delete(self.mapper.get_delete_user_otp_path(username))

    # Certificate principals and operator groups of a user (1.5)
    def set_user_principal(self, username: str, principal: str) -> "SystemBatchBuilder":
        path = self._versioned_path(USER_PRINCIPAL_NODE, "get_user_principal_path", username, principal)
        if not _LOGIN_NAME.fullmatch(principal):
            raise ValueError("principal must be 1 to 100 letters, digits, '.', '_' or '-'")
        return self.add_set(path)

    def delete_user_principal(self, username: str, principal: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(USER_PRINCIPAL_NODE, "get_user_principal_path", username, principal)
        )

    def set_user_operator_group(self, username: str, group: str) -> "SystemBatchBuilder":
        path = self._versioned_path(USER_OPERATOR_NODE, "get_user_operator_group_path", username, group)
        word("operator group", group)
        return self.add_set(path)

    def delete_user_operator_group(self, username: str, group: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(USER_OPERATOR_NODE, "get_user_operator_group_path", username, group)
        )

    def delete_user_operator(self, username: str) -> "SystemBatchBuilder":
        """Every operator group: the user is a full user again."""
        return self.add_delete(self._versioned_path(USER_OPERATOR_NODE, "get_delete_user_operator_path", username))

    def set_user_plaintext_password(self, username: str, password: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_user_plaintext_password_path(username, _one_line("password", password)))

    def set_user_encrypted_password(self, username: str, enc_pw: str) -> "SystemBatchBuilder":
        if not any(re.fullmatch(pattern, enc_pw) for pattern in self.mapper.password_hashes()):
            raise ValueError("encrypted password must be a password hash this device takes")
        return self.add_set(self.mapper.get_user_encrypted_password_path(username, enc_pw))

    def _key_name(self, key_name: str) -> str:
        """The name ends the key's line in authorized_keys; the lab checks nothing of it."""
        return _one_line("SSH key name", key_name)

    def set_user_public_key_type(self, username: str, key_name: str, key_type: str) -> "SystemBatchBuilder":
        choice("SSH key type", key_type, SSH_KEY_TYPES)
        return self.add_set(self.mapper.get_user_public_key_type_path(username, self._key_name(key_name), key_type))

    def set_user_public_key(self, username: str, key_name: str, key_value: str) -> "SystemBatchBuilder":
        if not _BASE64.fullmatch(key_value):
            raise ValueError("SSH key data must be one base64 text, without the key type or a comment")
        return self.add_set(self.mapper.get_user_public_key_path(username, self._key_name(key_name), key_value))

    def set_user_public_key_options(self, username: str, key_name: str, options: str) -> "SystemBatchBuilder":
        """Options as OpenSSH reads them, double quotes included (the mapper writes those as the router stores them)."""
        if _has_control(options) or not _KEY_OPTIONS.fullmatch(options.replace("&quot;", '"')):
            raise ValueError("SSH key options must have spaces only inside closed double quotes, and no single quote")
        return self.add_set(self.mapper.get_user_public_key_options_path(username, self._key_name(key_name), options))

    def delete_user_public_key_options(self, username: str, key_name: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_user_public_key_options_path(username, key_name))

    def delete_user_public_key(self, username: str, key_name: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_user_public_key_path(username, key_name))

    def set_login_timeout(self, scope: str, seconds: str) -> "SystemBatchBuilder":
        self._ranged_number(seconds, "login_timeout", "login timeout")
        return self.add_set(self.mapper.get_login_timeout_path(seconds))

    def delete_login_timeout(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_login_timeout_path())

    def set_post_login_banner(self, scope: str, banner: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_post_login_banner_path(unquoted("post-login banner", banner)))

    def delete_post_login_banner(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_post_login_banner_path())

    def set_pre_login_banner(self, scope: str, banner: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_pre_login_banner_path(unquoted("pre-login banner", banner)))

    def delete_pre_login_banner(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_pre_login_banner_path())

    def set_max_login_session(self, scope: str, count: str) -> "SystemBatchBuilder":
        self._ranged_number(count, "max_login_session", "max login sessions")
        return self.add_set(self.mapper.get_max_login_session_path(count))

    def delete_max_login_session(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_max_login_session_path())

    # ---- RADIUS ----

    def set_radius_server(self, server: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_radius_server_path(server))

    def delete_radius_server(self, server: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_radius_server_path(server))

    def set_radius_server_key(self, server: str, key: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_radius_server_key_path(server, _server_key("RADIUS server key", key)))

    def set_radius_server_port(self, server: str, port: str) -> "SystemBatchBuilder":
        self._ranged_number(port, "radius_server_port", "RADIUS server port")
        return self.add_set(self.mapper.get_radius_server_port_path(server, port))

    def delete_radius_server_port(self, server: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_radius_server_port_path(server))

    def set_radius_server_priority(self, server: str, priority: str) -> "SystemBatchBuilder":
        self._ranged_number(priority, "radius_server_priority", "RADIUS server priority")
        return self.add_set(self.mapper.get_radius_server_priority_path(server, priority))

    def delete_radius_server_priority(self, server: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_radius_server_priority_path(server))

    def set_radius_server_timeout(self, server: str, timeout: str) -> "SystemBatchBuilder":
        self._ranged_number(timeout, "radius_server_timeout", "RADIUS server timeout")
        return self.add_set(self.mapper.get_radius_server_timeout_path(server, timeout))

    def delete_radius_server_timeout(self, server: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_radius_server_timeout_path(server))

    def set_radius_server_disable(self, server: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_radius_server_disable_path(server))

    def delete_radius_server_disable(self, server: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_radius_server_disable_path(server))

    def set_radius_security_mode(self, scope: str, mode: str) -> "SystemBatchBuilder":
        choice("RADIUS security mode", mode, SECURITY_MODES)
        return self.add_set(self.mapper.get_radius_security_mode_path(mode))

    def delete_radius_security_mode(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_radius_security_mode_path())

    def set_radius_source_address(self, scope: str, addr: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_radius_source_address_path(addr))

    def delete_radius_source_address(self, scope: str, addr: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_radius_source_address_path(addr))

    def set_radius_vrf(self, scope: str, vrf: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_radius_vrf_path(vrf))

    def delete_radius_vrf(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_radius_vrf_path())

    def delete_radius(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_radius_path())

    # ---- TACACS ----

    def set_tacacs_server(self, server: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_tacacs_server_path(server))

    def delete_tacacs_server(self, server: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_tacacs_server_path(server))

    def set_tacacs_server_key(self, server: str, key: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_tacacs_server_key_path(server, _server_key("TACACS server key", key)))

    def set_tacacs_server_port(self, server: str, port: str) -> "SystemBatchBuilder":
        self._ranged_number(port, "tacacs_server_port", "TACACS server port")
        return self.add_set(self.mapper.get_tacacs_server_port_path(server, port))

    def delete_tacacs_server_port(self, server: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_tacacs_server_port_path(server))

    def set_tacacs_server_disable(self, server: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_tacacs_server_disable_path(server))

    def delete_tacacs_server_disable(self, server: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_tacacs_server_disable_path(server))

    def set_tacacs_security_mode(self, scope: str, mode: str) -> "SystemBatchBuilder":
        choice("TACACS security mode", mode, SECURITY_MODES)
        return self.add_set(self.mapper.get_tacacs_security_mode_path(mode))

    def delete_tacacs_security_mode(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_tacacs_security_mode_path())

    def set_tacacs_source_address(self, scope: str, addr: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_tacacs_source_address_path(addr))

    def delete_tacacs_source_address(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_tacacs_source_address_path())

    def set_tacacs_timeout(self, scope: str, timeout: str) -> "SystemBatchBuilder":
        self._ranged_number(timeout, "tacacs_timeout", "TACACS timeout")
        return self.add_set(self.mapper.get_tacacs_timeout_path(timeout))

    def delete_tacacs_timeout(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_tacacs_timeout_path())

    def set_tacacs_vrf(self, scope: str, vrf: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_tacacs_vrf_path(vrf))

    def delete_tacacs_vrf(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_tacacs_vrf_path())

    def delete_tacacs(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_tacacs_path())

    # ---- Operator group (1.5) ----

    def set_operator_group_allow(self, group: str, command: str) -> "SystemBatchBuilder":
        path = self._versioned_path(OPERATOR_GROUP_NODE, "get_operator_group_allow_path", group, command)
        if not _LOGIN_NAME.fullmatch(group):
            raise ValueError("operator group must be 1 to 100 letters, digits, '.', '_' or '-'")
        _one_line("allowed command", command)
        return self.add_set(path)

    def delete_operator_group_allow(self, group: str, command: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(OPERATOR_GROUP_NODE, "get_operator_group_allow_path", group, command)
        )

    def delete_operator_group(self, group: str) -> "SystemBatchBuilder":
        return self.add_delete(self._versioned_path(OPERATOR_GROUP_NODE, "get_delete_operator_group_path", group))

    # =========================================================================
    # Syslog
    # =========================================================================

    def set_syslog_local_facility(self, facility: str, level: str) -> "SystemBatchBuilder":
        return self.add_set(
            self.mapper.get_syslog_local_facility_path(self._facility(facility), self._level(level))
        )

    def delete_syslog_local_facility(self, facility: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_syslog_local_facility_path(facility))

    def delete_syslog_local(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_syslog_local_path())

    def set_syslog_remote_facility(self, host: str, facility: str, level: str) -> "SystemBatchBuilder":
        return self.add_set(
            self.mapper.get_syslog_remote_facility_path(host, self._facility(facility), self._level(level))
        )

    def delete_syslog_remote_facility(self, host: str, facility: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_syslog_remote_facility_path(host, facility))

    def set_syslog_remote_port(self, host: str, port: str) -> "SystemBatchBuilder":
        self._ranged_number(port, "syslog_remote_port", "syslog remote port")
        return self.add_set(self.mapper.get_syslog_remote_port_path(host, port))

    def delete_syslog_remote_port(self, host: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_syslog_remote_port_path(host))

    def set_syslog_remote_protocol(self, host: str, protocol: str) -> "SystemBatchBuilder":
        choice("syslog remote protocol", protocol, self.mapper.syslog_protocols())
        return self.add_set(self.mapper.get_syslog_remote_protocol_path(host, protocol))

    def delete_syslog_remote_protocol(self, host: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_syslog_remote_protocol_path(host))

    def set_syslog_remote_source_address(self, host: str, addr: str) -> "SystemBatchBuilder":
        ip_address("syslog remote source address", addr)
        return self.add_set(self.mapper.get_syslog_remote_source_address_path(host, addr))

    def delete_syslog_remote_source_address(self, host: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_syslog_remote_source_address_path(host))

    def delete_syslog_remote(self, host: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_syslog_remote_path(host))

    def set_syslog_remote_format_include_timezone(self, host: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_syslog_remote_format_include_timezone_path(host))

    def delete_syslog_remote_format_include_timezone(self, host: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_syslog_remote_format_include_timezone_path(host))

    def set_syslog_remote_format_octet_counted(self, host: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_syslog_remote_format_octet_counted_path(host))

    def delete_syslog_remote_format_octet_counted(self, host: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_syslog_remote_format_octet_counted_path(host))

    def set_syslog_console_facility(self, facility: str, level: str) -> "SystemBatchBuilder":
        return self.add_set(
            self.mapper.get_syslog_console_facility_path(self._facility(facility), self._level(level))
        )

    def delete_syslog_console_facility(self, facility: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_syslog_console_facility_path(facility))

    def set_syslog_preserve_fqdn(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_syslog_preserve_fqdn_path())

    def delete_syslog_preserve_fqdn(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_syslog_preserve_fqdn_path())

    def set_syslog_marker_interval(self, scope: str, interval: str) -> "SystemBatchBuilder":
        self._ranged_number(interval, "syslog_marker_interval", "syslog marker interval")
        return self.add_set(self.mapper.get_syslog_marker_interval_path(interval))

    def delete_syslog_marker_interval(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_syslog_marker_interval_path())

    # Remote host VRF and TLS (1.5)
    def set_syslog_remote_vrf(self, host: str, vrf: str) -> "SystemBatchBuilder":
        return self.add_set(self._versioned_path(SYSLOG_REMOTE_VRF_NODE, "get_syslog_remote_vrf_path", host, vrf))

    def delete_syslog_remote_vrf(self, host: str) -> "SystemBatchBuilder":
        return self.add_delete(self._versioned_path(SYSLOG_REMOTE_VRF_NODE, "get_delete_syslog_remote_vrf_path", host))

    def set_syslog_remote_tls(self, host: str) -> "SystemBatchBuilder":
        """TLS on; without another TLS op the auth mode is ``anon``."""
        return self.add_set(self._versioned_path(SYSLOG_REMOTE_TLS_NODE, "get_syslog_remote_tls_path", host))

    def delete_syslog_remote_tls(self, host: str) -> "SystemBatchBuilder":
        """TLS off, with every leaf below it."""
        return self.add_delete(self._versioned_path(SYSLOG_REMOTE_TLS_NODE, "get_syslog_remote_tls_path", host))

    def set_syslog_remote_tls_auth_mode(self, host: str, mode: str) -> "SystemBatchBuilder":
        path = self._versioned_path(SYSLOG_REMOTE_TLS_NODE, "get_syslog_remote_tls_auth_mode_path", host, mode)
        choice("syslog remote TLS auth mode", mode, self.mapper.syslog_tls_auth_modes())
        return self.add_set(path)

    def delete_syslog_remote_tls_auth_mode(self, host: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(SYSLOG_REMOTE_TLS_NODE, "get_delete_syslog_remote_tls_auth_mode_path", host)
        )

    def set_syslog_remote_tls_ca_certificate(self, host: str, ca: str) -> "SystemBatchBuilder":
        return self.add_set(
            self._versioned_path(
                SYSLOG_REMOTE_TLS_NODE,
                "get_syslog_remote_tls_ca_certificate_path",
                host,
                word("syslog remote TLS CA certificate", ca),
            )
        )

    def delete_syslog_remote_tls_ca_certificate(self, host: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(SYSLOG_REMOTE_TLS_NODE, "get_delete_syslog_remote_tls_ca_certificate_path", host)
        )

    def set_syslog_remote_tls_certificate(self, host: str, certificate: str) -> "SystemBatchBuilder":
        return self.add_set(
            self._versioned_path(
                SYSLOG_REMOTE_TLS_NODE,
                "get_syslog_remote_tls_certificate_path",
                host,
                word("syslog remote TLS certificate", certificate),
            )
        )

    def delete_syslog_remote_tls_certificate(self, host: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(SYSLOG_REMOTE_TLS_NODE, "get_delete_syslog_remote_tls_certificate_path", host)
        )

    def set_syslog_remote_tls_permitted_peer(self, host: str, peer: str) -> "SystemBatchBuilder":
        """One peer: a certificate fingerprint or a subject name, which may hold spaces."""
        return self.add_set(
            self._versioned_path(
                SYSLOG_REMOTE_TLS_NODE,
                "get_syslog_remote_tls_permitted_peer_path",
                host,
                secret("syslog remote TLS permitted peer", peer),
            )
        )

    def delete_syslog_remote_tls_permitted_peer(self, host: str, peer: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(SYSLOG_REMOTE_TLS_NODE, "get_syslog_remote_tls_permitted_peer_path", host, peer)
        )

    # Marker disable (1.5)
    def set_syslog_marker_disable(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self._versioned_path(SYSLOG_MARKER_DISABLE_NODE, "get_syslog_marker_disable_path"))

    def delete_syslog_marker_disable(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self._versioned_path(SYSLOG_MARKER_DISABLE_NODE, "get_syslog_marker_disable_path"))

    # File and user targets, and the VRF of every remote host (1.4)
    def set_syslog_file_facility(self, filename: str, facility: str, level: str) -> "SystemBatchBuilder":
        return self.add_set(
            self._versioned_path(
                SYSLOG_FILE_NODE,
                "get_syslog_file_facility_path",
                filename,
                self._facility(facility),
                self._level(level),
            )
        )

    def delete_syslog_file_facility(self, filename: str, facility: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(SYSLOG_FILE_NODE, "get_delete_syslog_file_facility_path", filename, facility)
        )

    def delete_syslog_file(self, filename: str) -> "SystemBatchBuilder":
        return self.add_delete(self._versioned_path(SYSLOG_FILE_NODE, "get_delete_syslog_file_path", filename))

    def set_syslog_file_archive_file(self, filename: str, count: str) -> "SystemBatchBuilder":
        path = self._versioned_path(SYSLOG_FILE_NODE, "get_syslog_file_archive_file_path", filename, count)
        self._ranged_number(count, "syslog_file_archive_file", "syslog file archive count")
        return self.add_set(path)

    def delete_syslog_file_archive_file(self, filename: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(SYSLOG_FILE_NODE, "get_delete_syslog_file_archive_file_path", filename)
        )

    def set_syslog_file_archive_size(self, filename: str, size: str) -> "SystemBatchBuilder":
        path = self._versioned_path(SYSLOG_FILE_NODE, "get_syslog_file_archive_size_path", filename, size)
        self._ranged_number(size, "syslog_file_archive_size", "syslog file archive size")
        return self.add_set(path)

    def delete_syslog_file_archive_size(self, filename: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(SYSLOG_FILE_NODE, "get_delete_syslog_file_archive_size_path", filename)
        )

    def set_syslog_user_facility(self, username: str, facility: str, level: str) -> "SystemBatchBuilder":
        return self.add_set(
            self._versioned_path(
                SYSLOG_USER_NODE,
                "get_syslog_user_facility_path",
                username,
                self._facility(facility),
                self._level(level),
            )
        )

    def delete_syslog_user_facility(self, username: str, facility: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(SYSLOG_USER_NODE, "get_delete_syslog_user_facility_path", username, facility)
        )

    def delete_syslog_user(self, username: str) -> "SystemBatchBuilder":
        return self.add_delete(self._versioned_path(SYSLOG_USER_NODE, "get_delete_syslog_user_path", username))

    def set_syslog_vrf(self, scope: str, vrf: str) -> "SystemBatchBuilder":
        return self.add_set(self._versioned_path(SYSLOG_VRF_NODE, "get_syslog_vrf_path", vrf))

    def delete_syslog_vrf(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self._versioned_path(SYSLOG_VRF_NODE, "get_delete_syslog_vrf_path"))

    # =========================================================================
    # Conntrack
    # =========================================================================

    def add_conntrack_module(self, scope: str, module: str) -> "SystemBatchBuilder":
        choice("conntrack module", module, self.mapper.conntrack_modules())
        return self.add_set(self.mapper.get_conntrack_module_path(module))

    def delete_conntrack_module(self, scope: str, module: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_conntrack_module_path(module))

    def set_conntrack_table_size(self, scope: str, size: str) -> "SystemBatchBuilder":
        self._ranged_number(size, "conntrack_table_size", "conntrack table size")
        return self.add_set(self.mapper.get_conntrack_table_size_path(size))

    def delete_conntrack_table_size(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_conntrack_table_size_path())

    def set_conntrack_hash_size(self, scope: str, size: str) -> "SystemBatchBuilder":
        self._ranged_number(size, "conntrack_hash_size", "conntrack hash size")
        return self.add_set(self.mapper.get_conntrack_hash_size_path(size))

    def delete_conntrack_hash_size(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_conntrack_hash_size_path())

    def set_conntrack_expect_table_size(self, scope: str, size: str) -> "SystemBatchBuilder":
        self._ranged_number(size, "conntrack_expect_table_size", "conntrack expect table size")
        return self.add_set(self.mapper.get_conntrack_expect_table_size_path(size))

    def delete_conntrack_expect_table_size(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_conntrack_expect_table_size_path())

    def set_conntrack_tcp_loose(self, scope: str, value: str) -> "SystemBatchBuilder":
        choice("conntrack tcp loose value", value, CONNTRACK_TCP_LOOSE)
        return self.add_set(self.mapper.get_conntrack_tcp_loose_path(value))

    def delete_conntrack_tcp_loose(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_conntrack_tcp_loose_path())

    def set_conntrack_tcp_half_open(self, scope: str, count: str) -> "SystemBatchBuilder":
        self._ranged_number(count, "conntrack_tcp_half_open", "conntrack half-open connections")
        return self.add_set(self.mapper.get_conntrack_tcp_half_open_path(count))

    def delete_conntrack_tcp_half_open(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_conntrack_tcp_half_open_path())

    def set_conntrack_tcp_max_retrans(self, scope: str, count: str) -> "SystemBatchBuilder":
        self._ranged_number(count, "conntrack_tcp_max_retrans", "conntrack tcp max-retrans")
        return self.add_set(self.mapper.get_conntrack_tcp_max_retrans_path(count))

    def delete_conntrack_tcp_max_retrans(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_conntrack_tcp_max_retrans_path())

    def set_conntrack_flow_accounting(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_conntrack_flow_accounting_path())

    def delete_conntrack_flow_accounting(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_conntrack_flow_accounting_path())

    # Conntrack log
    def set_conntrack_log_event(self, scope: str, event: str, protocol: str) -> "SystemBatchBuilder":
        choice("conntrack log event", event, CONNTRACK_LOG_EVENTS)
        choice("conntrack log protocol", protocol, CONNTRACK_LOG_PROTOCOLS)
        return self.add_set(self.mapper.get_conntrack_log_event_path(event, protocol))

    def delete_conntrack_log_event(self, scope: str, event: str, protocol: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_conntrack_log_event_path(event, protocol))

    def set_conntrack_log_level(self, scope: str, level: str) -> "SystemBatchBuilder":
        choice("conntrack log level", level, CONNTRACK_LOG_LEVELS)
        return self.add_set(self.mapper.get_conntrack_log_level_path(level))

    def delete_conntrack_log_level(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_conntrack_log_level_path())

    def set_conntrack_log_queue_size(self, scope: str, size: str) -> "SystemBatchBuilder":
        self._ranged_number(size, "conntrack_log_queue_size", "conntrack log queue size")
        return self.add_set(self.mapper.get_conntrack_log_queue_size_path(size))

    def delete_conntrack_log_queue_size(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_conntrack_log_queue_size_path())

    def set_conntrack_log_timestamp(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_conntrack_log_timestamp_path())

    def delete_conntrack_log_timestamp(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_conntrack_log_timestamp_path())

    # Conntrack ignore rules
    def set_conntrack_ignore_rule(self, ip_version: str, rule: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_conntrack_ignore_rule_path(*self._rule(ip_version, rule)))

    def delete_conntrack_ignore_rule(self, ip_version: str, rule: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_conntrack_ignore_rule_path(*self._rule(ip_version, rule)))

    def set_conntrack_ignore_rule_description(self, ip_version: str, rule: str, desc: str) -> "SystemBatchBuilder":
        return self.add_set(
            self.mapper.get_conntrack_ignore_rule_description_path(*self._rule(ip_version, rule), desc)
        )

    def delete_conntrack_ignore_rule_description(self, ip_version: str, rule: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self.mapper.get_delete_conntrack_ignore_rule_description_path(*self._rule(ip_version, rule))
        )

    def set_conntrack_ignore_rule_src_address(self, ip_version: str, rule: str, addr: str) -> "SystemBatchBuilder":
        return self.add_set(
            self.mapper.get_conntrack_ignore_rule_src_address_path(*self._rule(ip_version, rule), addr)
        )

    def delete_conntrack_ignore_rule_src_address(self, ip_version: str, rule: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self.mapper.get_delete_conntrack_ignore_rule_src_address_path(*self._rule(ip_version, rule))
        )

    def set_conntrack_ignore_rule_src_port(self, ip_version: str, rule: str, port: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_conntrack_ignore_rule_src_port_path(*self._rule(ip_version, rule), port))

    def delete_conntrack_ignore_rule_src_port(self, ip_version: str, rule: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self.mapper.get_delete_conntrack_ignore_rule_src_port_path(*self._rule(ip_version, rule))
        )

    def set_conntrack_ignore_rule_dst_address(self, ip_version: str, rule: str, addr: str) -> "SystemBatchBuilder":
        return self.add_set(
            self.mapper.get_conntrack_ignore_rule_dst_address_path(*self._rule(ip_version, rule), addr)
        )

    def delete_conntrack_ignore_rule_dst_address(self, ip_version: str, rule: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self.mapper.get_delete_conntrack_ignore_rule_dst_address_path(*self._rule(ip_version, rule))
        )

    def set_conntrack_ignore_rule_dst_port(self, ip_version: str, rule: str, port: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_conntrack_ignore_rule_dst_port_path(*self._rule(ip_version, rule), port))

    def delete_conntrack_ignore_rule_dst_port(self, ip_version: str, rule: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self.mapper.get_delete_conntrack_ignore_rule_dst_port_path(*self._rule(ip_version, rule))
        )

    def set_conntrack_ignore_rule_protocol(self, ip_version: str, rule: str, proto: str) -> "SystemBatchBuilder":
        self._protocol(proto)
        return self.add_set(self.mapper.get_conntrack_ignore_rule_protocol_path(*self._rule(ip_version, rule), proto))

    def delete_conntrack_ignore_rule_protocol(self, ip_version: str, rule: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self.mapper.get_delete_conntrack_ignore_rule_protocol_path(*self._rule(ip_version, rule))
        )

    def set_conntrack_ignore_rule_inbound_interface(
        self, ip_version: str, rule: str, iface: str
    ) -> "SystemBatchBuilder":
        return self.add_set(
            self.mapper.get_conntrack_ignore_rule_inbound_interface_path(*self._rule(ip_version, rule), iface)
        )

    def delete_conntrack_ignore_rule_inbound_interface(self, ip_version: str, rule: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self.mapper.get_delete_conntrack_ignore_rule_inbound_interface_path(*self._rule(ip_version, rule))
        )

    def set_conntrack_ignore_rule_src_group(
        self, ip_version: str, rule: str, group: str, name: str
    ) -> "SystemBatchBuilder":
        family, stored = self._rule(ip_version, rule)
        path = self.mapper.get_conntrack_ignore_rule_src_group_path(
            family, stored, self._ignore_group(family, group), match_group(group, name)
        )
        return self.add_set(path)

    def delete_conntrack_ignore_rule_src_group(self, ip_version: str, rule: str, group: str) -> "SystemBatchBuilder":
        family, stored = self._rule(ip_version, rule)
        return self.add_delete(
            self.mapper.get_delete_conntrack_ignore_rule_src_group_path(family, stored, self._ignore_group(family, group))
        )

    def set_conntrack_ignore_rule_dst_group(
        self, ip_version: str, rule: str, group: str, name: str
    ) -> "SystemBatchBuilder":
        family, stored = self._rule(ip_version, rule)
        path = self.mapper.get_conntrack_ignore_rule_dst_group_path(
            family, stored, self._ignore_group(family, group), match_group(group, name)
        )
        return self.add_set(path)

    def delete_conntrack_ignore_rule_dst_group(self, ip_version: str, rule: str, group: str) -> "SystemBatchBuilder":
        family, stored = self._rule(ip_version, rule)
        return self.add_delete(
            self.mapper.get_delete_conntrack_ignore_rule_dst_group_path(family, stored, self._ignore_group(family, group))
        )

    def set_conntrack_ignore_rule_tcp_flag(self, ip_version: str, rule: str, flag: str) -> "SystemBatchBuilder":
        choice("tcp flag", flag, CONNTRACK_TCP_FLAGS)
        return self.add_set(self.mapper.get_conntrack_ignore_rule_tcp_flag_path(*self._rule(ip_version, rule), flag))

    def delete_conntrack_ignore_rule_tcp_flag(self, ip_version: str, rule: str, flag: str) -> "SystemBatchBuilder":
        choice("tcp flag", flag, CONNTRACK_TCP_FLAGS)
        return self.add_delete(self.mapper.get_conntrack_ignore_rule_tcp_flag_path(*self._rule(ip_version, rule), flag))

    def set_conntrack_ignore_rule_tcp_flag_not(self, ip_version: str, rule: str, flag: str) -> "SystemBatchBuilder":
        choice("tcp flag", flag, CONNTRACK_TCP_FLAGS)
        return self.add_set(self.mapper.get_conntrack_ignore_rule_tcp_flag_not_path(*self._rule(ip_version, rule), flag))

    def delete_conntrack_ignore_rule_tcp_flag_not(self, ip_version: str, rule: str, flag: str) -> "SystemBatchBuilder":
        choice("tcp flag", flag, CONNTRACK_TCP_FLAGS)
        return self.add_delete(self.mapper.get_conntrack_ignore_rule_tcp_flag_not_path(*self._rule(ip_version, rule), flag))

    def delete_conntrack_ignore_rule_tcp_flags(self, ip_version: str, rule: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_conntrack_ignore_rule_tcp_flags_path(*self._rule(ip_version, rule)))

    def delete_conntrack_ignore_rule_tcp_flags_not(self, ip_version: str, rule: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_conntrack_ignore_rule_tcp_flags_not_path(*self._rule(ip_version, rule)))

    # Conntrack global timeouts (1.4)
    def set_conntrack_timeout_icmp(self, scope: str, value: str) -> "SystemBatchBuilder":
        path = self._versioned_path(CONNTRACK_TIMEOUT_ICMP_NODE, "get_conntrack_timeout_icmp_path", value)
        self._ranged_number(value, "conntrack_timeout", "conntrack icmp timeout")
        return self.add_set(path)

    def delete_conntrack_timeout_icmp(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(CONNTRACK_TIMEOUT_ICMP_NODE, "get_delete_conntrack_timeout_icmp_path")
        )

    def set_conntrack_timeout_other(self, scope: str, value: str) -> "SystemBatchBuilder":
        path = self._versioned_path(CONNTRACK_TIMEOUT_OTHER_NODE, "get_conntrack_timeout_other_path", value)
        self._ranged_number(value, "conntrack_timeout", "conntrack other timeout")
        return self.add_set(path)

    def delete_conntrack_timeout_other(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(CONNTRACK_TIMEOUT_OTHER_NODE, "get_delete_conntrack_timeout_other_path")
        )

    def set_conntrack_timeout_tcp(self, scope: str, state: str, value: str) -> "SystemBatchBuilder":
        path = self._versioned_path(CONNTRACK_TIMEOUT_TCP_NODE, "get_conntrack_timeout_tcp_path", state, value)
        choice("conntrack tcp state", state, CONNTRACK_TCP_STATES)
        self._ranged_number(value, "conntrack_timeout", "conntrack tcp timeout")
        return self.add_set(path)

    def delete_conntrack_timeout_tcp(self, scope: str, state: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(CONNTRACK_TIMEOUT_TCP_NODE, "get_delete_conntrack_timeout_tcp_path", state)
        )

    def set_conntrack_timeout_udp(self, scope: str, subtype: str, value: str) -> "SystemBatchBuilder":
        path = self._versioned_path(CONNTRACK_TIMEOUT_UDP_NODE, "get_conntrack_timeout_udp_path", subtype, value)
        choice("conntrack udp state", subtype, self.mapper.conntrack_timeout_udp_states())
        self._ranged_number(value, "conntrack_timeout", "conntrack udp timeout")
        return self.add_set(path)

    def delete_conntrack_timeout_udp(self, scope: str, subtype: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(CONNTRACK_TIMEOUT_UDP_NODE, "get_delete_conntrack_timeout_udp_path", subtype)
        )

    # Conntrack timeout custom rules
    def set_conntrack_timeout_custom_rule(self, ip_version: str, rule: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_conntrack_timeout_custom_rule_path(*self._rule(ip_version, rule)))

    def delete_conntrack_timeout_custom_rule(self, ip_version: str, rule: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_conntrack_timeout_custom_rule_path(*self._rule(ip_version, rule)))

    def set_conntrack_timeout_custom_rule_description(
        self, ip_version: str, rule: str, desc: str
    ) -> "SystemBatchBuilder":
        return self.add_set(
            self.mapper.get_conntrack_timeout_custom_rule_description_path(*self._rule(ip_version, rule), desc)
        )

    def delete_conntrack_timeout_custom_rule_description(self, ip_version: str, rule: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self.mapper.get_delete_conntrack_timeout_custom_rule_description_path(*self._rule(ip_version, rule))
        )

    def set_conntrack_timeout_custom_rule_src_address(
        self, ip_version: str, rule: str, addr: str
    ) -> "SystemBatchBuilder":
        return self.add_set(
            self.mapper.get_conntrack_timeout_custom_rule_src_address_path(*self._rule(ip_version, rule), addr)
        )

    def delete_conntrack_timeout_custom_rule_src_address(self, ip_version: str, rule: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self.mapper.get_delete_conntrack_timeout_custom_rule_src_address_path(*self._rule(ip_version, rule))
        )

    def set_conntrack_timeout_custom_rule_src_port(
        self, ip_version: str, rule: str, port: str
    ) -> "SystemBatchBuilder":
        return self.add_set(
            self.mapper.get_conntrack_timeout_custom_rule_src_port_path(*self._rule(ip_version, rule), port)
        )

    def delete_conntrack_timeout_custom_rule_src_port(self, ip_version: str, rule: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self.mapper.get_delete_conntrack_timeout_custom_rule_src_port_path(*self._rule(ip_version, rule))
        )

    def set_conntrack_timeout_custom_rule_dst_address(
        self, ip_version: str, rule: str, addr: str
    ) -> "SystemBatchBuilder":
        return self.add_set(
            self.mapper.get_conntrack_timeout_custom_rule_dst_address_path(*self._rule(ip_version, rule), addr)
        )

    def delete_conntrack_timeout_custom_rule_dst_address(self, ip_version: str, rule: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self.mapper.get_delete_conntrack_timeout_custom_rule_dst_address_path(*self._rule(ip_version, rule))
        )

    def set_conntrack_timeout_custom_rule_dst_port(
        self, ip_version: str, rule: str, port: str
    ) -> "SystemBatchBuilder":
        return self.add_set(
            self.mapper.get_conntrack_timeout_custom_rule_dst_port_path(*self._rule(ip_version, rule), port)
        )

    def delete_conntrack_timeout_custom_rule_dst_port(self, ip_version: str, rule: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self.mapper.get_delete_conntrack_timeout_custom_rule_dst_port_path(*self._rule(ip_version, rule))
        )

    def set_conntrack_timeout_custom_rule_inbound_interface(
        self, ip_version: str, rule: str, iface: str
    ) -> "SystemBatchBuilder":
        return self.add_set(
            self.mapper.get_conntrack_timeout_custom_rule_inbound_interface_path(
                *self._rule(ip_version, rule), iface
            )
        )

    def delete_conntrack_timeout_custom_rule_inbound_interface(
        self, ip_version: str, rule: str
    ) -> "SystemBatchBuilder":
        return self.add_delete(
            self.mapper.get_delete_conntrack_timeout_custom_rule_inbound_interface_path(
                *self._rule(ip_version, rule)
            )
        )

    def delete_conntrack_timeout_custom_rule_protocol(
        self, ip_version: str, rule: str, protocol: str
    ) -> "SystemBatchBuilder":
        """Drop every tcp or udp timeout of a rule (the whole ``protocol <p>`` node)."""
        choice("conntrack rule protocol", protocol, CONNTRACK_RULE_PROTOCOLS)
        return self.add_delete(
            self.mapper.get_delete_conntrack_timeout_custom_rule_protocol_path(*self._rule(ip_version, rule), protocol)
        )

    def set_conntrack_timeout_custom_rule_tcp_state(
        self, ip_version: str, rule: str, state: str, value: str
    ) -> "SystemBatchBuilder":
        choice("conntrack tcp state", state, CONNTRACK_TCP_STATES)
        self._ranged_number(value, "conntrack_timeout", "conntrack tcp timeout")
        return self.add_set(
            self.mapper.get_conntrack_timeout_custom_rule_tcp_state_path(*self._rule(ip_version, rule), state, value)
        )

    def delete_conntrack_timeout_custom_rule_tcp_state(
        self, ip_version: str, rule: str, state: str
    ) -> "SystemBatchBuilder":
        return self.add_delete(
            self.mapper.get_delete_conntrack_timeout_custom_rule_tcp_state_path(*self._rule(ip_version, rule), state)
        )

    def set_conntrack_timeout_custom_rule_udp_state(
        self, ip_version: str, rule: str, subtype: str, value: str
    ) -> "SystemBatchBuilder":
        choice("conntrack udp state", subtype, CONNTRACK_RULE_UDP_STATES)
        self._ranged_number(value, "conntrack_timeout", "conntrack udp timeout")
        return self.add_set(
            self.mapper.get_conntrack_timeout_custom_rule_udp_state_path(
                *self._rule(ip_version, rule), subtype, value
            )
        )

    def delete_conntrack_timeout_custom_rule_udp_state(
        self, ip_version: str, rule: str, subtype: str
    ) -> "SystemBatchBuilder":
        return self.add_delete(
            self.mapper.get_delete_conntrack_timeout_custom_rule_udp_state_path(
                *self._rule(ip_version, rule), subtype
            )
        )

    # =========================================================================
    # Config management
    # =========================================================================

    def set_commit_revisions(self, scope: str, count: str) -> "SystemBatchBuilder":
        self._ranged_number(count, "commit_revisions", "commit revisions")
        return self.add_set(self.mapper.get_commit_revisions_path(count))

    def delete_commit_revisions(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_commit_revisions_path())

    def add_commit_archive_location(self, scope: str, url: str) -> "SystemBatchBuilder":
        if MASKED_SECRET in url:
            raise ValueError("Archive location must hold the real password, not the masked one")
        return self.add_set(self.mapper.get_commit_archive_location_path(url))

    def delete_commit_archive_location(self, scope: str, url: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_commit_archive_location_path(url))

    def delete_commit_archive(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_commit_archive_path())

    # =========================================================================
    # Static host mapping
    # =========================================================================

    def set_static_host(self, hostname: str, ip: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_static_host_inet_path(hostname, ip))

    def delete_static_host_inet(self, hostname: str, ip: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_static_host_inet_path(hostname, ip))

    def delete_static_host(self, hostname: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_static_host_path(hostname))

    def add_static_host_alias(self, hostname: str, alias: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_static_host_alias_path(hostname, alias))

    def delete_static_host_alias(self, hostname: str, alias: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_static_host_alias_path(hostname, alias))

    # =========================================================================
    # Console
    # =========================================================================

    def set_console_speed(self, device: str, speed: str) -> "SystemBatchBuilder":
        choice("console speed", speed, CONSOLE_SPEEDS)
        return self.add_set(self.mapper.get_console_speed_path(device, speed))

    def delete_console_speed(self, device: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_console_speed_path(device))

    def delete_console_device(self, device: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_console_device_path(device))

    def set_console_powersave(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_console_powersave_path())

    def delete_console_powersave(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_console_powersave_path())

    # =========================================================================
    # Watchdog (1.5)
    # =========================================================================

    def set_watchdog_timeout(self, scope: str, timeout: str) -> "SystemBatchBuilder":
        path = self._versioned_path(WATCHDOG_NODE, "get_watchdog_timeout_path", timeout)
        self._ranged_number(timeout, "watchdog_timeout", "watchdog timeout")
        return self.add_set(path)

    def delete_watchdog_timeout(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self._versioned_path(WATCHDOG_NODE, "get_delete_watchdog_timeout_path"))

    def set_watchdog_reboot_timeout(self, scope: str, timeout: str) -> "SystemBatchBuilder":
        path = self._versioned_path(WATCHDOG_NODE, "get_watchdog_reboot_timeout_path", timeout)
        self._ranged_number(timeout, "watchdog_reboot_timeout", "watchdog reboot timeout")
        return self.add_set(path)

    def delete_watchdog_reboot_timeout(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self._versioned_path(WATCHDOG_NODE, "get_delete_watchdog_reboot_timeout_path"))

    def set_watchdog_shutdown_timeout(self, scope: str, timeout: str) -> "SystemBatchBuilder":
        path = self._versioned_path(WATCHDOG_NODE, "get_watchdog_shutdown_timeout_path", timeout)
        self._ranged_number(timeout, "watchdog_shutdown_timeout", "watchdog shutdown timeout")
        return self.add_set(path)

    def delete_watchdog_shutdown_timeout(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self._versioned_path(WATCHDOG_NODE, "get_delete_watchdog_shutdown_timeout_path"))

    def set_watchdog_module(self, scope: str, module: str) -> "SystemBatchBuilder":
        return self.add_set(self._versioned_path(WATCHDOG_NODE, "get_watchdog_module_path", module))

    def delete_watchdog_module(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self._versioned_path(WATCHDOG_NODE, "get_delete_watchdog_module_path"))

    # =========================================================================
    # Wireless (1.5)
    # =========================================================================

    def set_wireless_country_code(self, scope: str, code: str) -> "SystemBatchBuilder":
        path = self._versioned_path(WIRELESS_NODE, "get_wireless_country_code_path", code)
        choice("wireless country code", code, self.mapper.wireless_country_codes())
        return self.add_set(path)

    def delete_wireless_country_code(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self._versioned_path(WIRELESS_NODE, "get_delete_wireless_country_code_path"))

    # =========================================================================
    # FRR profile (1.5) and extensions
    # =========================================================================

    def set_frr_profile(self, scope: str, profile: str) -> "SystemBatchBuilder":
        path = self._versioned_path(FRR_PROFILE_NODE, "get_frr_profile_path", profile)
        choice("FRR profile", profile, self.mapper.frr_profiles())
        return self.add_set(path)

    def delete_frr_profile(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self._versioned_path(FRR_PROFILE_NODE, "get_delete_frr_profile_path"))

    def set_frr_bmp(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_frr_bmp_path())

    def delete_frr_bmp(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_frr_bmp_path())

    def set_frr_descriptors(self, scope: str, count: str) -> "SystemBatchBuilder":
        self._ranged_number(count, "frr_descriptors", "FRR descriptors")
        return self.add_set(self.mapper.get_frr_descriptors_path(count))

    def delete_frr_descriptors(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_frr_descriptors_path())

    def set_frr_irdp(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_frr_irdp_path())

    def delete_frr_irdp(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_frr_irdp_path())

    def set_frr_snmp_daemon(self, scope: str, daemon: str) -> "SystemBatchBuilder":
        choice("FRR SNMP daemon", daemon, FRR_SNMP_DAEMONS)
        return self.add_set(self.mapper.get_frr_snmp_daemon_path(daemon))

    def delete_frr_snmp_daemon(self, scope: str, daemon: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_frr_snmp_daemon_path(daemon))

    # =========================================================================
    # Sysctl parameters
    # =========================================================================

    def set_sysctl_parameter(self, param: str, value: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_sysctl_parameter_path(param, value))

    def delete_sysctl_parameter(self, param: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_sysctl_parameter_path(param))

    # =========================================================================
    # IP settings
    # =========================================================================

    def set_ip_arp_table_size(self, scope: str, size: str) -> "SystemBatchBuilder":
        choice("ARP table size", size, TABLE_SIZES)
        return self.add_set(self.mapper.get_ip_arp_table_size_path(size))

    def delete_ip_arp_table_size(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_ip_arp_table_size_path())

    def set_ip_disable_forwarding(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_ip_disable_forwarding_path())

    def delete_ip_disable_forwarding(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_ip_disable_forwarding_path())

    def set_ip_import_table(self, table: str) -> "SystemBatchBuilder":
        self._ranged_number(table, "ip_import_table", "import table")
        return self.add_set(self.mapper.get_ip_import_table_path(table))

    def delete_ip_import_table(self, table: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_ip_import_table_path(table))

    def set_ip_multipath_layer4_hashing(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_ip_multipath_layer4_hashing_path())

    def delete_ip_multipath_layer4_hashing(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_ip_multipath_layer4_hashing_path())

    def set_ip_multipath_ignore_unreachable(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_ip_multipath_ignore_unreachable_path())

    def delete_ip_multipath_ignore_unreachable(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_ip_multipath_ignore_unreachable_path())

    def set_ip_nht_no_resolve_via_default(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_ip_nht_no_resolve_via_default_path())

    def delete_ip_nht_no_resolve_via_default(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_ip_nht_no_resolve_via_default_path())

    def set_ip_tcp_mss_base(self, scope: str, value: str) -> "SystemBatchBuilder":
        self._ranged_number(value, "ip_tcp_mss_base", "TCP MSS base")
        return self.add_set(self.mapper.get_ip_tcp_mss_base_path(value))

    def delete_ip_tcp_mss_base(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_ip_tcp_mss_base_path())

    def set_ip_tcp_mss_floor(self, scope: str, value: str) -> "SystemBatchBuilder":
        self._ranged_number(value, "ip_tcp_mss_floor", "TCP MSS floor")
        return self.add_set(self.mapper.get_ip_tcp_mss_floor_path(value))

    def delete_ip_tcp_mss_floor(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_ip_tcp_mss_floor_path())

    def set_ip_tcp_mss_probing(self, scope: str, mode: str) -> "SystemBatchBuilder":
        choice("TCP MSS probing mode", mode, TCP_MSS_PROBING)
        return self.add_set(self.mapper.get_ip_tcp_mss_probing_path(mode))

    def delete_ip_tcp_mss_probing(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_ip_tcp_mss_probing_path())

    # =========================================================================
    # IPv6 settings
    # =========================================================================

    def set_ipv6_disable_forwarding(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_ipv6_disable_forwarding_path())

    def delete_ipv6_disable_forwarding(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_ipv6_disable_forwarding_path())

    def set_ipv6_neighbor_table_size(self, scope: str, size: str) -> "SystemBatchBuilder":
        choice("IPv6 neighbor table size", size, TABLE_SIZES)
        return self.add_set(self.mapper.get_ipv6_neighbor_table_size_path(size))

    def delete_ipv6_neighbor_table_size(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_ipv6_neighbor_table_size_path())

    def set_ipv6_multipath_layer4_hashing(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_ipv6_multipath_layer4_hashing_path())

    def delete_ipv6_multipath_layer4_hashing(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_ipv6_multipath_layer4_hashing_path())

    def set_ipv6_nht_no_resolve_via_default(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_ipv6_nht_no_resolve_via_default_path())

    def delete_ipv6_nht_no_resolve_via_default(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_ipv6_nht_no_resolve_via_default_path())

    def set_ipv6_strict_dad(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_ipv6_strict_dad_path())

    def delete_ipv6_strict_dad(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_ipv6_strict_dad_path())

    # =========================================================================
    # LCD
    # =========================================================================

    def set_lcd_device(self, scope: str, device: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_lcd_device_path(device))

    def delete_lcd_device(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_lcd_device_path())

    def set_lcd_model(self, scope: str, model: str) -> "SystemBatchBuilder":
        choice("LCD model", model, self.mapper.lcd_models())
        return self.add_set(self.mapper.get_lcd_model_path(model))

    def delete_lcd_model(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_lcd_model_path())

    def delete_lcd(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_lcd_path())

    # =========================================================================
    # Logs / logrotate
    # =========================================================================

    def set_logrotate_atop_max_size(self, scope: str, size: str) -> "SystemBatchBuilder":
        self._ranged_number(size, "logrotate_atop_max_size", "atop log max size")
        return self.add_set(self.mapper.get_logrotate_atop_max_size_path(size))

    def delete_logrotate_atop_max_size(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_logrotate_atop_max_size_path())

    def set_logrotate_atop_rotate(self, scope: str, count: str) -> "SystemBatchBuilder":
        self._ranged_number(count, "logrotate_atop_rotate", "atop log rotate count")
        return self.add_set(self.mapper.get_logrotate_atop_rotate_path(count))

    def delete_logrotate_atop_rotate(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_logrotate_atop_rotate_path())

    def set_logrotate_messages_max_size(self, scope: str, size: str) -> "SystemBatchBuilder":
        self._ranged_number(size, "logrotate_messages_max_size", "messages log max size")
        return self.add_set(self.mapper.get_logrotate_messages_max_size_path(size))

    def delete_logrotate_messages_max_size(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_logrotate_messages_max_size_path())

    def set_logrotate_messages_rotate(self, scope: str, count: str) -> "SystemBatchBuilder":
        self._ranged_number(count, "logrotate_messages_rotate", "messages log rotate count")
        return self.add_set(self.mapper.get_logrotate_messages_rotate_path(count))

    def delete_logrotate_messages_rotate(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_logrotate_messages_rotate_path())

    # =========================================================================
    # System options
    # =========================================================================

    def set_option_ctrl_alt_delete(self, scope: str, action: str) -> "SystemBatchBuilder":
        choice("ctrl-alt-delete action", action, CTRL_ALT_DELETE_ACTIONS)
        return self.add_set(self.mapper.get_option_ctrl_alt_delete_path(action))

    def delete_option_ctrl_alt_delete(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_option_ctrl_alt_delete_path())

    def set_option_disable_usb_autosuspend(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_option_disable_usb_autosuspend_path())

    def delete_option_disable_usb_autosuspend(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_option_disable_usb_autosuspend_path())

    def set_option_http_client_source_address(self, scope: str, addr: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_option_http_client_source_address_path(addr))

    def delete_option_http_client_source_address(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_option_http_client_source_address_path())

    def set_option_http_client_source_interface(self, scope: str, iface: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_option_http_client_source_interface_path(iface))

    def delete_option_http_client_source_interface(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_option_http_client_source_interface_path())

    def set_option_ssh_client_source_address(self, scope: str, addr: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_option_ssh_client_source_address_path(addr))

    def delete_option_ssh_client_source_address(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_option_ssh_client_source_address_path())

    def set_option_ssh_client_source_interface(self, scope: str, iface: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_option_ssh_client_source_interface_path(iface))

    def delete_option_ssh_client_source_interface(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_option_ssh_client_source_interface_path())

    def set_option_keyboard_layout(self, scope: str, layout: str) -> "SystemBatchBuilder":
        choice("keyboard layout", layout, KEYBOARD_LAYOUTS)
        return self.add_set(self.mapper.get_option_keyboard_layout_path(layout))

    def delete_option_keyboard_layout(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_option_keyboard_layout_path())

    def set_option_reboot_on_panic(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_option_reboot_on_panic_path())

    def delete_option_reboot_on_panic(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_option_reboot_on_panic_path())

    def set_option_root_partition_auto_resize(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_option_root_partition_auto_resize_path())

    def delete_option_root_partition_auto_resize(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_option_root_partition_auto_resize_path())

    def set_option_startup_beep(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_option_startup_beep_path())

    def delete_option_startup_beep(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_option_startup_beep_path())

    def set_option_time_format(self, scope: str, fmt: str) -> "SystemBatchBuilder":
        choice("time format", fmt, TIME_FORMATS)
        return self.add_set(self.mapper.get_option_time_format_path(fmt))

    def delete_option_time_format(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_option_time_format_path())

    # Upgrade failure reboot and resource limits (1.5)
    def set_option_reboot_on_upgrade_failure(self, scope: str, minutes: str) -> "SystemBatchBuilder":
        path = self._versioned_path(
            REBOOT_ON_UPGRADE_FAILURE_NODE, "get_option_reboot_on_upgrade_failure_path", minutes
        )
        self._ranged_number(minutes, "reboot_on_upgrade_failure", "reboot-on-upgrade-failure minutes")
        return self.add_set(path)

    def delete_option_reboot_on_upgrade_failure(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(REBOOT_ON_UPGRADE_FAILURE_NODE, "get_delete_option_reboot_on_upgrade_failure_path")
        )

    def set_option_resource_limits_max_map_count(self, scope: str, value: str) -> "SystemBatchBuilder":
        path = self._versioned_path(RESOURCE_LIMITS_NODE, "get_option_resource_limits_max_map_count_path", value)
        self._auto_or_range(value, "resource_limits_max_map_count", "max-map-count")
        return self.add_set(path)

    def delete_option_resource_limits_max_map_count(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(RESOURCE_LIMITS_NODE, "get_delete_option_resource_limits_max_map_count_path")
        )

    def set_option_resource_limits_shmmax(self, scope: str, value: str) -> "SystemBatchBuilder":
        path = self._versioned_path(RESOURCE_LIMITS_NODE, "get_option_resource_limits_shmmax_path", value)
        self._auto_or_range(value, "resource_limits_shmmax", "shmmax")
        return self.add_set(path)

    def delete_option_resource_limits_shmmax(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(RESOURCE_LIMITS_NODE, "get_delete_option_resource_limits_shmmax_path")
        )

    # Kernel options both labs have
    def set_option_kernel_quiet(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_option_kernel_quiet_path())

    def delete_option_kernel_quiet(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_option_kernel_quiet_path())

    def set_option_kernel_disable_mitigations(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_option_kernel_disable_mitigations_path())

    def delete_option_kernel_disable_mitigations(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_option_kernel_disable_mitigations_path())

    def set_option_kernel_disable_power_saving(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_option_kernel_disable_power_saving_path())

    def delete_option_kernel_disable_power_saving(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_option_kernel_disable_power_saving_path())

    def set_option_kernel_debug_wireguard(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_option_kernel_debug_wireguard_path())

    def delete_option_kernel_debug_wireguard(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_option_kernel_debug_wireguard_path())

    def set_option_kernel_amd_pstate_driver(self, scope: str, driver: str) -> "SystemBatchBuilder":
        choice("AMD P-state driver", driver, AMD_PSTATE_DRIVERS)
        return self.add_set(self.mapper.get_option_kernel_amd_pstate_driver_path(driver))

    def delete_option_kernel_amd_pstate_driver(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_option_kernel_amd_pstate_driver_path())

    # Kernel options (1.5)
    def set_option_kernel_disable_hpet(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self._versioned_path(KERNEL_DISABLE_HPET_NODE, "get_option_kernel_disable_hpet_path"))

    def delete_option_kernel_disable_hpet(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self._versioned_path(KERNEL_DISABLE_HPET_NODE, "get_option_kernel_disable_hpet_path"))

    def set_option_kernel_disable_mce(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self._versioned_path(KERNEL_DISABLE_MCE_NODE, "get_option_kernel_disable_mce_path"))

    def delete_option_kernel_disable_mce(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self._versioned_path(KERNEL_DISABLE_MCE_NODE, "get_option_kernel_disable_mce_path"))

    def set_option_kernel_disable_softlockup(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(
            self._versioned_path(KERNEL_DISABLE_SOFTLOCKUP_NODE, "get_option_kernel_disable_softlockup_path")
        )

    def delete_option_kernel_disable_softlockup(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(KERNEL_DISABLE_SOFTLOCKUP_NODE, "get_option_kernel_disable_softlockup_path")
        )

    def set_option_kernel_cpu_disable_nmi_watchdog(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(
            self._versioned_path(KERNEL_CPU_NODE, "get_option_kernel_cpu_disable_nmi_watchdog_path")
        )

    def delete_option_kernel_cpu_disable_nmi_watchdog(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(KERNEL_CPU_NODE, "get_option_kernel_cpu_disable_nmi_watchdog_path")
        )

    def set_option_kernel_cpu_isolate(self, scope: str, cpus: str) -> "SystemBatchBuilder":
        path = self._versioned_path(KERNEL_CPU_NODE, "get_option_kernel_cpu_isolate_path", cpus)
        self._cpu_set(cpus)
        return self.add_set(path)

    def delete_option_kernel_cpu_isolate(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self._versioned_path(KERNEL_CPU_NODE, "get_delete_option_kernel_cpu_isolate_path"))

    def set_option_kernel_cpu_nohz_full(self, scope: str, cpus: str) -> "SystemBatchBuilder":
        path = self._versioned_path(KERNEL_CPU_NODE, "get_option_kernel_cpu_nohz_full_path", cpus)
        self._cpu_set(cpus)
        return self.add_set(path)

    def delete_option_kernel_cpu_nohz_full(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self._versioned_path(KERNEL_CPU_NODE, "get_delete_option_kernel_cpu_nohz_full_path"))

    def set_option_kernel_cpu_rcu_no_cbs(self, scope: str, cpus: str) -> "SystemBatchBuilder":
        path = self._versioned_path(KERNEL_CPU_NODE, "get_option_kernel_cpu_rcu_no_cbs_path", cpus)
        self._cpu_set(cpus)
        return self.add_set(path)

    def delete_option_kernel_cpu_rcu_no_cbs(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self._versioned_path(KERNEL_CPU_NODE, "get_delete_option_kernel_cpu_rcu_no_cbs_path"))

    def set_option_kernel_memory_default_hugepage_size(self, scope: str, size: str) -> "SystemBatchBuilder":
        path = self._versioned_path(KERNEL_MEMORY_NODE, "get_option_kernel_memory_default_hugepage_size_path", size)
        choice("hugepage size", size, self.mapper.hugepage_sizes())
        return self.add_set(path)

    def delete_option_kernel_memory_default_hugepage_size(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(KERNEL_MEMORY_NODE, "get_delete_option_kernel_memory_default_hugepage_size_path")
        )

    def set_option_kernel_memory_disable_numa_balancing(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(
            self._versioned_path(KERNEL_MEMORY_NODE, "get_option_kernel_memory_disable_numa_balancing_path")
        )

    def delete_option_kernel_memory_disable_numa_balancing(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(KERNEL_MEMORY_NODE, "get_option_kernel_memory_disable_numa_balancing_path")
        )

    def set_option_kernel_memory_hugepage_size(self, size: str) -> "SystemBatchBuilder":
        path = self._versioned_path(KERNEL_MEMORY_NODE, "get_option_kernel_memory_hugepage_size_path", size)
        choice("hugepage size", size, self.mapper.hugepage_sizes())
        return self.add_set(path)

    def set_option_kernel_memory_hugepage_count(self, size: str, count: str) -> "SystemBatchBuilder":
        path = self._versioned_path(KERNEL_MEMORY_NODE, "get_option_kernel_memory_hugepage_count_path", size, count)
        choice("hugepage size", size, self.mapper.hugepage_sizes())
        self._ranged_number(count, "hugepage_count", "hugepage count")
        return self.add_set(path)

    def delete_option_kernel_memory_hugepage_size(self, size: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(KERNEL_MEMORY_NODE, "get_option_kernel_memory_hugepage_size_path", size)
        )

    # =========================================================================
    # Proxy
    # =========================================================================

    def set_proxy_url(self, scope: str, url: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_proxy_url_path(url))

    def delete_proxy_url(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_proxy_url_path())

    def set_proxy_port(self, scope: str, port: str) -> "SystemBatchBuilder":
        self._ranged_number(port, "proxy_port", "proxy port")
        return self.add_set(self.mapper.get_proxy_port_path(port))

    def delete_proxy_port(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_proxy_port_path())

    def set_proxy_username(self, scope: str, username: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_proxy_username_path(username))

    def delete_proxy_username(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_proxy_username_path())

    def set_proxy_password(self, scope: str, password: str) -> "SystemBatchBuilder":
        if password == MASKED_SECRET:
            raise ValueError("Proxy password must be the real password, not the masked one")
        return self.add_set(self.mapper.get_proxy_password_path(password))

    def delete_proxy_password(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_proxy_password_path())

    def delete_proxy(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_proxy_path())

    # =========================================================================
    # Flow accounting
    # =========================================================================

    def set_flow_accounting_enable_egress(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_flow_accounting_enable_egress_path())

    def delete_flow_accounting_enable_egress(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_flow_accounting_enable_egress_path())

    # Daemon settings (1.4)
    def set_flow_accounting_buffer_size(self, scope: str, size: str) -> "SystemBatchBuilder":
        path = self._versioned_path(FLOW_BUFFER_SIZE_NODE, "get_flow_accounting_buffer_size_path", size)
        self._ranged_number(size, "flow_accounting_buffer_size", "flow-accounting buffer size")
        return self.add_set(path)

    def delete_flow_accounting_buffer_size(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(FLOW_BUFFER_SIZE_NODE, "get_delete_flow_accounting_buffer_size_path")
        )

    def set_flow_accounting_disable_imt(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self._versioned_path(FLOW_DISABLE_IMT_NODE, "get_flow_accounting_disable_imt_path"))

    def delete_flow_accounting_disable_imt(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self._versioned_path(FLOW_DISABLE_IMT_NODE, "get_flow_accounting_disable_imt_path"))

    def set_flow_accounting_packet_length(self, scope: str, length: str) -> "SystemBatchBuilder":
        path = self._versioned_path(FLOW_PACKET_LENGTH_NODE, "get_flow_accounting_packet_length_path", length)
        self._ranged_number(length, "flow_accounting_packet_length", "flow-accounting packet length")
        return self.add_set(path)

    def delete_flow_accounting_packet_length(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(FLOW_PACKET_LENGTH_NODE, "get_delete_flow_accounting_packet_length_path")
        )

    def set_flow_accounting_syslog_facility(self, scope: str, facility: str) -> "SystemBatchBuilder":
        path = self._versioned_path(FLOW_SYSLOG_FACILITY_NODE, "get_flow_accounting_syslog_facility_path", facility)
        choice("flow-accounting syslog facility", facility, self.mapper.flow_syslog_facilities())
        return self.add_set(path)

    def delete_flow_accounting_syslog_facility(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(FLOW_SYSLOG_FACILITY_NODE, "get_delete_flow_accounting_syslog_facility_path")
        )

    # Interfaces and NetFlow
    def set_flow_accounting_interface(self, scope: str, iface: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_flow_accounting_interface_path(iface))

    def delete_flow_accounting_interface(self, scope: str, iface: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_flow_accounting_interface_path(iface))

    def set_flow_accounting_netflow_engine_id(self, scope: str, engine_id: str) -> "SystemBatchBuilder":
        self._engine_id(engine_id)
        return self.add_set(self.mapper.get_flow_accounting_netflow_engine_id_path(engine_id))

    def delete_flow_accounting_netflow_engine_id(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_flow_accounting_netflow_engine_id_path())

    def set_flow_accounting_netflow_max_flows(self, scope: str, count: str) -> "SystemBatchBuilder":
        self._ranged_number(count, "netflow_max_flows", "NetFlow max flows")
        return self.add_set(self.mapper.get_flow_accounting_netflow_max_flows_path(count))

    def delete_flow_accounting_netflow_max_flows(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_flow_accounting_netflow_max_flows_path())

    def set_flow_accounting_netflow_sampling_rate(self, scope: str, rate: str) -> "SystemBatchBuilder":
        self._ranged_number(rate, "netflow_sampling_rate", "NetFlow sampling rate")
        return self.add_set(self.mapper.get_flow_accounting_netflow_sampling_rate_path(rate))

    def delete_flow_accounting_netflow_sampling_rate(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_flow_accounting_netflow_sampling_rate_path())

    def set_flow_accounting_netflow_server(self, server: str) -> "SystemBatchBuilder":
        ip_address("NetFlow server", server)
        return self.add_set(self.mapper.get_flow_accounting_netflow_server_path(server))

    def delete_flow_accounting_netflow_server(self, server: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_flow_accounting_netflow_server_path(server))

    def set_flow_accounting_netflow_server_port(self, server: str, port: str) -> "SystemBatchBuilder":
        ip_address("NetFlow server", server)
        self._ranged_number(port, "netflow_server_port", "NetFlow server port")
        return self.add_set(self.mapper.get_flow_accounting_netflow_server_port_path(server, port))

    def delete_flow_accounting_netflow_server_port(self, server: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_flow_accounting_netflow_server_port_path(server))

    def set_flow_accounting_netflow_version(self, scope: str, version: str) -> "SystemBatchBuilder":
        choice("NetFlow version", version, NETFLOW_VERSIONS)
        return self.add_set(self.mapper.get_flow_accounting_netflow_version_path(version))

    def delete_flow_accounting_netflow_version(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_flow_accounting_netflow_version_path())

    # One source address for every server (1.4)
    def set_flow_accounting_netflow_source_address(self, scope: str, addr: str) -> "SystemBatchBuilder":
        path = self._versioned_path(
            NETFLOW_SOURCE_ADDRESS_NODE, "get_flow_accounting_netflow_source_address_path", addr
        )
        ip_address("NetFlow source address", addr)
        return self.add_set(path)

    def delete_flow_accounting_netflow_source_address(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(
                NETFLOW_SOURCE_ADDRESS_NODE, "get_delete_flow_accounting_netflow_source_address_path"
            )
        )

    # Flow timeouts: eight on 1.4, two on 1.5
    def set_flow_accounting_netflow_timeout(self, scope: str, timer: str, seconds: str) -> "SystemBatchBuilder":
        path = self._versioned_path(NETFLOW_TIMEOUT_NODE, "get_flow_accounting_netflow_timeout_path", timer, seconds)
        choice("NetFlow timeout", timer, self.mapper.netflow_timeouts())
        self._ranged_number(seconds, "netflow_timeout", "NetFlow timeout")
        return self.add_set(path)

    def delete_flow_accounting_netflow_timeout(self, scope: str, timer: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(NETFLOW_TIMEOUT_NODE, "get_delete_flow_accounting_netflow_timeout_path", timer)
        )

    def set_flow_accounting_netflow_active_timeout(self, scope: str, timeout: str) -> "SystemBatchBuilder":
        path = self._versioned_path(
            NETFLOW_ACTIVE_TIMEOUT_NODE, "get_flow_accounting_netflow_active_timeout_path", timeout
        )
        self._ranged_number(timeout, "netflow_active_timeout", "NetFlow active timeout")
        return self.add_set(path)

    def delete_flow_accounting_netflow_active_timeout(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(NETFLOW_ACTIVE_TIMEOUT_NODE, "get_delete_flow_accounting_netflow_active_timeout_path")
        )

    def set_flow_accounting_netflow_inactive_timeout(self, scope: str, timeout: str) -> "SystemBatchBuilder":
        path = self._versioned_path(
            NETFLOW_INACTIVE_TIMEOUT_NODE, "get_flow_accounting_netflow_inactive_timeout_path", timeout
        )
        self._ranged_number(timeout, "netflow_inactive_timeout", "NetFlow inactive timeout")
        return self.add_set(path)

    def delete_flow_accounting_netflow_inactive_timeout(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(
                NETFLOW_INACTIVE_TIMEOUT_NODE, "get_delete_flow_accounting_netflow_inactive_timeout_path"
            )
        )

    # Per-server source (1.5)
    def set_flow_accounting_netflow_server_source_address(self, server: str, addr: str) -> "SystemBatchBuilder":
        path = self._versioned_path(
            NETFLOW_SERVER_SOURCE_ADDRESS_NODE,
            "get_flow_accounting_netflow_server_source_address_path",
            server,
            addr,
        )
        ip_address("NetFlow server", server)
        ip_address("NetFlow server source address", addr)
        return self.add_set(path)

    def delete_flow_accounting_netflow_server_source_address(self, server: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(
                NETFLOW_SERVER_SOURCE_ADDRESS_NODE,
                "get_delete_flow_accounting_netflow_server_source_address_path",
                server,
            )
        )

    def set_flow_accounting_netflow_server_source_interface(self, server: str, iface: str) -> "SystemBatchBuilder":
        path = self._versioned_path(
            NETFLOW_SERVER_SOURCE_INTERFACE_NODE,
            "get_flow_accounting_netflow_server_source_interface_path",
            server,
            iface,
        )
        ip_address("NetFlow server", server)
        return self.add_set(path)

    def delete_flow_accounting_netflow_server_source_interface(self, server: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(
                NETFLOW_SERVER_SOURCE_INTERFACE_NODE,
                "get_delete_flow_accounting_netflow_server_source_interface_path",
                server,
            )
        )

    def set_flow_accounting_vrf(self, scope: str, vrf: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_flow_accounting_vrf_path(vrf))

    def delete_flow_accounting_vrf(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_flow_accounting_vrf_path())

    def delete_flow_accounting_netflow(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_flow_accounting_netflow_path())

    def delete_flow_accounting(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_flow_accounting_path())

    # =========================================================================
    # sFlow
    # =========================================================================

    def set_sflow_agent_address(self, scope: str, addr: str) -> "SystemBatchBuilder":
        ip_address("sFlow agent address", addr)
        return self.add_set(self.mapper.get_sflow_agent_address_path(addr))

    def delete_sflow_agent_address(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_sflow_agent_address_path())

    def set_sflow_agent_interface(self, scope: str, iface: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_sflow_agent_interface_path(iface))

    def delete_sflow_agent_interface(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_sflow_agent_interface_path())

    def set_sflow_drop_monitor_limit(self, scope: str, limit: str) -> "SystemBatchBuilder":
        self._ranged_number(limit, "sflow_drop_monitor_limit", "sFlow drop monitor limit")
        return self.add_set(self.mapper.get_sflow_drop_monitor_limit_path(limit))

    def delete_sflow_drop_monitor_limit(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_sflow_drop_monitor_limit_path())

    # Egress sampling (1.5)
    def set_sflow_enable_egress(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self._versioned_path(SFLOW_ENABLE_EGRESS_NODE, "get_sflow_enable_egress_path"))

    def delete_sflow_enable_egress(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self._versioned_path(SFLOW_ENABLE_EGRESS_NODE, "get_sflow_enable_egress_path"))

    # VPP sampling (1.5)
    def set_sflow_vpp(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self._versioned_path(SFLOW_VPP_NODE, "get_sflow_vpp_path"))

    def delete_sflow_vpp(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self._versioned_path(SFLOW_VPP_NODE, "get_sflow_vpp_path"))

    def set_sflow_interface(self, scope: str, iface: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_sflow_interface_path(iface))

    def delete_sflow_interface(self, scope: str, iface: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_sflow_interface_path(iface))

    def set_sflow_polling(self, scope: str, interval: str) -> "SystemBatchBuilder":
        self._ranged_number(interval, "sflow_polling", "sFlow polling interval")
        return self.add_set(self.mapper.get_sflow_polling_path(interval))

    def delete_sflow_polling(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_sflow_polling_path())

    def set_sflow_sampling_rate(self, scope: str, rate: str) -> "SystemBatchBuilder":
        self._ranged_number(rate, "sflow_sampling_rate", "sFlow sampling rate")
        return self.add_set(self.mapper.get_sflow_sampling_rate_path(rate))

    def delete_sflow_sampling_rate(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_sflow_sampling_rate_path())

    def set_sflow_server(self, server: str) -> "SystemBatchBuilder":
        ip_address("sFlow server", server)
        return self.add_set(self.mapper.get_sflow_server_path(server))

    def delete_sflow_server(self, server: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_sflow_server_path(server))

    def set_sflow_server_port(self, server: str, port: str) -> "SystemBatchBuilder":
        ip_address("sFlow server", server)
        self._ranged_number(port, "sflow_server_port", "sFlow server port")
        return self.add_set(self.mapper.get_sflow_server_port_path(server, port))

    def delete_sflow_server_port(self, server: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_sflow_server_port_path(server))

    def set_sflow_vrf(self, scope: str, vrf: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_sflow_vrf_path(vrf))

    def delete_sflow_vrf(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_sflow_vrf_path())

    def delete_sflow(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_sflow_path())

    # flow-accounting sflow (1.4, beside ``system sflow``)
    def set_flow_accounting_sflow_agent_address(self, scope: str, addr: str) -> "SystemBatchBuilder":
        path = self._versioned_path(FLOW_ACCOUNTING_SFLOW_NODE, "get_flow_accounting_sflow_agent_address_path", addr)
        ipv4_address("flow-accounting sFlow agent address", addr)
        return self.add_set(path)

    def delete_flow_accounting_sflow_agent_address(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(FLOW_ACCOUNTING_SFLOW_NODE, "get_delete_flow_accounting_sflow_agent_address_path")
        )

    def set_flow_accounting_sflow_sampling_rate(self, scope: str, rate: str) -> "SystemBatchBuilder":
        path = self._versioned_path(FLOW_ACCOUNTING_SFLOW_NODE, "get_flow_accounting_sflow_sampling_rate_path", rate)
        self._ranged_number(rate, "flow_accounting_sflow_sampling_rate", "flow-accounting sFlow sampling rate")
        return self.add_set(path)

    def delete_flow_accounting_sflow_sampling_rate(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(FLOW_ACCOUNTING_SFLOW_NODE, "get_delete_flow_accounting_sflow_sampling_rate_path")
        )

    def set_flow_accounting_sflow_source_address(self, scope: str, addr: str) -> "SystemBatchBuilder":
        path = self._versioned_path(FLOW_ACCOUNTING_SFLOW_NODE, "get_flow_accounting_sflow_source_address_path", addr)
        ip_address("flow-accounting sFlow source address", addr)
        return self.add_set(path)

    def delete_flow_accounting_sflow_source_address(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(FLOW_ACCOUNTING_SFLOW_NODE, "get_delete_flow_accounting_sflow_source_address_path")
        )

    def set_flow_accounting_sflow_server(self, server: str) -> "SystemBatchBuilder":
        path = self._versioned_path(FLOW_ACCOUNTING_SFLOW_NODE, "get_flow_accounting_sflow_server_path", server)
        ip_address("flow-accounting sFlow server", server)
        return self.add_set(path)

    def delete_flow_accounting_sflow_server(self, server: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(FLOW_ACCOUNTING_SFLOW_NODE, "get_flow_accounting_sflow_server_path", server)
        )

    def set_flow_accounting_sflow_server_port(self, server: str, port: str) -> "SystemBatchBuilder":
        path = self._versioned_path(
            FLOW_ACCOUNTING_SFLOW_NODE, "get_flow_accounting_sflow_server_port_path", server, port
        )
        ip_address("flow-accounting sFlow server", server)
        self._ranged_number(port, "flow_accounting_sflow_server_port", "flow-accounting sFlow server port")
        return self.add_set(path)

    def delete_flow_accounting_sflow_server_port(self, server: str) -> "SystemBatchBuilder":
        return self.add_delete(
            self._versioned_path(FLOW_ACCOUNTING_SFLOW_NODE, "get_delete_flow_accounting_sflow_server_port_path", server)
        )

    def delete_flow_accounting_sflow(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self._versioned_path(FLOW_ACCOUNTING_SFLOW_NODE, "get_delete_flow_accounting_sflow_path"))

    # =========================================================================
    # Conntrack rule reorder (the reorder route; not a batch op)
    # =========================================================================

    def reorder_conntrack_rules(
        self, table: str, ip_version: str, rules: Dict[str, Any], order: Sequence[str]
    ) -> bool:
        """Renumber the rules of one table and family so they run in ``order``.

        ``rules`` is the raw ``rule`` node (number -> subtree) as the device
        returns it; ``order`` is every configured rule number, in the new
        order. A rule whose number changes (``reorder_moves``) is deleted and
        re-created from its raw subtree under the new number, so every child
        survives, including the ones the config parse ignores. Returns False
        (and adds nothing) when no number changes. ValueError when ``order``
        is not exactly the configured numbers.
        """
        choice("conntrack rule table", table, CONNTRACK_RULE_TABLES)
        family = self._family(ip_version)
        moves = reorder_moves(rules, order)
        for old, _new in moves:
            self.add_delete(self.mapper.conntrack_rule_path(table, family, old))
        for old, new in moves:
            for path in self.mapper.conntrack_rule_tree_paths(table, family, new, rules[old]):
                self.add_set(path)
        return bool(moves)

    # =========================================================================
    # Task scheduler
    # =========================================================================

    def set_task_scheduler_task(self, name: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_task_scheduler_task_path(name))

    def delete_task_scheduler_task(self, name: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_task_scheduler_task_path(name))

    def set_task_crontab_spec(self, name: str, spec: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_task_crontab_spec_path(name, spec))

    def delete_task_crontab_spec(self, name: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_task_crontab_spec_path(name))

    def set_task_interval(self, name: str, interval: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_task_interval_path(name, interval))

    def delete_task_interval(self, name: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_task_interval_path(name))

    def set_task_executable_path(self, name: str, path: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_task_executable_path_path(name, path))

    def delete_task_executable_path(self, name: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_task_executable_path_path(name))

    def set_task_executable_arguments(self, name: str, args: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_task_executable_arguments_path(name, args))

    def delete_task_executable_arguments(self, name: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_task_executable_arguments_path(name))

    # =========================================================================
    # Update check
    # =========================================================================

    def set_update_check_auto_check(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_update_check_auto_check_path())

    def delete_update_check_auto_check(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_update_check_auto_check_path())

    def set_update_check_url(self, scope: str, url: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_update_check_url_path(url))

    def delete_update_check_url(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_delete_update_check_url_path())

    # =========================================================================
    # Acceleration
    # =========================================================================

    def set_acceleration_qat(self, scope: str) -> "SystemBatchBuilder":
        return self.add_set(self.mapper.get_acceleration_qat_path())

    def delete_acceleration_qat(self, scope: str) -> "SystemBatchBuilder":
        return self.add_delete(self.mapper.get_acceleration_qat_path())
