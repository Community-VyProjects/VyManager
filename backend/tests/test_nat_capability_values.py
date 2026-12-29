"""NAT capabilities serve the lab ``allowed:`` lists the rule modals offer.

Both labs list the same values for these leaves (``allowed:`` lines of
``nat source|destination rule <n> protocol``, ``packet-type``,
``load-balance hash`` and ``translation options``), so the shared mapper
serves them and the 1.5 subclass inherits them.
"""

import pytest

from vyos_builders.nat import NATBatchBuilder
from vyos_mappers.ip_protocols import IP_PROTOCOLS
from vyos_mappers.nat.nat import NATMapper
from vyos_mappers.nat.nat_versions.v1_5 import NATMapper_v1_5


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_capabilities_serve_value_lists(version):
    values = NATBatchBuilder(version=version).get_capabilities()["values"]
    assert values["protocols"][:2] == ["all", "tcp_udp"]
    assert values["protocols"][2:] == list(IP_PROTOCOLS)
    assert values["packet_types"] == ["broadcast", "host", "multicast", "other"]
    assert values["load_balance_hashes"] == [
        "source-address", "destination-address", "source-port", "destination-port", "random",
    ]
    assert values["address_mappings"] == ["persistent", "random"]
    assert values["port_mappings"] == ["random", "none"]
    assert values["group_types"] == [
        "address-group", "domain-group", "mac-group", "network-group", "port-group",
    ]


GROUP_OPS = [
    f"{verb}_{kind}_rule_{side}_group"
    for verb in ("set", "delete")
    for kind in ("source", "destination")
    for side in ("source", "destination")
]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("op", GROUP_OPS)
def test_group_ops_accept_every_served_group_type(version, op):
    builder = NATBatchBuilder(version=version)
    for group_type in builder.get_capabilities()["values"]["group_types"]:
        args = (10, group_type, "G1") if op.startswith("set_") else (10, group_type)
        getattr(builder, op)(*args)
    assert len(builder.get_operations()) == 5


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("op", GROUP_OPS)
@pytest.mark.parametrize("group_type", ["interface-group", "ipv6-address-group", "address-group extra", ""])
def test_group_ops_reject_other_group_types(version, op, group_type):
    builder = NATBatchBuilder(version=version)
    args = (10, group_type, "G1") if op.startswith("set_") else (10, group_type)
    with pytest.raises(ValueError) as exc:
        getattr(builder, op)(*args)
    assert str(exc.value) == (
        "nat group type must be one of: address-group, domain-group, mac-group, network-group, port-group"
    )
    assert builder.is_empty()


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_capabilities_list_the_interface_parent_deletes(version):
    operations = NATBatchBuilder(version=version).get_capabilities()["operations"]
    assert "delete_source_rule_outbound_interface" in operations["source_nat"]
    assert "delete_destination_rule_inbound_interface" in operations["destination_nat"]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_capabilities_carry_no_always_true_flags(version):
    capabilities = NATBatchBuilder(version=version).get_capabilities()
    assert "version" not in capabilities
    assert set(capabilities["features"]) == {"fqdn"}


def test_ranges_match_the_lab_validators():
    old = NATBatchBuilder("1.4").get_capabilities()["ranges"]
    assert old == {
        "rule_number": {"min": 1, "max": 999999},
        "backend_weight": {"min": 1, "max": 100},
    }
    # The 1.5-only leaves; 1.5 keeps the 1.4 bounds.
    assert NATBatchBuilder("1.5").get_capabilities()["ranges"] == {**old, **{
        "cgnat_rule_number": {"min": 1, "max": 999999},
        "cgnat_range_seq": {"min": 1, "max": 999999},
        "cgnat_per_user_limit_port": {"min": 1, "max": 65535},
    }}


def test_capabilities_serve_the_mapper_ranges(monkeypatch):
    for mapper, version in ((NATMapper, "1.4"), (NATMapper_v1_5, "1.5")):
        monkeypatch.setattr(mapper, "ranges", lambda self: {"x": {"min": 7, "max": 9}})
        assert NATBatchBuilder(version).get_capabilities()["ranges"] == {"x": {"min": 7, "max": 9}}
