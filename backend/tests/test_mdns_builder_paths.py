"""Golden paths and value checks for the mDNS repeater builder.

``service mdns`` is the same on both labs (1.4.3 and 2026.09 rolling); every
sample was committed on both.
"""

import inspect

import pytest

from tests.interface_name_ops import check_interface_argument, interface_ops, interface_rows
from vyos_builders.mdns import MdnsBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.mdns import MdnsMapper

BASE = ["service", "mdns"]
REPEATER = BASE + ["repeater"]
ROLLING = "2026.09.23-0027-rolling"
VERSIONS = ["1.4", "1.5", ROLLING]

CASES = [
    ("delete_mdns", (), "delete", BASE),
    ("set_disable", (), "set", REPEATER + ["disable"]),
    ("delete_disable", (), "delete", REPEATER + ["disable"]),
    ("set_vrrp_disable", (), "set", REPEATER + ["vrrp-disable"]),
    ("delete_vrrp_disable", (), "delete", REPEATER + ["vrrp-disable"]),
    ("set_interface", ("dum91",), "set", REPEATER + ["interface", "dum91"]),
    ("delete_interface", ("dum92",), "delete", REPEATER + ["interface", "dum92"]),
    ("delete_interfaces", (), "delete", REPEATER + ["interface"]),
    ("set_allow_service", ("_airplay._tcp",), "set", REPEATER + ["allow-service", "_airplay._tcp"]),
    ("delete_allow_service", ("_ipp._tcp",), "delete", REPEATER + ["allow-service", "_ipp._tcp"]),
    ("delete_allow_services", (), "delete", REPEATER + ["allow-service"]),
    ("set_browse_domain", ("example.com",), "set", REPEATER + ["browse-domain", "example.com"]),
    ("delete_browse_domain", ("lab.example.net",), "delete", REPEATER + ["browse-domain", "lab.example.net"]),
    ("delete_browse_domains", (), "delete", REPEATER + ["browse-domain"]),
    ("set_cache_entries", ("0",), "set", REPEATER + ["cache-entries", "0"]),
    ("delete_cache_entries", (), "delete", REPEATER + ["cache-entries"]),
    ("set_ip_version", ("ipv4",), "set", REPEATER + ["ip-version", "ipv4"]),
    ("delete_ip_version", (), "delete", REPEATER + ["ip-version"]),
]


def _ops(builder):
    return [(item["op"], item["path"]) for item in builder.get_operations()]


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("method, args, op, expected_path", CASES)
def test_mdns_paths(version, method, args, op, expected_path):
    builder = MdnsBatchBuilder(version=version)
    getattr(builder, method)(*args)
    assert _ops(builder) == [(op, expected_path)]


def test_every_builder_op_has_a_golden_row():
    ops = {
        name
        for name, _ in inspect.getmembers(MdnsBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    assert ops == {method for method, *_ in CASES}


def test_every_op_takes_at_most_one_value():
    """The comma dispatch splits on the parameter count; a one-argument op keeps a comma in its value."""
    for method, *_ in CASES:
        assert len(inspect.signature(getattr(MdnsBatchBuilder, method)).parameters) <= 2, method


@pytest.mark.parametrize("version", VERSIONS)
def test_registry_returns_the_shared_class(version):
    assert type(CommandMapperRegistry.get_mapper("mdns", version)) is MdnsMapper


@pytest.mark.parametrize("version", VERSIONS)
def test_capabilities_come_from_the_mapper(version, monkeypatch):
    monkeypatch.setattr(MdnsMapper, "ip_versions", lambda self: ["T-version"])
    monkeypatch.setattr(MdnsMapper, "ranges", lambda self: {"cache_entries": {"min": 7, "max": 9}})
    monkeypatch.setattr(MdnsMapper, "defaults", lambda self: {"cache_entries": "T-default"})
    assert MdnsBatchBuilder(version=version).get_capabilities() == {
        "values": {"ip_versions": ["T-version"]},
        "ranges": {"cache_entries": {"min": 7, "max": 9}},
        "defaults": {"cache_entries": "T-default"},
    }


@pytest.mark.parametrize("version", VERSIONS)
def test_capabilities_hold_the_lab_values(version):
    assert MdnsBatchBuilder(version=version).get_capabilities() == {
        "values": {"ip_versions": ["ipv4", "ipv6", "both"]},
        "ranges": {"cache_entries": {"min": 0, "max": 65535}},
        "defaults": {"cache_entries": "4096", "ip_version": "both"},
    }


# ---------------------------------------------------------------------------
# Value checks: a value the labs refuse raises before an op is queued
# ---------------------------------------------------------------------------


def test_the_interface_ops_are_the_ones_checked():
    assert interface_ops(MdnsBatchBuilder) == {"set_interface", "delete_interface"}


@pytest.mark.parametrize("version, method, args, index", interface_rows(MdnsBatchBuilder, CASES))
def test_interface_name_is_checked(version, method, args, index):
    check_interface_argument(MdnsBatchBuilder, version, method, args, index)


def _refused(method, value, text):
    for version in VERSIONS:
        builder = MdnsBatchBuilder(version=version)
        with pytest.raises(ValueError, match=text):
            getattr(builder, method)(value)
        assert builder.get_operations() == []


def _taken(method, value):
    for version in VERSIONS:
        builder = MdnsBatchBuilder(version=version)
        getattr(builder, method)(value)
        assert builder.get_operations()[0]["path"][-1] == value


@pytest.mark.parametrize("method", ["set_allow_service", "delete_allow_service"])
@pytest.mark.parametrize("value", ["", "bad/name", "two words", "_ipp._tcp\n", "_ipp,_tcp", "caf\u00e9"])
def test_allow_service_refuses_what_the_lab_regex_refuses(method, value):
    _refused(method, value, "^allow-service must contain only letters, digits, hyphens, underscores and dots$")


@pytest.mark.parametrize("value", ["_airplay._tcp", "A-1_b.c", "9"])
def test_allow_service_takes_the_lab_regex(value):
    _taken("set_allow_service", value)


@pytest.mark.parametrize("method", ["set_browse_domain", "delete_browse_domain"])
@pytest.mark.parametrize("value", ["", "-bad", ".example", "under_score.example", "a b", "example.com\n"])
def test_browse_domain_refuses_what_the_lab_validator_refuses(method, value):
    _refused(method, value, "^browse-domain must be a domain name")


@pytest.mark.parametrize("value", ["local", "example.com", "9.example"])
def test_browse_domain_takes_a_domain(value):
    _taken("set_browse_domain", value)


# ``010``: the lab takes it, but a written number has no leading zero.
@pytest.mark.parametrize("value", ["", "-1", "65536", "1.5", "1e3", " 1", "\u0663", "010", "00"])
def test_cache_entries_refuses_a_value_outside_the_lab_range(value):
    _refused("set_cache_entries", value, "^cache-entries must be a number from 0 to 65535$")


@pytest.mark.parametrize("value", ["0", "1", "4096", "65535"])
def test_cache_entries_takes_the_lab_range(value):
    _taken("set_cache_entries", value)


@pytest.mark.parametrize("value", ["", "ipv5", "IPv4", "ipv4 ", "4"])
def test_ip_version_refuses_a_value_the_labs_lack(value):
    _refused("set_ip_version", value, "^ip-version must be one of: ipv4, ipv6, both$")


@pytest.mark.parametrize("value", ["ipv4", "ipv6", "both"])
def test_ip_version_takes_the_lab_values(value):
    _taken("set_ip_version", value)
