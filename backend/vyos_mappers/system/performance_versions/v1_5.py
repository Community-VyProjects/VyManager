"""VyOS 1.5 system option performance mapper.

The 1.5 lab ``allowed:`` line of ``system option performance`` has five
profiles and neither of the two 1.4 names, and the leaf is ``multi:``.
"""

from typing import List

from ..performance import PERFORMANCE_OPTION, SystemPerformanceMapper


class SystemPerformanceMapperV1_5(SystemPerformanceMapper):
    """VyOS 1.5 system option performance mapper."""

    def get_valid_performance_options(self) -> List[PERFORMANCE_OPTION]:
        return [
            ("network-throughput", "Network throughput", "Tune for maximum network throughput"),
            ("network-latency", "Network latency", "Tune for low network latency"),
            ("power-save", "Power save", "Tune for low power consumption"),
            ("virtual-host", "Virtual host", "Tune for running guest virtual machines"),
            ("virtual-guest", "Virtual guest", "Tune for running inside a virtual machine"),
        ]

    def performance_is_multi(self) -> bool:
        return True
