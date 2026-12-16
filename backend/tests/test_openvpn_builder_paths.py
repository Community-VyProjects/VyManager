"""Golden (method, args, op, expected_path) cases for OpenvpnInterfaceBuilderMixin.

One row per builder op. Every path is a node of the lab ``node.def`` trees
(VyOS 1.4.3 and 1.5 rolling ``2026.09.23-0027-rolling``) and every sample value
passes that leaf's lab validator: the ``vtunN`` name, lab ``allowed:`` enums,
real addresses and prefixes, a ``/64`` eui64 prefix, ports in range and a
32-byte colon fingerprint. COMMON_CASES exist on both versions, V14_ONLY_CASES
only on 1.4 (``encryption ncp-ciphers``), V15_ONLY_CASES only on 1.5
(``encryption data-ciphers`` / ``data-ciphers-fallback``, ``ipv6 address
interface-identifier``, ``ip-version``). Edit the tables directly if the mapper
changes.
"""

import inspect

import pytest

from vyos_builders.interfaces.openvpn import OpenvpnInterfaceBuilderMixin

ROLLING = "2026.09.23-0027-rolling"
VERSIONS = ["1.4.3", ROLLING]


def _run(version, method, args, op, expected_path):
    builder = OpenvpnInterfaceBuilderMixin(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]


COMMON_CASES = [
    ('delete_authentication', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'authentication']),
    ('delete_authentication_password', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'authentication', 'password']),
    ('delete_authentication_username', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'authentication', 'username']),
    ('delete_device_type', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'device-type']),
    ('delete_encryption', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'encryption']),
    ('delete_encryption_cipher', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'encryption', 'cipher']),
    ('delete_hash', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'hash']),
    ('delete_interface', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0']),
    ('delete_interface_description', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'description']),
    ('delete_interface_disable', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'disable']),
    ('delete_ip_adjust_mss', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ip', 'adjust-mss']),
    ('delete_ip_arp_cache_timeout', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ip', 'arp-cache-timeout']),
    ('delete_ip_disable_arp_filter', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ip', 'disable-arp-filter']),
    ('delete_ip_disable_forwarding', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ip', 'disable-forwarding']),
    ('delete_ip_enable_arp_accept', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ip', 'enable-arp-accept']),
    ('delete_ip_enable_arp_announce', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ip', 'enable-arp-announce']),
    ('delete_ip_enable_arp_ignore', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ip', 'enable-arp-ignore']),
    ('delete_ip_enable_directed_broadcast', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ip', 'enable-directed-broadcast']),
    ('delete_ip_enable_proxy_arp', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ip', 'enable-proxy-arp']),
    ('delete_ip_proxy_arp_pvlan', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ip', 'proxy-arp-pvlan']),
    ('delete_ip_settings', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ip']),
    ('delete_ip_source_validation', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ip', 'source-validation']),
    ('delete_ipv6_accept_dad', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ipv6', 'accept-dad']),
    ('delete_ipv6_address', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ipv6', 'address']),
    ('delete_ipv6_address_autoconf', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ipv6', 'address', 'autoconf']),
    ('delete_ipv6_address_eui64', ('vtun0', '2001:db8:1::/64'), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('delete_ipv6_address_eui64s', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ipv6', 'address', 'eui64']),
    ('delete_ipv6_address_no_default_link_local', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ipv6', 'address', 'no-default-link-local']),
    ('delete_ipv6_adjust_mss', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ipv6', 'adjust-mss']),
    ('delete_ipv6_base_reachable_time', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ipv6', 'base-reachable-time']),
    ('delete_ipv6_disable_forwarding', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ipv6', 'disable-forwarding']),
    ('delete_ipv6_dup_addr_detect_transmits', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ipv6', 'dup-addr-detect-transmits']),
    ('delete_ipv6_settings', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ipv6']),
    ('delete_ipv6_source_validation', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ipv6', 'source-validation']),
    ('delete_keep_alive', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'keep-alive']),
    ('delete_keep_alive_failure_count', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'keep-alive', 'failure-count']),
    ('delete_keep_alive_interval', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'keep-alive', 'interval']),
    ('delete_local_address', ('vtun0', '192.0.2.1'), 'delete', ['interfaces', 'openvpn', 'vtun0', 'local-address', '192.0.2.1']),
    ('delete_local_address_subnet_mask', ('vtun0', '192.0.2.1'), 'delete', ['interfaces', 'openvpn', 'vtun0', 'local-address', '192.0.2.1', 'subnet-mask']),
    ('delete_local_host', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'local-host']),
    ('delete_local_port', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'local-port']),
    ('delete_mirror', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'mirror']),
    ('delete_mirror_egress', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'mirror', 'egress']),
    ('delete_mirror_ingress', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'mirror', 'ingress']),
    ('delete_mode', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'mode']),
    ('delete_offload', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'offload']),
    ('delete_offload_dco', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'offload', 'dco']),
    ('delete_openvpn_option', ('vtun0', '--persist-key'), 'delete', ['interfaces', 'openvpn', 'vtun0', 'openvpn-option', '--persist-key']),
    ('delete_openvpn_options', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'openvpn-option']),
    ('delete_persistent_tunnel', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'persistent-tunnel']),
    ('delete_protocol', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'protocol']),
    ('delete_redirect', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'redirect']),
    ('delete_remote_address', ('vtun0', '192.0.2.2'), 'delete', ['interfaces', 'openvpn', 'vtun0', 'remote-address', '192.0.2.2']),
    ('delete_remote_addresses', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'remote-address']),
    ('delete_remote_host', ('vtun0', 'vpn.example.com'), 'delete', ['interfaces', 'openvpn', 'vtun0', 'remote-host', 'vpn.example.com']),
    ('delete_remote_hosts', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'remote-host']),
    ('delete_remote_port', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'remote-port']),
    ('delete_replace_default_route', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'replace-default-route']),
    ('delete_replace_default_route_local', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'replace-default-route', 'local']),
    ('delete_server', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server']),
    ('delete_server_bridge', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'bridge']),
    ('delete_server_bridge_disable', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'bridge', 'disable']),
    ('delete_server_bridge_gateway', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'bridge', 'gateway']),
    ('delete_server_bridge_start', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'bridge', 'start']),
    ('delete_server_bridge_stop', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'bridge', 'stop']),
    ('delete_server_bridge_subnet_mask', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'bridge', 'subnet-mask']),
    ('delete_server_client', ('vtun0', 'client1'), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'client', 'client1']),
    ('delete_server_client_disable', ('vtun0', 'client1'), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'client', 'client1', 'disable']),
    ('delete_server_client_ip', ('vtun0', 'client1', '2001:db8:8::5'), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'client', 'client1', 'ip', '2001:db8:8::5']),
    ('delete_server_client_ip_pool', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'client-ip-pool']),
    ('delete_server_client_ip_pool_disable', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'client-ip-pool', 'disable']),
    ('delete_server_client_ip_pool_start', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'client-ip-pool', 'start']),
    ('delete_server_client_ip_pool_stop', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'client-ip-pool', 'stop']),
    ('delete_server_client_ip_pool_subnet_mask', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'client-ip-pool', 'subnet-mask']),
    ('delete_server_client_ips', ('vtun0', 'client1'), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'client', 'client1', 'ip']),
    ('delete_server_client_ipv6_pool', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'client-ipv6-pool']),
    ('delete_server_client_ipv6_pool_base', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'client-ipv6-pool', 'base']),
    ('delete_server_client_ipv6_pool_disable', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'client-ipv6-pool', 'disable']),
    ('delete_server_client_push_route', ('vtun0', 'client1', '10.20.0.0/24'), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'client', 'client1', 'push-route', '10.20.0.0/24']),
    ('delete_server_client_push_routes', ('vtun0', 'client1'), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'client', 'client1', 'push-route']),
    ('delete_server_client_subnet', ('vtun0', 'client1', '2001:db8:30::/64'), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'client', 'client1', 'subnet', '2001:db8:30::/64']),
    ('delete_server_client_subnets', ('vtun0', 'client1'), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'client', 'client1', 'subnet']),
    ('delete_server_domain_name', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'domain-name']),
    ('delete_server_max_connections', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'max-connections']),
    ('delete_server_mfa', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'mfa']),
    ('delete_server_mfa_totp', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'mfa', 'totp']),
    ('delete_server_mfa_totp_challenge', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'mfa', 'totp', 'challenge']),
    ('delete_server_mfa_totp_digits', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'mfa', 'totp', 'digits']),
    ('delete_server_mfa_totp_drift', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'mfa', 'totp', 'drift']),
    ('delete_server_mfa_totp_slop', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'mfa', 'totp', 'slop']),
    ('delete_server_mfa_totp_step', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'mfa', 'totp', 'step']),
    ('delete_server_name_server', ('vtun0', '192.0.2.53'), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'name-server', '192.0.2.53']),
    ('delete_server_name_servers', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'name-server']),
    ('delete_server_push_route', ('vtun0', '2001:db8:9::/48'), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'push-route', '2001:db8:9::/48']),
    ('delete_server_push_route_metric', ('vtun0', '2001:db8:9::/48'), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'push-route', '2001:db8:9::/48', 'metric']),
    ('delete_server_reject_unconfigured_clients', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'reject-unconfigured-clients']),
    ('delete_server_subnet', ('vtun0', '10.8.0.0/24'), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'subnet', '10.8.0.0/24']),
    ('delete_server_subnets', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'subnet']),
    ('delete_server_topology', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'server', 'topology']),
    ('delete_shared_secret_key', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'shared-secret-key']),
    ('delete_tls', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'tls']),
    ('delete_tls_auth_key', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'tls', 'auth-key']),
    ('delete_tls_ca_certificate', ('vtun0', 'T-ca'), 'delete', ['interfaces', 'openvpn', 'vtun0', 'tls', 'ca-certificate', 'T-ca']),
    ('delete_tls_ca_certificates', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'tls', 'ca-certificate']),
    ('delete_tls_certificate', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'tls', 'certificate']),
    ('delete_tls_crypt_key', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'tls', 'crypt-key']),
    ('delete_tls_dh_params', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'tls', 'dh-params']),
    ('delete_tls_peer_fingerprint', ('vtun0', 'A0:A1:A2:A3:A4:A5:A6:A7:A8:A9:AA:AB:AC:AD:AE:AF:B0:B1:B2:B3:B4:B5:B6:B7:B8:B9:BA:BB:BC:BD:BE:BF'), 'delete', ['interfaces', 'openvpn', 'vtun0', 'tls', 'peer-fingerprint', 'A0:A1:A2:A3:A4:A5:A6:A7:A8:A9:AA:AB:AC:AD:AE:AF:B0:B1:B2:B3:B4:B5:B6:B7:B8:B9:BA:BB:BC:BD:BE:BF']),
    ('delete_tls_peer_fingerprints', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'tls', 'peer-fingerprint']),
    ('delete_tls_role', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'tls', 'role']),
    ('delete_tls_version_min', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'tls', 'tls-version-min']),
    ('delete_use_lzo_compression', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'use-lzo-compression']),
    ('delete_vrf', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'vrf']),
    ('set_authentication_password', ('vtun0', 'secret'), 'set', ['interfaces', 'openvpn', 'vtun0', 'authentication', 'password', 'secret']),
    ('set_authentication_username', ('vtun0', 'user1'), 'set', ['interfaces', 'openvpn', 'vtun0', 'authentication', 'username', 'user1']),
    ('set_device_type', ('vtun0', 'tap'), 'set', ['interfaces', 'openvpn', 'vtun0', 'device-type', 'tap']),
    ('set_encryption_cipher', ('vtun0', 'aes256'), 'set', ['interfaces', 'openvpn', 'vtun0', 'encryption', 'cipher', 'aes256']),
    ('set_hash', ('vtun0', 'sha512'), 'set', ['interfaces', 'openvpn', 'vtun0', 'hash', 'sha512']),
    ('set_interface_description', ('vtun0', 'site: hq'), 'set', ['interfaces', 'openvpn', 'vtun0', 'description', 'site: hq']),
    ('set_interface_disable', ('vtun0',), 'set', ['interfaces', 'openvpn', 'vtun0', 'disable']),
    ('set_ip_adjust_mss', ('vtun0', 'clamp-mss-to-pmtu'), 'set', ['interfaces', 'openvpn', 'vtun0', 'ip', 'adjust-mss', 'clamp-mss-to-pmtu']),
    ('set_ip_arp_cache_timeout', ('vtun0', '300'), 'set', ['interfaces', 'openvpn', 'vtun0', 'ip', 'arp-cache-timeout', '300']),
    ('set_ip_disable_arp_filter', ('vtun0',), 'set', ['interfaces', 'openvpn', 'vtun0', 'ip', 'disable-arp-filter']),
    ('set_ip_disable_forwarding', ('vtun0',), 'set', ['interfaces', 'openvpn', 'vtun0', 'ip', 'disable-forwarding']),
    ('set_ip_enable_arp_accept', ('vtun0',), 'set', ['interfaces', 'openvpn', 'vtun0', 'ip', 'enable-arp-accept']),
    ('set_ip_enable_arp_announce', ('vtun0',), 'set', ['interfaces', 'openvpn', 'vtun0', 'ip', 'enable-arp-announce']),
    ('set_ip_enable_arp_ignore', ('vtun0',), 'set', ['interfaces', 'openvpn', 'vtun0', 'ip', 'enable-arp-ignore']),
    ('set_ip_enable_directed_broadcast', ('vtun0',), 'set', ['interfaces', 'openvpn', 'vtun0', 'ip', 'enable-directed-broadcast']),
    ('set_ip_enable_proxy_arp', ('vtun0',), 'set', ['interfaces', 'openvpn', 'vtun0', 'ip', 'enable-proxy-arp']),
    ('set_ip_proxy_arp_pvlan', ('vtun0',), 'set', ['interfaces', 'openvpn', 'vtun0', 'ip', 'proxy-arp-pvlan']),
    ('set_ip_source_validation', ('vtun0', 'strict'), 'set', ['interfaces', 'openvpn', 'vtun0', 'ip', 'source-validation', 'strict']),
    ('set_ipv6_accept_dad', ('vtun0', '2'), 'set', ['interfaces', 'openvpn', 'vtun0', 'ipv6', 'accept-dad', '2']),
    ('set_ipv6_address_autoconf', ('vtun0',), 'set', ['interfaces', 'openvpn', 'vtun0', 'ipv6', 'address', 'autoconf']),
    ('set_ipv6_address_eui64', ('vtun0', '2001:db8:1::/64'), 'set', ['interfaces', 'openvpn', 'vtun0', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('set_ipv6_address_no_default_link_local', ('vtun0',), 'set', ['interfaces', 'openvpn', 'vtun0', 'ipv6', 'address', 'no-default-link-local']),
    ('set_ipv6_adjust_mss', ('vtun0', '1400'), 'set', ['interfaces', 'openvpn', 'vtun0', 'ipv6', 'adjust-mss', '1400']),
    ('set_ipv6_base_reachable_time', ('vtun0', '60'), 'set', ['interfaces', 'openvpn', 'vtun0', 'ipv6', 'base-reachable-time', '60']),
    ('set_ipv6_disable_forwarding', ('vtun0',), 'set', ['interfaces', 'openvpn', 'vtun0', 'ipv6', 'disable-forwarding']),
    ('set_ipv6_dup_addr_detect_transmits', ('vtun0', '2'), 'set', ['interfaces', 'openvpn', 'vtun0', 'ipv6', 'dup-addr-detect-transmits', '2']),
    ('set_ipv6_source_validation', ('vtun0', 'loose'), 'set', ['interfaces', 'openvpn', 'vtun0', 'ipv6', 'source-validation', 'loose']),
    ('set_keep_alive_failure_count', ('vtun0', '5'), 'set', ['interfaces', 'openvpn', 'vtun0', 'keep-alive', 'failure-count', '5']),
    ('set_keep_alive_interval', ('vtun0', '20'), 'set', ['interfaces', 'openvpn', 'vtun0', 'keep-alive', 'interval', '20']),
    ('set_local_address', ('vtun0', '192.0.2.1'), 'set', ['interfaces', 'openvpn', 'vtun0', 'local-address', '192.0.2.1']),
    ('set_local_address_subnet_mask', ('vtun0', '255.255.255.0', '192.0.2.1'), 'set', ['interfaces', 'openvpn', 'vtun0', 'local-address', '192.0.2.1', 'subnet-mask', '255.255.255.0']),
    ('set_local_host', ('vtun0', '192.0.2.10'), 'set', ['interfaces', 'openvpn', 'vtun0', 'local-host', '192.0.2.10']),
    ('set_local_port', ('vtun0', '1194'), 'set', ['interfaces', 'openvpn', 'vtun0', 'local-port', '1194']),
    ('set_mirror_egress', ('vtun0', 'dum93'), 'set', ['interfaces', 'openvpn', 'vtun0', 'mirror', 'egress', 'dum93']),
    ('set_mirror_ingress', ('vtun0', 'dum92'), 'set', ['interfaces', 'openvpn', 'vtun0', 'mirror', 'ingress', 'dum92']),
    ('set_mode', ('vtun0', 'server'), 'set', ['interfaces', 'openvpn', 'vtun0', 'mode', 'server']),
    ('set_offload_dco', ('vtun0',), 'set', ['interfaces', 'openvpn', 'vtun0', 'offload', 'dco']),
    ('set_openvpn_option', ('vtun0', '--persist-key'), 'set', ['interfaces', 'openvpn', 'vtun0', 'openvpn-option', '--persist-key']),
    ('set_persistent_tunnel', ('vtun0',), 'set', ['interfaces', 'openvpn', 'vtun0', 'persistent-tunnel']),
    ('set_protocol', ('vtun0', 'tcp-passive'), 'set', ['interfaces', 'openvpn', 'vtun0', 'protocol', 'tcp-passive']),
    ('set_redirect', ('vtun0', 'dum93'), 'set', ['interfaces', 'openvpn', 'vtun0', 'redirect', 'dum93']),
    ('set_remote_address', ('vtun0', '192.0.2.2'), 'set', ['interfaces', 'openvpn', 'vtun0', 'remote-address', '192.0.2.2']),
    ('set_remote_host', ('vtun0', 'vpn.example.com'), 'set', ['interfaces', 'openvpn', 'vtun0', 'remote-host', 'vpn.example.com']),
    ('set_remote_port', ('vtun0', '1195'), 'set', ['interfaces', 'openvpn', 'vtun0', 'remote-port', '1195']),
    ('set_replace_default_route', ('vtun0',), 'set', ['interfaces', 'openvpn', 'vtun0', 'replace-default-route']),
    ('set_replace_default_route_local', ('vtun0', 'x'), 'set', ['interfaces', 'openvpn', 'vtun0', 'replace-default-route', 'local', 'x']),
    ('set_server_bridge_disable', ('vtun0',), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'bridge', 'disable']),
    ('set_server_bridge_gateway', ('vtun0', '192.0.2.1'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'bridge', 'gateway', '192.0.2.1']),
    ('set_server_bridge_start', ('vtun0', '192.0.2.100'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'bridge', 'start', '192.0.2.100']),
    ('set_server_bridge_stop', ('vtun0', '192.0.2.200'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'bridge', 'stop', '192.0.2.200']),
    ('set_server_bridge_subnet_mask', ('vtun0', '255.255.255.0'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'bridge', 'subnet-mask', '255.255.255.0']),
    ('set_server_client', ('vtun0', 'client1'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'client', 'client1']),
    ('set_server_client_disable', ('vtun0', 'client1'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'client', 'client1', 'disable']),
    ('set_server_client_ip', ('vtun0', 'client1', '2001:db8:8::5'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'client', 'client1', 'ip', '2001:db8:8::5']),
    ('set_server_client_ip_pool_disable', ('vtun0',), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'client-ip-pool', 'disable']),
    ('set_server_client_ip_pool_start', ('vtun0', '10.8.0.10'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'client-ip-pool', 'start', '10.8.0.10']),
    ('set_server_client_ip_pool_stop', ('vtun0', '10.8.0.20'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'client-ip-pool', 'stop', '10.8.0.20']),
    ('set_server_client_ip_pool_subnet_mask', ('vtun0', '255.255.255.0'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'client-ip-pool', 'subnet-mask', '255.255.255.0']),
    ('set_server_client_ipv6_pool_base', ('vtun0', '2001:db8:8::/64'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'client-ipv6-pool', 'base', '2001:db8:8::/64']),
    ('set_server_client_ipv6_pool_disable', ('vtun0',), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'client-ipv6-pool', 'disable']),
    ('set_server_client_push_route', ('vtun0', 'client1', '10.20.0.0/24'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'client', 'client1', 'push-route', '10.20.0.0/24']),
    ('set_server_client_subnet', ('vtun0', 'client1', '2001:db8:30::/64'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'client', 'client1', 'subnet', '2001:db8:30::/64']),
    ('set_server_domain_name', ('vtun0', 'example.com'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'domain-name', 'example.com']),
    ('set_server_max_connections', ('vtun0', '250'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'max-connections', '250']),
    ('set_server_mfa_totp', ('vtun0',), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'mfa', 'totp']),
    ('set_server_mfa_totp_challenge', ('vtun0', 'disable'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'mfa', 'totp', 'challenge', 'disable']),
    ('set_server_mfa_totp_digits', ('vtun0', '8'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'mfa', 'totp', 'digits', '8']),
    ('set_server_mfa_totp_drift', ('vtun0', '5'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'mfa', 'totp', 'drift', '5']),
    ('set_server_mfa_totp_slop', ('vtun0', '60'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'mfa', 'totp', 'slop', '60']),
    ('set_server_mfa_totp_step', ('vtun0', '60'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'mfa', 'totp', 'step', '60']),
    ('set_server_name_server', ('vtun0', '192.0.2.53'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'name-server', '192.0.2.53']),
    ('set_server_push_route', ('vtun0', '2001:db8:9::/48'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'push-route', '2001:db8:9::/48']),
    ('set_server_push_route_metric', ('vtun0', '10', '2001:db8:9::/48'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'push-route', '2001:db8:9::/48', 'metric', '10']),
    ('set_server_reject_unconfigured_clients', ('vtun0',), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'reject-unconfigured-clients']),
    ('set_server_subnet', ('vtun0', '10.8.0.0/24'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'subnet', '10.8.0.0/24']),
    ('set_server_topology', ('vtun0', 'subnet'), 'set', ['interfaces', 'openvpn', 'vtun0', 'server', 'topology', 'subnet']),
    ('set_shared_secret_key', ('vtun0', 'T-psk'), 'set', ['interfaces', 'openvpn', 'vtun0', 'shared-secret-key', 'T-psk']),
    ('set_tls_auth_key', ('vtun0', 'T-ta'), 'set', ['interfaces', 'openvpn', 'vtun0', 'tls', 'auth-key', 'T-ta']),
    ('set_tls_ca_certificate', ('vtun0', 'T-ca'), 'set', ['interfaces', 'openvpn', 'vtun0', 'tls', 'ca-certificate', 'T-ca']),
    ('set_tls_certificate', ('vtun0', 'T-srv'), 'set', ['interfaces', 'openvpn', 'vtun0', 'tls', 'certificate', 'T-srv']),
    ('set_tls_crypt_key', ('vtun0', 'T-tc'), 'set', ['interfaces', 'openvpn', 'vtun0', 'tls', 'crypt-key', 'T-tc']),
    ('set_tls_dh_params', ('vtun0', 'T-dh'), 'set', ['interfaces', 'openvpn', 'vtun0', 'tls', 'dh-params', 'T-dh']),
    ('set_tls_peer_fingerprint', ('vtun0', 'A0:A1:A2:A3:A4:A5:A6:A7:A8:A9:AA:AB:AC:AD:AE:AF:B0:B1:B2:B3:B4:B5:B6:B7:B8:B9:BA:BB:BC:BD:BE:BF'), 'set', ['interfaces', 'openvpn', 'vtun0', 'tls', 'peer-fingerprint', 'A0:A1:A2:A3:A4:A5:A6:A7:A8:A9:AA:AB:AC:AD:AE:AF:B0:B1:B2:B3:B4:B5:B6:B7:B8:B9:BA:BB:BC:BD:BE:BF']),
    ('set_tls_role', ('vtun0', 'passive'), 'set', ['interfaces', 'openvpn', 'vtun0', 'tls', 'role', 'passive']),
    ('set_tls_version_min', ('vtun0', '1.2'), 'set', ['interfaces', 'openvpn', 'vtun0', 'tls', 'tls-version-min', '1.2']),
    ('set_use_lzo_compression', ('vtun0',), 'set', ['interfaces', 'openvpn', 'vtun0', 'use-lzo-compression']),
    ('set_vrf', ('vtun0', 'T-red'), 'set', ['interfaces', 'openvpn', 'vtun0', 'vrf', 'T-red']),
]

V14_ONLY_CASES = [
    ('delete_encryption_ncp_cipher', ('vtun0', 'aes256gcm'), 'delete', ['interfaces', 'openvpn', 'vtun0', 'encryption', 'ncp-ciphers', 'aes256gcm']),
    ('delete_encryption_ncp_ciphers', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'encryption', 'ncp-ciphers']),
    ('set_encryption_ncp_cipher', ('vtun0', 'aes256gcm'), 'set', ['interfaces', 'openvpn', 'vtun0', 'encryption', 'ncp-ciphers', 'aes256gcm']),
]

V15_ONLY_CASES = [
    ('delete_encryption_data_cipher', ('vtun0', 'aes256gcm'), 'delete', ['interfaces', 'openvpn', 'vtun0', 'encryption', 'data-ciphers', 'aes256gcm']),
    ('delete_encryption_data_ciphers', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'encryption', 'data-ciphers']),
    ('delete_encryption_data_ciphers_fallback', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'encryption', 'data-ciphers-fallback']),
    ('delete_ip_version', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ip-version']),
    ('delete_ipv6_address_interface_identifier', ('vtun0',), 'delete', ['interfaces', 'openvpn', 'vtun0', 'ipv6', 'address', 'interface-identifier']),
    ('set_encryption_data_cipher', ('vtun0', 'aes256gcm'), 'set', ['interfaces', 'openvpn', 'vtun0', 'encryption', 'data-ciphers', 'aes256gcm']),
    ('set_encryption_data_ciphers_fallback', ('vtun0', 'aes256'), 'set', ['interfaces', 'openvpn', 'vtun0', 'encryption', 'data-ciphers-fallback', 'aes256']),
    ('set_ip_version', ('vtun0', 'dual-stack'), 'set', ['interfaces', 'openvpn', 'vtun0', 'ip-version', 'dual-stack']),
    ('set_ipv6_address_interface_identifier', ('vtun0', '::1:2'), 'set', ['interfaces', 'openvpn', 'vtun0', 'ipv6', 'address', 'interface-identifier', '::1:2']),
]


@pytest.mark.parametrize("method, args, op, expected_path", COMMON_CASES)
@pytest.mark.parametrize("version", VERSIONS)
def test_openvpn_common_paths(method, args, op, expected_path, version):
    _run(version, method, args, op, expected_path)


@pytest.mark.parametrize("method, args, op, expected_path", V14_ONLY_CASES)
def test_openvpn_v1_4_only_paths(method, args, op, expected_path):
    _run("1.4.3", method, args, op, expected_path)


@pytest.mark.parametrize("method, args, op, expected_path", V15_ONLY_CASES)
def test_openvpn_v1_5_only_paths(method, args, op, expected_path):
    _run(ROLLING, method, args, op, expected_path)


@pytest.mark.parametrize("method, args, op, expected_path", V15_ONLY_CASES)
def test_openvpn_v1_5_only_ops_are_refused_on_1_4(method, args, op, expected_path):
    builder = OpenvpnInterfaceBuilderMixin(version="1.4.3")
    with pytest.raises(ValueError, match="not supported on this device"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


@pytest.mark.parametrize("method, args, op, expected_path", V14_ONLY_CASES)
def test_openvpn_v1_4_only_ops_are_refused_on_rolling(method, args, op, expected_path):
    builder = OpenvpnInterfaceBuilderMixin(version=ROLLING)
    with pytest.raises(ValueError, match="not supported on this device"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def _ops(version=ROLLING):
    return {
        name: member
        for name, member in inspect.getmembers(OpenvpnInterfaceBuilderMixin(version), inspect.ismethod)
        if name.startswith(("set_", "delete_", "create_"))
    }


def test_every_builder_op_has_a_golden_row():
    covered = [row[0] for row in COMMON_CASES + V14_ONLY_CASES + V15_ONLY_CASES]
    assert len(covered) == len(set(covered))
    assert set(_ops()) == set(covered)


def test_every_op_takes_the_interface_first_and_has_a_docstring():
    """The shared interface batch binds the request's interface to the first parameter."""
    for name, member in _ops().items():
        assert list(inspect.signature(member).parameters)[0] == "interface", name
        assert (member.__doc__ or "").strip(), name


def test_ncp_and_data_ciphers_are_two_leaves():
    """Beta sent one op name to ``ncp-ciphers`` on 1.4 and ``data-ciphers`` on 1.5."""
    rows = {row[0]: row[3] for row in V14_ONLY_CASES + V15_ONLY_CASES}
    assert rows["set_encryption_ncp_cipher"][-2] == "ncp-ciphers"
    assert rows["set_encryption_data_cipher"][-2] == "data-ciphers"
    assert {row[0] for row in V14_ONLY_CASES} == {
        "set_encryption_ncp_cipher", "delete_encryption_ncp_cipher", "delete_encryption_ncp_ciphers",
    }


def test_adjust_mss_is_one_value_leaf():
    """``clamp-mss-to-pmtu`` is a value of ``adjust-mss``, not a second op."""
    for name in ("set_ip_adjust_mss_clamp_to_pmtu", "set_ipv6_adjust_mss_clamp_to_pmtu"):
        assert name not in _ops()
    _run("1.4.3", "set_ipv6_adjust_mss", ("vtun0", "clamp-mss-to-pmtu"), "set",
         ["interfaces", "openvpn", "vtun0", "ipv6", "adjust-mss", "clamp-mss-to-pmtu"])


def test_replace_default_route_local_takes_a_value():
    """``local`` is ``type: txt`` on both labs: ``set ... local`` alone is refused."""
    assert list(inspect.signature(_ops()["set_replace_default_route_local"]).parameters) == ["interface", "value"]


# (per-value delete, node delete) of every ``multi:`` leaf
MULTI_LEAVES = [
    ("delete_openvpn_option", "delete_openvpn_options"),
    ("delete_remote_address", "delete_remote_addresses"),
    ("delete_remote_host", "delete_remote_hosts"),
    ("delete_tls_ca_certificate", "delete_tls_ca_certificates"),
    ("delete_tls_peer_fingerprint", "delete_tls_peer_fingerprints"),
    ("delete_server_subnet", "delete_server_subnets"),
    ("delete_server_name_server", "delete_server_name_servers"),
    ("delete_server_client_ip", "delete_server_client_ips"),
    ("delete_server_client_push_route", "delete_server_client_push_routes"),
    ("delete_server_client_subnet", "delete_server_client_subnets"),
    ("delete_ipv6_address_eui64", "delete_ipv6_address_eui64s"),
    ("delete_encryption_ncp_cipher", "delete_encryption_ncp_ciphers"),
    ("delete_encryption_data_cipher", "delete_encryption_data_ciphers"),
]


@pytest.mark.parametrize("one, every", MULTI_LEAVES)
def test_every_multi_leaf_has_a_value_delete_and_a_node_delete(one, every):
    rows = {row[0]: row for row in COMMON_CASES + V14_ONLY_CASES + V15_ONLY_CASES}
    _name, value_args, op, value_path = rows[one]
    _name, node_args, node_op, node_path = rows[every]
    assert op == node_op == "delete"
    # The per-value delete ends in the value; the node delete is the same path without it.
    assert value_path == node_path + [value_args[-1]]
    assert len(value_args) == len(node_args) + 1


# op -> the parameters after ``interface``; the colon-packed batch value keeps
# colons only in the last one, so the IPv6-capable parameter is last.
COLON_SAFE_SIGNATURES = {
    "set_server_push_route_metric": ["metric", "route"],
    "delete_server_push_route_metric": ["route"],
    "set_local_address_subnet_mask": ["mask", "address"],
    "delete_local_address_subnet_mask": ["address"],
    "set_server_client_ip": ["client", "ip"],
    "delete_server_client_ip": ["client", "ip"],
    "set_server_client_push_route": ["client", "route"],
    "delete_server_client_push_route": ["client", "route"],
    "set_server_client_subnet": ["client", "subnet"],
    "delete_server_client_subnet": ["client", "subnet"],
}


@pytest.mark.parametrize("name, params", sorted(COLON_SAFE_SIGNATURES.items()))
def test_two_value_ops_take_the_ipv6_capable_value_last(name, params):
    assert list(inspect.signature(_ops()[name]).parameters)[1:] == params


SECTION_DELETES = {
    "delete_authentication": ["authentication"],
    "delete_encryption": ["encryption"],
    "delete_keep_alive": ["keep-alive"],
    "delete_mirror": ["mirror"],
    "delete_offload": ["offload"],
    "delete_replace_default_route": ["replace-default-route"],
    "delete_tls": ["tls"],
    "delete_server": ["server"],
    "delete_server_bridge": ["server", "bridge"],
    "delete_server_client_ip_pool": ["server", "client-ip-pool"],
    "delete_server_client_ipv6_pool": ["server", "client-ipv6-pool"],
    "delete_server_mfa": ["server", "mfa"],
    "delete_server_mfa_totp": ["server", "mfa", "totp"],
    "delete_ip_settings": ["ip"],
    "delete_ipv6_settings": ["ipv6"],
    "delete_ipv6_address": ["ipv6", "address"],
}


@pytest.mark.parametrize("name, words", sorted(SECTION_DELETES.items()))
@pytest.mark.parametrize("version", VERSIONS)
def test_every_plain_container_has_a_section_delete(name, words, version):
    _run(version, name, ("vtun0",), "delete", ["interfaces", "openvpn", "vtun0", *words])


@pytest.mark.parametrize("name, words", [
    ("set_replace_default_route", ["replace-default-route"]),
    ("set_server_mfa_totp", ["server", "mfa", "totp"]),
])
def test_bare_node_sets(name, words):
    _run("1.4.3", name, ("vtun0",), "set", ["interfaces", "openvpn", "vtun0", *words])
