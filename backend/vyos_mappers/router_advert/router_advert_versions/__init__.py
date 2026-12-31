"""Factory for router advertisement mappers.

The shared class is returned directly on 1.4. The 1.5-only leaves live on the
subclass. A rolling string is 1.5. Only a string that contains ``1.4`` is 1.4.
"""

from ..router_advert import RouterAdvertMapper
from .v1_5 import RouterAdvertMapperV1_5


def get_router_advert_mapper(version: str) -> RouterAdvertMapper:
    """Return the router advertisement mapper for this device."""
    if "1.4" in version:
        return RouterAdvertMapper(version)
    return RouterAdvertMapperV1_5(version)


__all__ = ["RouterAdvertMapperV1_5", "get_router_advert_mapper"]
