from typing import Any, Dict, FrozenSet, List

from vyos_builders.value_checks import interface_name

from ..base import BaseFeatureMapper

# Numeric bounds from the lab validators; `rp_*` are the leaves of `reverse-proxy` (1.4) and `haproxy` (1.5).
RANGES: Dict[str, Dict[str, int]] = {
    "rp_server_port": {"min": 1, "max": 65535},
    "rp_expect_status": {"min": 200, "max": 399},
    "rp_service_port": {"min": 1, "max": 65535},
    "wan_failure_count": {"min": 1, "max": 10},
    "wan_success_count": {"min": 1, "max": 10},
    "wan_test_id": {"min": 0, "max": 4294967295},
    "wan_rule_id": {"min": 1, "max": 9999},
    "wan_weight": {"min": 1, "max": 255},
    "wan_burst": {"min": 0, "max": 4294967295},
    "wan_rate": {"min": 0, "max": 4294967295},
}


class LoadBalancingMapper(BaseFeatureMapper):
    """Shared load-balancing commands.

    The 1.4 tree is ``load-balancing reverse-proxy``. 1.5 uses ``haproxy``
    and owns leaves that 1.4 does not have. Those path methods live on the
    subclass. WAN is ``load-balancing wan`` on both.
    """

    _rp_key = "reverse-proxy"

    # Leaves only 1.5 has, mapped to the path method the subclass defines.
    _VERSIONED_NODES = {
        "timeout": "get_rp_timeout_base",
        "service timeout": "get_rp_service_timeout_path",
        "http-compression": "get_rp_service_http_compression_path",
        "server check port": "get_rp_backend_server_check_port_path",
        "listen-address accept-proxy": "get_rp_service_listen_address_accept_proxy_path",
        "wildcard-domain": "get_rp_backend_rule_wildcard_domain_path",
        "wan rule group": "get_wan_rule_source_group_address_path",
    }

    def rp_section(self) -> str:
        return self._rp_key

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    def versioned_nodes(self) -> FrozenSet[str]:
        """Version-only leaves this device has.

        Each one is a path method on the version subclass. Capabilities and
        the builder read this set instead of the version string.
        """
        return frozenset(
            node
            for node, method in self._VERSIONED_NODES.items()
            if callable(getattr(self, method, None))
        )

    def require_node(self, node: str) -> None:
        if node not in self.versioned_nodes():
            raise ValueError(f"{node} is not supported on this device")

    # =========================================================================
    # Helper path builders
    # =========================================================================

    def get_rp_base(self) -> List[str]:
        return ["load-balancing", self._rp_key]

    def get_wan_base(self) -> List[str]:
        return ["load-balancing", "wan"]

    # =========================================================================
    # Reverse Proxy — Global Parameters
    # =========================================================================

    def get_rp_global_params_path(self) -> List[str]:
        return self.get_rp_base() + ["global-parameters"]

    def get_rp_global_max_connections_path(self, value: str) -> List[str]:
        return self.get_rp_global_params_path() + ["max-connections", value]

    def get_rp_global_ssl_bind_cipher_path(self, cipher: str) -> List[str]:
        return self.get_rp_global_params_path() + ["ssl-bind-ciphers", cipher]

    def get_rp_global_tls_version_min_path(self, value: str) -> List[str]:
        return self.get_rp_global_params_path() + ["tls-version-min", value]

    def get_rp_global_logging_facility_level_path(self, facility: str, level: str) -> List[str]:
        return self.get_rp_global_params_path() + ["logging", "facility", facility, "level", level]

    def get_rp_global_logging_facility_path(self, facility: str) -> List[str]:
        return self.get_rp_global_params_path() + ["logging", "facility", facility]

    # =========================================================================
    # Reverse Proxy — VRF
    # =========================================================================

    def get_rp_vrf_path(self, value: str) -> List[str]:
        return self.get_rp_base() + ["vrf", value]

    # =========================================================================
    # Reverse Proxy — Backend
    # =========================================================================

    def get_rp_backend_path(self, name: str) -> List[str]:
        return self.get_rp_base() + ["backend", name]

    def get_rp_backend_description_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["description", value]

    def get_rp_backend_balance_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["balance", value]

    def get_rp_backend_mode_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["mode", value]

    def get_rp_backend_health_check_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["health-check", value]

    def get_rp_backend_http_check_method_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["http-check", "method", value]

    def get_rp_backend_http_check_uri_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["http-check", "uri", value]

    def get_rp_backend_http_check_expect_status_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["http-check", "expect", "status", value]

    def get_rp_backend_http_check_expect_string_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["http-check", "expect", "string", value]

    def get_rp_backend_http_check_path(self, name: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["http-check"]

    def get_rp_backend_http_response_header_path(self, name: str, header: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["http-response-headers", header, "value", value]

    def get_rp_backend_http_response_header_key_path(self, name: str, header: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["http-response-headers", header]

    def get_rp_backend_logging_facility_level_path(self, name: str, facility: str, level: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["logging", "facility", facility, "level", level]

    def get_rp_backend_logging_facility_path(self, name: str, facility: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["logging", "facility", facility]

    def get_rp_backend_ssl_ca_certificate_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["ssl", "ca-certificate", value]

    def get_rp_backend_ssl_no_verify_path(self, name: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["ssl", "no-verify"]

    def get_rp_backend_ssl_path(self, name: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["ssl"]

    def get_rp_backend_timeout_check_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["timeout", "check", value]

    def get_rp_backend_timeout_connect_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["timeout", "connect", value]

    def get_rp_backend_timeout_server_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["timeout", "server", value]

    # Backend Servers
    def get_rp_backend_server_path(self, name: str, server: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["server", server]

    def get_rp_backend_server_address_path(self, name: str, server: str, address: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["server", server, "address", address]

    def get_rp_backend_server_port_path(self, name: str, server: str, port: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["server", server, "port", port]

    def get_rp_backend_server_backup_path(self, name: str, server: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["server", server, "backup"]

    def get_rp_backend_server_check_path(self, name: str, server: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["server", server, "check"]

    def get_rp_backend_server_send_proxy_path(self, name: str, server: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["server", server, "send-proxy"]

    def get_rp_backend_server_send_proxy_v2_path(self, name: str, server: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["server", server, "send-proxy-v2"]

    # Backend Rules
    def get_rp_backend_rule_path(self, name: str, rule_id: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["rule", rule_id]

    def get_rp_backend_rule_domain_name_path(self, name: str, rule_id: str, domain: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["rule", rule_id, "domain-name", domain]

    def get_rp_backend_rule_ssl_path(self, name: str, rule_id: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["rule", rule_id, "ssl", value]

    def get_rp_backend_rule_url_path_begin_path(self, name: str, rule_id: str, url: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["rule", rule_id, "url-path", "begin", url]

    def get_rp_backend_rule_url_path_end_path(self, name: str, rule_id: str, url: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["rule", rule_id, "url-path", "end", url]

    def get_rp_backend_rule_url_path_exact_path(self, name: str, rule_id: str, url: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["rule", rule_id, "url-path", "exact", url]

    def get_rp_backend_rule_set_redirect_location_path(self, name: str, rule_id: str, url: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["rule", rule_id, "set", "redirect-location", url]

    def get_rp_backend_rule_set_server_path(self, name: str, rule_id: str, server: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["rule", rule_id, "set", "server", server]

    def get_rp_backend_rule_url_path_path(self, name: str, rule_id: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["rule", rule_id, "url-path"]

    def get_rp_backend_rule_set_path(self, name: str, rule_id: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["rule", rule_id, "set"]

    # =========================================================================
    # Reverse Proxy — Service
    # =========================================================================

    def get_rp_service_path(self, name: str) -> List[str]:
        return self.get_rp_base() + ["service", name]

    def get_rp_service_description_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_service_path(name) + ["description", value]

    def get_rp_service_mode_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_service_path(name) + ["mode", value]

    def get_rp_service_port_path(self, name: str, port: str) -> List[str]:
        return self.get_rp_service_path(name) + ["port", port]

    def get_rp_service_backend_path(self, name: str, backend: str) -> List[str]:
        return self.get_rp_service_path(name) + ["backend", backend]

    def get_rp_service_redirect_http_to_https_path(self, name: str) -> List[str]:
        return self.get_rp_service_path(name) + ["redirect-http-to-https"]

    def get_rp_service_ssl_certificate_path(self, name: str, cert: str) -> List[str]:
        return self.get_rp_service_path(name) + ["ssl", "certificate", cert]

    def get_rp_service_ssl_path(self, name: str) -> List[str]:
        return self.get_rp_service_path(name) + ["ssl"]

    def get_rp_service_http_response_header_path(self, name: str, header: str, value: str) -> List[str]:
        return self.get_rp_service_path(name) + ["http-response-headers", header, "value", value]

    def get_rp_service_http_response_header_key_path(self, name: str, header: str) -> List[str]:
        return self.get_rp_service_path(name) + ["http-response-headers", header]

    def get_rp_service_logging_facility_level_path(self, name: str, facility: str, level: str) -> List[str]:
        return self.get_rp_service_path(name) + ["logging", "facility", facility, "level", level]

    def get_rp_service_logging_facility_path(self, name: str, facility: str) -> List[str]:
        return self.get_rp_service_path(name) + ["logging", "facility", facility]

    def get_rp_service_tcp_request_inspect_delay_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_service_path(name) + ["tcp-request", "inspect-delay", value]

    def get_rp_service_tcp_request_path(self, name: str) -> List[str]:
        return self.get_rp_service_path(name) + ["tcp-request"]

    def get_rp_service_listen_address_path(self, name: str, address: str) -> List[str]:
        return self.get_rp_service_path(name) + ["listen-address", address]

    # Service Rules
    def get_rp_service_rule_path(self, name: str, rule_id: str) -> List[str]:
        return self.get_rp_service_path(name) + ["rule", rule_id]

    def get_rp_service_rule_domain_name_path(self, name: str, rule_id: str, domain: str) -> List[str]:
        return self.get_rp_service_path(name) + ["rule", rule_id, "domain-name", domain]

    def get_rp_service_rule_ssl_path(self, name: str, rule_id: str, value: str) -> List[str]:
        return self.get_rp_service_path(name) + ["rule", rule_id, "ssl", value]

    def get_rp_service_rule_url_path_begin_path(self, name: str, rule_id: str, url: str) -> List[str]:
        return self.get_rp_service_path(name) + ["rule", rule_id, "url-path", "begin", url]

    def get_rp_service_rule_url_path_end_path(self, name: str, rule_id: str, url: str) -> List[str]:
        return self.get_rp_service_path(name) + ["rule", rule_id, "url-path", "end", url]

    def get_rp_service_rule_url_path_exact_path(self, name: str, rule_id: str, url: str) -> List[str]:
        return self.get_rp_service_path(name) + ["rule", rule_id, "url-path", "exact", url]

    def get_rp_service_rule_set_backend_path(self, name: str, rule_id: str, backend: str) -> List[str]:
        return self.get_rp_service_path(name) + ["rule", rule_id, "set", "backend", backend]

    def get_rp_service_rule_set_redirect_location_path(self, name: str, rule_id: str, url: str) -> List[str]:
        return self.get_rp_service_path(name) + ["rule", rule_id, "set", "redirect-location", url]

    def get_rp_service_rule_url_path_path(self, name: str, rule_id: str) -> List[str]:
        return self.get_rp_service_path(name) + ["rule", rule_id, "url-path"]

    def get_rp_service_rule_set_path(self, name: str, rule_id: str) -> List[str]:
        return self.get_rp_service_path(name) + ["rule", rule_id, "set"]

    # =========================================================================
    # WAN — Global Options
    # =========================================================================

    def get_wan_disable_source_nat_path(self) -> List[str]:
        return self.get_wan_base() + ["disable-source-nat"]

    def get_wan_enable_local_traffic_path(self) -> List[str]:
        return self.get_wan_base() + ["enable-local-traffic"]

    def get_wan_flush_connections_path(self) -> List[str]:
        return self.get_wan_base() + ["flush-connections"]

    def get_wan_hook_path(self, value: str) -> List[str]:
        return self.get_wan_base() + ["hook", value]

    def get_wan_sticky_connections_inbound_path(self) -> List[str]:
        return self.get_wan_base() + ["sticky-connections", "inbound"]

    def get_wan_sticky_connections_path(self) -> List[str]:
        return self.get_wan_base() + ["sticky-connections"]

    # =========================================================================
    # WAN — Interface Health
    # =========================================================================

    def get_wan_interface_health_path(self, iface: str) -> List[str]:
        return self.get_wan_base() + ["interface-health", interface_name("interface-health", iface)]

    def get_wan_interface_health_nexthop_path(self, iface: str, nexthop: str) -> List[str]:
        return self.get_wan_interface_health_path(iface) + ["nexthop", nexthop]

    def get_wan_interface_health_failure_count_path(self, iface: str, value: str) -> List[str]:
        return self.get_wan_interface_health_path(iface) + ["failure-count", value]

    def get_wan_interface_health_success_count_path(self, iface: str, value: str) -> List[str]:
        return self.get_wan_interface_health_path(iface) + ["success-count", value]

    def get_wan_interface_health_test_path(self, iface: str, test_id: str) -> List[str]:
        return self.get_wan_interface_health_path(iface) + ["test", test_id]

    def get_wan_interface_health_test_type_path(self, iface: str, test_id: str, ttype: str) -> List[str]:
        return self.get_wan_interface_health_path(iface) + ["test", test_id, "type", ttype]

    def get_wan_interface_health_test_target_path(self, iface: str, test_id: str, target: str) -> List[str]:
        return self.get_wan_interface_health_path(iface) + ["test", test_id, "target", target]

    def get_wan_interface_health_test_resp_time_path(self, iface: str, test_id: str, value: str) -> List[str]:
        return self.get_wan_interface_health_path(iface) + ["test", test_id, "resp-time", value]

    def get_wan_interface_health_test_ttl_limit_path(self, iface: str, test_id: str, value: str) -> List[str]:
        return self.get_wan_interface_health_path(iface) + ["test", test_id, "ttl-limit", value]

    def get_wan_interface_health_test_script_path(self, iface: str, test_id: str, script: str) -> List[str]:
        return self.get_wan_interface_health_path(iface) + ["test", test_id, "test-script", script]

    # =========================================================================
    # WAN — Rules
    # =========================================================================

    def get_wan_rule_path(self, rule_id: str) -> List[str]:
        return self.get_wan_base() + ["rule", rule_id]

    def get_wan_rule_description_path(self, rule_id: str, value: str) -> List[str]:
        return self.get_wan_base() + ["rule", rule_id, "description", value]

    def get_wan_rule_inbound_interface_path(self, rule_id: str, iface: str) -> List[str]:
        return self.get_wan_base() + ["rule", rule_id, "inbound-interface", interface_name("inbound-interface", iface)]

    def get_wan_rule_exclude_path(self, rule_id: str) -> List[str]:
        return self.get_wan_base() + ["rule", rule_id, "exclude"]

    def get_wan_rule_failover_path(self, rule_id: str) -> List[str]:
        return self.get_wan_base() + ["rule", rule_id, "failover"]

    def get_wan_rule_per_packet_balancing_path(self, rule_id: str) -> List[str]:
        return self.get_wan_base() + ["rule", rule_id, "per-packet-balancing"]

    def get_wan_rule_protocol_path(self, rule_id: str, proto: str) -> List[str]:
        return self.get_wan_base() + ["rule", rule_id, "protocol", proto]

    def get_wan_rule_interface_path(self, rule_id: str, iface: str) -> List[str]:
        return self.get_wan_base() + ["rule", rule_id, "interface", interface_name("rule interface", iface)]

    def get_wan_rule_interface_weight_path(self, rule_id: str, iface: str, weight: str) -> List[str]:
        return self.get_wan_rule_interface_path(rule_id, iface) + ["weight", weight]

    def get_wan_rule_limit_burst_path(self, rule_id: str, value: str) -> List[str]:
        return self.get_wan_base() + ["rule", rule_id, "limit", "burst", value]

    def get_wan_rule_limit_period_path(self, rule_id: str, value: str) -> List[str]:
        return self.get_wan_base() + ["rule", rule_id, "limit", "period", value]

    def get_wan_rule_limit_rate_path(self, rule_id: str, value: str) -> List[str]:
        return self.get_wan_base() + ["rule", rule_id, "limit", "rate", value]

    def get_wan_rule_limit_threshold_path(self, rule_id: str, value: str) -> List[str]:
        return self.get_wan_base() + ["rule", rule_id, "limit", "threshold", value]

    def get_wan_rule_limit_path(self, rule_id: str) -> List[str]:
        return self.get_wan_base() + ["rule", rule_id, "limit"]

    def get_wan_rule_source_address_path(self, rule_id: str, address: str) -> List[str]:
        return self.get_wan_base() + ["rule", rule_id, "source", "address", address]

    def get_wan_rule_source_port_path(self, rule_id: str, port: str) -> List[str]:
        return self.get_wan_base() + ["rule", rule_id, "source", "port", port]

    def get_wan_rule_source_path(self, rule_id: str) -> List[str]:
        return self.get_wan_base() + ["rule", rule_id, "source"]

    def get_wan_rule_destination_address_path(self, rule_id: str, address: str) -> List[str]:
        return self.get_wan_base() + ["rule", rule_id, "destination", "address", address]

    def get_wan_rule_destination_port_path(self, rule_id: str, port: str) -> List[str]:
        return self.get_wan_base() + ["rule", rule_id, "destination", "port", port]

    def get_wan_rule_destination_path(self, rule_id: str) -> List[str]:
        return self.get_wan_base() + ["rule", rule_id, "destination"]

    # =========================================================================
    # Config Parsing
    # =========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_load_balancing_config

        return parse_load_balancing_config(self, full_config)
