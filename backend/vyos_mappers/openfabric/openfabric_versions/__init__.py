"""Factory for the OpenFabric mapper.

The 1.5 subclass holds the paths. The shared class is returned on 1.4, where
``protocols openfabric`` does not exist. A rolling string is 1.5. Only a
string that contains ``1.4`` is 1.4.
"""

from ..openfabric import OpenfabricMapper
from .v1_5 import OpenfabricMapperV1_5


def get_openfabric_mapper(version: str) -> OpenfabricMapper:
    """Return the shared mapper on 1.4, or the 1.5 subclass."""
    if "1.4" in version:
        return OpenfabricMapper(version)
    return OpenfabricMapperV1_5(version)


__all__ = ["OpenfabricMapperV1_5", "get_openfabric_mapper"]
