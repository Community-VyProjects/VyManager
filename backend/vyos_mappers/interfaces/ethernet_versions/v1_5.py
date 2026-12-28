"""VyOS 1.5 ethernet interface mapper.

Holds the path methods for the leaves only 1.5 has (lab ``node.def``):
``interrupt-coalescing`` (whole tree), ``switchdev``, ``offload rx``, and
``dhcpv6-options no-request-dns`` / ``no-request-domain-name`` and
``ipv6 address interface-identifier`` on the interface and every vif, vif-s
and vif-c, and the ``interface-address`` validator on ``address``. The builder
already called ``require_node`` before it reaches the paths, so they do not
check again.
"""

from typing import Dict, List

from ..ethernet import EthernetInterfaceMapper

# Bounds of the leaves only 1.5 has (``interrupt-coalescing``).
RANGES_V1_5: Dict[str, Dict[str, int]] = {
    "coalesce_usecs": {"min": 0, "max": 16384},
    "coalesce_count": {"min": 0, "max": 4294967295},
}


class EthernetMapper_v1_5(EthernetInterfaceMapper):
    """Ethernet interface mapper for VyOS 1.5 and rolling."""

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {**super().ranges(), **{key: dict(bounds) for key, bounds in RANGES_V1_5.items()}}

    def address_allows_ipv6_network(self) -> bool:
        """1.5 validates ``address`` as ``interface-address`` (2001:db8::/64 commits)."""
        return True

    # ========================================================================
    # Interface paths
    # ========================================================================

    def get_dhcpv6_options_no_request_dns(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "no-request-dns"]

    def get_dhcpv6_options_no_request_domain_name(self, interface: str) -> List[str]:
        return self._base(interface) + ["dhcpv6-options", "no-request-domain-name"]

    def get_ipv6_address_interface_identifier(self, interface: str, identifier: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "interface-identifier", identifier]

    def get_ipv6_address_interface_identifier_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["ipv6", "address", "interface-identifier"]

    def get_offload_rx(self, interface: str) -> List[str]:
        return self._base(interface) + ["offload", "rx"]

    def get_switchdev(self, interface: str) -> List[str]:
        return self._base(interface) + ["switchdev"]

    def get_interrupt_coalescing_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing"]

    def get_interrupt_coalescing_adaptive_rx(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "adaptive-rx"]

    def get_interrupt_coalescing_adaptive_tx(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "adaptive-tx"]

    def get_interrupt_coalescing_cqe_mode_rx(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "cqe-mode-rx"]

    def get_interrupt_coalescing_cqe_mode_tx(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "cqe-mode-tx"]

    def get_interrupt_coalescing_pkt_rate_high(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "pkt-rate-high", value]

    def get_interrupt_coalescing_pkt_rate_high_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "pkt-rate-high"]

    def get_interrupt_coalescing_pkt_rate_low(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "pkt-rate-low", value]

    def get_interrupt_coalescing_pkt_rate_low_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "pkt-rate-low"]

    def get_interrupt_coalescing_rx_frame_high(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "rx-frame-high", value]

    def get_interrupt_coalescing_rx_frame_high_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "rx-frame-high"]

    def get_interrupt_coalescing_rx_frame_low(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "rx-frame-low", value]

    def get_interrupt_coalescing_rx_frame_low_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "rx-frame-low"]

    def get_interrupt_coalescing_rx_frames(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "rx-frames", value]

    def get_interrupt_coalescing_rx_frames_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "rx-frames"]

    def get_interrupt_coalescing_rx_frames_irq(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "rx-frames-irq", value]

    def get_interrupt_coalescing_rx_frames_irq_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "rx-frames-irq"]

    def get_interrupt_coalescing_rx_usecs(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "rx-usecs", value]

    def get_interrupt_coalescing_rx_usecs_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "rx-usecs"]

    def get_interrupt_coalescing_rx_usecs_high(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "rx-usecs-high", value]

    def get_interrupt_coalescing_rx_usecs_high_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "rx-usecs-high"]

    def get_interrupt_coalescing_rx_usecs_irq(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "rx-usecs-irq", value]

    def get_interrupt_coalescing_rx_usecs_irq_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "rx-usecs-irq"]

    def get_interrupt_coalescing_rx_usecs_low(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "rx-usecs-low", value]

    def get_interrupt_coalescing_rx_usecs_low_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "rx-usecs-low"]

    def get_interrupt_coalescing_sample_interval(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "sample-interval", value]

    def get_interrupt_coalescing_sample_interval_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "sample-interval"]

    def get_interrupt_coalescing_stats_block_usecs(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "stats-block-usecs", value]

    def get_interrupt_coalescing_stats_block_usecs_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "stats-block-usecs"]

    def get_interrupt_coalescing_tx_aggr_max_bytes(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "tx-aggr-max-bytes", value]

    def get_interrupt_coalescing_tx_aggr_max_bytes_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "tx-aggr-max-bytes"]

    def get_interrupt_coalescing_tx_aggr_max_frames(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "tx-aggr-max-frames", value]

    def get_interrupt_coalescing_tx_aggr_max_frames_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "tx-aggr-max-frames"]

    def get_interrupt_coalescing_tx_aggr_time_usecs(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "tx-aggr-time-usecs", value]

    def get_interrupt_coalescing_tx_aggr_time_usecs_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "tx-aggr-time-usecs"]

    def get_interrupt_coalescing_tx_frame_high(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "tx-frame-high", value]

    def get_interrupt_coalescing_tx_frame_high_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "tx-frame-high"]

    def get_interrupt_coalescing_tx_frame_low(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "tx-frame-low", value]

    def get_interrupt_coalescing_tx_frame_low_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "tx-frame-low"]

    def get_interrupt_coalescing_tx_frames(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "tx-frames", value]

    def get_interrupt_coalescing_tx_frames_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "tx-frames"]

    def get_interrupt_coalescing_tx_frames_irq(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "tx-frames-irq", value]

    def get_interrupt_coalescing_tx_frames_irq_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "tx-frames-irq"]

    def get_interrupt_coalescing_tx_usecs(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "tx-usecs", value]

    def get_interrupt_coalescing_tx_usecs_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "tx-usecs"]

    def get_interrupt_coalescing_tx_usecs_high(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "tx-usecs-high", value]

    def get_interrupt_coalescing_tx_usecs_high_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "tx-usecs-high"]

    def get_interrupt_coalescing_tx_usecs_irq(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "tx-usecs-irq", value]

    def get_interrupt_coalescing_tx_usecs_irq_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "tx-usecs-irq"]

    def get_interrupt_coalescing_tx_usecs_low(self, interface: str, value: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "tx-usecs-low", value]

    def get_interrupt_coalescing_tx_usecs_low_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["interrupt-coalescing", "tx-usecs-low"]

    # ========================================================================
    # VIF (802.1q VLAN) paths
    # ========================================================================

    def get_vif_dhcpv6_options_no_request_dns(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options", "no-request-dns"]

    def get_vif_dhcpv6_options_no_request_domain_name(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["dhcpv6-options", "no-request-domain-name"]

    def get_vif_ipv6_address_interface_identifier(self, interface: str, vlan_id: str, identifier: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "address", "interface-identifier", identifier]

    def get_vif_ipv6_address_interface_identifier_path(self, interface: str, vlan_id: str) -> List[str]:
        return self._vif_base(interface, vlan_id) + ["ipv6", "address", "interface-identifier"]

    # ========================================================================
    # VIF-S (QinQ service VLAN) paths
    # ========================================================================

    def get_vif_s_dhcpv6_options_no_request_dns(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcpv6-options", "no-request-dns"]

    def get_vif_s_dhcpv6_options_no_request_domain_name(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["dhcpv6-options", "no-request-domain-name"]

    def get_vif_s_ipv6_address_interface_identifier(self, interface: str, s_vlan_id: str, identifier: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ipv6", "address", "interface-identifier", identifier]

    def get_vif_s_ipv6_address_interface_identifier_path(self, interface: str, s_vlan_id: str) -> List[str]:
        return self._vif_s_base(interface, s_vlan_id) + ["ipv6", "address", "interface-identifier"]

    # ========================================================================
    # VIF-C (QinQ customer VLAN) paths
    # ========================================================================

    def get_vif_c_dhcpv6_options_no_request_dns(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcpv6-options", "no-request-dns"]

    def get_vif_c_dhcpv6_options_no_request_domain_name(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["dhcpv6-options", "no-request-domain-name"]

    def get_vif_c_ipv6_address_interface_identifier(self, interface: str, s_vlan_id: str, c_vlan_id: str, identifier: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ipv6", "address", "interface-identifier", identifier]

    def get_vif_c_ipv6_address_interface_identifier_path(self, interface: str, s_vlan_id: str, c_vlan_id: str) -> List[str]:
        return self._vif_c_base(interface, s_vlan_id, c_vlan_id) + ["ipv6", "address", "interface-identifier"]
