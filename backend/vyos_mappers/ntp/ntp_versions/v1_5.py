"""VyOS 1.5 NTP mapper.

``service ntp`` gains ``local-stratum``, ``ptp [port]``, ``source-address``
(multi), ``source-interface``, ``timestamp interface <if> [receive-filter]``
and the server flags ``interleave`` and ``ptp`` on 1.5.
"""

from typing import Dict, List

from vyos_builders.value_checks import interface_name

from ..ntp import BASE, NTPMapper

# Lab `allowed:` line of receive-filter on 1.5.
RECEIVE_FILTER_VALUES = ["all", "ntp", "ptp", "none"]

# Lab `val_help` bounds on 1.5.
RANGES_V1_5: Dict[str, Dict[str, int]] = {
    "local_stratum": {"min": 1, "max": 15},
    "ptp_port": {"min": 1, "max": 65535},
}


class NTPMapperV1_5(NTPMapper):
    """VyOS 1.5 NTP mapper."""

    def receive_filter_values(self) -> List[str]:
        return list(RECEIVE_FILTER_VALUES)

    def timestamp_interface_keywords(self) -> List[str]:
        """What ``timestamp interface`` takes beside an interface name."""
        return ["all"]

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {**super().ranges(), **{key: dict(bounds) for key, bounds in RANGES_V1_5.items()}}

    # Local stratum (single value 1-15)
    def get_local_stratum(self, value: str) -> List[str]:
        return BASE + ["local-stratum", value]

    def get_local_stratum_delete(self) -> List[str]:
        return BASE + ["local-stratum"]

    # PTP transport (plain node with an optional port)
    def get_ptp(self) -> List[str]:
        return BASE + ["ptp"]

    def get_ptp_delete(self) -> List[str]:
        return BASE + ["ptp"]

    def get_ptp_port(self, port: str) -> List[str]:
        return BASE + ["ptp", "port", port]

    def get_ptp_port_delete(self) -> List[str]:
        return BASE + ["ptp", "port"]

    # Server flags (presence nodes)
    def get_server_interleave(self, name: str) -> List[str]:
        return BASE + ["server", name, "interleave"]

    def get_server_ptp(self, name: str) -> List[str]:
        return BASE + ["server", name, "ptp"]

    # Source address (multi-value)
    def get_source_address(self, address: str) -> List[str]:
        return BASE + ["source-address", address]

    def get_source_address_delete(self, address: str) -> List[str]:
        return BASE + ["source-address", address]

    def get_all_source_addresses_delete(self) -> List[str]:
        return BASE + ["source-address"]

    # Source interface (single value)
    def get_source_interface(self, name: str) -> List[str]:
        return BASE + ["source-interface", interface_name("source-interface", name)]

    def get_source_interface_delete(self) -> List[str]:
        return BASE + ["source-interface"]

    # Hardware timestamping (tag node with an optional receive-filter)
    def get_timestamp_delete(self) -> List[str]:
        return BASE + ["timestamp"]

    def _timestamp_interface(self, iface: str) -> List[str]:
        return BASE + ["timestamp", "interface", interface_name("timestamp interface", iface)]

    def get_timestamp_interface(self, iface: str) -> List[str]:
        return self._timestamp_interface(iface)

    def get_timestamp_interface_delete(self, iface: str) -> List[str]:
        return self._timestamp_interface(iface)

    def get_timestamp_interface_receive_filter(self, iface: str, value: str) -> List[str]:
        return self._timestamp_interface(iface) + ["receive-filter", value]

    def get_timestamp_interface_receive_filter_delete(self, iface: str) -> List[str]:
        return self._timestamp_interface(iface) + ["receive-filter"]
