"""VPP interface command mapper.

``interfaces vpp`` (bonding, bridge, gre, ipip, loopback, vxlan, xconnect)
exists only on VyOS 1.5. This shared class is the 1.4 mapper: it has no path
methods, reports no VPP node and empty value lists. The paths live on
``vpp_versions.v1_5.VppMapper_v1_5``. The builder calls ``require_node``
before it reads a path, so 1.4 gets a ``ValueError``.
"""

from typing import Any, Dict, FrozenSet, List, Tuple

from ..base import BaseFeatureMapper

VPP_NODE = "interfaces vpp"

# The 1.5 lab tag regexes for `interfaces vpp <type> <name>`, one per type;
# bridge reserves vppbr0.
VPP_NAME_PATTERN = (
    r"vppbond[0-9]+|vppbr(?!0$)[0-9]+|vppgre[0-9]+|vppipip[0-9]+"
    r"|vpplo[0-9]+|vppvxlan[0-9]+|vppxcon[0-9]+"
)


class VppInterfaceMapper(BaseFeatureMapper):
    # Version-only CLI node -> every path method under it (on the subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        VPP_NODE: (
            "get_bonding",
            "get_bonding_description",
            "get_bonding_description_path",
            "get_bonding_disable",
            "get_bonding_mac",
            "get_bonding_mac_path",
            "get_bonding_mtu",
            "get_bonding_mtu_path",
            "get_bonding_mode",
            "get_bonding_mode_path",
            "get_bonding_hash_policy",
            "get_bonding_hash_policy_path",
            "get_bonding_address",
            "get_bonding_address_path",
            "get_bonding_member",
            "get_bonding_member_path",
            "get_bonding_vif",
            "get_bonding_vif_address",
            "get_bonding_vif_address_path",
            "get_bonding_vif_description",
            "get_bonding_vif_description_path",
            "get_bonding_vif_disable",
            "get_bonding_vif_mtu",
            "get_bonding_vif_mtu_path",
            "get_bridge",
            "get_bridge_description",
            "get_bridge_description_path",
            "get_bridge_member",
            "get_bridge_member_path",
            "get_bridge_member_bvi",
            "get_gre",
            "get_gre_description",
            "get_gre_description_path",
            "get_gre_disable",
            "get_gre_address",
            "get_gre_address_path",
            "get_gre_mtu",
            "get_gre_mtu_path",
            "get_gre_remote",
            "get_gre_remote_path",
            "get_gre_source_address",
            "get_gre_source_address_path",
            "get_gre_tunnel_type",
            "get_gre_tunnel_type_path",
            "get_gre_key",
            "get_gre_key_path",
            "get_ipip",
            "get_ipip_description",
            "get_ipip_description_path",
            "get_ipip_disable",
            "get_ipip_address",
            "get_ipip_address_path",
            "get_ipip_mtu",
            "get_ipip_mtu_path",
            "get_ipip_remote",
            "get_ipip_remote_path",
            "get_ipip_source_address",
            "get_ipip_source_address_path",
            "get_loopback",
            "get_loopback_description",
            "get_loopback_description_path",
            "get_loopback_disable",
            "get_loopback_address",
            "get_loopback_address_path",
            "get_loopback_mac",
            "get_loopback_mac_path",
            "get_loopback_mtu",
            "get_loopback_mtu_path",
            "get_loopback_vif",
            "get_loopback_vif_address",
            "get_loopback_vif_address_path",
            "get_loopback_vif_description",
            "get_loopback_vif_description_path",
            "get_loopback_vif_disable",
            "get_loopback_vif_mtu",
            "get_loopback_vif_mtu_path",
            "get_vxlan",
            "get_vxlan_description",
            "get_vxlan_description_path",
            "get_vxlan_disable",
            "get_vxlan_address",
            "get_vxlan_address_path",
            "get_vxlan_mtu",
            "get_vxlan_mtu_path",
            "get_vxlan_remote",
            "get_vxlan_remote_path",
            "get_vxlan_source_address",
            "get_vxlan_source_address_path",
            "get_vxlan_vni",
            "get_vxlan_vni_path",
            "get_xconnect",
            "get_xconnect_description",
            "get_xconnect_description_path",
            "get_xconnect_disable",
            "get_xconnect_member",
            "get_xconnect_member_path",
        ),
    }

    # =========================================================================
    # Version allowlist
    # =========================================================================

    def versioned_nodes(self) -> FrozenSet[str]:
        """VPP nodes only some VyOS versions have.

        A node counts when every path method below it is on this mapper.
        Capabilities and the builder read this set instead of the version
        string.
        """
        return frozenset(
            node
            for node, methods in self._VERSIONED_NODES.items()
            if all(callable(getattr(self, method, None)) for method in methods)
        )

    def require_node(self, node: str) -> None:
        if node not in self.versioned_nodes():
            raise ValueError("VPP interfaces are not supported on this device")

    # =========================================================================
    # Value lists (lab ``allowed:``) and numeric bounds. The leaves do not
    # exist on 1.4.
    # =========================================================================

    def bonding_modes(self) -> List[str]:
        return []

    def bonding_hash_policies(self) -> List[str]:
        return []

    def gre_tunnel_types(self) -> List[str]:
        return []

    def vif_address_keywords(self) -> List[str]:
        return []

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {}

    # =========================================================================
    # Config read
    # =========================================================================

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .vpp_config_parse import parse_config as parse_vpp_config

        return parse_vpp_config(self, full_config)
