"""Factory for the system mapper.

Both labs have version-only nodes, so each version has its subclass. A rolling
string is 1.5. Only a string that contains ``1.4`` is 1.4.
"""

from ..system import SystemMapper
from .v1_4 import SystemMapperV1_4
from .v1_5 import SystemMapperV1_5


def get_system_mapper(version: str) -> SystemMapper:
    """Return the 1.4 subclass on a 1.4 device, else the 1.5 subclass."""
    if "1.4" in version:
        return SystemMapperV1_4(version)
    return SystemMapperV1_5(version)


__all__ = ["SystemMapperV1_4", "SystemMapperV1_5", "get_system_mapper"]
