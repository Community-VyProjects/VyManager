"""
OpenVPN Interface Batch Builder

One op per lab leaf of ``interfaces openvpn <vtunN>``, plus the section
deletes the screen uses when it empties a container (deleting the last leaf
leaves the bare node behind) and the bare-node sets that switch a section on
with no leaf (``replace-default-route``, ``server mfa totp``).

Every ``multi:`` leaf has a per-value delete (singular name) and a node delete
(plural name). Ops for leaves only one version has (``encryption ncp-ciphers``
on 1.4; ``encryption data-ciphers`` / ``data-ciphers-fallback``, ``ipv6 address
interface-identifier`` and ``ip-version`` on 1.5) go through
``_versioned_path``, which raises ``ValueError`` when the device lacks the node
(the batch router turns that into a 400).

The batch route packs the parameters after ``interface`` colon-separated and
only the last one keeps its colons, so an op with two values takes the one that
can hold an IPv6 address or prefix last (``metric:route``, ``mask:address``,
``client:ip``).
"""

from typing import Any, Dict, List, cast

from vyos_builders.base import BatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.openvpn import OpenvpnInterfaceMapper


class OpenvpnInterfaceBuilderMixin(BatchBuilder):
    """Complete batch builder for OpenVPN interface operations."""

    _INTERNAL_BUILDER_METHODS = frozenset({
        "add_set", "add_delete", "add_multiple_sets", "clear",
        "get_operations", "operation_count", "is_empty", "get_capabilities",
    })

    def __init__(self, version: str):
        super().__init__(version)
        self.interface_mapper_key = "interface_openvpn"
        self.mappers = {self.interface_mapper_key: CommandMapperRegistry.get_mapper(self.interface_mapper_key, version)}

    # ========================================================================
    # Core Batch Operations
    # ========================================================================

    def add_multiple_sets(self, paths: List[List[str]]) -> "OpenvpnInterfaceBuilderMixin":
        for path in paths:
            self.add_set(path)
        return self

    def clear(self) -> None:
        self._operations = []

    def operation_count(self) -> int:
        return len(self._operations)

    def _mapper(self) -> OpenvpnInterfaceMapper:
        return cast(OpenvpnInterfaceMapper, self.mappers[self.interface_mapper_key])

    def _versioned_path(self, node: str, method: str, *args: str) -> List[str]:
        """Path of a leaf under a version-only node; ValueError when the device lacks it."""
        mapper = self._mapper()
        mapper._require_interface_node(node)
        return getattr(mapper, method)(*args)

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        mapper = self._mapper()
        nodes = mapper.versioned_interface_nodes()
        return {
            "version": self.version,
            "features": {
                "description": {"supported": True, "description": "Interface description"},
                "disable": {"supported": True, "description": "Administratively disable interface"},
                "device_type": {"supported": True, "description": "Device type: tun (layer 3) or tap (layer 2)"},
                "mode": {"supported": True, "description": "Mode: site-to-site, client, or server"},
                "protocol": {"supported": True, "description": "Protocol: udp, tcp-passive, tcp-active"},
                "vrf": {"supported": True, "description": "VRF instance assignment"},
                "ip_version": {
                    "supported": "ip-version" in nodes,
                    "description": "IP protocol version the tunnel uses",
                },
                "authentication": {"supported": True, "description": "Username / password for client and site-to-site mode"},
                "local_address": {"supported": True, "description": "Local tunnel address (with optional subnet-mask)"},
                "local_host": {"supported": True, "description": "Local IP to bind to"},
                "local_port": {"supported": True, "description": "Local UDP/TCP port"},
                "remote_address": {"supported": True, "description": "Remote tunnel address"},
                "remote_host": {"supported": True, "description": "Remote host(s) to connect to"},
                "remote_port": {"supported": True, "description": "Remote UDP/TCP port"},
                "keep_alive": {"supported": True, "description": "Keep-alive interval/failure-count"},
                "encryption_cipher": {"supported": True, "description": "Standard data encryption cipher"},
                "encryption_ncp_ciphers": {
                    "supported": "encryption ncp-ciphers" in nodes,
                    "description": "Cipher negotiation list (ncp-ciphers)",
                },
                "encryption_data_ciphers": {
                    "supported": "encryption data-ciphers" in nodes,
                    "description": "Cipher negotiation list (data-ciphers)",
                },
                "encryption_data_ciphers_fallback": {
                    "supported": "encryption data-ciphers-fallback" in nodes,
                    "description": "Fallback cipher for site-to-site tunnels",
                },
                "hash": {"supported": True, "description": "Hash algorithm: md5, sha1, sha256, sha384, sha512"},
                "tls": {"supported": True, "description": "TLS (CA, certificate, dh-params, role, peer-fingerprint, ...)"},
                "shared_secret_key": {"supported": True, "description": "Shared secret key reference"},
                "openvpn_options": {"supported": True, "description": "Additional raw OpenVPN options"},
                "persistent_tunnel": {"supported": True, "description": "Keep TUN/TAP open across client restarts"},
                "use_lzo_compression": {"supported": True, "description": "Enable LZO compression"},
                "redirect": {"supported": True, "description": "Redirect incoming packets to destination interface"},
                "replace_default_route": {"supported": True, "description": "Replace default route via this tunnel"},
                "offload_dco": {"supported": True, "description": "Enable Data Channel Offload (DCO)"},
                "server": {"supported": True, "description": "Server mode configuration"},
                "server_bridge": {"supported": True, "description": "Server bridge (tap) settings"},
                "server_client_ip_pool": {"supported": True, "description": "IPv4 client address pool"},
                "server_client_ipv6_pool": {"supported": True, "description": "IPv6 client address pool"},
                "server_clients": {"supported": True, "description": "Per-client static config (ip, push-route, subnet)"},
                "server_mfa_totp": {"supported": True, "description": "TOTP multi-factor auth for server"},
                "server_push_route": {"supported": True, "description": "Routes pushed to all clients"},
                "ip_settings": {"supported": True, "description": "IPv4 settings (ARP, forwarding, source-validation, ...)"},
                "ipv6_settings": {"supported": True, "description": "IPv6 settings (DAD, forwarding, autoconf, ...)"},
                "ipv6_address_interface_identifier": {
                    "supported": "ipv6 address interface-identifier" in nodes,
                    "description": "Manual SLAAC interface identifier",
                },
                "mirror": {"supported": True, "description": "Mirror ingress/egress traffic"},
            },
            "values": {
                "device_type": mapper.device_type_values(),
                "mode": mapper.mode_values(),
                "protocol": mapper.protocol_values(),
                "ip_version": mapper.ip_version_values(),
                "cipher": mapper.cipher_values(),
                "ncp_cipher": mapper.ncp_cipher_values(),
                "data_cipher": mapper.data_cipher_values(),
                "data_cipher_fallback": mapper.data_cipher_fallback_values(),
                "hash": mapper.hash_values(),
                "tls_role": mapper.tls_role_values(),
                "tls_version_min": mapper.tls_version_min_values(),
                "server_topology": mapper.server_topology_values(),
                "mfa_totp_challenge": mapper.mfa_totp_challenge_values(),
                "source_validation": mapper.source_validation_values(),
                "accept_dad": mapper.accept_dad_values(),
                "adjust_mss_keywords": mapper.adjust_mss_keywords(),
            },
            "defaults": mapper.default_values(),
            "limits": mapper.limits(),
            "ranges": mapper.ranges(),
        }

    # ========================================================================
    # Basic interface
    # ========================================================================

    def delete_interface(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete the interface."""
        return self.add_delete(self._mapper().get_interface(interface))

    def set_interface_description(self, interface: str, description: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``description <description>``."""
        return self.add_set(self._mapper().get_description(interface, description))

    def delete_interface_description(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``description``."""
        return self.add_delete(self._mapper().get_description_path(interface))

    def set_interface_disable(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``disable``."""
        return self.add_set(self._mapper().get_disable(interface))

    def delete_interface_disable(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``disable``."""
        return self.add_delete(self._mapper().get_disable(interface))

    def set_device_type(self, interface: str, device_type: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``device-type <device_type>``."""
        return self.add_set(self._mapper().get_device_type(interface, device_type))

    def delete_device_type(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``device-type``."""
        return self.add_delete(self._mapper().get_device_type_path(interface))

    def set_mode(self, interface: str, mode: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``mode <mode>``."""
        return self.add_set(self._mapper().get_mode(interface, mode))

    def delete_mode(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``mode``."""
        return self.add_delete(self._mapper().get_mode_path(interface))

    def set_protocol(self, interface: str, protocol: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``protocol <protocol>``."""
        return self.add_set(self._mapper().get_protocol(interface, protocol))

    def delete_protocol(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``protocol``."""
        return self.add_delete(self._mapper().get_protocol_path(interface))

    def set_vrf(self, interface: str, vrf: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``vrf <vrf>``."""
        return self.add_set(self._mapper().get_vrf(interface, vrf))

    def delete_vrf(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``vrf``."""
        return self.add_delete(self._mapper().get_vrf_path(interface))

    def set_persistent_tunnel(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``persistent-tunnel``."""
        return self.add_set(self._mapper().get_persistent_tunnel(interface))

    def delete_persistent_tunnel(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``persistent-tunnel``."""
        return self.add_delete(self._mapper().get_persistent_tunnel(interface))

    def set_use_lzo_compression(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``use-lzo-compression``."""
        return self.add_set(self._mapper().get_use_lzo_compression(interface))

    def delete_use_lzo_compression(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``use-lzo-compression``."""
        return self.add_delete(self._mapper().get_use_lzo_compression(interface))

    def set_redirect(self, interface: str, destination: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``redirect <destination>``."""
        return self.add_set(self._mapper().get_redirect(interface, destination))

    def delete_redirect(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``redirect``."""
        return self.add_delete(self._mapper().get_redirect_path(interface))

    def set_replace_default_route(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set the bare ``replace-default-route`` node."""
        return self.add_set(self._mapper().get_replace_default_route(interface))

    def delete_replace_default_route(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete the whole ``replace-default-route`` node."""
        return self.add_delete(self._mapper().get_replace_default_route(interface))

    def set_replace_default_route_local(self, interface: str, value: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``replace-default-route local <value>``."""
        return self.add_set(self._mapper().get_replace_default_route_local(interface, value))

    def delete_replace_default_route_local(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``replace-default-route local``."""
        return self.add_delete(self._mapper().get_replace_default_route_local_path(interface))

    def set_offload_dco(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``offload dco``."""
        return self.add_set(self._mapper().get_offload_dco(interface))

    def delete_offload_dco(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``offload dco``."""
        return self.add_delete(self._mapper().get_offload_dco(interface))

    def delete_offload(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete the whole ``offload`` node."""
        return self.add_delete(self._mapper().get_offload_path(interface))

    def set_openvpn_option(self, interface: str, option: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``openvpn-option <option>``."""
        return self.add_set(self._mapper().get_openvpn_option(interface, option))

    def delete_openvpn_option(self, interface: str, option: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``openvpn-option <option>``."""
        return self.add_delete(self._mapper().get_openvpn_option(interface, option))

    def delete_openvpn_options(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete every ``openvpn-option`` value."""
        return self.add_delete(self._mapper().get_openvpn_option_path(interface))

    def set_ip_version(self, interface: str, version: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``ip-version <version>`` (only where the device has ``ip-version``)."""
        return self.add_set(self._versioned_path("ip-version", "get_ip_version", interface, version))

    def delete_ip_version(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``ip-version`` (only where the device has ``ip-version``)."""
        return self.add_delete(self._versioned_path("ip-version", "get_ip_version_path", interface))

    # ========================================================================
    # Authentication
    # ========================================================================

    def set_authentication_username(self, interface: str, username: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``authentication username <username>``."""
        return self.add_set(self._mapper().get_authentication_username(interface, username))

    def delete_authentication_username(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``authentication username``."""
        return self.add_delete(self._mapper().get_authentication_username_path(interface))

    def set_authentication_password(self, interface: str, password: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``authentication password <password>``."""
        return self.add_set(self._mapper().get_authentication_password(interface, password))

    def delete_authentication_password(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``authentication password``."""
        return self.add_delete(self._mapper().get_authentication_password_path(interface))

    def delete_authentication(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete the whole ``authentication`` node."""
        return self.add_delete(self._mapper().get_authentication_path(interface))

    # ========================================================================
    # Local / remote
    # ========================================================================

    def set_local_address(self, interface: str, address: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``local-address <address>``."""
        return self.add_set(self._mapper().get_local_address(interface, address))

    def delete_local_address(self, interface: str, address: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``local-address <address>``."""
        return self.add_delete(self._mapper().get_local_address(interface, address))

    def set_local_address_subnet_mask(self, interface: str, mask: str, address: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``local-address <address> subnet-mask <mask>``."""
        return self.add_set(self._mapper().get_local_address_subnet_mask(interface, address, mask))

    def delete_local_address_subnet_mask(self, interface: str, address: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``local-address <address> subnet-mask``."""
        return self.add_delete(self._mapper().get_local_address_subnet_mask_path(interface, address))

    def set_local_host(self, interface: str, host: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``local-host <host>``."""
        return self.add_set(self._mapper().get_local_host(interface, host))

    def delete_local_host(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``local-host``."""
        return self.add_delete(self._mapper().get_local_host_path(interface))

    def set_local_port(self, interface: str, port: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``local-port <port>``."""
        return self.add_set(self._mapper().get_local_port(interface, port))

    def delete_local_port(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``local-port``."""
        return self.add_delete(self._mapper().get_local_port_path(interface))

    def set_remote_address(self, interface: str, address: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``remote-address <address>``."""
        return self.add_set(self._mapper().get_remote_address(interface, address))

    def delete_remote_address(self, interface: str, address: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``remote-address <address>``."""
        return self.add_delete(self._mapper().get_remote_address(interface, address))

    def delete_remote_addresses(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete every ``remote-address`` value."""
        return self.add_delete(self._mapper().get_remote_address_path(interface))

    def set_remote_host(self, interface: str, host: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``remote-host <host>``."""
        return self.add_set(self._mapper().get_remote_host(interface, host))

    def delete_remote_host(self, interface: str, host: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``remote-host <host>``."""
        return self.add_delete(self._mapper().get_remote_host(interface, host))

    def delete_remote_hosts(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete every ``remote-host`` value."""
        return self.add_delete(self._mapper().get_remote_host_path(interface))

    def set_remote_port(self, interface: str, port: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``remote-port <port>``."""
        return self.add_set(self._mapper().get_remote_port(interface, port))

    def delete_remote_port(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``remote-port``."""
        return self.add_delete(self._mapper().get_remote_port_path(interface))

    # ========================================================================
    # Keep-alive
    # ========================================================================

    def set_keep_alive_failure_count(self, interface: str, count: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``keep-alive failure-count <count>``."""
        return self.add_set(self._mapper().get_keep_alive_failure_count(interface, count))

    def delete_keep_alive_failure_count(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``keep-alive failure-count``."""
        return self.add_delete(self._mapper().get_keep_alive_failure_count_path(interface))

    def set_keep_alive_interval(self, interface: str, interval: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``keep-alive interval <interval>``."""
        return self.add_set(self._mapper().get_keep_alive_interval(interface, interval))

    def delete_keep_alive_interval(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``keep-alive interval``."""
        return self.add_delete(self._mapper().get_keep_alive_interval_path(interface))

    def delete_keep_alive(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete the whole ``keep-alive`` node."""
        return self.add_delete(self._mapper().get_keep_alive_path(interface))

    # ========================================================================
    # Encryption
    # ========================================================================

    def set_encryption_cipher(self, interface: str, cipher: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``encryption cipher <cipher>``."""
        return self.add_set(self._mapper().get_encryption_cipher(interface, cipher))

    def delete_encryption_cipher(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``encryption cipher``."""
        return self.add_delete(self._mapper().get_encryption_cipher_path(interface))

    def set_encryption_ncp_cipher(self, interface: str, cipher: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``encryption ncp-ciphers <cipher>`` (only where the device has ``encryption ncp-ciphers``)."""
        return self.add_set(
            self._versioned_path("encryption ncp-ciphers", "get_encryption_ncp_cipher", interface, cipher)
        )

    def delete_encryption_ncp_cipher(self, interface: str, cipher: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``encryption ncp-ciphers <cipher>`` (only where the device has ``encryption ncp-ciphers``)."""
        return self.add_delete(
            self._versioned_path("encryption ncp-ciphers", "get_encryption_ncp_cipher", interface, cipher)
        )

    def delete_encryption_ncp_ciphers(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete every ``encryption ncp-ciphers`` value (only where the device has ``encryption ncp-ciphers``)."""
        return self.add_delete(
            self._versioned_path("encryption ncp-ciphers", "get_encryption_ncp_ciphers_path", interface)
        )

    def set_encryption_data_cipher(self, interface: str, cipher: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``encryption data-ciphers <cipher>`` (only where the device has ``encryption data-ciphers``)."""
        return self.add_set(
            self._versioned_path("encryption data-ciphers", "get_encryption_data_cipher", interface, cipher)
        )

    def delete_encryption_data_cipher(self, interface: str, cipher: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``encryption data-ciphers <cipher>`` (only where the device has ``encryption data-ciphers``)."""
        return self.add_delete(
            self._versioned_path("encryption data-ciphers", "get_encryption_data_cipher", interface, cipher)
        )

    def delete_encryption_data_ciphers(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete every ``encryption data-ciphers`` value (only where the device has ``encryption data-ciphers``)."""
        return self.add_delete(
            self._versioned_path("encryption data-ciphers", "get_encryption_data_ciphers_path", interface)
        )

    def set_encryption_data_ciphers_fallback(self, interface: str, cipher: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``encryption data-ciphers-fallback <cipher>`` (only where the device has ``encryption data-ciphers-fallback``)."""
        return self.add_set(
            self._versioned_path("encryption data-ciphers-fallback", "get_encryption_data_ciphers_fallback", interface, cipher)
        )

    def delete_encryption_data_ciphers_fallback(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``encryption data-ciphers-fallback`` (only where the device has ``encryption data-ciphers-fallback``)."""
        return self.add_delete(
            self._versioned_path("encryption data-ciphers-fallback", "get_encryption_data_ciphers_fallback_path", interface)
        )

    def delete_encryption(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete the whole ``encryption`` node."""
        return self.add_delete(self._mapper().get_encryption_path(interface))

    def set_hash(self, interface: str, hash_algo: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``hash <hash_algo>``."""
        return self.add_set(self._mapper().get_hash(interface, hash_algo))

    def delete_hash(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``hash``."""
        return self.add_delete(self._mapper().get_hash_path(interface))

    # ========================================================================
    # TLS
    # ========================================================================

    def set_tls_auth_key(self, interface: str, key: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``tls auth-key <key>``."""
        return self.add_set(self._mapper().get_tls_auth_key(interface, key))

    def delete_tls_auth_key(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``tls auth-key``."""
        return self.add_delete(self._mapper().get_tls_auth_key_path(interface))

    def set_tls_ca_certificate(self, interface: str, cert: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``tls ca-certificate <cert>``."""
        return self.add_set(self._mapper().get_tls_ca_certificate(interface, cert))

    def delete_tls_ca_certificate(self, interface: str, cert: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``tls ca-certificate <cert>``."""
        return self.add_delete(self._mapper().get_tls_ca_certificate(interface, cert))

    def delete_tls_ca_certificates(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete every ``tls ca-certificate`` value."""
        return self.add_delete(self._mapper().get_tls_ca_certificate_path(interface))

    def set_tls_certificate(self, interface: str, cert: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``tls certificate <cert>``."""
        return self.add_set(self._mapper().get_tls_certificate(interface, cert))

    def delete_tls_certificate(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``tls certificate``."""
        return self.add_delete(self._mapper().get_tls_certificate_path(interface))

    def set_tls_crypt_key(self, interface: str, key: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``tls crypt-key <key>``."""
        return self.add_set(self._mapper().get_tls_crypt_key(interface, key))

    def delete_tls_crypt_key(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``tls crypt-key``."""
        return self.add_delete(self._mapper().get_tls_crypt_key_path(interface))

    def set_tls_dh_params(self, interface: str, dh: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``tls dh-params <dh>``."""
        return self.add_set(self._mapper().get_tls_dh_params(interface, dh))

    def delete_tls_dh_params(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``tls dh-params``."""
        return self.add_delete(self._mapper().get_tls_dh_params_path(interface))

    def set_tls_peer_fingerprint(self, interface: str, fingerprint: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``tls peer-fingerprint <fingerprint>``."""
        return self.add_set(self._mapper().get_tls_peer_fingerprint(interface, fingerprint))

    def delete_tls_peer_fingerprint(self, interface: str, fingerprint: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``tls peer-fingerprint <fingerprint>``."""
        return self.add_delete(self._mapper().get_tls_peer_fingerprint(interface, fingerprint))

    def delete_tls_peer_fingerprints(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete every ``tls peer-fingerprint`` value."""
        return self.add_delete(self._mapper().get_tls_peer_fingerprint_path(interface))

    def set_tls_role(self, interface: str, role: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``tls role <role>``."""
        return self.add_set(self._mapper().get_tls_role(interface, role))

    def delete_tls_role(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``tls role``."""
        return self.add_delete(self._mapper().get_tls_role_path(interface))

    def set_tls_version_min(self, interface: str, version: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``tls tls-version-min <version>``."""
        return self.add_set(self._mapper().get_tls_version_min(interface, version))

    def delete_tls_version_min(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``tls tls-version-min``."""
        return self.add_delete(self._mapper().get_tls_version_min_path(interface))

    def delete_tls(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete the whole ``tls`` node."""
        return self.add_delete(self._mapper().get_tls_path(interface))

    def set_shared_secret_key(self, interface: str, key: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``shared-secret-key <key>``."""
        return self.add_set(self._mapper().get_shared_secret_key(interface, key))

    def delete_shared_secret_key(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``shared-secret-key``."""
        return self.add_delete(self._mapper().get_shared_secret_key_path(interface))

    # ========================================================================
    # Server
    # ========================================================================

    def delete_server(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete the whole ``server`` node."""
        return self.add_delete(self._mapper().get_server_path(interface))

    def set_server_subnet(self, interface: str, subnet: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server subnet <subnet>``."""
        return self.add_set(self._mapper().get_server_subnet(interface, subnet))

    def delete_server_subnet(self, interface: str, subnet: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server subnet <subnet>``."""
        return self.add_delete(self._mapper().get_server_subnet(interface, subnet))

    def delete_server_subnets(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete every ``server subnet`` value."""
        return self.add_delete(self._mapper().get_server_subnet_path(interface))

    def set_server_topology(self, interface: str, topology: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server topology <topology>``."""
        return self.add_set(self._mapper().get_server_topology(interface, topology))

    def delete_server_topology(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server topology``."""
        return self.add_delete(self._mapper().get_server_topology_path(interface))

    def set_server_domain_name(self, interface: str, domain: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server domain-name <domain>``."""
        return self.add_set(self._mapper().get_server_domain_name(interface, domain))

    def delete_server_domain_name(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server domain-name``."""
        return self.add_delete(self._mapper().get_server_domain_name_path(interface))

    def set_server_max_connections(self, interface: str, count: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server max-connections <count>``."""
        return self.add_set(self._mapper().get_server_max_connections(interface, count))

    def delete_server_max_connections(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server max-connections``."""
        return self.add_delete(self._mapper().get_server_max_connections_path(interface))

    def set_server_name_server(self, interface: str, ns: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server name-server <ns>``."""
        return self.add_set(self._mapper().get_server_name_server(interface, ns))

    def delete_server_name_server(self, interface: str, ns: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server name-server <ns>``."""
        return self.add_delete(self._mapper().get_server_name_server(interface, ns))

    def delete_server_name_servers(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete every ``server name-server`` value."""
        return self.add_delete(self._mapper().get_server_name_server_path(interface))

    def set_server_reject_unconfigured_clients(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server reject-unconfigured-clients``."""
        return self.add_set(self._mapper().get_server_reject_unconfigured_clients(interface))

    def delete_server_reject_unconfigured_clients(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server reject-unconfigured-clients``."""
        return self.add_delete(self._mapper().get_server_reject_unconfigured_clients(interface))

    def set_server_push_route(self, interface: str, route: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server push-route <route>``."""
        return self.add_set(self._mapper().get_server_push_route(interface, route))

    def delete_server_push_route(self, interface: str, route: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server push-route <route>``."""
        return self.add_delete(self._mapper().get_server_push_route(interface, route))

    def set_server_push_route_metric(self, interface: str, metric: str, route: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server push-route <route> metric <metric>``."""
        return self.add_set(self._mapper().get_server_push_route_metric(interface, route, metric))

    def delete_server_push_route_metric(self, interface: str, route: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server push-route <route> metric``."""
        return self.add_delete(self._mapper().get_server_push_route_metric_path(interface, route))

    # ========================================================================
    # Server bridge
    # ========================================================================

    def set_server_bridge_gateway(self, interface: str, gateway: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server bridge gateway <gateway>``."""
        return self.add_set(self._mapper().get_server_bridge_gateway(interface, gateway))

    def delete_server_bridge_gateway(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server bridge gateway``."""
        return self.add_delete(self._mapper().get_server_bridge_gateway_path(interface))

    def set_server_bridge_start(self, interface: str, start: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server bridge start <start>``."""
        return self.add_set(self._mapper().get_server_bridge_start(interface, start))

    def delete_server_bridge_start(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server bridge start``."""
        return self.add_delete(self._mapper().get_server_bridge_start_path(interface))

    def set_server_bridge_stop(self, interface: str, stop: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server bridge stop <stop>``."""
        return self.add_set(self._mapper().get_server_bridge_stop(interface, stop))

    def delete_server_bridge_stop(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server bridge stop``."""
        return self.add_delete(self._mapper().get_server_bridge_stop_path(interface))

    def set_server_bridge_subnet_mask(self, interface: str, mask: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server bridge subnet-mask <mask>``."""
        return self.add_set(self._mapper().get_server_bridge_subnet_mask(interface, mask))

    def delete_server_bridge_subnet_mask(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server bridge subnet-mask``."""
        return self.add_delete(self._mapper().get_server_bridge_subnet_mask_path(interface))

    def set_server_bridge_disable(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server bridge disable``."""
        return self.add_set(self._mapper().get_server_bridge_disable(interface))

    def delete_server_bridge_disable(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server bridge disable``."""
        return self.add_delete(self._mapper().get_server_bridge_disable(interface))

    def delete_server_bridge(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete the whole ``server bridge`` node."""
        return self.add_delete(self._mapper().get_server_bridge_path(interface))

    # ========================================================================
    # Server client IPv4 pool
    # ========================================================================

    def set_server_client_ip_pool_start(self, interface: str, ip: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server client-ip-pool start <ip>``."""
        return self.add_set(self._mapper().get_server_client_ip_pool_start(interface, ip))

    def delete_server_client_ip_pool_start(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server client-ip-pool start``."""
        return self.add_delete(self._mapper().get_server_client_ip_pool_start_path(interface))

    def set_server_client_ip_pool_stop(self, interface: str, ip: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server client-ip-pool stop <ip>``."""
        return self.add_set(self._mapper().get_server_client_ip_pool_stop(interface, ip))

    def delete_server_client_ip_pool_stop(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server client-ip-pool stop``."""
        return self.add_delete(self._mapper().get_server_client_ip_pool_stop_path(interface))

    def set_server_client_ip_pool_subnet_mask(self, interface: str, mask: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server client-ip-pool subnet-mask <mask>``."""
        return self.add_set(self._mapper().get_server_client_ip_pool_subnet_mask(interface, mask))

    def delete_server_client_ip_pool_subnet_mask(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server client-ip-pool subnet-mask``."""
        return self.add_delete(self._mapper().get_server_client_ip_pool_subnet_mask_path(interface))

    def set_server_client_ip_pool_disable(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server client-ip-pool disable``."""
        return self.add_set(self._mapper().get_server_client_ip_pool_disable(interface))

    def delete_server_client_ip_pool_disable(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server client-ip-pool disable``."""
        return self.add_delete(self._mapper().get_server_client_ip_pool_disable(interface))

    def delete_server_client_ip_pool(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete the whole ``server client-ip-pool`` node."""
        return self.add_delete(self._mapper().get_server_client_ip_pool_path(interface))

    # ========================================================================
    # Server client IPv6 pool
    # ========================================================================

    def set_server_client_ipv6_pool_base(self, interface: str, prefix: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server client-ipv6-pool base <prefix>``."""
        return self.add_set(self._mapper().get_server_client_ipv6_pool_base(interface, prefix))

    def delete_server_client_ipv6_pool_base(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server client-ipv6-pool base``."""
        return self.add_delete(self._mapper().get_server_client_ipv6_pool_base_path(interface))

    def set_server_client_ipv6_pool_disable(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server client-ipv6-pool disable``."""
        return self.add_set(self._mapper().get_server_client_ipv6_pool_disable(interface))

    def delete_server_client_ipv6_pool_disable(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server client-ipv6-pool disable``."""
        return self.add_delete(self._mapper().get_server_client_ipv6_pool_disable(interface))

    def delete_server_client_ipv6_pool(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete the whole ``server client-ipv6-pool`` node."""
        return self.add_delete(self._mapper().get_server_client_ipv6_pool_path(interface))

    # ========================================================================
    # Server client (per client)
    # ========================================================================

    def set_server_client(self, interface: str, client: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server client <client>``."""
        return self.add_set(self._mapper().get_server_client(interface, client))

    def delete_server_client(self, interface: str, client: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server client <client>``."""
        return self.add_delete(self._mapper().get_server_client(interface, client))

    def set_server_client_disable(self, interface: str, client: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server client <client> disable``."""
        return self.add_set(self._mapper().get_server_client_disable(interface, client))

    def delete_server_client_disable(self, interface: str, client: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server client <client> disable``."""
        return self.add_delete(self._mapper().get_server_client_disable(interface, client))

    def set_server_client_ip(self, interface: str, client: str, ip: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server client <client> ip <ip>``."""
        return self.add_set(self._mapper().get_server_client_ip(interface, client, ip))

    def delete_server_client_ip(self, interface: str, client: str, ip: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server client <client> ip <ip>``."""
        return self.add_delete(self._mapper().get_server_client_ip(interface, client, ip))

    def delete_server_client_ips(self, interface: str, client: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete every ``server client <client> ip`` value."""
        return self.add_delete(self._mapper().get_server_client_ip_path(interface, client))

    def set_server_client_push_route(self, interface: str, client: str, route: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server client <client> push-route <route>``."""
        return self.add_set(self._mapper().get_server_client_push_route(interface, client, route))

    def delete_server_client_push_route(self, interface: str, client: str, route: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server client <client> push-route <route>``."""
        return self.add_delete(self._mapper().get_server_client_push_route(interface, client, route))

    def delete_server_client_push_routes(self, interface: str, client: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete every ``server client <client> push-route`` value."""
        return self.add_delete(self._mapper().get_server_client_push_route_path(interface, client))

    def set_server_client_subnet(self, interface: str, client: str, subnet: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server client <client> subnet <subnet>``."""
        return self.add_set(self._mapper().get_server_client_subnet(interface, client, subnet))

    def delete_server_client_subnet(self, interface: str, client: str, subnet: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server client <client> subnet <subnet>``."""
        return self.add_delete(self._mapper().get_server_client_subnet(interface, client, subnet))

    def delete_server_client_subnets(self, interface: str, client: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete every ``server client <client> subnet`` value."""
        return self.add_delete(self._mapper().get_server_client_subnet_path(interface, client))

    # ========================================================================
    # Server MFA (TOTP)
    # ========================================================================

    def set_server_mfa_totp(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set the bare ``server mfa totp`` node (TOTP with every default)."""
        return self.add_set(self._mapper().get_server_mfa_totp(interface))

    def delete_server_mfa_totp(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete the whole ``server mfa totp`` node."""
        return self.add_delete(self._mapper().get_server_mfa_totp(interface))

    def set_server_mfa_totp_challenge(self, interface: str, challenge: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server mfa totp challenge <challenge>``."""
        return self.add_set(self._mapper().get_server_mfa_totp_challenge(interface, challenge))

    def delete_server_mfa_totp_challenge(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server mfa totp challenge``."""
        return self.add_delete(self._mapper().get_server_mfa_totp_challenge_path(interface))

    def set_server_mfa_totp_digits(self, interface: str, digits: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server mfa totp digits <digits>``."""
        return self.add_set(self._mapper().get_server_mfa_totp_digits(interface, digits))

    def delete_server_mfa_totp_digits(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server mfa totp digits``."""
        return self.add_delete(self._mapper().get_server_mfa_totp_digits_path(interface))

    def set_server_mfa_totp_drift(self, interface: str, drift: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server mfa totp drift <drift>``."""
        return self.add_set(self._mapper().get_server_mfa_totp_drift(interface, drift))

    def delete_server_mfa_totp_drift(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server mfa totp drift``."""
        return self.add_delete(self._mapper().get_server_mfa_totp_drift_path(interface))

    def set_server_mfa_totp_slop(self, interface: str, slop: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server mfa totp slop <slop>``."""
        return self.add_set(self._mapper().get_server_mfa_totp_slop(interface, slop))

    def delete_server_mfa_totp_slop(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server mfa totp slop``."""
        return self.add_delete(self._mapper().get_server_mfa_totp_slop_path(interface))

    def set_server_mfa_totp_step(self, interface: str, step: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``server mfa totp step <step>``."""
        return self.add_set(self._mapper().get_server_mfa_totp_step(interface, step))

    def delete_server_mfa_totp_step(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``server mfa totp step``."""
        return self.add_delete(self._mapper().get_server_mfa_totp_step_path(interface))

    def delete_server_mfa(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete the whole ``server mfa`` node."""
        return self.add_delete(self._mapper().get_server_mfa_path(interface))

    # ========================================================================
    # IP settings
    # ========================================================================

    def set_ip_adjust_mss(self, interface: str, mss: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``ip adjust-mss <mss>``."""
        return self.add_set(self._mapper().get_ip_adjust_mss(interface, mss))

    def delete_ip_adjust_mss(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``ip adjust-mss``."""
        return self.add_delete(self._mapper().get_ip_adjust_mss_path(interface))

    def set_ip_arp_cache_timeout(self, interface: str, timeout: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``ip arp-cache-timeout <timeout>``."""
        return self.add_set(self._mapper().get_ip_arp_cache_timeout(interface, timeout))

    def delete_ip_arp_cache_timeout(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``ip arp-cache-timeout``."""
        return self.add_delete(self._mapper().get_ip_arp_cache_timeout_path(interface))

    def set_ip_disable_arp_filter(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``ip disable-arp-filter``."""
        return self.add_set(self._mapper().get_ip_disable_arp_filter(interface))

    def delete_ip_disable_arp_filter(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``ip disable-arp-filter``."""
        return self.add_delete(self._mapper().get_ip_disable_arp_filter(interface))

    def set_ip_disable_forwarding(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``ip disable-forwarding``."""
        return self.add_set(self._mapper().get_ip_disable_forwarding(interface))

    def delete_ip_disable_forwarding(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``ip disable-forwarding``."""
        return self.add_delete(self._mapper().get_ip_disable_forwarding(interface))

    def set_ip_enable_arp_accept(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``ip enable-arp-accept``."""
        return self.add_set(self._mapper().get_ip_enable_arp_accept(interface))

    def delete_ip_enable_arp_accept(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``ip enable-arp-accept``."""
        return self.add_delete(self._mapper().get_ip_enable_arp_accept(interface))

    def set_ip_enable_arp_announce(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``ip enable-arp-announce``."""
        return self.add_set(self._mapper().get_ip_enable_arp_announce(interface))

    def delete_ip_enable_arp_announce(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``ip enable-arp-announce``."""
        return self.add_delete(self._mapper().get_ip_enable_arp_announce(interface))

    def set_ip_enable_arp_ignore(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``ip enable-arp-ignore``."""
        return self.add_set(self._mapper().get_ip_enable_arp_ignore(interface))

    def delete_ip_enable_arp_ignore(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``ip enable-arp-ignore``."""
        return self.add_delete(self._mapper().get_ip_enable_arp_ignore(interface))

    def set_ip_enable_directed_broadcast(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``ip enable-directed-broadcast``."""
        return self.add_set(self._mapper().get_ip_enable_directed_broadcast(interface))

    def delete_ip_enable_directed_broadcast(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``ip enable-directed-broadcast``."""
        return self.add_delete(self._mapper().get_ip_enable_directed_broadcast(interface))

    def set_ip_enable_proxy_arp(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``ip enable-proxy-arp``."""
        return self.add_set(self._mapper().get_ip_enable_proxy_arp(interface))

    def delete_ip_enable_proxy_arp(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``ip enable-proxy-arp``."""
        return self.add_delete(self._mapper().get_ip_enable_proxy_arp(interface))

    def set_ip_proxy_arp_pvlan(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``ip proxy-arp-pvlan``."""
        return self.add_set(self._mapper().get_ip_proxy_arp_pvlan(interface))

    def delete_ip_proxy_arp_pvlan(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``ip proxy-arp-pvlan``."""
        return self.add_delete(self._mapper().get_ip_proxy_arp_pvlan(interface))

    def set_ip_source_validation(self, interface: str, mode: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``ip source-validation <mode>``."""
        return self.add_set(self._mapper().get_ip_source_validation(interface, mode))

    def delete_ip_source_validation(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``ip source-validation``."""
        return self.add_delete(self._mapper().get_ip_source_validation_path(interface))

    def delete_ip_settings(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete the whole ``ip`` node."""
        return self.add_delete(self._mapper().get_ip_path(interface))

    # ========================================================================
    # IPv6 settings
    # ========================================================================

    def set_ipv6_accept_dad(self, interface: str, count: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``ipv6 accept-dad <count>``."""
        return self.add_set(self._mapper().get_ipv6_accept_dad(interface, count))

    def delete_ipv6_accept_dad(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``ipv6 accept-dad``."""
        return self.add_delete(self._mapper().get_ipv6_accept_dad_path(interface))

    def set_ipv6_address_autoconf(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``ipv6 address autoconf``."""
        return self.add_set(self._mapper().get_ipv6_address_autoconf(interface))

    def delete_ipv6_address_autoconf(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``ipv6 address autoconf``."""
        return self.add_delete(self._mapper().get_ipv6_address_autoconf(interface))

    def set_ipv6_address_eui64(self, interface: str, prefix: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``ipv6 address eui64 <prefix>``."""
        return self.add_set(self._mapper().get_ipv6_address_eui64(interface, prefix))

    def delete_ipv6_address_eui64(self, interface: str, prefix: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``ipv6 address eui64 <prefix>``."""
        return self.add_delete(self._mapper().get_ipv6_address_eui64(interface, prefix))

    def delete_ipv6_address_eui64s(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete every ``ipv6 address eui64`` value."""
        return self.add_delete(self._mapper().get_ipv6_address_eui64_path(interface))

    def set_ipv6_address_no_default_link_local(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``ipv6 address no-default-link-local``."""
        return self.add_set(self._mapper().get_ipv6_address_no_default_link_local(interface))

    def delete_ipv6_address_no_default_link_local(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``ipv6 address no-default-link-local``."""
        return self.add_delete(self._mapper().get_ipv6_address_no_default_link_local(interface))

    def set_ipv6_address_interface_identifier(self, interface: str, identifier: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``ipv6 address interface-identifier <identifier>`` (only where the device has ``ipv6 address interface-identifier``)."""
        return self.add_set(
            self._versioned_path("ipv6 address interface-identifier", "get_ipv6_address_interface_identifier", interface, identifier)
        )

    def delete_ipv6_address_interface_identifier(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``ipv6 address interface-identifier`` (only where the device has ``ipv6 address interface-identifier``)."""
        return self.add_delete(
            self._versioned_path("ipv6 address interface-identifier", "get_ipv6_address_interface_identifier_path", interface)
        )

    def delete_ipv6_address(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete the whole ``ipv6 address`` node."""
        return self.add_delete(self._mapper().get_ipv6_address_path(interface))

    def set_ipv6_adjust_mss(self, interface: str, mss: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``ipv6 adjust-mss <mss>``."""
        return self.add_set(self._mapper().get_ipv6_adjust_mss(interface, mss))

    def delete_ipv6_adjust_mss(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``ipv6 adjust-mss``."""
        return self.add_delete(self._mapper().get_ipv6_adjust_mss_path(interface))

    def set_ipv6_base_reachable_time(self, interface: str, time: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``ipv6 base-reachable-time <time>``."""
        return self.add_set(self._mapper().get_ipv6_base_reachable_time(interface, time))

    def delete_ipv6_base_reachable_time(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``ipv6 base-reachable-time``."""
        return self.add_delete(self._mapper().get_ipv6_base_reachable_time_path(interface))

    def set_ipv6_disable_forwarding(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``ipv6 disable-forwarding``."""
        return self.add_set(self._mapper().get_ipv6_disable_forwarding(interface))

    def delete_ipv6_disable_forwarding(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``ipv6 disable-forwarding``."""
        return self.add_delete(self._mapper().get_ipv6_disable_forwarding(interface))

    def set_ipv6_dup_addr_detect_transmits(self, interface: str, count: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``ipv6 dup-addr-detect-transmits <count>``."""
        return self.add_set(self._mapper().get_ipv6_dup_addr_detect_transmits(interface, count))

    def delete_ipv6_dup_addr_detect_transmits(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``ipv6 dup-addr-detect-transmits``."""
        return self.add_delete(self._mapper().get_ipv6_dup_addr_detect_transmits_path(interface))

    def set_ipv6_source_validation(self, interface: str, mode: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``ipv6 source-validation <mode>``."""
        return self.add_set(self._mapper().get_ipv6_source_validation(interface, mode))

    def delete_ipv6_source_validation(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``ipv6 source-validation``."""
        return self.add_delete(self._mapper().get_ipv6_source_validation_path(interface))

    def delete_ipv6_settings(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete the whole ``ipv6`` node."""
        return self.add_delete(self._mapper().get_ipv6_path(interface))

    # ========================================================================
    # Mirror
    # ========================================================================

    def delete_mirror(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete the whole ``mirror`` node."""
        return self.add_delete(self._mapper().get_mirror_path(interface))

    def set_mirror_ingress(self, interface: str, destination: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``mirror ingress <destination>``."""
        return self.add_set(self._mapper().get_mirror_ingress(interface, destination))

    def delete_mirror_ingress(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``mirror ingress``."""
        return self.add_delete(self._mapper().get_mirror_ingress_path(interface))

    def set_mirror_egress(self, interface: str, destination: str) -> "OpenvpnInterfaceBuilderMixin":
        """Set ``mirror egress <destination>``."""
        return self.add_set(self._mapper().get_mirror_egress(interface, destination))

    def delete_mirror_egress(self, interface: str) -> "OpenvpnInterfaceBuilderMixin":
        """Delete ``mirror egress``."""
        return self.add_delete(self._mapper().get_mirror_egress_path(interface))
