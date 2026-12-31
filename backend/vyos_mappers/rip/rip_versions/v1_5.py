"""VyOS 1.5 RIP mapper.

``protocols rip redistribute nhrp`` exists only on 1.5. The timers templates
are the same as on 1.4, but the routing daemon of 1.5 takes at most 32767, so
the commit of a larger timer fails.
"""

from typing import Dict, List

from ..rip import RipMapper

RANGES_V1_5: Dict[str, Dict[str, int]] = {
    "timer": {"min": 5, "max": 32767},
}


class RipMapperV1_5(RipMapper):
    """VyOS 1.5 RIP mapper with NHRP redistribute and its own timer bound."""

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {**super().ranges(), **{key: dict(bounds) for key, bounds in RANGES_V1_5.items()}}

    def redistribute_protocol_list(self) -> List[str]:
        return sorted(super().redistribute_protocol_list() + ["nhrp"])
