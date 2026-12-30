"""Golden paths and version gates for Suricata."""

import inspect
import re
from pathlib import Path

import pytest

from vyos_builders.suricata import SuricataBatchBuilder
from routers.suricata.suricata import SuricataConfig
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.suricata import SuricataMapper, suricata_versions
from vyos_mappers.suricata.suricata import SURICATA_NODE
from vyos_mappers.suricata.suricata_versions import SuricataMapperV1_5


BASE = ["service", "suricata"]


def parse_suricata_config(node):
    """Feed a ``service suricata`` node through the mapper into the router model."""
    mapper = CommandMapperRegistry.get_mapper("suricata", "1.5")
    assert isinstance(mapper, SuricataMapper)
    full_config = {} if node is None else {"service": {"suricata": node}}
    return SuricataConfig(**mapper.parse_config(full_config))


CASES = [
    ("delete_suricata", (), "delete", BASE),
    ("set_interface", ("eth0",), "set", BASE + ["interface", "eth0"]),
    ("delete_interface", ("eth0.10",), "delete", BASE + ["interface", "eth0.10"]),
    ("set_address_group", ("home-net",), "set", BASE + ["address-group", "home-net"]),
    ("delete_address_group", ("home-net",), "delete", BASE + ["address-group", "home-net"]),
    (
        "set_address",
        ("home-net", "10.0.0.0/8"),
        "set",
        BASE + ["address-group", "home-net", "address", "10.0.0.0/8"],
    ),
    (
        "delete_address",
        ("home-net", "!192.0.2.1"),
        "delete",
        BASE + ["address-group", "home-net", "address", "!192.0.2.1"],
    ),
    (
        "set_address_group_ref",
        ("external-net", "!home-net"),
        "set",
        BASE + ["address-group", "external-net", "group", "!home-net"],
    ),
    (
        "delete_address_group_ref",
        ("external-net", "home-net"),
        "delete",
        BASE + ["address-group", "external-net", "group", "home-net"],
    ),
    ("set_port_group", ("http-ports",), "set", BASE + ["port-group", "http-ports"]),
    ("delete_port_group", ("http-ports",), "delete", BASE + ["port-group", "http-ports"]),
    (
        "set_port",
        ("http-ports", "80"),
        "set",
        BASE + ["port-group", "http-ports", "port", "80"],
    ),
    (
        "delete_port",
        ("shellcode-ports", "!80"),
        "delete",
        BASE + ["port-group", "shellcode-ports", "port", "!80"],
    ),
    (
        "set_port",
        ("file-data-ports", "1001-1005"),
        "set",
        BASE + ["port-group", "file-data-ports", "port", "1001-1005"],
    ),
    (
        "set_port_group_ref",
        ("file-data-ports", "http-ports"),
        "set",
        BASE + ["port-group", "file-data-ports", "group", "http-ports"],
    ),
    (
        "delete_port_group_ref",
        ("file-data-ports", "!http-ports"),
        "delete",
        BASE + ["port-group", "file-data-ports", "group", "!http-ports"],
    ),
    ("delete_log", (), "delete", BASE + ["log"]),
    (
        "set_log_eve_filename",
        ("eve.json",),
        "set",
        BASE + ["log", "eve", "filename", "eve.json"],
    ),
    ("delete_log_eve_filename", (), "delete", BASE + ["log", "eve", "filename"]),
    (
        "set_log_eve_filetype",
        ("syslog",),
        "set",
        BASE + ["log", "eve", "filetype", "syslog"],
    ),
    ("delete_log_eve_filetype", (), "delete", BASE + ["log", "eve", "filetype"]),
    ("set_log_eve_type", ("alert",), "set", BASE + ["log", "eve", "type", "alert"]),
    (
        "delete_log_eve_type",
        ("http",),
        "delete",
        BASE + ["log", "eve", "type", "http"],
    ),
]


@pytest.mark.parametrize("method, args, op, expected_path", CASES)
def test_suricata_builder_paths_v1_5(method, args, op, expected_path):
    builder = SuricataBatchBuilder(version="1.5")
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]


@pytest.mark.parametrize("method, args, op, expected_path", CASES)
def test_suricata_builder_rejects_v1_4(method, args, op, expected_path):
    builder = SuricataBatchBuilder(version="1.4")
    with pytest.raises(ValueError, match="not supported"):
        getattr(builder, method)(*args)


def test_suricata_capabilities_follow_the_device():
    v14 = SuricataBatchBuilder(version="1.4").get_capabilities()
    v15 = SuricataBatchBuilder(version="1.5").get_capabilities()
    assert v14["features"]["suricata"]["supported"] is False
    assert v15["features"]["suricata"]["supported"] is True
    assert v15["features"]["eve_log"]["filetypes"] == ["regular", "syslog"]
    assert "alert" in v15["features"]["eve_log"]["types"]
    assert "netflow" in v15["features"]["eve_log"]["types"]


@pytest.mark.parametrize(
    "method, args, detail",
    [
        ("set_interface", ("eth0\n",), "interface must be an interface name"),
        ("set_interface", ("eth0.\u0661\u0660",), "interface must be an interface name"),
        ("set_interface", ("eth\x000",), "interface must be an interface name"),
        ("set_interface", ("eth0\x7f",), "interface must be an interface name"),
        ("set_interface", ("eth0\u00a0eth1",), "interface must be an interface name"),
        ("set_interface", ("eth0\u2028",), "interface must be an interface name"),
        ("set_interface", ("eth0 eth1",), "interface must be an interface name"),
        ("set_interface", ("eth0,eth1",), "interface must be an interface name"),
        ("set_interface", ("eth'0",), "interface must be an interface name"),
        ("set_interface", ("",), "interface must be an interface name"),
        ("delete_interface", ("eth0\n",), "interface must be an interface name"),
        ("set_address_group", ("home-net\n",), "Group names must be"),
        ("set_port_group", ("http-ports\n",), "Group names must be"),
        ("set_log_eve_filename", ("eve.json\n",), "Invalid log file name"),
        ("set_log_eve_filename", ("eve\x7f.json",), "Invalid log file name"),
        ("set_log_eve_filename", ("eve\x85.json",), "Invalid log file name"),
        ("set_log_eve_filename", ("eve\u2028.json",), "Invalid log file name"),
        ("set_log_eve_filename", ("eve\u2029.json",), "Invalid log file name"),
        ("set_log_eve_filename", ("a,b.json",), "Invalid log file name"),
        ("set_address_group", ("Home",), "Group names must be"),
        ("set_address", ("home-net", "192.168.1.1/24"), "address must be an IPv4 or IPv6 address, or a prefix with no host bits set"),
        ("set_address", ("home-net", "not-an-ip"), "address must be an IPv4 or IPv6 address, or a prefix with no host bits set"),
        ("set_address", ("home-net", "10.0.0.1,10.0.0.2"), "address must be an IPv4 or IPv6 address, or a prefix with no host bits set"),
        ("set_address", ("home-net", "!!10.0.0.1"), "address must be an IPv4 or IPv6 address, or a prefix with no host bits set"),
        ("set_port", ("http-ports", "0"), "port must be a number from 1 to 65535"),
        ("set_port", ("http-ports", "00"), "port must be a number from 1 to 65535"),
        ("set_port", ("http-ports", "65536"), "port must be a number from 1 to 65535"),
        ("set_port", ("http-ports", "0065536"), "port must be a number from 1 to 65535"),
        ("set_port", ("http-ports", "99999"), "port must be a number from 1 to 65535"),
        ("set_port", ("http-ports", "00000000080"), "port must be a number from 1 to 65535"),
        ("set_port", ("http-ports", "١٠"), "Invalid port or port range"),
        ("set_port", ("http-ports", "80,443"), "Invalid port or port range"),
        ("set_port", ("http-ports", "+80"), "Invalid port or port range"),
        ("set_port", ("http-ports", "HTTP"), "Invalid port or port range"),
        ("set_port", ("http-ports", "1-100000"), "Invalid port or port range"),
        ("set_port", ("http-ports", "80-"), "Invalid port or port range"),
        ("set_port", ("http-ports", "1-2-3"), "Invalid port or port range"),
        ("set_port", ("http-ports", "000001-2"), "Invalid port or port range"),
        ("set_port", ("http-ports", "1005-1001"), "Port range start must not exceed the end"),
        ("set_address", ("home-net", "fe80::1%eth0"), "address must be an IPv4 or IPv6 address, or a prefix with no host bits set"),
        ("set_address", ("home-net", "2001:db8::1/32"), "address must be an IPv4 or IPv6 address, or a prefix with no host bits set"),
        ("set_log_eve_filetype", ("redis",), "log destination must be one of: regular, syslog"),
        ("set_log_eve_type", ("geoip",), "log type must be one of: "),
        ("set_address_group_ref", ("external-net", "!"), "Invalid group reference"),
    ],
)
def test_suricata_rejects_values_the_device_rejects(method, args, detail):
    builder = SuricataBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match=f"^{re.escape(detail)}"):
        getattr(builder, method)(*args)


@pytest.mark.parametrize(
    "value",
    # Ports, a range, a negation and /etc/services names.
    ["80", "65535", "1-80", "!80", "http", "!http", "http-alt"],
)
def test_suricata_port_accepts_what_the_device_accepts(value):
    builder = SuricataBatchBuilder(version="1.5")
    builder.set_port("http-ports", value)
    builder.delete_port("http-ports", value)
    assert [item["path"][-1] for item in builder.get_operations()] == [value, value]


# Each row: the value, and whether the 1.5 lab validators of `address-group <name> address` take it.
# One value the validators take is refused on purpose and has no row: the bare number `10`.
LAB_ADDRESSES = [
    ("10.0.0.1", True),
    ("0.0.0.0/0", True),
    ("10.0.0.1/32", True),
    ("10.0.0.0/8", True),
    ("!10.0.0.1", True),
    ("!10.0.0.0/8", True),
    ("2001:db8::1", True),
    ("2001:DB8::1", True),
    ("::/0", True),
    ("::1/128", True),
    ("2001:db8::/32", True),
    ("::ffff:0:0/96", True),
    ("!2001:db8::1", True),
    ("!2001:db8::/32", True),
    ("10.0.0.0/33", False),
    ("10.0.0.0/08", False),
    ("10.0.0.0/255.0.0.0", False),
    ("10.0.0.0/0.255.255.255", False),
    ("10.0.0.0/", False),
    ("010.0.0.1", False),
    ("!10.0.0.1/8", False),
    ("! 10.0.0.1", False),
    ("!", False),
    ("2001:db8::/129", False),
    ("2001:db8::/032", False),
    ("::ffff:192.0.2.1", False),
    ("::192.0.2.0/120", False),
    ("!fe80::1%eth0", False),
    ("10.0.0.1-10.0.0.2", False),
]


@pytest.mark.parametrize("value, taken", LAB_ADDRESSES)
@pytest.mark.parametrize("method", ["set_address", "delete_address"])
def test_suricata_address_takes_what_the_device_takes(method, value, taken):
    builder = SuricataBatchBuilder(version="1.5")
    if taken:
        getattr(builder, method)("home-net", value)
        assert [item["path"][-1] for item in builder.get_operations()] == [value]
        return
    with pytest.raises(ValueError, match="^address must be an IPv4 or IPv6 address, or a prefix with no host bits set$"):
        getattr(builder, method)("home-net", value)
    assert builder.get_operations() == []


# The lab port-range validator takes a leading zero and stores the value as typed.
PADDED_PORTS = ["080", "00080", "0000000080", "00000000080", "1-080", "01-80", "!080", "065535"]


@pytest.mark.parametrize("value", PADDED_PORTS)
def test_suricata_set_port_refuses_a_padded_number(value):
    """A port the op writes is a plain decimal, alone or as an end of a range."""
    builder = SuricataBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match="^port must be a number from 1 to 65535$"):
        builder.set_port("http-ports", value)
    assert builder.get_operations() == []


@pytest.mark.parametrize("value", PADDED_PORTS)
def test_suricata_delete_port_names_the_stored_spelling(value):
    """``port`` is a ``multi:`` list: a delete names the value the device holds, padded or not."""
    builder = SuricataBatchBuilder(version="1.5")
    builder.delete_port("http-ports", value)
    assert builder.get_operations() == [{"op": "delete", "path": BASE + ["port-group", "http-ports", "port", value]}]


@pytest.mark.parametrize("value", ["0", "000", "65536", "0065536", "1-65536", "5-01", "\u0661\u0660", "+80", "80,443"])
def test_suricata_delete_port_still_checks_the_port(value):
    builder = SuricataBatchBuilder(version="1.5")
    with pytest.raises(ValueError):
        builder.delete_port("http-ports", value)
    assert builder.get_operations() == []


@pytest.mark.parametrize(
    "name",
    # interface-exists passes any existing interface, outside the node.def regex too.
    ["eth0", "eth0.10.20", "tailscale0", "lo", "pod-web"],
)
def test_suricata_interface_accepts_existing_interfaces(name):
    builder = SuricataBatchBuilder(version="1.5")
    builder.set_interface(name)
    builder.delete_interface(name)
    assert [item["path"] for item in builder.get_operations()] == [
        BASE + ["interface", name],
        BASE + ["interface", name],
    ]


def test_parse_suricata_config_splits_exclusions_and_implicit_log():
    parsed = parse_suricata_config(
        {
            "interface": {"eth1": {}, "eth0": {}},
            "address-group": {
                "external-net": {"group": {"!home-net": {}}},
                "home-net": {"address": {"10.0.0.0/8": {}, "192.168.0.0/16": {}}},
            },
            "port-group": {
                "shellcode-ports": {"port": "!80"},
                "http-ports": {"port": {"80": {}}},
            },
            "log": {"eve": {"filename": "eve.json", "filetype": "regular"}},
        }
    )
    assert parsed.configured is True
    assert parsed.interfaces == ["eth0", "eth1"]
    home = next(group for group in parsed.address_groups if group.name == "home-net")
    assert [member.value for member in home.members] == ["10.0.0.0/8", "192.168.0.0/16"]
    external = next(group for group in parsed.address_groups if group.name == "external-net")
    assert external.groups[0].value == "home-net"
    assert external.groups[0].exclude is True
    shellcode = next(group for group in parsed.port_groups if group.name == "shellcode-ports")
    assert shellcode.members[0].value == "80"
    assert shellcode.members[0].exclude is True
    assert parsed.log.enabled is True
    assert parsed.log.types_set is False
    assert parsed.log.types == []


UNCONFIGURED = {
    "configured": False,
    "interfaces": [],
    "address_groups": [],
    "port_groups": [],
    "log": {
        "enabled": False,
        "filename": None,
        "filetype": None,
        "types": [],
        "types_set": False,
    },
}


@pytest.mark.parametrize(
    "full_config",
    [{}, {"service": {}}, {"service": {"ssh": {}}}, {"service": None}],
)
def test_parse_missing_suricata_returns_the_full_shape(full_config):
    assert SuricataMapperV1_5("1.5").parse_config(full_config) == UNCONFIGURED
    assert parse_suricata_config(None).configured is False


def test_parse_bare_suricata_node_is_configured():
    # Key membership: a bare `service suricata` node is present.
    parsed = parse_suricata_config({})
    assert parsed.configured is True
    assert parsed.interfaces == []
    assert parsed.log.enabled is False


def test_parse_bare_eve_node_is_logging_on():
    bare = parse_suricata_config({"interface": "eth0", "log": {"eve": {}}})
    assert bare.log.enabled is True
    assert bare.log.filename is None
    assert bare.log.filetype is None
    assert bare.log.types_set is False

    typed = parse_suricata_config({"log": {"eve": {"type": {"alert": {}, "dns": {}}}}})
    assert typed.log.enabled is True
    assert typed.log.types_set is True
    assert typed.log.types == ["alert", "dns"]
    assert typed.log.filename is None


def test_registry_mapper_parses_on_both_versions():
    tree = {"service": {"suricata": {"interface": "eth0"}}}
    for version in ("1.4", "1.5"):
        mapper = CommandMapperRegistry.get_mapper("suricata", version)
        assert isinstance(mapper, SuricataMapper)
        assert SuricataConfig(**mapper.parse_config(tree)).interfaces == ["eth0"]
    assert SuricataMapper("1.5").parse_config({}) == UNCONFIGURED


@pytest.mark.parametrize(
    "version, cls",
    [
        ("1.4", SuricataMapper),
        ("1.4.3", SuricataMapper),
        ("1.5", SuricataMapperV1_5),
        ("2026.09.23-0027-rolling", SuricataMapperV1_5),
    ],
)
def test_factory_returns_the_class_for_the_device(version, cls):
    mapper = CommandMapperRegistry.get_mapper("suricata", version)
    assert type(mapper) is cls


def test_shared_class_has_no_suricata_paths():
    shared = SuricataMapper("1.4")
    assert shared.versioned_nodes() == frozenset()
    assert shared.eve_filetype_values() == []
    assert shared.eve_type_values() == []
    for methods in SuricataMapper._VERSIONED_NODES.values():
        for method in methods:
            assert not hasattr(shared, method), method
            assert callable(getattr(SuricataMapperV1_5, method)), method
    assert SuricataMapperV1_5("1.5").versioned_nodes() == frozenset({SURICATA_NODE})


def test_no_empty_1_4_version_file():
    package = Path(suricata_versions.__file__).parent
    assert not (package / "v1_4.py").exists()


def test_capabilities_and_ops_follow_the_mapper_not_the_version(monkeypatch):
    # A 1.5 mapper missing one path method under the node no longer reports it.
    monkeypatch.delattr(SuricataMapperV1_5, "get_log_eve_type_delete")
    builder = SuricataBatchBuilder(version="1.5")
    caps = builder.get_capabilities()
    assert caps["features"]["suricata"]["supported"] is False
    with pytest.raises(ValueError, match="not supported"):
        builder.set_interface("eth0")
    assert builder.get_operations() == []


def test_capabilities_on_1_4_follow_a_mapper_with_the_paths(monkeypatch):
    monkeypatch.setattr(
        "vyos_mappers.suricata.suricata_versions.SuricataMapper", SuricataMapperV1_5
    )
    builder = SuricataBatchBuilder(version="1.4")
    caps = builder.get_capabilities()
    assert caps["features"]["suricata"]["supported"] is True
    assert caps["features"]["eve_log"]["types"] == list(SuricataMapperV1_5("1.5").eve_type_values())
    builder.set_interface("eth0")
    assert builder.get_operations()[0]["path"] == BASE + ["interface", "eth0"]


def test_every_builder_op_has_a_golden_row():
    ops = {
        name
        for name, _ in inspect.getmembers(SuricataBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    assert ops == {case[0] for case in CASES}


def test_capabilities_on_1_4_list_no_eve_values():
    caps = SuricataBatchBuilder(version="1.4").get_capabilities()
    assert caps["features"]["eve_log"]["filetypes"] == []
    assert caps["features"]["eve_log"]["types"] == []
