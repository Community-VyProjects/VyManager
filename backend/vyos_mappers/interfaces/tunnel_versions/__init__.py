"""
Tunnel Interface Version-Specific Mappers

Factory function returns the appropriate mapper based on VyOS version.
"""

from ..tunnel import TunnelInterfaceMapper
from .v1_5 import TunnelMapper_v1_5


def get_tunnel_mapper(version: str) -> TunnelInterfaceMapper:
    """Return the tunnel interface mapper for this device.

    A rolling string is 1.5. Only a string that contains ``1.4`` is 1.4.
    """
    if "1.4" in version:
        return TunnelInterfaceMapper(version)
    return TunnelMapper_v1_5(version)


__all__ = ["TunnelMapper_v1_5", "get_tunnel_mapper"]
