"""NHRP version gates come from the mapper allowlist, never the version string.

The factory returns a real subclass per version (no merge proxy). The
version-only path methods live on that subclass, ``versioned_nodes`` reports a
node when every path method under it is callable, and the builder's
capabilities read only the mapper.
"""

import inspect
import re

import pytest

from vyos_builders.nhrp import NhrpBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.nhrp import NhrpMapper, config_parse, nhrp_versions
from vyos_mappers.nhrp.nhrp import (
    DYNAMIC_MAP_NODE,
    MAP_CISCO_NODE,
    MAP_REGISTER_NODE,
    MTU_NODE,
    NETWORK_ID_NODE,
    NHS_NODE,
    NON_CACHING_NODE,
    REGISTRATION_NO_UNIQUE_NODE,
    SHORTCUT_DESTINATION_NODE,
    SHORTCUT_TARGET_NODE,
)
from vyos_mappers.nhrp.nhrp_versions import NhrpMapperV1_4, NhrpMapperV1_5, get_nhrp_mapper

ROLLING = "2026.09.23-0027-rolling"

NODES_14 = {
    MAP_CISCO_NODE,
    MAP_REGISTER_NODE,
    DYNAMIC_MAP_NODE,
    NON_CACHING_NODE,
    SHORTCUT_DESTINATION_NODE,
    SHORTCUT_TARGET_NODE,
}
NODES_15 = {NHS_NODE, MTU_NODE, NETWORK_ID_NODE, REGISTRATION_NO_UNIQUE_NODE}

# Capability flag -> the version-only node it reports.
FLAG_NODES = {
    "map_cisco": MAP_CISCO_NODE,
    "map_register": MAP_REGISTER_NODE,
    "dynamic_map": DYNAMIC_MAP_NODE,
    "non_caching": NON_CACHING_NODE,
    "shortcut_destination": SHORTCUT_DESTINATION_NODE,
    "shortcut_target": SHORTCUT_TARGET_NODE,
    "nhs": NHS_NODE,
    "mtu": MTU_NODE,
    "network_id": NETWORK_ID_NODE,
    "registration_no_unique": REGISTRATION_NO_UNIQUE_NODE,
}
SHARED_FLAGS = {"nhrp", "authentication", "holding_time", "map", "multicast", "redirect", "shortcut"}


def _flags(caps):
    return {key: entry["supported"] for key, entry in caps["features"].items()}


@pytest.mark.parametrize("version, expected", [
    ("1.4", NhrpMapperV1_4),
    ("1.4.3", NhrpMapperV1_4),
    ("1.5", NhrpMapperV1_5),
    (ROLLING, NhrpMapperV1_5),
])
def test_registry_returns_the_version_subclass(version, expected):
    mapper = CommandMapperRegistry.get_mapper("nhrp", version)
    assert type(mapper) is expected
    assert isinstance(mapper, NhrpMapper)
    assert type(get_nhrp_mapper(version)) is expected
    assert mapper.version == version


def test_no_merge_proxy_and_no_trivial_init():
    assert "MergedMapper" not in inspect.getsource(nhrp_versions)
    assert "__getattr__" not in inspect.getsource(nhrp_versions)
    for cls in (NhrpMapper, NhrpMapperV1_4, NhrpMapperV1_5):
        assert "__init__" not in vars(cls)


def test_version_only_methods_stay_on_their_subclass():
    methods_14 = {m for node in NODES_14 for m in NhrpMapper._VERSIONED_NODES[node]}
    methods_15 = {m for node in NODES_15 for m in NhrpMapper._VERSIONED_NODES[node]}
    assert set(NhrpMapper._VERSIONED_NODES) == NODES_14 | NODES_15
    for method in methods_14:
        assert not hasattr(NhrpMapper, method)
        assert not hasattr(NhrpMapperV1_5, method)
        assert callable(getattr(NhrpMapperV1_4, method))
    for method in methods_15:
        assert not hasattr(NhrpMapper, method)
        assert not hasattr(NhrpMapperV1_4, method)
        assert callable(getattr(NhrpMapperV1_5, method))


def test_every_subclass_path_method_is_in_the_allowlist():
    """A version-only path method outside the allowlist would skip the gate."""
    listed = {m for methods in NhrpMapper._VERSIONED_NODES.values() for m in methods}
    for cls in (NhrpMapperV1_4, NhrpMapperV1_5):
        own = {name for name in vars(cls) if name.startswith("get_")}
        assert own <= listed


@pytest.mark.parametrize("version, have, lack", [
    ("1.4", NODES_14, NODES_15),
    ("1.4.3", NODES_14, NODES_15),
    ("1.5", NODES_15, NODES_14),
    (ROLLING, NODES_15, NODES_14),
])
def test_versioned_nodes_per_version(version, have, lack):
    mapper = get_nhrp_mapper(version)
    assert mapper.versioned_nodes() == frozenset(have)
    for node in have:
        mapper.require_node(node)
    for node in lack:
        with pytest.raises(ValueError, match=f"^nhrp {node} is not supported on this device$"):
            mapper.require_node(node)


def test_leaf_names_are_class_constants():
    v14, v15 = get_nhrp_mapper("1.4"), get_nhrp_mapper("1.5")
    assert (v14.AUTHENTICATION_KEY, v15.AUTHENTICATION_KEY) == ("cisco-authentication", "authentication")
    assert (v14.HOLD_TIME_KEY, v15.HOLD_TIME_KEY) == ("holding-time", "holdtime")
    assert (v14.MAP_PATH, v15.MAP_PATH) == (("map",), ("map", "tunnel-ip"))
    assert (v14.MAP_NBMA_KEY, v15.MAP_NBMA_KEY) == ("nbma-address", "nbma")


@pytest.mark.parametrize("version, have", [("1.4", NODES_14), ("1.5", NODES_15), (ROLLING, NODES_15)])
def test_capabilities_follow_the_mapper(version, have):
    caps = NhrpBatchBuilder(version=version).get_capabilities()
    assert "version_info" not in caps
    assert caps["version"] == version
    flags = _flags(caps)
    assert set(flags) == SHARED_FLAGS | set(FLAG_NODES)
    for flag in SHARED_FLAGS:
        assert flags[flag] is True
    for flag, node in FLAG_NODES.items():
        assert flags[flag] is (node in have)
    for entry in caps["features"].values():
        assert set(entry) == {"supported", "description"}


def test_capabilities_value_lists_and_ranges():
    v14 = NhrpBatchBuilder(version="1.4").get_capabilities()
    v15 = NhrpBatchBuilder(version=ROLLING).get_capabilities()
    assert v14["values"] == {"multicast": ["dynamic", "nhs"], "map_nbma": [], "nhs_tunnel_ip": []}
    assert v15["values"] == {"multicast": ["dynamic"], "map_nbma": ["local"], "nhs_tunnel_ip": ["dynamic"]}
    assert (v14["multicast_multi"], v15["multicast_multi"]) == (False, True)
    assert (v14["multicast_address"], v15["multicast_address"]) == (False, True)
    assert (v14["map_nbma_required"], v15["map_nbma_required"]) == (True, False)
    assert (v14["map_prefix_length"], v15["map_prefix_length"]) == (True, False)
    assert (v14["typed_addresses"], v15["typed_addresses"]) == (False, True)
    assert v14["ranges"] == {}
    assert v15["ranges"] == {
        "holding_time": {"min": 1, "max": 65000},
        "mtu": {"min": 68, "max": 16000},
        "network_id": {"min": 1, "max": 4294967295},
    }


def test_value_lists_are_copies():
    mapper = get_nhrp_mapper("1.5")
    mapper.multicast_values().append("nhs")
    mapper.ranges()["mtu"]["max"] = 1
    assert mapper.multicast_values() == ["dynamic"]
    assert mapper.ranges()["mtu"] == {"min": 68, "max": 16000}


def test_capabilities_read_the_allowlist_not_the_version(monkeypatch):
    """A 1.4 string with a 1.5 mapper reports and builds the 1.5 nodes."""
    monkeypatch.setattr(
        CommandMapperRegistry, "get_mapper", lambda _feature, version: NhrpMapperV1_5(version)
    )
    builder = NhrpBatchBuilder(version="1.4")
    caps = builder.get_capabilities()
    flags = _flags(caps)
    for flag, node in FLAG_NODES.items():
        assert flags[flag] is (node in NODES_15)
    assert caps["multicast_multi"] is True
    assert (caps["map_nbma_required"], caps["map_prefix_length"], caps["typed_addresses"]) == (False, False, True)
    builder.set_authentication("tun0", "secret")
    builder.set_mtu("tun0", "1400")
    assert [item["path"][-2:] for item in builder.get_operations()] == [
        ["authentication", "secret"], ["mtu", "1400"],
    ]
    with pytest.raises(ValueError, match="^nhrp dynamic-map is not supported on this device$"):
        builder.set_dynamic_map("tun0", "10.1.0.0/24")


@pytest.mark.parametrize("fact", [
    "map_nbma_required", "map_prefix_length", "typed_addresses", "multicast_multi", "multicast_address",
])
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_capability_facts_read_the_mapper(monkeypatch, fact, version):
    """Each served fact is the mapper method's answer, on either version string."""
    for answer in (True, False):
        with monkeypatch.context() as patch:
            for cls in (NhrpMapperV1_4, NhrpMapperV1_5):
                if fact in vars(cls):
                    patch.delattr(cls, fact)
            patch.setattr(NhrpMapper, fact, lambda self, answer=answer: answer)
            assert NhrpBatchBuilder(version=version).get_capabilities()[fact] is answer


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("multi, takes_address", [(True, False), (False, True)])
def test_multicast_address_is_its_own_fact(monkeypatch, version, multi, takes_address):
    """Served and enforced from ``multicast_address``, with ``multicast_multi`` set the other way."""
    for cls in (NhrpMapperV1_4, NhrpMapperV1_5):
        for fact in ("multicast_multi", "multicast_address"):
            if fact in vars(cls):
                monkeypatch.delattr(cls, fact)
    monkeypatch.setattr(NhrpMapper, "multicast_multi", lambda self: multi)
    monkeypatch.setattr(NhrpMapper, "multicast_address", lambda self: takes_address)
    builder = NhrpBatchBuilder(version=version)
    caps = builder.get_capabilities()
    assert (caps["multicast_multi"], caps["multicast_address"]) == (multi, takes_address)
    if takes_address:
        builder.set_multicast("tun0", "192.0.2.9")
        assert builder.get_operations()[0]["path"][-2:] == ["multicast", "192.0.2.9"]
    else:
        with pytest.raises(ValueError, match=r"^multicast 192\.0\.2\.9 is not supported on this device$"):
            builder.set_multicast("tun0", "192.0.2.9")
        assert builder.get_operations() == []


@pytest.mark.parametrize("flag, node, cls, version, op, args", [
    ("mtu", MTU_NODE, NhrpMapperV1_5, "1.5", "delete_mtu", ("tun0",)),
    ("nhs", NHS_NODE, NhrpMapperV1_5, "1.5", "set_nhs", ("tun0", "10.0.0.3")),
    ("dynamic_map", DYNAMIC_MAP_NODE, NhrpMapperV1_4, "1.4", "set_dynamic_map", ("tun0", "10.1.0.0/24")),
    ("shortcut_target", SHORTCUT_TARGET_NODE, NhrpMapperV1_4, "1.4", "delete_shortcut_target", ("tun0", "10.2.0.0/24")),
])
def test_removing_any_path_method_turns_the_node_off(monkeypatch, flag, node, cls, version, op, args):
    """The flag and the gate both follow the methods, so they cannot disagree."""
    for method in NhrpMapper._VERSIONED_NODES[node]:
        with monkeypatch.context() as patch:
            patch.delattr(cls, method)
            builder = NhrpBatchBuilder(version=version)
            assert _flags(builder.get_capabilities())[flag] is False
            with pytest.raises(ValueError, match=f"^nhrp {node} is not supported on this device$"):
                getattr(builder, op)(*args)
    assert _flags(NhrpBatchBuilder(version=version).get_capabilities())[flag] is True


def test_config_parse_does_not_read_the_version():
    source = inspect.getsource(config_parse)
    assert not re.search(r"\.version\b", source)
    assert '"1.4"' not in source and "'1.4'" not in source


def test_config_parse_follows_the_mapper_not_the_version_string():
    tree = {"protocols": {"nhrp": {"tunnel": {"tun0": {
        "authentication": "secret", "holdtime": "700", "mtu": "1400",
        "cisco-authentication": "old", "holding-time": "600", "non-caching": {},
    }}}}}
    (tunnel,) = NhrpMapperV1_5("1.4").parse_config(tree)["tunnels"]
    assert (tunnel["holding_time"], tunnel["mtu"], tunnel["non_caching"]) == ("700", "1400", False)
    (tunnel,) = NhrpMapperV1_4("1.5").parse_config(tree)["tunnels"]
    assert (tunnel["holding_time"], tunnel["mtu"], tunnel["non_caching"]) == ("600", None, True)
