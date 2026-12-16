"""VyOS 1.4 OpenVPN interface mapper.

Holds what only 1.4 has (lab ``node.def``): ``encryption ncp-ciphers`` and its
value list, the longer ``encryption cipher`` list (``des``, ``bf128``,
``bf256``), the ``server topology`` value order and its ``net30`` default. The
builder already called ``_require_interface_node`` before it reaches these
paths, so they do not check again.
"""

from typing import Dict, List

from ..openvpn import OpenvpnInterfaceMapper


class OpenvpnMapper_v1_4(OpenvpnInterfaceMapper):
    """OpenVPN interface mapper for VyOS 1.4."""

    def cipher_values(self) -> List[str]:
        return [
            "none", "des", "3des", "bf128", "bf256", "aes128", "aes128gcm", "aes192", "aes192gcm", "aes256",
            "aes256gcm",
        ]

    def ncp_cipher_values(self) -> List[str]:
        return ["none", "des", "3des", "aes128", "aes128gcm", "aes192", "aes192gcm", "aes256", "aes256gcm"]

    def server_topology_values(self) -> List[str]:
        return ["net30", "point-to-point", "subnet"]

    def default_values(self) -> Dict[str, str]:
        return {**super().default_values(), "server_topology": "net30"}

    # ========================================================================
    # Interface paths
    # ========================================================================

    def get_encryption_ncp_cipher(self, interface: str, cipher: str) -> List[str]:
        return self._base(interface) + ["encryption", "ncp-ciphers", cipher]

    def get_encryption_ncp_ciphers_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["encryption", "ncp-ciphers"]
