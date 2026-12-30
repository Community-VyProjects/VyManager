"""VyOS 1.5 HTTPS mapper.

1.5 adds the ``api rest`` container with its authentication, moves debug and
strict under it, moves CORS under ``api graphql cors``, and adds
``certificates verify-client``.
"""

from typing import List

from ..https import BASE, HTTPSMapper


class HTTPSMapperV1_5(HTTPSMapper):
    """VyOS 1.5 HTTPS mapper."""

    # service https certificates verify-client allowed values.
    _VERIFY_CLIENT_MODES = ("optional", "required")

    def cors_scope(self) -> str:
        return "graphql"

    def verify_client_modes(self) -> List[str]:
        return list(self._VERIFY_CLIENT_MODES)

    # --- certificates verify-client - VyOS 1.5 only ---
    def get_certificates_verify_client(self, mode: str) -> List[str]:
        return BASE + ["certificates", "verify-client", mode]

    def get_certificates_verify_client_delete(self) -> List[str]:
        return BASE + ["certificates", "verify-client"]

    # --- api rest authentication - VyOS 1.5 only ---
    def get_api_rest_auth_expiration(self, value: str) -> List[str]:
        return BASE + ["api", "rest", "authentication", "expiration", value]

    def get_api_rest_auth_expiration_delete(self) -> List[str]:
        return BASE + ["api", "rest", "authentication", "expiration"]

    def get_api_rest_auth_secret_length(self, value: str) -> List[str]:
        return BASE + ["api", "rest", "authentication", "secret-length", value]

    def get_api_rest_auth_secret_length_delete(self) -> List[str]:
        return BASE + ["api", "rest", "authentication", "secret-length"]

    def get_api_rest_auth_oidc_issuer(self, url: str) -> List[str]:
        return BASE + ["api", "rest", "authentication", "oidc", "issuer", url]

    def get_api_rest_auth_oidc_issuer_delete(self) -> List[str]:
        return BASE + ["api", "rest", "authentication", "oidc", "issuer"]

    def get_api_rest_auth_oidc_audience(self, audience: str) -> List[str]:
        return BASE + ["api", "rest", "authentication", "oidc", "audience", audience]

    def get_api_rest_auth_oidc_audience_delete(self) -> List[str]:
        return BASE + ["api", "rest", "authentication", "oidc", "audience"]

    def get_api_rest_auth_oidc_jwks_url(self, url: str) -> List[str]:
        return BASE + ["api", "rest", "authentication", "oidc", "jwks-url", url]

    def get_api_rest_auth_oidc_jwks_url_delete(self) -> List[str]:
        return BASE + ["api", "rest", "authentication", "oidc", "jwks-url"]

    # --- api rest - VyOS 1.5 only ---
    def get_api_rest(self) -> List[str]:
        return BASE + ["api", "rest"]

    def get_api_debug(self) -> List[str]:
        return BASE + ["api", "rest", "debug"]

    def get_api_strict(self) -> List[str]:
        return BASE + ["api", "rest", "strict"]

    # --- CORS under graphql ---
    def get_api_cors_allow_origin(self, origin: str) -> List[str]:
        return BASE + ["api", "graphql", "cors", "allow-origin", origin]

    def get_api_cors_allow_origin_delete(self, origin: str) -> List[str]:
        return BASE + ["api", "graphql", "cors", "allow-origin", origin]

    def get_api_cors_allow_origins_delete(self) -> List[str]:
        return BASE + ["api", "graphql", "cors", "allow-origin"]
