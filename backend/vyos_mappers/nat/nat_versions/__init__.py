"""Factory for the NAT mapper.

The shared class is returned on 1.4, where ``nat cgnat`` and the rule ``fqdn``
matches do not exist. A rolling string is 1.5. Only a string that contains
``1.4`` is 1.4.
"""

from ..nat import NATMapper
from .v1_5 import NATMapper_v1_5


def get_nat_mapper(version: str) -> NATMapper:
    """Return the shared mapper, or the 1.5 subclass."""
    if "1.4" in version:
        return NATMapper(version)
    return NATMapper_v1_5(version)


__all__ = ["NATMapper_v1_5", "get_nat_mapper"]
