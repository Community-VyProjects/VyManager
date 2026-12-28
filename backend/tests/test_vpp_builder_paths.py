"""VPP interface builder: every op's path on 1.5, and the 1.4 gate.

``interfaces vpp`` exists only on VyOS 1.5 (lab ``node.def``). The shared
mapper holds no paths; the 1.5 subclass does. Every builder op goes through
``require_node``, so 1.4 raises ``ValueError`` (a 400 from the batch router)
and capabilities read the mapper allowlist, never the version string.
"""

import inspect
from pathlib import Path

import pytest

from vyos_builders.interfaces.vpp import VppInterfaceBuilderMixin
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.vpp import VPP_NODE, VppInterfaceMapper
from vyos_mappers.interfaces.vpp_versions import VppMapper_v1_5, get_vpp_mapper

ROLLING = "2026.09.23-0027-rolling"
V = ["interfaces", "vpp"]
OPS_RE = ("set_", "delete_")

# (op, args, op type, path)
CASES = [
    # Bonding
    ("set_bonding", ("vppbond0",), "set", V + ["bonding", "vppbond0"]),
    ("delete_bonding", ("vppbond0",), "delete", V + ["bonding", "vppbond0"]),
    ("set_bonding_description", ("vppbond0", "uplink"), "set", V + ["bonding", "vppbond0", "description", "uplink"]),
    ("delete_bonding_description", ("vppbond0",), "delete", V + ["bonding", "vppbond0", "description"]),
    ("set_bonding_disable", ("vppbond0",), "set", V + ["bonding", "vppbond0", "disable"]),
    ("delete_bonding_disable", ("vppbond0",), "delete", V + ["bonding", "vppbond0", "disable"]),
    ("set_bonding_mac", ("vppbond0", "00:11:22:33:44:55"), "set", V + ["bonding", "vppbond0", "mac", "00:11:22:33:44:55"]),
    ("delete_bonding_mac", ("vppbond0",), "delete", V + ["bonding", "vppbond0", "mac"]),
    ("set_bonding_mtu", ("vppbond0", "9000"), "set", V + ["bonding", "vppbond0", "mtu", "9000"]),
    ("delete_bonding_mtu", ("vppbond0",), "delete", V + ["bonding", "vppbond0", "mtu"]),
    ("set_bonding_mode", ("vppbond0", "active-backup"), "set", V + ["bonding", "vppbond0", "mode", "active-backup"]),
    ("delete_bonding_mode", ("vppbond0",), "delete", V + ["bonding", "vppbond0", "mode"]),
    ("set_bonding_hash_policy", ("vppbond0", "layer3+4"), "set", V + ["bonding", "vppbond0", "hash-policy", "layer3+4"]),
    ("delete_bonding_hash_policy", ("vppbond0",), "delete", V + ["bonding", "vppbond0", "hash-policy"]),
    ("set_bonding_address", ("vppbond0", "192.0.2.1/24"), "set", V + ["bonding", "vppbond0", "address", "192.0.2.1/24"]),
    ("delete_bonding_address", ("vppbond0", "192.0.2.1/24"), "delete", V + ["bonding", "vppbond0", "address", "192.0.2.1/24"]),
    ("delete_bonding_addresses", ("vppbond0",), "delete", V + ["bonding", "vppbond0", "address"]),
    ("set_bonding_member", ("vppbond0", "eth1"), "set", V + ["bonding", "vppbond0", "member", "interface", "eth1"]),
    ("delete_bonding_member", ("vppbond0", "eth1"), "delete", V + ["bonding", "vppbond0", "member", "interface", "eth1"]),
    ("delete_bonding_members", ("vppbond0",), "delete", V + ["bonding", "vppbond0", "member", "interface"]),
    ("set_bonding_vif", ("vppbond0", "10"), "set", V + ["bonding", "vppbond0", "vif", "10"]),
    ("delete_bonding_vif", ("vppbond0", "10"), "delete", V + ["bonding", "vppbond0", "vif", "10"]),
    ("set_bonding_vif_address", ("vppbond0", "10", "dhcp"), "set", V + ["bonding", "vppbond0", "vif", "10", "address", "dhcp"]),
    ("delete_bonding_vif_address", ("vppbond0", "10", "dhcp"), "delete", V + ["bonding", "vppbond0", "vif", "10", "address", "dhcp"]),
    ("delete_bonding_vif_addresses", ("vppbond0", "10"), "delete", V + ["bonding", "vppbond0", "vif", "10", "address"]),
    ("set_bonding_vif_description", ("vppbond0", "10", "users"), "set", V + ["bonding", "vppbond0", "vif", "10", "description", "users"]),
    ("delete_bonding_vif_description", ("vppbond0", "10"), "delete", V + ["bonding", "vppbond0", "vif", "10", "description"]),
    ("set_bonding_vif_disable", ("vppbond0", "10"), "set", V + ["bonding", "vppbond0", "vif", "10", "disable"]),
    ("delete_bonding_vif_disable", ("vppbond0", "10"), "delete", V + ["bonding", "vppbond0", "vif", "10", "disable"]),
    ("set_bonding_vif_mtu", ("vppbond0", "10", "1500"), "set", V + ["bonding", "vppbond0", "vif", "10", "mtu", "1500"]),
    ("delete_bonding_vif_mtu", ("vppbond0", "10"), "delete", V + ["bonding", "vppbond0", "vif", "10", "mtu"]),
    # Bridge
    ("set_bridge", ("vppbr1",), "set", V + ["bridge", "vppbr1"]),
    ("delete_bridge", ("vppbr1",), "delete", V + ["bridge", "vppbr1"]),
    ("set_bridge_description", ("vppbr1", "lan"), "set", V + ["bridge", "vppbr1", "description", "lan"]),
    ("delete_bridge_description", ("vppbr1",), "delete", V + ["bridge", "vppbr1", "description"]),
    ("set_bridge_member", ("vppbr1", "vpplo1"), "set", V + ["bridge", "vppbr1", "member", "interface", "vpplo1"]),
    ("delete_bridge_member", ("vppbr1", "vpplo1"), "delete", V + ["bridge", "vppbr1", "member", "interface", "vpplo1"]),
    ("delete_bridge_members", ("vppbr1",), "delete", V + ["bridge", "vppbr1", "member", "interface"]),
    ("set_bridge_member_bvi", ("vppbr1", "vpplo1"), "set", V + ["bridge", "vppbr1", "member", "interface", "vpplo1", "bvi"]),
    ("delete_bridge_member_bvi", ("vppbr1", "vpplo1"), "delete", V + ["bridge", "vppbr1", "member", "interface", "vpplo1", "bvi"]),
    # GRE
    ("delete_gre", ("vppgre0",), "delete", V + ["gre", "vppgre0"]),
    ("set_gre_description", ("vppgre0", "tun"), "set", V + ["gre", "vppgre0", "description", "tun"]),
    ("delete_gre_description", ("vppgre0",), "delete", V + ["gre", "vppgre0", "description"]),
    ("set_gre_disable", ("vppgre0",), "set", V + ["gre", "vppgre0", "disable"]),
    ("delete_gre_disable", ("vppgre0",), "delete", V + ["gre", "vppgre0", "disable"]),
    ("set_gre_address", ("vppgre0", "10.0.0.1/30"), "set", V + ["gre", "vppgre0", "address", "10.0.0.1/30"]),
    ("delete_gre_address", ("vppgre0", "10.0.0.1/30"), "delete", V + ["gre", "vppgre0", "address", "10.0.0.1/30"]),
    ("delete_gre_addresses", ("vppgre0",), "delete", V + ["gre", "vppgre0", "address"]),
    ("set_gre_mtu", ("vppgre0", "1476"), "set", V + ["gre", "vppgre0", "mtu", "1476"]),
    ("delete_gre_mtu", ("vppgre0",), "delete", V + ["gre", "vppgre0", "mtu"]),
    ("set_gre_remote", ("vppgre0", "203.0.113.2"), "set", V + ["gre", "vppgre0", "remote", "203.0.113.2"]),
    ("delete_gre_remote", ("vppgre0",), "delete", V + ["gre", "vppgre0", "remote"]),
    ("set_gre_source_address", ("vppgre0", "203.0.113.1"), "set", V + ["gre", "vppgre0", "source-address", "203.0.113.1"]),
    ("delete_gre_source_address", ("vppgre0",), "delete", V + ["gre", "vppgre0", "source-address"]),
    ("set_gre_tunnel_type", ("vppgre0", "teb"), "set", V + ["gre", "vppgre0", "tunnel-type", "teb"]),
    ("delete_gre_tunnel_type", ("vppgre0",), "delete", V + ["gre", "vppgre0", "tunnel-type"]),
    ("set_gre_key", ("vppgre0", "4294967295"), "set", V + ["gre", "vppgre0", "key", "4294967295"]),
    ("delete_gre_key", ("vppgre0",), "delete", V + ["gre", "vppgre0", "key"]),
    # IPIP
    ("delete_ipip", ("vppipip0",), "delete", V + ["ipip", "vppipip0"]),
    ("set_ipip_description", ("vppipip0", "tun"), "set", V + ["ipip", "vppipip0", "description", "tun"]),
    ("delete_ipip_description", ("vppipip0",), "delete", V + ["ipip", "vppipip0", "description"]),
    ("set_ipip_disable", ("vppipip0",), "set", V + ["ipip", "vppipip0", "disable"]),
    ("delete_ipip_disable", ("vppipip0",), "delete", V + ["ipip", "vppipip0", "disable"]),
    ("set_ipip_address", ("vppipip0", "2001:db8::1/64"), "set", V + ["ipip", "vppipip0", "address", "2001:db8::1/64"]),
    ("delete_ipip_address", ("vppipip0", "2001:db8::1/64"), "delete", V + ["ipip", "vppipip0", "address", "2001:db8::1/64"]),
    ("delete_ipip_addresses", ("vppipip0",), "delete", V + ["ipip", "vppipip0", "address"]),
    ("set_ipip_mtu", ("vppipip0", "1480"), "set", V + ["ipip", "vppipip0", "mtu", "1480"]),
    ("delete_ipip_mtu", ("vppipip0",), "delete", V + ["ipip", "vppipip0", "mtu"]),
    ("set_ipip_remote", ("vppipip0", "2001:db8:1::2"), "set", V + ["ipip", "vppipip0", "remote", "2001:db8:1::2"]),
    ("delete_ipip_remote", ("vppipip0",), "delete", V + ["ipip", "vppipip0", "remote"]),
    ("set_ipip_source_address", ("vppipip0", "2001:db8:1::1"), "set", V + ["ipip", "vppipip0", "source-address", "2001:db8:1::1"]),
    ("delete_ipip_source_address", ("vppipip0",), "delete", V + ["ipip", "vppipip0", "source-address"]),
    # Loopback
    ("set_loopback", ("vpplo1",), "set", V + ["loopback", "vpplo1"]),
    ("delete_loopback", ("vpplo1",), "delete", V + ["loopback", "vpplo1"]),
    ("set_loopback_description", ("vpplo1", "bvi"), "set", V + ["loopback", "vpplo1", "description", "bvi"]),
    ("delete_loopback_description", ("vpplo1",), "delete", V + ["loopback", "vpplo1", "description"]),
    ("set_loopback_disable", ("vpplo1",), "set", V + ["loopback", "vpplo1", "disable"]),
    ("delete_loopback_disable", ("vpplo1",), "delete", V + ["loopback", "vpplo1", "disable"]),
    ("set_loopback_address", ("vpplo1", "198.51.100.1/32"), "set", V + ["loopback", "vpplo1", "address", "198.51.100.1/32"]),
    ("delete_loopback_address", ("vpplo1", "198.51.100.1/32"), "delete", V + ["loopback", "vpplo1", "address", "198.51.100.1/32"]),
    ("delete_loopback_addresses", ("vpplo1",), "delete", V + ["loopback", "vpplo1", "address"]),
    ("set_loopback_mac", ("vpplo1", "02:00:00:00:00:01"), "set", V + ["loopback", "vpplo1", "mac", "02:00:00:00:00:01"]),
    ("delete_loopback_mac", ("vpplo1",), "delete", V + ["loopback", "vpplo1", "mac"]),
    ("set_loopback_mtu", ("vpplo1", "1500"), "set", V + ["loopback", "vpplo1", "mtu", "1500"]),
    ("delete_loopback_mtu", ("vpplo1",), "delete", V + ["loopback", "vpplo1", "mtu"]),
    ("set_loopback_vif", ("vpplo1", "0"), "set", V + ["loopback", "vpplo1", "vif", "0"]),
    ("delete_loopback_vif", ("vpplo1", "0"), "delete", V + ["loopback", "vpplo1", "vif", "0"]),
    ("set_loopback_vif_address", ("vpplo1", "4094", "192.0.2.5/32"), "set", V + ["loopback", "vpplo1", "vif", "4094", "address", "192.0.2.5/32"]),
    ("delete_loopback_vif_address", ("vpplo1", "4094", "192.0.2.5/32"), "delete", V + ["loopback", "vpplo1", "vif", "4094", "address", "192.0.2.5/32"]),
    ("delete_loopback_vif_addresses", ("vpplo1", "4094"), "delete", V + ["loopback", "vpplo1", "vif", "4094", "address"]),
    ("set_loopback_vif_description", ("vpplo1", "4094", "v"), "set", V + ["loopback", "vpplo1", "vif", "4094", "description", "v"]),
    ("delete_loopback_vif_description", ("vpplo1", "4094"), "delete", V + ["loopback", "vpplo1", "vif", "4094", "description"]),
    ("set_loopback_vif_disable", ("vpplo1", "4094"), "set", V + ["loopback", "vpplo1", "vif", "4094", "disable"]),
    ("delete_loopback_vif_disable", ("vpplo1", "4094"), "delete", V + ["loopback", "vpplo1", "vif", "4094", "disable"]),
    ("set_loopback_vif_mtu", ("vpplo1", "4094", "68"), "set", V + ["loopback", "vpplo1", "vif", "4094", "mtu", "68"]),
    ("delete_loopback_vif_mtu", ("vpplo1", "4094"), "delete", V + ["loopback", "vpplo1", "vif", "4094", "mtu"]),
    # VXLAN
    ("delete_vxlan", ("vppvxlan0",), "delete", V + ["vxlan", "vppvxlan0"]),
    ("set_vxlan_description", ("vppvxlan0", "overlay"), "set", V + ["vxlan", "vppvxlan0", "description", "overlay"]),
    ("delete_vxlan_description", ("vppvxlan0",), "delete", V + ["vxlan", "vppvxlan0", "description"]),
    ("set_vxlan_disable", ("vppvxlan0",), "set", V + ["vxlan", "vppvxlan0", "disable"]),
    ("delete_vxlan_disable", ("vppvxlan0",), "delete", V + ["vxlan", "vppvxlan0", "disable"]),
    ("set_vxlan_address", ("vppvxlan0", "10.1.0.1/24"), "set", V + ["vxlan", "vppvxlan0", "address", "10.1.0.1/24"]),
    ("delete_vxlan_address", ("vppvxlan0", "10.1.0.1/24"), "delete", V + ["vxlan", "vppvxlan0", "address", "10.1.0.1/24"]),
    ("delete_vxlan_addresses", ("vppvxlan0",), "delete", V + ["vxlan", "vppvxlan0", "address"]),
    ("set_vxlan_mtu", ("vppvxlan0", "16000"), "set", V + ["vxlan", "vppvxlan0", "mtu", "16000"]),
    ("delete_vxlan_mtu", ("vppvxlan0",), "delete", V + ["vxlan", "vppvxlan0", "mtu"]),
    ("set_vxlan_remote", ("vppvxlan0", "203.0.113.9"), "set", V + ["vxlan", "vppvxlan0", "remote", "203.0.113.9"]),
    ("delete_vxlan_remote", ("vppvxlan0",), "delete", V + ["vxlan", "vppvxlan0", "remote"]),
    ("set_vxlan_source_address", ("vppvxlan0", "203.0.113.1"), "set", V + ["vxlan", "vppvxlan0", "source-address", "203.0.113.1"]),
    ("delete_vxlan_source_address", ("vppvxlan0",), "delete", V + ["vxlan", "vppvxlan0", "source-address"]),
    ("set_vxlan_vni", ("vppvxlan0", "16777214"), "set", V + ["vxlan", "vppvxlan0", "vni", "16777214"]),
    ("delete_vxlan_vni", ("vppvxlan0",), "delete", V + ["vxlan", "vppvxlan0", "vni"]),
    # XConnect
    ("delete_xconnect", ("vppxcon0",), "delete", V + ["xconnect", "vppxcon0"]),
    ("set_xconnect_description", ("vppxcon0", "l2"), "set", V + ["xconnect", "vppxcon0", "description", "l2"]),
    ("delete_xconnect_description", ("vppxcon0",), "delete", V + ["xconnect", "vppxcon0", "description"]),
    ("set_xconnect_disable", ("vppxcon0",), "set", V + ["xconnect", "vppxcon0", "disable"]),
    ("delete_xconnect_disable", ("vppxcon0",), "delete", V + ["xconnect", "vppxcon0", "disable"]),
    ("set_xconnect_member", ("vppxcon0", "eth2"), "set", V + ["xconnect", "vppxcon0", "member", "interface", "eth2"]),
    ("delete_xconnect_member", ("vppxcon0", "eth2"), "delete", V + ["xconnect", "vppxcon0", "member", "interface", "eth2"]),
    ("delete_xconnect_members", ("vppxcon0",), "delete", V + ["xconnect", "vppxcon0", "member", "interface"]),
]


def _builder_ops():
    return sorted(
        name
        for name, _ in inspect.getmembers(VppInterfaceBuilderMixin, inspect.isfunction)
        if name.startswith(OPS_RE)
    )


def test_every_builder_op_has_a_golden_row():
    assert sorted(op for op, *_ in CASES) == _builder_ops()


@pytest.mark.parametrize("op,args,kind,path", CASES, ids=[c[0] for c in CASES])
def test_op_path_on_1_5(op, args, kind, path):
    builder = VppInterfaceBuilderMixin(ROLLING)
    getattr(builder, op)(*args)
    assert builder.get_operations() == [{"op": kind, "path": path}]


@pytest.mark.parametrize("op,args,kind,path", CASES, ids=[c[0] for c in CASES])
def test_op_raises_value_error_on_1_4(op, args, kind, path):
    builder = VppInterfaceBuilderMixin("1.4.3")
    with pytest.raises(ValueError, match="VPP interfaces are not supported"):
        getattr(builder, op)(*args)
    assert builder.is_empty()


def test_factory_returns_shared_class_on_1_4_and_subclass_otherwise():
    assert type(get_vpp_mapper("1.4.3")) is VppInterfaceMapper
    for version in ("1.5", ROLLING, "latest", "2025.11"):
        assert type(get_vpp_mapper(version)) is VppMapper_v1_5
    assert isinstance(CommandMapperRegistry.get_mapper("interface_vpp", ROLLING), VppMapper_v1_5)


def test_shared_class_has_no_paths_and_the_subclass_has_every_listed_path():
    methods = VppInterfaceMapper._VERSIONED_NODES[VPP_NODE]
    assert not [m for m in methods if hasattr(VppInterfaceMapper, m)]
    assert sorted(methods) == sorted(
        name for name, _ in inspect.getmembers(VppMapper_v1_5, inspect.isfunction) if name.startswith("get_")
    )
    assert VppInterfaceMapper("1.4").versioned_nodes() == frozenset()
    assert VppMapper_v1_5(ROLLING).versioned_nodes() == frozenset({VPP_NODE})


def test_no_mapper_init_override():
    assert "__init__" not in VppInterfaceMapper.__dict__
    assert "__init__" not in VppMapper_v1_5.__dict__


@pytest.mark.parametrize("version,supported", [("1.4.3", False), (ROLLING, True)])
def test_capabilities_follow_the_mapper(version, supported):
    caps = VppInterfaceBuilderMixin(version).get_capabilities()
    assert caps["supported"] is supported
    assert {k: v["supported"] for k, v in caps["features"].items()} == {
        k: supported for k in ("bonding", "bridge", "gre", "ipip", "loopback", "vxlan", "xconnect")
    }
    assert "version_info" not in caps
    values = caps["values"]
    if supported:
        assert values == {
            "bonding_modes": ["802.3ad", "active-backup", "broadcast", "round-robin", "xor-hash"],
            "bonding_hash_policies": ["layer2", "layer2+3", "layer3+4"],
            "gre_tunnel_types": ["erspan", "l3", "teb"],
            "vif_address_keywords": ["dhcp", "dhcpv6"],
        }
    else:
        assert all(v == [] for v in values.values())


def test_ranges_match_the_lab_validators_and_are_empty_on_1_4():
    assert VppInterfaceMapper("1.4.3").ranges() == {}
    assert VppMapper_v1_5(ROLLING).ranges() == {
        "mtu": {"min": 68, "max": 16000},
        # verify_mtu_ipv6 of bond, GRE, IPIP and VXLAN.
        "ipv6_mtu": {"min": 1280, "max": 16000},
        "vlan_id": {"min": 0, "max": 4094},
        "gre_key": {"min": 0, "max": 4294967295},
        "vni": {"min": 0, "max": 16777214},
    }


@pytest.mark.parametrize("version,mapper", [("1.4.3", VppInterfaceMapper), (ROLLING, VppMapper_v1_5)])
def test_capabilities_serve_the_mapper_ranges(monkeypatch, version, mapper):
    monkeypatch.setattr(mapper, "ranges", lambda self: {"mtu": {"min": 7, "max": 9}})
    assert VppInterfaceBuilderMixin(version).get_capabilities()["ranges"] == {"mtu": {"min": 7, "max": 9}}


def test_capabilities_read_the_allowlist_not_the_version(monkeypatch):
    """A 1.4 string with the subclass's allowlist reports VPP; no version check decides."""
    monkeypatch.setattr(VppInterfaceMapper, "versioned_nodes", lambda self: frozenset({VPP_NODE}))
    assert VppInterfaceBuilderMixin("1.4.3").get_capabilities()["supported"] is True
    monkeypatch.setattr(VppInterfaceMapper, "versioned_nodes", lambda self: frozenset())
    assert VppInterfaceBuilderMixin(ROLLING).get_capabilities()["supported"] is False


def test_builder_has_no_version_string_check():
    source = (Path(__file__).resolve().parents[1] / "vyos_builders/interfaces/vpp.py").read_text()
    assert '"1.5" in' not in source and '"latest" in' not in source
