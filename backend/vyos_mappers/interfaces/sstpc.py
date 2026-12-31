"""
SSTP Client Interface Command Mapper

Handles SSTP (Secure Socket Tunneling Protocol) client interface commands for VyOS.
SSTPC tunnels PPP over HTTPS to a remote SSTP server, typically used for VPN
connectivity through firewalls that block other VPN protocols.
Command paths live here; the config walk is ``sstpc_config_parse``.
"""

from typing import List, Dict, Any

from vyos_builders.value_checks import interface_name

from ..base import BaseFeatureMapper

# The lab tag regex for `interfaces sstpc <name>` (same on 1.4 and 1.5).
SSTPC_NAME_PATTERN = r"sstpc[0-9]+"

# Numeric bounds from the lab validators.
RANGES: Dict[str, Dict[str, int]] = {
    "port": {"min": 1, "max": 65535},
    "default_route_distance": {"min": 1, "max": 255},
    "mtu": {"min": 68, "max": 1500},
}


class SstpcInterfaceMapper(BaseFeatureMapper):
    """SSTPC interface mapper with all SSTP client interface operations."""

    def __init__(self, version: str):
        super().__init__(version)
        self.interface_type = "sstpc"

    # ========================================================================
    # Internal helpers
    # ========================================================================

    def _base(self, interface: str) -> List[str]:
        return ["interfaces", self.interface_type, interface_name("interface", interface)]

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    # ========================================================================
    # Basic Interface
    # ========================================================================

    def get_interface(self, interface: str) -> List[str]:
        return self._base(interface)

    def get_description(self, interface: str, description: str) -> List[str]:
        return self._base(interface) + ["description", description]

    def get_description_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["description"]

    def get_disable(self, interface: str) -> List[str]:
        return self._base(interface) + ["disable"]

    def get_vrf(self, interface: str, vrf: str) -> List[str]:
        return self._base(interface) + ["vrf", vrf]

    def get_vrf_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["vrf"]

    # ========================================================================
    # Server / Connection
    # ========================================================================

    def get_server(self, interface: str, server: str) -> List[str]:
        return self._base(interface) + ["server", server]

    def get_server_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["server"]

    def get_port(self, interface: str, port: str) -> List[str]:
        return self._base(interface) + ["port", port]

    def get_port_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["port"]

    # ========================================================================
    # Route behavior
    # ========================================================================

    def get_default_route_distance(self, interface: str, distance: str) -> List[str]:
        return self._base(interface) + ["default-route-distance", distance]

    def get_default_route_distance_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["default-route-distance"]

    def get_no_default_route(self, interface: str) -> List[str]:
        return self._base(interface) + ["no-default-route"]

    def get_no_peer_dns(self, interface: str) -> List[str]:
        return self._base(interface) + ["no-peer-dns"]

    # ========================================================================
    # MTU
    # ========================================================================

    def get_mtu(self, interface: str, mtu: str) -> List[str]:
        return self._base(interface) + ["mtu", mtu]

    def get_mtu_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["mtu"]

    # ========================================================================
    # Authentication
    # ========================================================================

    def get_authentication_username(self, interface: str, username: str) -> List[str]:
        return self._base(interface) + ["authentication", "username", username]

    def get_authentication_username_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["authentication", "username"]

    def get_authentication_password(self, interface: str, password: str) -> List[str]:
        return self._base(interface) + ["authentication", "password", password]

    def get_authentication_password_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["authentication", "password"]

    def get_authentication_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["authentication"]

    # ========================================================================
    # SSL
    # ========================================================================

    def get_ssl_ca_certificate(self, interface: str, ca_cert: str) -> List[str]:
        return self._base(interface) + ["ssl", "ca-certificate", ca_cert]

    def get_ssl_ca_certificate_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ssl", "ca-certificate"]

    def get_ssl_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ssl"]

    # ========================================================================
    # Config Parsing (for READ operations)
    # ========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .sstpc_config_parse import parse_config as parse_sstpc_config

        return parse_sstpc_config(self, full_config)
