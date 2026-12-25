"""VyOS 1.5 BGP mapper.

1.5-only leaves live here. Path methods do not re-check the node: the builder
already called ``require_node``.
"""

from typing import FrozenSet, List

from vyos_builders.value_checks import interface_name

from ..bgp import BgpMapper


class BgpMapperV1_5(BgpMapper):
    """VyOS 1.5 BGP mapper."""

    # Numeric leaves only 1.5 has (lab val_help). max-delay 0 disables.
    _RANGES = {
        **BgpMapper._RANGES,
        "bfd_strict_hold_time": (1, 4294967295),
        "input_queue_limit": (1, 4294967295),
        "output_queue_limit": (1, 4294967295),
        "update_delay_establish_wait": (1, 3600),
        "update_delay_max_delay": (0, 3600),
    }

    def redistribute_ipv4_protocols(self) -> FrozenSet[str]:
        return super().redistribute_ipv4_protocols() | {"nhrp"}

    def redistribute_ipv6_protocols(self) -> FrozenSet[str]:
        return super().redistribute_ipv6_protocols() | {"nhrp"}

    def redistribute_table_afis(self) -> FrozenSet[str]:
        return super().redistribute_table_afis() | {"ipv6-unicast"}

    def vrf_l2vpn_evpn_advertise_pip(self) -> bool:
        # The commit fails below a VRF and FRR keeps `advertise-pip ip (null)`,
        # after which every commit fails until FRR is restarted.
        return False

    def vrf_redistribute_table_afis(self) -> FrozenSet[str]:
        return self.redistribute_table_afis()

    def bmp_monitor_policies(self) -> FrozenSet[str]:
        return super().bmp_monitor_policies() | {"local-rib"}

    def as_notation_values(self) -> List[str]:
        return ["asdot", "asdot+"]

    def get_neighbor_remote_as_auto(self, neighbor: str) -> List[str]:
        """Marks ``remote-as auto`` (neighbor, peer-group, interface) as 1.5."""
        return self._neighbor(neighbor) + ["remote-as", "auto"]

    def get_neighbor_link_state(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["address-family", "link-state"]

    def get_peer_group_link_state(self, name: str) -> List[str]:
        return self._peer_group(name) + ["address-family", "link-state"]

    def get_neighbor_bfd_strict(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["bfd", "strict"]

    def get_neighbor_bfd_strict_hold_time(self, neighbor: str, value: str) -> List[str]:
        return self._neighbor(neighbor) + ["bfd", "strict", "hold-time", self._number("bfd_strict_hold_time", "bfd strict hold-time", value)]

    def get_neighbor_bfd_strict_hold_time_delete(self, neighbor: str) -> List[str]:
        return self._neighbor(neighbor) + ["bfd", "strict", "hold-time"]

    def get_peer_group_bfd_strict(self, name: str) -> List[str]:
        return self._peer_group(name) + ["bfd", "strict"]

    def get_peer_group_bfd_strict_hold_time(self, name: str, value: str) -> List[str]:
        return self._peer_group(name) + ["bfd", "strict", "hold-time", self._number("bfd_strict_hold_time", "bfd strict hold-time", value)]

    def get_peer_group_bfd_strict_hold_time_delete(self, name: str) -> List[str]:
        return self._peer_group(name) + ["bfd", "strict", "hold-time"]

    def get_peer_group_solo(self, name: str) -> List[str]:
        return self._peer_group(name) + ["solo"]

    def get_parameters_as_notation(self, value: str) -> List[str]:
        if value not in self.as_notation_values():
            raise ValueError(
                f"as-notation {value} is not supported on this device")
        return self._bgp() + ["parameters", "as-notation", value]

    def get_parameters_as_notation_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "as-notation"]

    def get_parameters_input_queue_limit(self, value: str) -> List[str]:
        return self._bgp() + ["parameters", "input-queue-limit", self._number("input_queue_limit", "parameters input-queue-limit", value)]

    def get_parameters_input_queue_limit_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "input-queue-limit"]

    def get_parameters_output_queue_limit(self, value: str) -> List[str]:
        return self._bgp() + ["parameters", "output-queue-limit", self._number("output_queue_limit", "parameters output-queue-limit", value)]

    def get_parameters_output_queue_limit_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "output-queue-limit"]

    def get_parameters_update_delay_establish_wait(self, value: str) -> List[str]:
        return self._bgp() + ["parameters", "update-delay", "establish-wait", self._number("update_delay_establish_wait", "parameters update-delay establish-wait", value)]

    def get_parameters_update_delay_establish_wait_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "update-delay", "establish-wait"]

    def get_parameters_update_delay_max_delay(self, value: str) -> List[str]:
        return self._bgp() + ["parameters", "update-delay", "max-delay", self._number("update_delay_max_delay", "parameters update-delay max-delay", value)]

    def get_parameters_update_delay_max_delay_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "update-delay", "max-delay"]

    def get_parameters_update_delay_delete(self) -> List[str]:
        return self._bgp() + ["parameters", "update-delay"]

    def get_bmp_target_source_interface(self, name: str, value: str) -> List[str]:
        return self._bmp_target(name) + ["source-interface", interface_name("bmp target source-interface", value)]

    def get_bmp_target_source_interface_delete(self, name: str) -> List[str]:
        return self._bmp_target(name) + ["source-interface"]
