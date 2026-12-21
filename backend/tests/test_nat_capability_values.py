"""NAT capabilities serve the lab ``allowed:`` lists the rule modals offer.

Both labs list the same values for these leaves (``allowed:`` lines of
``nat source|destination rule <n> protocol``, ``packet-type``,
``load-balance hash`` and ``translation options``), so the shared mapper
serves them and the 1.5 subclass inherits them.
"""

import pytest

from vyos_builders.nat import NATBatchBuilder
from vyos_mappers.ip_protocols import IP_PROTOCOLS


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
