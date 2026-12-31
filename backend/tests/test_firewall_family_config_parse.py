"""GET /config for firewall ipv4/ipv6 parses on the mapper, not in the router."""

import pytest

from routers.firewall.family import FirewallConfigResponse
from vyos_mappers.firewall.family_versions import get_firewall_family_mapper

# Every leaf shape of a 1.5 rule, as the device API returns it.
RULE = {
    "action": "jump",
    "jump-target": "ZED",
    "disable": {},
    "last-used": {},
    "source": {
        "address": "10.0.0.1",
        "mac-address-mask": "ff:ff:ff:00:00:00",
        "geoip": {"country-code": ["us", "de"], "inverse-match": {}},
        "group": {"dynamic-address-group": "SEEN", "remote-group": "LIST"},
    },
    "destination": {"port": "443", "geoip": {"asn": "13335"}, "fqdn": "a.example"},
    "state": ["established", "related"],
    "inbound-interface": {"name": "eth1"},
    "outbound-interface": {"group": "WAN_IFS"},
    "set": {"dscp": "10", "tcp-mss": "1400"},
    "tcp": {"flags": {"syn": {}, "not": {"ack": {}}}, "mss": "500-1460"},
    "dscp": {"8": {}, "16": {}},
    "gre": {"key": 9, "flags": {"checksum": {"unset": {}}, "key": {}}},
    "fib": {"lookup": "source-address", "match": {"route-type": "local"}},
    "synproxy": {"tcp": {"mss": "1460"}},
    "add-address-to-group": {"source-address": {"address-group": "SEEN", "timeout": "1h"}},
}
NODES = {
    "action": ["jump"],
    "jump-target": ["ZED"],
    "disable": [],
    "last-used": [],
    "source address": ["10.0.0.1"],
    "source mac-address-mask": ["ff:ff:ff:00:00:00"],
    "source geoip country-code": ["us", "de"],
    "source geoip inverse-match": [],
    "source group dynamic-address-group": ["SEEN"],
    "source group remote-group": ["LIST"],
    "destination port": ["443"],
    "destination geoip asn": ["13335"],
    "destination fqdn": ["a.example"],
    "state": ["established", "related"],
    "inbound-interface name": ["eth1"],
    "outbound-interface group": ["WAN_IFS"],
    "set dscp": ["10"],
    "set tcp-mss": ["1400"],
    "tcp flags": ["syn", "not ack"],
    "tcp mss": ["500-1460"],
    "dscp": ["8", "16"],
    "gre key": ["9"],
    "gre flags checksum unset": [],
    "gre flags key": [],
    "fib lookup": ["source-address"],
    "fib match route-type": ["local"],
    "synproxy tcp mss": ["1460"],
    "add-address-to-group source-address address-group": ["SEEN"],
    "add-address-to-group source-address timeout": ["1h"],
}

TREE = {
    "forward": {
        "filter": {"default-action": "drop", "default-log": {}, "rule": {"20": {"action": "accept"}, "10": RULE}},
    },
    "input": {"filter": {"disable-conntrack": {}}},
    "output": {"raw": {"rule": {"5": {"action": "notrack"}}}},
    "prerouting": {"raw": {"default-action": "accept", "default-jump-target": "ZED"}},
    "name": {
        "ZED": {"default-action": "return", "rule": {"1": {"log": {}, "log-options": {"level": "info"}}}},
        "ABC": {"description": "c", "default-action": "jump", "default-jump-target": "ZED"},
    },
}


def _config(version, family, tree):
    payload = get_firewall_family_mapper(version, family).parse_config(tree)
    config = FirewallConfigResponse(**payload)
    assert config.model_dump() == payload
    return config


@pytest.mark.parametrize("family", ["ipv4", "ipv6"])
def test_every_chain_and_leaf_reaches_the_response(family):
    config = _config("1.5", family, {"firewall": {family: TREE}})
    base = {chain.name: chain for chain in config.base_chains}
    assert list(base) == ["forward", "input", "output", "output_raw", "prerouting_raw"]
    assert base["forward"].default_action == "drop" and base["forward"].default_log is True
    assert [rule.rule_number for rule in base["forward"].rules] == ["10", "20"]
    assert base["forward"].rules[0].nodes == NODES
    assert base["input"].disable_conntrack is True and base["input"].default_action is None
    assert base["input"].default_log is False and base["forward"].disable_conntrack is False
    assert [rule.nodes for rule in base["output_raw"].rules] == [{"action": ["notrack"]}]
    assert base["output"].rules == []
    assert base["prerouting_raw"].default_jump_target == "ZED"
    assert [chain.name for chain in config.custom_chains] == ["ABC", "ZED"]
    assert config.custom_chains[0].description == "c"
    assert config.custom_chains[1].rules[0].nodes == {"log": [], "log-options level": ["info"]}


@pytest.mark.parametrize("family, hop, icmp", [("ipv4", "ttl", "icmp"), ("ipv6", "hop-limit", "icmpv6")])
def test_family_leaves_keep_their_name(family, hop, icmp):
    rule = {hop: {"eq": 64}, icmp: {"code": 0, "type": 3}, "set": {hop: "9"}}
    config = _config("1.5", family, {"firewall": {family: {"name": {"A": {"rule": {"1": rule}}}}}})
    assert config.custom_chains[0].rules[0].nodes == {
        f"{hop} eq": ["64"], f"{icmp} code": ["0"], f"{icmp} type": ["3"], f"set {hop}": ["9"],
    }


def test_1_4_has_no_raw_chain():
    config = _config("1.4.3", "ipv4", {"firewall": {"ipv4": TREE}})
    assert [chain.name for chain in config.base_chains] == ["forward", "input", "output"]


@pytest.mark.parametrize("tree", [
    {},
    {"firewall": {}},
    {"firewall": {"ipv4": {}}},
    {"firewall": {"ipv4": {"prerouting": {"raw": {}}, "name": {}}}},
])
def test_an_unconfigured_firewall_returns_the_same_shape(tree):
    config = _config("1.5", "ipv4", tree)
    assert len(config.base_chains) == 5 and config.custom_chains == []
    assert all(chain.rules == [] and chain.default_action is None for chain in config.base_chains)
