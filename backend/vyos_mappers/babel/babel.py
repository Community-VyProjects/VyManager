"""
Babel Protocol Command Mapper

Handles command path generation for Babel routing protocol configuration.
Version-specific logic is in version-specific files.
"""

import re
import unicodedata
from typing import Any, Dict, FrozenSet, List
from ..base import BaseFeatureMapper

# Lab syntax bounds of the numeric leaves (protocols babel, identical on 1.4 and 1.5).
RANGES: Dict[str, Dict[str, int]] = {
    # interface <if> hello-interval and update-interval, parameters resend-delay
    "interval": {"min": 20, "max": 655340},
    "rxcost": {"min": 1, "max": 65534},
    "max_rtt_penalty": {"min": 0, "max": 65535},
    # interface <if> rtt-decay and parameters diversity-factor
    "decay": {"min": 1, "max": 256},
    # interface <if> rtt-min and rtt-max
    "rtt": {"min": 1, "max": 65535},
    "smoothing_half_life": {"min": 0, "max": 65534},
    "channel": {"min": 1, "max": 254},
    # distribute-list ipv4 access-list in/out (numeric --range 0-4294967295)
    "access_list": {"min": 0, "max": 4294967295},
}

# ASCII: a Unicode digit is not a number the lab takes.
_DECIMAL = re.compile(r"\d{1,10}", re.ASCII)
# distribute-list prefix-list takes a `policy prefix-list` / `prefix-list6` name,
# which the lab limits to [-_a-zA-Z0-9]+.
_PREFIX_LIST_NAME = re.compile(r"[-_a-zA-Z0-9]+", re.ASCII)


class BabelMapper(BaseFeatureMapper):
    """Base mapper with common operations shared between VyOS 1.4 and 1.5."""

    _REDIST_IPV4 = frozenset(
        {"bgp", "connected", "isis", "kernel", "openfabric", "ospf", "rip", "static"}
    )
    _REDIST_IPV6 = frozenset(
        {"bgp", "connected", "isis", "kernel", "openfabric", "ospfv3", "ripng", "static"}
    )

    def redistribute_ipv4_protocols(self) -> FrozenSet[str]:
        return self._REDIST_IPV4

    def redistribute_ipv6_protocols(self) -> FrozenSet[str]:
        return self._REDIST_IPV6

    def _require_redistribute_ipv4(self, protocol: str) -> None:
        if protocol not in self.redistribute_ipv4_protocols():
            raise ValueError(
                f"redistribute {protocol} is not supported on this device")

    def _require_redistribute_ipv6(self, protocol: str) -> None:
        if protocol not in self.redistribute_ipv6_protocols():
            raise ValueError(
                f"redistribute {protocol} is not supported on this device")

    def interface_type_values(self) -> List[str]:
        """``interface <if> type`` allowed values (both labs)."""
        return ["auto", "wired", "wireless"]

    def split_horizon_values(self) -> List[str]:
        """``interface <if> split-horizon`` allowed values (both labs)."""
        return ["default", "enable", "disable"]

    def channel_keywords(self) -> List[str]:
        """``interface <if> channel`` keywords; a number in ``RANGES["channel"]`` is also allowed (both labs)."""
        return ["interfering", "non-interfering"]

    @staticmethod
    def _require_choice(kind: str, value: str, allowed: List[str]) -> None:
        if value not in allowed:
            raise ValueError(f"{kind} {value} is not supported on this device")

    def _require_channel(self, channel: str) -> None:
        if channel in self.channel_keywords():
            return
        if not _DECIMAL.fullmatch(channel):
            raise ValueError(f"channel {channel} is not supported on this device")
        self._require_number("channel", "channel", channel)

    def ranges(self) -> Dict[str, Dict[str, int]]:
        """Bounds of the numeric leaves (both labs), served in capabilities; a copy, so a caller cannot change the checks."""
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    @staticmethod
    def _require_number(kind: str, key: str, value: str) -> None:
        bounds = RANGES[key]
        if not (_DECIMAL.fullmatch(value) and bounds["min"] <= int(value) <= bounds["max"]):
            raise ValueError(f"{kind} must be a number from {bounds['min']} to {bounds['max']}")

    def _require_access_list_ipv4(self, acl: str) -> None:
        self._require_number("access-list", "access_list", acl)

    @staticmethod
    def _require_access_list_ipv6(acl: str) -> None:
        # access-list6 is a free txt tag on the lab; whitespace splits the FRR
        # command and a control character cannot be part of a CLI word.
        if not acl or any(ch.isspace() or unicodedata.category(ch) == "Cc" for ch in acl):
            raise ValueError(
                "access-list6 name must not be empty or contain whitespace or control characters")

    @staticmethod
    def _require_prefix_list(prefix_list: str) -> None:
        if not _PREFIX_LIST_NAME.fullmatch(prefix_list):
            raise ValueError("prefix-list name may only contain letters, digits, hyphen and underscore")

    # ========================================================================
    # Root Path
    # ========================================================================

    def get_babel_delete(self) -> List[str]:
        return ["protocols", "babel"]

    # ========================================================================
    # Interface Paths
    # ========================================================================

    def get_interface_path(self, interface: str) -> List[str]:
        return ["protocols", "babel", "interface", interface]

    def get_interface_type(self, interface: str, iface_type: str) -> List[str]:
        self._require_choice("type", iface_type, self.interface_type_values())
        return ["protocols", "babel", "interface", interface, "type", iface_type]

    def get_interface_channel(self, interface: str, channel: str) -> List[str]:
        self._require_channel(channel)
        return ["protocols", "babel", "interface", interface, "channel", channel]

    def get_interface_hello_interval(self, interface: str, interval: str) -> List[str]:
        self._require_number("hello-interval", "interval", interval)
        return ["protocols", "babel", "interface", interface, "hello-interval", interval]

    def get_interface_update_interval(self, interface: str, interval: str) -> List[str]:
        self._require_number("update-interval", "interval", interval)
        return ["protocols", "babel", "interface", interface, "update-interval", interval]

    def get_interface_rxcost(self, interface: str, rxcost: str) -> List[str]:
        self._require_number("rxcost", "rxcost", rxcost)
        return ["protocols", "babel", "interface", interface, "rxcost", rxcost]

    def get_interface_split_horizon(self, interface: str, mode: str) -> List[str]:
        self._require_choice("split-horizon", mode, self.split_horizon_values())
        return ["protocols", "babel", "interface", interface, "split-horizon", mode]

    def get_interface_enable_timestamps(self, interface: str) -> List[str]:
        return ["protocols", "babel", "interface", interface, "enable-timestamps"]

    def get_interface_max_rtt_penalty(self, interface: str, penalty: str) -> List[str]:
        self._require_number("max-rtt-penalty", "max_rtt_penalty", penalty)
        return ["protocols", "babel", "interface", interface, "max-rtt-penalty", penalty]

    def get_interface_rtt_decay(self, interface: str, decay: str) -> List[str]:
        self._require_number("rtt-decay", "decay", decay)
        return ["protocols", "babel", "interface", interface, "rtt-decay", decay]

    def get_interface_rtt_min(self, interface: str, rtt_min: str) -> List[str]:
        self._require_number("rtt-min", "rtt", rtt_min)
        return ["protocols", "babel", "interface", interface, "rtt-min", rtt_min]

    def get_interface_rtt_max(self, interface: str, rtt_max: str) -> List[str]:
        self._require_number("rtt-max", "rtt", rtt_max)
        return ["protocols", "babel", "interface", interface, "rtt-max", rtt_max]

    def get_interface_type_delete(self, interface: str) -> List[str]:
        return self.get_interface_path(interface) + ["type"]

    def get_interface_channel_delete(self, interface: str) -> List[str]:
        return self.get_interface_path(interface) + ["channel"]

    def get_interface_hello_interval_delete(self, interface: str) -> List[str]:
        return self.get_interface_path(interface) + ["hello-interval"]

    def get_interface_update_interval_delete(self, interface: str) -> List[str]:
        return self.get_interface_path(interface) + ["update-interval"]

    def get_interface_rxcost_delete(self, interface: str) -> List[str]:
        return self.get_interface_path(interface) + ["rxcost"]

    def get_interface_split_horizon_delete(self, interface: str) -> List[str]:
        return self.get_interface_path(interface) + ["split-horizon"]

    def get_interface_max_rtt_penalty_delete(self, interface: str) -> List[str]:
        return self.get_interface_path(interface) + ["max-rtt-penalty"]

    def get_interface_rtt_decay_delete(self, interface: str) -> List[str]:
        return self.get_interface_path(interface) + ["rtt-decay"]

    def get_interface_rtt_min_delete(self, interface: str) -> List[str]:
        return self.get_interface_path(interface) + ["rtt-min"]

    def get_interface_rtt_max_delete(self, interface: str) -> List[str]:
        return self.get_interface_path(interface) + ["rtt-max"]

    # ========================================================================
    # Parameters Paths
    # ========================================================================

    def get_parameters_diversity(self) -> List[str]:
        return ["protocols", "babel", "parameters", "diversity"]

    def get_parameters_diversity_factor(self, factor: str) -> List[str]:
        self._require_number("diversity-factor", "decay", factor)
        return ["protocols", "babel", "parameters", "diversity-factor", factor]

    def get_parameters_resend_delay(self, delay: str) -> List[str]:
        self._require_number("resend-delay", "interval", delay)
        return ["protocols", "babel", "parameters", "resend-delay", delay]

    def get_parameters_smoothing_half_life(self, half_life: str) -> List[str]:
        self._require_number("smoothing-half-life", "smoothing_half_life", half_life)
        return ["protocols", "babel", "parameters", "smoothing-half-life", half_life]

    def get_parameters_diversity_factor_delete(self) -> List[str]:
        return ["protocols", "babel", "parameters", "diversity-factor"]

    def get_parameters_resend_delay_delete(self) -> List[str]:
        return ["protocols", "babel", "parameters", "resend-delay"]

    def get_parameters_smoothing_half_life_delete(self) -> List[str]:
        return ["protocols", "babel", "parameters", "smoothing-half-life"]

    # ========================================================================
    # Redistribute Paths
    # ========================================================================

    def get_redistribute_ipv4(self, protocol: str) -> List[str]:
        self._require_redistribute_ipv4(protocol)
        return ["protocols", "babel", "redistribute", "ipv4", protocol]

    def get_redistribute_ipv4_delete(self, protocol: str) -> List[str]:
        self._require_redistribute_ipv4(protocol)
        return ["protocols", "babel", "redistribute", "ipv4", protocol]

    def get_redistribute_ipv6(self, protocol: str) -> List[str]:
        self._require_redistribute_ipv6(protocol)
        return ["protocols", "babel", "redistribute", "ipv6", protocol]

    def get_redistribute_ipv6_delete(self, protocol: str) -> List[str]:
        self._require_redistribute_ipv6(protocol)
        return ["protocols", "babel", "redistribute", "ipv6", protocol]

    # ========================================================================
    # Distribute-list Paths (global)
    # ========================================================================

    def get_distribute_list_ipv4_access_list_in(self, acl: str) -> List[str]:
        self._require_access_list_ipv4(acl)
        return ["protocols", "babel", "distribute-list", "ipv4", "access-list", "in", acl]

    def get_distribute_list_ipv4_access_list_out(self, acl: str) -> List[str]:
        self._require_access_list_ipv4(acl)
        return ["protocols", "babel", "distribute-list", "ipv4", "access-list", "out", acl]

    def get_distribute_list_ipv4_prefix_list_in(self, prefix_list: str) -> List[str]:
        self._require_prefix_list(prefix_list)
        return ["protocols", "babel", "distribute-list", "ipv4", "prefix-list", "in", prefix_list]

    def get_distribute_list_ipv4_prefix_list_out(self, prefix_list: str) -> List[str]:
        self._require_prefix_list(prefix_list)
        return ["protocols", "babel", "distribute-list", "ipv4", "prefix-list", "out", prefix_list]

    def get_distribute_list_ipv6_access_list_in(self, acl: str) -> List[str]:
        self._require_access_list_ipv6(acl)
        return ["protocols", "babel", "distribute-list", "ipv6", "access-list", "in", acl]

    def get_distribute_list_ipv6_access_list_out(self, acl: str) -> List[str]:
        self._require_access_list_ipv6(acl)
        return ["protocols", "babel", "distribute-list", "ipv6", "access-list", "out", acl]

    def get_distribute_list_ipv6_prefix_list_in(self, prefix_list: str) -> List[str]:
        self._require_prefix_list(prefix_list)
        return ["protocols", "babel", "distribute-list", "ipv6", "prefix-list", "in", prefix_list]

    def get_distribute_list_ipv6_prefix_list_out(self, prefix_list: str) -> List[str]:
        self._require_prefix_list(prefix_list)
        return ["protocols", "babel", "distribute-list", "ipv6", "prefix-list", "out", prefix_list]

    def get_distribute_list_ipv4_access_list_in_delete(self) -> List[str]:
        return ["protocols", "babel", "distribute-list", "ipv4", "access-list", "in"]

    def get_distribute_list_ipv4_access_list_out_delete(self) -> List[str]:
        return ["protocols", "babel", "distribute-list", "ipv4", "access-list", "out"]

    def get_distribute_list_ipv4_prefix_list_in_delete(self) -> List[str]:
        return ["protocols", "babel", "distribute-list", "ipv4", "prefix-list", "in"]

    def get_distribute_list_ipv4_prefix_list_out_delete(self) -> List[str]:
        return ["protocols", "babel", "distribute-list", "ipv4", "prefix-list", "out"]

    def get_distribute_list_ipv6_access_list_in_delete(self) -> List[str]:
        return ["protocols", "babel", "distribute-list", "ipv6", "access-list", "in"]

    def get_distribute_list_ipv6_access_list_out_delete(self) -> List[str]:
        return ["protocols", "babel", "distribute-list", "ipv6", "access-list", "out"]

    def get_distribute_list_ipv6_prefix_list_in_delete(self) -> List[str]:
        return ["protocols", "babel", "distribute-list", "ipv6", "prefix-list", "in"]

    def get_distribute_list_ipv6_prefix_list_out_delete(self) -> List[str]:
        return ["protocols", "babel", "distribute-list", "ipv6", "prefix-list", "out"]

    # ========================================================================
    # Distribute-list Paths (per-interface)
    # ========================================================================

    def get_distribute_list_ipv4_iface_access_list_in(
        self, interface: str, acl: str
    ) -> List[str]:
        self._require_access_list_ipv4(acl)
        return [
            "protocols", "babel", "distribute-list", "ipv4",
            "interface", interface, "access-list", "in", acl
        ]

    def get_distribute_list_ipv4_iface_access_list_out(
        self, interface: str, acl: str
    ) -> List[str]:
        self._require_access_list_ipv4(acl)
        return [
            "protocols", "babel", "distribute-list", "ipv4",
            "interface", interface, "access-list", "out", acl
        ]

    def get_distribute_list_ipv4_iface_prefix_list_in(
        self, interface: str, prefix_list: str
    ) -> List[str]:
        self._require_prefix_list(prefix_list)
        return [
            "protocols", "babel", "distribute-list", "ipv4",
            "interface", interface, "prefix-list", "in", prefix_list
        ]

    def get_distribute_list_ipv4_iface_prefix_list_out(
        self, interface: str, prefix_list: str
    ) -> List[str]:
        self._require_prefix_list(prefix_list)
        return [
            "protocols", "babel", "distribute-list", "ipv4",
            "interface", interface, "prefix-list", "out", prefix_list
        ]

    def get_distribute_list_ipv6_iface_access_list_in(
        self, interface: str, acl: str
    ) -> List[str]:
        self._require_access_list_ipv6(acl)
        return [
            "protocols", "babel", "distribute-list", "ipv6",
            "interface", interface, "access-list", "in", acl
        ]

    def get_distribute_list_ipv6_iface_access_list_out(
        self, interface: str, acl: str
    ) -> List[str]:
        self._require_access_list_ipv6(acl)
        return [
            "protocols", "babel", "distribute-list", "ipv6",
            "interface", interface, "access-list", "out", acl
        ]

    def get_distribute_list_ipv6_iface_prefix_list_in(
        self, interface: str, prefix_list: str
    ) -> List[str]:
        self._require_prefix_list(prefix_list)
        return [
            "protocols", "babel", "distribute-list", "ipv6",
            "interface", interface, "prefix-list", "in", prefix_list
        ]

    def get_distribute_list_ipv6_iface_prefix_list_out(
        self, interface: str, prefix_list: str
    ) -> List[str]:
        self._require_prefix_list(prefix_list)
        return [
            "protocols", "babel", "distribute-list", "ipv6",
            "interface", interface, "prefix-list", "out", prefix_list
        ]

    def get_distribute_list_ipv4_iface_access_list_in_delete(self, interface: str) -> List[str]:
        return [
            "protocols", "babel", "distribute-list", "ipv4",
            "interface", interface, "access-list", "in",
        ]

    def get_distribute_list_ipv4_iface_access_list_out_delete(self, interface: str) -> List[str]:
        return [
            "protocols", "babel", "distribute-list", "ipv4",
            "interface", interface, "access-list", "out",
        ]

    def get_distribute_list_ipv4_iface_prefix_list_in_delete(self, interface: str) -> List[str]:
        return [
            "protocols", "babel", "distribute-list", "ipv4",
            "interface", interface, "prefix-list", "in",
        ]

    def get_distribute_list_ipv4_iface_prefix_list_out_delete(self, interface: str) -> List[str]:
        return [
            "protocols", "babel", "distribute-list", "ipv4",
            "interface", interface, "prefix-list", "out",
        ]

    def get_distribute_list_ipv4_iface_delete(self, interface: str) -> List[str]:
        return ["protocols", "babel", "distribute-list", "ipv4", "interface", interface]

    def get_distribute_list_ipv6_iface_access_list_in_delete(self, interface: str) -> List[str]:
        return [
            "protocols", "babel", "distribute-list", "ipv6",
            "interface", interface, "access-list", "in",
        ]

    def get_distribute_list_ipv6_iface_access_list_out_delete(self, interface: str) -> List[str]:
        return [
            "protocols", "babel", "distribute-list", "ipv6",
            "interface", interface, "access-list", "out",
        ]

    def get_distribute_list_ipv6_iface_prefix_list_in_delete(self, interface: str) -> List[str]:
        return [
            "protocols", "babel", "distribute-list", "ipv6",
            "interface", interface, "prefix-list", "in",
        ]

    def get_distribute_list_ipv6_iface_prefix_list_out_delete(self, interface: str) -> List[str]:
        return [
            "protocols", "babel", "distribute-list", "ipv6",
            "interface", interface, "prefix-list", "out",
        ]

    def get_distribute_list_ipv6_iface_delete(self, interface: str) -> List[str]:
        return ["protocols", "babel", "distribute-list", "ipv6", "interface", interface]

    # ========================================================================
    # Config Parse
    # ========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_babel_config

        return parse_babel_config(self, full_config)
