"""
Ethernet Interface Mapper - Version-Specific Implementations

Factory returning the ethernet mapper for a device version.
"""

from ..ethernet import EthernetInterfaceMapper
from .v1_5 import EthernetMapper_v1_5


def get_ethernet_mapper(version: str) -> EthernetInterfaceMapper:
    """Return the ethernet interface mapper for this device.

    A rolling string is 1.5. Only a string that contains ``1.4`` is 1.4.
    """
    if "1.4" in version:
        return EthernetInterfaceMapper(version)
    return EthernetMapper_v1_5(version)


__all__ = ["EthernetMapper_v1_5", "get_ethernet_mapper"]
