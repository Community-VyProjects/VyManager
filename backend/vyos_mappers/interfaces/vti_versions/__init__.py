"""
VTI Interface Version-Specific Mappers

Factory function returns the appropriate mapper based on VyOS version.
"""

from ..vti import VtiInterfaceMapper
from .v1_5 import VtiMapper_v1_5


def get_vti_mapper(version: str) -> VtiInterfaceMapper:
    """Return the VTI interface mapper for this device.

    A rolling string is 1.5. Only a string that contains ``1.4`` is 1.4.
    """
    if "1.4" in version:
        return VtiInterfaceMapper(version)
    return VtiMapper_v1_5(version)


__all__ = ["VtiMapper_v1_5", "get_vti_mapper"]
