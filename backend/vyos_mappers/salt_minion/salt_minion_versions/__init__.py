"""Factory for the Salt Minion mapper.

The 1.4 subclass holds the paths. The shared class is returned on 1.5, where
``service salt-minion`` does not exist. A rolling string is 1.5. Only a
string that contains ``1.4`` is 1.4.
"""

from ..salt_minion import SaltMinionMapper
from .v1_4 import SaltMinionMapperV1_4


def get_salt_minion_mapper(version: str) -> SaltMinionMapper:
    """Return the 1.4 subclass, or the shared mapper."""
    if "1.4" in version:
        return SaltMinionMapperV1_4(version)
    return SaltMinionMapper(version)


__all__ = ["SaltMinionMapperV1_4", "get_salt_minion_mapper"]
