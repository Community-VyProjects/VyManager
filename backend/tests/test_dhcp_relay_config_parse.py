"""DHCP relay and DHCPv6 relay GET /config parse lives on the shared mapper classes."""

import inspect
from pathlib import Path

import pytest

from vyos_mappers import CommandMapperRegistry
from vyos_mappers.dhcp_relay import DHCPRelayMapper
from vyos_mappers.dhcpv6_relay import DHCPv6RelayMapper

VERSIONS = ("1.4", "1.5", "2026.09.23-0027-rolling")


def _v4(version: str) -> DHCPRelayMapper:
    mapper = CommandMapperRegistry.get_mapper("dhcp_relay", version)
    assert isinstance(mapper, DHCPRelayMapper)
    return mapper


def _v6(version: str) -> DHCPv6RelayMapper:
    mapper = CommandMapperRegistry.get_mapper("dhcpv6_relay", version)
    assert isinstance(mapper, DHCPv6RelayMapper)
    return mapper


@pytest.mark.parametrize(
    "feature, cls, package",
    [
        ("dhcp_relay", DHCPRelayMapper, "dhcp_relay_versions"),
        ("dhcpv6_relay", DHCPv6RelayMapper, "dhcpv6_relay_versions"),
    ],
)
def test_registry_returns_the_shared_class(feature, cls, package):
    for version in VERSIONS:
        mapper = CommandMapperRegistry.get_mapper(feature, version)
        assert type(mapper) is cls
        assert mapper.version == version
    assert "parse_config" in vars(cls)
    assert "__init__" not in vars(cls)
    versions_dir = Path(inspect.getfile(cls)).parent / package
    for name in ("__init__.py", "v1_4.py", "v1_5.py"):
        assert not (versions_dir / name).exists(), name


# ---------------------------------------------------------------------------
# service dhcp-relay
# ---------------------------------------------------------------------------


def _v4_tree():
    return {
        "service": {
            "dhcp-relay": {
                "disable": {},
                "interface": ["eth1", "eth0"],
                "listen-interface": {"eth2": {}, "eth0": None},
                "upstream-interface": "eth3",
                "server": {"192.0.2.2": {}, "192.0.2.1": {}},
                "relay-options": {
                    "hop-count": "4",
                    "max-size": "big",
                    "relay-agents-packets": "append",
                },
            }
        }
    }


def _v4_empty(configured: bool):
    return {
        "configured": configured,
        "disabled": False,
        "interfaces": [],
        "listen_interfaces": [],
        "upstream_interfaces": [],
        "servers": [],
        "relay_options": {
            "configured": False,
            "hop_count": None,
            "max_size": None,
            "relay_agents_packets": None,
        },
    }


def test_v4_multi_values_sorted_and_options_coerced():
    parsed = _v4("1.5").parse_config(_v4_tree())
    assert type(parsed) is dict
    assert parsed["configured"] is True
    assert parsed["disabled"] is True
    assert parsed["interfaces"] == ["eth0", "eth1"]
    assert parsed["listen_interfaces"] == ["eth0", "eth2"]
    assert parsed["upstream_interfaces"] == ["eth3"]
    assert parsed["servers"] == ["192.0.2.1", "192.0.2.2"]
    assert parsed["relay_options"] == {
        "configured": True,
        "hop_count": 4,
        "max_size": None,
        "relay_agents_packets": "append",
    }
    assert _v4("1.4").parse_config(_v4_tree()) == parsed


def test_v4_empty_and_bare_nodes():
    assert _v4("1.4").parse_config({}) == _v4_empty(False)
    assert _v4("1.5").parse_config({"service": {}}) == _v4_empty(False)
    # A bare `service dhcp-relay` still exists and parses as configured.
    assert _v4("1.5").parse_config({"service": {"dhcp-relay": {}}}) == _v4_empty(True)
    # Deleting the last relay option leaves a bare `relay-options` on both labs.
    bare_opts = _v4("1.4").parse_config({"service": {"dhcp-relay": {"relay-options": {}}}})
    assert bare_opts["relay_options"] == {
        "configured": True,
        "hop_count": None,
        "max_size": None,
        "relay_agents_packets": None,
    }


def test_v4_parse_survives_the_response_model():
    from routers.dhcp_relay.dhcp_relay import DHCPRelayConfig

    for tree in ({}, {"service": {"dhcp-relay": {}}}, _v4_tree()):
        parsed = _v4("1.4").parse_config(tree)
        assert DHCPRelayConfig(**parsed).model_dump() == parsed


# ---------------------------------------------------------------------------
# service dhcpv6-relay
# ---------------------------------------------------------------------------


def _v6_tree():
    return {
        "service": {
            "dhcpv6-relay": {
                "disable": {},
                "max-hop-count": "8",
                "use-interface-id-option": {},
                "listen-interface": {
                    "eth1": {"address": "2001:db8::2"},
                    "eth0": {"address": 1},
                    "eth2": None,
                },
                "upstream-interface": {
                    "eth4": {"address": ["2001:db8::b", "2001:db8::a"]},
                    "eth3": {"address": {"2001:db8::2": {}, "2001:db8::1": {}}},
                    "eth5": {"address": "2001:db8::9"},
                    "eth6": None,
                },
            }
        }
    }


def _v6_empty(configured: bool):
    return {
        "configured": configured,
        "disabled": False,
        "max_hop_count": None,
        "use_interface_id_option": False,
        "listen_interfaces": [],
        "upstream_interfaces": [],
    }


def test_v6_interfaces_sorted_and_hop_count_coerced():
    parsed = _v6("1.5").parse_config(_v6_tree())
    assert parsed["configured"] is True
    assert parsed["disabled"] is True
    assert parsed["max_hop_count"] == 8
    assert parsed["use_interface_id_option"] is True
    assert parsed["listen_interfaces"] == [
        {"interface": "eth0", "address": "1"},
        {"interface": "eth1", "address": "2001:db8::2"},
        {"interface": "eth2", "address": None},
    ]
    assert parsed["upstream_interfaces"] == [
        {"interface": "eth3", "addresses": ["2001:db8::1", "2001:db8::2"]},
        {"interface": "eth4", "addresses": ["2001:db8::a", "2001:db8::b"]},
        {"interface": "eth5", "addresses": ["2001:db8::9"]},
        {"interface": "eth6", "addresses": []},
    ]
    assert _v6("1.4").parse_config(_v6_tree()) == parsed
    bad = _v6("1.4").parse_config({"service": {"dhcpv6-relay": {"max-hop-count": "nope"}}})
    assert bad["max_hop_count"] is None
    assert bad["disabled"] is False


def test_v6_empty_and_bare_nodes():
    assert _v6("1.5").parse_config({}) == _v6_empty(False)
    assert _v6("1.4").parse_config({"service": {"dhcpv6-relay": {}}}) == _v6_empty(True)


def test_v6_parse_survives_the_response_model():
    from routers.dhcpv6_relay.dhcpv6_relay import DHCPv6RelayConfig

    for tree in ({}, {"service": {"dhcpv6-relay": {}}}, _v6_tree()):
        parsed = _v6("1.5").parse_config(tree)
        assert DHCPv6RelayConfig(**parsed).model_dump() == parsed
