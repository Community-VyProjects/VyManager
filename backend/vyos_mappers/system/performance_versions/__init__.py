"""Factory for the system option performance mapper.

Both labs have the leaf; only the profile list differs. 1.4 uses the shared
class, everything else (1.5 and rolling) the 1.5 subclass.
"""

from ..performance import SystemPerformanceMapper
from .v1_5 import SystemPerformanceMapperV1_5


def get_system_performance_mapper(version: str) -> SystemPerformanceMapper:
    """Return the shared class on a 1.4 device, else the 1.5 subclass."""
    if "1.4" in version:
        return SystemPerformanceMapper(version)
    return SystemPerformanceMapperV1_5(version)


__all__ = ["SystemPerformanceMapperV1_5", "get_system_performance_mapper"]
