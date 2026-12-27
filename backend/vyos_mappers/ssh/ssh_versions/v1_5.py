"""VyOS 1.5 SSH mapper.

These leaves exist only on 1.5: ``fido`` (``pin-required``, ``touch-required``)
and ``trusted-user-ca``. The cipher node is named ``cipher`` (1.4: ``ciphers``).
Path methods do not re-check the node: the builder already called
``require_node``.
"""

from typing import List

from ..ssh import BASE, SSHMapper


class SSHMapperV1_5(SSHMapper):
    """VyOS 1.5 SSH mapper with the 1.5-only leaves."""

    def cipher_node(self) -> str:
        return "cipher"

    def get_fido(self) -> List[str]:
        return BASE + ["fido"]

    def get_fido_pin_required(self) -> List[str]:
        return BASE + ["fido", "pin-required"]

    def get_fido_touch_required(self) -> List[str]:
        return BASE + ["fido", "touch-required"]

    def get_trusted_user_ca(self, name: str) -> List[str]:
        return BASE + ["trusted-user-ca", name]

    def get_trusted_user_ca_delete(self) -> List[str]:
        return BASE + ["trusted-user-ca"]
