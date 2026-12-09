"""Firewall zones mapper: version wiring, value checks, parse and capabilities.

Lab facts (100.64.64.4 = 1.4, 100.64.64.5 = 1.5): 1.4 has the zone
`interface` leaf and takes a VRF name there; 1.5 has `member interface`,
`member vrf` and `default-firewall`. Zone and ruleset names use the lab regex
`[a-zA-Z0-9][\\w\\-.]*`; default-action is drop|reject and intra-zone action
accept|drop on both.
"""

from pathlib import Path

import pytest

from vyos_builders.firewall.zones_batch_builder import FirewallZonesBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.firewall import zones_versions
from vyos_mappers.firewall.zones import FirewallZonesMapper
from vyos_mappers.firewall.zones_versions import get_firewall_zones_mapper
from vyos_mappers.firewall.zones_versions.v1_5 import FirewallZonesMapperV1_5


@pytest.mark.parametrize("version", ["1.4", "1.4.0", "1.4.4 sagitta"])
def test_factory_returns_the_shared_class_on_1_4(version):
    assert type(get_firewall_zones_mapper(version)) is FirewallZonesMapper


@pytest.mark.parametrize("version", ["1.5", "latest", "2025.11-rolling", "circinus"])
def test_factory_returns_the_subclass_elsewhere(version):
    assert type(get_firewall_zones_mapper(version)) is FirewallZonesMapperV1_5


def test_registry_serves_the_factory():
    assert type(CommandMapperRegistry.get_mapper("firewall_zones", "1.4")) is FirewallZonesMapper
    assert type(CommandMapperRegistry.get_mapper("firewall_zones", "1.5")) is FirewallZonesMapperV1_5


def test_no_empty_1_4_version_file():
    package = Path(zones_versions.__file__).parent
    assert sorted(path.name for path in package.glob("*.py")) == ["__init__.py", "v1_5.py"]


def test_shared_class_has_no_1_5_paths():
    for method in FirewallZonesMapper._VERSIONED_NODES["default-firewall"]:
        assert not hasattr(FirewallZonesMapper, method)
        assert callable(getattr(FirewallZonesMapperV1_5, method))


def test_versioned_nodes():
    assert get_firewall_zones_mapper("1.4").versioned_nodes() == frozenset()
    assert get_firewall_zones_mapper("1.5").versioned_nodes() == frozenset({"default-firewall"})


def test_versioned_nodes_follow_the_path_methods(monkeypatch):
    """Removing one path method turns the node (flag and gate) off."""
    monkeypatch.delattr(FirewallZonesMapperV1_5, "get_zone_default_firewall_ipv6_name_path")
    mapper = get_firewall_zones_mapper("1.5")
    assert mapper.versioned_nodes() == frozenset()
    with pytest.raises(ValueError, match="not supported"):
        mapper.require_node("default-firewall")


@pytest.mark.parametrize("version, expected", [("1.4", False), ("1.5", True)])
def test_capabilities(version, expected):
    caps = FirewallZonesBatchBuilder(version=version).get_capabilities()
    assert caps == {
        "features": {"default_firewall": {"supported": expected}},
        "values": {
            "default_action": ["drop", "reject"],
            "intra_zone_action": ["accept", "drop"],
        },
    }


def test_capability_flag_reads_the_mapper(monkeypatch):
    """A handwritten version check in get_capabilities() would ignore this."""
    monkeypatch.setattr(FirewallZonesMapperV1_5, "versioned_nodes", lambda self: frozenset())
    caps = FirewallZonesBatchBuilder(version="1.5").get_capabilities()
    assert caps["features"]["default_firewall"]["supported"] is False
    builder = FirewallZonesBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match="not supported"):
        builder.set_zone_default_firewall_name("LAN", "RS1")
    assert builder.get_operations() == []


@pytest.mark.parametrize("name", ["", " LAN", "LAN ", "-LAN", "a b", "W:X", "LAN\n", "ÄLAN"])
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_names_follow_the_lab_regex(name, version):
    builder = FirewallZonesBatchBuilder(version=version)
    with pytest.raises(ValueError, match="is not a valid name"):
        builder.set_zone(name)
    with pytest.raises(ValueError, match="is not a valid name"):
        builder.set_zone_from("LAN", name)
    with pytest.raises(ValueError, match="is not a valid name"):
        builder.set_zone_from_firewall_name("LAN", "WAN", name)
    with pytest.raises(ValueError, match="is not a valid name"):
        builder.set_zone_intra_zone_firewall_ipv6_name("LAN", name)
    assert builder.get_operations() == []


@pytest.mark.parametrize("name", ["LAN", "0", "a.b-c_d", "LAN-WAN-V6"])
def test_valid_names_pass(name):
    builder = FirewallZonesBatchBuilder(version="1.5")
    builder.set_zone_from_firewall_name(name, name, name)
    assert builder.get_operations()[0]["path"][-1] == name


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_action_values_follow_the_lab(version):
    builder = FirewallZonesBatchBuilder(version=version)
    with pytest.raises(ValueError, match="default-action must be one of: drop, reject"):
        builder.set_zone_default_action("LAN", "accept")
    with pytest.raises(ValueError, match="action must be one of: accept, drop"):
        builder.set_zone_intra_zone_action("LAN", "reject")
    assert builder.get_operations() == []


def _tree(zone):
    return {
        "vrf": {"name": {"blue": {"table": "100"}}},
        "firewall": {"zone": {"LAN": zone}},
    }


FULL_ZONE_14 = {
    "description": "inside",
    "default-action": "reject",
    "default-log": {},
    "interface": ["eth1", "blue"],
    "from": {"WAN": {"firewall": {"name": "WAN-LAN", "ipv6-name": "WAN-LAN-V6"}}},
    "intra-zone-filtering": {"action": "accept", "firewall": {"name": "A", "ipv6-name": "B"}},
}

FULL_ZONE_15 = {
    "description": "inside",
    "default-action": "reject",
    "default-log": {},
    "member": {"interface": ["eth1", "eth2"], "vrf": "blue"},
    "default-firewall": {"name": "D4", "ipv6-name": "D6"},
    "from": {"WAN": {"firewall": {"name": "WAN-LAN"}}},
    "intra-zone-filtering": {},
}


def test_parse_1_4_splits_vrf_names_from_interfaces():
    zone = get_firewall_zones_mapper("1.4").parse_config(_tree(FULL_ZONE_14))["zones"][0]
    assert zone == {
        "name": "LAN",
        "description": "inside",
        "default_action": "reject",
        "default_log": True,
        "local_zone": False,
        "interfaces": ["eth1"],
        "vrfs": ["blue"],
        "default_firewall": None,
        "from_zones": [
            {"from_zone": "WAN", "firewall_name": "WAN-LAN", "firewall_ipv6_name": "WAN-LAN-V6"}
        ],
        "intra_zone_filtering": {"action": "accept", "firewall_name": "A", "firewall_ipv6_name": "B"},
    }


def test_parse_1_5_reads_member_and_default_firewall():
    zone = get_firewall_zones_mapper("1.5").parse_config(_tree(FULL_ZONE_15))["zones"][0]
    assert zone["interfaces"] == ["eth1", "eth2"]
    assert zone["vrfs"] == ["blue"]
    assert zone["default_firewall"] == {"name": "D4", "ipv6_name": "D6"}
    assert zone["from_zones"] == [
        {"from_zone": "WAN", "firewall_name": "WAN-LAN", "firewall_ipv6_name": None}
    ]
    assert zone["intra_zone_filtering"] == {
        "action": None, "firewall_name": None, "firewall_ipv6_name": None,
    }


def test_parse_ignores_the_other_versions_leaves():
    mixed = {**FULL_ZONE_15, "interface": ["eth9"]}
    v15 = get_firewall_zones_mapper("1.5").parse_config(_tree(mixed))["zones"][0]
    assert v15["interfaces"] == ["eth1", "eth2"]
    v14 = get_firewall_zones_mapper("1.4").parse_config(_tree(mixed))["zones"][0]
    assert v14["interfaces"] == ["eth9"]
    assert v14["vrfs"] == []
    assert v14["default_firewall"] is None


def test_parse_feeds_the_router_models():
    from routers.firewall.zones import ZonesConfigResponse

    for version, zone in (("1.4", FULL_ZONE_14), ("1.5", FULL_ZONE_15)):
        parsed = get_firewall_zones_mapper(version).parse_config(_tree(zone))
        response = ZonesConfigResponse(**parsed)
        assert response.total == 1
        assert response.zones[0].vrfs == ["blue"]


def test_parse_unconfigured_returns_the_same_shape():
    for config in ({}, {"firewall": {}}, {"firewall": {"zone": {}}}):
        assert get_firewall_zones_mapper("1.5").parse_config(config) == {"zones": [], "total": 0}
