"""HTTPS Service Batch Builder.

Generates VyOS set/delete operations for the HTTPS management service.

Configuration lives under: service https

Key sections:
  - Global: listen-address, allow-client, port, tls-version, vrf, enable-http-redirect
  - Certificates: certificate, ca-certificate, dh-params (reference PKI names), verify-client (1.5)
  - API keys: tagged by id with a plaintext key value
  - GraphQL: authentication (expiration, secret-length, type), introspection, CORS
  - REST API: debug, strict (path differs between 1.4 and 1.5), authentication (1.5)

Version differences live on the mapper subclass:
  - 1.4: api/debug, api/strict, api/cors/allow-origin
  - 1.5: api/rest/debug, api/rest/strict, api/graphql/cors/allow-origin,
    api/rest/authentication, certificates/verify-client
"""

from typing import Any, Dict, List, cast
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.https import HTTPSMapper
from vyos_builders.base import BatchBuilder


class HTTPSBatchBuilder(BatchBuilder):
    def __init__(self, version: str):
        super().__init__(version)
        self.m = cast(HTTPSMapper, CommandMapperRegistry.get_mapper("https", version))

    def _versioned_path(self, node: str, method: str, *args: Any) -> List[str]:
        """Path for a leaf only one VyOS version has; ValueError elsewhere."""
        self.m.require_node(node)
        return getattr(self.m, method)(*args)

    # -----------------------------------------------------------------------
    # Capabilities
    # -----------------------------------------------------------------------

    def get_capabilities(self) -> Dict[str, Any]:
        nodes = self.m.versioned_nodes()
        verify_client = "certificates verify-client" in nodes
        return {
            "version": self.version,
            "ranges": self.m.ranges(),
            "defaults": self.m.defaults(),
            "features": {
                "listen_address": {
                    "supported": True,
                    "description": "Local IP addresses to listen on (multi-value)",
                },
                "allow_client": {
                    "supported": True,
                    "description": "Allowed client IP addresses or subnets (multi-value)",
                },
                "port": {
                    "supported": True,
                    "description": "HTTPS listening port",
                },
                "request_body_size_limit": {
                    "supported": True,
                    "description": "Maximum request body size in megabytes",
                },
                "tls_version": {
                    "supported": True,
                    "description": "Allowed TLS versions (multi-value, default: 1.2 and 1.3)",
                    "options": self.m.tls_versions(),
                    "defaults": self.m.tls_version_defaults(),
                },
                "vrf": {
                    "supported": True,
                    "description": "VRF instance name to bind the service to",
                },
                "enable_http_redirect": {
                    "supported": True,
                    "description": "Redirect HTTP requests to HTTPS (presence flag)",
                },
                "certificates": {
                    "supported": True,
                    "description": "PKI-referenced TLS certificates and CA",
                },
                "verify_client": {
                    "supported": verify_client,
                    "description": "Client certificate check against the CA certificate (mTLS)",
                    "modes": self.m.verify_client_modes() if verify_client else [],
                },
                "api_keys": {
                    "supported": True,
                    "description": "Plaintext API keys (tagged by id)",
                },
                "api_graphql": {
                    "supported": True,
                    "description": "GraphQL API endpoint",
                },
                "api_graphql_auth": {
                    "supported": True,
                    "description": "GraphQL authentication (key or JWT token)",
                    "auth_types": self.m.graphql_auth_types(),
                },
                "api_graphql_introspection": {
                    "supported": True,
                    "description": "Enable GraphQL schema introspection (presence flag)",
                },
                "api_cors": {
                    "supported": True,
                    "description": "CORS allow-origin list",
                    "cors_scope": self.m.cors_scope(),
                },
                "api_rest": {
                    "supported": "api rest" in nodes,
                    "description": "REST API endpoint",
                },
                "api_rest_auth": {
                    "supported": "api rest authentication" in nodes,
                    "description": "REST token lifetime, secret length and OpenID Connect",
                },
                "api_debug": {
                    "supported": True,
                    "description": "Enable API debug logging (presence flag)",
                },
                "api_strict": {
                    "supported": True,
                    "description": "Enforce strict URI path checking (presence flag)",
                },
            },
        }

    # -----------------------------------------------------------------------
    # Global delete
    # -----------------------------------------------------------------------

    def delete_https(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_https_delete())

    # -----------------------------------------------------------------------
    # Listen address
    # -----------------------------------------------------------------------

    def set_listen_address(self, addr: str) -> "HTTPSBatchBuilder":
        return self.add_set(self.m.get_listen_address(addr))

    def delete_listen_address(self, addr: str) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_listen_address_delete(addr))

    def delete_listen_addresses(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_listen_addresses_delete())

    # -----------------------------------------------------------------------
    # Allow-client addresses
    # -----------------------------------------------------------------------

    def set_allow_client_address(self, addr: str) -> "HTTPSBatchBuilder":
        return self.add_set(self.m.get_allow_client_address(addr))

    def delete_allow_client_address(self, addr: str) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_allow_client_address_delete(addr))

    def delete_allow_client_addresses(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_allow_client_addresses_delete())

    # -----------------------------------------------------------------------
    # Port
    # -----------------------------------------------------------------------

    def set_port(self, value: str) -> "HTTPSBatchBuilder":
        return self.add_set(self.m.get_port(value))

    def delete_port(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_port_delete())

    # -----------------------------------------------------------------------
    # Request body size limit
    # -----------------------------------------------------------------------

    def set_request_body_size_limit(self, value: str) -> "HTTPSBatchBuilder":
        return self.add_set(self.m.get_request_body_size_limit(value))

    def delete_request_body_size_limit(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_request_body_size_limit_delete())

    # -----------------------------------------------------------------------
    # TLS version
    # -----------------------------------------------------------------------

    def set_tls_version(self, version: str) -> "HTTPSBatchBuilder":
        return self.add_set(self.m.get_tls_version(version))

    def delete_tls_version(self, version: str) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_tls_version_delete(version))

    def delete_tls_versions(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_tls_versions_delete())

    # -----------------------------------------------------------------------
    # VRF
    # -----------------------------------------------------------------------

    def set_vrf(self, name: str) -> "HTTPSBatchBuilder":
        return self.add_set(self.m.get_vrf(name))

    def delete_vrf(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_vrf_delete())

    # -----------------------------------------------------------------------
    # HTTP redirect
    # -----------------------------------------------------------------------

    def set_enable_http_redirect(self) -> "HTTPSBatchBuilder":
        return self.add_set(self.m.get_enable_http_redirect())

    def delete_enable_http_redirect(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_enable_http_redirect())

    # -----------------------------------------------------------------------
    # Certificates
    # -----------------------------------------------------------------------

    def set_certificates_certificate(self, cert: str) -> "HTTPSBatchBuilder":
        return self.add_set(self.m.get_certificates_certificate(cert))

    def delete_certificates_certificate(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_certificates_certificate_delete())

    def set_certificates_ca_certificate(self, cert: str) -> "HTTPSBatchBuilder":
        return self.add_set(self.m.get_certificates_ca_certificate(cert))

    def delete_certificates_ca_certificate(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_certificates_ca_certificate_delete())

    def set_certificates_dh_params(self, params: str) -> "HTTPSBatchBuilder":
        return self.add_set(self.m.get_certificates_dh_params(params))

    def delete_certificates_dh_params(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_certificates_dh_params_delete())

    def set_certificates_verify_client(self, mode: str) -> "HTTPSBatchBuilder":
        return self.add_set(
            self._versioned_path("certificates verify-client", "get_certificates_verify_client", mode)
        )

    def delete_certificates_verify_client(self) -> "HTTPSBatchBuilder":
        return self.add_delete(
            self._versioned_path("certificates verify-client", "get_certificates_verify_client_delete")
        )

    # -----------------------------------------------------------------------
    # API keys
    # -----------------------------------------------------------------------

    def set_api_key(self, key_id: str, key: str) -> "HTTPSBatchBuilder":
        return self.add_set(self.m.get_api_key(key_id, key))

    def delete_api_key(self, key_id: str) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_api_key_delete(key_id))

    def delete_api_keys(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_api_keys_delete())

    # -----------------------------------------------------------------------
    # API node
    # -----------------------------------------------------------------------

    def delete_api(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_api_delete())

    # -----------------------------------------------------------------------
    # GraphQL
    # -----------------------------------------------------------------------

    def set_api_graphql(self) -> "HTTPSBatchBuilder":
        return self.add_set(self.m.get_api_graphql())

    def delete_api_graphql(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_api_graphql())

    def set_api_graphql_auth_expiration(self, value: str) -> "HTTPSBatchBuilder":
        return self.add_set(self.m.get_api_graphql_auth_expiration(value))

    def delete_api_graphql_auth_expiration(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_api_graphql_auth_expiration_delete())

    def set_api_graphql_auth_secret_length(self, value: str) -> "HTTPSBatchBuilder":
        return self.add_set(self.m.get_api_graphql_auth_secret_length(value))

    def delete_api_graphql_auth_secret_length(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_api_graphql_auth_secret_length_delete())

    def set_api_graphql_auth_type(self, auth_type: str) -> "HTTPSBatchBuilder":
        return self.add_set(self.m.get_api_graphql_auth_type(auth_type))

    def delete_api_graphql_auth_type(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_api_graphql_auth_type_delete())

    def set_api_graphql_introspection(self) -> "HTTPSBatchBuilder":
        return self.add_set(self.m.get_api_graphql_introspection())

    def delete_api_graphql_introspection(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_api_graphql_introspection())

    # -----------------------------------------------------------------------
    # CORS (path differs between 1.4 and 1.5 via mapper)
    # -----------------------------------------------------------------------

    def set_api_cors_allow_origin(self, origin: str) -> "HTTPSBatchBuilder":
        return self.add_set(self.m.get_api_cors_allow_origin(origin))

    def delete_api_cors_allow_origin(self, origin: str) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_api_cors_allow_origin_delete(origin))

    def delete_api_cors_allow_origins(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_api_cors_allow_origins_delete())

    # -----------------------------------------------------------------------
    # REST API debug / strict (path differs between 1.4 and 1.5 via mapper)
    # -----------------------------------------------------------------------

    def set_api_debug(self) -> "HTTPSBatchBuilder":
        return self.add_set(self.m.get_api_debug())

    def delete_api_debug(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_api_debug())

    def set_api_strict(self) -> "HTTPSBatchBuilder":
        return self.add_set(self.m.get_api_strict())

    def delete_api_strict(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self.m.get_api_strict())

    def set_api_rest(self) -> "HTTPSBatchBuilder":
        return self.add_set(self._versioned_path("api rest", "get_api_rest"))

    def delete_api_rest(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self._versioned_path("api rest", "get_api_rest"))

    # -----------------------------------------------------------------------
    # REST authentication (1.5)
    # -----------------------------------------------------------------------

    def set_api_rest_auth_expiration(self, value: str) -> "HTTPSBatchBuilder":
        return self.add_set(self._versioned_path("api rest authentication", "get_api_rest_auth_expiration", value))

    def delete_api_rest_auth_expiration(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self._versioned_path("api rest authentication", "get_api_rest_auth_expiration_delete"))

    def set_api_rest_auth_secret_length(self, value: str) -> "HTTPSBatchBuilder":
        return self.add_set(self._versioned_path("api rest authentication", "get_api_rest_auth_secret_length", value))

    def delete_api_rest_auth_secret_length(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self._versioned_path("api rest authentication", "get_api_rest_auth_secret_length_delete"))

    def set_api_rest_auth_oidc_issuer(self, url: str) -> "HTTPSBatchBuilder":
        return self.add_set(self._versioned_path("api rest authentication", "get_api_rest_auth_oidc_issuer", url))

    def delete_api_rest_auth_oidc_issuer(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self._versioned_path("api rest authentication", "get_api_rest_auth_oidc_issuer_delete"))

    def set_api_rest_auth_oidc_audience(self, audience: str) -> "HTTPSBatchBuilder":
        return self.add_set(self._versioned_path("api rest authentication", "get_api_rest_auth_oidc_audience", audience))

    def delete_api_rest_auth_oidc_audience(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self._versioned_path("api rest authentication", "get_api_rest_auth_oidc_audience_delete"))

    def set_api_rest_auth_oidc_jwks_url(self, url: str) -> "HTTPSBatchBuilder":
        return self.add_set(self._versioned_path("api rest authentication", "get_api_rest_auth_oidc_jwks_url", url))

    def delete_api_rest_auth_oidc_jwks_url(self) -> "HTTPSBatchBuilder":
        return self.add_delete(self._versioned_path("api rest authentication", "get_api_rest_auth_oidc_jwks_url_delete"))
