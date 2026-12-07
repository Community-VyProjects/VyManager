"""Factory for NHRP mappers.

The labs name the pass phrase, hold time and static map differently, and each
has nodes the other lacks, so both get a subclass of the shared class. A
rolling string is 1.5. Only a string that contains ``1.4`` is 1.4.
"""

from ..nhrp import NhrpMapper
from .v1_4 import NhrpMapperV1_4
from .v1_5 import NhrpMapperV1_5


def get_nhrp_mapper(version: str) -> NhrpMapper:
    """Return the NHRP mapper for this device."""
    if "1.4" in version:
        return NhrpMapperV1_4(version)
    return NhrpMapperV1_5(version)


__all__ = ["NhrpMapperV1_4", "NhrpMapperV1_5", "get_nhrp_mapper"]
