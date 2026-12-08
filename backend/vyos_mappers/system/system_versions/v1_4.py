"""VyOS 1.4 system mapper.

On 1.4 the local syslog target is ``global`` and remote hosts sit under
``host``; ``preserve-fqdn`` and ``marker`` sit under ``global``; the
flow-accounting ``interface`` list sits directly under ``flow-accounting``; and
these nodes exist only here (lab template tree)::

  syslog file <name> facility <f> level <l>
  syslog user <name> facility <f> level <l>
  conntrack timeout icmp|other <1-21474836>
  conntrack timeout tcp <state> <1-21474836>
  conntrack timeout udp other|stream <1-21474836>
  flow-accounting netflow source-address <ip>
  flow-accounting sflow agent-address <ip>, sampling-rate <u32>,
    server <ip> port <1025-65535>

Path methods do not re-check the node: the builder already called
``require_node``.
"""

from typing import Dict, List, Tuple

from ..system import FLOW_ACCOUNTING, SYSLOG, SystemMapper

CONNTRACK_TIMEOUT = ["system", "conntrack", "timeout"]
FLOW_ACCOUNTING_SFLOW = FLOW_ACCOUNTING + ["sflow"]

# Child nodes of ``conntrack timeout udp``.
CONNTRACK_UDP_STATES: Tuple[str, ...] = ("other", "stream")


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

    def netflow_is_optional(self) -> bool:
        return True

    def value_ranges(self) -> Dict[str, Tuple[int, int]]:
        return {
            **super().value_ranges(),
            # conntrack log queue-size: val_help (the error text) says 100.
            "conntrack_log_queue_size": (100, 999999),
            # ``global marker interval`` is ``numeric --positive`` (no upper bound; u32 here).
            "syslog_marker_interval": (1, 4294967295),
            "flow_accounting_sflow_sampling_rate": (0, 4294967295),
            "flow_accounting_sflow_server_port": (1025, 65535),
        }

    # =========================================================================
    # Syslog file and user targets
    # =========================================================================

    def get_syslog_file_facility_path(self, filename: str, facility: str, level: str) -> List[str]:
        return self.get_delete_syslog_file_facility_path(filename, facility) + ["level", level]

    def get_delete_syslog_file_facility_path(self, filename: str, facility: str) -> List[str]:
        return self.get_delete_syslog_file_path(filename) + ["facility", facility]

    def get_delete_syslog_file_path(self, filename: str) -> List[str]:
        return SYSLOG + ["file", filename]

    def get_syslog_user_facility_path(self, username: str, facility: str, level: str) -> List[str]:
        return self.get_delete_syslog_user_facility_path(username, facility) + ["level", level]

    def get_delete_syslog_user_facility_path(self, username: str, facility: str) -> List[str]:
        return self.get_delete_syslog_user_path(username) + ["facility", facility]

    def get_delete_syslog_user_path(self, username: str) -> List[str]:
        return SYSLOG + ["user", username]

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
    # NetFlow source address (one for every server)
    # =========================================================================

    def get_flow_accounting_netflow_source_address_path(self, addr: str) -> List[str]:
        return self.get_delete_flow_accounting_netflow_source_address_path() + [addr]

    def get_delete_flow_accounting_netflow_source_address_path(self) -> List[str]:
        return FLOW_ACCOUNTING + ["netflow", "source-address"]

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

    def get_flow_accounting_sflow_server_path(self, server: str) -> List[str]:
        """``server`` is a tag node: the path names the server it creates or removes."""
        return FLOW_ACCOUNTING_SFLOW + ["server", server]

    def get_flow_accounting_sflow_server_port_path(self, server: str, port: str) -> List[str]:
        return self.get_delete_flow_accounting_sflow_server_port_path(server) + [port]

    def get_delete_flow_accounting_sflow_server_port_path(self, server: str) -> List[str]:
        return self.get_flow_accounting_sflow_server_path(server) + ["port"]

    def get_delete_flow_accounting_sflow_path(self) -> List[str]:
        return list(FLOW_ACCOUNTING_SFLOW)
