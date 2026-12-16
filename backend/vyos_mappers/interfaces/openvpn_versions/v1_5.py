"""VyOS 1.5 OpenVPN interface mapper.

Holds what only 1.5 has (lab ``node.def``): ``encryption data-ciphers``,
``encryption data-ciphers-fallback``, ``ipv6 address interface-identifier``
and ``ip-version`` with their value lists, the ``subnet`` default of ``server
topology`` and the 512-character password. The builder already called
``_require_interface_node`` before it reaches these paths, so they do not
check again.
"""

from typing import Dict, List

from ..openvpn import OpenvpnInterfaceMapper

# Lab ``allowed:`` line of ``encryption data-ciphers`` and ``data-ciphers-fallback``.
_DATA_CIPHERS = ("none", "3des", "aes128", "aes128gcm", "aes192", "aes192gcm", "aes256", "aes256gcm")


class OpenvpnMapper_v1_5(OpenvpnInterfaceMapper):
    """OpenVPN interface mapper for VyOS 1.5 and rolling."""

    def data_cipher_values(self) -> List[str]:
        return list(_DATA_CIPHERS)

    def data_cipher_fallback_values(self) -> List[str]:
        return list(_DATA_CIPHERS)

    def ip_version_values(self) -> List[str]:
        return ["auto", "ipv4", "ipv6", "dual-stack"]

    def default_values(self) -> Dict[str, str]:
        return {**super().default_values(), "server_topology": "subnet", "ip_version": "auto"}

    def limits(self) -> Dict[str, int]:
        return {**super().limits(), "authentication_password": 512}

    # ========================================================================
    # Interface paths
    # ========================================================================

    def get_ip_version(self, interface: str, version: str) -> List[str]:
        return self._base(interface) + ["ip-version", version]

    def get_ip_version_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ip-version"]

    def get_encryption_data_cipher(self, interface: str, cipher: str) -> List[str]:
        return self._base(interface) + ["encryption", "data-ciphers", cipher]

    def get_encryption_data_ciphers_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["encryption", "data-ciphers"]

    def get_encryption_data_ciphers_fallback(self, interface: str, cipher: str) -> List[str]:
        return self._base(interface) + ["encryption", "data-ciphers-fallback", cipher]

    def get_encryption_data_ciphers_fallback_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["encryption", "data-ciphers-fallback"]

    def get_ipv6_address_interface_identifier(self, interface: str, identifier: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "interface-identifier", identifier]

    def get_ipv6_address_interface_identifier_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "interface-identifier"]
