"""Factory for QoS mappers.

The shared class is returned directly on 1.4. The 1.5-only nodes live on the
subclass. A rolling string is 1.5. Only a string that contains ``1.4`` is 1.4.
"""

from ..qos import QoSMapper
from .v1_5 import QoSMapperV1_5


def get_qos_mapper(version: str) -> QoSMapper:
    """Return the QoS mapper for this device."""
    if "1.4" in version:
        return QoSMapper(version)
    return QoSMapperV1_5(version)


__all__ = ["QoSMapperV1_5", "get_qos_mapper"]
