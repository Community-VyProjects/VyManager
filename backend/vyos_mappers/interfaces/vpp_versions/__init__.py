"""Factory for the VPP interface mapper.

The shared class is returned on 1.4, where ``interfaces vpp`` does not exist.
The 1.5 subclass holds the paths. A rolling string is 1.5. Only a string that
contains ``1.4`` is 1.4.
"""

from ..vpp import VppInterfaceMapper
from .v1_5 import VppMapper_v1_5


def get_vpp_mapper(version: str) -> VppInterfaceMapper:
    """Return the shared mapper, or the 1.5 subclass."""
    if "1.4" in version:
        return VppInterfaceMapper(version)
    return VppMapper_v1_5(version)


__all__ = ["VppMapper_v1_5", "get_vpp_mapper"]
