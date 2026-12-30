"""
Router Advertisement (RA) Command Mapper

Config tree (1.5-only leaves are on RouterAdvertMapperV1_5):
  service router-advert
    interface <iface>
      auto-ignore <prefix>          (multi)
      captive-portal <url>          (1.5 only)
      default-lifetime <0|4-9000>
      default-preference <low|medium|high>
      dnssl <domain>                (multi)
      hop-limit <0-255>
      interval
        max <4-1800>
        min <3-1350>
      link-mtu <1280-9000>
      managed-flag
      name-server <ipv6>            (multi, at most 3)
      name-server-lifetime <1-7200> (1.5 also 0)
      nat64prefix <prefix>          (/32, /40, /48, /56, /64 or /96)
        valid-lifetime <4-65528>    (not below interval max)
      no-send-advert
      no-send-interval
      other-config-flag
      prefix <prefix>
        base-interface <iface>      (1.5 only, ::/64 only)
        decrement-lifetime
        deprecate-prefix
        no-autonomous-flag
        no-on-link-flag
        preferred-lifetime <u32|infinity>
        valid-lifetime <u32|infinity>
      reachable-time <0|1-3600000>
      retrans-timer <0|1-4294967295>
      route <route>
        no-remove-route
        route-preference <low|medium|high>
        valid-lifetime <u32|infinity>
      source-address <ipv6>         (multi)
"""

from typing import Any, Dict, FrozenSet, List, Tuple

from vyos_builders.value_checks import interface_name

from ..base import BaseFeatureMapper

BASE = ["service", "router-advert"]

# `allowed:` on both labs.
PREFERENCE_VALUES = ["low", "medium", "high"]
LIFETIME_KEYWORDS = ["infinity"]

# Validator (syntax:expression) ranges both labs share. default-lifetime also
# takes 0. Prefix and route valid-lifetime validators accept 0 although
# val_help starts at 1.
RANGES: Dict[str, Dict[str, int]] = {
    "default_lifetime": {"min": 4, "max": 9000},
    "hop_limit": {"min": 0, "max": 255},
    "interval_max": {"min": 4, "max": 1800},
    "interval_min": {"min": 3, "max": 1350},
    "link_mtu": {"min": 1280, "max": 9000},
    "reachable_time": {"min": 0, "max": 3600000},
    "retrans_timer": {"min": 0, "max": 4294967295},
    "prefix_preferred_lifetime": {"min": 0, "max": 4294967295},
    "prefix_valid_lifetime": {"min": 0, "max": 4294967295},
    "route_valid_lifetime": {"min": 0, "max": 4294967295},
    "nat64prefix_valid_lifetime": {"min": 4, "max": 65528},
}

# Defaults verify applies to an unset leaf (vyos.xml_ref.get_defaults on both
# labs). They are not written to the config tree.
DEFAULTS: Dict[str, str] = {
    "default_preference": "medium",
    "hop_limit": "64",
    "interval_max": "600",
    "reachable_time": "0",
    "retrans_timer": "0",
    "prefix_preferred_lifetime": "14400",
    "prefix_valid_lifetime": "2592000",
    "route_preference": "medium",
    "route_valid_lifetime": "1800",
    "nat64prefix_valid_lifetime": "65528",
}

# conf-mode verify on both labs.
NAT64_PREFIX_LENGTHS = [32, 40, 48, 56, 64, 96]
MAX_NAME_SERVERS = 3


class RouterAdvertMapper(BaseFeatureMapper):
    """Router advertisement commands both labs share.

    The 1.5-only leaves live on ``RouterAdvertMapperV1_5``. ``versioned_nodes``
    reports a node when every path method under it is on this mapper, so the
    builder and capabilities never read the version string.
    """

    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        "captive-portal": (
            "get_interface_captive_portal",
            "get_interface_captive_portal_path",
        ),
        "prefix base-interface": (
            "get_prefix_base_interface",
            "get_prefix_base_interface_path",
        ),
    }

    def versioned_nodes(self) -> FrozenSet[str]:
        """Version-only nodes this device has."""
        return frozenset(
            node
            for node, methods in self._VERSIONED_NODES.items()
            if all(callable(getattr(self, method, None)) for method in methods)
        )

    def require_node(self, node: str) -> None:
        if node not in self.versioned_nodes():
            raise ValueError(f"router-advert {node} is not supported on this device")

    # ========================================================================
    # Allowed values and ranges (lab templates)
    # ========================================================================

    def preference_values(self) -> List[str]:
        """``default-preference`` and route ``route-preference`` values."""
        return list(PREFERENCE_VALUES)

    def lifetime_keywords(self) -> List[str]:
        """Words the prefix and route lifetimes take beside a number.

        NAT64 ``valid-lifetime`` also lists ``infinity`` as allowed, but its
        validator rejects the word on both labs.
        """
        return list(LIFETIME_KEYWORDS)

    def name_server_lifetime_range(self) -> Dict[str, int]:
        """1.4 validates 1-7200 and rejects ``0``."""
        return {"min": 1, "max": 7200}

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {
            **{key: dict(bounds) for key, bounds in RANGES.items()},
            "name_server_lifetime": self.name_server_lifetime_range(),
        }

    def defaults(self) -> Dict[str, str]:
        return dict(DEFAULTS)

    def nat64_prefix_lengths(self) -> List[int]:
        return list(NAT64_PREFIX_LENGTHS)

    def max_name_servers(self) -> int:
        return MAX_NAME_SERVERS

    # ========================================================================
    # Config read
    # ========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config

        return parse_config(self, full_config)

    # ========================================================================
    # Interface paths
    # ========================================================================

    def get_router_advert_path(self) -> List[str]:
        return list(BASE)

    def _interface(self, interface: str) -> List[str]:
        return BASE + ["interface", interface_name("interface", interface)]

    def get_interface_path(self, interface: str) -> List[str]:
        return self._interface(interface)

    def get_interface_auto_ignore(self, interface: str, prefix: str) -> List[str]:
        return self._interface(interface) + ["auto-ignore", prefix]

    def get_interface_default_lifetime(self, interface: str, value: str) -> List[str]:
        return self._interface(interface) + ["default-lifetime", value]

    def get_interface_default_lifetime_path(self, interface: str) -> List[str]:
        return self._interface(interface) + ["default-lifetime"]

    def get_interface_default_preference(self, interface: str, value: str) -> List[str]:
        return self._interface(interface) + ["default-preference", value]

    def get_interface_default_preference_path(self, interface: str) -> List[str]:
        return self._interface(interface) + ["default-preference"]

    def get_interface_dnssl(self, interface: str, domain: str) -> List[str]:
        return self._interface(interface) + ["dnssl", domain]

    def get_interface_hop_limit(self, interface: str, value: str) -> List[str]:
        return self._interface(interface) + ["hop-limit", value]

    def get_interface_hop_limit_path(self, interface: str) -> List[str]:
        return self._interface(interface) + ["hop-limit"]

    def get_interface_interval_path(self, interface: str) -> List[str]:
        return self._interface(interface) + ["interval"]

    def get_interface_interval_max(self, interface: str, value: str) -> List[str]:
        return self._interface(interface) + ["interval", "max", value]

    def get_interface_interval_max_path(self, interface: str) -> List[str]:
        return self._interface(interface) + ["interval", "max"]

    def get_interface_interval_min(self, interface: str, value: str) -> List[str]:
        return self._interface(interface) + ["interval", "min", value]

    def get_interface_interval_min_path(self, interface: str) -> List[str]:
        return self._interface(interface) + ["interval", "min"]

    def get_interface_link_mtu(self, interface: str, value: str) -> List[str]:
        return self._interface(interface) + ["link-mtu", value]

    def get_interface_link_mtu_path(self, interface: str) -> List[str]:
        return self._interface(interface) + ["link-mtu"]

    def get_interface_managed_flag(self, interface: str) -> List[str]:
        return self._interface(interface) + ["managed-flag"]

    def get_interface_name_server(self, interface: str, address: str) -> List[str]:
        return self._interface(interface) + ["name-server", address]

    def get_interface_name_server_lifetime(self, interface: str, value: str) -> List[str]:
        return self._interface(interface) + ["name-server-lifetime", value]

    def get_interface_name_server_lifetime_path(self, interface: str) -> List[str]:
        return self._interface(interface) + ["name-server-lifetime"]

    def get_interface_no_send_advert(self, interface: str) -> List[str]:
        return self._interface(interface) + ["no-send-advert"]

    def get_interface_no_send_interval(self, interface: str) -> List[str]:
        return self._interface(interface) + ["no-send-interval"]

    def get_interface_other_config_flag(self, interface: str) -> List[str]:
        return self._interface(interface) + ["other-config-flag"]

    def get_interface_reachable_time(self, interface: str, value: str) -> List[str]:
        return self._interface(interface) + ["reachable-time", value]

    def get_interface_reachable_time_path(self, interface: str) -> List[str]:
        return self._interface(interface) + ["reachable-time"]

    def get_interface_retrans_timer(self, interface: str, value: str) -> List[str]:
        return self._interface(interface) + ["retrans-timer", value]

    def get_interface_retrans_timer_path(self, interface: str) -> List[str]:
        return self._interface(interface) + ["retrans-timer"]

    def get_interface_source_address(self, interface: str, address: str) -> List[str]:
        return self._interface(interface) + ["source-address", address]

    # ========================================================================
    # RA prefix paths
    # ========================================================================

    def get_prefix_path(self, interface: str, prefix: str) -> List[str]:
        return self._interface(interface) + ["prefix", prefix]

    def get_prefix_decrement_lifetime(self, interface: str, prefix: str) -> List[str]:
        return self._interface(interface) + ["prefix", prefix, "decrement-lifetime"]

    def get_prefix_deprecate_prefix(self, interface: str, prefix: str) -> List[str]:
        return self._interface(interface) + ["prefix", prefix, "deprecate-prefix"]

    def get_prefix_no_autonomous_flag(self, interface: str, prefix: str) -> List[str]:
        return self._interface(interface) + ["prefix", prefix, "no-autonomous-flag"]

    def get_prefix_no_on_link_flag(self, interface: str, prefix: str) -> List[str]:
        return self._interface(interface) + ["prefix", prefix, "no-on-link-flag"]

    def get_prefix_preferred_lifetime(self, interface: str, prefix: str, value: str) -> List[str]:
        return self._interface(interface) + ["prefix", prefix, "preferred-lifetime", value]

    def get_prefix_preferred_lifetime_path(self, interface: str, prefix: str) -> List[str]:
        return self._interface(interface) + ["prefix", prefix, "preferred-lifetime"]

    def get_prefix_valid_lifetime(self, interface: str, prefix: str, value: str) -> List[str]:
        return self._interface(interface) + ["prefix", prefix, "valid-lifetime", value]

    def get_prefix_valid_lifetime_path(self, interface: str, prefix: str) -> List[str]:
        return self._interface(interface) + ["prefix", prefix, "valid-lifetime"]

    # ========================================================================
    # NAT64 prefix paths
    # ========================================================================

    def get_nat64prefix_path(self, interface: str, nat64prefix: str) -> List[str]:
        return self._interface(interface) + ["nat64prefix", nat64prefix]

    def get_nat64prefix_valid_lifetime(self, interface: str, nat64prefix: str, value: str) -> List[str]:
        return self._interface(interface) + ["nat64prefix", nat64prefix, "valid-lifetime", value]

    def get_nat64prefix_valid_lifetime_path(self, interface: str, nat64prefix: str) -> List[str]:
        return self._interface(interface) + ["nat64prefix", nat64prefix, "valid-lifetime"]

    # ========================================================================
    # Route paths
    # ========================================================================

    def get_route_path(self, interface: str, route: str) -> List[str]:
        return self._interface(interface) + ["route", route]

    def get_route_no_remove_route(self, interface: str, route: str) -> List[str]:
        return self._interface(interface) + ["route", route, "no-remove-route"]

    def get_route_preference(self, interface: str, route: str, value: str) -> List[str]:
        return self._interface(interface) + ["route", route, "route-preference", value]

    def get_route_preference_path(self, interface: str, route: str) -> List[str]:
        return self._interface(interface) + ["route", route, "route-preference"]

    def get_route_valid_lifetime(self, interface: str, route: str, value: str) -> List[str]:
        return self._interface(interface) + ["route", route, "valid-lifetime", value]

    def get_route_valid_lifetime_path(self, interface: str, route: str) -> List[str]:
        return self._interface(interface) + ["route", route, "valid-lifetime"]
