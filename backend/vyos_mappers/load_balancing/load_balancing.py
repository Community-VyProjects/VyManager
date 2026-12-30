"""Load-balancing commands: the reverse proxy (HAProxy) and WAN balancing.

A path method checks the value it writes against the lab validator of that
leaf and raises ValueError, which the batch router answers with 400.
"""

import ipaddress
import re
from typing import Any, Dict, FrozenSet, List, Tuple

from vyos_builders.value_checks import (
    IP_PROTOCOL,
    choice,
    description,
    fqdn,
    interface_name,
    ip_address,
    ipv4_address,
    match_address,
    match_ports,
    match_protocol,
    number,
    prefix_list_name,
    secret,
    stored_number,
    vrf_name,
    word,
)

from ..base import BaseFeatureMapper
from ..ip_protocols import IP_PROTOCOLS, PROTOCOL_KEYWORDS

# Numeric bounds from the lab validators; `rp_*` are the leaves of `reverse-proxy` (1.4) and `haproxy` (1.5).
RANGES: Dict[str, Dict[str, int]] = {
    "rp_max_connections": {"min": 1, "max": 2000000},
    "rp_timeout": {"min": 1, "max": 3600},
    "rp_server_port": {"min": 1, "max": 65535},
    "rp_expect_status": {"min": 200, "max": 399},
    "rp_service_port": {"min": 1, "max": 65535},
    "rp_inspect_delay": {"min": 1, "max": 65535},
    "rp_rule_id": {"min": 1, "max": 10000},
    "wan_failure_count": {"min": 1, "max": 10},
    "wan_success_count": {"min": 1, "max": 10},
    "wan_test_id": {"min": 0, "max": 4294967295},
    "wan_resp_time": {"min": 1, "max": 30},
    "wan_ttl_limit": {"min": 1, "max": 254},
    "wan_rule_id": {"min": 1, "max": 9999},
    "wan_weight": {"min": 1, "max": 255},
    "wan_protocol": IP_PROTOCOL,
    "wan_burst": {"min": 0, "max": 4294967295},
    "wan_rate": {"min": 0, "max": 4294967295},
}

# Values the lab applies while the leaf is unset (the same on 1.4 and 1.5).
DEFAULTS: Dict[str, str] = {
    "rp_mode": "http",
    "rp_balance": "round-robin",
    "rp_tls_version_min": "1.3",
    "rp_log_level": "err",
    "wan_failure_count": "1",
    "wan_success_count": "1",
    "wan_test_type": "ping",
    "wan_resp_time": "5",
    "wan_ttl_limit": "1",
    "wan_weight": "1",
    "wan_burst": "5",
    "wan_rate": "5",
    "wan_limit_period": "second",
    "wan_limit_threshold": "below",
    "wan_protocol": "all",
}

_HEADER_NAME = re.compile(r"[-a-zA-Z]+")
_HEADER_VALUE_MAX_LENGTH = 256
# HAProxy reads a header value as a log format and does not start with a `%` it cannot read: one takes `%%`
# (the character), `%[fetch]`, or a variable (HAProxy 2.6, both labs), which may have `(name)` and `{flags}`.
LOG_FORMAT_VARIABLES = (
    "B CC CS H HM HP HPO HQ HU HV ID ST T TR Ta Tc Td Th Ti Tl Tq Tr Ts Tt Tu Tw U ac b bc bi bp bq ci cp f fc fi fp "
    "ft hr hrl hs hsl lc ms o pid r rc rt s sc si sp sq sslc sslv t tr trg trl tsc"
).split()
_LOG_FORMAT = re.compile(
    r"(?:[^%]|%%|%(?:\([^)]*\))?(?:\{[^}]*\})?(?:\[[^\]]+\]|(?:" + "|".join(LOG_FORMAT_VARIABLES) + r")(?![A-Za-z0-9])))*"
)
# A closing quote or the next word would be read as part of the value.
_TRAILING_BACKSLASH = re.compile(r"(?:.*[^\\])?(?:\\\\)*\\", re.DOTALL)
_SERVER_NAME = re.compile(r"[-_.:a-zA-Z0-9]+")
_CHECK_URI = re.compile(r"/[^?#\s]*(?:\?[^#\s]*)?")
_URL_PATH = re.compile(r"/[\w\-./]+", re.ASCII)


def _header_name(label: str, value: str) -> str:
    if not _HEADER_NAME.fullmatch(value):
        raise ValueError(f"{label} may only contain letters and hyphens")
    return value


def _header_value(label: str, value: str) -> str:
    if not value.isascii() or len(value) > _HEADER_VALUE_MAX_LENGTH:
        raise ValueError(f"{label} must be at most {_HEADER_VALUE_MAX_LENGTH} ASCII characters")
    if not _LOG_FORMAT.fullmatch(value):
        raise ValueError(f"{label} must write a percent sign as %%, or use a HAProxy variable such as %ci or %[src]")
    return secret(label, _no_trailing_backslash(label, value))


def _no_trailing_backslash(label: str, value: str) -> str:
    if _TRAILING_BACKSLASH.fullmatch(value):
        raise ValueError(f"{label} must not end with a backslash")
    return value


def _server_name(label: str, value: str) -> str:
    """The CLI takes any name; HAProxy does not start with one outside these characters."""
    if not _SERVER_NAME.fullmatch(value):
        raise ValueError(f"{label} may only contain letters, digits, hyphen, underscore, dot and colon")
    return value


def _expect_string(label: str, value: str) -> str:
    """One word: VyOS writes it unquoted into the HAProxy config, where a space ends it and ``#`` starts a comment."""
    if "#" in value:
        raise ValueError(f"{label} must not contain #")
    return word(label, _no_trailing_backslash(label, value))


def _check_uri(label: str, value: str) -> str:
    if not _CHECK_URI.fullmatch(value):
        raise ValueError(f"{label} must be a path such as /health, with an optional query")
    return word(label, _no_trailing_backslash(label, value))


def _url_path(label: str, value: str) -> str:
    if not _URL_PATH.fullmatch(value):
        raise ValueError(f"{label} must be / followed by letters, digits, slash, dot, hyphen or underscore")
    return value


def _url_path_or_root(label: str, value: str) -> str:
    """The backend rule's exact match also takes the bare ``/``."""
    return value if value == "/" else _url_path(label, value)


def _listen_address(label: str, value: str) -> str:
    """HAProxy cannot listen on an IPv6 link-local address, with its interface (``fe80::1%eth0``) or without."""
    address, zone, _interface = value.partition("%")
    parsed = ipaddress.ip_address(ip_address(label, address))
    if parsed.version == 6 and parsed.is_link_local:
        raise ValueError(f"{label} must not be an IPv6 link-local address")
    return ip_address(label, value) if zone else value


def _nexthop(label: str, value: str) -> str:
    return value if value == "dhcp" else ipv4_address(label, value)


class LoadBalancingMapper(BaseFeatureMapper):
    """Shared load-balancing commands.

    The 1.4 tree is ``load-balancing reverse-proxy``. 1.5 uses ``haproxy``
    and owns leaves that 1.4 does not have. Those path methods live on the
    subclass. WAN is ``load-balancing wan`` on both.
    """

    _rp_key = "reverse-proxy"

    # Nodes only 1.5 has -> the path methods under them, which the subclass defines.
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        "timeout": (
            "get_rp_timeout_check_path",
            "get_rp_timeout_check_delete_path",
            "get_rp_timeout_client_path",
            "get_rp_timeout_client_delete_path",
            "get_rp_timeout_connect_path",
            "get_rp_timeout_connect_delete_path",
            "get_rp_timeout_server_path",
            "get_rp_timeout_server_delete_path",
            "get_rp_timeout_tunnel_path",
            "get_rp_timeout_tunnel_delete_path",
        ),
        "http-server-close": (
            "get_rp_backend_http_server_close_path",
        ),
        "backend timeout tunnel": (
            "get_rp_backend_timeout_tunnel_path",
            "get_rp_backend_timeout_tunnel_delete_path",
        ),
        "server check port": (
            "get_rp_backend_server_check_port_path",
            "get_rp_backend_server_check_port_delete_path",
        ),
        "wildcard-domain": (
            "get_rp_backend_rule_wildcard_domain_path",
            "get_rp_service_rule_wildcard_domain_path",
        ),
        "listen-address accept-proxy": (
            "get_rp_service_listen_address_accept_proxy_path",
        ),
        "service timeout": (
            "get_rp_service_timeout_client_path",
            "get_rp_service_timeout_path",
        ),
        "http-compression": (
            "get_rp_service_http_compression_algorithm_path",
            "get_rp_service_http_compression_algorithm_delete_path",
            "get_rp_service_http_compression_mime_type_path",
            "get_rp_service_http_compression_path",
        ),
        "wan only-default-route": (
            "get_wan_only_default_route_path",
        ),
        "wan rule group": (
            "get_wan_rule_source_group_address_path",
            "get_wan_rule_source_group_address_delete_path",
            "get_wan_rule_source_group_network_path",
            "get_wan_rule_source_group_network_delete_path",
            "get_wan_rule_source_group_domain_path",
            "get_wan_rule_source_group_domain_delete_path",
            "get_wan_rule_source_group_port_path",
            "get_wan_rule_source_group_port_delete_path",
            "get_wan_rule_source_group_path",
            "get_wan_rule_destination_group_address_path",
            "get_wan_rule_destination_group_address_delete_path",
            "get_wan_rule_destination_group_network_path",
            "get_wan_rule_destination_group_network_delete_path",
            "get_wan_rule_destination_group_domain_path",
            "get_wan_rule_destination_group_domain_delete_path",
            "get_wan_rule_destination_group_port_path",
            "get_wan_rule_destination_group_port_delete_path",
            "get_wan_rule_destination_group_path",
        ),
    }

    def rp_section(self) -> str:
        return self._rp_key

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    def defaults(self) -> Dict[str, str]:
        return dict(DEFAULTS)

    def versioned_nodes(self) -> FrozenSet[str]:
        """Load-balancing nodes only some VyOS versions have.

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
            raise ValueError(f"{node} is not supported on this device")

    # =========================================================================
    # Allowed values (lab ``allowed:`` lists)
    # =========================================================================

    def proxy_modes(self) -> List[str]:
        return ["http", "tcp"]

    def balance_algorithms(self) -> List[str]:
        return ["source-address", "round-robin", "least-connection"]

    def health_checks(self) -> List[str]:
        """``pgsql`` is left out: it commits on both labs, and HAProxy then refuses its config
        (the check needs a user name VyOS has no leaf for) and every service is down."""
        return ["ldap", "mysql", "redis", "smtp"]

    def http_check_methods(self) -> List[str]:
        return ["options", "head", "get", "post", "put"]

    def ssl_matches(self) -> List[str]:
        """Rule ``ssl`` values: the completion leaves out ``ssl-fc-sni-end``, the validator takes it."""
        return ["req-ssl-sni", "ssl-fc-sni", "ssl-fc-sni-end"]

    def log_facilities(self) -> List[str]:
        """1.4 also commits ``authpriv``, ``mark`` and ``all``, and a level ``all``. HAProxy has none of
        them and does not start with one, and 1.5 dropped them from the CLI."""
        return [
            "auth", "cron", "daemon", "kern", "lpr", "mail", "news", "syslog", "user", "uucp",
            "local0", "local1", "local2", "local3", "local4", "local5", "local6", "local7",
        ]  # fmt: skip

    def log_levels(self) -> List[str]:
        return ["emerg", "alert", "crit", "err", "warning", "notice", "info", "debug"]

    def tls_versions(self) -> List[str]:
        return ["1.2", "1.3"]

    def ssl_bind_ciphers(self) -> List[str]:
        return [
            "ecdhe-ecdsa-aes128-gcm-sha256",
            "ecdhe-rsa-aes128-gcm-sha256",
            "ecdhe-ecdsa-aes256-gcm-sha384",
            "ecdhe-rsa-aes256-gcm-sha384",
            "ecdhe-ecdsa-chacha20-poly1305",
            "ecdhe-rsa-chacha20-poly1305",
            "dhe-rsa-aes128-gcm-sha256",
            "dhe-rsa-aes256-gcm-sha384",
        ]

    def compression_algorithms(self) -> List[str]:
        """1.4 has no ``http-compression``."""
        return []

    def log_format_variables(self) -> List[str]:
        """What a response header value may name after ``%``."""
        return list(LOG_FORMAT_VARIABLES)

    def wan_test_types(self) -> List[str]:
        return ["ping", "ttl", "user-defined"]

    def wan_limit_periods(self) -> List[str]:
        return ["hour", "minute", "second"]

    def wan_limit_thresholds(self) -> List[str]:
        return ["above", "below"]

    def wan_protocols(self) -> List[str]:
        return [*PROTOCOL_KEYWORDS, *IP_PROTOCOLS]

    def wan_port_protocols(self) -> List[str]:
        """The protocols a rule that matches ports commits with."""
        return ["tcp", "udp"]

    # =========================================================================
    # Value checks that read this mapper's lists and bounds
    # =========================================================================

    def _number(self, label: str, value: str, key: str) -> str:
        return number(label, value, self.ranges()[key])

    def _stored_number(self, label: str, value: str, key: str) -> str:
        return stored_number(label, value, self.ranges()[key])

    def _log_target(self, facility: str, level: str) -> List[str]:
        return [
            choice("logging facility", facility, tuple(self.log_facilities())),
            "level",
            choice("logging level", level, tuple(self.log_levels())),
        ]

    def _vrf(self, label: str, value: str) -> str:
        return vrf_name(label, value, None)

    def _protocol(self, value: str) -> str:
        return match_protocol(value, tuple(self.wan_protocols()))

    # =========================================================================
    # Base paths
    # =========================================================================

    def get_rp_base(self) -> List[str]:
        return ["load-balancing", self._rp_key]

    def get_rp_global_params_path(self) -> List[str]:
        return self.get_rp_base() + ["global-parameters"]

    def get_wan_base(self) -> List[str]:
        return ["load-balancing", "wan"]

    # =========================================================================
    # Reverse proxy: global parameters
    # =========================================================================

    def get_rp_global_max_connections_path(self, value: str) -> List[str]:
        return self.get_rp_global_params_path() + [
            "max-connections",
            self._number("max-connections", value, "rp_max_connections"),
        ]

    def get_rp_global_max_connections_delete_path(self) -> List[str]:
        return self.get_rp_global_params_path() + ["max-connections"]

    def get_rp_global_ssl_bind_cipher_path(self, value: str) -> List[str]:
        return self.get_rp_global_params_path() + [
            "ssl-bind-ciphers",
            choice("ssl-bind-ciphers", value, tuple(self.ssl_bind_ciphers())),
        ]

    def get_rp_global_ssl_bind_ciphers_path(self) -> List[str]:
        return self.get_rp_global_params_path() + ["ssl-bind-ciphers"]

    def get_rp_global_tls_version_min_path(self, value: str) -> List[str]:
        return self.get_rp_global_params_path() + [
            "tls-version-min",
            choice("tls-version-min", value, tuple(self.tls_versions())),
        ]

    def get_rp_global_tls_version_min_delete_path(self) -> List[str]:
        return self.get_rp_global_params_path() + ["tls-version-min"]

    def get_rp_global_logging_facility_path(self, facility: str) -> List[str]:
        return self.get_rp_global_params_path() + ["logging", "facility", word("logging facility", facility)]

    def get_rp_global_logging_path(self) -> List[str]:
        return self.get_rp_global_params_path() + ["logging"]

    def get_rp_global_logging_facility_level_path(self, facility: str, level: str) -> List[str]:
        return self.get_rp_global_params_path() + ["logging", "facility", *self._log_target(facility, level)]

    # =========================================================================
    # Reverse proxy: VRF
    # =========================================================================

    def get_rp_vrf_path(self, value: str) -> List[str]:
        return self.get_rp_base() + ["vrf", self._vrf("vrf", value)]

    def get_rp_vrf_delete_path(self) -> List[str]:
        return self.get_rp_base() + ["vrf"]

    # =========================================================================
    # Reverse proxy: backend
    # =========================================================================

    def get_rp_backend_path(self, name: str) -> List[str]:
        return self.get_rp_base() + ["backend", prefix_list_name("backend name", name)]

    def get_rp_backend_description_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["description", description(value)]

    def get_rp_backend_description_delete_path(self, name: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["description"]

    def get_rp_backend_balance_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["balance", choice("balance", value, tuple(self.balance_algorithms()))]

    def get_rp_backend_balance_delete_path(self, name: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["balance"]

    def get_rp_backend_mode_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["mode", choice("mode", value, tuple(self.proxy_modes()))]

    def get_rp_backend_mode_delete_path(self, name: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["mode"]

    def get_rp_backend_health_check_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + [
            "health-check",
            choice("health-check", value, tuple(self.health_checks())),
        ]

    def get_rp_backend_health_check_delete_path(self, name: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["health-check"]

    def get_rp_backend_http_check_path(self, name: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["http-check"]

    def get_rp_backend_http_check_method_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + [
            "http-check", "method",
            choice("http-check method", value, tuple(self.http_check_methods())),
        ]

    def get_rp_backend_http_check_method_delete_path(self, name: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["http-check", "method"]

    def get_rp_backend_http_check_uri_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["http-check", "uri", _check_uri("http-check uri", value)]

    def get_rp_backend_http_check_uri_delete_path(self, name: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["http-check", "uri"]

    def get_rp_backend_http_check_expect_status_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + [
            "http-check", "expect", "status",
            self._number("http-check expect status", value, "rp_expect_status"),
        ]

    def get_rp_backend_http_check_expect_string_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + [
            "http-check", "expect", "string",
            _expect_string("http-check expect string", value),
        ]

    def get_rp_backend_http_check_expect_path(self, name: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["http-check", "expect"]

    def get_rp_backend_http_response_header_path(self, name: str, header: str) -> List[str]:
        return self.get_rp_backend_path(name) + [
            "http-response-headers",
            _header_name("http-response-headers name", header),
        ]

    def get_rp_backend_http_response_header_value_path(self, name: str, header: str, value: str) -> List[str]:
        return self.get_rp_backend_http_response_header_path(name, header) + [
            "value",
            _header_value("http-response-headers value", value),
        ]

    def get_rp_backend_logging_facility_path(self, name: str, facility: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["logging", "facility", word("logging facility", facility)]

    def get_rp_backend_logging_path(self, name: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["logging"]

    def get_rp_backend_logging_facility_level_path(self, name: str, facility: str, level: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["logging", "facility", *self._log_target(facility, level)]

    def get_rp_backend_ssl_ca_certificate_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["ssl", "ca-certificate", word("ssl ca-certificate", value)]

    def get_rp_backend_ssl_ca_certificate_delete_path(self, name: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["ssl", "ca-certificate"]

    def get_rp_backend_ssl_no_verify_path(self, name: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["ssl", "no-verify"]

    def get_rp_backend_ssl_path(self, name: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["ssl"]

    def get_rp_backend_timeout_check_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["timeout", "check", self._number("timeout check", value, "rp_timeout")]

    def get_rp_backend_timeout_check_delete_path(self, name: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["timeout", "check"]

    def get_rp_backend_timeout_connect_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + [
            "timeout", "connect",
            self._number("timeout connect", value, "rp_timeout"),
        ]

    def get_rp_backend_timeout_connect_delete_path(self, name: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["timeout", "connect"]

    def get_rp_backend_timeout_server_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_backend_path(name) + [
            "timeout", "server",
            self._number("timeout server", value, "rp_timeout"),
        ]

    def get_rp_backend_timeout_server_delete_path(self, name: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["timeout", "server"]

    # =========================================================================
    # Reverse proxy: backend servers
    # =========================================================================

    def get_rp_backend_server_path(self, name: str, server_name: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["server", _server_name("server name", server_name)]

    def get_rp_backend_server_delete_path(self, name: str, server_name: str) -> List[str]:
        """A stored server with a name HAProxy does not start with must stay deletable."""
        return self.get_rp_backend_path(name) + ["server", secret("server name", server_name)]

    def get_rp_backend_server_address_path(self, name: str, server_name: str, address: str) -> List[str]:
        return self.get_rp_backend_server_path(name, server_name) + ["address", ip_address("server address", address)]

    def get_rp_backend_server_port_path(self, name: str, server_name: str, port: str) -> List[str]:
        return self.get_rp_backend_server_path(name, server_name) + [
            "port",
            self._number("server port", port, "rp_server_port"),
        ]

    def get_rp_backend_server_port_delete_path(self, name: str, server_name: str) -> List[str]:
        return self.get_rp_backend_server_path(name, server_name) + ["port"]

    def get_rp_backend_server_backup_path(self, name: str, server_name: str) -> List[str]:
        return self.get_rp_backend_server_path(name, server_name) + ["backup"]

    def get_rp_backend_server_check_path(self, name: str, server_name: str) -> List[str]:
        return self.get_rp_backend_server_path(name, server_name) + ["check"]

    def get_rp_backend_server_send_proxy_path(self, name: str, server_name: str) -> List[str]:
        return self.get_rp_backend_server_path(name, server_name) + ["send-proxy"]

    def get_rp_backend_server_send_proxy_v2_path(self, name: str, server_name: str) -> List[str]:
        return self.get_rp_backend_server_path(name, server_name) + ["send-proxy-v2"]

    # =========================================================================
    # Reverse proxy: backend rules
    # =========================================================================

    def get_rp_backend_rule_path(self, name: str, rule_id: str) -> List[str]:
        return self.get_rp_backend_path(name) + ["rule", self._stored_number("rule", rule_id, "rp_rule_id")]

    def get_rp_backend_rule_domain_name_path(self, name: str, rule_id: str, domain: str) -> List[str]:
        return self.get_rp_backend_rule_path(name, rule_id) + ["domain-name", fqdn("rule domain-name", domain)]

    def get_rp_backend_rule_ssl_path(self, name: str, rule_id: str, ssl_option: str) -> List[str]:
        return self.get_rp_backend_rule_path(name, rule_id) + [
            "ssl",
            choice("rule ssl", ssl_option, tuple(self.ssl_matches())),
        ]

    def get_rp_backend_rule_ssl_delete_path(self, name: str, rule_id: str) -> List[str]:
        return self.get_rp_backend_rule_path(name, rule_id) + ["ssl"]

    def get_rp_backend_rule_url_path_begin_path(self, name: str, rule_id: str, path: str) -> List[str]:
        return self.get_rp_backend_rule_path(name, rule_id) + [
            "url-path", "begin",
            _url_path("rule url-path begin", path),
        ]

    def get_rp_backend_rule_url_path_end_path(self, name: str, rule_id: str, path: str) -> List[str]:
        return self.get_rp_backend_rule_path(name, rule_id) + ["url-path", "end", _url_path("rule url-path end", path)]

    def get_rp_backend_rule_url_path_exact_path(self, name: str, rule_id: str, path: str) -> List[str]:
        return self.get_rp_backend_rule_path(name, rule_id) + [
            "url-path", "exact",
            _url_path_or_root("rule url-path exact", path),
        ]

    def get_rp_backend_rule_url_path_path(self, name: str, rule_id: str) -> List[str]:
        return self.get_rp_backend_rule_path(name, rule_id) + ["url-path"]

    def get_rp_backend_rule_set_server_path(self, name: str, rule_id: str, server_name: str) -> List[str]:
        return self.get_rp_backend_rule_path(name, rule_id) + [
            "set", "server",
            prefix_list_name("rule server", server_name),
        ]

    def get_rp_backend_rule_set_redirect_location_path(self, name: str, rule_id: str, url: str) -> List[str]:
        return self.get_rp_backend_rule_path(name, rule_id) + [
            "set", "redirect-location",
            _url_path("rule redirect-location", url),
        ]

    def get_rp_backend_rule_set_path(self, name: str, rule_id: str) -> List[str]:
        return self.get_rp_backend_rule_path(name, rule_id) + ["set"]

    # =========================================================================
    # Reverse proxy: service
    # =========================================================================

    def get_rp_service_path(self, name: str) -> List[str]:
        return self.get_rp_base() + ["service", prefix_list_name("service name", name)]

    def get_rp_service_description_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_service_path(name) + ["description", description(value)]

    def get_rp_service_description_delete_path(self, name: str) -> List[str]:
        return self.get_rp_service_path(name) + ["description"]

    def get_rp_service_mode_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_service_path(name) + ["mode", choice("mode", value, tuple(self.proxy_modes()))]

    def get_rp_service_mode_delete_path(self, name: str) -> List[str]:
        return self.get_rp_service_path(name) + ["mode"]

    def get_rp_service_port_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_service_path(name) + ["port", self._number("service port", value, "rp_service_port")]

    def get_rp_service_port_delete_path(self, name: str) -> List[str]:
        return self.get_rp_service_path(name) + ["port"]

    def get_rp_service_backend_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_service_path(name) + ["backend", prefix_list_name("service backend", value)]

    def get_rp_service_redirect_http_to_https_path(self, name: str) -> List[str]:
        return self.get_rp_service_path(name) + ["redirect-http-to-https"]

    def get_rp_service_ssl_certificate_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_service_path(name) + ["ssl", "certificate", word("ssl certificate", value)]

    def get_rp_service_ssl_path(self, name: str) -> List[str]:
        return self.get_rp_service_path(name) + ["ssl"]

    def get_rp_service_listen_address_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_service_path(name) + ["listen-address", _listen_address("listen-address", value)]

    def get_rp_service_listen_address_delete_path(self, name: str, value: str) -> List[str]:
        """A stored address HAProxy cannot listen on must stay deletable."""
        return self.get_rp_service_path(name) + ["listen-address", word("listen-address", value)]

    def get_rp_service_http_response_header_path(self, name: str, header: str) -> List[str]:
        return self.get_rp_service_path(name) + [
            "http-response-headers",
            _header_name("http-response-headers name", header),
        ]

    def get_rp_service_http_response_header_value_path(self, name: str, header: str, value: str) -> List[str]:
        return self.get_rp_service_http_response_header_path(name, header) + [
            "value",
            _header_value("http-response-headers value", value),
        ]

    def get_rp_service_logging_facility_path(self, name: str, facility: str) -> List[str]:
        return self.get_rp_service_path(name) + ["logging", "facility", word("logging facility", facility)]

    def get_rp_service_logging_path(self, name: str) -> List[str]:
        return self.get_rp_service_path(name) + ["logging"]

    def get_rp_service_logging_facility_level_path(self, name: str, facility: str, level: str) -> List[str]:
        return self.get_rp_service_path(name) + ["logging", "facility", *self._log_target(facility, level)]

    def get_rp_service_tcp_request_inspect_delay_path(self, name: str, value: str) -> List[str]:
        return self.get_rp_service_path(name) + [
            "tcp-request", "inspect-delay",
            self._number("tcp-request inspect-delay", value, "rp_inspect_delay"),
        ]

    def get_rp_service_tcp_request_path(self, name: str) -> List[str]:
        return self.get_rp_service_path(name) + ["tcp-request"]

    # =========================================================================
    # Reverse proxy: service rules
    # =========================================================================

    def get_rp_service_rule_path(self, name: str, rule_id: str) -> List[str]:
        return self.get_rp_service_path(name) + ["rule", self._stored_number("rule", rule_id, "rp_rule_id")]

    def get_rp_service_rule_domain_name_path(self, name: str, rule_id: str, domain: str) -> List[str]:
        return self.get_rp_service_rule_path(name, rule_id) + ["domain-name", fqdn("rule domain-name", domain)]

    def get_rp_service_rule_ssl_path(self, name: str, rule_id: str, ssl_option: str) -> List[str]:
        return self.get_rp_service_rule_path(name, rule_id) + [
            "ssl",
            choice("rule ssl", ssl_option, tuple(self.ssl_matches())),
        ]

    def get_rp_service_rule_ssl_delete_path(self, name: str, rule_id: str) -> List[str]:
        return self.get_rp_service_rule_path(name, rule_id) + ["ssl"]

    def get_rp_service_rule_url_path_begin_path(self, name: str, rule_id: str, path: str) -> List[str]:
        return self.get_rp_service_rule_path(name, rule_id) + [
            "url-path", "begin",
            _url_path("rule url-path begin", path),
        ]

    def get_rp_service_rule_url_path_end_path(self, name: str, rule_id: str, path: str) -> List[str]:
        return self.get_rp_service_rule_path(name, rule_id) + ["url-path", "end", _url_path("rule url-path end", path)]

    def get_rp_service_rule_url_path_exact_path(self, name: str, rule_id: str, path: str) -> List[str]:
        return self.get_rp_service_rule_path(name, rule_id) + [
            "url-path", "exact",
            _url_path("rule url-path exact", path),
        ]

    def get_rp_service_rule_url_path_path(self, name: str, rule_id: str) -> List[str]:
        return self.get_rp_service_rule_path(name, rule_id) + ["url-path"]

    def get_rp_service_rule_set_backend_path(self, name: str, rule_id: str, backend_name: str) -> List[str]:
        return self.get_rp_service_rule_path(name, rule_id) + [
            "set", "backend",
            prefix_list_name("rule backend", backend_name),
        ]

    def get_rp_service_rule_set_redirect_location_path(self, name: str, rule_id: str, url: str) -> List[str]:
        return self.get_rp_service_rule_path(name, rule_id) + [
            "set", "redirect-location",
            _url_path("rule redirect-location", url),
        ]

    def get_rp_service_rule_set_path(self, name: str, rule_id: str) -> List[str]:
        return self.get_rp_service_rule_path(name, rule_id) + ["set"]

    # =========================================================================
    # WAN: global options
    # =========================================================================

    def get_wan_disable_source_nat_path(self) -> List[str]:
        return self.get_wan_base() + ["disable-source-nat"]

    def get_wan_enable_local_traffic_path(self) -> List[str]:
        return self.get_wan_base() + ["enable-local-traffic"]

    def get_wan_flush_connections_path(self) -> List[str]:
        return self.get_wan_base() + ["flush-connections"]

    def get_wan_hook_path(self, value: str) -> List[str]:
        return self.get_wan_base() + ["hook", secret("hook", value)]

    def get_wan_hook_delete_path(self) -> List[str]:
        return self.get_wan_base() + ["hook"]

    def get_wan_sticky_connections_inbound_path(self) -> List[str]:
        return self.get_wan_base() + ["sticky-connections", "inbound"]

    def get_wan_sticky_connections_path(self) -> List[str]:
        return self.get_wan_base() + ["sticky-connections"]

    # =========================================================================
    # WAN: interface health
    # =========================================================================

    def get_wan_interface_health_path(self, name: str) -> List[str]:
        return self.get_wan_base() + ["interface-health", interface_name("interface-health", name)]

    def get_wan_interface_health_nexthop_path(self, name: str, value: str) -> List[str]:
        return self.get_wan_interface_health_path(name) + ["nexthop", _nexthop("nexthop", value)]

    def get_wan_interface_health_nexthop_delete_path(self, name: str) -> List[str]:
        return self.get_wan_interface_health_path(name) + ["nexthop"]

    def get_wan_interface_health_failure_count_path(self, name: str, value: str) -> List[str]:
        return self.get_wan_interface_health_path(name) + [
            "failure-count",
            self._number("failure-count", value, "wan_failure_count"),
        ]

    def get_wan_interface_health_failure_count_delete_path(self, name: str) -> List[str]:
        return self.get_wan_interface_health_path(name) + ["failure-count"]

    def get_wan_interface_health_success_count_path(self, name: str, value: str) -> List[str]:
        return self.get_wan_interface_health_path(name) + [
            "success-count",
            self._number("success-count", value, "wan_success_count"),
        ]

    def get_wan_interface_health_success_count_delete_path(self, name: str) -> List[str]:
        return self.get_wan_interface_health_path(name) + ["success-count"]

    def get_wan_interface_health_test_path(self, name: str, test_id: str) -> List[str]:
        return self.get_wan_interface_health_path(name) + ["test", self._stored_number("test", test_id, "wan_test_id")]

    def get_wan_interface_health_test_type_path(self, name: str, test_id: str, test_type: str) -> List[str]:
        return self.get_wan_interface_health_test_path(name, test_id) + [
            "type",
            choice("test type", test_type, tuple(self.wan_test_types())),
        ]

    def get_wan_interface_health_test_target_path(self, name: str, test_id: str, target_ip: str) -> List[str]:
        return self.get_wan_interface_health_test_path(name, test_id) + [
            "target",
            ipv4_address("test target", target_ip),
        ]

    def get_wan_interface_health_test_target_delete_path(self, name: str, test_id: str) -> List[str]:
        return self.get_wan_interface_health_test_path(name, test_id) + ["target"]

    def get_wan_interface_health_test_resp_time_path(self, name: str, test_id: str, seconds: str) -> List[str]:
        return self.get_wan_interface_health_test_path(name, test_id) + [
            "resp-time",
            self._number("test resp-time", seconds, "wan_resp_time"),
        ]

    def get_wan_interface_health_test_resp_time_delete_path(self, name: str, test_id: str) -> List[str]:
        return self.get_wan_interface_health_test_path(name, test_id) + ["resp-time"]

    def get_wan_interface_health_test_ttl_limit_path(self, name: str, test_id: str, limit: str) -> List[str]:
        return self.get_wan_interface_health_test_path(name, test_id) + [
            "ttl-limit",
            self._number("test ttl-limit", limit, "wan_ttl_limit"),
        ]

    def get_wan_interface_health_test_ttl_limit_delete_path(self, name: str, test_id: str) -> List[str]:
        return self.get_wan_interface_health_test_path(name, test_id) + ["ttl-limit"]

    def get_wan_interface_health_test_script_path(self, name: str, test_id: str, script_path: str) -> List[str]:
        return self.get_wan_interface_health_test_path(name, test_id) + [
            "test-script",
            secret("test-script", script_path),
        ]

    def get_wan_interface_health_test_script_delete_path(self, name: str, test_id: str) -> List[str]:
        return self.get_wan_interface_health_test_path(name, test_id) + ["test-script"]

    # =========================================================================
    # WAN: rules
    # =========================================================================

    def get_wan_rule_path(self, name: str) -> List[str]:
        return self.get_wan_base() + ["rule", self._stored_number("rule", name, "wan_rule_id")]

    def get_wan_rule_description_path(self, name: str, value: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["description", description(value)]

    def get_wan_rule_description_delete_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["description"]

    def get_wan_rule_inbound_interface_path(self, name: str, value: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["inbound-interface", interface_name("inbound-interface", value)]

    def get_wan_rule_inbound_interface_delete_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["inbound-interface"]

    def get_wan_rule_exclude_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["exclude"]

    def get_wan_rule_failover_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["failover"]

    def get_wan_rule_per_packet_balancing_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["per-packet-balancing"]

    def get_wan_rule_protocol_path(self, name: str, value: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["protocol", self._protocol(value)]

    def get_wan_rule_protocol_delete_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["protocol"]

    def get_wan_rule_interface_path(self, name: str, interface: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["interface", interface_name("rule interface", interface)]

    def get_wan_rule_interface_weight_path(self, name: str, interface: str, weight: str) -> List[str]:
        return self.get_wan_rule_interface_path(name, interface) + [
            "weight",
            self._number("interface weight", weight, "wan_weight"),
        ]

    def get_wan_rule_interface_weight_delete_path(self, name: str, interface: str) -> List[str]:
        return self.get_wan_rule_interface_path(name, interface) + ["weight"]

    def get_wan_rule_limit_burst_path(self, name: str, value: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["limit", "burst", self._number("limit burst", value, "wan_burst")]

    def get_wan_rule_limit_burst_delete_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["limit", "burst"]

    def get_wan_rule_limit_period_path(self, name: str, value: str) -> List[str]:
        return self.get_wan_rule_path(name) + [
            "limit", "period",
            choice("limit period", value, tuple(self.wan_limit_periods())),
        ]

    def get_wan_rule_limit_period_delete_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["limit", "period"]

    def get_wan_rule_limit_rate_path(self, name: str, value: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["limit", "rate", self._number("limit rate", value, "wan_rate")]

    def get_wan_rule_limit_rate_delete_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["limit", "rate"]

    def get_wan_rule_limit_threshold_path(self, name: str, value: str) -> List[str]:
        return self.get_wan_rule_path(name) + [
            "limit", "threshold",
            choice("limit threshold", value, tuple(self.wan_limit_thresholds())),
        ]

    def get_wan_rule_limit_threshold_delete_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["limit", "threshold"]

    def get_wan_rule_limit_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["limit"]

    def get_wan_rule_source_address_path(self, name: str, value: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["source", "address", match_address("source address", value, "ipv4")]

    def get_wan_rule_source_address_delete_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["source", "address"]

    def get_wan_rule_source_port_path(self, name: str, value: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["source", "port", match_ports("source port", value)]

    def get_wan_rule_source_port_delete_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["source", "port"]

    def get_wan_rule_source_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["source"]

    def get_wan_rule_destination_address_path(self, name: str, value: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["destination", "address", match_address("destination address", value, "ipv4")]

    def get_wan_rule_destination_address_delete_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["destination", "address"]

    def get_wan_rule_destination_port_path(self, name: str, value: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["destination", "port", match_ports("destination port", value)]

    def get_wan_rule_destination_port_delete_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["destination", "port"]

    def get_wan_rule_destination_path(self, name: str) -> List[str]:
        return self.get_wan_rule_path(name) + ["destination"]

    # =========================================================================
    # Config Parsing
    # =========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_load_balancing_config

        return parse_load_balancing_config(self, full_config)
