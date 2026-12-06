"""Factory for the DNS Forwarding mapper.

The shared class is returned directly on 1.4. The 1.5-only nodes live on the
subclass. A rolling string is 1.5. Only a string that contains ``1.4`` is 1.4.
"""

from ..dns_forwarding import DNSForwardingMapper
from .v1_5 import DNSForwardingMapperV1_5


def get_dns_forwarding_mapper(version: str) -> DNSForwardingMapper:
    """Return the shared mapper on 1.4, or the 1.5 subclass."""
    if "1.4" in version:
        return DNSForwardingMapper(version)
    return DNSForwardingMapperV1_5(version)


__all__ = ["DNSForwardingMapperV1_5", "get_dns_forwarding_mapper"]
