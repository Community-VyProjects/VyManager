"""Factory for the firewall zones mapper.

The shared class is returned on 1.4. ``member`` and ``default-firewall`` live
on the 1.5 subclass. A rolling string is 1.5. Only a string that contains
``1.4`` is 1.4.
"""

from ..zones import FirewallZonesMapper
from .v1_5 import FirewallZonesMapperV1_5


def get_firewall_zones_mapper(version: str) -> FirewallZonesMapper:
    """Return the firewall zones mapper for this device."""
    if "1.4" in version:
        return FirewallZonesMapper(version)
    return FirewallZonesMapperV1_5(version)


__all__ = ["FirewallZonesMapperV1_5", "get_firewall_zones_mapper"]
