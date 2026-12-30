"""
OpenVPN Interface Command Mapper

Paths for ``interfaces openvpn <vtunN>``: the leaves both VyOS 1.4 and 1.5
have live here. ``encryption ncp-ciphers`` exists only on 1.4 and is a path
method on ``openvpn_versions.v1_4.OpenvpnMapper_v1_4``; ``encryption
data-ciphers``, ``encryption data-ciphers-fallback``, ``ipv6 address
interface-identifier`` and ``ip-version`` exist only on 1.5 and are path
methods on ``openvpn_versions.v1_5.OpenvpnMapper_v1_5``. Capabilities and the
builder read ``versioned_nodes()`` instead of the version string.
The config walk is ``openvpn_config_parse``.
"""

from typing import Any, Dict, FrozenSet, List, Optional, Tuple

from gql_show import EnumValue

from vyos_builders.value_checks import interface_name

from ..base import BaseFeatureMapper
from .ip_ranges import ADJUST_MSS_RANGE, DAD_TRANSMITS_RANGE

# ``interfaces openvpn`` tag syntax on both labs (node.def validate-value regex).
OPENVPN_NAME_PATTERN = r"vtun[0-9]+"


class OpenvpnInterfaceMapper(BaseFeatureMapper):
    """OpenVPN interface paths shared by VyOS 1.4 and 1.5."""

    interface_type = "openvpn"

    # Every path method under a node only one version has. A node counts as
    # present when all of its methods are on this mapper.
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        "encryption ncp-ciphers": (
            "get_encryption_ncp_cipher",
            "get_encryption_ncp_ciphers_path",
        ),
        "encryption data-ciphers": (
            "get_encryption_data_cipher",
            "get_encryption_data_ciphers_path",
        ),
        "encryption data-ciphers-fallback": (
            "get_encryption_data_ciphers_fallback",
            "get_encryption_data_ciphers_fallback_path",
        ),
        "ipv6 address interface-identifier": (
            "get_ipv6_address_interface_identifier",
            "get_ipv6_address_interface_identifier_path",
        ),
        "ip-version": (
            "get_ip_version",
            "get_ip_version_path",
        ),
    }

    def versioned_nodes(self) -> FrozenSet[str]:
        """Version-only openvpn nodes this device has."""
        return frozenset(
            node
            for node, methods in self._VERSIONED_NODES.items()
            if all(callable(getattr(self, method, None)) for method in methods)
        )

    def require_node(self, node: str) -> None:
        if node not in self.versioned_nodes():
            raise ValueError(f"openvpn {node} is not supported on this device")

    # ========================================================================
    # Internal helpers
    # ========================================================================

    def _base(self, interface: str) -> List[str]:
        return ["interfaces", self.interface_type, interface_name("interface", interface)]

    # ========================================================================
    # Value lists, ranges, defaults and limits (lab ``allowed:`` / ``node.def``)
    # ========================================================================

    def device_type_values(self) -> List[str]:
        return ["tun", "tap"]

    def mode_values(self) -> List[str]:
        return ["site-to-site", "client", "server"]

    def protocol_values(self) -> List[str]:
        return ["udp", "tcp-passive", "tcp-active"]

    def cipher_values(self) -> List[str]:
        """``encryption cipher`` values both versions take; 1.4 adds ``des``, ``bf128`` and ``bf256``."""
        return ["none", "3des", "aes128", "aes128gcm", "aes192", "aes192gcm", "aes256", "aes256gcm"]

    def ncp_cipher_values(self) -> List[str]:
        """``encryption ncp-ciphers`` exists only on 1.4; the 1.4 subclass holds its list."""
        return []

    def data_cipher_values(self) -> List[str]:
        """``encryption data-ciphers`` exists only on 1.5; the 1.5 subclass holds its list."""
        return []

    def data_cipher_fallback_values(self) -> List[str]:
        """``encryption data-ciphers-fallback`` exists only on 1.5; the 1.5 subclass holds its list."""
        return []

    def ip_version_values(self) -> List[str]:
        """``ip-version`` exists only on 1.5; the 1.5 subclass holds its list."""
        return []

    def hash_values(self) -> List[str]:
        return ["md5", "sha1", "sha256", "sha384", "sha512"]

    def tls_role_values(self) -> List[str]:
        return ["active", "passive"]

    def tls_version_min_values(self) -> List[str]:
        return ["1.0", "1.1", "1.2", "1.3"]

    def server_topology_values(self) -> List[str]:
        """The same three values on both versions (1.4 lists them in the reverse order)."""
        return ["subnet", "point-to-point", "net30"]

    def mfa_totp_challenge_values(self) -> List[str]:
        return ["disable", "enable"]

    def source_validation_values(self) -> List[str]:
        return ["strict", "loose", "disable"]

    def accept_dad_values(self) -> List[str]:
        return ["0", "1", "2"]

    def adjust_mss_keywords(self) -> List[str]:
        return ["clamp-mss-to-pmtu"]

    def default_values(self) -> Dict[str, str]:
        """Lab ``node.def`` defaults both versions share.

        ``server_topology`` differs (``net30`` on 1.4, ``subnet`` on 1.5) and
        ``ip_version`` exists only on 1.5: the subclasses add them.
        """
        return {
            "device_type": "tun",
            "protocol": "udp",
            "keep_alive_interval": "10",
            "keep_alive_failure_count": "60",
            "server_mfa_totp_challenge": "enable",
            "server_mfa_totp_digits": "6",
            "server_mfa_totp_drift": "0",
            "server_mfa_totp_slop": "180",
            "server_mfa_totp_step": "30",
            "server_push_route_metric": "0",
            "ip_arp_cache_timeout": "30",
            "ipv6_accept_dad": "1",
            "ipv6_base_reachable_time": "30",
            "ipv6_dup_addr_detect_transmits": "1",
        }

    def limits(self) -> Dict[str, int]:
        """Longest value the lab validators take, in ASCII characters.

        1.4 limits the password to 128; the 1.5 subclass raises it to 512.
        """
        return {"authentication_username": 128, "authentication_password": 128}

    def ranges(self) -> Dict[str, Dict[str, int]]:
        """Numeric bounds from the lab ``numeric --range`` validators (same on 1.4 and 1.5).

        ``ip_ranges`` bounds the two leaves whose top fails only at apply.
        """
        return {
            "local_port": {"min": 1, "max": 65535},
            "remote_port": {"min": 1, "max": 65535},
            "keep_alive_interval": {"min": 0, "max": 600},
            "keep_alive_failure_count": {"min": 0, "max": 1000},
            "server_max_connections": {"min": 1, "max": 4096},
            "server_mfa_totp_digits": {"min": 1, "max": 65535},
            "server_mfa_totp_drift": {"min": 1, "max": 65535},
            "server_mfa_totp_slop": {"min": 1, "max": 65535},
            "server_mfa_totp_step": {"min": 1, "max": 65535},
            "server_push_route_metric": {"min": 0, "max": 4294967295},
            "adjust_mss": dict(ADJUST_MSS_RANGE),
            "arp_cache_timeout": {"min": 1, "max": 86400},
            "base_reachable_time": {"min": 1, "max": 86400},
            "dup_addr_detect_transmits": dict(DAD_TRANSMITS_RANGE),
        }

    # ========================================================================
    # Config Parsing (for READ operations)
    # ========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .openvpn_config_parse import parse_config as parse_openvpn_config

        return parse_openvpn_config(self, full_config)

    def parse_export_options(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .openvpn_config_parse import parse_export_options

        return parse_export_options(full_config)

    def parse_client_export_source(self, full_config: Dict[str, Any], interface: str) -> Optional[Dict[str, Any]]:
        from .openvpn_config_parse import parse_client_export_source

        return parse_client_export_source(full_config, interface)

    # ========================================================================
    # Op-mode (``generate openvpn client-config``; not a config path)
    # ========================================================================

    def client_config_generate_path(
        self, interface: str, ca: str, certificate: str, key: Optional[str] = None,
    ) -> List[str]:
        path = [
            "openvpn", "client-config", "interface", interface_name("interface", interface),
            "ca", ca, "certificate", certificate,
        ]
        if key:
            path += ["key", key]
        return path

    # ========================================================================
    # Basic Interface
    # ========================================================================

    def get_interface(self, interface: str) -> List[str]:
        return self._base(interface)

    def get_description(self, interface: str, description: str) -> List[str]:
        return self._base(interface) + ["description", description]

    def get_description_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["description"]

    def get_disable(self, interface: str) -> List[str]:
        return self._base(interface) + ["disable"]

    def get_device_type(self, interface: str, device_type: str) -> List[str]:
        return self._base(interface) + ["device-type", device_type]

    def get_device_type_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["device-type"]

    def get_mode(self, interface: str, mode: str) -> List[str]:
        return self._base(interface) + ["mode", mode]

    def get_mode_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mode"]

    def get_protocol(self, interface: str, protocol: str) -> List[str]:
        return self._base(interface) + ["protocol", protocol]

    def get_protocol_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["protocol"]

    def get_vrf(self, interface: str, vrf: str) -> List[str]:
        return self._base(interface) + ["vrf", vrf]

    def get_vrf_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["vrf"]

    def get_persistent_tunnel(self, interface: str) -> List[str]:
        return self._base(interface) + ["persistent-tunnel"]

    def get_use_lzo_compression(self, interface: str) -> List[str]:
        return self._base(interface) + ["use-lzo-compression"]

    def get_redirect(self, interface: str, destination: str) -> List[str]:
        return self._base(interface) + ["redirect", interface_name("redirect", destination)]

    def get_redirect_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["redirect"]

    def get_replace_default_route(self, interface: str) -> List[str]:
        return self._base(interface) + ["replace-default-route"]

    def get_replace_default_route_local(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["replace-default-route", "local", value]

    def get_replace_default_route_local_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["replace-default-route", "local"]

    def get_offload_dco(self, interface: str) -> List[str]:
        return self._base(interface) + ["offload", "dco"]

    def get_offload_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["offload"]

    def get_openvpn_option(self, interface: str, option: str) -> List[str]:
        return self._base(interface) + ["openvpn-option", option]

    def get_openvpn_option_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["openvpn-option"]

    # ========================================================================
    # Authentication
    # ========================================================================

    def get_authentication_username(self, interface: str, username: str) -> List[str]:
        return self._base(interface) + ["authentication", "username", username]

    def get_authentication_username_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["authentication", "username"]

    def get_authentication_password(self, interface: str, password: str) -> List[str]:
        return self._base(interface) + ["authentication", "password", password]

    def get_authentication_password_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["authentication", "password"]

    def get_authentication_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["authentication"]

    # ========================================================================
    # Local / Remote Addressing
    # ========================================================================

    def get_local_address(self, interface: str, address: str) -> List[str]:
        return self._base(interface) + ["local-address", address]

    def get_local_address_subnet_mask(self, interface: str, address: str, mask: str) -> List[str]:
        return self._base(interface) + ["local-address", address, "subnet-mask", mask]

    def get_local_address_subnet_mask_path(self, interface: str, address: str) -> List[str]:
        return self._base(interface) + ["local-address", address, "subnet-mask"]

    def get_local_host(self, interface: str, host: str) -> List[str]:
        return self._base(interface) + ["local-host", host]

    def get_local_host_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["local-host"]

    def get_local_port(self, interface: str, port: str) -> List[str]:
        return self._base(interface) + ["local-port", port]

    def get_local_port_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["local-port"]

    def get_remote_address(self, interface: str, address: str) -> List[str]:
        return self._base(interface) + ["remote-address", address]

    def get_remote_address_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["remote-address"]

    def get_remote_host(self, interface: str, host: str) -> List[str]:
        return self._base(interface) + ["remote-host", host]

    def get_remote_host_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["remote-host"]

    def get_remote_port(self, interface: str, port: str) -> List[str]:
        return self._base(interface) + ["remote-port", port]

    def get_remote_port_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["remote-port"]

    # ========================================================================
    # Keep-alive
    # ========================================================================

    def get_keep_alive_failure_count(self, interface: str, count: str) -> List[str]:
        return self._base(interface) + ["keep-alive", "failure-count", count]

    def get_keep_alive_failure_count_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["keep-alive", "failure-count"]

    def get_keep_alive_interval(self, interface: str, interval: str) -> List[str]:
        return self._base(interface) + ["keep-alive", "interval", interval]

    def get_keep_alive_interval_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["keep-alive", "interval"]

    def get_keep_alive_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["keep-alive"]

    # ========================================================================
    # Encryption (``ncp-ciphers`` is on the 1.4 subclass, ``data-ciphers`` and
    # ``data-ciphers-fallback`` on the 1.5 subclass)
    # ========================================================================

    def get_encryption_cipher(self, interface: str, cipher: str) -> List[str]:
        return self._base(interface) + ["encryption", "cipher", cipher]

    def get_encryption_cipher_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["encryption", "cipher"]

    def get_encryption_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["encryption"]

    def get_hash(self, interface: str, hash_algo: str) -> List[str]:
        return self._base(interface) + ["hash", hash_algo]

    def get_hash_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["hash"]

    # ========================================================================
    # TLS
    # ========================================================================

    def get_tls_auth_key(self, interface: str, key: str) -> List[str]:
        return self._base(interface) + ["tls", "auth-key", key]

    def get_tls_auth_key_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["tls", "auth-key"]

    def get_tls_ca_certificate(self, interface: str, cert: str) -> List[str]:
        return self._base(interface) + ["tls", "ca-certificate", cert]

    def get_tls_ca_certificate_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["tls", "ca-certificate"]

    def get_tls_certificate(self, interface: str, cert: str) -> List[str]:
        return self._base(interface) + ["tls", "certificate", cert]

    def get_tls_certificate_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["tls", "certificate"]

    def get_tls_crypt_key(self, interface: str, key: str) -> List[str]:
        return self._base(interface) + ["tls", "crypt-key", key]

    def get_tls_crypt_key_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["tls", "crypt-key"]

    def get_tls_dh_params(self, interface: str, dh: str) -> List[str]:
        return self._base(interface) + ["tls", "dh-params", dh]

    def get_tls_dh_params_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["tls", "dh-params"]

    def get_tls_peer_fingerprint(self, interface: str, fingerprint: str) -> List[str]:
        return self._base(interface) + ["tls", "peer-fingerprint", fingerprint]

    def get_tls_peer_fingerprint_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["tls", "peer-fingerprint"]

    def get_tls_role(self, interface: str, role: str) -> List[str]:
        return self._base(interface) + ["tls", "role", role]

    def get_tls_role_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["tls", "role"]

    def get_tls_version_min(self, interface: str, version: str) -> List[str]:
        return self._base(interface) + ["tls", "tls-version-min", version]

    def get_tls_version_min_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["tls", "tls-version-min"]

    def get_tls_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["tls"]

    def get_shared_secret_key(self, interface: str, key: str) -> List[str]:
        return self._base(interface) + ["shared-secret-key", key]

    def get_shared_secret_key_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["shared-secret-key"]

    # ========================================================================
    # Server
    # ========================================================================

    def get_server_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server"]

    def get_server_subnet(self, interface: str, subnet: str) -> List[str]:
        return self._base(interface) + ["server", "subnet", subnet]

    def get_server_subnet_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "subnet"]

    def get_server_topology(self, interface: str, topology: str) -> List[str]:
        return self._base(interface) + ["server", "topology", topology]

    def get_server_topology_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "topology"]

    def get_server_domain_name(self, interface: str, domain: str) -> List[str]:
        return self._base(interface) + ["server", "domain-name", domain]

    def get_server_domain_name_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "domain-name"]

    def get_server_max_connections(self, interface: str, count: str) -> List[str]:
        return self._base(interface) + ["server", "max-connections", count]

    def get_server_max_connections_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "max-connections"]

    def get_server_name_server(self, interface: str, ns: str) -> List[str]:
        return self._base(interface) + ["server", "name-server", ns]

    def get_server_name_server_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "name-server"]

    def get_server_reject_unconfigured_clients(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "reject-unconfigured-clients"]

    def get_server_push_route(self, interface: str, route: str) -> List[str]:
        return self._base(interface) + ["server", "push-route", route]

    def get_server_push_route_metric(self, interface: str, route: str, metric: str) -> List[str]:
        return self._base(interface) + ["server", "push-route", route, "metric", metric]

    def get_server_push_route_metric_path(self, interface: str, route: str) -> List[str]:
        return self._base(interface) + ["server", "push-route", route, "metric"]

    # --- Server Bridge ---
    def get_server_bridge_gateway(self, interface: str, gateway: str) -> List[str]:
        return self._base(interface) + ["server", "bridge", "gateway", gateway]

    def get_server_bridge_gateway_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "bridge", "gateway"]

    def get_server_bridge_start(self, interface: str, start: str) -> List[str]:
        return self._base(interface) + ["server", "bridge", "start", start]

    def get_server_bridge_start_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "bridge", "start"]

    def get_server_bridge_stop(self, interface: str, stop: str) -> List[str]:
        return self._base(interface) + ["server", "bridge", "stop", stop]

    def get_server_bridge_stop_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "bridge", "stop"]

    def get_server_bridge_subnet_mask(self, interface: str, mask: str) -> List[str]:
        return self._base(interface) + ["server", "bridge", "subnet-mask", mask]

    def get_server_bridge_subnet_mask_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "bridge", "subnet-mask"]

    def get_server_bridge_disable(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "bridge", "disable"]

    def get_server_bridge_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "bridge"]

    # --- Server Client-IP-Pool ---
    def get_server_client_ip_pool_start(self, interface: str, ip: str) -> List[str]:
        return self._base(interface) + ["server", "client-ip-pool", "start", ip]

    def get_server_client_ip_pool_start_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "client-ip-pool", "start"]

    def get_server_client_ip_pool_stop(self, interface: str, ip: str) -> List[str]:
        return self._base(interface) + ["server", "client-ip-pool", "stop", ip]

    def get_server_client_ip_pool_stop_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "client-ip-pool", "stop"]

    def get_server_client_ip_pool_subnet_mask(self, interface: str, mask: str) -> List[str]:
        return self._base(interface) + ["server", "client-ip-pool", "subnet-mask", mask]

    def get_server_client_ip_pool_subnet_mask_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "client-ip-pool", "subnet-mask"]

    def get_server_client_ip_pool_disable(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "client-ip-pool", "disable"]

    def get_server_client_ip_pool_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "client-ip-pool"]

    # --- Server Client-IPv6-Pool ---
    def get_server_client_ipv6_pool_base(self, interface: str, prefix: str) -> List[str]:
        return self._base(interface) + ["server", "client-ipv6-pool", "base", prefix]

    def get_server_client_ipv6_pool_base_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "client-ipv6-pool", "base"]

    def get_server_client_ipv6_pool_disable(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "client-ipv6-pool", "disable"]

    def get_server_client_ipv6_pool_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "client-ipv6-pool"]

    # --- Server Client (per-client config) ---
    def get_server_client(self, interface: str, client: str) -> List[str]:
        return self._base(interface) + ["server", "client", client]

    def get_server_client_disable(self, interface: str, client: str) -> List[str]:
        return self._base(interface) + ["server", "client", client, "disable"]

    def get_server_client_ip(self, interface: str, client: str, ip: str) -> List[str]:
        return self._base(interface) + ["server", "client", client, "ip", ip]

    def get_server_client_ip_path(self, interface: str, client: str) -> List[str]:
        return self._base(interface) + ["server", "client", client, "ip"]

    def get_server_client_push_route(self, interface: str, client: str, route: str) -> List[str]:
        return self._base(interface) + ["server", "client", client, "push-route", route]

    def get_server_client_push_route_path(self, interface: str, client: str) -> List[str]:
        return self._base(interface) + ["server", "client", client, "push-route"]

    def get_server_client_subnet(self, interface: str, client: str, subnet: str) -> List[str]:
        return self._base(interface) + ["server", "client", client, "subnet", subnet]

    def get_server_client_subnet_path(self, interface: str, client: str) -> List[str]:
        return self._base(interface) + ["server", "client", client, "subnet"]

    # --- Server MFA (TOTP) ---
    def get_server_mfa_totp_challenge(self, interface: str, challenge: str) -> List[str]:
        return self._base(interface) + ["server", "mfa", "totp", "challenge", challenge]

    def get_server_mfa_totp_challenge_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "mfa", "totp", "challenge"]

    def get_server_mfa_totp_digits(self, interface: str, digits: str) -> List[str]:
        return self._base(interface) + ["server", "mfa", "totp", "digits", digits]

    def get_server_mfa_totp_digits_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "mfa", "totp", "digits"]

    def get_server_mfa_totp_drift(self, interface: str, drift: str) -> List[str]:
        return self._base(interface) + ["server", "mfa", "totp", "drift", drift]

    def get_server_mfa_totp_drift_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "mfa", "totp", "drift"]

    def get_server_mfa_totp_slop(self, interface: str, slop: str) -> List[str]:
        return self._base(interface) + ["server", "mfa", "totp", "slop", slop]

    def get_server_mfa_totp_slop_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "mfa", "totp", "slop"]

    def get_server_mfa_totp_step(self, interface: str, step: str) -> List[str]:
        return self._base(interface) + ["server", "mfa", "totp", "step", step]

    def get_server_mfa_totp_step_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "mfa", "totp", "step"]

    def get_server_mfa_totp(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "mfa", "totp"]

    def get_server_mfa_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server", "mfa"]

    # ========================================================================
    # IP settings
    # ========================================================================

    def get_ip_adjust_mss(self, interface: str, mss: str) -> List[str]:
        return self._base(interface) + ["ip", "adjust-mss", mss]

    def get_ip_adjust_mss_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "adjust-mss"]

    def get_ip_arp_cache_timeout(self, interface: str, timeout: str) -> List[str]:
        return self._base(interface) + ["ip", "arp-cache-timeout", timeout]

    def get_ip_arp_cache_timeout_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "arp-cache-timeout"]

    def get_ip_disable_arp_filter(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "disable-arp-filter"]

    def get_ip_disable_forwarding(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "disable-forwarding"]

    def get_ip_enable_arp_accept(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "enable-arp-accept"]

    def get_ip_enable_arp_announce(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "enable-arp-announce"]

    def get_ip_enable_arp_ignore(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "enable-arp-ignore"]

    def get_ip_enable_directed_broadcast(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "enable-directed-broadcast"]

    def get_ip_enable_proxy_arp(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "enable-proxy-arp"]

    def get_ip_proxy_arp_pvlan(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "proxy-arp-pvlan"]

    def get_ip_source_validation(self, interface: str, mode: str) -> List[str]:
        return self._base(interface) + ["ip", "source-validation", mode]

    def get_ip_source_validation_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip", "source-validation"]

    def get_ip_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip"]

    # ========================================================================
    # IPv6 settings
    # ========================================================================

    def get_ipv6_accept_dad(self, interface: str, count: str) -> List[str]:
        return self._base(interface) + ["ipv6", "accept-dad", count]

    def get_ipv6_accept_dad_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "accept-dad"]

    def get_ipv6_address_autoconf(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "autoconf"]

    def get_ipv6_address_eui64(self, interface: str, prefix: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "eui64", prefix]

    def get_ipv6_address_eui64_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "eui64"]

    def get_ipv6_address_no_default_link_local(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "no-default-link-local"]

    def get_ipv6_address_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address"]

    def get_ipv6_adjust_mss(self, interface: str, mss: str) -> List[str]:
        return self._base(interface) + ["ipv6", "adjust-mss", mss]

    def get_ipv6_adjust_mss_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "adjust-mss"]

    def get_ipv6_base_reachable_time(self, interface: str, time: str) -> List[str]:
        return self._base(interface) + ["ipv6", "base-reachable-time", time]

    def get_ipv6_base_reachable_time_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "base-reachable-time"]

    def get_ipv6_disable_forwarding(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "disable-forwarding"]

    def get_ipv6_dup_addr_detect_transmits(self, interface: str, count: str) -> List[str]:
        return self._base(interface) + ["ipv6", "dup-addr-detect-transmits", count]

    def get_ipv6_dup_addr_detect_transmits_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "dup-addr-detect-transmits"]

    def get_ipv6_source_validation(self, interface: str, mode: str) -> List[str]:
        return self._base(interface) + ["ipv6", "source-validation", mode]

    def get_ipv6_source_validation_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "source-validation"]

    def get_ipv6_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6"]

    # ========================================================================
    # Mirror
    # ========================================================================

    def get_mirror_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mirror"]

    def get_mirror_ingress(self, interface: str, destination: str) -> List[str]:
        return self._base(interface) + ["mirror", "ingress", interface_name("mirror ingress", destination)]

    def get_mirror_ingress_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mirror", "ingress"]

    def get_mirror_egress(self, interface: str, destination: str) -> List[str]:
        return self._base(interface) + ["mirror", "egress", interface_name("mirror egress", destination)]

    def get_mirror_egress_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mirror", "egress"]

    # ========================================================================
    # Op mode (dashboard status; the typed GraphQL op matches on both labs)
    # ========================================================================

    def get_status_op(self, mode: str) -> Tuple[str, Dict[str, Any]]:
        """``show openvpn <mode>``."""
        return "ShowOpenvpn", {"mode": EnumValue(mode)}
