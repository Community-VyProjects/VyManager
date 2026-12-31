"""
L2TP VPN Batch Builder

Batch operations for ``vpn l2tp remote-access``. The batch router binds the
first parameter to ``item_name`` (a username, a pool name, or a placeholder
for global settings) and splits ``value`` on ``|`` for the rest.
"""

from typing import Any, Dict, List, cast
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.l2tp.l2tp import L2TPMapper
from vyos_builders.base import BatchBuilder


class L2TPBatchBuilder(BatchBuilder):
    """Complete batch builder for L2TP VPN operations."""

    def __init__(self, version: str):
        super().__init__(version)
        self.mapper_key = "l2tp"
        self.mappers = {self.mapper_key: CommandMapperRegistry.get_mapper(self.mapper_key, version)}

    def _m(self) -> L2TPMapper:
        return cast(L2TPMapper, self.mappers[self.mapper_key])

    def _versioned_path(self, node: str, method: str, *args: Any) -> List[str]:
        """Path for a leaf only one VyOS version has; ValueError elsewhere."""
        mapper = self._m()
        mapper.require_node(node)
        return getattr(mapper, method)(*args)

    # ========================================================================
    # General Settings
    # ========================================================================

    def set_description(self, _unused: str, description: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_description_path(description))

    def delete_description(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_description_delete_path())

    def set_gateway_address(self, _unused: str, address: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_gateway_address_path(address))

    def delete_gateway_address(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_gateway_address_delete_path())

    def set_outside_address(self, _unused: str, address: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_outside_address_path(address))

    def delete_outside_address(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_outside_address_delete_path())

    def set_mtu(self, _unused: str, mtu: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_mtu_path(mtu))

    def delete_mtu(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_mtu_delete_path())

    def set_name_server(self, _unused: str, server: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_name_server_path(server))

    def delete_name_server(self, _unused: str, server: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_name_server_delete_path(server))

    def set_wins_server(self, _unused: str, server: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_wins_server_path(server))

    def delete_wins_server(self, _unused: str, server: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_wins_server_delete_path(server))

    def set_max_concurrent_sessions(self, _unused: str, value: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_max_concurrent_sessions_path(value))

    def delete_max_concurrent_sessions(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_max_concurrent_sessions_delete_path())

    def set_thread_count(self, _unused: str, value: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_thread_count_path(value))

    def delete_thread_count(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_thread_count_delete_path())

    def set_default_pool(self, _unused: str, pool: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_default_pool_path(pool))

    def delete_default_pool(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_default_pool_delete_path())

    def set_default_ipv6_pool(self, _unused: str, pool: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_default_ipv6_pool_path(pool))

    def delete_default_ipv6_pool(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_default_ipv6_pool_delete_path())

    # ========================================================================
    # Authentication
    # ========================================================================

    def set_auth_mode(self, _unused: str, mode: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_auth_mode_path(mode))

    def delete_auth_mode(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_auth_mode_delete_path())

    def set_auth_protocols(self, _unused: str, protocol: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_auth_protocols_path(protocol))

    def delete_auth_protocols(self, _unused: str, protocol: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_auth_protocols_delete_path(protocol))

    # Local users
    def create_local_user(self, username: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_local_user_path(username))

    def set_local_user_password(self, username: str, password: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_local_user_password_path(username, password))

    def set_local_user_disable(self, username: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_local_user_disable_path(username))

    def delete_local_user_disable(self, username: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_local_user_disable_path(username))

    def set_local_user_static_ip(self, username: str, ip: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_local_user_static_ip_path(username, ip))

    def delete_local_user_static_ip(self, username: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_local_user_static_ip_delete_path(username))

    def set_local_user_rate_limit_download(self, username: str, value: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_local_user_rate_limit_download_path(username, value))

    def delete_local_user_rate_limit_download(self, username: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_local_user_rate_limit_download_delete_path(username))

    def set_local_user_rate_limit_upload(self, username: str, value: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_local_user_rate_limit_upload_path(username, value))

    def delete_local_user_rate_limit_upload(self, username: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_local_user_rate_limit_upload_delete_path(username))

    def delete_local_user_rate_limit(self, username: str) -> "L2TPBatchBuilder":
        """Clear both directions: verify rejects a rate-limit with only one."""
        return self.add_delete(self._m().get_local_user_rate_limit_delete_path(username))

    def delete_local_user(self, username: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_local_user_delete_path(username))

    # RADIUS
    def create_radius_server(self, _unused: str, server: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_server_path(server))

    def set_radius_server_key(self, _unused: str, server: str, key: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_server_key_path(server, key))

    def set_radius_server_port(self, _unused: str, server: str, port: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_server_port_path(server, port))

    def delete_radius_server_port(self, _unused: str, server: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_server_port_delete_path(server))

    def set_radius_server_acct_port(self, _unused: str, server: str, port: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_server_acct_port_path(server, port))

    def delete_radius_server_acct_port(self, _unused: str, server: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_server_acct_port_delete_path(server))

    def set_radius_server_priority(self, _unused: str, server: str, priority: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_server_priority_path(server, priority))

    def delete_radius_server_priority(self, _unused: str, server: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_server_priority_delete_path(server))

    def set_radius_server_fail_time(self, _unused: str, server: str, time: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_server_fail_time_path(server, time))

    def delete_radius_server_fail_time(self, _unused: str, server: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_server_fail_time_delete_path(server))

    def set_radius_server_disable(self, _unused: str, server: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_server_disable_path(server))

    def delete_radius_server_disable(self, _unused: str, server: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_server_disable_path(server))

    def set_radius_server_backup(self, _unused: str, server: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_server_backup_path(server))

    def delete_radius_server_backup(self, _unused: str, server: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_server_backup_path(server))

    def set_radius_server_disable_accounting(self, _unused: str, server: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_server_disable_accounting_path(server))

    def delete_radius_server_disable_accounting(self, _unused: str, server: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_server_disable_accounting_path(server))

    def delete_radius_server(self, _unused: str, server: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_server_delete_path(server))

    def set_radius_source_address(self, _unused: str, address: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_source_address_path(address))

    def delete_radius_source_address(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_source_address_delete_path())

    def set_radius_timeout(self, _unused: str, timeout: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_timeout_path(timeout))

    def delete_radius_timeout(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_timeout_delete_path())

    def set_radius_max_try(self, _unused: str, value: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_max_try_path(value))

    def delete_radius_max_try(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_max_try_delete_path())

    def set_radius_nas_identifier(self, _unused: str, identifier: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_nas_identifier_path(identifier))

    def delete_radius_nas_identifier(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_nas_identifier_delete_path())

    def set_radius_nas_ip_address(self, _unused: str, address: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_nas_ip_address_path(address))

    def delete_radius_nas_ip_address(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_nas_ip_address_delete_path())

    def set_radius_preallocate_vif(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_preallocate_vif_path())

    def delete_radius_preallocate_vif(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_preallocate_vif_path())

    def set_radius_accounting_interim_interval(self, _unused: str, interval: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_accounting_interim_interval_path(interval))

    def delete_radius_accounting_interim_interval(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_accounting_interim_interval_delete_path())

    def set_radius_acct_interim_jitter(self, _unused: str, jitter: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_acct_interim_jitter_path(jitter))

    def delete_radius_acct_interim_jitter(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_acct_interim_jitter_delete_path())

    def set_radius_acct_timeout(self, _unused: str, timeout: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_acct_timeout_path(timeout))

    def delete_radius_acct_timeout(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_acct_timeout_delete_path())

    # RADIUS dynamic author
    def set_radius_dae_server(self, _unused: str, server: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_dae_server_path(server))

    def delete_radius_dae_server(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_dae_server_delete_path())

    def set_radius_dae_port(self, _unused: str, port: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_dae_port_path(port))

    def delete_radius_dae_port(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_dae_port_delete_path())

    def set_radius_dae_key(self, _unused: str, key: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_dae_key_path(key))

    def delete_radius_dae_key(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_dae_key_delete_path())

    def delete_radius_dae(self, _unused: str) -> "L2TPBatchBuilder":
        """Clear dynamic-author: deleting its leaves leaves ``dynamic-author {}``."""
        return self.add_delete(self._m().get_radius_dae_delete_path())

    # RADIUS rate limit
    def delete_radius_rate_limit(self, _unused: str) -> "L2TPBatchBuilder":
        """Clear rate-limit: deleting its leaves leaves ``rate-limit {}``."""
        return self.add_delete(self._m().get_radius_rate_limit_delete_path())

    def set_radius_rate_limit_enable(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_rate_limit_enable_path())

    def delete_radius_rate_limit_enable(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_rate_limit_enable_path())

    def set_radius_rate_limit_attribute(self, _unused: str, attribute: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_rate_limit_attribute_path(attribute))

    def delete_radius_rate_limit_attribute(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_rate_limit_attribute_delete_path())

    def set_radius_rate_limit_vendor(self, _unused: str, vendor: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_rate_limit_vendor_path(vendor))

    def delete_radius_rate_limit_vendor(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_rate_limit_vendor_delete_path())

    def set_radius_rate_limit_multiplier(self, _unused: str, multiplier: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_radius_rate_limit_multiplier_path(multiplier))

    def delete_radius_rate_limit_multiplier(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_radius_rate_limit_multiplier_delete_path())

    # ========================================================================
    # IPSec Settings
    # ========================================================================

    def delete_ipsec_settings(self, _unused: str) -> "L2TPBatchBuilder":
        """Drop IPsec: a present ``ipsec-settings`` needs an authentication mode."""
        return self.add_delete(self._m().get_ipsec_settings_delete_path())

    def set_ipsec_auth_mode(self, _unused: str, mode: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_ipsec_auth_mode_path(mode))

    def delete_ipsec_auth_mode(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ipsec_auth_mode_delete_path())

    def set_ipsec_psk(self, _unused: str, secret: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_ipsec_psk_path(secret))

    def delete_ipsec_psk(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ipsec_psk_delete_path())

    def set_ipsec_x509_ca_certificate(self, _unused: str, cert: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_ipsec_x509_ca_certificate_path(cert))

    def delete_ipsec_x509_ca_certificate(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ipsec_x509_ca_certificate_delete_path())

    def delete_ipsec_x509_ca_certificate_value(self, _unused: str, cert: str) -> "L2TPBatchBuilder":
        """Remove one CA: ``ca-certificate`` is ``multi:``."""
        return self.add_delete(self._m().get_ipsec_x509_ca_certificate_value_delete_path(cert))

    def delete_ipsec_x509(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ipsec_x509_delete_path())

    def set_ipsec_x509_certificate(self, _unused: str, cert: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_ipsec_x509_certificate_path(cert))

    def delete_ipsec_x509_certificate(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ipsec_x509_certificate_delete_path())

    def set_ipsec_x509_passphrase(self, _unused: str, passphrase: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_ipsec_x509_passphrase_path(passphrase))

    def delete_ipsec_x509_passphrase(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ipsec_x509_passphrase_delete_path())

    def set_ipsec_ike_group(self, _unused: str, group: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_ipsec_ike_group_path(group))

    def delete_ipsec_ike_group(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ipsec_ike_group_delete_path())

    def set_ipsec_esp_group(self, _unused: str, group: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_ipsec_esp_group_path(group))

    def delete_ipsec_esp_group(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ipsec_esp_group_delete_path())

    def set_ipsec_ike_lifetime(self, _unused: str, lifetime: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_ipsec_ike_lifetime_path(lifetime))

    def delete_ipsec_ike_lifetime(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ipsec_ike_lifetime_delete_path())

    def set_ipsec_lifetime(self, _unused: str, lifetime: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_ipsec_lifetime_path(lifetime))

    def delete_ipsec_lifetime(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ipsec_lifetime_delete_path())

    # ========================================================================
    # Client IP Pools
    # ========================================================================

    def create_client_ip_pool(self, pool: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_client_ip_pool_path(pool))

    def set_client_ip_pool_range(self, pool: str, range_val: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_client_ip_pool_range_path(pool, range_val))

    def delete_client_ip_pool_range(self, pool: str) -> "L2TPBatchBuilder":
        """Delete every range of the pool (the whole ``multi:`` leaf)."""
        return self.add_delete(self._m().get_client_ip_pool_range_delete_path(pool))

    def delete_client_ip_pool_range_value(self, pool: str, range_val: str) -> "L2TPBatchBuilder":
        """Delete one range; the pool's other ranges stay."""
        return self.add_delete(self._m().get_client_ip_pool_range_value_delete_path(pool, range_val))

    def set_client_ip_pool_next_pool(self, pool: str, next_pool: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_client_ip_pool_next_pool_path(pool, next_pool))

    def delete_client_ip_pool_next_pool(self, pool: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_client_ip_pool_next_pool_delete_path(pool))

    def delete_client_ip_pool(self, pool: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_client_ip_pool_delete_path(pool))

    # Client IPv6 pools
    def create_client_ipv6_pool(self, pool: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_client_ipv6_pool_path(pool))

    def set_client_ipv6_pool_prefix(self, pool: str, prefix: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_client_ipv6_pool_prefix_path(pool, prefix))

    def set_client_ipv6_pool_prefix_mask(self, pool: str, prefix: str, mask: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_client_ipv6_pool_prefix_mask_path(pool, prefix, mask))

    def delete_client_ipv6_pool_prefix_mask(self, pool: str, prefix: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_client_ipv6_pool_prefix_mask_delete_path(pool, prefix))

    def delete_client_ipv6_pool_prefix(self, pool: str, prefix: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_client_ipv6_pool_prefix_delete_path(pool, prefix))

    def set_client_ipv6_pool_delegate(self, pool: str, prefix: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_client_ipv6_pool_delegate_path(pool, prefix))

    def set_client_ipv6_pool_delegate_prefix(self, pool: str, prefix: str, delegation: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_client_ipv6_pool_delegate_prefix_path(pool, prefix, delegation))

    def delete_client_ipv6_pool_delegate_prefix(self, pool: str, prefix: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_client_ipv6_pool_delegate_prefix_delete_path(pool, prefix))

    def delete_client_ipv6_pool_delegate(self, pool: str, prefix: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_client_ipv6_pool_delegate_delete_path(pool, prefix))

    def delete_client_ipv6_pool(self, pool: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_client_ipv6_pool_delete_path(pool))

    # ========================================================================
    # PPP Options
    # ========================================================================

    def delete_ppp_options(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ppp_options_delete_path())

    def set_ppp_disable_ccp(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_ppp_disable_ccp_path())

    def delete_ppp_disable_ccp(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ppp_disable_ccp_path())

    def set_ppp_interface_cache(self, _unused: str, value: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_ppp_interface_cache_path(value))

    def delete_ppp_interface_cache(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ppp_interface_cache_delete_path())

    def set_ppp_ipv4(self, _unused: str, mode: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_ppp_ipv4_path(mode))

    def delete_ppp_ipv4(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ppp_ipv4_delete_path())

    def set_ppp_ipv6(self, _unused: str, mode: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_ppp_ipv6_path(mode))

    def delete_ppp_ipv6(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ppp_ipv6_delete_path())

    def set_ppp_ipv6_interface_id(self, _unused: str, value: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_ppp_ipv6_interface_id_path(value))

    def delete_ppp_ipv6_interface_id(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ppp_ipv6_interface_id_delete_path())

    def set_ppp_ipv6_peer_interface_id(self, _unused: str, value: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_ppp_ipv6_peer_interface_id_path(value))

    def delete_ppp_ipv6_peer_interface_id(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ppp_ipv6_peer_interface_id_delete_path())

    def set_ppp_ipv6_accept_peer_interface_id(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_ppp_ipv6_accept_peer_interface_id_path())

    def delete_ppp_ipv6_accept_peer_interface_id(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ppp_ipv6_accept_peer_interface_id_path())

    def set_ppp_ipv6_peer_interface_id_secret(self, _unused: str, secret: str) -> "L2TPBatchBuilder":
        return self.add_set(self._versioned_path(
            "ppp_ipv6_peer_interface_id_secret", "get_ppp_ipv6_peer_interface_id_secret_path", secret,
        ))

    def delete_ppp_ipv6_peer_interface_id_secret(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._versioned_path(
            "ppp_ipv6_peer_interface_id_secret", "get_ppp_ipv6_peer_interface_id_secret_delete_path",
        ))

    def set_ppp_mppe(self, _unused: str, mode: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_ppp_mppe_path(mode))

    def delete_ppp_mppe(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ppp_mppe_delete_path())

    def set_ppp_lcp_echo_failure(self, _unused: str, value: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_ppp_lcp_echo_failure_path(value))

    def delete_ppp_lcp_echo_failure(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ppp_lcp_echo_failure_delete_path())

    def set_ppp_lcp_echo_interval(self, _unused: str, value: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_ppp_lcp_echo_interval_path(value))

    def delete_ppp_lcp_echo_interval(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ppp_lcp_echo_interval_delete_path())

    def set_ppp_lcp_echo_timeout(self, _unused: str, value: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_ppp_lcp_echo_timeout_path(value))

    def delete_ppp_lcp_echo_timeout(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ppp_lcp_echo_timeout_delete_path())

    def set_ppp_min_mtu(self, _unused: str, value: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_ppp_min_mtu_path(value))

    def delete_ppp_min_mtu(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ppp_min_mtu_delete_path())

    def set_ppp_mru(self, _unused: str, value: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_ppp_mru_path(value))

    def delete_ppp_mru(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_ppp_mru_delete_path())

    # ========================================================================
    # LNS Settings
    # ========================================================================

    def delete_lns(self, _unused: str) -> "L2TPBatchBuilder":
        """Clear LNS: deleting both leaves leaves ``lns {}``."""
        return self.add_delete(self._m().get_lns_delete_path())

    def set_lns_host_name(self, _unused: str, name: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_lns_host_name_path(name))

    def delete_lns_host_name(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_lns_host_name_delete_path())

    def set_lns_shared_secret(self, _unused: str, secret: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_lns_shared_secret_path(secret))

    def delete_lns_shared_secret(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_lns_shared_secret_delete_path())

    # ========================================================================
    # Limits
    # ========================================================================

    def set_limits(self, _unused: str) -> "L2TPBatchBuilder":
        """Turn limits on without a leaf (a bare node commits)."""
        return self.add_set(self._m().get_limits_path())

    def delete_limits(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_limits_path())

    def set_limits_connection_limit(self, _unused: str, value: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_limits_connection_limit_path(value))

    def delete_limits_connection_limit(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_limits_connection_limit_delete_path())

    def set_limits_burst(self, _unused: str, value: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_limits_burst_path(value))

    def delete_limits_burst(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_limits_burst_delete_path())

    def set_limits_timeout(self, _unused: str, value: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_limits_timeout_path(value))

    def delete_limits_timeout(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_limits_timeout_delete_path())

    # ========================================================================
    # Log
    # ========================================================================

    def set_log_level(self, _unused: str, level: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_log_level_path(level))

    def delete_log_level(self, _unused: str) -> "L2TPBatchBuilder":
        """Delete ``log``: level is its only child, and a leaf delete leaves ``log {}``."""
        return self.add_delete(self._m().get_log_delete_path())

    # ========================================================================
    # Extended Scripts
    # ========================================================================

    def set_extended_scripts(self, _unused: str) -> "L2TPBatchBuilder":
        """Turn extended scripts on without a script (a bare node commits)."""
        return self.add_set(self._m().get_extended_scripts_path())

    def delete_extended_scripts(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_extended_scripts_path())

    def set_extended_scripts_on_change(self, _unused: str, script: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_extended_scripts_on_change_path(script))

    def delete_extended_scripts_on_change(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_extended_scripts_on_change_delete_path())

    def set_extended_scripts_on_down(self, _unused: str, script: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_extended_scripts_on_down_path(script))

    def delete_extended_scripts_on_down(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_extended_scripts_on_down_delete_path())

    def set_extended_scripts_on_pre_up(self, _unused: str, script: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_extended_scripts_on_pre_up_path(script))

    def delete_extended_scripts_on_pre_up(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_extended_scripts_on_pre_up_delete_path())

    def set_extended_scripts_on_up(self, _unused: str, script: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_extended_scripts_on_up_path(script))

    def delete_extended_scripts_on_up(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_extended_scripts_on_up_delete_path())

    # ========================================================================
    # Shaper
    # ========================================================================

    def set_shaper(self, _unused: str) -> "L2TPBatchBuilder":
        """Turn the shaper on without a fwmark (a bare node commits)."""
        return self.add_set(self._m().get_shaper_path())

    def delete_shaper(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_shaper_path())

    def set_shaper_fwmark(self, _unused: str, value: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_shaper_fwmark_path(value))

    def delete_shaper_fwmark(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_shaper_fwmark_delete_path())

    # ========================================================================
    # SNMP
    # ========================================================================

    def set_snmp(self, _unused: str) -> "L2TPBatchBuilder":
        """Turn SNMP on without master-agent (a bare node commits)."""
        return self.add_set(self._m().get_snmp_path())

    def delete_snmp(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_snmp_path())

    def set_snmp_master_agent(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_set(self._m().get_snmp_master_agent_path())

    def delete_snmp_master_agent(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_snmp_master_agent_path())

    # ========================================================================
    # Delete entire L2TP
    # ========================================================================

    def delete_l2tp(self, _unused: str) -> "L2TPBatchBuilder":
        return self.add_delete(self._m().get_delete_all_path())

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        """The version-only leaf flag and value lists, read from the mapper."""
        m = self._m()
        nodes = m.versioned_nodes()
        return {
            "version": self.version,
            "features": {
                "ipv6_peer_interface_id_secret": "ppp_ipv6_peer_interface_id_secret" in nodes,
            },
            "values": {
                "auth_modes": m.auth_modes(),
                "auth_protocols": m.auth_protocols(),
                "ipsec_auth_modes": m.ipsec_auth_modes(),
                "ppp_negotiation_modes": m.ppp_negotiation_modes(),
                "mppe_modes": m.mppe_modes(),
                "ipv6_interface_id_keywords": m.ipv6_interface_id_keywords(),
                "ipv6_peer_interface_id_keywords": m.ipv6_peer_interface_id_keywords(),
                "thread_count_keywords": m.thread_count_keywords(),
                "log_levels": m.log_levels(),
            },
            "ranges": m.ranges(),
        }
