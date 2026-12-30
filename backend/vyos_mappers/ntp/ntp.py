"""NTP Service Command Mapper.

One class holds the commands both VyOS versions have. ``local-stratum``,
``ptp``, ``source-address``, ``source-interface``, ``timestamp`` and the
server ``interleave``/``ptp`` flags exist only on 1.5; those path methods
live on ``ntp_versions.v1_5.NTPMapperV1_5``.
"""
from typing import Any, Dict, FrozenSet, List, Tuple

from vyos_builders.value_checks import interface_name

from ..base import BaseFeatureMapper

BASE = ["service", "ntp"]

# Lab `allowed:` line, the same on 1.4 and 1.5.
LEAP_SECOND_VALUES = ["ignore", "smear", "system", "timezone"]


class NTPMapper(BaseFeatureMapper):
    # Version-only CLI node -> every path method under it (on the subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        "local_stratum": ("get_local_stratum", "get_local_stratum_delete"),
        "ptp": (
            "get_ptp",
            "get_ptp_delete",
            "get_ptp_port",
            "get_ptp_port_delete",
        ),
        "server_interleave": ("get_server_interleave",),
        "server_ptp": ("get_server_ptp",),
        "source_address": (
            "get_source_address",
            "get_source_address_delete",
            "get_all_source_addresses_delete",
        ),
        "source_interface": ("get_source_interface", "get_source_interface_delete"),
        "timestamp": (
            "get_timestamp_delete",
            "get_timestamp_interface",
            "get_timestamp_interface_delete",
            "get_timestamp_interface_receive_filter",
            "get_timestamp_interface_receive_filter_delete",
        ),
    }

    # ========================================================================
    # Version allowlist
    # ========================================================================

    def versioned_nodes(self) -> FrozenSet[str]:
        """NTP nodes only some VyOS versions have.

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
            raise ValueError(f"ntp {node} is not supported on this device")

    # ========================================================================
    # Value lists and ranges
    # ========================================================================

    def leap_second_values(self) -> List[str]:
        return list(LEAP_SECOND_VALUES)

    def receive_filter_values(self) -> List[str]:
        """``timestamp interface <if> receive-filter`` values; none on 1.4."""
        return []

    def ranges(self) -> Dict[str, Dict[str, int]]:
        """Lab ``val_help`` bounds of numeric leaves; none on 1.4."""
        return {}

    # ========================================================================
    # Config read
    # ========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_ntp_config

        return parse_ntp_config(self, full_config)

    # ========================================================================
    # Global
    # ========================================================================

    def get_ntp_delete(self) -> List[str]:
        return list(BASE)

    # ========================================================================
    # Allow-client address (multi-value)
    # ========================================================================

    def get_allow_client(self, address: str) -> List[str]:
        return BASE + ["allow-client", "address", address]

    def get_allow_client_delete(self, address: str) -> List[str]:
        return BASE + ["allow-client", "address", address]

    def get_all_allow_clients_delete(self) -> List[str]:
        return BASE + ["allow-client"]

    # ========================================================================
    # Interface (single value on both labs)
    # ========================================================================

    def get_interface(self, name: str) -> List[str]:
        return BASE + ["interface", interface_name("interface", name)]

    def get_interface_delete(self) -> List[str]:
        return BASE + ["interface"]

    # ========================================================================
    # Leap-second (single value: ignore|smear|system|timezone)
    # ========================================================================

    def get_leap_second(self, value: str) -> List[str]:
        return BASE + ["leap-second", value]

    def get_leap_second_delete(self) -> List[str]:
        return BASE + ["leap-second"]

    # ========================================================================
    # Listen-address (multi-value)
    # ========================================================================

    def get_listen_address(self, address: str) -> List[str]:
        return BASE + ["listen-address", address]

    def get_listen_address_delete(self, address: str) -> List[str]:
        return BASE + ["listen-address", address]

    def get_all_listen_addresses_delete(self) -> List[str]:
        return BASE + ["listen-address"]

    # ========================================================================
    # Server (tag node)
    # ========================================================================

    def get_server(self, name: str) -> List[str]:
        return BASE + ["server", name]

    def get_server_delete(self, name: str) -> List[str]:
        return BASE + ["server", name]

    # Server flags (presence nodes)
    def get_server_noselect(self, name: str) -> List[str]:
        return BASE + ["server", name, "noselect"]

    def get_server_nts(self, name: str) -> List[str]:
        return BASE + ["server", name, "nts"]

    def get_server_pool(self, name: str) -> List[str]:
        return BASE + ["server", name, "pool"]

    def get_server_prefer(self, name: str) -> List[str]:
        return BASE + ["server", name, "prefer"]

    # ========================================================================
    # VRF (single value)
    # ========================================================================

    def get_vrf(self, name: str) -> List[str]:
        return BASE + ["vrf", name]

    def get_vrf_delete(self) -> List[str]:
        return BASE + ["vrf"]
