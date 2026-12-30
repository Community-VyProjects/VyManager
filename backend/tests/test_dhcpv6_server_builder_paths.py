"""Golden (method, args, op, path) rows for DHCPv6ServerBatchBuilder.

Every path was checked against the lab node.def lists of 1.4 and 1.5
(``service dhcpv6-server``). Rows in CASES run on both versions; CASES_14 and
CASES_15 hold the version-only nodes and the option leaves, whose container
differs (1.4 ``common-options`` and direct subnet options, 1.5 ``option`` at
four scopes). A row of one version raises ValueError on the other unless the
other list has the same op.
"""

import inspect
import re
from pathlib import Path

import pytest

from routers.dhcpv6_server.dhcpv6_server import DHCPv6ServerConfig
from tests.value_check_rows import ROUTE_MAP_REFUSAL, check_padded_leaf_is_refused, number_refusal
from vyos_builders.dhcpv6_server.dhcpv6_server_batch_builder import DHCPv6ServerBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.dhcpv6_server import dhcpv6_server_versions
from vyos_mappers.dhcpv6_server.dhcpv6_server import DHCPv6ServerMapper
from vyos_mappers.dhcpv6_server.dhcpv6_server_versions import (
    DHCPv6ServerMapperV1_4,
    DHCPv6ServerMapperV1_5,
)

ROLLING = "2026.09.23-0027-rolling"
BASE = ["service", "dhcpv6-server"]
LAN = BASE + ["shared-network-name", "LAN"]
SUB = LAN + ["subnet", "2001:db8::/64"]
MAP = SUB + ["static-mapping", "host1"]
RNG = SUB + ["range", "r1"]
PD = SUB + ["prefix-delegation", "prefix", "2001:db8:10::"]
PD14 = SUB + ["prefix-delegation", "start", "2001:db8:10::"]
N = ("LAN",)
S = ("LAN", "2001:db8::/64")
M = S + ("host1",)
R = S + ("r1",)

CASES = [
    ("delete_dhcpv6_server", (), "delete", BASE),
    ("set_disable", (), "set", BASE + ["disable"]),
    ("delete_disable", (), "delete", BASE + ["disable"]),
    ("set_preference", ("255",), "set", BASE + ["preference", "255"]),
    ("delete_preference", (), "delete", BASE + ["preference"]),
    ("set_global_name_server", ("2001:db8::1",), "set", BASE + ["global-parameters", "name-server", "2001:db8::1"]),
    ("delete_global_name_server", ("2001:db8::1",), "delete", BASE + ["global-parameters", "name-server", "2001:db8::1"]),
    ("set_shared_network", N, "set", LAN),
    ("delete_shared_network", N, "delete", LAN),
    ("set_network_description", N + ("lan, upstairs",), "set", LAN + ["description", "lan, upstairs"]),
    ("delete_network_description", N, "delete", LAN + ["description"]),
    ("set_network_disable", N, "set", LAN + ["disable"]),
    ("delete_network_disable", N, "delete", LAN + ["disable"]),
    ("set_subnet", S, "set", SUB),
    ("delete_subnet", S, "delete", SUB),
    ("set_subnet_lease_default", S + ("86400",), "set", SUB + ["lease-time", "default", "86400"]),
    ("delete_subnet_lease_default", S, "delete", SUB + ["lease-time", "default"]),
    ("set_subnet_lease_minimum", S + ("3600",), "set", SUB + ["lease-time", "minimum", "3600"]),
    ("delete_subnet_lease_minimum", S, "delete", SUB + ["lease-time", "minimum"]),
    ("set_subnet_lease_maximum", S + ("172800",), "set", SUB + ["lease-time", "maximum", "172800"]),
    ("delete_subnet_lease_maximum", S, "delete", SUB + ["lease-time", "maximum"]),
    ("delete_subnet_prefix_delegation", S, "delete", SUB + ["prefix-delegation"]),
    ("set_static_mapping", M, "set", MAP),
    ("delete_static_mapping", M, "delete", MAP),
    ("set_static_mapping_disable", M, "set", MAP + ["disable"]),
    ("delete_static_mapping_disable", M, "delete", MAP + ["disable"]),
    ("set_static_mapping_ipv6_address", M + ("2001:db8::10",), "set", MAP + ["ipv6-address", "2001:db8::10"]),
    ("delete_static_mapping_ipv6_address", M, "delete", MAP + ["ipv6-address"]),
    ("delete_static_mapping_ipv6_address_value", M + ("2001:db8::10",), "delete", MAP + ["ipv6-address", "2001:db8::10"]),
    ("set_static_mapping_ipv6_prefix", M + ("2001:db8:1::/64",), "set", MAP + ["ipv6-prefix", "2001:db8:1::/64"]),
    ("delete_static_mapping_ipv6_prefix", M, "delete", MAP + ["ipv6-prefix"]),
    ("delete_static_mapping_ipv6_prefix_value", M + ("2001:db8:1::/64",), "delete", MAP + ["ipv6-prefix", "2001:db8:1::/64"]),
]

# Option leaf -> (op suffix, sample value, multi). captive-portal keeps a comma (lab: commits).
OPTIONS = {
    "captive-portal": ("captive_portal", "https://portal.example/a,b", False),
    "capwap-controller": ("capwap_controller", "2001:db8::6", False),
    "domain-search": ("domain_search", "example.com", True),
    "info-refresh-time": ("info_refresh_time", "3600", False),
    "name-server": ("name_server", "2001:db8::53", True),
    "nis-domain": ("nis_domain", "nis.example", False),
    "nisplus-domain": ("nisplus_domain", "nisp.example", False),
    "nis-server": ("nis_server", "2001:db8::1", True),
    "nisplus-server": ("nisplus_server", "2001:db8::2", True),
    "sip-server": ("sip_server", "sip.example.com", True),
    "sntp-server": ("sntp_server", "2001:db8::4", True),
    "time-zone": ("time_zone", "Europe/Berlin", False),
    "vendor-option cisco tftp-server": ("cisco_tftp_server", "2001:db8::5", True),
}
OPTIONS_14_NETWORK = ("domain-search", "info-refresh-time", "name-server")
OPTIONS_14_SUBNET = (
    "domain-search", "name-server", "nis-domain", "nisplus-domain", "nis-server",
    "nisplus-server", "sip-server", "sntp-server", "vendor-option cisco tftp-server",
)


def _option_rows(op_prefix, args, container, leaves):
    rows = []
    for leaf in leaves:
        suffix, sample, multi = OPTIONS[leaf]
        path = container + leaf.split()
        rows.append((f"set_{op_prefix}_{suffix}", args + (sample,), "set", path + [sample]))
        if multi:
            rows.append((f"delete_{op_prefix}_{suffix}", args + (sample,), "delete", path + [sample]))
        else:
            rows.append((f"delete_{op_prefix}_{suffix}", args, "delete", path))
    return rows


OPTION_CASES_14 = (
    _option_rows("network", N, LAN + ["common-options"], OPTIONS_14_NETWORK)
    + _option_rows("subnet", S, SUB, OPTIONS_14_SUBNET)
    + [("delete_subnet_vendor_option", S, "delete", SUB + ["vendor-option"])]
)
OPTION_CASES_15 = (
    _option_rows("network", N, LAN + ["option"], OPTIONS)
    + _option_rows("subnet", S, SUB + ["option"], OPTIONS)
    + [("delete_subnet_vendor_option", S, "delete", SUB + ["option", "vendor-option"])]
    + _option_rows("subnet_range", R, RNG + ["option"], OPTIONS)
    + _option_rows("static_mapping", M, MAP + ["option"], OPTIONS)
)

CASES_14 = [
    ("set_subnet_addr_range_start_stop", S + ("2001:db8::10", "2001:db8::20"), "set",
     SUB + ["address-range", "start", "2001:db8::10", "stop", "2001:db8::20"]),
    ("delete_subnet_addr_range_start", S + ("2001:db8::10",), "delete", SUB + ["address-range", "start", "2001:db8::10"]),
    ("set_subnet_addr_range_prefix", S + ("2001:db8::/80",), "set", SUB + ["address-range", "prefix", "2001:db8::/80"]),
    ("delete_subnet_addr_range_prefix", S + ("2001:db8::/80",), "delete", SUB + ["address-range", "prefix", "2001:db8::/80"]),
    ("set_subnet_addr_range_prefix_temporary", S + ("2001:db8::/80",), "set",
     SUB + ["address-range", "prefix", "2001:db8::/80", "temporary"]),
    ("delete_subnet_addr_range_prefix_temporary", S + ("2001:db8::/80",), "delete",
     SUB + ["address-range", "prefix", "2001:db8::/80", "temporary"]),
    ("set_subnet_pd_start_stop", S + ("2001:db8:10::", "2001:db8:20::"), "set", PD14 + ["stop", "2001:db8:20::"]),
    ("delete_subnet_pd_start", S + ("2001:db8:10::",), "delete", PD14),
    ("set_subnet_pd_start_prefix_length", S + ("2001:db8:10::", "56"), "set", PD14 + ["prefix-length", "56"]),
    ("delete_subnet_pd_start_prefix_length", S + ("2001:db8:10::",), "delete", PD14 + ["prefix-length"]),
    ("set_static_mapping_duid", M + ("0:1:00:1",), "set", MAP + ["identifier", "0:1:00:1"]),
    ("delete_static_mapping_duid", M, "delete", MAP + ["identifier"]),
] + OPTION_CASES_14

CASES_15 = [
    ("set_disable_route_autoinstall", (), "set", BASE + ["disable-route-autoinstall"]),
    ("delete_disable_route_autoinstall", (), "delete", BASE + ["disable-route-autoinstall"]),
    ("set_listen_interface", ("eth0",), "set", BASE + ["listen-interface", "eth0"]),
    ("delete_listen_interface", ("eth0",), "delete", BASE + ["listen-interface", "eth0"]),
    ("set_log_level", ("debug",), "set", BASE + ["log-level", "debug"]),
    ("delete_log_level", (), "delete", BASE + ["log-level"]),
    ("set_network_interface", N + ("eth0",), "set", LAN + ["interface", "eth0"]),
    ("delete_network_interface", N, "delete", LAN + ["interface"]),
    ("set_subnet_interface", S + ("eth0",), "set", SUB + ["interface", "eth0"]),
    ("delete_subnet_interface", S, "delete", SUB + ["interface"]),
    ("set_subnet_id", S + ("4294967294",), "set", SUB + ["subnet-id", "4294967294"]),
    ("delete_subnet_id", S, "delete", SUB + ["subnet-id"]),
    ("set_subnet_range", R, "set", RNG),
    ("delete_subnet_range", R, "delete", RNG),
    ("set_subnet_range_start", R + ("2001:db8::10",), "set", RNG + ["start", "2001:db8::10"]),
    ("delete_subnet_range_start", R, "delete", RNG + ["start"]),
    ("set_subnet_range_stop", R + ("2001:db8::20",), "set", RNG + ["stop", "2001:db8::20"]),
    ("delete_subnet_range_stop", R, "delete", RNG + ["stop"]),
    ("set_subnet_range_prefix", R + ("2001:db8::/80",), "set", RNG + ["prefix", "2001:db8::/80"]),
    ("delete_subnet_range_prefix", R, "delete", RNG + ["prefix"]),
    ("set_subnet_pd_prefix", S + ("2001:db8:10::",), "set", PD),
    ("delete_subnet_pd_prefix", S + ("2001:db8:10::",), "delete", PD),
    ("set_subnet_pd_prefix_delegated_length", S + ("2001:db8:10::", "96"), "set", PD + ["delegated-length", "96"]),
    ("delete_subnet_pd_prefix_delegated_length", S + ("2001:db8:10::",), "delete", PD + ["delegated-length"]),
    ("set_subnet_pd_prefix_length", S + ("2001:db8:10::", "48"), "set", PD + ["prefix-length", "48"]),
    ("delete_subnet_pd_prefix_length", S + ("2001:db8:10::",), "delete", PD + ["prefix-length"]),
    ("set_subnet_pd_prefix_excluded_prefix", S + ("2001:db8:10::", "2001:db8:10:1::"), "set",
     PD + ["excluded-prefix", "2001:db8:10:1::"]),
    ("delete_subnet_pd_prefix_excluded_prefix", S + ("2001:db8:10::",), "delete", PD + ["excluded-prefix"]),
    ("set_subnet_pd_prefix_excluded_prefix_length", S + ("2001:db8:10::", "128"), "set",
     PD + ["excluded-prefix-length", "128"]),
    ("delete_subnet_pd_prefix_excluded_prefix_length", S + ("2001:db8:10::",), "delete",
     PD + ["excluded-prefix-length"]),
    ("set_static_mapping_duid", M + ("00:01:00:01",), "set", MAP + ["duid", "00:01:00:01"]),
    ("delete_static_mapping_duid", M, "delete", MAP + ["duid"]),
    ("set_static_mapping_mac", M + ("00:11:22:33:44:55",), "set", MAP + ["mac", "00:11:22:33:44:55"]),
    ("delete_static_mapping_mac", M, "delete", MAP + ["mac"]),
] + OPTION_CASES_15


def _run(version, method, args):
    builder = DHCPv6ServerBatchBuilder(version=version)
    getattr(builder, method)(*args)
    return [(item["op"], item["path"]) for item in builder.get_operations()]


@pytest.mark.parametrize("method, args, op, expected_path", CASES)
@pytest.mark.parametrize("version", ["1.4", "1.5", ROLLING])
def test_dhcpv6_server_builder_paths(method, args, op, expected_path, version):
    assert _run(version, method, args) == [(op, expected_path)]


@pytest.mark.parametrize("method, args, op, expected_path", CASES_14)
@pytest.mark.parametrize("version", ["1.4", "1.4.3"])
def test_dhcpv6_server_builder_paths_14(method, args, op, expected_path, version):
    assert _run(version, method, args) == [(op, expected_path)]


@pytest.mark.parametrize("method, args, op, expected_path", CASES_15)
@pytest.mark.parametrize("version", ["1.5", ROLLING])
def test_dhcpv6_server_builder_paths_15(method, args, op, expected_path, version):
    assert _run(version, method, args) == [(op, expected_path)]


_OPS_14 = {case[0] for case in CASES_14}
_OPS_15 = {case[0] for case in CASES_15}


@pytest.mark.parametrize("method, args, op, expected_path", [c for c in CASES_15 if c[0] not in _OPS_14])
def test_1_5_only_ops_raise_on_1_4(method, args, op, expected_path):
    builder = DHCPv6ServerBatchBuilder(version="1.4")
    with pytest.raises(ValueError, match=r"^dhcpv6-server .* not supported on this device$"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


@pytest.mark.parametrize("method, args, op, expected_path", [c for c in CASES_14 if c[0] not in _OPS_15])
def test_1_4_only_ops_raise_on_1_5(method, args, op, expected_path):
    builder = DHCPv6ServerBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match=r"^dhcpv6-server .* not supported on this device$"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def test_every_builder_op_has_a_golden_row():
    ops = {
        name
        for name, _ in inspect.getmembers(DHCPv6ServerBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    for cases in (CASES, CASES_14, CASES_15):
        rows = [case[0] for case in cases]
        assert len(rows) == len(set(rows))
    assert not {c[0] for c in CASES} & (_OPS_14 | _OPS_15)
    assert ops == {c[0] for c in CASES} | _OPS_14 | _OPS_15


def test_every_option_leaf_has_ops_at_every_scope_on_1_5():
    """The 13 lab option leaves have a set and a delete at each of the four 1.5 scopes."""
    for prefix in ("network", "subnet", "subnet_range", "static_mapping"):
        for suffix, _sample, _multi in OPTIONS.values():
            assert f"set_{prefix}_{suffix}" in _OPS_15
            assert f"delete_{prefix}_{suffix}" in _OPS_15


def test_1_4_subnet_has_no_info_refresh_time_or_capwap():
    """1.4 lab: `subnet X info-refresh-time` is not valid; no capwap-controller anywhere."""
    builder = DHCPv6ServerBatchBuilder(version="1.4")
    for method, args in (
        ("set_subnet_info_refresh_time", S + ("3600",)),
        ("delete_subnet_info_refresh_time", S),
        ("set_subnet_capwap_controller", S + ("2001:db8::6",)),
        ("set_network_capwap_controller", N + ("2001:db8::6",)),
        ("set_network_nis_domain", N + ("nis.example",)),
    ):
        with pytest.raises(ValueError, match="not supported on this device"):
            getattr(builder, method)(*args)
    assert builder.get_operations() == []


@pytest.mark.parametrize(
    "version, cls",
    [
        ("1.4", DHCPv6ServerMapperV1_4),
        ("1.4.3", DHCPv6ServerMapperV1_4),
        ("1.5", DHCPv6ServerMapperV1_5),
        (ROLLING, DHCPv6ServerMapperV1_5),
    ],
)
def test_factory_returns_the_class_for_the_device(version, cls):
    mapper = CommandMapperRegistry.get_mapper("dhcpv6_server", version)
    assert type(mapper) is cls
    assert isinstance(mapper, DHCPv6ServerMapper)


def test_shared_class_has_no_version_only_paths():
    for methods in DHCPv6ServerMapper._VERSIONED_NODES.values():
        for method in methods:
            assert not hasattr(DHCPv6ServerMapper, method), method
    assert DHCPv6ServerMapperV1_4("1.4").versioned_nodes() | DHCPv6ServerMapperV1_5("1.5").versioned_nodes() == (
        frozenset(DHCPv6ServerMapper._VERSIONED_NODES)
    )
    assert not DHCPv6ServerMapperV1_4("1.4").versioned_nodes() & DHCPv6ServerMapperV1_5("1.5").versioned_nodes()


@pytest.mark.parametrize("cls", [DHCPv6ServerMapperV1_4, DHCPv6ServerMapperV1_5])
def test_every_subclass_path_method_is_in_the_allowlist(cls):
    own = {
        name
        for name, _ in inspect.getmembers(cls, inspect.isfunction)
        if name.startswith("get_") and name not in vars(DHCPv6ServerMapper)
    }
    allowlisted = {
        method
        for node in cls("x").versioned_nodes()
        for method in DHCPv6ServerMapper._VERSIONED_NODES[node]
    }
    assert own == allowlisted


def test_shared_mapper_has_no_version_init_or_merge_proxy():
    for cls in (DHCPv6ServerMapper, DHCPv6ServerMapperV1_4, DHCPv6ServerMapperV1_5):
        assert "__init__" not in vars(cls)
        assert "__getattr__" not in vars(cls)
    package = Path(dhcpv6_server_versions.__file__).parent
    assert sorted(p.name for p in package.glob("*.py")) == ["__init__.py", "v1_4.py", "v1_5.py"]
    assert "MergedMapper" not in (package / "__init__.py").read_text()


def test_capabilities_follow_the_device():
    v14 = DHCPv6ServerBatchBuilder(version="1.4").get_capabilities()
    v15 = DHCPv6ServerBatchBuilder(version="1.5").get_capabilities()
    only_14 = {"address_ranges_classic", "prefix_delegation_v14"}
    only_15 = {
        "listen_interface", "log_level", "disable_route_autoinstall", "shared_network_interface",
        "subnet_interface", "subnet_id", "address_ranges_named", "prefix_delegation_v15",
        "static_mapping_mac", "static_mapping_multi_ipv6",
    }
    for caps in (v14, v15):
        assert set(caps) == {"version", "features", "options", "multi_options", "values", "ranges", "patterns"}
        assert set(caps["features"]) == only_14 | only_15
    for name in only_14:
        assert v14["features"][name]["supported"] is True
        assert v15["features"][name]["supported"] is False
    for name in only_15:
        assert v14["features"][name]["supported"] is False
        assert v15["features"][name]["supported"] is True
    assert v14["options"] == {
        "shared_network": list(OPTIONS_14_NETWORK),
        "subnet": list(OPTIONS_14_SUBNET),
        "range": [],
        "static_mapping": [],
    }
    assert {scope: set(leaves) for scope, leaves in v15["options"].items()} == {
        scope: set(OPTIONS) for scope in ("shared_network", "subnet", "range", "static_mapping")
    }
    multi = {leaf for leaf, (_s, _v, is_multi) in OPTIONS.items() if is_multi}
    assert set(v14["multi_options"]) == set(v15["multi_options"]) == multi
    assert v14["values"] == {"log_level": []}
    assert v15["values"] == {"log_level": ["fatal", "error", "warn", "info", "debug"]}


def test_capability_ranges_match_the_lab():
    shared = {"preference": (0, 255), "lease_time": (1, 4294967295), "info_refresh_time": (1, 4294967295)}

    def flat(version):
        caps = DHCPv6ServerBatchBuilder(version=version).get_capabilities()
        return {k: (v["min"], v["max"]) for k, v in caps["ranges"].items()}

    assert flat("1.4") == {**shared, "pd_start_prefix_length": (32, 64)}
    assert flat("1.5") == {
        **shared,
        "subnet_id": (1, 4294967294),
        "pd_delegated_length": (32, 96),
        "pd_prefix_length": (32, 64),
        "pd_excluded_prefix_length": (33, 128),
    }


def test_capabilities_and_ops_follow_the_mapper_not_the_version(monkeypatch):
    # A 1.5 mapper missing one path method under a node no longer reports it.
    monkeypatch.delattr(DHCPv6ServerMapperV1_5, "get_subnet_range_stop_delete")
    builder = DHCPv6ServerBatchBuilder(version="1.5")
    caps = builder.get_capabilities()
    assert caps["features"]["address_ranges_named"]["supported"] is False
    assert caps["features"]["subnet_id"]["supported"] is True
    with pytest.raises(ValueError, match="^dhcpv6-server subnet range is not supported on this device$"):
        builder.set_subnet_range(*R)
    assert builder.get_operations() == []


def test_capabilities_on_1_4_follow_a_mapper_with_the_paths(monkeypatch):
    monkeypatch.setattr(
        "vyos_mappers.dhcpv6_server.dhcpv6_server_versions.DHCPv6ServerMapperV1_4",
        DHCPv6ServerMapperV1_5,
    )
    builder = DHCPv6ServerBatchBuilder(version="1.4")
    caps = builder.get_capabilities()
    assert caps["features"]["subnet_id"]["supported"] is True
    assert caps["features"]["static_mapping_multi_ipv6"]["supported"] is True
    assert caps["values"]["log_level"] == ["fatal", "error", "warn", "info", "debug"]
    builder.set_log_level("info")
    builder.set_subnet_range_name_server(*R, "2001:db8::53")
    assert [op["path"] for op in builder.get_operations()] == [
        BASE + ["log-level", "info"],
        RNG + ["option", "name-server", "2001:db8::53"],
    ]


@pytest.mark.parametrize(
    "version, method, args, detail",
    [
        ("1.4", "set_preference", ("256",), "Preference must be a number from 0 to 255"),
        ("1.4", "set_preference", ("\uff15",), "Preference must be a number from 0 to 255"),
        ("1.4", "set_preference", ("-1",), "Preference must be a number from 0 to 255"),
        ("1.4", "set_subnet_lease_default", S + ("0",), "Lease time must be a number from 1 to 4294967295"),
        ("1.5", "set_subnet_lease_maximum", S + ("4294967296",), "Lease time must be a number from 1 to 4294967295"),
        ("1.4", "set_subnet_lease_minimum", S + ("1.5",), "Lease time must be a number from 1 to 4294967295"),
        ("1.4", "set_network_info_refresh_time", N + ("0",), "Info refresh time must be a number from 1 to 4294967295"),
        ("1.5", "set_static_mapping_info_refresh_time", M + ("x",), "Info refresh time must be a number from 1 to 4294967295"),
        ("1.5", "set_subnet_id", S + ("0",), "Subnet ID must be a number from 1 to 4294967294"),
        ("1.5", "set_subnet_id", S + ("4294967295",), "Subnet ID must be a number from 1 to 4294967294"),
        ("1.5", "set_subnet_pd_prefix_delegated_length", S + ("2001:db8:10::", "31"), "Delegated length must be a number from 32 to 96"),
        ("1.5", "set_subnet_pd_prefix_delegated_length", S + ("2001:db8:10::", "97"), "Delegated length must be a number from 32 to 96"),
        ("1.5", "set_subnet_pd_prefix_length", S + ("2001:db8:10::", "65"), "Prefix length must be a number from 32 to 64"),
        ("1.5", "set_subnet_pd_prefix_excluded_prefix_length", S + ("2001:db8:10::", "32"),
         "Excluded prefix length must be a number from 33 to 128"),
        ("1.4", "set_subnet_pd_start_prefix_length", S + ("2001:db8:10::", "31"), "Prefix length must be a number from 32 to 64"),
        ("1.5", "set_log_level", ("trace",), "Log level must be one of: fatal, error, warn, info, debug"),
        ("1.4", "set_static_mapping_duid", M + ("000:1",), "Invalid DUID"),
        ("1.5", "set_static_mapping_duid", M + ("0:1",), "Invalid DUID"),
        ("1.4", "set_network_description", N + ("x" * 256,), "description must be one line of at most 255 bytes"),
        ("1.5", "set_network_description", N + ("中" * 86,), "description must be one line of at most 255 bytes"),
        ("1.5", "set_network_description", N + ("a\nb",), "description must be one line of at most 255 bytes"),
        ("1.4", "set_network_description", N + ("a\rb",), "description must be one line of at most 255 bytes"),
        ("1.5", "set_network_description", N + ("Bob's",), "description must not contain a quote character"),
        ("1.4", "set_network_description", N + ('say "x"',), "description must not contain a quote character"),
        *[
            (version, method, S + (bad,) + rest, "Invalid static mapping name")
            for version, bad in (("1.4", "h 1"), ("1.4", "a,b"), ("1.5", "h 1"), ("1.5", "a,b"), ("1.5", "-h"))
            for method, rest in (
                ("set_static_mapping", ()),
                ("delete_static_mapping_duid", ()),
                ("set_static_mapping_ipv6_address", ("2001:db8::10",)),
                ("delete_static_mapping_time_zone", ()),
            )
        ],
        *[
            (version, method, ("LAN", bad) + rest, "Subnet must be an IPv6 prefix with no host bits set")
            for version in ("1.4", "1.5")
            for bad in ("2001:db8::", "x", "a,b", "2001:db8::/129", "fe80::%eth0/64", "::ffff:1.2.3.0/120", "2001:db8::/64\n", "2001:db8::1/64", "2001:db8::/064", "2001:db8::/")
            for method, rest in (
                ("set_subnet", ()),
                ("set_subnet_lease_default", ("60",)),
                ("set_subnet_name_server", ("2001:db8::53",)),
                ("set_static_mapping", ("host1",)),
            )
        ],
    ],
)
def test_builder_rejects_values_the_device_rejects(version, method, args, detail):
    builder = DHCPv6ServerBatchBuilder(version=version)
    with pytest.raises(ValueError, match=f"^{re.escape(detail)}$"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


@pytest.mark.parametrize(
    "version, method, args, label",
    [
        ("1.4", "set_shared_network", (".lan",), "shared network name"),
        ("1.4", "set_shared_network", ("lan\n",), "shared network name"),
        ("1.5", "set_subnet", ("bad name", "2001:db8::/64"), "shared network name"),
        ("1.5", "set_subnet_range", S + ("r 1",), "range name"),
        ("1.5", "set_subnet_range_name_server", S + ("r,1", "2001:db8::53"), "range name"),
        ("1.4", "set_subnet_nis_domain", S + ("nis domain",), "NIS domain"),
        ("1.5", "set_network_nisplus_domain", N + (".x",), "NIS+ domain"),
    ],
)
def test_builder_refuses_a_name_the_route_map_regex_refuses(version, method, args, label):
    builder = DHCPv6ServerBatchBuilder(version=version)
    with pytest.raises(ValueError, match=f"^{re.escape(label)}{ROUTE_MAP_REFUSAL}"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


@pytest.mark.parametrize(
    "version, method, args",
    [
        ("1.4", "set_preference", ("0",)),
        ("1.4", "set_subnet_lease_default", S + ("4294967295",)),
        ("1.5", "set_subnet_id", S + ("1",)),
        ("1.5", "set_subnet_pd_prefix_delegated_length", S + ("2001:db8:10::", "32")),
        ("1.5", "set_subnet_pd_prefix_excluded_prefix_length", S + ("2001:db8:10::", "33")),
        ("1.4", "set_subnet_pd_start_prefix_length", S + ("2001:db8:10::", "64")),
        ("1.4", "set_static_mapping_duid", M + ("0:1:ab",)),
        ("1.5", "set_static_mapping_duid", M + ("00:01:ab",)),
        ("1.4", "set_network_description", N + ("x" * 255,)),
        ("1.5", "set_network_description", N + ("中" * 85,)),
        ("1.5", "set_shared_network", ("_a-b.c+d",)),
        ("1.4", "set_static_mapping", S + ("-h_1.x",)),
        ("1.5", "set_static_mapping", S + ("h-1.x",)),
        ("1.5", "set_subnet", ("LAN", "2001:DB8::/64")),
        ("1.4", "set_subnet", ("LAN", "::/0")),
    ],
)
def test_builder_accepts_lab_bounds(version, method, args):
    builder = DHCPv6ServerBatchBuilder(version=version)
    getattr(builder, method)(*args)
    assert len(builder.get_operations()) == 1


def _sample_args(method, **override):
    """Valid arguments for every parameter of ``method`` (names and values both labs take)."""
    sample = {"name": "LAN", "subnet": "2001:db8::/64", "mapping": "host1", "range_id": "r1", "duid": "01"}
    return [override.get(p, sample.get(p, "01")) for p in inspect.signature(method).parameters]


def _ops_taking(param):
    builder = DHCPv6ServerBatchBuilder(version="1.5")
    return sorted(
        name
        for name, method in inspect.getmembers(builder, inspect.ismethod)
        if re.match(r"^(set|delete|create)_", name) and param in inspect.signature(method).parameters
    )


@pytest.mark.parametrize("version", ["1.4", ROLLING])
@pytest.mark.parametrize("bad", ["2001:db8::", "x", "a,b"])
def test_every_op_taking_a_subnet_checks_it(version, bad):
    ops = _ops_taking("subnet")
    assert len(ops) > 100
    for op in ops:
        builder = DHCPv6ServerBatchBuilder(version=version)
        method = getattr(builder, op)
        with pytest.raises(ValueError, match="^Subnet must be an IPv6 prefix with no host bits set$"):
            method(*_sample_args(method, subnet=bad))
        assert builder.get_operations() == [], op


@pytest.mark.parametrize("version, bad", [
    ("1.4", "h 1"), ("1.4", "a,b"), (ROLLING, "h 1"), (ROLLING, "a,b"), (ROLLING, "-h"),
])
def test_every_op_taking_a_mapping_checks_it(version, bad):
    ops = _ops_taking("mapping")
    assert len(ops) > 30
    for op in ops:
        builder = DHCPv6ServerBatchBuilder(version=version)
        method = getattr(builder, op)
        with pytest.raises(ValueError, match="^Invalid static mapping name$"):
            method(*_sample_args(method, mapping=bad))
        assert builder.get_operations() == [], op


@pytest.mark.parametrize("version, pattern", [
    ("1.4", r"[-_a-zA-Z0-9.]+"),
    ("1.5", r"[A-Za-z0-9][-.A-Za-z0-9]*"),
    (ROLLING, r"[A-Za-z0-9][-.A-Za-z0-9]*"),
])
def test_capabilities_serve_the_static_mapping_name_pattern(version, pattern):
    caps = DHCPv6ServerBatchBuilder(version=version).get_capabilities()
    assert caps["patterns"] == {"static_mapping_name": pattern}


def test_static_mapping_ipv6_lists_follow_the_mapper():
    assert DHCPv6ServerMapperV1_4("1.4").static_mapping_multi_ipv6() is False
    assert DHCPv6ServerMapperV1_5("1.5").static_mapping_multi_ipv6() is True


def test_parse_reaches_the_router_model():
    mapper = CommandMapperRegistry.get_mapper("dhcpv6_server", "1.5")
    assert isinstance(mapper, DHCPv6ServerMapper)
    tree = {"service": {"dhcpv6-server": {"log-level": "debug", "preference": "10"}}}
    parsed = DHCPv6ServerConfig(**mapper.parse_config(tree))
    assert parsed.configured is True
    assert parsed.log_level == "debug"
    assert parsed.preference == 10


@pytest.mark.parametrize("method, args, plain, refusal", [
    ("set_preference", ("010",), "10", number_refusal("Preference", 0, 255)),
    ("set_subnet_lease_default", ("LAN", "2001:db8::/64", "03600"), "3600", number_refusal("Lease time", 1, 4294967295)),
])
def test_a_padded_leaf_is_refused(method, args, plain, refusal):
    check_padded_leaf_is_refused(lambda: DHCPv6ServerBatchBuilder(version="1.5"), method, args, plain, refusal)


@pytest.mark.parametrize("version, container", [("1.4", []), ("1.5", ["option"])])
def test_vendor_option_delete_stays_below_a_network_of_that_name(version, container):
    builder = DHCPv6ServerBatchBuilder(version=version)
    builder.delete_subnet_vendor_option("vendor-option", "2001:db8::/64")
    network = BASE + ["shared-network-name", "vendor-option"]
    assert builder.get_operations() == [
        {"op": "delete", "path": network + ["subnet", "2001:db8::/64", *container, "vendor-option"]}
    ]
