"""
IPSec VPN Command Mapper

Handles command path generation for IPSec VPN configuration.
Version-specific logic is in version-specific files.
"""

from typing import List, Dict, Any, FrozenSet, Optional, Tuple

from vyos_builders.value_checks import interface_name

from ..base import BaseFeatureMapper
from ..ip_protocols import IP_PROTOCOLS

# Numeric bounds from the lab validators.
RANGES: Dict[str, Dict[str, int]] = {
    "ike_lifetime": {"min": 0, "max": 86400},
    "esp_lifetime": {"min": 30, "max": 86400},
    "dpd_interval": {"min": 2, "max": 86400},
    "dpd_timeout": {"min": 2, "max": 86400},
    # Wider than u32.
    "life_bytes": {"min": 1024, "max": 26843545600000},
    "life_packets": {"min": 1000, "max": 26843545600000},
    # ike-group and esp-group proposal tags: the ``val_help``, no validator.
    "proposal": {"min": 1, "max": 65535},
    # site-to-site peer tunnel tags: a u32 in the ``val_help``, no validator.
    "tunnel": {"min": 0, "max": 4294967295},
    # Peer and remote-access connection; 0 turns replay protection off.
    "replay_window": {"min": 0, "max": 2040},
    # Remote-access connection timeout; 0 turns the inactivity check off.
    "ra_timeout": {"min": 0, "max": 86400},
    # Tunnel local and remote port, connection local port, RADIUS server port.
    "port": {"min": 1, "max": 65535},
    "tunnel_priority": {"min": 1, "max": 100},
    "radius_timeout": {"min": 1, "max": 240},
}


class IPSecMapper(BaseFeatureMapper):
    """Base mapper with common IPSec operations."""

    # Version-only node -> every path method under it (on the subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        "retransmission": (
            "get_options_retransmission_attempts_path",
            "get_options_retransmission_base_path",
            "get_options_retransmission_timeout_path",
        ),
        "ppk": (
            "get_auth_ppk_path",
            "get_auth_ppk_id_path",
            "get_auth_ppk_secret_path",
            "get_auth_ppk_secret_type_path",
            "get_s2s_peer_auth_ppk_id_path",
            "get_s2s_peer_auth_ppk_required_path",
            "get_ra_connection_auth_ppk_id_path",
            "get_ra_connection_auth_ppk_required_path",
        ),
        "proposal_esn": (
            "get_esp_group_proposal_esn_path",
            "get_ike_group_proposal_esn_path",
        ),
        "childless": (
            "get_s2s_peer_childless_path",
        ),
        "s2s_unique": (
            "get_s2s_peer_unique_path",
        ),
        "always_send_cert": (
            "get_ra_connection_auth_always_send_cert_path",
        ),
        "ra_bind": (
            "get_ra_connection_bind_node_path",
            "get_ra_connection_bind_path",
        ),
        "ra_childless": (
            "get_ra_connection_childless_path",
        ),
        "pool_range": (
            "get_ra_pool_range_start_path",
            "get_ra_pool_range_stop_path",
        ),
    }

    def versioned_nodes(self) -> FrozenSet[str]:
        """IPsec nodes only some VyOS versions have.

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
            raise ValueError(f"ipsec {node} is not supported on this device")

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    def connection_types(self) -> List[str]:
        return ["initiate", "respond", "none"]

    def secret_types(self) -> List[str]:
        return ["base64", "plaintext"]

    def unique_values(self) -> List[str]:
        return ["never", "keep", "replace"]

    def childless_values(self) -> List[str]:
        return []

    def ikev2_reauth_values(self) -> List[str]:
        return ["yes", "no", "inherit"]

    def tunnel_protocols(self) -> List[str]:
        return list(IP_PROTOCOLS)

    def ike_key_exchange_values(self) -> List[str]:
        return ["ikev1", "ikev2"]

    def ike_mode_values(self) -> List[str]:
        return ["main", "aggressive"]

    def ike_close_action_values(self) -> List[str]:
        return ["none", "trap", "start"]

    def ike_dpd_action_values(self) -> List[str]:
        return ["trap", "clear", "restart"]

    def proposal_encryption_values(self) -> List[str]:
        return [
            "null", "aes128", "aes192", "aes256", "aes128ctr", "aes192ctr", "aes256ctr",
            "aes128ccm64", "aes192ccm64", "aes256ccm64", "aes128ccm96", "aes192ccm96",
            "aes256ccm96", "aes128ccm128", "aes192ccm128", "aes256ccm128", "aes128gcm64",
            "aes192gcm64", "aes256gcm64", "aes128gcm96", "aes192gcm96", "aes256gcm96",
            "aes128gcm128", "aes192gcm128", "aes256gcm128", "aes128gmac", "aes192gmac",
            "aes256gmac", "3des", "blowfish128", "blowfish192", "blowfish256",
            "camellia128", "camellia192", "camellia256", "camellia128ctr", "camellia192ctr",
            "camellia256ctr", "camellia128ccm64", "camellia192ccm64", "camellia256ccm64",
            "camellia128ccm96", "camellia192ccm96", "camellia256ccm96", "camellia128ccm128",
            "camellia192ccm128", "camellia256ccm128", "serpent128", "serpent192", "serpent256",
            "twofish128", "twofish192", "twofish256", "cast128", "chacha20poly1305",
        ]

    def proposal_hash_values(self) -> List[str]:
        return [
            "md5", "md5_128", "sha1", "sha1_160", "sha256", "sha256_96", "sha384", "sha512",
            "aesxcbc", "aescmac", "aes128gmac", "aes192gmac", "aes256gmac",
        ]

    def proposal_prf_values(self) -> List[str]:
        return ["prfmd5", "prfsha1", "prfaesxcbc", "prfaescmac", "prfsha256", "prfsha384", "prfsha512"]

    def ike_dh_group_values(self) -> List[str]:
        return ["1", "2", "5", *[str(n) for n in range(14, 33)]]

    def esp_mode_values(self) -> List[str]:
        return ["tunnel", "transport"]

    def esp_pfs_values(self) -> List[str]:
        return [
            "enable", "dh-group1", "dh-group2", "dh-group5",
            *[f"dh-group{n}" for n in range(14, 33)],
            "disable",
        ]

    def log_levels(self) -> List[str]:
        return ["0", "1", "2"]

    def log_subsystems(self) -> List[str]:
        return [
            "dmn", "mgr", "ike", "chd", "job", "cfg", "knl", "net", "asn", "enc",
            "lib", "esp", "tls", "tnc", "imc", "imv", "pts", "any",
        ]

    def s2s_auth_modes(self) -> List[str]:
        return ["pre-shared-secret", "rsa", "x509"]

    def ra_server_modes(self) -> List[str]:
        return ["pre-shared-secret", "x509"]

    def ra_client_modes(self) -> List[str]:
        return ["x509", "eap-tls", "eap-mschapv2", "eap-radius"]

    def ra_pool_values(self) -> List[str]:
        return ["dhcp", "radius"]

    def profile_auth_modes(self) -> List[str]:
        return ["pre-shared-secret"]

    def esn_values(self) -> List[str]:
        return []

    # ========================================================================
    # Base path
    # ========================================================================

    def get_base_path(self) -> List[str]:
        return ["vpn", "ipsec"]

    # ========================================================================
    # Global settings
    # ========================================================================

    def get_disable_uniqreqids_path(self) -> List[str]:
        return ["vpn", "ipsec", "disable-uniqreqids"]

    def get_interface_path(self, interface: str) -> List[str]:
        return ["vpn", "ipsec", "interface", interface_name("interface", interface)]

    # ========================================================================
    # Logging
    # ========================================================================

    def get_log_level_path(self, level: str) -> List[str]:
        return ["vpn", "ipsec", "log", "level", level]

    def get_log_subsystem_path(self, subsystem: str) -> List[str]:
        return ["vpn", "ipsec", "log", "subsystem", subsystem]

    # ========================================================================
    # Options
    # ========================================================================

    def get_options_disable_route_autoinstall_path(self) -> List[str]:
        return ["vpn", "ipsec", "options", "disable-route-autoinstall"]

    def get_options_flexvpn_path(self) -> List[str]:
        return ["vpn", "ipsec", "options", "flexvpn"]

    def get_options_virtual_ip_path(self) -> List[str]:
        return ["vpn", "ipsec", "options", "virtual-ip"]

    def get_options_interface_node_path(self) -> List[str]:
        return ["vpn", "ipsec", "options", "interface"]

    def get_options_interface_path(self, interface: str) -> List[str]:
        return self.get_options_interface_node_path() + [interface_name("options interface", interface)]

    # ========================================================================
    # Authentication - PSK
    # ========================================================================

    def get_auth_psk_path(self, name: str) -> List[str]:
        return ["vpn", "ipsec", "authentication", "psk", name]

    def get_auth_psk_id_path(self, name: str, identity: str) -> List[str]:
        return ["vpn", "ipsec", "authentication", "psk", name, "id", identity]

    def get_auth_psk_secret_path(self, name: str, secret: str) -> List[str]:
        return ["vpn", "ipsec", "authentication", "psk", name, "secret", secret]

    def get_auth_psk_secret_type_path(self, name: str, secret_type: str) -> List[str]:
        return ["vpn", "ipsec", "authentication", "psk", name, "secret-type", secret_type]

    def get_auth_psk_dhcp_interface_path(self, name: str, interface: str) -> List[str]:
        return ["vpn", "ipsec", "authentication", "psk", name, "dhcp-interface", interface_name("dhcp-interface", interface)]

    # ========================================================================
    # ESP Group
    # ========================================================================

    def get_esp_group_path(self, name: str) -> List[str]:
        return ["vpn", "ipsec", "esp-group", name]

    def get_esp_group_compression_path(self, name: str) -> List[str]:
        return ["vpn", "ipsec", "esp-group", name, "compression"]

    def get_esp_group_disable_rekey_path(self, name: str) -> List[str]:
        return ["vpn", "ipsec", "esp-group", name, "disable-rekey"]

    def get_esp_group_life_bytes_path(self, name: str, value: str) -> List[str]:
        return ["vpn", "ipsec", "esp-group", name, "life-bytes", value]

    def get_esp_group_life_packets_path(self, name: str, value: str) -> List[str]:
        return ["vpn", "ipsec", "esp-group", name, "life-packets", value]

    def get_esp_group_lifetime_path(self, name: str, value: str) -> List[str]:
        return ["vpn", "ipsec", "esp-group", name, "lifetime", value]

    def get_esp_group_mode_path(self, name: str, mode: str) -> List[str]:
        return ["vpn", "ipsec", "esp-group", name, "mode", mode]

    def get_esp_group_pfs_path(self, name: str, pfs: str) -> List[str]:
        return ["vpn", "ipsec", "esp-group", name, "pfs", pfs]

    def get_esp_group_proposal_path(self, name: str, proposal: str) -> List[str]:
        return ["vpn", "ipsec", "esp-group", name, "proposal", proposal]

    def get_esp_group_proposal_encryption_path(self, name: str, proposal: str, encryption: str) -> List[str]:
        return ["vpn", "ipsec", "esp-group", name, "proposal", proposal, "encryption", encryption]

    def get_esp_group_proposal_hash_path(self, name: str, proposal: str, hash_alg: str) -> List[str]:
        return ["vpn", "ipsec", "esp-group", name, "proposal", proposal, "hash", hash_alg]

    # ========================================================================
    # IKE Group
    # ========================================================================

    def get_ike_group_path(self, name: str) -> List[str]:
        return ["vpn", "ipsec", "ike-group", name]

    def get_ike_group_close_action_path(self, name: str, action: str) -> List[str]:
        return ["vpn", "ipsec", "ike-group", name, "close-action", action]

    def get_ike_group_dpd_action_path(self, name: str, action: str) -> List[str]:
        return ["vpn", "ipsec", "ike-group", name, "dead-peer-detection", "action", action]

    def get_ike_group_dpd_interval_path(self, name: str, interval: str) -> List[str]:
        return ["vpn", "ipsec", "ike-group", name, "dead-peer-detection", "interval", interval]

    def get_ike_group_dpd_timeout_path(self, name: str, timeout: str) -> List[str]:
        return ["vpn", "ipsec", "ike-group", name, "dead-peer-detection", "timeout", timeout]

    def get_ike_group_disable_mobike_path(self, name: str) -> List[str]:
        return ["vpn", "ipsec", "ike-group", name, "disable-mobike"]

    def get_ike_group_ikev2_reauth_path(self, name: str) -> List[str]:
        return ["vpn", "ipsec", "ike-group", name, "ikev2-reauth"]

    def get_ike_group_key_exchange_path(self, name: str, key_exchange: str) -> List[str]:
        return ["vpn", "ipsec", "ike-group", name, "key-exchange", key_exchange]

    def get_ike_group_lifetime_path(self, name: str, lifetime: str) -> List[str]:
        return ["vpn", "ipsec", "ike-group", name, "lifetime", lifetime]

    def get_ike_group_mode_path(self, name: str, mode: str) -> List[str]:
        return ["vpn", "ipsec", "ike-group", name, "mode", mode]

    def get_ike_group_proposal_path(self, name: str, proposal: str) -> List[str]:
        return ["vpn", "ipsec", "ike-group", name, "proposal", proposal]

    def get_ike_group_proposal_dh_group_path(self, name: str, proposal: str, dh_group: str) -> List[str]:
        return ["vpn", "ipsec", "ike-group", name, "proposal", proposal, "dh-group", dh_group]

    def get_ike_group_proposal_encryption_path(self, name: str, proposal: str, encryption: str) -> List[str]:
        return ["vpn", "ipsec", "ike-group", name, "proposal", proposal, "encryption", encryption]

    def get_ike_group_proposal_hash_path(self, name: str, proposal: str, hash_alg: str) -> List[str]:
        return ["vpn", "ipsec", "ike-group", name, "proposal", proposal, "hash", hash_alg]

    def get_ike_group_proposal_prf_path(self, name: str, proposal: str, prf: str) -> List[str]:
        return ["vpn", "ipsec", "ike-group", name, "proposal", proposal, "prf", prf]

    # ========================================================================
    # Site-to-Site Peer
    # ========================================================================

    def get_s2s_peer_path(self, peer: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer]

    def get_s2s_peer_description_path(self, peer: str, description: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "description", description]

    def get_s2s_peer_disable_path(self, peer: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "disable"]

    def get_s2s_peer_ike_group_path(self, peer: str, ike_group: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "ike-group", ike_group]

    def get_s2s_peer_default_esp_group_path(self, peer: str, esp_group: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "default-esp-group", esp_group]

    def get_s2s_peer_local_address_path(self, peer: str, address: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "local-address", address]

    def get_s2s_peer_remote_address_path(self, peer: str, address: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "remote-address", address]

    def get_s2s_peer_dhcp_interface_node_path(self, peer: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "dhcp-interface"]

    def get_s2s_peer_dhcp_interface_path(self, peer: str, interface: str) -> List[str]:
        return self.get_s2s_peer_dhcp_interface_node_path(peer) + [interface_name("dhcp-interface", interface)]

    def get_s2s_peer_connection_type_path(self, peer: str, conn_type: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "connection-type", conn_type]

    def get_s2s_peer_force_udp_encapsulation_path(self, peer: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "force-udp-encapsulation"]

    def get_s2s_peer_ikev2_reauth_path(self, peer: str, value: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "ikev2-reauth", value]

    def get_s2s_peer_replay_window_path(self, peer: str, value: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "replay-window", value]

    def get_s2s_peer_virtual_address_path(self, peer: str, address: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "virtual-address", address]

    # Site-to-Site Peer Authentication
    def get_s2s_peer_auth_mode_path(self, peer: str, mode: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "authentication", "mode", mode]

    def get_s2s_peer_auth_local_id_path(self, peer: str, local_id: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "authentication", "local-id", local_id]

    def get_s2s_peer_auth_remote_id_path(self, peer: str, remote_id: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "authentication", "remote-id", remote_id]

    def get_s2s_peer_auth_use_x509_id_path(self, peer: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "authentication", "use-x509-id"]

    def get_s2s_peer_auth_x509_ca_cert_path(self, peer: str, ca_cert: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "authentication", "x509", "ca-certificate", ca_cert]

    def get_s2s_peer_auth_x509_cert_path(self, peer: str, cert: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "authentication", "x509", "certificate", cert]

    def get_s2s_peer_auth_x509_passphrase_path(self, peer: str, passphrase: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "authentication", "x509", "passphrase", passphrase]

    def get_s2s_peer_auth_rsa_local_key_path(self, peer: str, key: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "authentication", "rsa", "local-key", key]

    def get_s2s_peer_auth_rsa_remote_key_path(self, peer: str, key: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "authentication", "rsa", "remote-key", key]

    def get_s2s_peer_auth_rsa_passphrase_path(self, peer: str, passphrase: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "authentication", "rsa", "passphrase", passphrase]

    # Site-to-Site Tunnel
    def get_s2s_peer_tunnel_path(self, peer: str, tunnel: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "tunnel", tunnel]

    def get_s2s_peer_tunnel_disable_path(self, peer: str, tunnel: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "tunnel", tunnel, "disable"]

    def get_s2s_peer_tunnel_esp_group_path(self, peer: str, tunnel: str, esp_group: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "tunnel", tunnel, "esp-group", esp_group]

    def get_s2s_peer_tunnel_local_prefix_path(self, peer: str, tunnel: str, prefix: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "tunnel", tunnel, "local", "prefix", prefix]

    def get_s2s_peer_tunnel_local_port_path(self, peer: str, tunnel: str, port: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "tunnel", tunnel, "local", "port", port]

    def get_s2s_peer_tunnel_remote_prefix_path(self, peer: str, tunnel: str, prefix: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "tunnel", tunnel, "remote", "prefix", prefix]

    def get_s2s_peer_tunnel_remote_port_path(self, peer: str, tunnel: str, port: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "tunnel", tunnel, "remote", "port", port]

    def get_s2s_peer_tunnel_priority_path(self, peer: str, tunnel: str, priority: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "tunnel", tunnel, "priority", priority]

    def get_s2s_peer_tunnel_protocol_path(self, peer: str, tunnel: str, protocol: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "tunnel", tunnel, "protocol", protocol]

    # Site-to-Site VTI
    def get_s2s_peer_vti_bind_node_path(self, peer: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "vti", "bind"]

    def get_s2s_peer_vti_bind_path(self, peer: str, interface: str) -> List[str]:
        return self.get_s2s_peer_vti_bind_node_path(peer) + [interface_name("vti bind", interface)]

    def get_s2s_peer_vti_esp_group_path(self, peer: str, esp_group: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "vti", "esp-group", esp_group]

    def get_s2s_peer_vti_ts_local_prefix_path(self, peer: str, prefix: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "vti", "traffic-selector", "local", "prefix", prefix]

    def get_s2s_peer_vti_ts_remote_prefix_path(self, peer: str, prefix: str) -> List[str]:
        return ["vpn", "ipsec", "site-to-site", "peer", peer, "vti", "traffic-selector", "remote", "prefix", prefix]

    # ========================================================================
    # Remote Access
    # ========================================================================

    def get_ra_connection_path(self, conn: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn]

    def get_ra_connection_description_path(self, conn: str, description: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn, "description", description]

    def get_ra_connection_esp_group_path(self, conn: str, esp_group: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn, "esp-group", esp_group]

    def get_ra_connection_ike_group_path(self, conn: str, ike_group: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn, "ike-group", ike_group]

    def get_ra_connection_local_address_path(self, conn: str, address: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn, "local-address", address]

    def get_ra_connection_pool_path(self, conn: str, pool: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn, "pool", pool]

    def get_ra_connection_disable_path(self, conn: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn, "disable"]

    def get_ra_connection_dhcp_interface_node_path(self, conn: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn, "dhcp-interface"]

    def get_ra_connection_dhcp_interface_path(self, conn: str, interface: str) -> List[str]:
        return self.get_ra_connection_dhcp_interface_node_path(conn) + [interface_name("dhcp-interface", interface)]

    def get_ra_connection_replay_window_path(self, conn: str, value: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn, "replay-window", value]

    def get_ra_connection_timeout_path(self, conn: str, value: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn, "timeout", value]

    def get_ra_connection_unique_path(self, conn: str, value: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn, "unique", value]

    def get_ra_connection_local_prefix_path(self, conn: str, prefix: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn, "local", "prefix", prefix]

    def get_ra_connection_local_port_path(self, conn: str, port: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn, "local", "port", port]

    # Remote Access Connection Authentication
    def get_ra_connection_auth_server_mode_path(self, conn: str, mode: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn, "authentication", "server-mode", mode]

    def get_ra_connection_auth_client_mode_path(self, conn: str, mode: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn, "authentication", "client-mode", mode]

    def get_ra_connection_auth_local_id_path(self, conn: str, local_id: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn, "authentication", "local-id", local_id]

    def get_ra_connection_auth_psk_path(self, conn: str, secret: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn, "authentication", "pre-shared-secret", secret]

    def get_ra_connection_auth_x509_ca_cert_path(self, conn: str, ca_cert: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn, "authentication", "x509", "ca-certificate", ca_cert]

    def get_ra_connection_auth_x509_cert_path(self, conn: str, cert: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn, "authentication", "x509", "certificate", cert]

    def get_ra_connection_auth_eap_id_path(self, conn: str, eap_id: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn, "authentication", "eap-id", eap_id]

    def get_ra_connection_auth_x509_passphrase_path(self, conn: str, passphrase: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn, "authentication", "x509", "passphrase", passphrase]

    # Remote Access Connection Authentication - Local Users
    def get_ra_connection_auth_local_user_path(self, conn: str, username: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn, "authentication", "local-users", "username", username]

    def get_ra_connection_auth_local_user_password_path(self, conn: str, username: str, password: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn, "authentication", "local-users", "username", username, "password", password]

    def get_ra_connection_auth_local_user_disable_path(self, conn: str, username: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "connection", conn, "authentication", "local-users", "username", username, "disable"]

    # ========================================================================
    # Remote Access - Pool
    # ========================================================================

    def get_ra_pool_path(self, pool: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "pool", pool]

    def get_ra_pool_prefix_path(self, pool: str, prefix: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "pool", pool, "prefix", prefix]

    def get_ra_pool_name_server_path(self, pool: str, server: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "pool", pool, "name-server", server]

    def get_ra_pool_exclude_path(self, pool: str, exclude: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "pool", pool, "exclude", exclude]

    # ========================================================================
    # Remote Access - DHCP
    # ========================================================================

    def get_ra_dhcp_interface_node_path(self) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "dhcp", "interface"]

    def get_ra_dhcp_interface_path(self, interface: str) -> List[str]:
        return self.get_ra_dhcp_interface_node_path() + [interface_name("dhcp interface", interface)]

    def get_ra_dhcp_server_path(self, server: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "dhcp", "server", server]

    # ========================================================================
    # Remote Access - RADIUS
    # ========================================================================

    def get_ra_radius_nas_identifier_path(self, identifier: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "radius", "nas-identifier", identifier]

    def get_ra_radius_timeout_path(self, timeout: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "radius", "timeout", timeout]

    def get_ra_radius_server_path(self, server: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "radius", "server", server]

    def get_ra_radius_server_key_path(self, server: str, key: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "radius", "server", server, "key", key]

    def get_ra_radius_server_port_path(self, server: str, port: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "radius", "server", server, "port", port]

    def get_ra_radius_server_disable_path(self, server: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "radius", "server", server, "disable"]

    def get_ra_radius_server_disable_accounting_path(self, server: str) -> List[str]:
        return ["vpn", "ipsec", "remote-access", "radius", "server", server, "disable-accounting"]

    # ========================================================================
    # Profile
    # ========================================================================

    def get_profile_path(self, name: str) -> List[str]:
        return ["vpn", "ipsec", "profile", name]

    def get_profile_disable_path(self, name: str) -> List[str]:
        return ["vpn", "ipsec", "profile", name, "disable"]

    def get_profile_ike_group_path(self, name: str, ike_group: str) -> List[str]:
        return ["vpn", "ipsec", "profile", name, "ike-group", ike_group]

    def get_profile_esp_group_path(self, name: str, esp_group: str) -> List[str]:
        return ["vpn", "ipsec", "profile", name, "esp-group", esp_group]

    def get_profile_auth_mode_path(self, name: str, mode: str) -> List[str]:
        return ["vpn", "ipsec", "profile", name, "authentication", "mode", mode]

    def get_profile_auth_psk_path(self, name: str, secret: str) -> List[str]:
        return ["vpn", "ipsec", "profile", name, "authentication", "pre-shared-secret", secret]

    def get_profile_bind_tunnel_path(self, name: str, tunnel: str) -> List[str]:
        return ["vpn", "ipsec", "profile", name, "bind", "tunnel", interface_name("bind tunnel", tunnel)]

    # ========================================================================
    # Op mode (live status and resets; the typed GraphQL ops match on both labs)
    # ========================================================================

    def get_connections_summary_op(self) -> str:
        """The site-to-site connections with their child SA state."""
        return "ShowConnectionsSummaryIpsec"

    def get_reset_peer_op(self, peer: str, tunnel: Optional[str]) -> Tuple[str, Dict[str, Any]]:
        """Bounce one site-to-site peer, or one tunnel of it."""
        return "ResetPeerIpsec", {"peer": peer} if tunnel is None else {"peer": peer, "tunnel": tunnel}

    def get_reset_all_peers_op(self) -> Tuple[str, Dict[str, Any]]:
        """Bounce every site-to-site peer."""
        return "ResetAllPeersIpsec", {}

    def get_reset_remote_access_op(self, username: Optional[str]) -> Tuple[str, Dict[str, Any]]:
        """Reset the remote-access sessions, or those of one user."""
        return "ResetRaIpsec", {} if username is None else {"username": username}

    # ========================================================================
    # Config Parsing
    # ========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        """The whole ``vpn ipsec`` tree as the config response, secrets masked."""
        from .config_parse import parse_config

        return parse_config(self, full_config)
