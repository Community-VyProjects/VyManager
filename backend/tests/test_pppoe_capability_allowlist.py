"""PPPoE 1.5-only leaves: capabilities and builder ops read the mapper allowlist.

``interfaces pppoe <name> address``, ``dhcpv6-options no-request-dns`` /
``no-request-domain-name`` and ``ipv6 address interface-identifier`` have no
node.def on 1.4 (100.64.64.4) and have one on 1.5 (100.64.64.5). Their path
methods live on the 1.5 subclass; the shared class does not carry them.
"""

import pytest

from vyos_builders.interfaces.pppoe import PppoeInterfaceBuilderMixin
from vyos_mappers.interfaces.pppoe import PppoeInterfaceMapper
from vyos_mappers.interfaces.pppoe_versions import get_pppoe_mapper
from vyos_mappers.interfaces.pppoe_versions.v1_5 import PppoeMapper_v1_5

IFACE = "pppoe0"
NODES = {
    "address": "address_dhcpv6",
    "dhcpv6_no_request_dns": "dhcpv6_no_request_dns",
    "dhcpv6_no_request_domain_name": "dhcpv6_no_request_domain_name",
    "ipv6_address_interface_identifier": "ipv6_address_interface_identifier",
}
# node -> (builder op, args) for every op under it
OPS = {
    "address": [("set_address", (IFACE, "dhcpv6")), ("delete_address", (IFACE, "dhcpv6")), ("delete_addresses", (IFACE,))],
    "dhcpv6_no_request_dns": [("set_dhcpv6_no_request_dns", (IFACE,)), ("delete_dhcpv6_no_request_dns", (IFACE,))],
    "dhcpv6_no_request_domain_name": [
        ("set_dhcpv6_no_request_domain_name", (IFACE,)),
        ("delete_dhcpv6_no_request_domain_name", (IFACE,)),
    ],
    "ipv6_address_interface_identifier": [
        ("set_ipv6_address_interface_identifier", (IFACE, "::1")),
        ("delete_ipv6_address_interface_identifier", (IFACE,)),
    ],
}
PATH_METHODS = [method for methods in PppoeInterfaceMapper._VERSIONED_NODES.values() for method in methods]


def test_allowlist_names_every_gated_node():
    assert set(PppoeInterfaceMapper._VERSIONED_NODES) == set(NODES) == set(OPS)


def test_v14_mapper_is_the_shared_class_without_the_1_5_paths():
    mapper = get_pppoe_mapper("1.4.3")
    assert type(mapper) is PppoeInterfaceMapper
    assert mapper.versioned_nodes() == frozenset()
    for method in PATH_METHODS:
        assert not hasattr(mapper, method), method


def test_v15_mapper_has_every_1_5_path():
    mapper = get_pppoe_mapper("2026.09.23-0027-rolling")
    assert isinstance(mapper, PppoeMapper_v1_5)
    assert mapper.versioned_nodes() == frozenset(NODES)
    assert mapper.get_address(IFACE, "dhcpv6") == ["interfaces", "pppoe", IFACE, "address", "dhcpv6"]


@pytest.mark.parametrize("version, supported", [("1.4", False), ("1.5", True)])
def test_capability_flags_follow_the_allowlist(version, supported):
    features = PppoeInterfaceBuilderMixin(version=version).get_capabilities()["features"]
    for flag in NODES.values():
        assert features[flag]["supported"] is supported, flag
    assert features["dhcpv6_options"]["supported"] is True


@pytest.mark.parametrize("node", sorted(NODES))
def test_removing_one_path_method_turns_off_only_that_node(monkeypatch, node):
    """A handwritten version check in get_capabilities() or an op would ignore this."""
    method = PppoeInterfaceMapper._VERSIONED_NODES[node][-1]
    monkeypatch.delattr(PppoeMapper_v1_5, method)
    builder = PppoeInterfaceBuilderMixin(version="1.5")
    features = builder.get_capabilities()["features"]
    for other, flag in NODES.items():
        assert features[flag]["supported"] is (other != node), flag
    for op, args in OPS[node]:
        with pytest.raises(ValueError, match=f"pppoe {node} is not supported on this device"):
            getattr(builder, op)(*args)
    assert builder.get_operations() == []


@pytest.mark.parametrize("node", sorted(NODES))
def test_adding_the_path_methods_turns_the_node_on_for_1_4(monkeypatch, node):
    for method in PppoeInterfaceMapper._VERSIONED_NODES[node]:
        monkeypatch.setattr(
            PppoeInterfaceMapper, method, getattr(PppoeMapper_v1_5, method), raising=False,
        )
    builder = PppoeInterfaceBuilderMixin(version="1.4")
    assert builder.get_capabilities()["features"][NODES[node]]["supported"] is True
    for op, args in OPS[node]:
        getattr(builder, op)(*args)
    assert len(builder.get_operations()) == len(OPS[node])


def test_value_lists_and_limits_come_from_the_mapper(monkeypatch):
    monkeypatch.setattr(PppoeInterfaceMapper, "source_validation_values", lambda self: ["strict"])
    monkeypatch.setattr(PppoeInterfaceMapper, "address_values", lambda self: ["x"])
    monkeypatch.setattr(PppoeInterfaceMapper, "default_values", lambda self: {"mtu": "1"})
    monkeypatch.setattr(PppoeInterfaceMapper, "limits", lambda self: {"authentication_password": 7})
    monkeypatch.setattr(PppoeInterfaceMapper, "adjust_mss_keywords", lambda self: ["y"])
    monkeypatch.setattr(PppoeInterfaceMapper, "ranges", lambda self: {"mtu": {"min": 7, "max": 9}})
    caps = PppoeInterfaceBuilderMixin(version="1.4").get_capabilities()
    assert caps["values"] == {"address": ["x"], "source_validation": ["strict"], "adjust_mss_keywords": ["y"]}
    assert caps["ranges"] == {"mtu": {"min": 7, "max": 9}}
    assert caps["defaults"] == {"mtu": "1"}
    assert caps["limits"] == {"authentication_password": 7}


def test_ranges_match_the_lab():
    assert get_pppoe_mapper("1.4.3").ranges() == get_pppoe_mapper("2026.09.23-0027-rolling").ranges() == {
        # The validator starts at 68; the commit refuses every MTU below 1280.
        "mtu": {"min": 1280, "max": 1500},
        "mru": {"min": 128, "max": 16384},
        "default_route_distance": {"min": 1, "max": 255},
        "holdoff": {"min": 0, "max": 86400},
        "idle_timeout": {"min": 0, "max": 86400},
        # 65535 passes the validator and fails at apply.
        "adjust_mss": {"min": 536, "max": 65534},
        "pd_id": {"min": 0, "max": 4294967295},
        "pd_length": {"min": 32, "max": 64},
        "pd_interface_address": {"min": 0, "max": 4294967295},
        "pd_sla_id": {"min": 0, "max": 65535},
    }
    assert get_pppoe_mapper("1.4.3").adjust_mss_keywords() == ["clamp-mss-to-pmtu"]


def test_parse_reads_the_1_5_leaves_and_leaves_them_empty_on_1_4():
    raw = {"interfaces": {"pppoe": {IFACE: {
        "address": "dhcpv6",
        "dhcpv6-options": {"no-request-dns": {}, "no-request-domain-name": {}},
        "ipv6": {"address": {"interface-identifier": "::1"}},
    }}}}
    iface = get_pppoe_mapper("1.5").parse_config(raw)["interfaces"][0]
    assert iface["addresses"] == ["dhcpv6"]
    assert iface["dhcpv6_options"]["no_request_dns"] is True
    assert iface["dhcpv6_options"]["no_request_domain_name"] is True
    assert iface["ipv6"]["address_interface_identifier"] == "::1"
    iface = get_pppoe_mapper("1.4").parse_config({"interfaces": {"pppoe": {IFACE: {}}}})["interfaces"][0]
    assert iface["addresses"] == [] and iface["dhcpv6_options"] is None
    assert iface["ipv6"]["address_interface_identifier"] is None
