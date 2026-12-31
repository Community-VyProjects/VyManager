"""HTTPS Service Command Mapper.

The shared class holds the 1.4 command tree. The 1.5 subclass moves debug and
strict under ``api rest`` and CORS under ``api graphql cors``, and adds
``certificates verify-client`` and ``api rest authentication``.
"""
from typing import Any, Dict, List, Tuple
from ..base import VersionedNodeMapper

BASE = ["service", "https"]

# Numeric bounds from the lab val_help, the same on 1.4 and 1.5.
RANGES: Dict[str, Dict[str, int]] = {
    "port": {"min": 1, "max": 65535},
    # Megabytes.
    "request_body_size_limit": {"min": 1, "max": 256},
    # The two token leaves: api graphql authentication, and api rest
    # authentication on 1.5. Seconds, then bytes.
    "token_expiration": {"min": 60, "max": 31536000},
    "secret_length": {"min": 16, "max": 65535},
}


class HTTPSMapper(VersionedNodeMapper):
    """Shared HTTPS commands. 1.5-only path methods live on the subclass."""

    # service https tls-version allowed values (same on both labs).
    _TLS_VERSIONS = ("1.2", "1.3")

    # tls-version node.def help on both labs: "(default: 1.2, 1.3)".
    _TLS_VERSION_DEFAULTS = ("1.2", "1.3")

    # service https api graphql authentication type allowed values (both labs).
    _GRAPHQL_AUTH_TYPES = ("key", "token")

    # Version-only node -> every path method under it (on the subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        "certificates verify-client": (
            "get_certificates_verify_client",
            "get_certificates_verify_client_delete",
        ),
        "api rest": ("get_api_rest",),
        "api rest authentication": (
            "get_api_rest_auth_expiration",
            "get_api_rest_auth_expiration_delete",
            "get_api_rest_auth_secret_length",
            "get_api_rest_auth_secret_length_delete",
            "get_api_rest_auth_oidc_issuer",
            "get_api_rest_auth_oidc_issuer_delete",
            "get_api_rest_auth_oidc_audience",
            "get_api_rest_auth_oidc_audience_delete",
            "get_api_rest_auth_oidc_jwks_url",
            "get_api_rest_auth_oidc_jwks_url_delete",
        ),
    }

    # ========================================================================
    # Core
    # ========================================================================

    def parse_config(self, full_config: Any) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_https_config

        return parse_https_config(self, full_config)

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    def tls_versions(self) -> List[str]:
        return list(self._TLS_VERSIONS)

    def tls_version_defaults(self) -> List[str]:
        """TLS versions the lab uses when tls-version is unset (both labs)."""
        return list(self._TLS_VERSION_DEFAULTS)

    def defaults(self) -> Dict[str, int]:
        """The value the device uses while the leaf is unset (both labs)."""
        return {"port": 443, "request_body_size_limit": 1, "token_expiration": 3600, "secret_length": 32}

    def graphql_auth_types(self) -> List[str]:
        return list(self._GRAPHQL_AUTH_TYPES)

    def verify_client_modes(self) -> List[str]:
        """Values of ``certificates verify-client``: none on 1.4, which lacks the leaf."""
        return []

    def cors_scope(self) -> str:
        """Parent of the CORS node: ``api`` on 1.4."""
        return "api"

    # ========================================================================
    # Global delete
    # ========================================================================

    def get_https_delete(self) -> List[str]:
        return list(BASE)

    # ========================================================================
    # Listen address (multi-value)
    # ========================================================================

    def get_listen_address(self, addr: str) -> List[str]:
        return BASE + ["listen-address", addr]

    def get_listen_address_delete(self, addr: str) -> List[str]:
        return BASE + ["listen-address", addr]

    def get_listen_addresses_delete(self) -> List[str]:
        return BASE + ["listen-address"]

    # ========================================================================
    # Allow-client addresses (multi-value)
    # ========================================================================

    def get_allow_client_address(self, addr: str) -> List[str]:
        return BASE + ["allow-client", "address", addr]

    def get_allow_client_address_delete(self, addr: str) -> List[str]:
        return BASE + ["allow-client", "address", addr]

    def get_allow_client_addresses_delete(self) -> List[str]:
        return BASE + ["allow-client", "address"]

    # ========================================================================
    # Port
    # ========================================================================

    def get_port(self, value: str) -> List[str]:
        return BASE + ["port", value]

    def get_port_delete(self) -> List[str]:
        return BASE + ["port"]

    # ========================================================================
    # Request body size limit
    # ========================================================================

    def get_request_body_size_limit(self, value: str) -> List[str]:
        return BASE + ["request-body-size-limit", value]

    def get_request_body_size_limit_delete(self) -> List[str]:
        return BASE + ["request-body-size-limit"]

    # ========================================================================
    # TLS version (multi-value)
    # ========================================================================

    def get_tls_version(self, version: str) -> List[str]:
        return BASE + ["tls-version", version]

    def get_tls_version_delete(self, version: str) -> List[str]:
        return BASE + ["tls-version", version]

    def get_tls_versions_delete(self) -> List[str]:
        return BASE + ["tls-version"]

    # ========================================================================
    # VRF
    # ========================================================================

    def get_vrf(self, name: str) -> List[str]:
        return BASE + ["vrf", name]

    def get_vrf_delete(self) -> List[str]:
        return BASE + ["vrf"]

    # ========================================================================
    # HTTP redirect (presence flag)
    # ========================================================================

    def get_enable_http_redirect(self) -> List[str]:
        return BASE + ["enable-http-redirect"]

    # ========================================================================
    # Certificates
    # ========================================================================

    def get_certificates_certificate(self, cert: str) -> List[str]:
        return BASE + ["certificates", "certificate", cert]

    def get_certificates_certificate_delete(self) -> List[str]:
        return BASE + ["certificates", "certificate"]

    def get_certificates_ca_certificate(self, cert: str) -> List[str]:
        return BASE + ["certificates", "ca-certificate", cert]

    def get_certificates_ca_certificate_delete(self) -> List[str]:
        return BASE + ["certificates", "ca-certificate"]

    def get_certificates_dh_params(self, params: str) -> List[str]:
        return BASE + ["certificates", "dh-params", params]

    def get_certificates_dh_params_delete(self) -> List[str]:
        return BASE + ["certificates", "dh-params"]

    # ========================================================================
    # API keys (tagged by id)
    # ========================================================================

    def get_api_key(self, key_id: str, key: str) -> List[str]:
        return BASE + ["api", "keys", "id", key_id, "key", key]

    def get_api_key_delete(self, key_id: str) -> List[str]:
        return BASE + ["api", "keys", "id", key_id]

    def get_api_keys_delete(self) -> List[str]:
        return BASE + ["api", "keys", "id"]

    # ========================================================================
    # API node
    # ========================================================================

    def get_api_delete(self) -> List[str]:
        return BASE + ["api"]

    # ========================================================================
    # GraphQL
    # ========================================================================

    def get_api_graphql(self) -> List[str]:
        return BASE + ["api", "graphql"]

    def get_api_graphql_auth_expiration(self, value: str) -> List[str]:
        return BASE + ["api", "graphql", "authentication", "expiration", value]

    def get_api_graphql_auth_expiration_delete(self) -> List[str]:
        return BASE + ["api", "graphql", "authentication", "expiration"]

    def get_api_graphql_auth_secret_length(self, value: str) -> List[str]:
        return BASE + ["api", "graphql", "authentication", "secret-length", value]

    def get_api_graphql_auth_secret_length_delete(self) -> List[str]:
        return BASE + ["api", "graphql", "authentication", "secret-length"]

    def get_api_graphql_auth_type(self, auth_type: str) -> List[str]:
        return BASE + ["api", "graphql", "authentication", "type", auth_type]

    def get_api_graphql_auth_type_delete(self) -> List[str]:
        return BASE + ["api", "graphql", "authentication", "type"]

    def get_api_graphql_introspection(self) -> List[str]:
        return BASE + ["api", "graphql", "introspection"]

    # ========================================================================
    # Debug / Strict (1.4: directly under api)
    # ========================================================================

    def get_api_debug(self) -> List[str]:
        return BASE + ["api", "debug"]

    def get_api_strict(self) -> List[str]:
        return BASE + ["api", "strict"]

    # ========================================================================
    # CORS allow-origin (1.4: under api cors)
    # ========================================================================

    def get_api_cors_allow_origin(self, origin: str) -> List[str]:
        return BASE + ["api", "cors", "allow-origin", origin]

    def get_api_cors_allow_origin_delete(self, origin: str) -> List[str]:
        return BASE + ["api", "cors", "allow-origin", origin]

    def get_api_cors_allow_origins_delete(self) -> List[str]:
        return BASE + ["api", "cors", "allow-origin"]
