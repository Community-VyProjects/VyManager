"""
Virtual-Ethernet Interface Mapper - Version-Specific Implementations

Factory returning the virtual-ethernet mapper for a device version.
"""

from ..virtual_ethernet import VirtualEthernetInterfaceMapper
from .v1_5 import VirtualEthernetMapper_v1_5


def get_virtual_ethernet_mapper(version: str) -> VirtualEthernetInterfaceMapper:
    """Return the virtual-ethernet interface mapper for this device.

    A rolling string is 1.5. Only a string that contains ``1.4`` is 1.4.
    """
    if "1.4" in version:
        return VirtualEthernetInterfaceMapper(version)
    return VirtualEthernetMapper_v1_5(version)


__all__ = ["VirtualEthernetMapper_v1_5", "get_virtual_ethernet_mapper"]
