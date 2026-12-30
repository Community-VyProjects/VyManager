"""Golden (method, args, op, expected_path) cases for LoopbackInterfaceBuilderMixin.

Paths checked with validateTmplPath on 1.4 (100.64.64.50) and 1.5 (100.64.64.5).
Generated for issue #721; edit the tables directly if the mapper changes.
"""

import inspect

import pytest

from vyos_builders.interfaces.loopback import LoopbackInterfaceBuilderMixin
from vyos_mappers.interfaces.loopback import LoopbackInterfaceMapper
from vyos_mappers.interfaces.loopback_versions.v1_5 import LoopbackMapper_v1_5


def _run(version, method, args, op, expected_path):
    builder = LoopbackInterfaceBuilderMixin(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]

COMMON_CASES = [
    ('set_interface', ('lo',), 'set', ['interfaces', 'loopback', 'lo']),
    ('delete_interface', ('lo',), 'delete', ['interfaces', 'loopback', 'lo']),
    ('delete_interface_address', ('lo', '192.0.2.1/32'), 'delete', ['interfaces', 'loopback', 'lo', 'address', '192.0.2.1/32']),
    ('delete_interface_description', ('lo',), 'delete', ['interfaces', 'loopback', 'lo', 'description']),
    ('delete_ip_source_validation', ('lo',), 'delete', ['interfaces', 'loopback', 'lo', 'ip', 'source-validation']),
    ('delete_mirror', ('lo',), 'delete', ['interfaces', 'loopback', 'lo', 'mirror']),
    ('delete_mirror_egress', ('lo',), 'delete', ['interfaces', 'loopback', 'lo', 'mirror', 'egress']),
    ('delete_mirror_ingress', ('lo',), 'delete', ['interfaces', 'loopback', 'lo', 'mirror', 'ingress']),
    ('delete_redirect', ('lo',), 'delete', ['interfaces', 'loopback', 'lo', 'redirect']),
    ('set_interface_address', ('lo', '192.0.2.1/32'), 'set', ['interfaces', 'loopback', 'lo', 'address', '192.0.2.1/32']),
    ('set_interface_description', ('lo', 'lab'), 'set', ['interfaces', 'loopback', 'lo', 'description', 'lab']),
    ('set_ip_source_validation', ('lo', 'strict'), 'set', ['interfaces', 'loopback', 'lo', 'ip', 'source-validation', 'strict']),
    ('set_mirror_egress', ('lo', 'eth0'), 'set', ['interfaces', 'loopback', 'lo', 'mirror', 'egress', 'eth0']),
    ('set_mirror_ingress', ('lo', 'eth0'), 'set', ['interfaces', 'loopback', 'lo', 'mirror', 'ingress', 'eth0']),
    ('set_redirect', ('lo', 'eth0'), 'set', ['interfaces', 'loopback', 'lo', 'redirect', 'eth0']),
]


@pytest.mark.parametrize("method, args, op, expected_path", COMMON_CASES)
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_loopback_common_paths(method, args, op, expected_path, version):
    _run(version, method, args, op, expected_path)


@pytest.mark.parametrize("version", ["1.4.3", "2026.09.23-0027-rolling"])
def test_source_validation_values_come_from_the_mapper(monkeypatch, version):
    """Lab ``allowed:`` of ``ip source-validation`` on both versions."""
    builder = LoopbackInterfaceBuilderMixin(version=version)
    assert builder.get_capabilities()["values"] == {"source_validation": ["strict", "loose", "disable"]}
    monkeypatch.setattr(LoopbackInterfaceMapper, "source_validation_values", lambda self: ["loose"])
    assert builder.get_capabilities()["values"] == {"source_validation": ["loose"]}


def test_every_builder_op_has_a_golden_row():
    ops = {
        name for name, _ in inspect.getmembers(LoopbackInterfaceBuilderMixin, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    assert ops == {row[0] for row in COMMON_CASES}


def test_address_ipv6_network_capability_comes_from_the_mapper(monkeypatch):
    """1.4 ``ip-host`` refuses ``2001:db8:5::/64`` as an address; 1.5 commits it."""
    def supported(version):
        features = LoopbackInterfaceBuilderMixin(version=version).get_capabilities()["features"]
        return features["address_ipv6_network"]["supported"]

    assert supported("1.4.3") is False
    assert supported("2026.09.23-0027-rolling") is True
    monkeypatch.setattr(LoopbackMapper_v1_5, "address_allows_ipv6_network", lambda self: False)
    assert supported("2026.09.23-0027-rolling") is False
