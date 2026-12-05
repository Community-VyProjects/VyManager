"""Factory for DNS Dynamic mappers.

Both labs have the same leaves. The shared class carries the 1.4 values and is
returned directly on 1.4; the 1.5 subclass overrides the values that differ. A
rolling string is 1.5. Only a string that contains ``1.4`` is 1.4.
"""

from ..dns_dynamic import DNSDynamicMapper
from .v1_5 import DNSDynamicMapperV1_5


def get_dns_dynamic_mapper(version: str) -> DNSDynamicMapper:
    """Return the DNS Dynamic mapper for this device."""
    if "1.4" in version:
        return DNSDynamicMapper(version)
    return DNSDynamicMapperV1_5(version)


__all__ = ["DNSDynamicMapperV1_5", "get_dns_dynamic_mapper"]
