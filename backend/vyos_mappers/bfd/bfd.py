"""
BFD Protocol Command Mapper

protocols bfd is the same on VyOS 1.4 and 1.5. One class holds the commands.
"""

from typing import Any, Dict, List

from vyos_builders.value_checks import bfd_profile_name, interface_name

from ..base import BaseFeatureMapper

# Numeric bounds from the lab validators.
RANGES: Dict[str, Dict[str, int]] = {
    # Milliseconds, as the next two; peer and profile share every leaf.
    "transmit": {"min": 10, "max": 60000},
    "receive": {"min": 10, "max": 60000},
    "echo_interval": {"min": 10, "max": 60000},
    "multiplier": {"min": 2, "max": 255},
    "minimum_ttl": {"min": 1, "max": 254},
}


class BfdMapper(BaseFeatureMapper):
    """Mapper for protocols bfd. Identical on VyOS 1.4 and 1.5."""

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_bfd_config

        return parse_bfd_config(self, full_config)

    # ========================================================================
    # Operational Status
    # ========================================================================

    def get_peers_show_path(self) -> List[str]:
        """Op-mode path of ``show bfd peers`` (live sessions, dynamic peers too)."""
        return ["bfd", "peers"]

    # ========================================================================
    # Peer Paths
    # ========================================================================

    def get_peer_path(self, peer: str) -> List[str]:
        return ["protocols", "bfd", "peer", peer]

    def get_peer_echo_mode(self, peer: str) -> List[str]:
        return ["protocols", "bfd", "peer", peer, "echo-mode"]

    def get_peer_interval_echo_interval(self, peer: str, value: str) -> List[str]:
        return self.get_peer_interval_echo_interval_delete(peer) + [value]

    def get_peer_interval_echo_interval_delete(self, peer: str) -> List[str]:
        return ["protocols", "bfd", "peer", peer, "interval", "echo-interval"]

    def get_peer_interval_multiplier(self, peer: str, value: str) -> List[str]:
        return self.get_peer_interval_multiplier_delete(peer) + [value]

    def get_peer_interval_multiplier_delete(self, peer: str) -> List[str]:
        return ["protocols", "bfd", "peer", peer, "interval", "multiplier"]

    def get_peer_interval_receive(self, peer: str, value: str) -> List[str]:
        return self.get_peer_interval_receive_delete(peer) + [value]

    def get_peer_interval_receive_delete(self, peer: str) -> List[str]:
        return ["protocols", "bfd", "peer", peer, "interval", "receive"]

    def get_peer_interval_transmit(self, peer: str, value: str) -> List[str]:
        return self.get_peer_interval_transmit_delete(peer) + [value]

    def get_peer_interval_transmit_delete(self, peer: str) -> List[str]:
        return ["protocols", "bfd", "peer", peer, "interval", "transmit"]

    def get_peer_minimum_ttl(self, peer: str, value: str) -> List[str]:
        return self.get_peer_minimum_ttl_delete(peer) + [value]

    def get_peer_minimum_ttl_delete(self, peer: str) -> List[str]:
        return ["protocols", "bfd", "peer", peer, "minimum-ttl"]

    def get_peer_multihop(self, peer: str) -> List[str]:
        return ["protocols", "bfd", "peer", peer, "multihop"]

    def get_peer_passive(self, peer: str) -> List[str]:
        return ["protocols", "bfd", "peer", peer, "passive"]

    def get_peer_profile(self, peer: str, profile: str) -> List[str]:
        return self.get_peer_profile_delete(peer) + [bfd_profile_name("profile", profile)]

    def get_peer_profile_delete(self, peer: str) -> List[str]:
        return ["protocols", "bfd", "peer", peer, "profile"]

    def get_peer_shutdown(self, peer: str) -> List[str]:
        return ["protocols", "bfd", "peer", peer, "shutdown"]

    def get_peer_source_address(self, peer: str, address: str) -> List[str]:
        return self.get_peer_source_address_delete(peer) + [address]

    def get_peer_source_address_delete(self, peer: str) -> List[str]:
        return ["protocols", "bfd", "peer", peer, "source", "address"]

    def get_peer_source_interface(self, peer: str, interface: str) -> List[str]:
        return self.get_peer_source_interface_delete(peer) + [interface_name("source interface", interface)]

    def get_peer_source_interface_delete(self, peer: str) -> List[str]:
        return ["protocols", "bfd", "peer", peer, "source", "interface"]

    def get_peer_vrf(self, peer: str, vrf: str) -> List[str]:
        return self.get_peer_vrf_delete(peer) + [vrf]

    def get_peer_vrf_delete(self, peer: str) -> List[str]:
        return ["protocols", "bfd", "peer", peer, "vrf"]

    # ========================================================================
    # Profile Paths
    # ========================================================================

    def get_profile_path(self, profile: str) -> List[str]:
        """The profile node; the lab tag regex is the shared BFD profile name."""
        return ["protocols", "bfd", "profile", bfd_profile_name("profile", profile)]

    def get_profile_echo_mode(self, profile: str) -> List[str]:
        return self.get_profile_path(profile) + ["echo-mode"]

    def get_profile_interval_echo_interval(self, profile: str, value: str) -> List[str]:
        return self.get_profile_interval_echo_interval_delete(profile) + [value]

    def get_profile_interval_echo_interval_delete(self, profile: str) -> List[str]:
        return self.get_profile_path(profile) + ["interval", "echo-interval"]

    def get_profile_interval_multiplier(self, profile: str, value: str) -> List[str]:
        return self.get_profile_interval_multiplier_delete(profile) + [value]

    def get_profile_interval_multiplier_delete(self, profile: str) -> List[str]:
        return self.get_profile_path(profile) + ["interval", "multiplier"]

    def get_profile_interval_receive(self, profile: str, value: str) -> List[str]:
        return self.get_profile_interval_receive_delete(profile) + [value]

    def get_profile_interval_receive_delete(self, profile: str) -> List[str]:
        return self.get_profile_path(profile) + ["interval", "receive"]

    def get_profile_interval_transmit(self, profile: str, value: str) -> List[str]:
        return self.get_profile_interval_transmit_delete(profile) + [value]

    def get_profile_interval_transmit_delete(self, profile: str) -> List[str]:
        return self.get_profile_path(profile) + ["interval", "transmit"]

    def get_profile_minimum_ttl(self, profile: str, value: str) -> List[str]:
        return self.get_profile_minimum_ttl_delete(profile) + [value]

    def get_profile_minimum_ttl_delete(self, profile: str) -> List[str]:
        return self.get_profile_path(profile) + ["minimum-ttl"]

    def get_profile_passive(self, profile: str) -> List[str]:
        return self.get_profile_path(profile) + ["passive"]

    def get_profile_shutdown(self, profile: str) -> List[str]:
        return self.get_profile_path(profile) + ["shutdown"]
