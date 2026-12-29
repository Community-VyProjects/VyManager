"""BGP version wiring is a subclass factory, not a merge proxy.

validateTmplPath on VyOS 1.4 (100.64.64.4) and 1.5 rolling (100.64.64.5):
nhrp redistribute, ipv6 redistribute table, neighbor/peer-group link-state,
bfd strict, peer-group solo, as-notation, queue limits, update-delay,
bmp local-rib, and bmp source-interface exist only on 1.5.
"""

from pathlib import Path

import pytest

from vyos_builders.bgp.bgp_batch_builder import BgpBatchBuilder
from vyos_mappers.bgp.bgp import BgpMapper
from vyos_mappers.bgp.bgp_versions import get_bgp_mapper
from vyos_mappers.bgp.bgp_versions.v1_5 import BgpMapperV1_5


FACTORY = (
    Path(__file__).resolve().parents[1]
    / "vyos_mappers"
    / "bgp"
    / "bgp_versions"
    / "__init__.py"
)


def test_factory_returns_shared_on_1_4_and_subclass_on_rolling():
    assert type(get_bgp_mapper("1.4")) is BgpMapper
    assert type(get_bgp_mapper("1.4.3")) is BgpMapper
    assert isinstance(get_bgp_mapper("1.5"), BgpMapperV1_5)
    assert isinstance(get_bgp_mapper("2026.09.23-rolling"), BgpMapperV1_5)
    assert isinstance(get_bgp_mapper("latest"), BgpMapperV1_5)
    factory = FACTORY.read_text()
    assert "__getattr__" not in factory
    assert "MergedMapper" not in factory
    assert "v1_4" not in factory
    assert not (FACTORY.parent / "v1_4.py").exists()


def test_base_allowlist_does_not_read_version():
    on_15 = BgpMapper("1.5")
    on_14 = BgpMapper("1.4")
    assert on_15.redistribute_ipv4_protocols() == on_14.redistribute_ipv4_protocols()
    assert "nhrp" not in on_15.redistribute_ipv4_protocols()
    assert "nhrp" not in on_15.redistribute_ipv6_protocols()
    assert on_15.redistribute_table_afis() == frozenset({"ipv4-unicast"})
    assert "local-rib" not in on_15.bmp_monitor_policies()
    assert on_15.versioned_nodes() == frozenset()
    assert on_15.as_notation_values() == []


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_the_families_that_redistribute_are_the_two_unicast_ones(version):
    mapper = get_bgp_mapper(version)
    assert mapper.redistribute_afis() == frozenset({"ipv4-unicast", "ipv6-unicast"})
    for afi in mapper.address_families():
        assert (afi in mapper.redistribute_afis()) == bool(mapper.redistribute_protocols(afi))


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_redistribute_node_delete_follows_the_mapper_s_families(monkeypatch, version):
    """The gate is the shared ``supported`` over ``redistribute_afis``, not a second list."""
    mapper = type(get_bgp_mapper(version))
    assert BgpBatchBuilder(version).delete_af_redistribute_all("ipv6-unicast").get_operations()[0]["path"][-2:] == [
        "ipv6-unicast", "redistribute",
    ]
    monkeypatch.setattr(mapper, "redistribute_ipv6_protocols", lambda self: frozenset())
    builder = BgpBatchBuilder(version)
    with pytest.raises(ValueError, match="^redistribute address-family ipv6-unicast is not supported on this device$"):
        builder.delete_af_redistribute_all("ipv6-unicast")
    assert builder.get_operations() == []
    monkeypatch.setattr(mapper, "redistribute_afis", lambda self: frozenset({"ipv4-multicast"}))
    assert BgpBatchBuilder(version).delete_af_redistribute_all("ipv4-multicast").get_operations()[0]["path"][-2:] == [
        "ipv4-multicast", "redistribute",
    ]


def test_v14_mapper_rejects_1_5_leaves():
    mapper = get_bgp_mapper("1.4.3")
    assert type(mapper) is BgpMapper
    with pytest.raises(ValueError, match="not supported"):
        mapper.get_af_redistribute("ipv4-unicast", "nhrp")
    with pytest.raises(ValueError, match="not supported"):
        mapper.get_af_redistribute_table("ipv6-unicast", "10")
    assert mapper.get_af_redistribute_table("ipv4-unicast", "10")[-2:] == ["table", "10"]
    with pytest.raises(ValueError, match="not supported"):
        mapper.require_node("as-notation")
    with pytest.raises(ValueError, match="not supported"):
        mapper.require_node("peer-group solo")


def test_v15_subclass_owns_leaves_not_the_version_string():
    mapper = BgpMapperV1_5("1.4.2")
    assert "nhrp" in mapper.redistribute_ipv4_protocols()
    assert "nhrp" in mapper.redistribute_ipv6_protocols()
    assert "ipv6-unicast" in mapper.redistribute_table_afis()
    assert "local-rib" in mapper.bmp_monitor_policies()
    assert mapper.as_notation_values() == ["asdot", "asdot+"]
    assert "as-notation" in mapper.versioned_nodes()
    assert mapper.get_parameters_as_notation("asdot") == [
        "protocols", "bgp", "parameters", "as-notation", "asdot",
    ]
    assert mapper.get_neighbor_link_state("192.0.2.1")[-2:] == ["address-family", "link-state"]
    assert mapper.get_peer_group_solo("UPSTREAM")[-1] == "solo"
    assert mapper.get_bmp_target_source_interface("T1", "eth0")[-2:] == ["source-interface", "eth0"]


def test_nhrp_capability_reads_the_mapper(monkeypatch):
    """A handwritten version check in get_capabilities() would ignore this."""
    monkeypatch.setattr(
        BgpMapperV1_5,
        "redistribute_ipv4_protocols",
        lambda self: BgpMapper.redistribute_ipv4_protocols(self),
    )
    monkeypatch.setattr(
        BgpMapperV1_5,
        "redistribute_ipv6_protocols",
        lambda self: BgpMapper.redistribute_ipv6_protocols(self),
    )
    caps = BgpBatchBuilder(version="1.5").get_capabilities()
    assert "redistribute_nhrp" not in caps["features"]
    assert "redistribute_protocols" not in caps
    assert "nhrp" not in caps["features"]["redistribute"]["protocols"]["ipv4-unicast"]
    assert "nhrp" not in caps["features"]["redistribute"]["protocols"]["ipv6-unicast"]
    assert "version_info" not in caps
    builder = BgpBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match="not supported"):
        builder.set_af_redistribute("ipv4-unicast", "nhrp")
    assert builder.get_operations() == []


def test_capabilities_do_not_read_a_version_string():
    caps = BgpBatchBuilder(version="2026.09.23-rolling").get_capabilities()
    assert "version_info" not in caps
    assert caps["features"]["as_notation"]["values"] == ["asdot", "asdot+"]
    assert "ipv6-unicast" in caps["redistribute_table_afis"]
    text = Path(__file__).resolve().parents[1].joinpath(
        "vyos_builders", "bgp", "bgp_batch_builder.py"
    ).read_text()
    assert "version_info" not in text
    assert '"1.5"' not in text
    assert '"1.4"' not in text


def test_bestpath_capability_lists_read_the_mapper(monkeypatch):
    """A handwritten list in get_capabilities() would ignore this."""
    monkeypatch.setattr(BgpMapper, "bestpath_bandwidth_values", lambda self: ["ignore"])
    monkeypatch.setattr(BgpMapper, "bestpath_med_values", lambda self: ["confed"])
    for version in ("1.4.3", "2026.09.23-rolling"):
        features = BgpBatchBuilder(version=version).get_capabilities()["features"]
        assert features["bestpath_bandwidth"]["supported"] is True
        assert features["bestpath_bandwidth"]["values"] == ["ignore"]
        assert features["bestpath_med"]["supported"] is True
        assert features["bestpath_med"]["values"] == ["confed"]


def test_ipv6_redistribute_protocols_match_the_lab():
    mapper = get_bgp_mapper("1.4")
    assert "ospfv3" in mapper.redistribute_ipv6_protocols()
    assert "ripng" in mapper.redistribute_ipv6_protocols()
    assert "ospf" not in mapper.redistribute_ipv6_protocols()
    assert "rip" not in mapper.redistribute_ipv6_protocols()
    with pytest.raises(ValueError, match="not supported"):
        mapper.get_af_redistribute("ipv6-unicast", "ospf")


def test_maximum_paths_afis_match_both_labs():
    """ipv4-unicast, ipv6-unicast, and ipv4-labeled-unicast on 1.4 and 1.5.
    ipv6-labeled-unicast has no maximum-paths node.
    """
    for version in ("1.4.3", "2026.09.23-rolling"):
        mapper = get_bgp_mapper(version)
        assert mapper.maximum_paths_afis() == frozenset({
            "ipv4-unicast", "ipv6-unicast", "ipv4-labeled-unicast",
        })
        assert mapper.get_af_maximum_paths_ebgp("ipv6-unicast", "4")[-2:] == ["ebgp", "4"]
        with pytest.raises(ValueError, match="not supported"):
            mapper.get_af_maximum_paths_ebgp("ipv6-labeled-unicast", "4")
        with pytest.raises(ValueError, match="not supported"):
            mapper.get_af_maximum_paths_ibgp_delete("l2vpn-evpn")
    caps = BgpBatchBuilder(version="1.4").get_capabilities()
    assert caps["maximum_paths_afis"] == [
        "ipv4-labeled-unicast", "ipv4-unicast", "ipv6-unicast",
    ]


def test_parse_config_masks_password_and_reads_new_leaves():
    from routers.bgp.bgp import BgpBmpTarget, BgpConfig

    tree = {
        "protocols": {
            "bgp": {
                "parameters": {
                    "as-notation": "asdot",
                    "input-queue-limit": "100",
                    "update-delay": {"establish-wait": "30", "max-delay": "60"},
                },
                "neighbor": {
                    "192.0.2.1": {
                        "password": "secret",
                        "solo": {},
                        "bfd": {"strict": {"hold-time": "5"}},
                        "address-family": {"link-state": {}},
                    }
                },
                "peer-group": {
                    "UPSTREAM": {"password": "group-secret", "solo": {}},
                },
                "bmp": {
                    "mirror-buffer-limit": "4096",
                    "target": {
                        "T1": {
                            "address": "192.0.2.9",
                            "port": "5000",
                            "min-retry": "10",
                            "max-retry": "60",
                            "mirror": {},
                            "source-interface": "eth0",
                            "monitor": {"ipv4-unicast": {"local-rib": {}}},
                        }
                    },
                },
            }
        }
    }
    parsed = get_bgp_mapper("2026.09.23-rolling").parse_config(tree)
    assert parsed["neighbors"][0]["password"] == "***"
    assert parsed["peer_groups"][0]["password"] == "***"
    assert parsed["neighbors"][0]["link_state"] is True
    assert parsed["neighbors"][0]["bfd"]["strict"] is True
    assert parsed["neighbors"][0]["bfd"]["strict_hold_time"] == 5
    assert parsed["parameters"]["as_notation"] == "asdot"
    assert parsed["bmp"]["targets"][0]["min_retry"] == 10
    assert parsed["bmp"]["targets"][0]["max_retry"] == 60
    assert parsed["bmp"]["mirror_buffer_limit"] == 4096
    BgpConfig(**parsed)
    BgpBmpTarget(**parsed["bmp"]["targets"][0])


@pytest.mark.parametrize("version", ["1.4", "2026.09.23-rolling"])
def test_graceful_restart_and_labeled_unicast_values_come_from_the_mapper(version):
    features = BgpBatchBuilder(version=version).get_capabilities()["features"]
    assert features["graceful_restart"]["values"] == ["enable", "disable", "restart-helper"]
    assert features["labeled_unicast"]["values"] == [
        "explicit-null", "ipv4-explicit-null", "ipv6-explicit-null",
    ]
    builder = BgpBatchBuilder(version=version)
    builder.set_neighbor_graceful_restart("192.0.2.1", "restart-helper")
    builder.set_peer_group_graceful_restart("PG", "disable")
    builder.set_parameters_labeled_unicast("ipv6-explicit-null")
    paths = [op["path"][-3:] for op in builder.get_operations()]
    assert paths == [
        ["192.0.2.1", "graceful-restart", "restart-helper"],
        ["PG", "graceful-restart", "disable"],
        ["parameters", "labeled-unicast", "ipv6-explicit-null"],
    ]
    with pytest.raises(ValueError, match="graceful-restart bogus is not supported"):
        builder.set_neighbor_graceful_restart("192.0.2.1", "bogus")
    with pytest.raises(ValueError, match="graceful-restart bogus is not supported"):
        builder.set_peer_group_graceful_restart("PG", "bogus")
    with pytest.raises(ValueError, match="labeled-unicast bogus is not supported"):
        builder.set_parameters_labeled_unicast("bogus")
