"""
VXLAN Interface Version-Specific Mappers

Factory function returns the appropriate mapper based on VyOS version.
"""

from ..vxlan import VxlanInterfaceMapper
from .v1_5 import VxlanMapper_v1_5


def get_vxlan_mapper(version: str) -> VxlanInterfaceMapper:
    """Return the vxlan interface mapper for this device.

    A rolling string is 1.5. Only a string that contains ``1.4`` is 1.4.
    """
    if "1.4" in version:
        return VxlanInterfaceMapper(version)
    return VxlanMapper_v1_5(version)


__all__ = ["VxlanMapper_v1_5", "get_vxlan_mapper"]
