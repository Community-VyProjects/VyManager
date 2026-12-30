"""
Loopback Interface Version-Specific Mappers

Factory function returns the appropriate mapper based on VyOS version.
"""

from ..loopback import LoopbackInterfaceMapper
from .v1_5 import LoopbackMapper_v1_5


def get_loopback_mapper(version: str) -> LoopbackInterfaceMapper:
    """Return the loopback interface mapper for this device.

    A rolling string is 1.5. Only a string that contains ``1.4`` is 1.4.
    """
    if "1.4" in version:
        return LoopbackInterfaceMapper(version)
    return LoopbackMapper_v1_5(version)


__all__ = ["LoopbackMapper_v1_5", "get_loopback_mapper"]
