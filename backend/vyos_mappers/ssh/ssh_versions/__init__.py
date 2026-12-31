"""Factory for SSH mappers.

The shared class is returned directly on 1.4. The 1.5-only leaves (and the
``cipher`` node name) live on the subclass. A rolling string is 1.5. Only a
string that contains ``1.4`` is 1.4.
"""

from ..ssh import SSHMapper
from .v1_5 import SSHMapperV1_5


def get_ssh_mapper(version: str) -> SSHMapper:
    """Return the SSH mapper for this device."""
    if "1.4" in version:
        return SSHMapper(version)
    return SSHMapperV1_5(version)


__all__ = ["SSHMapperV1_5", "get_ssh_mapper"]
