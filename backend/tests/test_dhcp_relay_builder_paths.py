"""Golden (method, args, expected_path) cases for DHCPRelayBatchBuilder and DHCPv6RelayBatchBuilder.

service dhcp-relay and service dhcpv6-relay are the same on VyOS 1.4
(100.64.64.4) and 1.5 (100.64.64.5); every row runs on both.
"""

import inspect

import pytest

from vyos_builders.dhcp_relay.dhcp_relay_batch_builder import DHCPRelayBatchBuilder
from vyos_builders.dhcpv6_relay.dhcpv6_relay_batch_builder import DHCPv6RelayBatchBuilder

V4 = ["service", "dhcp-relay"]
OPTS = V4 + ["relay-options"]

V4_CASES = [
    ("set_disable", (), "set", V4 + ["disable"]),
    ("delete_disable", (), "delete", V4 + ["disable"]),
    ("delete_dhcp_relay", (), "delete", V4),
    ("set_interface", ("eth0",), "set", V4 + ["interface", "eth0"]),
    ("delete_interface", ("eth0",), "delete", V4 + ["interface", "eth0"]),
    ("delete_interfaces", (), "delete", V4 + ["interface"]),
    ("set_listen_interface", ("eth0",), "set", V4 + ["listen-interface", "eth0"]),
    ("delete_listen_interface", ("eth0",), "delete", V4 + ["listen-interface", "eth0"]),
    ("delete_listen_interfaces", (), "delete", V4 + ["listen-interface"]),
    ("set_upstream_interface", ("eth1",), "set", V4 + ["upstream-interface", "eth1"]),
    ("delete_upstream_interface", ("eth1",), "delete", V4 + ["upstream-interface", "eth1"]),
    ("delete_upstream_interfaces", (), "delete", V4 + ["upstream-interface"]),
    ("set_server", ("192.0.2.1",), "set", V4 + ["server", "192.0.2.1"]),
    ("delete_server", ("192.0.2.1",), "delete", V4 + ["server", "192.0.2.1"]),
    ("delete_servers", (), "delete", V4 + ["server"]),
    ("delete_relay_options", (), "delete", OPTS),
    ("set_hop_count", ("5",), "set", OPTS + ["hop-count", "5"]),
    ("delete_hop_count", (), "delete", OPTS + ["hop-count"]),
    ("set_max_size", ("600",), "set", OPTS + ["max-size", "600"]),
    ("delete_max_size", (), "delete", OPTS + ["max-size"]),
    ("set_relay_agents_packets", ("append",), "set", OPTS + ["relay-agents-packets", "append"]),
    ("delete_relay_agents_packets", (), "delete", OPTS + ["relay-agents-packets"]),
]

V6 = ["service", "dhcpv6-relay"]
LISTEN = V6 + ["listen-interface", "eth0"]
UPSTREAM = V6 + ["upstream-interface", "eth1"]

V6_CASES = [
    ("set_disable", (), "set", V6 + ["disable"]),
    ("delete_disable", (), "delete", V6 + ["disable"]),
    ("delete_dhcpv6_relay", (), "delete", V6),
    ("set_use_interface_id_option", (), "set", V6 + ["use-interface-id-option"]),
    ("delete_use_interface_id_option", (), "delete", V6 + ["use-interface-id-option"]),
    ("set_max_hop_count", ("5",), "set", V6 + ["max-hop-count", "5"]),
    ("delete_max_hop_count", (), "delete", V6 + ["max-hop-count"]),
    ("set_listen_interface", ("eth0",), "set", LISTEN),
    ("delete_listen_interface", ("eth0",), "delete", LISTEN),
    ("delete_listen_interfaces", (), "delete", V6 + ["listen-interface"]),
    ("set_listen_interface_address", ("eth0", "2001:db8::1"), "set", LISTEN + ["address", "2001:db8::1"]),
    ("delete_listen_interface_address", ("eth0",), "delete", LISTEN + ["address"]),
    ("set_upstream_interface", ("eth1",), "set", UPSTREAM),
    ("delete_upstream_interface", ("eth1",), "delete", UPSTREAM),
    ("delete_upstream_interfaces", (), "delete", V6 + ["upstream-interface"]),
    ("set_upstream_interface_address", ("eth1", "2001:db8::2"), "set", UPSTREAM + ["address", "2001:db8::2"]),
    ("delete_upstream_interface_address", ("eth1", "2001:db8::2"), "delete", UPSTREAM + ["address", "2001:db8::2"]),
    ("delete_upstream_interface_addresses", ("eth1",), "delete", UPSTREAM + ["address"]),
]

BUILDERS = [(DHCPRelayBatchBuilder, V4_CASES), (DHCPv6RelayBatchBuilder, V6_CASES)]


@pytest.mark.parametrize(
    "builder_cls, method, args, op, expected_path",
    [(cls, *case) for cls, cases in BUILDERS for case in cases],
    ids=[f"{cls.__name__}:{case[0]}" for cls, cases in BUILDERS for case in cases],
)
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_builder_paths(builder_cls, method, args, op, expected_path, version):
    builder = builder_cls(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]


@pytest.mark.parametrize("builder_cls, cases", BUILDERS, ids=[cls.__name__ for cls, _ in BUILDERS])
def test_every_builder_op_has_a_case(builder_cls, cases):
    ops = {
        name
        for name, _ in inspect.getmembers(builder_cls, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    assert ops == {case[0] for case in cases}


@pytest.mark.parametrize("builder_cls", [DHCPRelayBatchBuilder, DHCPv6RelayBatchBuilder])
@pytest.mark.parametrize("version", ["1.4", "1.5", "2026.09.23-0027-rolling"])
def test_capabilities_have_no_version_info(builder_cls, version):
    caps = builder_cls(version=version).get_capabilities()
    assert "version_info" not in caps
    assert all(flag["supported"] is True for flag in caps["features"].values())


def test_capability_ranges_and_values_match_the_lab():
    v4 = DHCPRelayBatchBuilder(version="1.4").get_capabilities()["features"]
    assert v4["hop_count"]["range"] == {"min": 1, "max": 255}
    assert v4["hop_count"]["default"] == 10
    assert v4["max_size"]["range"] == {"min": 64, "max": 1400}
    assert v4["max_size"]["default"] == 576
    # relay-agents-packets `allowed:` on both labs
    assert v4["relay_agents_packets"]["options"] == ["append", "replace", "forward", "discard"]
    assert v4["relay_agents_packets"]["default"] == "forward"
    v6 = DHCPv6RelayBatchBuilder(version="1.5").get_capabilities()["features"]
    assert v6["max_hop_count"]["range"] == {"min": 1, "max": 255}
    assert v6["max_hop_count"]["default"] == 10
