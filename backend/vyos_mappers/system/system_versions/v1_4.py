"""VyOS 1.4 system mapper.

On 1.4 the local syslog target is ``global`` and remote hosts sit under
``host``; ``preserve-fqdn`` and ``marker`` sit under ``global``; the
flow-accounting ``interface`` list sits directly under ``flow-accounting``; and
these nodes exist only here (lab template tree)::

  syslog file <name> facility <f> level <l>
  syslog file <name> archive file|size <number>
  syslog user <name> facility <f> level <l>
  syslog vrf <name>                      one for every remote host
  conntrack timeout icmp|other <1-21474836>
  conntrack timeout tcp <state> <1-21474836>
  conntrack timeout udp other|stream <1-21474836>
  flow-accounting buffer-size <u32>, packet-length <128-750>
  flow-accounting disable-imt
  flow-accounting syslog-facility <facility>
  flow-accounting netflow source-address <ip>
  flow-accounting netflow timeout <timer> <0-2147483647>
  flow-accounting sflow agent-address|source-address <ip>, sampling-rate <u32>,
    server <ip> port <1025-65535>

Path methods do not re-check the node: the builder already called
``require_node``.
"""

from typing import Dict, List, Tuple

from vyos_builders.value_checks import vrf_name

from ..system import FLOW_ACCOUNTING, SYSLOG, SystemMapper

CONNTRACK_TIMEOUT = ["system", "conntrack", "timeout"]
FLOW_ACCOUNTING_SFLOW = FLOW_ACCOUNTING + ["sflow"]

# Child nodes of ``conntrack timeout udp``.
CONNTRACK_UDP_STATES: Tuple[str, ...] = ("other", "stream")

# ``flow-accounting syslog-facility`` (lab ``allowed:``): the syslog list with ``protocols`` and ``security``.
FLOW_SYSLOG_FACILITIES: Tuple[str, ...] = (
    "auth",
    "authpriv",
    "cron",
    "daemon",
    "kern",
    "lpr",
    "mail",
    "mark",
    "news",
    "protocols",
    "security",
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
# Child nodes of ``flow-accounting netflow timeout``.
NETFLOW_TIMEOUTS: Tuple[str, ...] = (
    "expiry-interval",
    "flow-generic",
    "icmp",
    "max-active-life",
    "tcp-fin",
    "tcp-generic",
    "tcp-rst",
    "udp",
)

# Bounds of the 1.4-only leaves, and those 1.5 has with other bounds.
RANGES_V1_4: Dict[str, Dict[str, int]] = {
    # conntrack log queue-size: val_help (the error text) says 100.
    "conntrack_log_queue_size": {"min": 100, "max": 999999},
    # ``global marker interval`` is ``numeric --positive`` (no upper bound; u32 here).
    "syslog_marker_interval": {"min": 1, "max": 4294967295},
    # ``file <name> archive`` file and size are ``[0-9]+`` (no upper bound; u32 here).
    "syslog_file_archive_file": {"min": 0, "max": 4294967295},
    "syslog_file_archive_size": {"min": 0, "max": 4294967295},
    "flow_accounting_buffer_size": {"min": 0, "max": 4294967295},
    "flow_accounting_packet_length": {"min": 128, "max": 750},
    "flow_accounting_sflow_sampling_rate": {"min": 0, "max": 4294967295},
    "flow_accounting_sflow_server_port": {"min": 1025, "max": 65535},
    # Every ``netflow timeout`` leaf, in seconds.
    "netflow_timeout": {"min": 0, "max": 2147483647},
}


class SystemMapperV1_4(SystemMapper):
    """VyOS 1.4 system mapper."""

    SYSLOG_LOCAL = "global"
    SYSLOG_REMOTE = "host"
    SYSLOG_SETTINGS_PARENT: Tuple[str, ...] = ("global",)
    FLOW_INTERFACE_PARENT: Tuple[str, ...] = ()

    # =========================================================================
    # Value lists
    # =========================================================================

    def conntrack_timeout_udp_states(self) -> Tuple[str, ...]:
        return CONNTRACK_UDP_STATES

    def flow_syslog_facilities(self) -> Tuple[str, ...]:
        return FLOW_SYSLOG_FACILITIES

    def netflow_timeouts(self) -> Tuple[str, ...]:
        return NETFLOW_TIMEOUTS

    def netflow_is_optional(self) -> bool:
        return True

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {**super().ranges(), **{key: dict(bounds) for key, bounds in RANGES_V1_4.items()}}

    # =========================================================================
    # Syslog file and user targets, and the VRF
    # =========================================================================

    def get_syslog_file_facility_path(self, filename: str, facility: str, level: str) -> List[str]:
        return self.get_delete_syslog_file_facility_path(filename, facility) + ["level", level]

    def get_delete_syslog_file_facility_path(self, filename: str, facility: str) -> List[str]:
        return self.get_delete_syslog_file_path(filename) + ["facility", facility]

    def get_delete_syslog_file_path(self, filename: str) -> List[str]:
        return SYSLOG + ["file", filename]

    def get_syslog_file_archive_file_path(self, filename: str, count: str) -> List[str]:
        return self.get_delete_syslog_file_archive_file_path(filename) + [count]

    def get_delete_syslog_file_archive_file_path(self, filename: str) -> List[str]:
        return self.get_delete_syslog_file_path(filename) + ["archive", "file"]

    def get_syslog_file_archive_size_path(self, filename: str, size: str) -> List[str]:
        return self.get_delete_syslog_file_archive_size_path(filename) + [size]

    def get_delete_syslog_file_archive_size_path(self, filename: str) -> List[str]:
        return self.get_delete_syslog_file_path(filename) + ["archive", "size"]

    def get_syslog_user_facility_path(self, username: str, facility: str, level: str) -> List[str]:
        return self.get_delete_syslog_user_facility_path(username, facility) + ["level", level]

    def get_delete_syslog_user_facility_path(self, username: str, facility: str) -> List[str]:
        return self.get_delete_syslog_user_path(username) + ["facility", facility]

    def get_delete_syslog_user_path(self, username: str) -> List[str]:
        return SYSLOG + ["user", username]

    def get_syslog_vrf_path(self, vrf: str) -> List[str]:
        return self.get_delete_syslog_vrf_path() + [vrf_name("syslog vrf", vrf, None)]

    def get_delete_syslog_vrf_path(self) -> List[str]:
        return SYSLOG + ["vrf"]

    # =========================================================================
    # Conntrack global timeouts
    # =========================================================================

    def get_conntrack_timeout_icmp_path(self, value: str) -> List[str]:
        return self.get_delete_conntrack_timeout_icmp_path() + [value]

    def get_delete_conntrack_timeout_icmp_path(self) -> List[str]:
        return CONNTRACK_TIMEOUT + ["icmp"]

    def get_conntrack_timeout_other_path(self, value: str) -> List[str]:
        return self.get_delete_conntrack_timeout_other_path() + [value]

    def get_delete_conntrack_timeout_other_path(self) -> List[str]:
        return CONNTRACK_TIMEOUT + ["other"]

    def get_conntrack_timeout_tcp_path(self, state: str, value: str) -> List[str]:
        return self.get_delete_conntrack_timeout_tcp_path(state) + [value]

    def get_delete_conntrack_timeout_tcp_path(self, state: str) -> List[str]:
        return CONNTRACK_TIMEOUT + ["tcp", state]

    def get_conntrack_timeout_udp_path(self, subtype: str, value: str) -> List[str]:
        return self.get_delete_conntrack_timeout_udp_path(subtype) + [value]

    def get_delete_conntrack_timeout_udp_path(self, subtype: str) -> List[str]:
        return CONNTRACK_TIMEOUT + ["udp", subtype]

    # =========================================================================
    # Flow accounting daemon (uacctd)
    # =========================================================================

    def get_flow_accounting_buffer_size_path(self, size: str) -> List[str]:
        return self.get_delete_flow_accounting_buffer_size_path() + [size]

    def get_delete_flow_accounting_buffer_size_path(self) -> List[str]:
        return FLOW_ACCOUNTING + ["buffer-size"]

    def get_flow_accounting_disable_imt_path(self) -> List[str]:
        return FLOW_ACCOUNTING + ["disable-imt"]

    def get_flow_accounting_packet_length_path(self, length: str) -> List[str]:
        return self.get_delete_flow_accounting_packet_length_path() + [length]

    def get_delete_flow_accounting_packet_length_path(self) -> List[str]:
        return FLOW_ACCOUNTING + ["packet-length"]

    def get_flow_accounting_syslog_facility_path(self, facility: str) -> List[str]:
        return self.get_delete_flow_accounting_syslog_facility_path() + [facility]

    def get_delete_flow_accounting_syslog_facility_path(self) -> List[str]:
        return FLOW_ACCOUNTING + ["syslog-facility"]

    # =========================================================================
    # NetFlow source address (one for every server) and timeouts
    # =========================================================================

    def get_flow_accounting_netflow_source_address_path(self, addr: str) -> List[str]:
        return self.get_delete_flow_accounting_netflow_source_address_path() + [addr]

    def get_delete_flow_accounting_netflow_source_address_path(self) -> List[str]:
        return FLOW_ACCOUNTING + ["netflow", "source-address"]

    def get_flow_accounting_netflow_timeout_path(self, timer: str, seconds: str) -> List[str]:
        return self.get_delete_flow_accounting_netflow_timeout_path(timer) + [seconds]

    def get_delete_flow_accounting_netflow_timeout_path(self, timer: str) -> List[str]:
        return FLOW_ACCOUNTING + ["netflow", "timeout", timer]

    # =========================================================================
    # flow-accounting sflow (beside ``system sflow``, which 1.4 also has)
    # =========================================================================

    def get_flow_accounting_sflow_agent_address_path(self, addr: str) -> List[str]:
        return self.get_delete_flow_accounting_sflow_agent_address_path() + [addr]

    def get_delete_flow_accounting_sflow_agent_address_path(self) -> List[str]:
        return FLOW_ACCOUNTING_SFLOW + ["agent-address"]

    def get_flow_accounting_sflow_sampling_rate_path(self, rate: str) -> List[str]:
        return self.get_delete_flow_accounting_sflow_sampling_rate_path() + [rate]

    def get_delete_flow_accounting_sflow_sampling_rate_path(self) -> List[str]:
        return FLOW_ACCOUNTING_SFLOW + ["sampling-rate"]

    def get_flow_accounting_sflow_source_address_path(self, addr: str) -> List[str]:
        return self.get_delete_flow_accounting_sflow_source_address_path() + [addr]

    def get_delete_flow_accounting_sflow_source_address_path(self) -> List[str]:
        return FLOW_ACCOUNTING_SFLOW + ["source-address"]

    def get_flow_accounting_sflow_server_path(self, server: str) -> List[str]:
        """``server`` is a tag node: the path names the server it creates or removes."""
        return FLOW_ACCOUNTING_SFLOW + ["server", server]

    def get_flow_accounting_sflow_server_port_path(self, server: str, port: str) -> List[str]:
        return self.get_delete_flow_accounting_sflow_server_port_path(server) + [port]

    def get_delete_flow_accounting_sflow_server_port_path(self, server: str) -> List[str]:
        return self.get_flow_accounting_sflow_server_path(server) + ["port"]

    def get_delete_flow_accounting_sflow_path(self) -> List[str]:
        return list(FLOW_ACCOUNTING_SFLOW)
