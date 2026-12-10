"""Factory for NTP mappers.

The shared class is returned directly on 1.4. ``local-stratum``, ``ptp``,
``source-address``, ``source-interface``, ``timestamp`` and the server
``interleave``/``ptp`` flags exist only on 1.5, so that version gets the
subclass.
There is no merge proxy and no empty 1.4 file.
"""

from ..ntp import NTPMapper
from .v1_5 import NTPMapperV1_5


def get_ntp_mapper(version: str) -> NTPMapper:
    """Return the shared mapper, or the 1.5 subclass.

    A rolling string is 1.5. Only a string that contains ``1.4`` is 1.4.
    """
    if "1.4" in version:
        return NTPMapper(version)
    return NTPMapperV1_5(version)
