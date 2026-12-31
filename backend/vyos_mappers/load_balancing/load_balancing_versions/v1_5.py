"""VyOS 1.5 load-balancing mapper.

1.5 uses ``haproxy`` where 1.4 uses ``reverse-proxy``, and it owns leaves
1.4 does not have. Path methods do not re-check the node: the builder
already called ``require_node``.
"""

import re
from typing import Dict, List

from vyos_builders.value_checks import choice, match_group, vrf_name

from ...vrf_names import VRF_NAME_CHARACTERS_V1_5
from ..load_balancing import LoadBalancingMapper

# Lab validators of the 1.5-only leaves.
RANGES_V1_5: Dict[str, Dict[str, int]] = {
    "rp_timeout_tunnel": {"min": 1, "max": 86400},
    "rp_server_check_port": {"min": 1, "max": 65535},
}

# 1.4 has no `timeout` node.
DEFAULTS_V1_5: Dict[str, str] = {
    "rp_timeout_check": "5",
    "rp_timeout_client": "50",
    "rp_timeout_connect": "10",
    "rp_timeout_server": "50",
    "rp_timeout_tunnel": "300",
}

_MIME_TYPE = re.compile(r"\w+/[-+.\w]+", re.ASCII)


def _mime_type(label: str, value: str) -> str:
    if not _MIME_TYPE.fullmatch(value):
        raise ValueError(f"{label} must be a MIME type such as text/html")
    return value


class LoadBalancingMapperV1_5(LoadBalancingMapper):
    """VyOS 1.5 load-balancing mapper."""

    _rp_key = "haproxy"

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {**super().ranges(), **{key: dict(bounds) for key, bounds in RANGES_V1_5.items()}}

    def defaults(self) -> Dict[str, str]:
        return {**super().defaults(), **DEFAULTS_V1_5}

    def compression_algorithms(self) -> List[str]:
        return ["gzip", "deflate", "identity", "raw-deflate"]

    def wan_port_protocols(self) -> List[str]:
        return [*super().wan_port_protocols(), "tcp_udp"]

    def _vrf(self, label: str, value: str) -> str:
        return vrf_name(label, value, VRF_NAME_CHARACTERS_V1_5)

    # =========================================================================
    # Reverse proxy: global timeouts
    # =========================================================================

    def get_rp_timeout_check_path(self, value: str) -> List[str]:
        return self.get_rp_base() + ["timeout", "check", self._number("timeout check", value, "rp_timeout")]

    def get_rp_timeout_check_delete_path(self) -> List[str]:
        return self.get_rp_base() + ["timeout", "check"]

    def get_rp_timeout_client_path(self, value: str) -> List[str]:
        return self.get_rp_base() + ["timeout", "client", self._number("timeout client", value, "rp_timeout")]

    def get_rp_timeout_client_delete_path(self) -> List[str]:
        return self.get_rp_base() + ["timeout", "client"]

    def get_rp_timeout_connect_path(self, value: str) -> List[str]:
        return self.get_rp_base() + ["timeout", "connect", self._number("timeout connect", value, "rp_timeout")]

    def get_rp_timeout_connect_delete_path(self) -> List[str]:
        return self.get_rp_base() + ["timeout", "connect"]

    def get_rp_timeout_server_path(self, value: str) -> List[str]:
        return self.get_rp_base() + ["timeout", "server", self._number("timeout server", value, "rp_timeout")]

    def get_rp_timeout_server_delete_path(self) -> List[str]:
        return self.get_rp_base() + ["timeout", "server"]

    def get_rp_timeout_tunnel_path(self, value: str) -> List[str]:
        return self.get_rp_base() + ["timeout", "tunnel", self._number("timeout tunnel", value, "rp_timeout_tunnel")]

    def get_rp_timeout_tunnel_delete_path(self) -> List[str]:
        return self.get_rp_base() + ["timeout", "tunnel"]

    # =========================================================================
    # Reverse proxy: backend
    # =========================================================================

    def get_rp_backend_http_server_close_path(self, name: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["http-server-close"]

    def get_rp_backend_timeout_tunnel_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + [
            "timeout", "tunnel",
            self._number("timeout tunnel", value, "rp_timeout_tunnel"),
        ]

    def get_rp_backend_timeout_tunnel_delete_path(self, name: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["timeout", "tunnel"]

    # =========================================================================
    # Reverse proxy: backend servers
    # =========================================================================

    def get_rp_backend_server_check_port_path(self, name: str, server_name: str, port: str) -> List[str]:
        return self.get_rp_backend_server_path(name, server_name) + [
            "check", "port",
            self._number("server check port", port, "rp_server_check_port"),
        ]

    def get_rp_backend_server_check_port_delete_path(self, name: str, server_name: str) -> List[str]:
        return self.get_rp_backend_server_path(name, server_name) + ["check", "port"]

    # =========================================================================
    # Reverse proxy: backend rules
    # =========================================================================

    def get_rp_backend_rule_wildcard_domain_path(self, name: str, rule_id: str) -> List[str]:
        return self.get_rp_backend_rule_path(name, rule_id) + ["wildcard-domain"]

    # =========================================================================
    # Reverse proxy: service
    # =========================================================================

    def get_rp_service_listen_address_accept_proxy_path(self, name: str, address: str) -> List[str]:
        return self.get_rp_service_listen_address_path(name, address) + ["accept-proxy"]

    def get_rp_service_timeout_client_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_service_path(name) + [
            "timeout", "client",
            self._number("timeout client", value, "rp_timeout"),
        ]

    def get_rp_service_timeout_path(self, name: str) -> List[str]:
        return self.get_rp_service_path(name) + ["timeout"]

    def get_rp_service_http_compression_algorithm_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_service_path(name) + [
            "http-compression", "algorithm",
            choice("http-compression algorithm", value, tuple(self.compression_algorithms())),
        ]

    def get_rp_service_http_compression_algorithm_delete_path(self, name: str) -> List[str]:
        return self.get_rp_service_path(name) + ["http-compression", "algorithm"]

    def get_rp_service_http_compression_mime_type_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_service_path(name) + [
            "http-compression", "mime-type",
            _mime_type("http-compression mime-type", value),
        ]

    def get_rp_service_http_compression_path(self, name: str) -> List[str]:
        return self.get_rp_service_path(name) + ["http-compression"]

    # =========================================================================
    # Reverse proxy: service rules
    # =========================================================================

    def get_rp_service_rule_wildcard_domain_path(self, name: str, rule_id: str) -> List[str]:
        return self.get_rp_service_rule_path(name, rule_id) + ["wildcard-domain"]

    # =========================================================================
    # WAN: global options
    # =========================================================================

    def get_wan_only_default_route_path(self) -> List[str]:
        return self.get_wan_base() + ["only-default-route"]

    # =========================================================================
    # WAN: rules
    # =========================================================================

    def get_wan_rule_source_group_address_path(self, name: str, value: str) -> List[str]:
        return self.get_wan_rule_path(name) + [
            "source", "group", "address-group",
            match_group("source address-group", value),
        ]

    def get_wan_rule_source_group_address_delete_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["source", "group", "address-group"]

    def get_wan_rule_source_group_network_path(self, name: str, value: str) -> List[str]:
        return self.get_wan_rule_path(name) + [
            "source", "group", "network-group",
            match_group("source network-group", value),
        ]

    def get_wan_rule_source_group_network_delete_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["source", "group", "network-group"]

    def get_wan_rule_source_group_domain_path(self, name: str, value: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["source", "group", "domain-group", match_group("source domain-group", value)]

    def get_wan_rule_source_group_domain_delete_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["source", "group", "domain-group"]

    def get_wan_rule_source_group_port_path(self, name: str, value: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["source", "group", "port-group", match_group("source port-group", value)]

    def get_wan_rule_source_group_port_delete_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["source", "group", "port-group"]

    def get_wan_rule_source_group_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["source", "group"]

    def get_wan_rule_destination_group_address_path(self, name: str, value: str) -> List[str]:
        return self.get_wan_rule_path(name) + [
            "destination", "group", "address-group",
            match_group("destination address-group", value),
        ]

    def get_wan_rule_destination_group_address_delete_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["destination", "group", "address-group"]

    def get_wan_rule_destination_group_network_path(self, name: str, value: str) -> List[str]:
        return self.get_wan_rule_path(name) + [
            "destination", "group", "network-group",
            match_group("destination network-group", value),
        ]

    def get_wan_rule_destination_group_network_delete_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["destination", "group", "network-group"]

    def get_wan_rule_destination_group_domain_path(self, name: str, value: str) -> List[str]:
        return self.get_wan_rule_path(name) + [
            "destination", "group", "domain-group",
            match_group("destination domain-group", value),
        ]

    def get_wan_rule_destination_group_domain_delete_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["destination", "group", "domain-group"]

    def get_wan_rule_destination_group_port_path(self, name: str, value: str) -> List[str]:
        return self.get_wan_rule_path(name) + [
            "destination", "group", "port-group",
            match_group("destination port-group", value),
        ]

    def get_wan_rule_destination_group_port_delete_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["destination", "group", "port-group"]

    def get_wan_rule_destination_group_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["destination", "group"]
