"""Factory for LLDP mappers.

Each version has one leaf the other lacks (1.4 ``disable``, 1.5 ``mode``), so
both get a subclass of the shared class. A rolling string is 1.5. Only a
string that contains ``1.4`` is 1.4.
"""

from ..lldp import LLDPMapper
from .v1_4 import LLDPMapperV1_4
from .v1_5 import LLDPMapperV1_5


def get_lldp_mapper(version: str) -> LLDPMapper:
    """Return the LLDP mapper for this device."""
    if "1.4" in version:
        return LLDPMapperV1_4(version)
    return LLDPMapperV1_5(version)


__all__ = ["LLDPMapperV1_4", "LLDPMapperV1_5", "get_lldp_mapper"]
