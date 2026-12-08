"""Version-gating corrections from the 2026-07-09 audit (Domain 2).

- IS-IS 1.4 mapper: 1.5-only options must raise, not silently no-op —
  a direct API call setting TI-LFA on a 1.4 device used to return
  success while applying nothing.
- OSPF builder: redistribute nhrp is 1.5-only and must be rejected on
  1.4 instead of emitting an invalid path.
- ethernet/zones factories: version selection must substring-match like
  every other factory, not silently fall back to 1.5 on "1.4.0".
"""

import pytest

from vyos_builders.babel.babel_batch_builder import BabelBatchBuilder
from vyos_builders.bgp.bgp_batch_builder import BgpBatchBuilder
from vyos_builders.isis.isis_batch_builder import IsisBatchBuilder
from vyos_builders.ospf.ospf_batch_builder import OspfBatchBuilder
from vyos_builders.vrf.vrf_batch_builder import VrfBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.babel.babel_versions import get_babel_mapper
from vyos_mappers.bgp.bgp_versions import get_bgp_mapper
from vyos_mappers.firewall.zones_versions import get_firewall_zones_mapper
from vyos_mappers.interfaces.ethernet_versions import get_ethernet_mapper
from vyos_mappers.isis.isis_versions import get_isis_mapper
from vyos_mappers.ospf.ospf_versions import get_ospf_mapper
from vyos_mappers.vrf.vrf_bgp import VrfBgpMapper
from vyos_mappers.vrf.vrf_bgp_versions import get_vrf_bgp_mapper


def test_isis_v14_rejects_ti_lfa_instead_of_silent_noop():
    builder = IsisBatchBuilder(version="1.4")
    with pytest.raises(ValueError, match="interface fast-reroute is not supported"):
        builder.set_interface_ti_lfa("eth0")
    with pytest.raises(ValueError, match="segment-routing srv6 is not supported"):
        builder.set_sr_srv6_locator("LOC1")
    with pytest.raises(ValueError, match="traffic-engineering export is not supported"):
        builder.set_te_export()
    assert builder.get_operations() == []


def test_mappers_14_reject_redistribute_nhrp():
    babel = get_babel_mapper("1.4")
    with pytest.raises(ValueError, match="not supported"):
        babel.get_redistribute_ipv4("nhrp")
    with pytest.raises(ValueError, match="not supported"):
        babel.get_redistribute_ipv6("nhrp")
    ospf = get_ospf_mapper("1.4")
    with pytest.raises(ValueError, match="not supported"):
        ospf.get_redistribute("nhrp")
    bgp = get_bgp_mapper("1.4")
    with pytest.raises(ValueError, match="not supported"):
        bgp.get_af_redistribute("ipv4-unicast", "nhrp")
    vrf_builder = VrfBatchBuilder("1.4")
    with pytest.raises(ValueError, match="not supported"):
        vrf_builder.set_vrf_ospf_redistribute("blue", "nhrp")
    vrf_bgp = VrfBgpMapper("1.4")
    with pytest.raises(ValueError, match="not supported"):
        vrf_bgp.get_bgp_af_redistribute("blue", "ipv4-unicast", "nhrp")
    isis = get_isis_mapper("1.4")
    with pytest.raises(ValueError, match="not supported"):
        isis.get_redistribute_path("ipv4", "nhrp", "level-1")
    with pytest.raises(ValueError, match="not supported"):
        isis.get_redistribute_path("ipv6", "nhrp", "level-1")
    # VRF IS-IS ops run the global IS-IS builder.
    with pytest.raises(ValueError, match="not supported"):
        vrf_builder.set_vrf_isis_redistribute_ipv4("blue", "nhrp,level-1")


def test_mappers_14_delete_redistribute_nhrp():
    babel = get_babel_mapper("1.4")
    with pytest.raises(ValueError, match="not supported"):
        babel.get_redistribute_ipv4_delete("nhrp")
    # VRF OSPF deletes run the global OSPF builder, which checks the protocol.
    with pytest.raises(ValueError, match="redistribute nhrp is not supported"):
        VrfBatchBuilder("1.4").delete_vrf_ospf_redistribute("blue", "nhrp")
    isis = get_isis_mapper("1.4")
    with pytest.raises(ValueError, match="redistribute nhrp is not supported"):
        isis.get_redistribute_delete_path("ipv4", "nhrp", "level-1")
    # VRF IS-IS ops run the global IS-IS builder, which checks the protocol.
    with pytest.raises(ValueError, match="redistribute nhrp is not supported"):
        VrfBatchBuilder("1.4").delete_vrf_isis_redistribute_ipv4_protocol("blue", "nhrp")


@pytest.mark.parametrize("getter, args", [
    ("get_redistribute_delete_path", ("level-1",)),
    ("get_redistribute_protocol_delete_path", ()),
    ("get_redistribute_metric_delete_path", ("level-1",)),
    ("get_redistribute_route_map_delete_path", ("level-1",)),
])
@pytest.mark.parametrize("af, protocol", [("ipv4", "nhrp"), ("ipv6", "nhrp"), ("ipv6", "ospf")])
def test_isis_redistribute_deletes_check_the_allowlist(getter, args, af, protocol):
    isis = get_isis_mapper("1.4")
    with pytest.raises(ValueError, match=f"redistribute {protocol} is not supported"):
        getattr(isis, getter)(af, protocol, *args)


@pytest.mark.parametrize("getter, args, tail", [
    ("get_redistribute_delete_path", ("level-1",), ["level-1"]),
    ("get_redistribute_protocol_delete_path", (), []),
    ("get_redistribute_metric_delete_path", ("level-1",), ["level-1", "metric"]),
    ("get_redistribute_route_map_delete_path", ("level-1",), ["level-1", "route-map"]),
])
def test_isis_15_redistribute_nhrp_deletes(getter, args, tail):
    isis = get_isis_mapper("1.5")
    path = getattr(isis, getter)("ipv4", "nhrp", *args)
    assert path == ["protocols", "isis", "redistribute", "ipv4", "nhrp", *tail]


_SINGLE_FAMILY_REDISTRIBUTE_GETTERS = [
    ("get_redistribute", ()),
    ("get_redistribute_delete", ()),
    ("get_redistribute_metric", ("5",)),
    ("get_redistribute_metric_delete", ()),
    ("get_redistribute_route_map", ("RM",)),
    ("get_redistribute_route_map_delete", ()),
]


@pytest.mark.parametrize("mapper_key, protocol", [("ripng", "ospf"), ("ospfv3", "ospf"), ("ospfv3", "nhrp")])
@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("getter, args", _SINGLE_FAMILY_REDISTRIBUTE_GETTERS)
def test_ripng_ospfv3_redistribute_getters_check_the_allowlist(mapper_key, protocol, version, getter, args):
    mapper = CommandMapperRegistry.get_mapper(mapper_key, version)
    with pytest.raises(ValueError, match=f"redistribute {protocol} is not supported on this device"):
        getattr(mapper, getter)(protocol, *args)


def test_ospf_14_rejects_redistribute_nhrp():
    builder = OspfBatchBuilder(version="1.4")
    with pytest.raises(ValueError, match="not supported"):
        builder.set_redistribute("nhrp")
    # supported protocols still pass through
    builder.set_redistribute("bgp")
    assert builder.get_operations()


def test_ospf_15_allows_redistribute_nhrp():
    builder = OspfBatchBuilder(version="1.5")
    builder.set_redistribute("nhrp")
    assert builder.get_operations()[-1]["path"][-1] == "nhrp"


def test_babel_14_rejects_redistribute_nhrp():
    builder = BabelBatchBuilder(version="1.4")
    with pytest.raises(ValueError, match="not supported"):
        builder.set_redistribute_ipv4("nhrp")
    with pytest.raises(ValueError, match="not supported"):
        builder.set_redistribute_ipv6("nhrp")
    # supported protocols still pass through
    builder.set_redistribute_ipv4("bgp")
    assert builder.get_operations()
    with pytest.raises(ValueError, match="not supported"):
        builder.delete_redistribute_ipv4("nhrp")
    assert len(builder.get_operations()) == 1


def test_babel_15_allows_redistribute_nhrp():
    builder = BabelBatchBuilder(version="1.5")
    builder.set_redistribute_ipv4("nhrp")
    builder.set_redistribute_ipv6("nhrp")
    ops = builder.get_operations()
    assert ops[0]["path"] == ["protocols", "babel", "redistribute", "ipv4", "nhrp"]
    assert ops[1]["path"] == ["protocols", "babel", "redistribute", "ipv6", "nhrp"]


def test_bgp_14_rejects_redistribute_nhrp():
    builder = BgpBatchBuilder(version="1.4")
    with pytest.raises(ValueError, match="not supported"):
        builder.set_af_redistribute("ipv4-unicast", "nhrp")
    with pytest.raises(ValueError, match="not supported"):
        builder.set_af_redistribute_metric("ipv4-unicast", "nhrp", "10")
    with pytest.raises(ValueError, match="not supported"):
        builder.set_af_redistribute_route_map("ipv4-unicast", "nhrp", "RM")
    # supported protocols still pass through
    builder.set_af_redistribute("ipv4-unicast", "connected")
    assert builder.get_operations()


def test_bgp_15_allows_redistribute_nhrp():
    builder = BgpBatchBuilder(version="1.5")
    builder.set_af_redistribute("ipv4-unicast", "nhrp")
    assert builder.get_operations()[-1]["path"][-1] == "nhrp"


def test_vrf_bgp_14_rejects_redistribute_nhrp():
    builder = VrfBatchBuilder(version="1.4")
    with pytest.raises(ValueError, match="not supported"):
        builder.set_vrf_bgp_af_redistribute("blue", "ipv4-unicast,nhrp")
    with pytest.raises(ValueError, match="not supported"):
        builder.set_vrf_bgp_af_redistribute_metric("blue", "ipv4-unicast,nhrp,10")
    with pytest.raises(ValueError, match="not supported"):
        builder.set_vrf_bgp_af_redistribute_route_map("blue", "ipv4-unicast,nhrp,RM")


def test_vrf_ospf_14_rejects_redistribute_nhrp():
    builder = VrfBatchBuilder(version="1.4")
    with pytest.raises(ValueError, match="not supported"):
        builder.set_vrf_ospf_redistribute("blue", "nhrp")
    with pytest.raises(ValueError, match="not supported"):
        builder.set_vrf_ospf_redistribute_metric("blue", "nhrp,10")
    with pytest.raises(ValueError, match="not supported"):
        builder.set_vrf_ospf_redistribute_metric_type("blue", "nhrp,2")
    with pytest.raises(ValueError, match="not supported"):
        builder.set_vrf_ospf_redistribute_route_map("blue", "nhrp,RM")


def test_vrf_15_allows_redistribute_nhrp():
    builder = VrfBatchBuilder(version="1.5")
    builder.set_vrf_bgp_af_redistribute("blue", "ipv4-unicast,nhrp")
    builder.set_vrf_ospf_redistribute("blue", "nhrp")
    assert builder.get_operations()


def test_allowlist_rejects_unknown_redistribute_protocol():
    with pytest.raises(ValueError, match="not supported"):
        get_ospf_mapper("1.5").get_redistribute("not-a-protocol")
    with pytest.raises(ValueError, match="not supported"):
        get_babel_mapper("1.5").get_redistribute_ipv4("not-a-protocol")


def test_capabilities_read_mapper_allowlist():
    caps_14 = OspfBatchBuilder(version="1.4").get_capabilities()
    assert "nhrp" not in caps_14["features"]["redistribute"]["protocols"]
    caps_15 = OspfBatchBuilder(version="1.5").get_capabilities()
    assert "nhrp" in caps_15["features"]["redistribute"]["protocols"]
    babel_14 = BabelBatchBuilder(version="1.4").get_capabilities()
    assert "nhrp" not in babel_14["features"]["redistribute"]["protocols"]["ipv4"]
    babel_15 = BabelBatchBuilder(version="1.5").get_capabilities()
    assert "nhrp" in babel_15["features"]["redistribute"]["protocols"]["ipv4"]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_bgp_14_rejects_bmp_monitor_local_rib_and_15_accepts_it(version):
    """local-rib exists only on 1.5 (100.64.64.5). 1.4 has pre-policy and post-policy."""
    mapper = get_bgp_mapper(version)
    if version == "1.4":
        with pytest.raises(ValueError, match="not supported"):
            mapper.get_bmp_target_monitor("T1", "ipv4-unicast", "local-rib")
        builder = BgpBatchBuilder(version=version)
        with pytest.raises(ValueError, match="not supported"):
            builder.set_bmp_target_monitor("T1", "ipv4-unicast", "local-rib")
    else:
        assert mapper.get_bmp_target_monitor("T1", "ipv4-unicast", "local-rib")[-1] == "local-rib"
    assert mapper.get_bmp_target_monitor("T1", "ipv4-unicast", "pre-policy")[-1] == "pre-policy"
    assert mapper.get_bmp_target_monitor("T1", "ipv4-unicast", "post-policy")[-1] == "post-policy"


def test_bgp_capabilities_gate_local_rib_on_the_monitor_allowlist():
    caps_14 = BgpBatchBuilder(version="1.4").get_capabilities()
    caps_15 = BgpBatchBuilder(version="1.5").get_capabilities()
    assert "local-rib" not in caps_14["features"]["bmp"]["monitor_policies"]
    assert "local-rib" in caps_15["features"]["bmp"]["monitor_policies"]
    assert "pre-policy" in caps_14["features"]["bmp"]["monitor_policies"]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_vrf_bgp_builder_follows_global_bmp_allowlist(version):
    """VRF batch ops reuse the global BGP builder, and the VRF mapper keeps
    the same monitor allowlist: local-rib is 1.5-only on both."""
    mapper = get_vrf_bgp_mapper(version)
    builder = VrfBatchBuilder(version=version)
    if "1.4" in version:
        with pytest.raises(ValueError, match="not supported"):
            mapper.get_bgp_bmp_target_monitor("blue", "T1", "ipv4-unicast", "local-rib")
        with pytest.raises(ValueError, match="not supported"):
            builder.set_vrf_bgp_bmp_target_monitor("blue", "T1,ipv4-unicast,local-rib")
    else:
        assert mapper.get_bgp_bmp_target_monitor("blue", "T1", "ipv4-unicast", "local-rib")[-1] == "local-rib"
        builder.set_vrf_bgp_bmp_target_monitor("blue", "T1,ipv4-unicast,local-rib")
        assert builder.get_operations()[0]["path"][-1] == "local-rib"
    assert mapper.get_bgp_bmp_target_monitor("blue", "T1", "ipv4-unicast", "pre-policy")[-1] == "pre-policy"


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_allowlist_rejects_unknown_bmp_monitor_policy(version):
    with pytest.raises(ValueError, match="not supported"):
        get_bgp_mapper(version).get_bmp_target_monitor("T1", "ipv4-unicast", "not-a-policy")


@pytest.mark.parametrize("version", ["1.4", "1.4.0", "1.4.4 sagitta"])
def test_factories_substring_match_14(version):
    assert type(get_ethernet_mapper(version)).__name__ == "EthernetMapper_v1_4"
    assert type(get_firewall_zones_mapper(version)).__name__ == "FirewallZonesMapper_v1_4"


@pytest.mark.parametrize("version", ["1.5", "1.5.0", "2025.rolling"])
def test_factories_default_to_15(version):
    assert type(get_ethernet_mapper(version)).__name__ == "EthernetMapper_v1_5"
    assert type(get_firewall_zones_mapper(version)).__name__ == "FirewallZonesMapper_v1_5"
