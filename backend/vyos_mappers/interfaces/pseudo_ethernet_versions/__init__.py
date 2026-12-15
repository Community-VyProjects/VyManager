"""
Pseudo-Ethernet Interface Mapper - Version-Specific Implementations

Factory returning the pseudo-ethernet mapper for a device version.
"""

from ..pseudo_ethernet import PseudoEthernetInterfaceMapper
from .v1_5 import PseudoEthernetMapper_v1_5


def get_pseudo_ethernet_mapper(version: str) -> PseudoEthernetInterfaceMapper:
    """Return the pseudo-ethernet interface mapper for this device.

    A rolling string is 1.5. Only a string that contains ``1.4`` is 1.4.
    """
    if "1.4" in version:
        return PseudoEthernetInterfaceMapper(version)
    return PseudoEthernetMapper_v1_5(version)


__all__ = ["PseudoEthernetMapper_v1_5", "get_pseudo_ethernet_mapper"]
