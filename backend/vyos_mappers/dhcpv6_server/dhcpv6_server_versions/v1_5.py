"""VyOS 1.5 DHCPv6 server mapper.

On 1.5 every option scope (shared-network, subnet, range, static-mapping) has
the same 13 leaves under ``option``, the static-mapping client identifier is
``duid``, and these nodes exist only here (lab template tree)::

  listen-interface <iface>                      multi
  log-level <fatal|error|warn|info|debug>
  disable-route-autoinstall
  shared-network-name <n> interface <iface>     single
  subnet <s> interface <iface>                  single
  subnet <s> subnet-id <1-4294967294>
  subnet <s> range <name> start|stop <ip>, prefix <ipv6net>
  subnet <s> prefix-delegation prefix <ip>
      delegated-length <32-96>  prefix-length <32-64>
      excluded-prefix <ip>      excluded-prefix-length <33-128>
  subnet <s> static-mapping <m> mac <macaddr>

Path methods do not re-check the node: the builder already called
``require_node``.
"""

from typing import Dict, List, Sequence, Tuple

from vyos_builders.value_checks import interface_name

from ..dhcpv6_server import (
    ALL_OPTIONS,
    BASE,
    OPTION_SCOPES,
    RANGE,
    SNN,
    DHCPv6ServerMapper,
)

# Lab `allowed:` line of log-level.
LOG_LEVEL_VALUES: Tuple[str, ...] = ("fatal", "error", "warn", "info", "debug")

# Lab `numeric --range` validators of the 1.5-only leaves. delegated-length
# follows the validator (32-96); its val_help says 32-64.
RANGES_V1_5: Dict[str, Dict[str, int]] = {
    "subnet_id": {"min": 1, "max": 4294967294},
    "pd_delegated_length": {"min": 32, "max": 96},
    "pd_prefix_length": {"min": 32, "max": 64},
    "pd_excluded_prefix_length": {"min": 33, "max": 128},
}


class DHCPv6ServerMapperV1_5(DHCPv6ServerMapper):
    """VyOS 1.5 DHCPv6 server mapper."""

    OPTION_CONTAINERS: Dict[str, Tuple[str, ...]] = {scope: ("option",) for scope in OPTION_SCOPES}
    DUID_LEAF = "duid"
    DUID_PATTERN = r"([0-9A-Fa-f]{2}:){0,127}([0-9A-Fa-f]{2})"
    # The tag's fqdn validator.
    MAPPING_PATTERN = r"[A-Za-z0-9][-.A-Za-z0-9]*"

    # ========================================================================
    # Value lists and ranges
    # ========================================================================

    def option_leaves(self, scope: str) -> Tuple[str, ...]:
        return ALL_OPTIONS if scope in OPTION_SCOPES else ()

    def log_level_values(self) -> Tuple[str, ...]:
        return LOG_LEVEL_VALUES

    def static_mapping_multi_ipv6(self) -> bool:
        return True

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {**super().ranges(), **{key: dict(b) for key, b in RANGES_V1_5.items()}}

    def _option_parent(self, scope: str, anchors: Sequence[str]) -> List[str]:
        if scope == RANGE:
            return self.get_subnet_range(*anchors)
        return super()._option_parent(scope, anchors)

    # ========================================================================
    # Global
    # ========================================================================

    def get_listen_interface(self, iface: str) -> List[str]:
        return BASE + ["listen-interface", interface_name("listen-interface", iface)]

    def get_log_level(self, level: str) -> List[str]:
        return self.get_log_level_delete() + [level]

    def get_log_level_delete(self) -> List[str]:
        return BASE + ["log-level"]

    def get_disable_route_autoinstall(self) -> List[str]:
        return BASE + ["disable-route-autoinstall"]

    # ========================================================================
    # Interfaces (one value each)
    # ========================================================================

    def get_shared_network_interface(self, name: str, iface: str) -> List[str]:
        return self.get_shared_network_interface_delete(name) + [interface_name("shared-network interface", iface)]

    def get_shared_network_interface_delete(self, name: str) -> List[str]:
        return SNN + [name, "interface"]

    def get_subnet_interface(self, name: str, subnet: str, iface: str) -> List[str]:
        return self.get_subnet_interface_delete(name, subnet) + [interface_name("subnet interface", iface)]

    def get_subnet_interface_delete(self, name: str, subnet: str) -> List[str]:
        return self.get_subnet(name, subnet) + ["interface"]

    # ========================================================================
    # Subnet id
    # ========================================================================

    def get_subnet_id(self, name: str, subnet: str, sid: str) -> List[str]:
        return self.get_subnet_id_delete(name, subnet) + [sid]

    def get_subnet_id_delete(self, name: str, subnet: str) -> List[str]:
        return self.get_subnet(name, subnet) + ["subnet-id"]

    # ========================================================================
    # Named ranges
    # ========================================================================

    def get_subnet_range(self, name: str, subnet: str, range_id: str) -> List[str]:
        return self.get_subnet(name, subnet) + ["range", range_id]

    def get_subnet_range_start(self, name: str, subnet: str, range_id: str, start: str) -> List[str]:
        return self.get_subnet_range_start_delete(name, subnet, range_id) + [start]

    def get_subnet_range_start_delete(self, name: str, subnet: str, range_id: str) -> List[str]:
        return self.get_subnet_range(name, subnet, range_id) + ["start"]

    def get_subnet_range_stop(self, name: str, subnet: str, range_id: str, stop: str) -> List[str]:
        return self.get_subnet_range_stop_delete(name, subnet, range_id) + [stop]

    def get_subnet_range_stop_delete(self, name: str, subnet: str, range_id: str) -> List[str]:
        return self.get_subnet_range(name, subnet, range_id) + ["stop"]

    def get_subnet_range_prefix(self, name: str, subnet: str, range_id: str, prefix: str) -> List[str]:
        return self.get_subnet_range_prefix_delete(name, subnet, range_id) + [prefix]

    def get_subnet_range_prefix_delete(self, name: str, subnet: str, range_id: str) -> List[str]:
        return self.get_subnet_range(name, subnet, range_id) + ["prefix"]

    # ========================================================================
    # Prefix delegation (prefix-delegation prefix)
    # ========================================================================

    def get_subnet_pd_prefix(self, name: str, subnet: str, prefix: str) -> List[str]:
        return self.get_subnet(name, subnet) + ["prefix-delegation", "prefix", prefix]

    def get_subnet_pd_prefix_delegated_length(
        self, name: str, subnet: str, prefix: str, length: str
    ) -> List[str]:
        return self.get_subnet_pd_prefix_delegated_length_delete(name, subnet, prefix) + [length]

    def get_subnet_pd_prefix_delegated_length_delete(self, name: str, subnet: str, prefix: str) -> List[str]:
        return self.get_subnet_pd_prefix(name, subnet, prefix) + ["delegated-length"]

    def get_subnet_pd_prefix_length(self, name: str, subnet: str, prefix: str, length: str) -> List[str]:
        return self.get_subnet_pd_prefix_length_delete(name, subnet, prefix) + [length]

    def get_subnet_pd_prefix_length_delete(self, name: str, subnet: str, prefix: str) -> List[str]:
        return self.get_subnet_pd_prefix(name, subnet, prefix) + ["prefix-length"]

    def get_subnet_pd_prefix_excluded_prefix(
        self, name: str, subnet: str, prefix: str, excluded: str
    ) -> List[str]:
        return self.get_subnet_pd_prefix_excluded_prefix_delete(name, subnet, prefix) + [excluded]

    def get_subnet_pd_prefix_excluded_prefix_delete(self, name: str, subnet: str, prefix: str) -> List[str]:
        return self.get_subnet_pd_prefix(name, subnet, prefix) + ["excluded-prefix"]

    def get_subnet_pd_prefix_excluded_prefix_length(
        self, name: str, subnet: str, prefix: str, length: str
    ) -> List[str]:
        return self.get_subnet_pd_prefix_excluded_prefix_length_delete(name, subnet, prefix) + [length]

    def get_subnet_pd_prefix_excluded_prefix_length_delete(
        self, name: str, subnet: str, prefix: str
    ) -> List[str]:
        return self.get_subnet_pd_prefix(name, subnet, prefix) + ["excluded-prefix-length"]

    # ========================================================================
    # Static-mapping MAC
    # ========================================================================

    def get_static_mapping_mac(self, name: str, subnet: str, mapping: str, mac: str) -> List[str]:
        return self.get_static_mapping_mac_delete(name, subnet, mapping) + [mac]

    def get_static_mapping_mac_delete(self, name: str, subnet: str, mapping: str) -> List[str]:
        return self.get_static_mapping(name, subnet, mapping) + ["mac"]

