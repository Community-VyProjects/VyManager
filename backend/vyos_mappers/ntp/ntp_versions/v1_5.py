"""VyOS 1.5 NTP mapper.

``service ntp timestamp interface IFACE receive-filter`` exists only on 1.5.
"""

from typing import List

from ..ntp import BASE, NTPMapper

# Lab `allowed:` line of receive-filter on 1.5.
RECEIVE_FILTER_VALUES = ["all", "ntp", "ptp", "none"]


class NTPMapperV1_5(NTPMapper):
    """VyOS 1.5 NTP mapper with timestamp receive-filter."""

    def receive_filter_values(self) -> List[str]:
        return list(RECEIVE_FILTER_VALUES)

    def get_timestamp_interface_receive_filter(self, iface: str, value: str) -> List[str]:
        return BASE + ["timestamp", "interface", iface, "receive-filter", value]

    def get_timestamp_interface_receive_filter_delete(self, iface: str) -> List[str]:
        return BASE + ["timestamp", "interface", iface, "receive-filter"]
