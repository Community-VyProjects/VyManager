"""DHCPv6 server mapper shared by every VyOS version.

Commands both lab template trees have live on this class. A command only one
version has lives on that version's subclass in ``dhcpv6_server_versions``,
listed in ``_VERSIONED_NODES``; the builder calls ``require_node`` before it
reads one of those paths, so the other version gets a ``ValueError``.

Leaves both labs have in a different place are class constants each subclass
sets: the option container per scope (1.4 ``common-options`` and direct subnet
options, 1.5 ``option``), the static-mapping client identifier leaf
(1.4 ``identifier``, 1.5 ``duid``) and its regex, and the static-mapping name
regex.

Option leaves per scope come from ``option_leaves``: the 1.4 lists here, the
1.5 lists on the subclass. Value lists the screen reads are tuples, so the
VRF ``PathPrefixMapper`` does not mistake them for a path.
"""

from __future__ import annotations

from typing import Any, Callable, Dict, FrozenSet, List, Optional, Sequence, Tuple

from ..base import BaseFeatureMapper

BASE = ["service", "dhcpv6-server"]
SNN = BASE + ["shared-network-name"]

# Option scopes (snake_case: the capability keys use the same names).
SHARED_NETWORK = "shared_network"
SUBNET = "subnet"
RANGE = "range"
STATIC_MAPPING = "static_mapping"
OPTION_SCOPES: Tuple[str, ...] = (SHARED_NETWORK, SUBNET, RANGE, STATIC_MAPPING)

# Version-only CLI nodes, below service dhcpv6-server.
LISTEN_INTERFACE_NODE = "listen-interface"
LOG_LEVEL_NODE = "log-level"
DISABLE_ROUTE_AUTOINSTALL_NODE = "disable-route-autoinstall"
NETWORK_INTERFACE_NODE = "shared-network-name interface"
SUBNET_INTERFACE_NODE = "subnet interface"
SUBNET_ID_NODE = "subnet subnet-id"
RANGE_NODE = "subnet range"
ADDRESS_RANGE_NODE = "subnet address-range"
PD_PREFIX_NODE = "prefix-delegation prefix"
PD_START_NODE = "prefix-delegation start"
STATIC_MAPPING_MAC_NODE = "static-mapping mac"

# Option leaves (CLI names). The multi ones take one value per set.
ALL_OPTIONS: Tuple[str, ...] = (
    "captive-portal",
    "capwap-controller",
    "domain-search",
    "info-refresh-time",
    "name-server",
    "nis-domain",
    "nisplus-domain",
    "nis-server",
    "nisplus-server",
    "sip-server",
    "sntp-server",
    "time-zone",
    "vendor-option cisco tftp-server",
)
MULTI_OPTIONS: Tuple[str, ...] = (
    "domain-search",
    "name-server",
    "nis-server",
    "nisplus-server",
    "sip-server",
    "sntp-server",
    "vendor-option cisco tftp-server",
)

# Option leaves both labs have, per scope (the 1.4 lists).
SHARED_OPTION_LEAVES: Dict[str, Tuple[str, ...]] = {
    SHARED_NETWORK: ("domain-search", "info-refresh-time", "name-server"),
    SUBNET: (
        "domain-search",
        "name-server",
        "nis-domain",
        "nisplus-domain",
        "nis-server",
        "nisplus-server",
        "sip-server",
        "sntp-server",
        "vendor-option cisco tftp-server",
    ),
    RANGE: (),
    STATIC_MAPPING: (),
}

# Lab regexes (node.def `--regex`), matched with fullmatch.
# shared-network-name, range, nis-domain and nisplus-domain on both labs.
NAME_PATTERN = r"[-_a-zA-Z0-9][\w\-\.\+]*"

# Lab `numeric --range` validators both labs share.
RANGES: Dict[str, Dict[str, int]] = {
    "preference": {"min": 0, "max": 255},
    "lease_time": {"min": 1, "max": 4294967295},
    "info_refresh_time": {"min": 1, "max": 4294967295},
}


class DHCPv6ServerMapper(BaseFeatureMapper):
    """Shared mapper for ``service dhcpv6-server``."""

    # Set by each version subclass from its lab template tree.
    # Option container below each scope's node (absent scope: no options).
    OPTION_CONTAINERS: Dict[str, Tuple[str, ...]]
    # Static-mapping client identifier leaf and its lab regex.
    DUID_LEAF: str
    DUID_PATTERN: str
    # Lab regex of the static-mapping tag (matched with fullmatch).
    MAPPING_PATTERN: str

    # Version-only CLI node -> every path method under it (on a subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        # 1.5
        LISTEN_INTERFACE_NODE: ("get_listen_interface",),
        LOG_LEVEL_NODE: ("get_log_level", "get_log_level_delete"),
        DISABLE_ROUTE_AUTOINSTALL_NODE: ("get_disable_route_autoinstall",),
        NETWORK_INTERFACE_NODE: (
            "get_shared_network_interface",
            "get_shared_network_interface_delete",
        ),
        SUBNET_INTERFACE_NODE: ("get_subnet_interface", "get_subnet_interface_delete"),
        SUBNET_ID_NODE: ("get_subnet_id", "get_subnet_id_delete"),
        RANGE_NODE: (
            "get_subnet_range",
            "get_subnet_range_start",
            "get_subnet_range_start_delete",
            "get_subnet_range_stop",
            "get_subnet_range_stop_delete",
            "get_subnet_range_prefix",
            "get_subnet_range_prefix_delete",
        ),
        PD_PREFIX_NODE: (
            "get_subnet_pd_prefix",
            "get_subnet_pd_prefix_delegated_length",
            "get_subnet_pd_prefix_delegated_length_delete",
            "get_subnet_pd_prefix_length",
            "get_subnet_pd_prefix_length_delete",
            "get_subnet_pd_prefix_excluded_prefix",
            "get_subnet_pd_prefix_excluded_prefix_delete",
            "get_subnet_pd_prefix_excluded_prefix_length",
            "get_subnet_pd_prefix_excluded_prefix_length_delete",
        ),
        STATIC_MAPPING_MAC_NODE: ("get_static_mapping_mac", "get_static_mapping_mac_delete"),
        # 1.4
        ADDRESS_RANGE_NODE: (
            "get_subnet_addr_range_start",
            "get_subnet_addr_range_start_stop",
            "get_subnet_addr_range_prefix",
            "get_subnet_addr_range_prefix_temporary",
        ),
        PD_START_NODE: (
            "get_subnet_pd_start",
            "get_subnet_pd_start_stop",
            "get_subnet_pd_start_prefix_length",
            "get_subnet_pd_start_prefix_length_delete",
        ),
    }

    # ========================================================================
    # Version allowlist
    # ========================================================================

    def versioned_nodes(self) -> FrozenSet[str]:
        """Version-only nodes this device has.

        A node counts when every path method below it is on this mapper.
        Capabilities and the builder read this set instead of the version
        string.
        """
        return frozenset(
            node
            for node, methods in self._VERSIONED_NODES.items()
            if all(callable(getattr(self, method, None)) for method in methods)
        )

    def require_node(self, node: str) -> None:
        if node not in self.versioned_nodes():
            raise ValueError(f"dhcpv6-server {node} is not supported on this device")

    # ========================================================================
    # Value lists and ranges (lab templates)
    # ========================================================================

    def option_leaves(self, scope: str) -> Tuple[str, ...]:
        """Option leaves this device has below ``scope``."""
        return SHARED_OPTION_LEAVES.get(scope, ())

    def multi_option_leaves(self) -> Tuple[str, ...]:
        """Option leaves that hold a list (``multi:`` on both labs)."""
        return MULTI_OPTIONS

    def log_level_values(self) -> Tuple[str, ...]:
        """``log-level`` values. The leaf does not exist on 1.4."""
        return ()

    def static_mapping_multi_ipv6(self) -> bool:
        """Whether static-mapping ``ipv6-address``/``ipv6-prefix`` are lists."""
        return False

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    # ========================================================================
    # Config read
    # ========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_dhcpv6_server_config

        return parse_dhcpv6_server_config(self, full_config)

    # ========================================================================
    # Global server
    # ========================================================================

    def get_dhcpv6_server_delete(self) -> List[str]:
        return list(BASE)

    def get_global_disable(self) -> List[str]:
        return BASE + ["disable"]

    def get_global_preference(self, value: str) -> List[str]:
        return BASE + ["preference", value]

    def get_global_preference_delete(self) -> List[str]:
        return BASE + ["preference"]

    def get_global_name_server(self, ns: str) -> List[str]:
        return BASE + ["global-parameters", "name-server", ns]

    # ========================================================================
    # Shared network
    # ========================================================================

    def get_shared_network(self, name: str) -> List[str]:
        return SNN + [name]

    def get_shared_network_description(self, name: str, desc: str) -> List[str]:
        return SNN + [name, "description", desc]

    def get_shared_network_description_delete(self, name: str) -> List[str]:
        return SNN + [name, "description"]

    def get_shared_network_disable(self, name: str) -> List[str]:
        return SNN + [name, "disable"]

    # ========================================================================
    # Subnet
    # ========================================================================

    def get_subnet(self, name: str, subnet: str) -> List[str]:
        return SNN + [name, "subnet", subnet]

    def get_subnet_lease_default(self, name: str, subnet: str, value: str) -> List[str]:
        return self.get_subnet_lease_default_delete(name, subnet) + [value]

    def get_subnet_lease_default_delete(self, name: str, subnet: str) -> List[str]:
        return self.get_subnet(name, subnet) + ["lease-time", "default"]

    def get_subnet_lease_minimum(self, name: str, subnet: str, value: str) -> List[str]:
        return self.get_subnet_lease_minimum_delete(name, subnet) + [value]

    def get_subnet_lease_minimum_delete(self, name: str, subnet: str) -> List[str]:
        return self.get_subnet(name, subnet) + ["lease-time", "minimum"]

    def get_subnet_lease_maximum(self, name: str, subnet: str, value: str) -> List[str]:
        return self.get_subnet_lease_maximum_delete(name, subnet) + [value]

    def get_subnet_lease_maximum_delete(self, name: str, subnet: str) -> List[str]:
        return self.get_subnet(name, subnet) + ["lease-time", "maximum"]

    def get_subnet_prefix_delegation_delete(self, name: str, subnet: str) -> List[str]:
        """The ``prefix-delegation`` container. Deleting its last entry alone
        leaves an empty container both labs reject, so that delete is this one.
        """
        return self.get_subnet(name, subnet) + ["prefix-delegation"]

    # ========================================================================
    # Static mappings
    # ========================================================================

    def get_static_mapping(self, name: str, subnet: str, mapping: str) -> List[str]:
        return self.get_subnet(name, subnet) + ["static-mapping", mapping]

    def get_static_mapping_disable(self, name: str, subnet: str, mapping: str) -> List[str]:
        return self.get_static_mapping(name, subnet, mapping) + ["disable"]

    def get_static_mapping_duid(self, name: str, subnet: str, mapping: str, duid: str) -> List[str]:
        return self.get_static_mapping_duid_delete(name, subnet, mapping) + [duid]

    def get_static_mapping_duid_delete(self, name: str, subnet: str, mapping: str) -> List[str]:
        return self.get_static_mapping(name, subnet, mapping) + [self.DUID_LEAF]

    def get_static_mapping_ipv6_address(
        self, name: str, subnet: str, mapping: str, addr: str
    ) -> List[str]:
        return self.get_static_mapping_ipv6_address_delete(name, subnet, mapping) + [addr]

    def get_static_mapping_ipv6_address_delete(self, name: str, subnet: str, mapping: str) -> List[str]:
        return self.get_static_mapping(name, subnet, mapping) + ["ipv6-address"]

    def get_static_mapping_ipv6_prefix(
        self, name: str, subnet: str, mapping: str, prefix: str
    ) -> List[str]:
        return self.get_static_mapping_ipv6_prefix_delete(name, subnet, mapping) + [prefix]

    def get_static_mapping_ipv6_prefix_delete(self, name: str, subnet: str, mapping: str) -> List[str]:
        return self.get_static_mapping(name, subnet, mapping) + ["ipv6-prefix"]

    # ========================================================================
    # Options (every scope)
    # ========================================================================

    def _option_parent(self, scope: str, anchors: Sequence[str]) -> List[str]:
        """Node the scope's option container sits under.

        ``option_path`` only passes a scope with leaves on this device; the
        1.5 subclass adds ``range``.
        """
        parents: Dict[str, Callable[..., List[str]]] = {
            SHARED_NETWORK: self.get_shared_network,
            SUBNET: self.get_subnet,
            STATIC_MAPPING: self.get_static_mapping,
        }
        return parents[scope](*anchors)

    def option_path(
        self, scope: str, anchors: Sequence[str], leaf: str, value: Optional[str] = None
    ) -> List[str]:
        """Path of option ``leaf`` below ``scope`` (``anchors`` name the scope node).

        Without ``value`` it is the leaf delete. A leaf this device does not
        have below that scope raises ``ValueError``.
        """
        if leaf not in self.option_leaves(scope):
            raise ValueError(
                f"dhcpv6-server {scope.replace('_', '-')} option {leaf} is not supported on this device"
            )
        path = (
            self._option_parent(scope, anchors)
            + list(self.OPTION_CONTAINERS[scope])
            + leaf.split()
        )
        return path if value is None else path + [value]
