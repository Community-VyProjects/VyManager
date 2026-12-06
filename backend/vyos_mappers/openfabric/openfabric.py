"""OpenFabric command mapper.

``protocols openfabric`` exists only on VyOS 1.5; the 1.4 lab has no such
node. This shared class is the 1.4 mapper: it has no path methods and reports
no OpenFabric node. The paths live on
``openfabric_versions.v1_5.OpenfabricMapperV1_5``. The builder calls
``require_node`` before it reads a path, so 1.4 gets a ``ValueError``.

The value checks below follow the lab validators, so a bad value is a 400
instead of a failed commit. The 1.5 path methods call them.
"""

from __future__ import annotations

import re
from typing import Any, Dict, FrozenSet, Tuple

from ..base import BaseFeatureMapper

OPENFABRIC_NODE = "protocols openfabric"

# Lab `validate-value --regex` on `net`.
NET_REGEX = r"[a-fA-F0-9]{2}(\.[a-fA-F0-9]{4}){3,9}\.[a-fA-F0-9]{2}"
NET_PATTERN = re.compile(NET_REGEX)

# Lab `numeric --range` validators, keyed by the response field name.
RANGES: Dict[str, Dict[str, int]] = {
    "fabric_tier": {"min": 0, "max": 14},
    "lsp_gen_interval": {"min": 1, "max": 120},
    "lsp_refresh_interval": {"min": 1, "max": 65235},
    "max_lsp_lifetime": {"min": 360, "max": 65535},
    "spf_interval": {"min": 1, "max": 120},
    "csnp_interval": {"min": 1, "max": 600},
    "hello_interval": {"min": 1, "max": 600},
    "hello_multiplier": {"min": 2, "max": 100},
    "psnp_interval": {"min": 0, "max": 120},
    "metric": {"min": 0, "max": 16777215},
}


def net(value: str) -> str:
    """``net``: the lab regex, matched in full."""
    if not NET_PATTERN.fullmatch(value):
        raise ValueError("Invalid NET")
    return value


def domain_name(value: str) -> str:
    """A domain name (lab `txt`): set, every character printable. A comma
    is rejected: the comma batch would split it off into the next argument."""
    if not value or not value.isprintable() or "," in value:
        raise ValueError("Invalid domain name")
    return value


def interface_name(value: str) -> str:
    """The lab takes a name its regex matches OR one that exists on the
    device, so only the device can reject a name by existence. A Linux
    interface name has no whitespace and no `/`; a comma would split in the
    comma batch."""
    if not value or not value.isprintable() or any(c in value for c in " /,"):
        raise ValueError("Invalid interface name")
    return value


def secret(value: str) -> str:
    """A password (lab `txt`): set, and every character printable."""
    if not value or not value.isprintable():
        raise ValueError("Invalid password")
    return value


def number(value: str, key: str) -> str:
    """A lab `numeric --range` leaf: ASCII digits inside RANGES[key]."""
    bounds = RANGES[key]
    leaf = key.replace("_", "-")
    if not value.isascii() or not value.isdigit():
        raise ValueError(f"Invalid {leaf}")
    if not bounds["min"] <= int(value) <= bounds["max"]:
        raise ValueError(f"{leaf} must be {bounds['min']}-{bounds['max']}")
    return value


class OpenfabricMapper(BaseFeatureMapper):
    # Version-only CLI node -> every path method under it (on the subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        OPENFABRIC_NODE: (
            "get_openfabric_path",
            "get_net_path",
            "get_net_delete_path",
            "get_domain_path",
            "get_domain_fabric_tier_path",
            "get_domain_fabric_tier_delete_path",
            "get_domain_log_adjacency_changes_path",
            "get_domain_purge_originator_path",
            "get_domain_set_overload_bit_path",
            "get_domain_lsp_gen_interval_path",
            "get_domain_lsp_gen_interval_delete_path",
            "get_domain_lsp_refresh_interval_path",
            "get_domain_lsp_refresh_interval_delete_path",
            "get_domain_max_lsp_lifetime_path",
            "get_domain_max_lsp_lifetime_delete_path",
            "get_domain_spf_interval_path",
            "get_domain_spf_interval_delete_path",
            "get_domain_password_md5_path",
            "get_domain_password_plaintext_path",
            "get_domain_password_path",
            "get_domain_interface_path",
            "get_domain_interface_address_family_ipv4_path",
            "get_domain_interface_address_family_ipv6_path",
            "get_domain_interface_address_family_path",
            "get_domain_interface_csnp_interval_path",
            "get_domain_interface_csnp_interval_delete_path",
            "get_domain_interface_hello_interval_path",
            "get_domain_interface_hello_interval_delete_path",
            "get_domain_interface_hello_multiplier_path",
            "get_domain_interface_hello_multiplier_delete_path",
            "get_domain_interface_psnp_interval_path",
            "get_domain_interface_psnp_interval_delete_path",
            "get_domain_interface_metric_path",
            "get_domain_interface_metric_delete_path",
            "get_domain_interface_passive_path",
            "get_domain_interface_password_md5_path",
            "get_domain_interface_password_plaintext_path",
            "get_domain_interface_password_path",
        ),
    }

    # ------------------------------------------------------------------
    # Version allowlist
    # ------------------------------------------------------------------

    def versioned_nodes(self) -> FrozenSet[str]:
        """OpenFabric nodes only some VyOS versions have.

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
            raise ValueError("OpenFabric is not supported on this device")

    # ------------------------------------------------------------------
    # Ranges and patterns (lab validators)
    # ------------------------------------------------------------------

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    def net_regex(self) -> str:
        return NET_REGEX

    # ------------------------------------------------------------------
    # Config read
    # ------------------------------------------------------------------

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_openfabric_config

        return parse_openfabric_config(self, full_config)
