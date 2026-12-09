"""WireGuard Command Mapper.

``interfaces wireguard`` exists on both labs. This shared class is the 1.4
mapper and holds every path both versions have. The 1.5-only leaves
(``peer <name> host-name`` and ``max-dns-retry``) live on
``wireguard_versions.v1_5.WireGuardMapperV1_5``. The builder calls
``require_node`` before it reads one of their paths, so 1.4 gets a
``ValueError``.

Value checks follow the lab validators: numeric leaves take ASCII digits in
the lab range, keys are Base64 of 32 bytes, descriptions and peer names keep
the lab length regex. Addresses and host names are left to the device.
"""

from __future__ import annotations

import base64
import binascii
import re
from typing import Any, Dict, FrozenSet, List, Tuple

from ..base import BaseFeatureMapper

BASE = ["interfaces", "wireguard"]

# Version-only CLI nodes (1.5).
PEER_HOST_NAME_NODE = "peer host-name"
MAX_DNS_RETRY_NODE = "max-dns-retry"

# ``ip adjust-mss`` `allowed:` keyword (both labs); a number is the other form.
ADJUST_MSS_VALUES = ("clamp-mss-to-pmtu",)

# Lab `numeric --range` validators both labs share.
RANGES: Dict[str, Dict[str, int]] = {
    "port": {"min": 1, "max": 65535},
    "mtu": {"min": 68, "max": 16000},
    "fwmark": {"min": 0, "max": 4294967295},
    "adjust_mss": {"min": 536, "max": 65535},
    "peer_port": {"min": 1, "max": 65535},
    "persistent_keepalive": {"min": 1, "max": 65535},
}

# verify_mtu_ipv6 (both labs): an MTU under this needs
# ``ipv6 address no-default-link-local`` and no IPv6 address.
IPV6_MIN_MTU = 1280

# Lab regexes: description ``.{0,255}``, peer ``[^ ]{1,100}``.
DESCRIPTION_MAX = 255
PEER_NAME_MAX = 100
_DESCRIPTION = re.compile(r".{0,255}")
_PEER_NAME = re.compile(r"[^ ]{1,100}")

# Lab key validator: ``base64 --decoded-len 32``.
KEY_BYTES = 32

_LABELS: Dict[str, str] = {
    "port": "Port",
    "mtu": "MTU",
    "fwmark": "Firewall mark",
    "adjust_mss": "Adjust MSS",
    "peer_port": "Peer port",
    "persistent_keepalive": "Persistent keepalive",
    "max_dns_retry": "Max DNS retry",
}


def number(value: str, key: str, bounds: Dict[str, int]) -> str:
    """A numeric leaf: ASCII digits inside the lab range."""
    label = _LABELS[key]
    if not value.isascii() or not value.isdigit():
        raise ValueError(f"Invalid {label.lower()}")
    if not bounds["min"] <= int(value) <= bounds["max"]:
        raise ValueError(f"{label} must be {bounds['min']}-{bounds['max']}")
    return value


def _n(value: str, key: str) -> str:
    return number(value, key, RANGES[key])


def _key(value: str, label: str) -> str:
    try:
        decoded = base64.b64decode(value, validate=True)
    except (binascii.Error, ValueError):
        raise ValueError(f"{label} must be Base64 of {KEY_BYTES} bytes") from None
    if len(decoded) != KEY_BYTES:
        raise ValueError(f"{label} must be Base64 of {KEY_BYTES} bytes")
    return value


def _description(value: str) -> str:
    if not _DESCRIPTION.fullmatch(value):
        raise ValueError(f"Description must be at most {DESCRIPTION_MAX} characters on one line")
    return value


def _peer(name: str) -> str:
    if not _PEER_NAME.fullmatch(name):
        raise ValueError(f"Peer name must be 1-{PEER_NAME_MAX} characters without spaces")
    return name


class WireGuardMapper(BaseFeatureMapper):
    """Shared WireGuard commands. 1.5-only path methods live on the subclass."""

    # Version-only CLI node -> every path method under it (on the subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        PEER_HOST_NAME_NODE: (
            "get_peer_host_name",
            "get_peer_host_name_delete",
        ),
        MAX_DNS_RETRY_NODE: (
            "get_interface_max_dns_retry",
            "get_interface_max_dns_retry_delete",
        ),
    }

    # ========================================================================
    # Version allowlist and lab rules
    # ========================================================================

    def versioned_nodes(self) -> FrozenSet[str]:
        """WireGuard nodes only some VyOS versions have.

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
            raise ValueError(f"wireguard {node} is not supported on this device")

    def requires_peer(self) -> bool:
        """1.4 verify rejects an interface with no peer; 1.5 commits one."""
        return True

    def adjust_mss_values(self) -> List[str]:
        return list(ADJUST_MSS_VALUES)

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    def limits(self) -> Dict[str, int]:
        """Lengths, key size and the IPv6 MTU floor both labs enforce."""
        return {
            "description_max": DESCRIPTION_MAX,
            "peer_name_max": PEER_NAME_MAX,
            "ipv6_min_mtu": IPV6_MIN_MTU,
            "key_bytes": KEY_BYTES,
        }

    # ========================================================================
    # Interface
    # ========================================================================

    def get_interface_path(self, interface: str) -> List[str]:
        return BASE + [interface]

    def get_interface_address(self, interface: str, address: str) -> List[str]:
        """One ``address`` value (``multi:``)."""
        return BASE + [interface, "address", address]

    def get_interface_description(self, interface: str, description: str) -> List[str]:
        return BASE + [interface, "description", _description(description)]

    def get_interface_description_delete(self, interface: str) -> List[str]:
        return BASE + [interface, "description"]

    def get_interface_port(self, interface: str, port: str) -> List[str]:
        return BASE + [interface, "port", _n(port, "port")]

    def get_interface_port_delete(self, interface: str) -> List[str]:
        return BASE + [interface, "port"]

    def get_interface_private_key(self, interface: str, private_key: str) -> List[str]:
        return BASE + [interface, "private-key", _key(private_key, "Private key")]

    def get_interface_private_key_delete(self, interface: str) -> List[str]:
        return BASE + [interface, "private-key"]

    def get_interface_mtu(self, interface: str, mtu: str) -> List[str]:
        return BASE + [interface, "mtu", _n(mtu, "mtu")]

    def get_interface_mtu_delete(self, interface: str) -> List[str]:
        return BASE + [interface, "mtu"]

    def get_interface_fwmark(self, interface: str, fwmark: str) -> List[str]:
        return BASE + [interface, "fwmark", _n(fwmark, "fwmark")]

    def get_interface_fwmark_delete(self, interface: str) -> List[str]:
        return BASE + [interface, "fwmark"]

    def get_interface_adjust_mss(self, interface: str, value: str) -> List[str]:
        if value not in ADJUST_MSS_VALUES:
            _n(value, "adjust_mss")
        return BASE + [interface, "ip", "adjust-mss", value]

    def get_interface_adjust_mss_delete(self, interface: str) -> List[str]:
        return BASE + [interface, "ip", "adjust-mss"]

    def get_interface_per_client_thread(self, interface: str) -> List[str]:
        return BASE + [interface, "per-client-thread"]

    def get_interface_disable(self, interface: str) -> List[str]:
        return BASE + [interface, "disable"]

    # ========================================================================
    # Peer
    # ========================================================================

    def get_peer_path(self, interface: str, peer: str) -> List[str]:
        return BASE + [interface, "peer", _peer(peer)]

    def get_peer_public_key(self, interface: str, peer: str, public_key: str) -> List[str]:
        return self.get_peer_path(interface, peer) + ["public-key", _key(public_key, "Public key")]

    def get_peer_public_key_delete(self, interface: str, peer: str) -> List[str]:
        return self.get_peer_path(interface, peer) + ["public-key"]

    def get_peer_preshared_key(self, interface: str, peer: str, psk: str) -> List[str]:
        return self.get_peer_path(interface, peer) + ["preshared-key", _key(psk, "Preshared key")]

    def get_peer_preshared_key_delete(self, interface: str, peer: str) -> List[str]:
        return self.get_peer_path(interface, peer) + ["preshared-key"]

    def get_peer_allowed_ip(self, interface: str, peer: str, allowed_ip: str) -> List[str]:
        """One ``allowed-ips`` value (``multi:``)."""
        return self.get_peer_path(interface, peer) + ["allowed-ips", allowed_ip]

    def get_peer_allowed_ips_delete(self, interface: str, peer: str) -> List[str]:
        """Every ``allowed-ips`` value."""
        return self.get_peer_path(interface, peer) + ["allowed-ips"]

    def get_peer_address(self, interface: str, peer: str, address: str) -> List[str]:
        return self.get_peer_path(interface, peer) + ["address", address]

    def get_peer_address_delete(self, interface: str, peer: str) -> List[str]:
        return self.get_peer_path(interface, peer) + ["address"]

    def get_peer_port(self, interface: str, peer: str, port: str) -> List[str]:
        return self.get_peer_path(interface, peer) + ["port", _n(port, "peer_port")]

    def get_peer_port_delete(self, interface: str, peer: str) -> List[str]:
        return self.get_peer_path(interface, peer) + ["port"]

    def get_peer_persistent_keepalive(self, interface: str, peer: str, interval: str) -> List[str]:
        return self.get_peer_path(interface, peer) + [
            "persistent-keepalive",
            _n(interval, "persistent_keepalive"),
        ]

    def get_peer_persistent_keepalive_delete(self, interface: str, peer: str) -> List[str]:
        return self.get_peer_path(interface, peer) + ["persistent-keepalive"]

    def get_peer_description(self, interface: str, peer: str, description: str) -> List[str]:
        return self.get_peer_path(interface, peer) + ["description", _description(description)]

    def get_peer_description_delete(self, interface: str, peer: str) -> List[str]:
        return self.get_peer_path(interface, peer) + ["description"]

    def get_peer_disable(self, interface: str, peer: str) -> List[str]:
        return self.get_peer_path(interface, peer) + ["disable"]

    # ========================================================================
    # Operational Commands
    # ========================================================================

    def get_keypair_generate_path(self) -> List[str]:
        """Op-mode path of ``generate pki wireguard key-pair``."""
        return ["pki", "wireguard", "key-pair"]

    def get_preshared_key_generate_path(self) -> List[str]:
        """Op-mode path of ``generate pki wireguard preshared-key``."""
        return ["pki", "wireguard", "preshared-key"]

    def get_interface_summary_show_path(self, interface: str) -> List[str]:
        """Op-mode path of ``show interfaces wireguard <interface> summary``."""
        return BASE + [interface, "summary"]

    def get_interface_public_key_show_path(self, interface: str) -> List[str]:
        """Op-mode path of ``show interfaces wireguard <interface> public-key``."""
        return BASE + [interface, "public-key"]

    # ========================================================================
    # Config Parsing
    # ========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_wireguard_config

        return parse_wireguard_config(self, full_config)
