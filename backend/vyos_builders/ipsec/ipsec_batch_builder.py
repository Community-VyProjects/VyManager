"""
IPSec VPN Batch Builder

Provides all batch operations for IPSec VPN configuration.
Handles version-specific differences through the mapper layer.
"""

from typing import Dict, Any, cast
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.ipsec.ipsec import IPSecMapper
from vyos_builders.base import BatchBuilder

class IPSecBatchBuilder(BatchBuilder):
    """Complete batch builder for IPSec VPN operations."""

    def __init__(self, version: str):
        super().__init__(version)
        self.mapper_key = "ipsec"
        self.mappers = {self.mapper_key: cast(IPSecMapper, CommandMapperRegistry.get_mapper(self.mapper_key, version))}

    # ========================================================================
    # Core Batch Operations
    # ========================================================================

    def clear(self) -> None:
        self._operations = []

    def operation_count(self) -> int:
        return len(self._operations)

    def _delete_value_node(self, path: list) -> "IPSecBatchBuilder":
        return self.add_delete(path[:-1])

    def _versioned_path(self, node: str, method: str, *args: str) -> list:
        mapper = self.mappers[self.mapper_key]
        mapper.require_node(node)
        return getattr(mapper, method)(*args)

    # ========================================================================
    # Global Settings
    # ========================================================================

    def set_disable_uniqreqids(self) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_disable_uniqreqids_path())

    def delete_disable_uniqreqids(self) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_disable_uniqreqids_path())

    def set_interface(self, interface: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_interface_path(interface))

    def delete_interface(self, interface: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_interface_path(interface))

    # ========================================================================
    # Logging
    # ========================================================================

    def set_log_level(self, level: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_log_level_path(level))

    def delete_log_level(self) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_log_level_path(""))

    def set_log_subsystem(self, subsystem: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_log_subsystem_path(subsystem))

    def delete_log_subsystem(self, subsystem: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_log_subsystem_path(subsystem))

    # ========================================================================
    # Options
    # ========================================================================

    def set_options_disable_route_autoinstall(self) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_options_disable_route_autoinstall_path())

    def delete_options_disable_route_autoinstall(self) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_options_disable_route_autoinstall_path())

    def set_options_flexvpn(self) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_options_flexvpn_path())

    def delete_options_flexvpn(self) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_options_flexvpn_path())

    def set_options_virtual_ip(self) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_options_virtual_ip_path())

    def delete_options_virtual_ip(self) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_options_virtual_ip_path())

    def set_options_interface(self, interface: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_options_interface_path(interface))

    def delete_options_interface(self) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_options_interface_path(""))

    # Options - Retransmission (1.5 only)
    def set_options_retransmission_attempts(self, attempts: str) -> "IPSecBatchBuilder":
        return self.add_set(self._versioned_path("retransmission", "get_options_retransmission_attempts_path", attempts))

    def delete_options_retransmission_attempts(self) -> "IPSecBatchBuilder":
        return self._delete_value_node(self._versioned_path("retransmission", "get_options_retransmission_attempts_path", ""))

    def set_options_retransmission_base(self, base: str) -> "IPSecBatchBuilder":
        return self.add_set(self._versioned_path("retransmission", "get_options_retransmission_base_path", base))

    def delete_options_retransmission_base(self) -> "IPSecBatchBuilder":
        return self._delete_value_node(self._versioned_path("retransmission", "get_options_retransmission_base_path", ""))

    def set_options_retransmission_timeout(self, timeout: str) -> "IPSecBatchBuilder":
        return self.add_set(self._versioned_path("retransmission", "get_options_retransmission_timeout_path", timeout))

    def delete_options_retransmission_timeout(self) -> "IPSecBatchBuilder":
        return self._delete_value_node(self._versioned_path("retransmission", "get_options_retransmission_timeout_path", ""))

    # ========================================================================
    # Authentication - PSK
    # ========================================================================

    def create_auth_psk(self, name: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_auth_psk_path(name))

    def delete_auth_psk(self, name: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_auth_psk_path(name))

    def set_auth_psk_id(self, name: str, identity: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_auth_psk_id_path(name, identity))

    def delete_auth_psk_id(self, name: str, identity: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_auth_psk_id_path(name, identity))

    def set_auth_psk_secret(self, name: str, secret: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_auth_psk_secret_path(name, secret))

    def set_auth_psk_secret_type(self, name: str, secret_type: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_auth_psk_secret_type_path(name, secret_type))

    def set_auth_psk_dhcp_interface(self, name: str, interface: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_auth_psk_dhcp_interface_path(name, interface))

    def delete_auth_psk_secret_type(self, name: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_auth_psk_secret_type_path(name, ""))

    def delete_auth_psk_dhcp_interface(self, name: str, interface: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_auth_psk_dhcp_interface_path(name, interface))

    # ========================================================================
    # Authentication - PPK (1.5 only)
    # ========================================================================

    def create_auth_ppk(self, name: str) -> "IPSecBatchBuilder":
        return self.add_set(self._versioned_path("ppk", "get_auth_ppk_path", name))

    def delete_auth_ppk(self, name: str) -> "IPSecBatchBuilder":
        return self.add_delete(self._versioned_path("ppk", "get_auth_ppk_path", name))

    def set_auth_ppk_id(self, name: str, identity: str) -> "IPSecBatchBuilder":
        return self.add_set(self._versioned_path("ppk", "get_auth_ppk_id_path", name, identity))

    def delete_auth_ppk_id(self, name: str, identity: str) -> "IPSecBatchBuilder":
        return self.add_delete(self._versioned_path("ppk", "get_auth_ppk_id_path", name, identity))

    def set_auth_ppk_secret(self, name: str, secret: str) -> "IPSecBatchBuilder":
        return self.add_set(self._versioned_path("ppk", "get_auth_ppk_secret_path", name, secret))

    def set_auth_ppk_secret_type(self, name: str, secret_type: str) -> "IPSecBatchBuilder":
        return self.add_set(self._versioned_path("ppk", "get_auth_ppk_secret_type_path", name, secret_type))

    def delete_auth_ppk_secret_type(self, name: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self._versioned_path("ppk", "get_auth_ppk_secret_type_path", name, ""))

    # ========================================================================
    # ESP Group
    # ========================================================================

    def create_esp_group(self, name: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_esp_group_path(name))

    def delete_esp_group(self, name: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_esp_group_path(name))

    def set_esp_group_compression(self, name: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_esp_group_compression_path(name))

    def delete_esp_group_compression(self, name: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_esp_group_compression_path(name))

    def set_esp_group_disable_rekey(self, name: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_esp_group_disable_rekey_path(name))

    def delete_esp_group_disable_rekey(self, name: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_esp_group_disable_rekey_path(name))

    def set_esp_group_life_bytes(self, name: str, value: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_esp_group_life_bytes_path(name, value))

    def delete_esp_group_life_bytes(self, name: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_esp_group_life_bytes_path(name, ""))

    def set_esp_group_life_packets(self, name: str, value: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_esp_group_life_packets_path(name, value))

    def delete_esp_group_life_packets(self, name: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_esp_group_life_packets_path(name, ""))

    def set_esp_group_lifetime(self, name: str, value: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_esp_group_lifetime_path(name, value))

    def delete_esp_group_lifetime(self, name: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_esp_group_lifetime_path(name, ""))

    def set_esp_group_mode(self, name: str, mode: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_esp_group_mode_path(name, mode))

    def delete_esp_group_mode(self, name: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_esp_group_mode_path(name, ""))

    def set_esp_group_pfs(self, name: str, pfs: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_esp_group_pfs_path(name, pfs))

    def delete_esp_group_pfs(self, name: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_esp_group_pfs_path(name, ""))

    def create_esp_group_proposal(self, name: str, proposal: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_esp_group_proposal_path(name, proposal))

    def delete_esp_group_proposal(self, name: str, proposal: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_esp_group_proposal_path(name, proposal))

    def set_esp_group_proposal_encryption(self, name: str, proposal: str, encryption: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_esp_group_proposal_encryption_path(name, proposal, encryption))

    def delete_esp_group_proposal_encryption(self, name: str, proposal: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_esp_group_proposal_encryption_path(name, proposal, ""))

    def set_esp_group_proposal_hash(self, name: str, proposal: str, hash_alg: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_esp_group_proposal_hash_path(name, proposal, hash_alg))

    def delete_esp_group_proposal_hash(self, name: str, proposal: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_esp_group_proposal_hash_path(name, proposal, ""))

    def set_esp_group_proposal_esn(self, name: str, proposal: str, esn: str) -> "IPSecBatchBuilder":
        return self.add_set(self._versioned_path("proposal_esn", "get_esp_group_proposal_esn_path", name, proposal, esn))

    def delete_esp_group_proposal_esn(self, name: str, proposal: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self._versioned_path("proposal_esn", "get_esp_group_proposal_esn_path", name, proposal, ""))

    # ========================================================================
    # IKE Group
    # ========================================================================

    def create_ike_group(self, name: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ike_group_path(name))

    def delete_ike_group(self, name: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_ike_group_path(name))

    def set_ike_group_close_action(self, name: str, action: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ike_group_close_action_path(name, action))

    def delete_ike_group_close_action(self, name: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ike_group_close_action_path(name, ""))

    def set_ike_group_dpd_action(self, name: str, action: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ike_group_dpd_action_path(name, action))

    def delete_ike_group_dpd_action(self, name: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ike_group_dpd_action_path(name, ""))

    def set_ike_group_dpd_interval(self, name: str, interval: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ike_group_dpd_interval_path(name, interval))

    def delete_ike_group_dpd_interval(self, name: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ike_group_dpd_interval_path(name, ""))

    def set_ike_group_dpd_timeout(self, name: str, timeout: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ike_group_dpd_timeout_path(name, timeout))

    def delete_ike_group_dpd_timeout(self, name: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ike_group_dpd_timeout_path(name, ""))

    def set_ike_group_disable_mobike(self, name: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ike_group_disable_mobike_path(name))

    def delete_ike_group_disable_mobike(self, name: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_ike_group_disable_mobike_path(name))

    def set_ike_group_ikev2_reauth(self, name: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ike_group_ikev2_reauth_path(name))

    def delete_ike_group_ikev2_reauth(self, name: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_ike_group_ikev2_reauth_path(name))

    def set_ike_group_key_exchange(self, name: str, key_exchange: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ike_group_key_exchange_path(name, key_exchange))

    def delete_ike_group_key_exchange(self, name: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ike_group_key_exchange_path(name, ""))

    def set_ike_group_lifetime(self, name: str, lifetime: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ike_group_lifetime_path(name, lifetime))

    def delete_ike_group_lifetime(self, name: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ike_group_lifetime_path(name, ""))

    def set_ike_group_mode(self, name: str, mode: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ike_group_mode_path(name, mode))

    def delete_ike_group_mode(self, name: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ike_group_mode_path(name, ""))

    def create_ike_group_proposal(self, name: str, proposal: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ike_group_proposal_path(name, proposal))

    def delete_ike_group_proposal(self, name: str, proposal: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_ike_group_proposal_path(name, proposal))

    def set_ike_group_proposal_dh_group(self, name: str, proposal: str, dh_group: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ike_group_proposal_dh_group_path(name, proposal, dh_group))

    def delete_ike_group_proposal_dh_group(self, name: str, proposal: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ike_group_proposal_dh_group_path(name, proposal, ""))

    def set_ike_group_proposal_encryption(self, name: str, proposal: str, encryption: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ike_group_proposal_encryption_path(name, proposal, encryption))

    def delete_ike_group_proposal_encryption(self, name: str, proposal: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ike_group_proposal_encryption_path(name, proposal, ""))

    def set_ike_group_proposal_hash(self, name: str, proposal: str, hash_alg: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ike_group_proposal_hash_path(name, proposal, hash_alg))

    def delete_ike_group_proposal_hash(self, name: str, proposal: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ike_group_proposal_hash_path(name, proposal, ""))

    def set_ike_group_proposal_prf(self, name: str, proposal: str, prf: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ike_group_proposal_prf_path(name, proposal, prf))

    def delete_ike_group_proposal_prf(self, name: str, proposal: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ike_group_proposal_prf_path(name, proposal, ""))

    def set_ike_group_proposal_esn(self, name: str, proposal: str, esn: str) -> "IPSecBatchBuilder":
        return self.add_set(self._versioned_path("proposal_esn", "get_ike_group_proposal_esn_path", name, proposal, esn))

    def delete_ike_group_proposal_esn(self, name: str, proposal: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self._versioned_path("proposal_esn", "get_ike_group_proposal_esn_path", name, proposal, ""))

    # ========================================================================
    # Site-to-Site Peer
    # ========================================================================

    def create_s2s_peer(self, peer: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_path(peer))

    def delete_s2s_peer(self, peer: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_s2s_peer_path(peer))

    def set_s2s_peer_description(self, peer: str, description: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_description_path(peer, description))

    def delete_s2s_peer_description(self, peer: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_s2s_peer_description_path(peer, ""))

    def set_s2s_peer_disable(self, peer: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_disable_path(peer))

    def delete_s2s_peer_disable(self, peer: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_s2s_peer_disable_path(peer))

    def set_s2s_peer_ike_group(self, peer: str, ike_group: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_ike_group_path(peer, ike_group))

    def set_s2s_peer_default_esp_group(self, peer: str, esp_group: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_default_esp_group_path(peer, esp_group))

    def delete_s2s_peer_default_esp_group(self, peer: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_s2s_peer_default_esp_group_path(peer, ""))

    def set_s2s_peer_local_address(self, peer: str, address: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_local_address_path(peer, address))

    def delete_s2s_peer_local_address(self, peer: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_s2s_peer_local_address_path(peer, ""))

    def set_s2s_peer_remote_address(self, peer: str, address: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_remote_address_path(peer, address))

    def delete_s2s_peer_remote_address(self, peer: str, address: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_s2s_peer_remote_address_path(peer, address))

    def set_s2s_peer_dhcp_interface(self, peer: str, interface: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_dhcp_interface_path(peer, interface))

    def delete_s2s_peer_dhcp_interface(self, peer: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_s2s_peer_dhcp_interface_path(peer, ""))

    def set_s2s_peer_connection_type(self, peer: str, conn_type: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_connection_type_path(peer, conn_type))

    def delete_s2s_peer_connection_type(self, peer: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_s2s_peer_connection_type_path(peer, ""))

    def set_s2s_peer_force_udp_encapsulation(self, peer: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_force_udp_encapsulation_path(peer))

    def delete_s2s_peer_force_udp_encapsulation(self, peer: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_s2s_peer_force_udp_encapsulation_path(peer))

    def set_s2s_peer_ikev2_reauth(self, peer: str, value: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_ikev2_reauth_path(peer, value))

    def delete_s2s_peer_ikev2_reauth(self, peer: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_s2s_peer_ikev2_reauth_path(peer, ""))

    def set_s2s_peer_replay_window(self, peer: str, value: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_replay_window_path(peer, value))

    def delete_s2s_peer_replay_window(self, peer: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_s2s_peer_replay_window_path(peer, ""))

    def set_s2s_peer_virtual_address(self, peer: str, address: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_virtual_address_path(peer, address))

    def delete_s2s_peer_virtual_address(self, peer: str, address: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_s2s_peer_virtual_address_path(peer, address))

    # Site-to-Site Peer Authentication
    def set_s2s_peer_auth_mode(self, peer: str, mode: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_auth_mode_path(peer, mode))

    def set_s2s_peer_auth_local_id(self, peer: str, local_id: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_auth_local_id_path(peer, local_id))

    def delete_s2s_peer_auth_local_id(self, peer: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_s2s_peer_auth_local_id_path(peer, ""))

    def set_s2s_peer_auth_remote_id(self, peer: str, remote_id: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_auth_remote_id_path(peer, remote_id))

    def delete_s2s_peer_auth_remote_id(self, peer: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_s2s_peer_auth_remote_id_path(peer, ""))

    def set_s2s_peer_auth_use_x509_id(self, peer: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_auth_use_x509_id_path(peer))

    def delete_s2s_peer_auth_use_x509_id(self, peer: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_s2s_peer_auth_use_x509_id_path(peer))

    def set_s2s_peer_auth_x509_ca_cert(self, peer: str, ca_cert: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_auth_x509_ca_cert_path(peer, ca_cert))

    def delete_s2s_peer_auth_x509_ca_cert(self, peer: str, ca_cert: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_s2s_peer_auth_x509_ca_cert_path(peer, ca_cert))

    def set_s2s_peer_auth_x509_cert(self, peer: str, cert: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_auth_x509_cert_path(peer, cert))

    def delete_s2s_peer_auth_x509_cert(self, peer: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_s2s_peer_auth_x509_cert_path(peer, ""))

    def set_s2s_peer_auth_x509_passphrase(self, peer: str, passphrase: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_auth_x509_passphrase_path(peer, passphrase))

    def delete_s2s_peer_auth_x509_passphrase(self, peer: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_s2s_peer_auth_x509_passphrase_path(peer, ""))

    def set_s2s_peer_auth_rsa_local_key(self, peer: str, key: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_auth_rsa_local_key_path(peer, key))

    def delete_s2s_peer_auth_rsa_local_key(self, peer: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_s2s_peer_auth_rsa_local_key_path(peer, ""))

    def set_s2s_peer_auth_rsa_remote_key(self, peer: str, key: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_auth_rsa_remote_key_path(peer, key))

    def delete_s2s_peer_auth_rsa_remote_key(self, peer: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_s2s_peer_auth_rsa_remote_key_path(peer, ""))

    def set_s2s_peer_auth_rsa_passphrase(self, peer: str, passphrase: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_auth_rsa_passphrase_path(peer, passphrase))

    def delete_s2s_peer_auth_rsa_passphrase(self, peer: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_s2s_peer_auth_rsa_passphrase_path(peer, ""))

    def set_s2s_peer_childless(self, peer: str, value: str) -> "IPSecBatchBuilder":
        return self.add_set(self._versioned_path("childless", "get_s2s_peer_childless_path", peer, value))

    def delete_s2s_peer_childless(self, peer: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self._versioned_path("childless", "get_s2s_peer_childless_path", peer, ""))

    def set_s2s_peer_unique(self, peer: str, value: str) -> "IPSecBatchBuilder":
        return self.add_set(self._versioned_path("s2s_unique", "get_s2s_peer_unique_path", peer, value))

    def delete_s2s_peer_unique(self, peer: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self._versioned_path("s2s_unique", "get_s2s_peer_unique_path", peer, ""))

    def set_s2s_peer_auth_ppk_id(self, peer: str, ppk_id: str) -> "IPSecBatchBuilder":
        return self.add_set(self._versioned_path("ppk", "get_s2s_peer_auth_ppk_id_path", peer, ppk_id))

    def delete_s2s_peer_auth_ppk_id(self, peer: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self._versioned_path("ppk", "get_s2s_peer_auth_ppk_id_path", peer, ""))

    def set_s2s_peer_auth_ppk_required(self, peer: str) -> "IPSecBatchBuilder":
        return self.add_set(self._versioned_path("ppk", "get_s2s_peer_auth_ppk_required_path", peer))

    def delete_s2s_peer_auth_ppk_required(self, peer: str) -> "IPSecBatchBuilder":
        return self.add_delete(self._versioned_path("ppk", "get_s2s_peer_auth_ppk_required_path", peer))

    # Site-to-Site Tunnel
    def create_s2s_peer_tunnel(self, peer: str, tunnel: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_tunnel_path(peer, tunnel))

    def delete_s2s_peer_tunnel(self, peer: str, tunnel: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_s2s_peer_tunnel_path(peer, tunnel))

    def set_s2s_peer_tunnel_disable(self, peer: str, tunnel: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_tunnel_disable_path(peer, tunnel))

    def delete_s2s_peer_tunnel_disable(self, peer: str, tunnel: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_s2s_peer_tunnel_disable_path(peer, tunnel))

    def set_s2s_peer_tunnel_esp_group(self, peer: str, tunnel: str, esp_group: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_tunnel_esp_group_path(peer, tunnel, esp_group))

    def delete_s2s_peer_tunnel_esp_group(self, peer: str, tunnel: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(
            self.mappers[self.mapper_key].get_s2s_peer_tunnel_esp_group_path(peer, tunnel, "")
        )

    def set_s2s_peer_tunnel_local_prefix(self, peer: str, tunnel: str, prefix: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_tunnel_local_prefix_path(peer, tunnel, prefix))

    def delete_s2s_peer_tunnel_local_prefix(self, peer: str, tunnel: str, prefix: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_s2s_peer_tunnel_local_prefix_path(peer, tunnel, prefix))

    def set_s2s_peer_tunnel_local_port(self, peer: str, tunnel: str, port: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_tunnel_local_port_path(peer, tunnel, port))

    def delete_s2s_peer_tunnel_local_port(self, peer: str, tunnel: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_s2s_peer_tunnel_local_port_path(peer, tunnel, ""))

    def set_s2s_peer_tunnel_remote_prefix(self, peer: str, tunnel: str, prefix: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_tunnel_remote_prefix_path(peer, tunnel, prefix))

    def delete_s2s_peer_tunnel_remote_prefix(self, peer: str, tunnel: str, prefix: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_s2s_peer_tunnel_remote_prefix_path(peer, tunnel, prefix))

    def set_s2s_peer_tunnel_remote_port(self, peer: str, tunnel: str, port: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_tunnel_remote_port_path(peer, tunnel, port))

    def delete_s2s_peer_tunnel_remote_port(self, peer: str, tunnel: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_s2s_peer_tunnel_remote_port_path(peer, tunnel, ""))

    def set_s2s_peer_tunnel_priority(self, peer: str, tunnel: str, priority: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_tunnel_priority_path(peer, tunnel, priority))

    def delete_s2s_peer_tunnel_priority(self, peer: str, tunnel: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_s2s_peer_tunnel_priority_path(peer, tunnel, ""))

    def set_s2s_peer_tunnel_protocol(self, peer: str, tunnel: str, protocol: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_tunnel_protocol_path(peer, tunnel, protocol))

    def delete_s2s_peer_tunnel_protocol(self, peer: str, tunnel: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(
            self.mappers[self.mapper_key].get_s2s_peer_tunnel_protocol_path(peer, tunnel, "")
        )

    # Site-to-Site VTI
    def set_s2s_peer_vti_bind(self, peer: str, interface: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_vti_bind_path(peer, interface))

    def delete_s2s_peer_vti_bind(self, peer: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_s2s_peer_vti_bind_path(peer, ""))

    def set_s2s_peer_vti_esp_group(self, peer: str, esp_group: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_vti_esp_group_path(peer, esp_group))

    def delete_s2s_peer_vti_esp_group(self, peer: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_s2s_peer_vti_esp_group_path(peer, ""))

    def set_s2s_peer_vti_ts_local_prefix(self, peer: str, prefix: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_vti_ts_local_prefix_path(peer, prefix))

    def delete_s2s_peer_vti_ts_local_prefix(self, peer: str, prefix: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_s2s_peer_vti_ts_local_prefix_path(peer, prefix))

    def set_s2s_peer_vti_ts_remote_prefix(self, peer: str, prefix: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_s2s_peer_vti_ts_remote_prefix_path(peer, prefix))

    def delete_s2s_peer_vti_ts_remote_prefix(self, peer: str, prefix: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_s2s_peer_vti_ts_remote_prefix_path(peer, prefix))

    # ========================================================================
    # Remote Access - Connection
    # ========================================================================

    def create_ra_connection(self, conn: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_path(conn))

    def delete_ra_connection(self, conn: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_ra_connection_path(conn))

    def set_ra_connection_description(self, conn: str, description: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_description_path(conn, description))

    def delete_ra_connection_description(self, conn: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ra_connection_description_path(conn, ""))

    def set_ra_connection_esp_group(self, conn: str, esp_group: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_esp_group_path(conn, esp_group))

    def delete_ra_connection_esp_group(self, conn: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ra_connection_esp_group_path(conn, ""))

    def set_ra_connection_ike_group(self, conn: str, ike_group: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_ike_group_path(conn, ike_group))

    def delete_ra_connection_ike_group(self, conn: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ra_connection_ike_group_path(conn, ""))

    def set_ra_connection_local_address(self, conn: str, address: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_local_address_path(conn, address))

    def delete_ra_connection_local_address(self, conn: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ra_connection_local_address_path(conn, ""))

    def set_ra_connection_pool(self, conn: str, pool: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_pool_path(conn, pool))

    def delete_ra_connection_pool(self, conn: str, pool: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_ra_connection_pool_path(conn, pool))

    def set_ra_connection_disable(self, conn: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_disable_path(conn))

    def delete_ra_connection_disable(self, conn: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_ra_connection_disable_path(conn))

    def set_ra_connection_dhcp_interface(self, conn: str, interface: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_dhcp_interface_path(conn, interface))

    def delete_ra_connection_dhcp_interface(self, conn: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ra_connection_dhcp_interface_path(conn, ""))

    def set_ra_connection_replay_window(self, conn: str, value: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_replay_window_path(conn, value))

    def delete_ra_connection_replay_window(self, conn: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ra_connection_replay_window_path(conn, ""))

    def set_ra_connection_timeout(self, conn: str, value: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_timeout_path(conn, value))

    def delete_ra_connection_timeout(self, conn: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ra_connection_timeout_path(conn, ""))

    def set_ra_connection_unique(self, conn: str, value: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_unique_path(conn, value))

    def delete_ra_connection_unique(self, conn: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ra_connection_unique_path(conn, ""))

    def set_ra_connection_local_prefix(self, conn: str, prefix: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_local_prefix_path(conn, prefix))

    def delete_ra_connection_local_prefix(self, conn: str, prefix: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_ra_connection_local_prefix_path(conn, prefix))

    def set_ra_connection_local_port(self, conn: str, port: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_local_port_path(conn, port))

    def delete_ra_connection_local_port(self, conn: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ra_connection_local_port_path(conn, ""))

    # Remote Access Connection Authentication
    def set_ra_connection_auth_server_mode(self, conn: str, mode: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_auth_server_mode_path(conn, mode))

    def delete_ra_connection_auth_server_mode(self, conn: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ra_connection_auth_server_mode_path(conn, ""))

    def set_ra_connection_auth_client_mode(self, conn: str, mode: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_auth_client_mode_path(conn, mode))

    def delete_ra_connection_auth_client_mode(self, conn: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ra_connection_auth_client_mode_path(conn, ""))

    def set_ra_connection_auth_local_id(self, conn: str, local_id: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_auth_local_id_path(conn, local_id))

    def delete_ra_connection_auth_local_id(self, conn: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ra_connection_auth_local_id_path(conn, ""))

    def set_ra_connection_auth_psk(self, conn: str, secret: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_auth_psk_path(conn, secret))

    def delete_ra_connection_auth_psk(self, conn: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ra_connection_auth_psk_path(conn, ""))

    def set_ra_connection_auth_x509_ca_cert(self, conn: str, ca_cert: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_auth_x509_ca_cert_path(conn, ca_cert))

    def delete_ra_connection_auth_x509_ca_cert(self, conn: str, ca_cert: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_ra_connection_auth_x509_ca_cert_path(conn, ca_cert))

    def set_ra_connection_auth_x509_cert(self, conn: str, cert: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_auth_x509_cert_path(conn, cert))

    def delete_ra_connection_auth_x509_cert(self, conn: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ra_connection_auth_x509_cert_path(conn, ""))

    def set_ra_connection_auth_x509_passphrase(self, conn: str, passphrase: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_auth_x509_passphrase_path(conn, passphrase))

    def delete_ra_connection_auth_x509_passphrase(self, conn: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ra_connection_auth_x509_passphrase_path(conn, ""))

    def set_ra_connection_auth_eap_id(self, conn: str, eap_id: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_auth_eap_id_path(conn, eap_id))

    def delete_ra_connection_auth_eap_id(self, conn: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ra_connection_auth_eap_id_path(conn, ""))

    def create_ra_connection_auth_local_user(self, conn: str, username: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_auth_local_user_path(conn, username))

    def delete_ra_connection_auth_local_user(self, conn: str, username: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_ra_connection_auth_local_user_path(conn, username))

    def set_ra_connection_auth_local_user_password(self, conn: str, username: str, password: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_auth_local_user_password_path(conn, username, password))

    def set_ra_connection_auth_local_user_disable(self, conn: str, username: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_connection_auth_local_user_disable_path(conn, username))

    def delete_ra_connection_auth_local_user_disable(self, conn: str, username: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_ra_connection_auth_local_user_disable_path(conn, username))

    # Remote Access Connection - 1.5 only features

    def set_ra_connection_auth_always_send_cert(self, conn: str) -> "IPSecBatchBuilder":
        return self.add_set(self._versioned_path("always_send_cert", "get_ra_connection_auth_always_send_cert_path", conn))

    def delete_ra_connection_auth_always_send_cert(self, conn: str) -> "IPSecBatchBuilder":
        return self.add_delete(self._versioned_path("always_send_cert", "get_ra_connection_auth_always_send_cert_path", conn))

    def set_ra_connection_bind(self, conn: str, interface: str) -> "IPSecBatchBuilder":
        return self.add_set(self._versioned_path("ra_bind", "get_ra_connection_bind_path", conn, interface))

    def delete_ra_connection_bind(self, conn: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self._versioned_path("ra_bind", "get_ra_connection_bind_path", conn, ""))

    def set_ra_connection_childless(self, conn: str, value: str) -> "IPSecBatchBuilder":
        return self.add_set(self._versioned_path("ra_childless", "get_ra_connection_childless_path", conn, value))

    def delete_ra_connection_childless(self, conn: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self._versioned_path("ra_childless", "get_ra_connection_childless_path", conn, ""))

    def set_ra_connection_auth_ppk_id(self, conn: str, ppk_id: str) -> "IPSecBatchBuilder":
        return self.add_set(self._versioned_path("ppk", "get_ra_connection_auth_ppk_id_path", conn, ppk_id))

    def delete_ra_connection_auth_ppk_id(self, conn: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self._versioned_path("ppk", "get_ra_connection_auth_ppk_id_path", conn, ""))

    def set_ra_connection_auth_ppk_required(self, conn: str) -> "IPSecBatchBuilder":
        return self.add_set(self._versioned_path("ppk", "get_ra_connection_auth_ppk_required_path", conn))

    def delete_ra_connection_auth_ppk_required(self, conn: str) -> "IPSecBatchBuilder":
        return self.add_delete(self._versioned_path("ppk", "get_ra_connection_auth_ppk_required_path", conn))

    # ========================================================================
    # Remote Access - Pool
    # ========================================================================

    def create_ra_pool(self, pool: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_pool_path(pool))

    def delete_ra_pool(self, pool: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_ra_pool_path(pool))

    def set_ra_pool_prefix(self, pool: str, prefix: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_pool_prefix_path(pool, prefix))

    def delete_ra_pool_prefix(self, pool: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ra_pool_prefix_path(pool, ""))

    def set_ra_pool_name_server(self, pool: str, server: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_pool_name_server_path(pool, server))

    def delete_ra_pool_name_server(self, pool: str, server: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_ra_pool_name_server_path(pool, server))

    def set_ra_pool_exclude(self, pool: str, exclude: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_pool_exclude_path(pool, exclude))

    def delete_ra_pool_exclude(self, pool: str, exclude: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_ra_pool_exclude_path(pool, exclude))

    # Pool Range (1.5 only)
    def set_ra_pool_range_start(self, pool: str, start: str) -> "IPSecBatchBuilder":
        return self.add_set(self._versioned_path("pool_range", "get_ra_pool_range_start_path", pool, start))

    def set_ra_pool_range_stop(self, pool: str, stop: str) -> "IPSecBatchBuilder":
        return self.add_set(self._versioned_path("pool_range", "get_ra_pool_range_stop_path", pool, stop))

    def delete_ra_pool_range_start(self, pool: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self._versioned_path("pool_range", "get_ra_pool_range_start_path", pool, ""))

    def delete_ra_pool_range_stop(self, pool: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self._versioned_path("pool_range", "get_ra_pool_range_stop_path", pool, ""))

    # ========================================================================
    # Remote Access - DHCP
    # ========================================================================

    def set_ra_dhcp_interface(self, interface: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_dhcp_interface_path(interface))

    def delete_ra_dhcp_interface(self) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ra_dhcp_interface_path(""))

    def set_ra_dhcp_server(self, server: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_dhcp_server_path(server))

    def delete_ra_dhcp_server(self) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ra_dhcp_server_path(""))

    # ========================================================================
    # Remote Access - RADIUS
    # ========================================================================

    def set_ra_radius_nas_identifier(self, identifier: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_radius_nas_identifier_path(identifier))

    def delete_ra_radius_nas_identifier(self) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ra_radius_nas_identifier_path(""))

    def set_ra_radius_timeout(self, timeout: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_radius_timeout_path(timeout))

    def delete_ra_radius_timeout(self) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ra_radius_timeout_path(""))

    def create_ra_radius_server(self, server: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_radius_server_path(server))

    def delete_ra_radius_server(self, server: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_ra_radius_server_path(server))

    def set_ra_radius_server_key(self, server: str, key: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_radius_server_key_path(server, key))

    def set_ra_radius_server_port(self, server: str, port: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_radius_server_port_path(server, port))

    def delete_ra_radius_server_port(self, server: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_ra_radius_server_port_path(server, ""))

    def set_ra_radius_server_disable(self, server: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_radius_server_disable_path(server))

    def delete_ra_radius_server_disable(self, server: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_ra_radius_server_disable_path(server))

    def set_ra_radius_server_disable_accounting(self, server: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_ra_radius_server_disable_accounting_path(server))

    def delete_ra_radius_server_disable_accounting(self, server: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_ra_radius_server_disable_accounting_path(server))

    # ========================================================================
    # Profile
    # ========================================================================

    def create_profile(self, name: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_profile_path(name))

    def delete_profile(self, name: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_profile_path(name))

    def set_profile_disable(self, name: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_profile_disable_path(name))

    def delete_profile_disable(self, name: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_profile_disable_path(name))

    def set_profile_ike_group(self, name: str, ike_group: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_profile_ike_group_path(name, ike_group))

    def delete_profile_ike_group(self, name: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_profile_ike_group_path(name, ""))

    def set_profile_esp_group(self, name: str, esp_group: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_profile_esp_group_path(name, esp_group))

    def delete_profile_esp_group(self, name: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_profile_esp_group_path(name, ""))

    def set_profile_auth_mode(self, name: str, mode: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_profile_auth_mode_path(name, mode))

    def delete_profile_auth_mode(self, name: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_profile_auth_mode_path(name, ""))

    def set_profile_auth_psk(self, name: str, secret: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_profile_auth_psk_path(name, secret))

    def delete_profile_auth_psk(self, name: str) -> "IPSecBatchBuilder":
        return self._delete_value_node(self.mappers[self.mapper_key].get_profile_auth_psk_path(name, ""))

    def set_profile_bind_tunnel(self, name: str, tunnel: str) -> "IPSecBatchBuilder":
        return self.add_set(self.mappers[self.mapper_key].get_profile_bind_tunnel_path(name, tunnel))

    def delete_profile_bind_tunnel(self, name: str, tunnel: str) -> "IPSecBatchBuilder":
        return self.add_delete(self.mappers[self.mapper_key].get_profile_bind_tunnel_path(name, tunnel))

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        mapper = self.mappers[self.mapper_key]
        nodes = mapper.versioned_nodes()
        return {
            "features": {
                "ipsec": {
                    "supported": True,
                    "description": "IPSec VPN tunnel support",
                    "psk_secret_types": mapper.secret_types(),
                    "log_levels": mapper.log_levels(),
                    "log_subsystems": mapper.log_subsystems(),
                    "ppk": "ppk" in nodes,
                },
                "site_to_site": {
                    "supported": True,
                    "description": "Site-to-site IPSec tunnels",
                    "connection_types": mapper.connection_types(),
                    "unique": "s2s_unique" in nodes,
                    "unique_values": mapper.unique_values() if "s2s_unique" in nodes else [],
                    "childless": "childless" in nodes,
                    "childless_values": mapper.childless_values() if "childless" in nodes else [],
                    "ikev2_reauth_values": mapper.ikev2_reauth_values(),
                    "tunnel_protocols": mapper.tunnel_protocols(),
                    "auth_modes": mapper.s2s_auth_modes(),
                    "ppk": "ppk" in nodes,
                },
                "remote_access": {
                    "supported": True,
                    "description": "Remote access IPSec VPN",
                    "server_modes": mapper.ra_server_modes(),
                    "client_modes": mapper.ra_client_modes(),
                    "pool_values": mapper.ra_pool_values(),
                    "unique_values": mapper.unique_values(),
                    "bind": "ra_bind" in nodes,
                    "childless": "ra_childless" in nodes,
                    "childless_values": mapper.childless_values() if "ra_childless" in nodes else [],
                    "ppk": "ppk" in nodes,
                },
                "ike_groups": {
                    "supported": True,
                    "description": "IKE group configuration",
                    "key_exchange": mapper.ike_key_exchange_values(),
                    "mode": mapper.ike_mode_values(),
                    "close_action": mapper.ike_close_action_values(),
                    "dpd_action": mapper.ike_dpd_action_values(),
                    "encryption": mapper.proposal_encryption_values(),
                    "hash": mapper.proposal_hash_values(),
                    "dh_group": mapper.ike_dh_group_values(),
                    "prf": mapper.proposal_prf_values(),
                    "esn": mapper.esn_values() if "proposal_esn" in nodes else [],
                },
                "esp_groups": {
                    "supported": True,
                    "description": "ESP group configuration",
                    "mode": mapper.esp_mode_values(),
                    "pfs": mapper.esp_pfs_values(),
                    "encryption": mapper.proposal_encryption_values(),
                    "hash": mapper.proposal_hash_values(),
                    "esn": mapper.esn_values() if "proposal_esn" in nodes else [],
                },
                "profiles": {
                    "supported": True,
                    "description": "IPSec profiles for DMVPN tunnels",
                    "auth_modes": mapper.profile_auth_modes(),
                },
                "retransmission_options": {
                    "supported": "retransmission" in nodes,
                    "description": "Retransmission tuning",
                },
                "pool_range": {
                    "supported": "pool_range" in nodes,
                    "description": "Pool address range with start/stop",
                },
                "always_send_cert": {
                    "supported": "always_send_cert" in nodes,
                    "description": "Always send certificate",
                },
            },
            "ranges": mapper.ranges(),
        }
