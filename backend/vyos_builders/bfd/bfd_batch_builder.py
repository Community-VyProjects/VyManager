"""
BFD Protocol Batch Builder

Provides all batch operations for BFD (Bidirectional Forwarding Detection) configuration.
protocols bfd is the same on VyOS 1.4 and 1.5, so every op reads the one mapper.
"""

from typing import Any, Dict, List, cast
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.bfd import BfdMapper
from vyos_builders.base import BatchBuilder


class BfdBatchBuilder(BatchBuilder):
    """Complete batch builder for BFD protocol operations."""

    def __init__(self, version: str):
        super().__init__(version)
        self.m = cast(BfdMapper, CommandMapperRegistry.get_mapper("bfd", version))

    def _delete_value_leaf(self, path: List[str]) -> "BfdBatchBuilder":
        """Delete a single-value leaf: its set path without the value."""
        return self.add_delete(path[:-1])

    # ========================================================================
    # Peer Operations
    # ========================================================================

    def set_peer(self, peer: str) -> "BfdBatchBuilder":
        path = self.m.get_peer_path(peer)
        return self.add_set(path)

    def delete_peer(self, peer: str) -> "BfdBatchBuilder":
        path = self.m.get_peer_path(peer)
        return self.add_delete(path)

    def set_peer_echo_mode(self, peer: str) -> "BfdBatchBuilder":
        path = self.m.get_peer_echo_mode(peer)
        return self.add_set(path)

    def delete_peer_echo_mode(self, peer: str) -> "BfdBatchBuilder":
        path = self.m.get_peer_echo_mode(peer)
        return self.add_delete(path)

    def set_peer_interval_echo_interval(self, peer: str, value: str) -> "BfdBatchBuilder":
        path = self.m.get_peer_interval_echo_interval(peer, value)
        return self.add_set(path)

    def delete_peer_interval_echo_interval(self, peer: str) -> "BfdBatchBuilder":
        return self._delete_value_leaf(self.m.get_peer_interval_echo_interval(peer, ""))

    def set_peer_interval_multiplier(self, peer: str, value: str) -> "BfdBatchBuilder":
        path = self.m.get_peer_interval_multiplier(peer, value)
        return self.add_set(path)

    def delete_peer_interval_multiplier(self, peer: str) -> "BfdBatchBuilder":
        return self._delete_value_leaf(self.m.get_peer_interval_multiplier(peer, ""))

    def set_peer_interval_receive(self, peer: str, value: str) -> "BfdBatchBuilder":
        path = self.m.get_peer_interval_receive(peer, value)
        return self.add_set(path)

    def delete_peer_interval_receive(self, peer: str) -> "BfdBatchBuilder":
        return self._delete_value_leaf(self.m.get_peer_interval_receive(peer, ""))

    def set_peer_interval_transmit(self, peer: str, value: str) -> "BfdBatchBuilder":
        path = self.m.get_peer_interval_transmit(peer, value)
        return self.add_set(path)

    def delete_peer_interval_transmit(self, peer: str) -> "BfdBatchBuilder":
        return self._delete_value_leaf(self.m.get_peer_interval_transmit(peer, ""))

    def set_peer_minimum_ttl(self, peer: str, value: str) -> "BfdBatchBuilder":
        path = self.m.get_peer_minimum_ttl(peer, value)
        return self.add_set(path)

    def delete_peer_minimum_ttl(self, peer: str) -> "BfdBatchBuilder":
        return self._delete_value_leaf(self.m.get_peer_minimum_ttl(peer, ""))

    def set_peer_multihop(self, peer: str) -> "BfdBatchBuilder":
        path = self.m.get_peer_multihop(peer)
        return self.add_set(path)

    def delete_peer_multihop(self, peer: str) -> "BfdBatchBuilder":
        path = self.m.get_peer_multihop(peer)
        return self.add_delete(path)

    def set_peer_passive(self, peer: str) -> "BfdBatchBuilder":
        path = self.m.get_peer_passive(peer)
        return self.add_set(path)

    def delete_peer_passive(self, peer: str) -> "BfdBatchBuilder":
        path = self.m.get_peer_passive(peer)
        return self.add_delete(path)

    def set_peer_profile(self, peer: str, profile: str) -> "BfdBatchBuilder":
        path = self.m.get_peer_profile(peer, profile)
        return self.add_set(path)

    def delete_peer_profile(self, peer: str) -> "BfdBatchBuilder":
        return self._delete_value_leaf(self.m.get_peer_profile(peer, ""))

    def set_peer_shutdown(self, peer: str) -> "BfdBatchBuilder":
        path = self.m.get_peer_shutdown(peer)
        return self.add_set(path)

    def delete_peer_shutdown(self, peer: str) -> "BfdBatchBuilder":
        path = self.m.get_peer_shutdown(peer)
        return self.add_delete(path)

    def set_peer_source_address(self, peer: str, address: str) -> "BfdBatchBuilder":
        path = self.m.get_peer_source_address(peer, address)
        return self.add_set(path)

    def delete_peer_source_address(self, peer: str) -> "BfdBatchBuilder":
        return self._delete_value_leaf(self.m.get_peer_source_address(peer, ""))

    def set_peer_source_interface(self, peer: str, interface: str) -> "BfdBatchBuilder":
        path = self.m.get_peer_source_interface(peer, interface)
        return self.add_set(path)

    def delete_peer_source_interface(self, peer: str) -> "BfdBatchBuilder":
        return self._delete_value_leaf(self.m.get_peer_source_interface(peer, ""))

    def set_peer_vrf(self, peer: str, vrf: str) -> "BfdBatchBuilder":
        path = self.m.get_peer_vrf(peer, vrf)
        return self.add_set(path)

    def delete_peer_vrf(self, peer: str) -> "BfdBatchBuilder":
        return self._delete_value_leaf(self.m.get_peer_vrf(peer, ""))

    # ========================================================================
    # Profile Operations
    # ========================================================================

    def set_profile(self, profile: str) -> "BfdBatchBuilder":
        path = self.m.get_profile_path(profile)
        return self.add_set(path)

    def delete_profile(self, profile: str) -> "BfdBatchBuilder":
        path = self.m.get_profile_path(profile)
        return self.add_delete(path)

    def set_profile_echo_mode(self, profile: str) -> "BfdBatchBuilder":
        path = self.m.get_profile_echo_mode(profile)
        return self.add_set(path)

    def delete_profile_echo_mode(self, profile: str) -> "BfdBatchBuilder":
        path = self.m.get_profile_echo_mode(profile)
        return self.add_delete(path)

    def set_profile_interval_echo_interval(self, profile: str, value: str) -> "BfdBatchBuilder":
        path = self.m.get_profile_interval_echo_interval(profile, value)
        return self.add_set(path)

    def delete_profile_interval_echo_interval(self, profile: str) -> "BfdBatchBuilder":
        return self._delete_value_leaf(self.m.get_profile_interval_echo_interval(profile, ""))

    def set_profile_interval_multiplier(self, profile: str, value: str) -> "BfdBatchBuilder":
        path = self.m.get_profile_interval_multiplier(profile, value)
        return self.add_set(path)

    def delete_profile_interval_multiplier(self, profile: str) -> "BfdBatchBuilder":
        return self._delete_value_leaf(self.m.get_profile_interval_multiplier(profile, ""))

    def set_profile_interval_receive(self, profile: str, value: str) -> "BfdBatchBuilder":
        path = self.m.get_profile_interval_receive(profile, value)
        return self.add_set(path)

    def delete_profile_interval_receive(self, profile: str) -> "BfdBatchBuilder":
        return self._delete_value_leaf(self.m.get_profile_interval_receive(profile, ""))

    def set_profile_interval_transmit(self, profile: str, value: str) -> "BfdBatchBuilder":
        path = self.m.get_profile_interval_transmit(profile, value)
        return self.add_set(path)

    def delete_profile_interval_transmit(self, profile: str) -> "BfdBatchBuilder":
        return self._delete_value_leaf(self.m.get_profile_interval_transmit(profile, ""))

    def set_profile_minimum_ttl(self, profile: str, value: str) -> "BfdBatchBuilder":
        path = self.m.get_profile_minimum_ttl(profile, value)
        return self.add_set(path)

    def delete_profile_minimum_ttl(self, profile: str) -> "BfdBatchBuilder":
        return self._delete_value_leaf(self.m.get_profile_minimum_ttl(profile, ""))

    def set_profile_passive(self, profile: str) -> "BfdBatchBuilder":
        path = self.m.get_profile_passive(profile)
        return self.add_set(path)

    def delete_profile_passive(self, profile: str) -> "BfdBatchBuilder":
        path = self.m.get_profile_passive(profile)
        return self.add_delete(path)

    def set_profile_shutdown(self, profile: str) -> "BfdBatchBuilder":
        path = self.m.get_profile_shutdown(profile)
        return self.add_set(path)

    def delete_profile_shutdown(self, profile: str) -> "BfdBatchBuilder":
        path = self.m.get_profile_shutdown(profile)
        return self.add_delete(path)

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        return {
            "version": self.version,
            "features": {
                "peers": {
                    "supported": True,
                    "description": "BFD peer configuration",
                },
                "profiles": {
                    "supported": True,
                    "description": "BFD profile templates",
                },
                "echo_mode": {
                    "supported": True,
                    "description": "Echo transmission mode",
                },
                "multihop": {
                    "supported": True,
                    "description": "Multi-hop BFD sessions",
                },
                "vrf": {
                    "supported": True,
                    "description": "VRF-aware BFD peers",
                },
            },
        }
