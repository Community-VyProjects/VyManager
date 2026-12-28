"""Golden (method, args, expected_path) cases for NdpProxyBatchBuilder and SLABatchBuilder.

service ndp-proxy and service sla are the same on VyOS 1.4 (100.64.64.4) and
1.5 (100.64.64.5); every row runs on both.
"""

import inspect

import pytest

from vyos_builders.ndp_proxy.ndp_proxy_batch_builder import NdpProxyBatchBuilder
from vyos_builders.sla.sla_batch_builder import SLABatchBuilder

NDP = ["service", "ndp-proxy"]
IFACE = NDP + ["interface", "eth0"]
PREFIX = IFACE + ["prefix", "2001:db8::/64"]

NDP_CASES = [
    ("delete_ndp_proxy", (), "delete", NDP),
    ("set_route_refresh", ("20000",), "set", NDP + ["route-refresh", "20000"]),
    ("delete_route_refresh", (), "delete", NDP + ["route-refresh"]),
    ("set_interface", ("eth0",), "set", IFACE),
    ("delete_interface", ("eth0",), "delete", IFACE),
    ("set_interface_disable", ("eth0",), "set", IFACE + ["disable"]),
    ("delete_interface_disable", ("eth0",), "delete", IFACE + ["disable"]),
    ("set_interface_enable_router_bit", ("eth0",), "set", IFACE + ["enable-router-bit"]),
    ("delete_interface_enable_router_bit", ("eth0",), "delete", IFACE + ["enable-router-bit"]),
    ("set_interface_timeout", ("eth0", "800"), "set", IFACE + ["timeout", "800"]),
    ("delete_interface_timeout", ("eth0",), "delete", IFACE + ["timeout"]),
    ("set_interface_ttl", ("eth0", "20000"), "set", IFACE + ["ttl", "20000"]),
    ("delete_interface_ttl", ("eth0",), "delete", IFACE + ["ttl"]),
    ("set_prefix", ("eth0", "2001:db8::/64"), "set", PREFIX),
    ("delete_prefix", ("eth0", "2001:db8::/64"), "delete", PREFIX),
    ("set_prefix_disable", ("eth0", "2001:db8::/64"), "set", PREFIX + ["disable"]),
    ("delete_prefix_disable", ("eth0", "2001:db8::/64"), "delete", PREFIX + ["disable"]),
    ("set_prefix_mode", ("eth0", "2001:db8::/64", "auto"), "set", PREFIX + ["mode", "auto"]),
    ("delete_prefix_mode", ("eth0", "2001:db8::/64"), "delete", PREFIX + ["mode"]),
    ("set_prefix_interface", ("eth0", "2001:db8::/64", "eth1"), "set", PREFIX + ["interface", "eth1"]),
    ("delete_prefix_interface", ("eth0", "2001:db8::/64"), "delete", PREFIX + ["interface"]),
]

SLA = ["service", "sla"]

SLA_CASES = [
    ("delete_sla", (), "delete", SLA),
    ("set_owamp_server", (), "set", SLA + ["owamp-server"]),
    ("delete_owamp_server", (), "delete", SLA + ["owamp-server"]),
    ("set_owamp_server_port", ("8610",), "set", SLA + ["owamp-server", "port", "8610"]),
    ("delete_owamp_server_port", (), "delete", SLA + ["owamp-server", "port"]),
    ("set_twamp_server", (), "set", SLA + ["twamp-server"]),
    ("delete_twamp_server", (), "delete", SLA + ["twamp-server"]),
    ("set_twamp_server_port", ("8620",), "set", SLA + ["twamp-server", "port", "8620"]),
    ("delete_twamp_server_port", (), "delete", SLA + ["twamp-server", "port"]),
]

BUILDERS = [(NdpProxyBatchBuilder, NDP_CASES), (SLABatchBuilder, SLA_CASES)]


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


def test_ndp_interface_ops_take_the_interface_first():
    """The batch router binds the group's interface to the first parameter and
    its prefix to a `prefix` parameter; the op value fills at most one more."""
    for name, method in inspect.getmembers(NdpProxyBatchBuilder, inspect.isfunction):
        if not name.startswith(("set_", "delete_")):
            continue
        params = list(inspect.signature(method).parameters)[1:]
        if "interface" in params:
            assert params[0] == "interface", name
            rest = params[1:]
            if rest[:1] == ["prefix"]:
                rest = rest[1:]
            assert len(rest) <= 1, name
        else:
            assert "prefix" not in params, name
            assert len(params) <= 1, name


@pytest.mark.parametrize("builder_cls", [NdpProxyBatchBuilder, SLABatchBuilder])
@pytest.mark.parametrize("version", ["1.4", "1.5", "2026.09.23-0027-rolling"])
def test_capabilities_have_no_version_info(builder_cls, version):
    caps = builder_cls(version=version).get_capabilities()
    assert "version_info" not in caps
    assert all(flag["supported"] is True for flag in caps["features"].values())


def test_capability_ranges_match_the_lab_val_help():
    caps = NdpProxyBatchBuilder(version="1.5").get_capabilities()
    assert caps["ranges"] == {
        "route_refresh": {"min": 10000, "max": 120000},
        "interface_timeout": {"min": 500, "max": 120000},
        "interface_ttl": {"min": 10000, "max": 120000},
    }
    ndp = caps["features"]
    assert ndp["route_refresh"]["default"] == 30000
    assert ndp["interface_timeout"]["default"] == 500
    assert ndp["interface_ttl"]["default"] == 30000
    caps = SLABatchBuilder(version="1.4").get_capabilities()
    assert caps["ranges"] == {"owamp_port": {"min": 1, "max": 65535}, "twamp_port": {"min": 1, "max": 65535}}
    sla = caps["features"]
    assert (sla["owamp_server"]["default"], sla["twamp_server"]["default"]) == (861, 862)
