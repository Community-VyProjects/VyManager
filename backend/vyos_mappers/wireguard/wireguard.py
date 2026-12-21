"""WireGuard Command Mapper.

``interfaces wireguard`` exists on both labs. This shared class is the 1.4
mapper and holds every path both versions have. The 1.5-only leaves
(``peer <name> host-name`` and ``max-dns-retry``) live on
``wireguard_versions.v1_5.WireGuardMapperV1_5``. The builder calls
``require_node`` before it reads one of their paths, so 1.4 gets a
``ValueError``.

Value checks follow the lab validators: numeric leaves take ASCII digits in
the lab range, keys are Base64 of 32 bytes, descriptions and peer names keep
the lab length regex, enumerated leaves take their lab values (`allowed:` or
the ``accept-dad`` val_help). Addresses, host names, interface and VRF names
are left to the device.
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

# ``ip adjust-mss`` / ``ipv6 adjust-mss`` `allowed:` keyword (both labs); a
# number is the other form.
ADJUST_MSS_VALUES = ("clamp-mss-to-pmtu",)

# ``ip source-validation`` / ``ipv6 source-validation`` `allowed:` (both labs).
SOURCE_VALIDATION_VALUES = ("strict", "loose", "disable")

# ``ipv6 accept-dad`` val_help values (both labs; the leaf has no validator).
ACCEPT_DAD_VALUES = ("0", "1", "2")

# Lab `numeric --range` validators both labs share. ``dad_transmits`` is
# ``numeric --non-negative``; the kernel sysctl is a signed int, so both labs
# fail at apply above 2147483647.
RANGES: Dict[str, Dict[str, int]] = {
    "port": {"min": 1, "max": 65535},
    "mtu": {"min": 68, "max": 16000},
    "fwmark": {"min": 0, "max": 4294967295},
    # val_help says 65535, but that fails at apply on both labs (the nft rule
    # matches ``maxseg size 65536-65535``), so 65534 is the top a commit reaches.
    "adjust_mss": {"min": 536, "max": 65534},
    "arp_cache_timeout": {"min": 1, "max": 86400},
    "base_reachable_time": {"min": 1, "max": 86400},
    "dad_transmits": {"min": 0, "max": 2147483647},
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
    "arp_cache_timeout": "ARP cache timeout",
    "base_reachable_time": "Base reachable time",
    "dad_transmits": "DAD transmits",
    "peer_port": "Peer port",
    "persistent_keepalive": "Persistent keepalive",
}


def number(value: str, label: str, bounds: Dict[str, int]) -> str:
    """A numeric leaf: ASCII digits inside the lab range."""
    if not value.isascii() or not value.isdigit():
        raise ValueError(f"Invalid {label.lower()}")
    if not bounds["min"] <= int(value) <= bounds["max"]:
        raise ValueError(f"{label} must be {bounds['min']}-{bounds['max']}")
    return value


def _n(value: str, key: str) -> str:
    return number(value, _LABELS[key], RANGES[key])


def _key(value: str, label: str) -> str:
    try:
        decoded = base64.b64decode(value, validate=True)
    except (binascii.Error, ValueError):
        raise ValueError(f"{label} must be Base64 of {KEY_BYTES} bytes") from None
    if len(decoded) != KEY_BYTES:
        raise ValueError(f"{label} must be Base64 of {KEY_BYTES} bytes")
    return value


def _adjust_mss(value: str) -> str:
    """``clamp-mss-to-pmtu`` or a number in the lab range."""
    if value not in ADJUST_MSS_VALUES:
        _n(value, "adjust_mss")
    return value


def _choice(value: str, label: str, allowed: Tuple[str, ...]) -> str:
    if value not in allowed:
        raise ValueError(f"{label} must be one of {', '.join(allowed)}")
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

    def address_allows_ipv6_network(self) -> bool:
        """1.4 validates ``address`` as ``ip-host``: an IPv6 address whose host
        bits are all zero below /127 is rejected. The 1.5 subclass accepts it."""
        return False

    def source_validation_values(self) -> List[str]:
        return list(SOURCE_VALIDATION_VALUES)

    def accept_dad_values(self) -> List[str]:
        return list(ACCEPT_DAD_VALUES)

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
        return BASE + [interface, "ip", "adjust-mss", _adjust_mss(value)]

    def get_interface_adjust_mss_delete(self, interface: str) -> List[str]:
        return BASE + [interface, "ip", "adjust-mss"]

    def get_interface_per_client_thread(self, interface: str) -> List[str]:
        return BASE + [interface, "per-client-thread"]

    def get_interface_disable(self, interface: str) -> List[str]:
        return BASE + [interface, "disable"]

    def get_interface_vrf(self, interface: str, vrf: str) -> List[str]:
        return BASE + [interface, "vrf", vrf]

    def get_interface_vrf_delete(self, interface: str) -> List[str]:
        return BASE + [interface, "vrf"]

    def get_interface_redirect(self, interface: str, target: str) -> List[str]:
        return BASE + [interface, "redirect", target]

    def get_interface_redirect_delete(self, interface: str) -> List[str]:
        return BASE + [interface, "redirect"]

    # ========================================================================
    # Mirror
    # ========================================================================

    def get_interface_mirror_delete(self, interface: str) -> List[str]:
        """The whole ``mirror`` node (a bare one still blocks ``redirect``)."""
        return BASE + [interface, "mirror"]

    def get_interface_mirror_ingress(self, interface: str, target: str) -> List[str]:
        return BASE + [interface, "mirror", "ingress", target]

    def get_interface_mirror_ingress_delete(self, interface: str) -> List[str]:
        return BASE + [interface, "mirror", "ingress"]

    def get_interface_mirror_egress(self, interface: str, target: str) -> List[str]:
        return BASE + [interface, "mirror", "egress", target]

    def get_interface_mirror_egress_delete(self, interface: str) -> List[str]:
        return BASE + [interface, "mirror", "egress"]

    # ========================================================================
    # IPv4 options (``ip``; ``adjust-mss`` is above)
    # ========================================================================

    def get_interface_ip_arp_cache_timeout(self, interface: str, seconds: str) -> List[str]:
        return BASE + [interface, "ip", "arp-cache-timeout", _n(seconds, "arp_cache_timeout")]

    def get_interface_ip_arp_cache_timeout_delete(self, interface: str) -> List[str]:
        return BASE + [interface, "ip", "arp-cache-timeout"]

    def get_interface_ip_disable_arp_filter(self, interface: str) -> List[str]:
        return BASE + [interface, "ip", "disable-arp-filter"]

    def get_interface_ip_disable_forwarding(self, interface: str) -> List[str]:
        return BASE + [interface, "ip", "disable-forwarding"]

    def get_interface_ip_enable_arp_accept(self, interface: str) -> List[str]:
        return BASE + [interface, "ip", "enable-arp-accept"]

    def get_interface_ip_enable_arp_announce(self, interface: str) -> List[str]:
        return BASE + [interface, "ip", "enable-arp-announce"]

    def get_interface_ip_enable_arp_ignore(self, interface: str) -> List[str]:
        return BASE + [interface, "ip", "enable-arp-ignore"]

    def get_interface_ip_enable_directed_broadcast(self, interface: str) -> List[str]:
        return BASE + [interface, "ip", "enable-directed-broadcast"]

    def get_interface_ip_enable_proxy_arp(self, interface: str) -> List[str]:
        return BASE + [interface, "ip", "enable-proxy-arp"]

    def get_interface_ip_proxy_arp_pvlan(self, interface: str) -> List[str]:
        return BASE + [interface, "ip", "proxy-arp-pvlan"]

    def get_interface_ip_source_validation(self, interface: str, mode: str) -> List[str]:
        return BASE + [
            interface, "ip", "source-validation",
            _choice(mode, "Source validation", SOURCE_VALIDATION_VALUES),
        ]

    def get_interface_ip_source_validation_delete(self, interface: str) -> List[str]:
        return BASE + [interface, "ip", "source-validation"]

    # ========================================================================
    # IPv6 options (``ipv6``)
    # ========================================================================

    def get_interface_ipv6_accept_dad(self, interface: str, value: str) -> List[str]:
        return BASE + [interface, "ipv6", "accept-dad", _choice(value, "Accept DAD", ACCEPT_DAD_VALUES)]

    def get_interface_ipv6_accept_dad_delete(self, interface: str) -> List[str]:
        return BASE + [interface, "ipv6", "accept-dad"]

    def get_interface_ipv6_address_autoconf(self, interface: str) -> List[str]:
        return BASE + [interface, "ipv6", "address", "autoconf"]

    def get_interface_ipv6_address_eui64(self, interface: str, prefix: str) -> List[str]:
        """One ``ipv6 address eui64`` prefix (``multi:``)."""
        return BASE + [interface, "ipv6", "address", "eui64", prefix]

    def get_interface_ipv6_address_no_default_link_local(self, interface: str) -> List[str]:
        return BASE + [interface, "ipv6", "address", "no-default-link-local"]

    def get_interface_ipv6_adjust_mss(self, interface: str, value: str) -> List[str]:
        return BASE + [interface, "ipv6", "adjust-mss", _adjust_mss(value)]

    def get_interface_ipv6_adjust_mss_delete(self, interface: str) -> List[str]:
        return BASE + [interface, "ipv6", "adjust-mss"]

    def get_interface_ipv6_base_reachable_time(self, interface: str, seconds: str) -> List[str]:
        return BASE + [interface, "ipv6", "base-reachable-time", _n(seconds, "base_reachable_time")]

    def get_interface_ipv6_base_reachable_time_delete(self, interface: str) -> List[str]:
        return BASE + [interface, "ipv6", "base-reachable-time"]

    def get_interface_ipv6_disable_forwarding(self, interface: str) -> List[str]:
        return BASE + [interface, "ipv6", "disable-forwarding"]

    def get_interface_ipv6_dup_addr_detect_transmits(self, interface: str, count: str) -> List[str]:
        return BASE + [interface, "ipv6", "dup-addr-detect-transmits", _n(count, "dad_transmits")]

    def get_interface_ipv6_dup_addr_detect_transmits_delete(self, interface: str) -> List[str]:
        return BASE + [interface, "ipv6", "dup-addr-detect-transmits"]

    def get_interface_ipv6_source_validation(self, interface: str, mode: str) -> List[str]:
        return BASE + [
            interface, "ipv6", "source-validation",
            _choice(mode, "Source validation", SOURCE_VALIDATION_VALUES),
        ]

    def get_interface_ipv6_source_validation_delete(self, interface: str) -> List[str]:
        return BASE + [interface, "ipv6", "source-validation"]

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
