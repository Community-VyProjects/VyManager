"""Bridge firewall mapper: chain paths, version tables, per-chain rule nodes.

Both VyOS 1.4 (sagitta) and 1.5 require the ``filter`` keyword for base
chains: ``set firewall bridge forward filter rule ...``. Rule nodes only 1.5
has live on the 1.5 subclass; per-chain availability is a 1.5 table read by
the one rule-path helper.
"""

from pathlib import Path

import pytest

from vyos_mappers.firewall import bridge_versions
from vyos_mappers.firewall.bridge import BridgeFirewallMapper
from vyos_mappers.firewall.bridge_versions import get_bridge_firewall_mapper
from vyos_mappers.firewall.bridge_versions.v1_5 import BridgeFirewallMapperV1_5


@pytest.mark.parametrize("version", ["1.4", "1.5", "2026.09.23-0027-rolling"])
def test_base_chain_paths_include_filter(version):
    mapper = get_bridge_firewall_mapper(version)
    assert mapper.get_chain_path("forward") == ["firewall", "bridge", "forward", "filter"]
    assert mapper.get_rule_path("forward", 10) == [
        "firewall", "bridge", "forward", "filter", "rule", "10",
    ]
    assert mapper.get_chain_default_action("forward", "drop") == [
        "firewall", "bridge", "forward", "filter", "default-action", "drop",
    ]


@pytest.mark.parametrize("version", ["1.4", "1.5", "2026.09.23-0027-rolling"])
def test_custom_chain_paths_have_no_filter(version):
    mapper = get_bridge_firewall_mapper(version)
    assert mapper.get_chain_path("MY-CHAIN") == ["firewall", "bridge", "name", "MY-CHAIN"]
    assert mapper.get_rule_path("MY-CHAIN", 5) == [
        "firewall", "bridge", "name", "MY-CHAIN", "rule", "5",
    ]
    assert mapper.get_chain_default_jump_target("MY-CHAIN", "OTHER") == [
        "firewall", "bridge", "name", "MY-CHAIN", "default-jump-target", "OTHER",
    ]


def test_supported_chains_still_version_gated():
    assert get_bridge_firewall_mapper("1.4").get_supported_chains() == ["forward"]
    for version in ("1.5", "2026.09.23-0027-rolling"):
        assert set(get_bridge_firewall_mapper(version).get_supported_chains()) == {
            "forward", "input", "output", "prerouting",
        }


def test_factory_follows_the_version_string():
    """Only a string that contains 1.4 is 1.4; a rolling string is 1.5."""
    assert type(get_bridge_firewall_mapper("1.4.3")) is BridgeFirewallMapper
    for version in ("1.5", "2026.09.23-0027-rolling", "latest"):
        assert type(get_bridge_firewall_mapper(version)) is BridgeFirewallMapperV1_5


def test_versions_package_has_one_subclass():
    package = Path(bridge_versions.__file__).parent
    assert sorted(p.name for p in package.glob("*.py")) == ["__init__.py", "v1_5.py"]
    assert "__getattr__" not in Path(bridge_versions.__file__).read_text()


V15_NODES = {
    "description", "address", "address-mask", "mac-address-mask", "port", "group",
    "ethernet-type", "protocol", "icmp", "icmpv6", "tcp", "limit", "mark",
    "connection-mark", "connection-status", "state", "last-used", "dscp",
    "dscp-exclude", "fragment", "ipsec", "ttl", "hop-limit", "packet-type",
    "packet-length", "packet-length-exclude", "time", "set", "vlan-ethernet-type",
}


def test_versioned_nodes_and_require_node():
    shared = BridgeFirewallMapper("1.4")
    v15 = BridgeFirewallMapperV1_5("1.5")
    assert shared.versioned_nodes() == frozenset()
    assert v15.versioned_nodes() == frozenset(V15_NODES)
    with pytest.raises(ValueError, match="^Bridge firewall rule state is not supported on this device$"):
        shared.require_node("state")
    v15.require_node("state")
    assert not hasattr(shared, "has_rule_node")
    assert "__init__" not in vars(BridgeFirewallMapperV1_5)


def test_v15_only_paths_live_on_the_subclass():
    shared = BridgeFirewallMapper("1.4")
    v15 = BridgeFirewallMapperV1_5("1.5")
    only_15 = (
        "get_rule_description", "get_rule_protocol", "get_rule_ethernet_type",
        "get_rule_vlan_ethernet_type", "get_rule_source_address", "get_rule_source_address_mask",
        "get_rule_source_mac_mask", "get_rule_source_port", "get_rule_source_group",
        "get_rule_destination_group_path", "get_rule_icmp_type", "get_rule_icmpv6_code",
        "get_rule_tcp_flag", "get_rule_tcp_flag_not", "get_rule_tcp_flags_path", "get_rule_tcp_flags_not_path",
        "get_rule_tcp_path", "get_rule_icmp_path", "get_rule_icmpv6_path", "get_rule_ttl_path",
        "get_rule_hop_limit_path", "get_rule_fragment_path", "get_rule_ipsec_path",
        "get_rule_connection_status_path", "get_rule_source_groups_path", "get_rule_destination_groups_path",
        "get_rule_limit_rate", "get_rule_mark", "get_rule_connection_mark",
        "get_rule_connection_status_nat", "get_rule_connection_status_nat_path", "get_rule_state",
        "get_rule_last_used", "get_rule_dscp", "get_rule_dscp_exclude", "get_rule_fragment_match_frag",
        "get_rule_ipsec_match_ipsec_in", "get_rule_ttl_eq", "get_rule_hop_limit_lt",
        "get_rule_packet_type", "get_rule_packet_length", "get_rule_packet_length_exclude",
        "get_rule_time_weekdays", "get_rule_set_dscp", "get_rule_set_path",
    )
    for name in only_15:
        assert hasattr(v15, name) and not hasattr(shared, name), name
    for name in dir(v15):
        assert "custom_chain" not in name, name
        assert "group_address" not in name and "group_network" not in name, name
    for name in ("get_rule_tcp_flags", "get_rule_tcp_flags_not", "get_rule_inbound_interface", "get_rule_outbound_interface"):
        assert not hasattr(v15, name), name
    assert shared.get_rule_inbound_interface_path("forward", 10)[-1] == "inbound-interface"
    assert shared.get_rule_outbound_interface_name_path("forward", 10)[-2:] == ["outbound-interface", "name"]


def test_excluded_rule_nodes_per_chain():
    shared = BridgeFirewallMapper("1.4")
    v15 = BridgeFirewallMapperV1_5("1.5")
    for chain in ("forward", "MYCHAIN"):
        assert shared.excluded_rule_nodes(chain) == frozenset()
    assert v15.excluded_rule_nodes("forward") == frozenset()
    assert v15.excluded_rule_nodes("input") == {"outbound-interface", "set"}
    assert v15.excluded_rule_nodes("output") == {"inbound-interface"}
    assert v15.excluded_rule_nodes("prerouting") == {
        "connection-mark", "connection-status", "state", "outbound-interface", "set connection-mark",
    }
    assert v15.excluded_rule_nodes("MYCHAIN") == {"set"}


def test_excluded_path_rejects_only_its_subtree():
    """``set connection-mark`` blocks that leaf on prerouting, not the rest of ``set``."""
    v15 = BridgeFirewallMapperV1_5("1.5")
    with pytest.raises(
        ValueError, match="^Bridge firewall prerouting chain has no rule set connection-mark on this device$"
    ):
        v15.get_rule_set_connection_mark("prerouting", 10, "5")
    with pytest.raises(ValueError, match="no rule set connection-mark"):
        v15.get_rule_set_connection_mark_path("prerouting", 10)
    assert v15.get_rule_set_dscp("prerouting", 10, "10")[-3:] == ["set", "dscp", "10"]
    assert v15.get_rule_set_path("prerouting", 10)[-1] == "set"
    # ``connection-mark`` (the rule match) is excluded on its own; a path
    # that only starts with the same word elsewhere is not.
    assert v15.get_rule_set_connection_mark("forward", 10, "5")[-3:] == ["set", "connection-mark", "5"]


def test_rule_helper_rejects_an_excluded_node():
    v15 = BridgeFirewallMapperV1_5("1.5")
    with pytest.raises(ValueError, match="^Bridge firewall prerouting chain has no rule state on this device$"):
        v15.get_rule_state("prerouting", 10, "established")
    with pytest.raises(ValueError, match="^Bridge firewall MYCHAIN chain has no rule set on this device$"):
        v15.get_rule_set_path("MYCHAIN", 10)
    with pytest.raises(ValueError, match="output chain has no rule inbound-interface"):
        v15.get_rule_inbound_interface_group_path("output", 10)
    assert v15.get_rule_state("input", 10, "new")[-2:] == ["state", "new"]
    assert v15.get_rule_path("prerouting", 10)[-2:] == ["rule", "10"]


def test_value_lists():
    shared = BridgeFirewallMapper("1.4")
    v15 = BridgeFirewallMapperV1_5("1.5")
    for mapper in (shared, v15):
        assert mapper.queue_option_values() == ["bypass", "fanout"]
        assert not hasattr(mapper, "usable_ipsec_matches")
        assert not hasattr(mapper, "interface_options")
        assert not hasattr(mapper, "get_chain_default_log_path")
        assert mapper.custom_default_actions() == ["drop", "jump", "reject", "return", "accept", "continue"]
    assert shared.state_values() == []
    assert shared.connection_status_nat_values() == []
    assert shared.group_types() == []
    assert v15.state_values() == ["established", "invalid", "new", "related"]
    assert v15.connection_status_nat_values() == ["destination", "source"]
    assert v15.group_types() == [
        "ipv4-address-group", "ipv4-network-group", "ipv6-address-group",
        "ipv6-network-group", "mac-group", "port-group",
    ]


def test_version_only_tables_live_on_the_subclass_module():
    """Tables only 1.5 uses are public names in v1_5.py, not in the shared module."""
    from vyos_mappers.firewall import bridge as shared_module
    from vyos_mappers.firewall.bridge_versions import v1_5 as v15_module

    names = (
        "BASE_CHAINS_V15", "PREROUTING_RULE_ACTIONS_V15", "TCP_FLAG_NAMES", "PACKET_TYPE_VALUES",
        "ETHERNET_TYPE_VALUES", "STATE_VALUES", "CONNECTION_STATUS_NAT_VALUES", "PROTOCOL_VALUES",
        "GROUP_TYPES", "ICMP_TYPE_NAMES", "ICMPV6_TYPE_NAMES",
    )
    for name in names:
        assert hasattr(v15_module, name), name
        assert not hasattr(shared_module, name) and not hasattr(shared_module, "_" + name), name
    source = Path(v15_module.__file__).read_text()
    imported = source.split("from ..bridge import", 1)[1].split("\n", 1)[0]
    assert "_" not in imported.replace("BASE_CHAINS", "").replace("RULE_ACTIONS", ""), imported


def test_connection_status_nat_delete_is_the_value_leaf():
    v15 = BridgeFirewallMapperV1_5("1.5")
    assert v15.get_rule_connection_status_nat("forward", 10, "source")[-3:] == [
        "connection-status", "nat", "source",
    ]
    assert v15.get_rule_connection_status_nat_path("forward", 10)[-2:] == ["connection-status", "nat"]
