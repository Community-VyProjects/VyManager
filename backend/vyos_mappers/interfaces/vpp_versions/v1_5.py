"""VyOS 1.5 VPP interface mapper.

``interfaces vpp`` exists only on 1.5. Path methods do not re-check the node:
the builder already called ``require_node``.

Leaves under ``interfaces vpp`` (lab ``node.def``):

  bonding <vppbondN>      address (multi), description, disable, hash-policy,
                          mac, member interface (multi), mode, mtu,
                          vif <0-4094> (address multi, description, disable, mtu)
  bridge <vppbrN>         description, member interface <name> (tag) bvi
  gre <vppgreN>           address (multi), description, disable, key, mtu,
                          remote, source-address, tunnel-type
  ipip <vppipipN>         address (multi), description, disable, mtu, remote,
                          source-address
  loopback <vpploN>       address (multi), description, disable, mac, mtu,
                          vif <0-4094> (address multi, description, disable, mtu)
  vxlan <vppvxlanN>       address (multi), description, disable, mtu, remote,
                          source-address, vni
  xconnect <vppxconN>     description, disable, member interface (multi)
"""

from typing import Dict, List

from vyos_builders.value_checks import interface_name

from ..vpp import VppInterfaceMapper

BASE = ["interfaces", "vpp"]

# Numeric bounds from the lab validators.
RANGES_V1_5: Dict[str, Dict[str, int]] = {
    # Loopback and vif.
    "mtu": {"min": 68, "max": 16000},
    # Bond, GRE, IPIP and VXLAN verify run ``verify_mtu_ipv6``, which refuses an
    # MTU below 1280 unless ``ipv6 address no-default-link-local`` is set; VPP
    # interfaces have no ``ipv6`` node, so the floor always applies.
    "ipv6_mtu": {"min": 1280, "max": 16000},
    "vlan_id": {"min": 0, "max": 4094},
    "gre_key": {"min": 0, "max": 4294967295},
    "vni": {"min": 0, "max": 16777214},
}


class VppMapper_v1_5(VppInterfaceMapper):
    """VPP interface mapper for VyOS 1.5 and rolling."""

    # =========================================================================
    # Value lists (lab ``allowed:``) and numeric bounds
    # =========================================================================

    def bonding_modes(self) -> List[str]:
        return ["802.3ad", "active-backup", "broadcast", "round-robin", "xor-hash"]

    def bonding_hash_policies(self) -> List[str]:
        return ["layer2", "layer2+3", "layer3+4"]

    def gre_tunnel_types(self) -> List[str]:
        return ["erspan", "l3", "teb"]

    def vif_address_keywords(self) -> List[str]:
        return ["dhcp", "dhcpv6"]

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {**super().ranges(), **{key: dict(bounds) for key, bounds in RANGES_V1_5.items()}}

    # =========================================================================
    # Internal base helpers
    # =========================================================================

    def _bonding_base(self, name: str) -> List[str]:
        return BASE + ["bonding", interface_name("interface", name)]

    def _bridge_base(self, name: str) -> List[str]:
        return BASE + ["bridge", interface_name("interface", name)]

    def _gre_base(self, name: str) -> List[str]:
        return BASE + ["gre", interface_name("interface", name)]

    def _ipip_base(self, name: str) -> List[str]:
        return BASE + ["ipip", interface_name("interface", name)]

    def _loopback_base(self, name: str) -> List[str]:
        return BASE + ["loopback", interface_name("interface", name)]

    def _vxlan_base(self, name: str) -> List[str]:
        return BASE + ["vxlan", interface_name("interface", name)]

    def _xconnect_base(self, name: str) -> List[str]:
        return BASE + ["xconnect", interface_name("interface", name)]

    # =========================================================================
    # Bonding paths
    # =========================================================================

    def get_bonding(self, name: str) -> List[str]:
        return self._bonding_base(name)

    def get_bonding_description(self, name: str, description: str) -> List[str]:
        return self._bonding_base(name) + ["description", description]

    def get_bonding_description_path(self, name: str) -> List[str]:
        return self._bonding_base(name) + ["description"]

    def get_bonding_disable(self, name: str) -> List[str]:
        return self._bonding_base(name) + ["disable"]

    def get_bonding_mac(self, name: str, mac: str) -> List[str]:
        return self._bonding_base(name) + ["mac", mac]

    def get_bonding_mac_path(self, name: str) -> List[str]:
        return self._bonding_base(name) + ["mac"]

    def get_bonding_mtu(self, name: str, mtu: str) -> List[str]:
        return self._bonding_base(name) + ["mtu", mtu]

    def get_bonding_mtu_path(self, name: str) -> List[str]:
        return self._bonding_base(name) + ["mtu"]

    def get_bonding_mode(self, name: str, mode: str) -> List[str]:
        return self._bonding_base(name) + ["mode", mode]

    def get_bonding_mode_path(self, name: str) -> List[str]:
        return self._bonding_base(name) + ["mode"]

    def get_bonding_hash_policy(self, name: str, policy: str) -> List[str]:
        return self._bonding_base(name) + ["hash-policy", policy]

    def get_bonding_hash_policy_path(self, name: str) -> List[str]:
        return self._bonding_base(name) + ["hash-policy"]

    def get_bonding_address(self, name: str, address: str) -> List[str]:
        return self._bonding_base(name) + ["address", address]

    def get_bonding_address_path(self, name: str) -> List[str]:
        return self._bonding_base(name) + ["address"]

    def get_bonding_member(self, name: str, member: str) -> List[str]:
        return self._bonding_base(name) + ["member", "interface", interface_name("member interface", member)]

    def get_bonding_member_path(self, name: str) -> List[str]:
        return self._bonding_base(name) + ["member", "interface"]

    def get_bonding_vif(self, name: str, vlan_id: str) -> List[str]:
        return self._bonding_base(name) + ["vif", vlan_id]

    def get_bonding_vif_address(self, name: str, vlan_id: str, address: str) -> List[str]:
        return self._bonding_base(name) + ["vif", vlan_id, "address", address]

    def get_bonding_vif_address_path(self, name: str, vlan_id: str) -> List[str]:
        return self._bonding_base(name) + ["vif", vlan_id, "address"]

    def get_bonding_vif_description(self, name: str, vlan_id: str, description: str) -> List[str]:
        return self._bonding_base(name) + ["vif", vlan_id, "description", description]

    def get_bonding_vif_description_path(self, name: str, vlan_id: str) -> List[str]:
        return self._bonding_base(name) + ["vif", vlan_id, "description"]

    def get_bonding_vif_disable(self, name: str, vlan_id: str) -> List[str]:
        return self._bonding_base(name) + ["vif", vlan_id, "disable"]

    def get_bonding_vif_mtu(self, name: str, vlan_id: str, mtu: str) -> List[str]:
        return self._bonding_base(name) + ["vif", vlan_id, "mtu", mtu]

    def get_bonding_vif_mtu_path(self, name: str, vlan_id: str) -> List[str]:
        return self._bonding_base(name) + ["vif", vlan_id, "mtu"]

    # =========================================================================
    # Bridge paths
    # =========================================================================

    def get_bridge(self, name: str) -> List[str]:
        return self._bridge_base(name)

    def get_bridge_description(self, name: str, description: str) -> List[str]:
        return self._bridge_base(name) + ["description", description]

    def get_bridge_description_path(self, name: str) -> List[str]:
        return self._bridge_base(name) + ["description"]

    def get_bridge_member(self, name: str, member: str) -> List[str]:
        return self._bridge_base(name) + ["member", "interface", interface_name("member interface", member)]

    def get_bridge_member_path(self, name: str) -> List[str]:
        return self._bridge_base(name) + ["member", "interface"]

    def get_bridge_member_bvi(self, name: str, member: str) -> List[str]:
        return self.get_bridge_member(name, member) + ["bvi"]

    # =========================================================================
    # GRE paths
    # =========================================================================

    def get_gre(self, name: str) -> List[str]:
        return self._gre_base(name)

    def get_gre_description(self, name: str, description: str) -> List[str]:
        return self._gre_base(name) + ["description", description]

    def get_gre_description_path(self, name: str) -> List[str]:
        return self._gre_base(name) + ["description"]

    def get_gre_disable(self, name: str) -> List[str]:
        return self._gre_base(name) + ["disable"]

    def get_gre_address(self, name: str, address: str) -> List[str]:
        return self._gre_base(name) + ["address", address]

    def get_gre_address_path(self, name: str) -> List[str]:
        return self._gre_base(name) + ["address"]

    def get_gre_mtu(self, name: str, mtu: str) -> List[str]:
        return self._gre_base(name) + ["mtu", mtu]

    def get_gre_mtu_path(self, name: str) -> List[str]:
        return self._gre_base(name) + ["mtu"]

    def get_gre_remote(self, name: str, remote: str) -> List[str]:
        return self._gre_base(name) + ["remote", remote]

    def get_gre_remote_path(self, name: str) -> List[str]:
        return self._gre_base(name) + ["remote"]

    def get_gre_source_address(self, name: str, source: str) -> List[str]:
        return self._gre_base(name) + ["source-address", source]

    def get_gre_source_address_path(self, name: str) -> List[str]:
        return self._gre_base(name) + ["source-address"]

    def get_gre_tunnel_type(self, name: str, tunnel_type: str) -> List[str]:
        return self._gre_base(name) + ["tunnel-type", tunnel_type]

    def get_gre_tunnel_type_path(self, name: str) -> List[str]:
        return self._gre_base(name) + ["tunnel-type"]

    def get_gre_key(self, name: str, key: str) -> List[str]:
        return self._gre_base(name) + ["key", key]

    def get_gre_key_path(self, name: str) -> List[str]:
        return self._gre_base(name) + ["key"]

    # =========================================================================
    # IPIP paths
    # =========================================================================

    def get_ipip(self, name: str) -> List[str]:
        return self._ipip_base(name)

    def get_ipip_description(self, name: str, description: str) -> List[str]:
        return self._ipip_base(name) + ["description", description]

    def get_ipip_description_path(self, name: str) -> List[str]:
        return self._ipip_base(name) + ["description"]

    def get_ipip_disable(self, name: str) -> List[str]:
        return self._ipip_base(name) + ["disable"]

    def get_ipip_address(self, name: str, address: str) -> List[str]:
        return self._ipip_base(name) + ["address", address]

    def get_ipip_address_path(self, name: str) -> List[str]:
        return self._ipip_base(name) + ["address"]

    def get_ipip_mtu(self, name: str, mtu: str) -> List[str]:
        return self._ipip_base(name) + ["mtu", mtu]

    def get_ipip_mtu_path(self, name: str) -> List[str]:
        return self._ipip_base(name) + ["mtu"]

    def get_ipip_remote(self, name: str, remote: str) -> List[str]:
        return self._ipip_base(name) + ["remote", remote]

    def get_ipip_remote_path(self, name: str) -> List[str]:
        return self._ipip_base(name) + ["remote"]

    def get_ipip_source_address(self, name: str, source: str) -> List[str]:
        return self._ipip_base(name) + ["source-address", source]

    def get_ipip_source_address_path(self, name: str) -> List[str]:
        return self._ipip_base(name) + ["source-address"]

    # =========================================================================
    # Loopback paths
    # =========================================================================

    def get_loopback(self, name: str) -> List[str]:
        return self._loopback_base(name)

    def get_loopback_description(self, name: str, description: str) -> List[str]:
        return self._loopback_base(name) + ["description", description]

    def get_loopback_description_path(self, name: str) -> List[str]:
        return self._loopback_base(name) + ["description"]

    def get_loopback_disable(self, name: str) -> List[str]:
        return self._loopback_base(name) + ["disable"]

    def get_loopback_address(self, name: str, address: str) -> List[str]:
        return self._loopback_base(name) + ["address", address]

    def get_loopback_address_path(self, name: str) -> List[str]:
        return self._loopback_base(name) + ["address"]

    def get_loopback_mac(self, name: str, mac: str) -> List[str]:
        return self._loopback_base(name) + ["mac", mac]

    def get_loopback_mac_path(self, name: str) -> List[str]:
        return self._loopback_base(name) + ["mac"]

    def get_loopback_mtu(self, name: str, mtu: str) -> List[str]:
        return self._loopback_base(name) + ["mtu", mtu]

    def get_loopback_mtu_path(self, name: str) -> List[str]:
        return self._loopback_base(name) + ["mtu"]

    def get_loopback_vif(self, name: str, vlan_id: str) -> List[str]:
        return self._loopback_base(name) + ["vif", vlan_id]

    def get_loopback_vif_address(self, name: str, vlan_id: str, address: str) -> List[str]:
        return self._loopback_base(name) + ["vif", vlan_id, "address", address]

    def get_loopback_vif_address_path(self, name: str, vlan_id: str) -> List[str]:
        return self._loopback_base(name) + ["vif", vlan_id, "address"]

    def get_loopback_vif_description(self, name: str, vlan_id: str, description: str) -> List[str]:
        return self._loopback_base(name) + ["vif", vlan_id, "description", description]

    def get_loopback_vif_description_path(self, name: str, vlan_id: str) -> List[str]:
        return self._loopback_base(name) + ["vif", vlan_id, "description"]

    def get_loopback_vif_disable(self, name: str, vlan_id: str) -> List[str]:
        return self._loopback_base(name) + ["vif", vlan_id, "disable"]

    def get_loopback_vif_mtu(self, name: str, vlan_id: str, mtu: str) -> List[str]:
        return self._loopback_base(name) + ["vif", vlan_id, "mtu", mtu]

    def get_loopback_vif_mtu_path(self, name: str, vlan_id: str) -> List[str]:
        return self._loopback_base(name) + ["vif", vlan_id, "mtu"]

    # =========================================================================
    # VXLAN paths
    # =========================================================================

    def get_vxlan(self, name: str) -> List[str]:
        return self._vxlan_base(name)

    def get_vxlan_description(self, name: str, description: str) -> List[str]:
        return self._vxlan_base(name) + ["description", description]

    def get_vxlan_description_path(self, name: str) -> List[str]:
        return self._vxlan_base(name) + ["description"]

    def get_vxlan_disable(self, name: str) -> List[str]:
        return self._vxlan_base(name) + ["disable"]

    def get_vxlan_address(self, name: str, address: str) -> List[str]:
        return self._vxlan_base(name) + ["address", address]

    def get_vxlan_address_path(self, name: str) -> List[str]:
        return self._vxlan_base(name) + ["address"]

    def get_vxlan_mtu(self, name: str, mtu: str) -> List[str]:
        return self._vxlan_base(name) + ["mtu", mtu]

    def get_vxlan_mtu_path(self, name: str) -> List[str]:
        return self._vxlan_base(name) + ["mtu"]

    def get_vxlan_remote(self, name: str, remote: str) -> List[str]:
        return self._vxlan_base(name) + ["remote", remote]

    def get_vxlan_remote_path(self, name: str) -> List[str]:
        return self._vxlan_base(name) + ["remote"]

    def get_vxlan_source_address(self, name: str, source: str) -> List[str]:
        return self._vxlan_base(name) + ["source-address", source]

    def get_vxlan_source_address_path(self, name: str) -> List[str]:
        return self._vxlan_base(name) + ["source-address"]

    def get_vxlan_vni(self, name: str, vni: str) -> List[str]:
        return self._vxlan_base(name) + ["vni", vni]

    def get_vxlan_vni_path(self, name: str) -> List[str]:
        return self._vxlan_base(name) + ["vni"]

    # =========================================================================
    # XConnect paths
    # =========================================================================

    def get_xconnect(self, name: str) -> List[str]:
        return self._xconnect_base(name)

    def get_xconnect_description(self, name: str, description: str) -> List[str]:
        return self._xconnect_base(name) + ["description", description]

    def get_xconnect_description_path(self, name: str) -> List[str]:
        return self._xconnect_base(name) + ["description"]

    def get_xconnect_disable(self, name: str) -> List[str]:
        return self._xconnect_base(name) + ["disable"]

    def get_xconnect_member(self, name: str, member: str) -> List[str]:
        return self._xconnect_base(name) + ["member", "interface", interface_name("member interface", member)]

    def get_xconnect_member_path(self, name: str) -> List[str]:
        return self._xconnect_base(name) + ["member", "interface"]
