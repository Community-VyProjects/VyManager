"""NHRP command mapper.

Config tree under ``protocols nhrp tunnel <tunN>`` (lab templates):

  both labs
    multicast <value>         1.4: one of dynamic|nhs; 1.5: multi, dynamic or an address
    redirect                  (valueless)
    shortcut                  (valueless)
  same leaf, different name (class constants on the subclasses)
    pass phrase               1.4 ``cisco-authentication``; 1.5 ``authentication``
    hold time                 1.4 ``holding-time``; 1.5 ``holdtime`` <1-65000>
    static map                1.4 ``map <ip> nbma-address <txt>``;
                              1.5 ``map tunnel-ip <ip> nbma <ip|local>``
  1.4 only (``NhrpMapperV1_4``)
    map <ip> cisco | register, dynamic-map, non-caching, shortcut-destination,
    shortcut-target
  1.5 only (``NhrpMapperV1_5``)
    nhs, mtu, network-id, registration-no-unique

``versioned_nodes`` reports a version-only node when every path method under
it is on this mapper, so the builder, capabilities and the config parse never
read the version string.

Value checks follow what the labs commit and run on set paths only, so a value
already on the device stays deletable. The tunnel name is checked everywhere:
both labs use the same regex, so no other name can exist.

Lab commit rules no op enforces (the caller sends the ops together):
  1.4  ``interfaces tunnel <tunN>`` must exist; ``map <ip>`` needs
       ``nbma-address`` and ``dynamic-map <net>`` needs ``nbma-domain-name``,
       so deleting either leaf alone fails the commit.
  1.5  ``delete protocols nhrp tunnel <t>`` of the last tunnel fails;
       ``delete protocols nhrp`` commits. Deleting the last ``map tunnel-ip``
       or ``nhs tunnel-ip`` entry leaves an empty ``map`` / ``nhs`` node, so
       the last entry goes with the node delete.
"""

from __future__ import annotations

import ipaddress
import re
from typing import Any, Dict, FrozenSet, List, Tuple

from ..base import BaseFeatureMapper

BASE = ("protocols", "nhrp")

# Version-only CLI nodes under `tunnel <tunN>`.
MAP_CISCO_NODE = "map cisco"
MAP_REGISTER_NODE = "map register"
DYNAMIC_MAP_NODE = "dynamic-map"
NON_CACHING_NODE = "non-caching"
SHORTCUT_DESTINATION_NODE = "shortcut-destination"
SHORTCUT_TARGET_NODE = "shortcut-target"
NHS_NODE = "nhs"
MTU_NODE = "mtu"
NETWORK_ID_NODE = "network-id"
REGISTRATION_NO_UNIQUE_NODE = "registration-no-unique"

# Lab regexes (both labs). validate-value matches the whole value.
_TUNNEL_NAME = re.compile(r"tun[0-9]+")
# The pass phrase validator counts UTF-8 bytes, not characters, and its
# whitespace class is ASCII only: "ääää" (8 bytes) commits, "äääää" does not.
_PASS_PHRASE = re.compile(r"[^ \t\n\r\f\v]+")
PASS_PHRASE_MAX_BYTES = 8


def address(value: str, label: str) -> str:
    """A leaf the lab commits with one IPv4 or IPv6 address."""
    try:
        if "%" in value:
            raise ValueError
        ipaddress.ip_address(value)
    except ValueError:
        raise ValueError(f"Invalid {label}") from None
    return value


def ipv4_address(value: str, label: str) -> str:
    """A leaf the lab commits with an IPv4 address only.

    The template validator also passes IPv6, but FRR rejects the commit.
    """
    try:
        ipaddress.IPv4Address(value)
    except ValueError:
        raise ValueError(f"Invalid {label}") from None
    return value


def number(value: str, label: str, bounds: Dict[str, int]) -> str:
    """An integer leaf: ASCII digits inside the range the lab commits.

    ``label`` reads as it does mid-sentence ("MTU", "network ID"); only its
    first letter is raised where it starts the message.
    """
    if not value.isascii() or not value.isdigit():
        raise ValueError(f"Invalid {label}")
    if not bounds["min"] <= int(value) <= bounds["max"]:
        raise ValueError(f"{label[0].upper()}{label[1:]} must be {bounds['min']}-{bounds['max']}")
    return value


class NhrpMapper(BaseFeatureMapper):
    """NHRP commands both labs share. The factory returns a version subclass."""

    # The same leaf under a different name per version; the subclasses set them.
    AUTHENTICATION_KEY: str
    HOLD_TIME_KEY: str
    # Nodes from the tunnel down to the map tag node, and its NBMA leaf.
    MAP_PATH: Tuple[str, ...]
    MAP_NBMA_KEY: str

    # Version-only CLI node -> every path method under it (on a subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        MAP_CISCO_NODE: ("get_map_cisco_path",),
        MAP_REGISTER_NODE: ("get_map_register_path",),
        DYNAMIC_MAP_NODE: (
            "get_dynamic_map_path",
            "get_dynamic_map_nbma_domain_path",
            "get_dynamic_map_nbma_domain_base_path",
        ),
        NON_CACHING_NODE: ("get_non_caching_path",),
        SHORTCUT_DESTINATION_NODE: ("get_shortcut_destination_path",),
        SHORTCUT_TARGET_NODE: (
            "get_shortcut_target_path",
            "get_shortcut_target_holding_time_path",
            "get_shortcut_target_holding_time_base_path",
        ),
        NHS_NODE: (
            "get_nhs_path",
            "get_nhs_delete_path",
            "get_nhs_nbma_path",
            "get_nhs_nbma_delete_path",
            "get_nhs_nbma_base_path",
            "get_nhs_base_path",
        ),
        MTU_NODE: ("get_mtu_path", "get_mtu_base_path"),
        NETWORK_ID_NODE: ("get_network_id_path", "get_network_id_base_path"),
        REGISTRATION_NO_UNIQUE_NODE: ("get_registration_no_unique_path",),
    }

    # ========================================================================
    # Version allowlist
    # ========================================================================

    def versioned_nodes(self) -> FrozenSet[str]:
        """Version-only nodes this device has."""
        return frozenset(
            node
            for node, methods in self._VERSIONED_NODES.items()
            if all(callable(getattr(self, method, None)) for method in methods)
        )

    def require_node(self, node: str) -> None:
        if node not in self.versioned_nodes():
            raise ValueError(f"nhrp {node} is not supported on this device")

    # ========================================================================
    # Value lists and ranges (lab templates; the subclasses fill them)
    # ========================================================================

    def multicast_values(self) -> List[str]:
        """Keywords ``multicast`` takes (the lab ``allowed:`` line)."""
        return []

    def multicast_multi(self) -> bool:
        """Whether ``multicast`` holds several values."""
        return False

    def multicast_address(self) -> bool:
        """Whether ``multicast`` also takes an address."""
        return False

    def map_nbma_values(self) -> List[str]:
        """Keywords the map NBMA leaf takes beside an address."""
        return []

    def map_nbma_required(self) -> bool:
        """Whether a map commits only with its NBMA leaf."""
        return False

    def map_prefix_length(self) -> bool:
        """Whether the map tag value may carry a prefix length."""
        return False

    def typed_addresses(self) -> bool:
        """Whether the lab validates the map, NHS and multicast addresses."""
        return False

    def nhs_tunnel_ip_values(self) -> List[str]:
        """Keywords ``nhs tunnel-ip`` takes beside an address. The node is 1.5-only."""
        return []

    def ranges(self) -> Dict[str, Dict[str, int]]:
        """Integer ranges the lab enforces, by config field."""
        return {}

    # ========================================================================
    # Value checks (lab validators)
    # ========================================================================

    def _hold_time(self, seconds: str) -> str:
        bounds = self.ranges().get("holding_time")
        return number(seconds, "holding time", bounds) if bounds else seconds

    def _map_tunnel_ip(self, tunnel_ip: str) -> str:
        """The map tag value; 1.4 commits it with or without a prefix length."""
        return tunnel_ip

    def _map_nbma(self, nbma: str) -> str:
        """The map NBMA value; 1.4 does not check it."""
        return nbma

    def _multicast(self, value: str) -> str:
        if value in self.multicast_values():
            return value
        if self.multicast_address():
            return address(value, "multicast value")
        raise ValueError("Invalid multicast value")

    # ========================================================================
    # Config read
    # ========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_nhrp_config

        return parse_nhrp_config(self, full_config)

    # ========================================================================
    # Root and tunnel
    # ========================================================================

    def get_nhrp_path(self) -> List[str]:
        return list(BASE)

    def get_tunnel_path(self, tunnel: str) -> List[str]:
        if not _TUNNEL_NAME.fullmatch(tunnel):
            raise ValueError("Invalid tunnel name")
        return [*BASE, "tunnel", tunnel]

    # ========================================================================
    # Pass phrase
    # ========================================================================

    def get_authentication_path(self, tunnel: str, secret: str) -> List[str]:
        size = len(secret.encode("utf-8", "surrogatepass"))
        if not _PASS_PHRASE.fullmatch(secret) or size > PASS_PHRASE_MAX_BYTES:
            raise ValueError("Pass phrase must be 1-8 bytes (8 ASCII characters) without whitespace")
        return self.get_tunnel_path(tunnel) + [self.AUTHENTICATION_KEY, secret]

    def get_authentication_base_path(self, tunnel: str) -> List[str]:
        return self.get_tunnel_path(tunnel) + [self.AUTHENTICATION_KEY]

    # ========================================================================
    # Hold time
    # ========================================================================

    def get_holding_time_path(self, tunnel: str, seconds: str) -> List[str]:
        return self.get_tunnel_path(tunnel) + [self.HOLD_TIME_KEY, self._hold_time(seconds)]

    def get_holding_time_base_path(self, tunnel: str) -> List[str]:
        return self.get_tunnel_path(tunnel) + [self.HOLD_TIME_KEY]

    # ========================================================================
    # Static map
    # ========================================================================

    def get_map_root_path(self, tunnel: str) -> List[str]:
        """The ``map`` node: every map of the tunnel."""
        return self.get_tunnel_path(tunnel) + [self.MAP_PATH[0]]

    def get_map_path(self, tunnel: str, tunnel_ip: str) -> List[str]:
        return self.get_tunnel_path(tunnel) + [*self.MAP_PATH, self._map_tunnel_ip(tunnel_ip)]

    def get_map_delete_path(self, tunnel: str, tunnel_ip: str) -> List[str]:
        return self.get_tunnel_path(tunnel) + [*self.MAP_PATH, tunnel_ip]

    def get_map_nbma_path(self, tunnel: str, tunnel_ip: str, nbma: str) -> List[str]:
        return self.get_map_path(tunnel, tunnel_ip) + [self.MAP_NBMA_KEY, self._map_nbma(nbma)]

    def get_map_nbma_base_path(self, tunnel: str, tunnel_ip: str) -> List[str]:
        return self.get_map_delete_path(tunnel, tunnel_ip) + [self.MAP_NBMA_KEY]

    # ========================================================================
    # Multicast
    # ========================================================================

    def get_multicast_path(self, tunnel: str, value: str) -> List[str]:
        return self.get_multicast_base_path(tunnel) + [self._multicast(value)]

    def get_multicast_delete_path(self, tunnel: str, value: str) -> List[str]:
        return self.get_multicast_base_path(tunnel) + [value]

    def get_multicast_base_path(self, tunnel: str) -> List[str]:
        return self.get_tunnel_path(tunnel) + ["multicast"]

    # ========================================================================
    # Flags
    # ========================================================================

    def get_redirect_path(self, tunnel: str) -> List[str]:
        return self.get_tunnel_path(tunnel) + ["redirect"]

    def get_shortcut_path(self, tunnel: str) -> List[str]:
        return self.get_tunnel_path(tunnel) + ["shortcut"]
