"""Golden (method, args, op, expected_path) cases for IgmpProxyBatchBuilder.

Paths checked with validateTmplPath on 1.4 (100.64.64.50) and 1.5 (100.64.64.5).
Generated for issue #720; edit the tables directly if the mapper changes.
The protocols igmp-proxy trees are the same on both labs, and the sample
values are ones both labs commit.
"""

import inspect

import pytest

from tests.interface_name_ops import check_interface_argument, interface_ops, interface_rows
from vyos_builders.igmp_proxy.igmp_proxy_batch_builder import IgmpProxyBatchBuilder
from vyos_mappers.igmp_proxy import IgmpProxyMapper


def _run(version, method, args, op, expected_path):
    builder = IgmpProxyBatchBuilder(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]

BASE = ['protocols', 'igmp-proxy']
IFACE = BASE + ['interface', 'eth0']

COMMON_CASES = [
    ('delete_igmp_proxy', (), 'delete', BASE),
    ('delete_disable', (), 'delete', BASE + ['disable']),
    ('delete_disable_quickleave', (), 'delete', BASE + ['disable-quickleave']),
    ('delete_interface', ('eth0',), 'delete', IFACE),
    ('delete_interface_all_alt_subnets', ('eth0',), 'delete', IFACE + ['alt-subnet']),
    ('delete_interface_all_whitelists', ('eth0',), 'delete', IFACE + ['whitelist']),
    ('delete_interface_alt_subnet', ('eth0', '10.0.0.0/24'), 'delete', IFACE + ['alt-subnet', '10.0.0.0/24']),
    ('delete_interface_role', ('eth0',), 'delete', IFACE + ['role']),
    ('delete_interface_threshold', ('eth0',), 'delete', IFACE + ['threshold']),
    ('delete_interface_whitelist', ('eth0', '239.1.0.0/16'), 'delete', IFACE + ['whitelist', '239.1.0.0/16']),
    ('set_disable', (), 'set', BASE + ['disable']),
    ('set_disable_quickleave', (), 'set', BASE + ['disable-quickleave']),
    ('set_interface', ('eth0',), 'set', IFACE),
    ('set_interface_alt_subnet', ('eth0', '10.0.0.0/24'), 'set', IFACE + ['alt-subnet', '10.0.0.0/24']),
    ('set_interface_role', ('eth0', 'upstream'), 'set', IFACE + ['role', 'upstream']),
    ('set_interface_threshold', ('eth0', '5'), 'set', IFACE + ['threshold', '5']),
    ('set_interface_whitelist', ('eth0', '239.1.0.0/16'), 'set', IFACE + ['whitelist', '239.1.0.0/16']),
]


@pytest.mark.parametrize("method, args, op, expected_path", COMMON_CASES)
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_igmp_proxy_common_paths(method, args, op, expected_path, version):
    _run(version, method, args, op, expected_path)


def test_every_builder_op_has_a_golden_row():
    ops = sorted(
        name
        for name, _ in inspect.getmembers(IgmpProxyBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    )
    assert ops == sorted(row[0] for row in COMMON_CASES)


def test_mapper_keeps_no_init_override():
    assert "__init__" not in IgmpProxyMapper.__dict__


@pytest.mark.parametrize("version", ["1.4", "1.5", "1.5-rolling-202612010000", "latest"])
def test_capabilities_carry_no_version_info(version):
    capabilities = IgmpProxyBatchBuilder(version=version).get_capabilities()
    assert "version_info" not in capabilities
    assert capabilities["version"] == version
    assert all(feature["supported"] for feature in capabilities["features"].values())


INTERFACE_ROWS = interface_rows(IgmpProxyBatchBuilder, COMMON_CASES)


@pytest.mark.parametrize(
    "version, method, args, index", INTERFACE_ROWS, ids=[f"{row[0]}-{row[1]}-{row[3]}" for row in INTERFACE_ROWS]
)
def test_interface_name_is_checked_on_every_op(version, method, args, index):
    check_interface_argument(IgmpProxyBatchBuilder, version, method, args, index)


def test_every_interface_op_is_in_the_interface_rows():
    assert {row[1] for row in INTERFACE_ROWS} == interface_ops(IgmpProxyBatchBuilder)


def test_ranges_match_the_lab_validators():
    for version in ("1.4", "2026.09.23-0027-rolling"):
        assert IgmpProxyBatchBuilder(version).get_capabilities()["ranges"] == {
            "threshold": {"min": 1, "max": 255},
        }


def test_capabilities_serve_the_mapper_ranges(monkeypatch):
    monkeypatch.setattr(IgmpProxyMapper, "ranges", lambda self: {"x": {"min": 7, "max": 9}})
    for version in ("1.4", "2026.09.23-0027-rolling"):
        assert IgmpProxyBatchBuilder(version).get_capabilities()["ranges"] == {"x": {"min": 7, "max": 9}}
