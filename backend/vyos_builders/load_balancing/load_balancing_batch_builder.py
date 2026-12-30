from typing import Any, Dict, List, cast
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.load_balancing.load_balancing import LoadBalancingMapper
from vyos_builders.base import BatchBuilder


class LoadBalancingBatchBuilder(BatchBuilder):
    """
    Batch builder for load-balancing configuration.

    Entity types addressed by item_name in batch request:
      - Reverse proxy backend: item_name = backend name
      - Reverse proxy service: item_name = service name
      - WAN interface health:  item_name = interface name
      - WAN rule:              item_name = rule number (string)
      - Globals / timeout:     item_name = "" (ignored)

    The batch router splits an op's value on "|" into the parameters after
    the item name ("server_name|address" for set_rp_backend_server_address).
    """

    def __init__(self, version: str):
        super().__init__(version)
        self.mapper_key = "load_balancing"
        self.mappers = {self.mapper_key: CommandMapperRegistry.get_mapper(self.mapper_key, version)}

    def _m(self) -> LoadBalancingMapper:
        return cast(LoadBalancingMapper, self.mappers[self.mapper_key])

    def _versioned_path(self, node: str, method: str, *args: Any) -> List[str]:
        """Path for a leaf only one VyOS version has; ValueError elsewhere."""
        mapper = self._m()
        mapper.require_node(node)
        return getattr(mapper, method)(*args)

    # =========================================================================
    # Reverse Proxy — Global Parameters  (item_name ignored)
    # =========================================================================

    def set_rp_global_max_connections(self, _name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_global_max_connections_path(value))

    def delete_rp_global_max_connections(self, _name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_global_params_path() + ["max-connections"])

    def set_rp_global_ssl_bind_cipher(self, _name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_global_ssl_bind_cipher_path(value))

    def delete_rp_global_ssl_bind_cipher(self, _name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_global_ssl_bind_cipher_path(value))

    def delete_rp_global_ssl_bind_ciphers(self, _name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_global_params_path() + ["ssl-bind-ciphers"])

    def set_rp_global_tls_version_min(self, _name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_global_tls_version_min_path(value))

    def delete_rp_global_tls_version_min(self, _name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_global_params_path() + ["tls-version-min"])

    def set_rp_global_logging_facility_level(
        self, _name: str, facility: str, level: str
    ) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_global_logging_facility_level_path(facility, level))

    def delete_rp_global_logging_facility(self, _name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_global_logging_facility_path(value))

    # =========================================================================
    # Reverse Proxy — Global Timeouts  (item_name ignored)
    # =========================================================================

    def set_rp_timeout_check(self, _name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._versioned_path("timeout", "get_rp_timeout_check_path", value))

    def delete_rp_timeout_check(self, _name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._versioned_path("timeout", "get_rp_timeout_check_delete_path"))

    def set_rp_timeout_client(self, _name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._versioned_path("timeout", "get_rp_timeout_client_path", value))

    def delete_rp_timeout_client(self, _name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._versioned_path("timeout", "get_rp_timeout_client_delete_path"))

    def set_rp_timeout_connect(self, _name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._versioned_path("timeout", "get_rp_timeout_connect_path", value))

    def delete_rp_timeout_connect(self, _name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._versioned_path("timeout", "get_rp_timeout_connect_delete_path"))

    def set_rp_timeout_server(self, _name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._versioned_path("timeout", "get_rp_timeout_server_path", value))

    def delete_rp_timeout_server(self, _name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._versioned_path("timeout", "get_rp_timeout_server_delete_path"))

    # =========================================================================
    # Reverse Proxy — VRF  (item_name ignored)
    # =========================================================================

    def set_rp_vrf(self, _name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_vrf_path(value))

    def delete_rp_vrf(self, _name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_base() + ["vrf"])

    # =========================================================================
    # Reverse Proxy — Backend  (item_name = backend name)
    # =========================================================================

    def create_rp_backend(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_path(name))

    def delete_rp_backend(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_path(name))

    def set_rp_backend_description(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_description_path(name, value))

    def delete_rp_backend_description(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_path(name) + ["description"])

    def set_rp_backend_balance(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_balance_path(name, value))

    def delete_rp_backend_balance(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_path(name) + ["balance"])

    def set_rp_backend_mode(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_mode_path(name, value))

    def delete_rp_backend_mode(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_path(name) + ["mode"])

    def set_rp_backend_health_check(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_health_check_path(name, value))

    def delete_rp_backend_health_check(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_path(name) + ["health-check"])

    def set_rp_backend_http_check_method(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_http_check_method_path(name, value))

    def set_rp_backend_http_check_uri(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_http_check_uri_path(name, value))

    def set_rp_backend_http_check_expect_status(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_http_check_expect_status_path(name, value))

    def set_rp_backend_http_check_expect_string(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_http_check_expect_string_path(name, value))

    def delete_rp_backend_http_check(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_http_check_path(name))

    def set_rp_backend_http_response_header(self, name: str, header: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_http_response_header_path(name, header, value))

    def delete_rp_backend_http_response_header(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_http_response_header_key_path(name, value))

    def set_rp_backend_logging_facility_level(
        self, name: str, facility: str, level: str
    ) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_logging_facility_level_path(name, facility, level))

    def delete_rp_backend_logging_facility(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_logging_facility_path(name, value))

    def set_rp_backend_ssl_ca_certificate(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_ssl_ca_certificate_path(name, value))

    def delete_rp_backend_ssl_ca_certificate(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_ssl_path(name) + ["ca-certificate"])

    def set_rp_backend_ssl_no_verify(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_ssl_no_verify_path(name))

    def delete_rp_backend_ssl_no_verify(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_ssl_no_verify_path(name))

    def delete_rp_backend_ssl(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_ssl_path(name))

    def set_rp_backend_timeout_check(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_timeout_check_path(name, value))

    def delete_rp_backend_timeout_check(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_path(name) + ["timeout", "check"])

    def set_rp_backend_timeout_connect(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_timeout_connect_path(name, value))

    def delete_rp_backend_timeout_connect(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_path(name) + ["timeout", "connect"])

    def set_rp_backend_timeout_server(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_timeout_server_path(name, value))

    def delete_rp_backend_timeout_server(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_path(name) + ["timeout", "server"])

    # Backend Servers  (value = server name)

    def create_rp_backend_server(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_server_path(name, value))

    def delete_rp_backend_server(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_server_path(name, value))

    def set_rp_backend_server_address(self, name: str, server_name: str, address: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_server_address_path(name, server_name, address))

    def set_rp_backend_server_port(self, name: str, server_name: str, port: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_server_port_path(name, server_name, port))

    def delete_rp_backend_server_port(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_server_path(name, value) + ["port"])

    def set_rp_backend_server_backup(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_server_backup_path(name, value))

    def delete_rp_backend_server_backup(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_server_backup_path(name, value))

    def set_rp_backend_server_check(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_server_check_path(name, value))

    def delete_rp_backend_server_check(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_server_check_path(name, value))

    def set_rp_backend_server_check_port(self, name: str, server_name: str, port: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._versioned_path(
            "server check port", "get_rp_backend_server_check_port_path", name, server_name, port))

    def delete_rp_backend_server_check_port(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._versioned_path(
            "server check port", "get_rp_backend_server_check_port_delete_path", name, value))

    def set_rp_backend_server_send_proxy(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_server_send_proxy_path(name, value))

    def delete_rp_backend_server_send_proxy(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_server_send_proxy_path(name, value))

    def set_rp_backend_server_send_proxy_v2(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_server_send_proxy_v2_path(name, value))

    def delete_rp_backend_server_send_proxy_v2(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_server_send_proxy_v2_path(name, value))

    # Backend Rules  (value = rule id)

    def create_rp_backend_rule(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_rule_path(name, value))

    def delete_rp_backend_rule(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_rule_path(name, value))

    def set_rp_backend_rule_domain_name(self, name: str, rule_id: str, domain: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_rule_domain_name_path(name, rule_id, domain))

    def delete_rp_backend_rule_domain_name(self, name: str, rule_id: str, domain: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_rule_domain_name_path(name, rule_id, domain))

    def set_rp_backend_rule_wildcard_domain(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        """value is the rule id. wildcard-domain is a presence node."""
        return self.add_set(self._versioned_path(
            "wildcard-domain", "get_rp_backend_rule_wildcard_domain_path", name, value))

    def delete_rp_backend_rule_wildcard_domain(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._versioned_path(
            "wildcard-domain", "get_rp_backend_rule_wildcard_domain_path", name, value))

    def set_rp_backend_rule_ssl(self, name: str, rule_id: str, ssl_option: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_rule_ssl_path(name, rule_id, ssl_option))

    def delete_rp_backend_rule_ssl(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_rule_path(name, value) + ["ssl"])

    def set_rp_backend_rule_url_path_begin(self, name: str, rule_id: str, path: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_rule_url_path_begin_path(name, rule_id, path))

    def set_rp_backend_rule_url_path_end(self, name: str, rule_id: str, path: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_rule_url_path_end_path(name, rule_id, path))

    def set_rp_backend_rule_url_path_exact(self, name: str, rule_id: str, path: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_rule_url_path_exact_path(name, rule_id, path))

    def delete_rp_backend_rule_url_path(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_rule_url_path_path(name, value))

    def set_rp_backend_rule_set_redirect_location(
        self, name: str, rule_id: str, url: str
    ) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_rule_set_redirect_location_path(name, rule_id, url))

    def set_rp_backend_rule_set_server(self, name: str, rule_id: str, server_name: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_backend_rule_set_server_path(name, rule_id, server_name))

    def delete_rp_backend_rule_set(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_backend_rule_set_path(name, value))

    # =========================================================================
    # Reverse Proxy — Service  (item_name = service name)
    # =========================================================================

    def create_rp_service(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_service_path(name))

    def delete_rp_service(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_service_path(name))

    def set_rp_service_description(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_service_description_path(name, value))

    def delete_rp_service_description(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_service_path(name) + ["description"])

    def set_rp_service_mode(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_service_mode_path(name, value))

    def delete_rp_service_mode(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_service_path(name) + ["mode"])

    def set_rp_service_port(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_service_port_path(name, value))

    def delete_rp_service_port(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_service_path(name) + ["port"])

    def set_rp_service_backend(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_service_backend_path(name, value))

    def delete_rp_service_backend(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_service_backend_path(name, value))

    def set_rp_service_redirect_http_to_https(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_service_redirect_http_to_https_path(name))

    def delete_rp_service_redirect_http_to_https(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_service_redirect_http_to_https_path(name))

    def set_rp_service_ssl_certificate(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_service_ssl_certificate_path(name, value))

    def delete_rp_service_ssl_certificate(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_service_ssl_certificate_path(name, value))

    def delete_rp_service_ssl(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_service_ssl_path(name))

    def set_rp_service_listen_address(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_service_listen_address_path(name, value))

    def delete_rp_service_listen_address(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_service_listen_address_path(name, value))

    def set_rp_service_listen_address_accept_proxy(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        """value = address. accept-proxy is a presence node under that address."""
        return self.add_set(self._versioned_path(
            "listen-address accept-proxy", "get_rp_service_listen_address_accept_proxy_path", name, value))

    def delete_rp_service_listen_address_accept_proxy(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._versioned_path(
            "listen-address accept-proxy", "get_rp_service_listen_address_accept_proxy_path", name, value))

    def set_rp_service_http_response_header(self, name: str, header: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_service_http_response_header_path(name, header, value))

    def delete_rp_service_http_response_header(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_service_http_response_header_key_path(name, value))

    def set_rp_service_logging_facility_level(
        self, name: str, facility: str, level: str
    ) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_service_logging_facility_level_path(name, facility, level))

    def delete_rp_service_logging_facility(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_service_logging_facility_path(name, value))

    def set_rp_service_tcp_request_inspect_delay(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_service_tcp_request_inspect_delay_path(name, value))

    def delete_rp_service_tcp_request(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_service_tcp_request_path(name))

    def set_rp_service_timeout_client(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._versioned_path(
            "service timeout", "get_rp_service_timeout_client_path", name, value))

    def delete_rp_service_timeout(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._versioned_path("service timeout", "get_rp_service_timeout_path", name))

    # Service http-compression

    def set_rp_service_http_compression_algorithm(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._versioned_path(
            "http-compression", "get_rp_service_http_compression_algorithm_path", name, value))

    def delete_rp_service_http_compression_algorithm(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._versioned_path(
            "http-compression", "get_rp_service_http_compression_algorithm_delete_path", name))

    def set_rp_service_http_compression_mime_type(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._versioned_path(
            "http-compression", "get_rp_service_http_compression_mime_type_path", name, value))

    def delete_rp_service_http_compression_mime_type(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._versioned_path(
            "http-compression", "get_rp_service_http_compression_mime_type_path", name, value))

    def delete_rp_service_http_compression(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._versioned_path(
            "http-compression", "get_rp_service_http_compression_path", name))

    # Service Rules  (value = rule id)

    def create_rp_service_rule(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_service_rule_path(name, value))

    def delete_rp_service_rule(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_service_rule_path(name, value))

    def set_rp_service_rule_domain_name(self, name: str, rule_id: str, domain: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_service_rule_domain_name_path(name, rule_id, domain))

    def delete_rp_service_rule_domain_name(self, name: str, rule_id: str, domain: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_service_rule_domain_name_path(name, rule_id, domain))

    def set_rp_service_rule_wildcard_domain(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        """value is the rule id. wildcard-domain is a presence node."""
        return self.add_set(self._versioned_path(
            "wildcard-domain", "get_rp_service_rule_wildcard_domain_path", name, value))

    def delete_rp_service_rule_wildcard_domain(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._versioned_path(
            "wildcard-domain", "get_rp_service_rule_wildcard_domain_path", name, value))

    def set_rp_service_rule_ssl(self, name: str, rule_id: str, ssl_option: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_service_rule_ssl_path(name, rule_id, ssl_option))

    def delete_rp_service_rule_ssl(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_service_rule_path(name, value) + ["ssl"])

    def set_rp_service_rule_url_path_begin(self, name: str, rule_id: str, path: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_service_rule_url_path_begin_path(name, rule_id, path))

    def set_rp_service_rule_url_path_end(self, name: str, rule_id: str, path: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_service_rule_url_path_end_path(name, rule_id, path))

    def set_rp_service_rule_url_path_exact(self, name: str, rule_id: str, path: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_service_rule_url_path_exact_path(name, rule_id, path))

    def delete_rp_service_rule_url_path(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_service_rule_url_path_path(name, value))

    def set_rp_service_rule_set_backend(
        self, name: str, rule_id: str, backend_name: str
    ) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_service_rule_set_backend_path(name, rule_id, backend_name))

    def set_rp_service_rule_set_redirect_location(
        self, name: str, rule_id: str, url: str
    ) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_rp_service_rule_set_redirect_location_path(name, rule_id, url))

    def delete_rp_service_rule_set(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_rp_service_rule_set_path(name, value))

    # =========================================================================
    # WAN — Global Options  (item_name ignored)
    # =========================================================================

    def set_wan_disable_source_nat(self, _name: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_disable_source_nat_path())

    def delete_wan_disable_source_nat(self, _name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_disable_source_nat_path())

    def set_wan_enable_local_traffic(self, _name: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_enable_local_traffic_path())

    def delete_wan_enable_local_traffic(self, _name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_enable_local_traffic_path())

    def set_wan_flush_connections(self, _name: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_flush_connections_path())

    def delete_wan_flush_connections(self, _name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_flush_connections_path())

    def set_wan_hook(self, _name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_hook_path(value))

    def delete_wan_hook(self, _name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_base() + ["hook"])

    def set_wan_sticky_connections_inbound(self, _name: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_sticky_connections_inbound_path())

    def delete_wan_sticky_connections_inbound(self, _name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_sticky_connections_inbound_path())

    def delete_wan_sticky_connections(self, _name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_sticky_connections_path())

    # =========================================================================
    # WAN — Interface Health  (item_name = interface name)
    # =========================================================================

    def create_wan_interface_health(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_interface_health_path(name))

    def delete_wan_interface_health(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_interface_health_path(name))

    def set_wan_interface_health_nexthop(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_interface_health_nexthop_path(name, value))

    def delete_wan_interface_health_nexthop(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_interface_health_path(name) + ["nexthop"])

    def set_wan_interface_health_failure_count(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_interface_health_failure_count_path(name, value))

    def delete_wan_interface_health_failure_count(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_interface_health_path(name) + ["failure-count"])

    def set_wan_interface_health_success_count(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_interface_health_success_count_path(name, value))

    def delete_wan_interface_health_success_count(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_interface_health_path(name) + ["success-count"])

    def create_wan_interface_health_test(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        """value = test_id"""
        return self.add_set(self._m().get_wan_interface_health_test_path(name, value))

    def delete_wan_interface_health_test(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        """value = test_id"""
        return self.add_delete(self._m().get_wan_interface_health_test_path(name, value))

    def set_wan_interface_health_test_type(self, name: str, test_id: str, test_type: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_interface_health_test_type_path(name, test_id, test_type))

    def set_wan_interface_health_test_target(
        self, name: str, test_id: str, target_ip: str
    ) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_interface_health_test_target_path(name, test_id, target_ip))

    def set_wan_interface_health_test_resp_time(
        self, name: str, test_id: str, seconds: str
    ) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_interface_health_test_resp_time_path(name, test_id, seconds))

    def set_wan_interface_health_test_ttl_limit(
        self, name: str, test_id: str, limit: str
    ) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_interface_health_test_ttl_limit_path(name, test_id, limit))

    def set_wan_interface_health_test_script(
        self, name: str, test_id: str, script_path: str
    ) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_interface_health_test_script_path(name, test_id, script_path))

    # =========================================================================
    # WAN — Rules  (item_name = rule_id)
    # =========================================================================

    def create_wan_rule(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_rule_path(name))

    def delete_wan_rule(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_rule_path(name))

    def set_wan_rule_description(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_rule_description_path(name, value))

    def delete_wan_rule_description(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_rule_path(name) + ["description"])

    def set_wan_rule_inbound_interface(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_rule_inbound_interface_path(name, value))

    def delete_wan_rule_inbound_interface(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_rule_path(name) + ["inbound-interface"])

    def set_wan_rule_exclude(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_rule_exclude_path(name))

    def delete_wan_rule_exclude(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_rule_exclude_path(name))

    def set_wan_rule_failover(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_rule_failover_path(name))

    def delete_wan_rule_failover(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_rule_failover_path(name))

    def set_wan_rule_per_packet_balancing(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_rule_per_packet_balancing_path(name))

    def delete_wan_rule_per_packet_balancing(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_rule_per_packet_balancing_path(name))

    def set_wan_rule_protocol(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_rule_protocol_path(name, value))

    def delete_wan_rule_protocol(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_rule_path(name) + ["protocol"])

    def set_wan_rule_interface(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        """value = interface name (creates interface entry without weight)"""
        return self.add_set(self._m().get_wan_rule_interface_path(name, value))

    def delete_wan_rule_interface(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_rule_interface_path(name, value))

    def set_wan_rule_interface_weight(self, name: str, interface: str, weight: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_rule_interface_weight_path(name, interface, weight))

    def set_wan_rule_limit_burst(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_rule_limit_burst_path(name, value))

    def set_wan_rule_limit_period(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_rule_limit_period_path(name, value))

    def set_wan_rule_limit_rate(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_rule_limit_rate_path(name, value))

    def set_wan_rule_limit_threshold(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_rule_limit_threshold_path(name, value))

    def delete_wan_rule_limit(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_rule_limit_path(name))

    def set_wan_rule_source_address(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_rule_source_address_path(name, value))

    def delete_wan_rule_source_address(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_rule_source_path(name) + ["address"])

    def set_wan_rule_source_port(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_rule_source_port_path(name, value))

    def delete_wan_rule_source_port(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_rule_source_path(name) + ["port"])

    def delete_wan_rule_source(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_rule_source_path(name))

    def set_wan_rule_destination_address(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_rule_destination_address_path(name, value))

    def delete_wan_rule_destination_address(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_rule_destination_path(name) + ["address"])

    def set_wan_rule_destination_port(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._m().get_wan_rule_destination_port_path(name, value))

    def delete_wan_rule_destination_port(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_rule_destination_path(name) + ["port"])

    def delete_wan_rule_destination(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._m().get_wan_rule_destination_path(name))

    def set_wan_rule_source_group_address(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._versioned_path(
            "wan rule group", "get_wan_rule_source_group_address_path", name, value))

    def set_wan_rule_source_group_network(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._versioned_path(
            "wan rule group", "get_wan_rule_source_group_network_path", name, value))

    def set_wan_rule_source_group_domain(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._versioned_path(
            "wan rule group", "get_wan_rule_source_group_domain_path", name, value))

    def set_wan_rule_source_group_port(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._versioned_path(
            "wan rule group", "get_wan_rule_source_group_port_path", name, value))

    def set_wan_rule_destination_group_address(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._versioned_path(
            "wan rule group", "get_wan_rule_destination_group_address_path", name, value))

    def set_wan_rule_destination_group_network(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._versioned_path(
            "wan rule group", "get_wan_rule_destination_group_network_path", name, value))

    def set_wan_rule_destination_group_domain(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._versioned_path(
            "wan rule group", "get_wan_rule_destination_group_domain_path", name, value))

    def set_wan_rule_destination_group_port(self, name: str, value: str) -> "LoadBalancingBatchBuilder":
        return self.add_set(self._versioned_path(
            "wan rule group", "get_wan_rule_destination_group_port_path", name, value))

    def delete_wan_rule_source_group(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._versioned_path(
            "wan rule group", "get_wan_rule_source_group_delete_path", name))

    def delete_wan_rule_destination_group(self, name: str) -> "LoadBalancingBatchBuilder":
        return self.add_delete(self._versioned_path(
            "wan rule group", "get_wan_rule_destination_group_delete_path", name))

    # =========================================================================
    # Capabilities
    # =========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        m = self._m()
        nodes = m.versioned_nodes()
        return {
            "version": self.version,
            "rp_key": m.rp_section(),
            "features": {
                "reverse_proxy": {
                    "supported": True,
                    "description": "HAProxy-based reverse proxy / load balancer",
                },
                "wan": {
                    "supported": True,
                    "description": "WAN load balancing with policy-based routing",
                },
                "http_compression": {
                    "supported": "http-compression" in nodes,
                    "description": "HTTP response compression on services",
                },
                "server_check_port": {
                    "supported": "server check port" in nodes,
                    "description": "Separate health check port per backend server",
                },
                "listen_address_accept_proxy": {
                    "supported": "listen-address accept-proxy" in nodes,
                    "description": "Accept PROXY protocol per listen address",
                },
                "backend_rule_wildcard_domain": {
                    "supported": "wildcard-domain" in nodes,
                    "description": "Match subdomains of the rule domain names",
                },
                "wan_rule_groups": {
                    "supported": "wan rule group" in nodes,
                    "description": "Firewall group matching in WAN rules",
                },
                "global_timeout": {
                    "supported": "timeout" in nodes,
                    "description": "Global HAProxy timeouts",
                },
                "service_timeout": {
                    "supported": "service timeout" in nodes,
                    "description": "Per-service client timeout",
                },
            },
            "ranges": m.ranges(),
        }
