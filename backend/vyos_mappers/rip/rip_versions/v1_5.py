"""VyOS 1.5 RIP mapper.

``protocols rip redistribute nhrp`` exists only on 1.5.
"""

from typing import List

from ..rip import RipMapper


class RipMapperV1_5(RipMapper):
    """VyOS 1.5 RIP mapper with NHRP redistribute."""

    def redistribute_protocol_list(self) -> List[str]:
        return sorted([*super().redistribute_protocol_list(), "nhrp"])
