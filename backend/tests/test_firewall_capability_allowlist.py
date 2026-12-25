"""Capability flags for firewall groups, bridge, and family read the mapper allowlist.

Domain groups exist on 1.4 and 1.5. Remote groups, GRE,
prerouting raw, and directional IPsec exist only on 1.5. validateTmplPath on
100.64.64.50 and 100.64.64.5.
"""

import inspect
from pathlib import Path

import pytest

from vyos_builders.firewall.bridge_batch_builder import BridgeFirewallBatchBuilder
from vyos_builders.firewall.family_batch_builder import FirewallFamilyBatchBuilder
from vyos_builders.firewall.groups_batch_builder import FirewallGroupsBatchBuilder
from vyos_mappers.firewall import family_versions, groups_versions
from vyos_mappers.firewall.bridge import BridgeFirewallMapper
from vyos_mappers.firewall.bridge_versions.v1_5 import BridgeFirewallMapperV1_5
from vyos_mappers.firewall.family import FirewallFamilyMapper
from vyos_mappers.firewall.family_versions import get_firewall_family_mapper
from vyos_mappers.firewall.family_versions.v1_4 import FirewallFamilyMapperV1_4
from vyos_mappers.firewall.family_versions.v1_5 import FirewallFamilyMapperV1_5
from vyos_mappers.firewall.groups import FirewallGroupsMapper
from vyos_mappers.firewall.groups_versions import get_firewall_groups_mapper
from vyos_mappers.firewall.groups_versions.v1_5 import FirewallGroupsMapperV1_5


def test_domain_group_flag_follows_the_device_tree():
    caps14 = FirewallGroupsBatchBuilder(version="1.4").get_capabilities()["group_types"]
    caps15 = FirewallGroupsBatchBuilder(version="1.5").get_capabilities()["group_types"]
    assert caps14["domain_group"]["supported"] is True
    assert caps15["domain_group"]["supported"] is True
    assert caps14["remote_group"]["supported"] is False
    assert caps15["remote_group"]["supported"] is True
    assert "domain_group" in FirewallGroupsBatchBuilder(version="1.4").get_capabilities()["operations"]
    assert "remote_group" not in FirewallGroupsBatchBuilder(version="1.4").get_capabilities()["operations"]
    assert "remote_group" in FirewallGroupsBatchBuilder(version="1.5").get_capabilities()["operations"]


def test_group_path_follows_the_mapper_allowlist(monkeypatch):
    """Remote-group paths follow the same set the capability flag reads."""
    monkeypatch.setattr(
        FirewallGroupsMapperV1_5,
        "versioned_nodes",
        lambda self: frozenset(),
    )
    builder = FirewallGroupsBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match="not supported"):
        builder.set_remote_group("G1")
    assert builder.get_operations() == []
    builder.set_domain_group("G1")
    assert builder.get_operations()[0]["path"] == ["firewall", "group", "domain-group", "G1"]


def test_group_mapper_factory_follows_the_version_string():
    """Only a string that contains 1.4 is 1.4; a rolling string is 1.5."""
    assert type(get_firewall_groups_mapper("1.4.3")) is FirewallGroupsMapper
    for version in ("1.5", "2026.09.23-0027-rolling", "latest"):
        assert isinstance(get_firewall_groups_mapper(version), FirewallGroupsMapperV1_5)
    shared = FirewallGroupsMapper("1.4")
    assert not hasattr(shared, "get_remote_group")
    assert shared.versioned_nodes() == frozenset()
    assert FirewallGroupsMapperV1_5("1.5").versioned_nodes() == frozenset({"remote-group"})


def test_group_versions_package_has_no_empty_1_4_file():
    package = Path(groups_versions.__file__).parent
    assert sorted(p.name for p in package.glob("*.py")) == ["__init__.py", "v1_5.py"]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_group_capability_ops_match_the_builder(version):
    """Every advertised op is a builder method, and every builder op is advertised."""
    builder = FirewallGroupsBatchBuilder(version=version)
    caps = builder.get_capabilities()
    advertised = {op for ops in caps["operations"].values() for op in ops}
    supported = {key for key, flag in caps["group_types"].items() if flag["supported"]}
    assert set(caps["operations"]) == supported
    assert {"dynamic_address_group", "dynamic_ipv6_address_group"} <= supported
    for op in advertised:
        assert callable(getattr(builder, op, None)), op
    builder_ops = {
        name for name, _ in inspect.getmembers(builder, callable)
        if name.startswith(("set_", "delete_"))
    }
    if version == "1.4":
        builder_ops = {name for name in builder_ops if "remote_group" not in name}
    assert advertised == builder_ops
    assert caps["statistics"]["total_operations"] == len(advertised)
    assert "set_address_group_include" in caps["operations"]["address_group"]
    assert "delete_mac_group_include" in caps["operations"]["mac_group"]
    assert "version_number" not in caps


def test_group_capabilities_carry_the_name_syntax_and_version_differences():
    old = FirewallGroupsBatchBuilder(version="1.4").get_capabilities()
    new = FirewallGroupsBatchBuilder(version="1.5").get_capabilities()
    assert old["features"] == {"interface_patterns": True}
    assert new["features"] == {"interface_patterns": False}
    assert old["ranges"] == {}
    assert new["ranges"] == {"remote_group_interval": {"min": 60, "max": 2419200}}
    types = old["group_types"]
    assert types["address_group"]["include"] is True
    assert types["domain_group"]["include"] is False
    assert types["address_group"]["name_pattern"] != types["domain_group"]["name_pattern"]
    assert types["dynamic_ipv6_address_group"]["name_pattern"] != types["dynamic_address_group"]["name_pattern"]


def test_group_flags_read_the_mapper_allowlist(monkeypatch):
    """A second handwritten version check in get_capabilities() would ignore this."""
    monkeypatch.setattr(
        FirewallGroupsMapper,
        "supported_group_types",
        lambda self: frozenset({"domain-group"}),
    )
    caps = FirewallGroupsBatchBuilder(version="1.5").get_capabilities()
    assert caps["group_types"]["domain_group"]["supported"] is True
    assert caps["group_types"]["remote_group"]["supported"] is False
    assert caps["group_types"]["address_group"]["supported"] is False
    assert "domain_group" in caps["operations"]
    assert "remote_group" not in caps["operations"]
    assert "address_group" not in caps["operations"]


def test_family_versions_package_has_no_merge_proxy():
    package = Path(family_versions.__file__).parent
    assert sorted(p.name for p in package.glob("*.py")) == ["__init__.py", "v1_4.py", "v1_5.py"]
    assert "MergedMapper" not in Path(family_versions.__file__).read_text()
    assert "__getattr__" not in Path(family_versions.__file__).read_text()
    # One factory: no per-family re-export packages or shared-class aliases.
    firewall = package.parent
    for rel in ("ipv4.py", "ipv6.py", "ipv4_versions/__init__.py", "ipv6_versions/__init__.py"):
        assert not (firewall / rel).exists(), rel


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_family_builder_reads_the_registered_subclass(version):
    builder = FirewallFamilyBatchBuilder(version=version, family="ipv6")
    expected = FirewallFamilyMapperV1_4 if version == "1.4" else FirewallFamilyMapperV1_5
    assert type(builder.mappers[builder.mapper_key]) is expected


@pytest.mark.parametrize("chain", ["filter", "name", "prerouting raw", ""])
def test_family_base_chain_rejects_an_unknown_chain(chain):
    builder = FirewallFamilyBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match="does not exist"):
        builder.set_rule_action(chain, 10, "drop", False)
    assert builder.get_operations() == []


def test_bridge_flags_read_the_mapper_allowlist(monkeypatch):
    """A second handwritten version check in get_capabilities() would ignore this."""
    monkeypatch.setattr(BridgeFirewallMapperV1_5, "versioned_nodes", lambda self: frozenset({"state"}))
    caps = BridgeFirewallBatchBuilder(version="1.5").get_capabilities()["features"]
    assert caps["state_matching"]["supported"] is True
    for flag in ("rule_description", "packet_modifications", "connection_status_nat", "last_used", "address_mask"):
        assert caps[flag]["supported"] is False, flag
    builder = BridgeFirewallBatchBuilder(version="1.5")
    builder.set_rule_state("forward", 10, "new")
    assert builder.get_operations()[0]["path"][-2:] == ["state", "new"]
    builder.clear()
    with pytest.raises(ValueError, match="not supported"):
        builder.set_rule_last_used("forward", 10)
    assert builder.get_operations() == []


def test_bridge_chain_table_reads_the_mapper(monkeypatch):
    """chain_excluded_rule_nodes and the rule-path helper read one table."""
    monkeypatch.setattr(BridgeFirewallMapperV1_5, "excluded_rule_nodes", lambda self, chain: frozenset({"log"}))
    builder = BridgeFirewallBatchBuilder(version="1.5")
    caps = builder.get_capabilities()["chain_excluded_rule_nodes"]
    assert caps == {chain: ["log"] for chain in ("forward", "input", "output", "prerouting", "name")}
    with pytest.raises(ValueError, match="forward chain has no rule log"):
        builder.set_rule_log("forward", 10)
    builder.set_rule_set_dscp("input", 10, "10")
    assert builder.get_operations()[0]["path"][-3:] == ["set", "dscp", "10"]


def test_bridge_chain_table_holds_paths(monkeypatch):
    """A multi-word entry blocks only that subtree, in caps and in the ops."""
    monkeypatch.setattr(BridgeFirewallMapperV1_5, "excluded_rule_nodes", lambda self, chain: frozenset({"set dscp"}))
    builder = BridgeFirewallBatchBuilder(version="1.5")
    assert builder.get_capabilities()["chain_excluded_rule_nodes"]["input"] == ["set dscp"]
    with pytest.raises(ValueError, match="input chain has no rule set dscp"):
        builder.set_rule_set_dscp("input", 10, "10")
    builder.set_rule_set_mark("input", 10, "5")
    assert builder.get_operations()[0]["path"][-3:] == ["set", "mark", "5"]


def test_bridge_vlan_ethernet_type_flag_reads_the_mapper(monkeypatch):
    assert BridgeFirewallBatchBuilder(version="1.4").get_capabilities()["features"]["vlan_ethernet_type"]["supported"] is False
    assert BridgeFirewallBatchBuilder(version="1.5").get_capabilities()["features"]["vlan_ethernet_type"]["supported"] is True
    monkeypatch.setattr(BridgeFirewallMapper, "versioned_nodes", lambda self: frozenset({"vlan-ethernet-type"}))
    caps = BridgeFirewallBatchBuilder(version="1.4").get_capabilities()
    assert caps["features"]["vlan_ethernet_type"]["supported"] is True
    assert "matching_criteria" not in caps


def test_bridge_group_flag_reads_the_group_types(monkeypatch):
    monkeypatch.setattr(BridgeFirewallMapperV1_5, "group_types", lambda self: ["mac-group"])
    builder = BridgeFirewallBatchBuilder(version="1.5")
    assert builder.get_capabilities()["group_types"] == ["mac-group"]
    builder.set_rule_source_group("forward", 10, "mac-group", "M")
    with pytest.raises(ValueError, match="group type"):
        builder.set_rule_source_group("forward", 10, "port-group", "P")
    monkeypatch.setattr(BridgeFirewallMapperV1_5, "group_types", lambda self: [])
    assert BridgeFirewallBatchBuilder(version="1.5").get_capabilities()["features"]["firewall_groups"]["supported"] is False


def test_bridge_protocol_values_come_from_the_mapper(monkeypatch):
    assert BridgeFirewallBatchBuilder(version="1.4").get_capabilities()["protocol_values"] == []
    caps15 = BridgeFirewallBatchBuilder(version="1.5").get_capabilities()["protocol_values"]
    assert caps15[:2] == ["all", "tcp_udp"] and "ipv6-icmp" in caps15
    monkeypatch.setattr(BridgeFirewallMapperV1_5, "protocol_values", lambda self: ["tcp"])
    assert BridgeFirewallBatchBuilder(version="1.5").get_capabilities()["protocol_values"] == ["tcp"]


def test_family_mapper_factory_follows_the_version_string():
    """Only a string that contains 1.4 is 1.4; a rolling string is 1.5."""
    for family in ("ipv4", "ipv6"):
        v14 = get_firewall_family_mapper("1.4.3", family)
        assert type(v14) is FirewallFamilyMapperV1_4
        assert v14.family == family
        for version in ("1.5", "2026.09.23-0027-rolling", "latest"):
            v15 = get_firewall_family_mapper(version, family)
            assert type(v15) is FirewallFamilyMapperV1_5
            assert v15.family == family


def test_family_version_only_nodes_live_on_their_subclass():
    shared = FirewallFamilyMapper("1.4", "ipv4").rule_nodes("name")
    v14 = FirewallFamilyMapperV1_4("1.4", "ipv4").rule_nodes("name")
    v15 = FirewallFamilyMapperV1_5("1.5", "ipv4").rule_nodes("name")
    assert v14 - shared == {"ipsec match-ipsec", "ipsec match-none"}
    assert shared < v15 and not (v14 - shared) & v15
    assert {"gre key", "fib lookup", "set dscp", "source group remote-group", "ipsec match-ipsec-in"} <= v15 - shared


# Nodes each chain lacks beside the custom chains (find of node.def on both labs).
@pytest.mark.parametrize("version, family, chain, absent", [
    ("1.4", "ipv4", "forward", set()),
    ("1.4", "ipv4", "input", {"outbound-interface", "offload-target"}),
    ("1.4", "ipv6", "output", {"inbound-interface", "offload-target", "ipsec"}),
    ("1.5", "ipv4", "forward", set()),
    ("1.5", "ipv6", "input", {"outbound-interface", "offload-target", "set"}),
    ("1.5", "ipv4", "output", {"inbound-interface", "offload-target"}),
    ("1.5", "ipv4", "output_raw", {
        "connection-mark", "connection-status", "conntrack-helper", "gre", "inbound-interface", "jump-target", "mark",
        "offload-target", "packet-length", "packet-length-exclude", "packet-type", "state", "synproxy",
    }),
    ("1.5", "ipv6", "prerouting_raw", {
        "connection-mark", "connection-status", "conntrack-helper", "gre", "mark", "offload-target",
        "outbound-interface", "packet-length", "packet-length-exclude", "packet-type", "state", "synproxy",
    }),
])
def test_family_chain_tables(version, family, chain, absent):
    mapper = get_firewall_family_mapper(version, family)
    missing = mapper.rule_nodes("name") - mapper.rule_nodes(chain)
    assert {node.split(" ")[0] for node in missing if node.split(" ")[0] not in mapper.rule_nodes(chain)} == absent


@pytest.mark.parametrize("family, chain, absent", [
    ("ipv4", "input", {"ipsec match-ipsec-out", "ipsec match-none-out", "set dscp", "set ttl"}),
    ("ipv4", "output", {"ipsec match-ipsec-in", "ipsec match-none-in"}),
    ("ipv4", "output_raw", {
        "ipsec match-ipsec-in", "source group remote-group", "source group dynamic-address-group",
        "destination group dynamic-address-group",
    }),
    ("ipv6", "output_raw", {"ipsec match-ipsec-in", "destination group remote-group"}),
    ("ipv4", "prerouting_raw", {"ipsec match-ipsec-out", "set connection-mark", "source group dynamic-address-group"}),
    ("ipv6", "prerouting_raw", {"ipsec match-none-out", "set connection-mark"}),
])
def test_family_chain_lacks_single_leaves(family, chain, absent):
    """Leaves missing below a parent the chain may still have (node.def on 1.5)."""
    mapper = get_firewall_family_mapper("1.5", family)
    assert absent <= mapper.rule_nodes("name")
    assert not absent & mapper.rule_nodes(chain)


def test_family_protocol_sets_come_from_the_mapper(monkeypatch):
    caps = {
        (version, family): FirewallFamilyBatchBuilder(version, family).get_capabilities()
        for version in ("1.4", "1.5") for family in ("ipv4", "ipv6")
    }
    assert caps["1.4", "ipv4"]["tcp_protocols"] == ["tcp"]
    assert caps["1.5", "ipv4"]["tcp_protocols"] == ["tcp", "6"]
    assert caps["1.4", "ipv4"]["icmp_protocols"] == ["icmp", "1"]
    assert caps["1.5", "ipv6"]["icmp_protocols"] == ["icmpv6", "ipv6-icmp", "58"]
    assert caps["1.4", "ipv4"]["gre_protocols"] == []
    assert caps["1.5", "ipv4"]["gre_protocols"] == ["gre", "47"]
    monkeypatch.setattr(FirewallFamilyMapperV1_5, "gre_protocols", lambda self: ("x",))
    assert FirewallFamilyBatchBuilder("1.5").get_capabilities()["gre_protocols"] == ["x"]


def test_family_ipv6_raw_chains_keep_the_dynamic_group():
    mapper = get_firewall_family_mapper("1.5", "ipv6")
    for chain in ("output_raw", "prerouting_raw"):
        assert "source group dynamic-address-group" in mapper.rule_nodes(chain)


def test_family_capabilities_and_ops_read_one_table(monkeypatch):
    monkeypatch.setattr(FirewallFamilyMapperV1_5, "rule_nodes", lambda self, chain: frozenset({"log"}))
    builder = FirewallFamilyBatchBuilder(version="1.5")
    assert builder.get_capabilities()["rule_nodes"]["forward"] == ["log"]
    builder.set_rule_log("forward", 10)
    with pytest.raises(ValueError, match="no rule disable"):
        builder.set_rule_disable("forward", 10)
