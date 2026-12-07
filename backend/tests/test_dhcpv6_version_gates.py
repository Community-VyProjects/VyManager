"""DHCPv6 version-only nodes and option leaves are gated by the mapper.

Each version subclass holds only its own version-only paths; the builder calls
``require_node`` before it reads one (``_versioned_path``), and option ops ask
the mapper's ``option_leaves``. A leaf the device lacks is a ``ValueError``
(a 400 at the router), never an ``AttributeError`` or ``NotImplementedError``
(a 500).
"""

import pytest

from vyos_builders.dhcpv6_server.dhcpv6_server_batch_builder import DHCPv6ServerBatchBuilder
from vyos_mappers.dhcpv6_server.dhcpv6_server import DHCPv6ServerMapper
from vyos_mappers.dhcpv6_server.dhcpv6_server_versions import (
    DHCPv6ServerMapperV1_4,
    DHCPv6ServerMapperV1_5,
    get_dhcpv6_server_mapper,
)

NODES_14 = {"subnet address-range", "prefix-delegation start"}
NODES_15 = {
    "listen-interface",
    "log-level",
    "disable-route-autoinstall",
    "shared-network-name interface",
    "subnet interface",
    "subnet subnet-id",
    "subnet range",
    "prefix-delegation prefix",
    "static-mapping mac",
}


def test_each_version_reports_only_its_nodes():
    assert get_dhcpv6_server_mapper("1.4").versioned_nodes() == frozenset(NODES_14)
    assert get_dhcpv6_server_mapper("1.5").versioned_nodes() == frozenset(NODES_15)
    assert set(DHCPv6ServerMapper._VERSIONED_NODES) == NODES_14 | NODES_15


@pytest.mark.parametrize("version, nodes", [("1.4", NODES_15), ("1.5", NODES_14)])
def test_require_node_rejects_the_other_versions_nodes(version, nodes):
    mapper = get_dhcpv6_server_mapper(version)
    for node in nodes:
        with pytest.raises(ValueError, match=f"^dhcpv6-server {node} is not supported on this device$"):
            mapper.require_node(node)


def test_1_4_has_no_1_5_path_methods():
    mapper = get_dhcpv6_server_mapper("1.4")
    for name in ("get_listen_interface", "get_subnet_interface", "get_subnet_id", "get_subnet_range",
                 "get_static_mapping_mac", "get_log_level", "get_subnet_pd_prefix"):
        assert not hasattr(mapper, name), name


def test_1_5_has_no_1_4_path_methods():
    mapper = get_dhcpv6_server_mapper("1.5")
    for name in ("get_subnet_addr_range_start", "get_subnet_addr_range_prefix", "get_subnet_pd_start"):
        assert not hasattr(mapper, name), name


def test_1_4_builder_gates_with_value_error():
    builder = DHCPv6ServerBatchBuilder(version="1.4")
    for method, args, node in (
        ("set_listen_interface", ("eth0",), "listen-interface"),
        ("delete_disable_route_autoinstall", (), "disable-route-autoinstall"),
        ("set_network_interface", ("LAN", "eth0"), "shared-network-name interface"),
        ("delete_subnet_interface", ("LAN", "2001:db8::/64"), "subnet interface"),
        ("delete_subnet_id", ("LAN", "2001:db8::/64"), "subnet subnet-id"),
        ("delete_log_level", (), "log-level"),
    ):
        with pytest.raises(ValueError, match=f"^dhcpv6-server {node} is not supported on this device$"):
            getattr(builder, method)(*args)
    assert builder.get_operations() == []


def test_1_5_builder_gates_1_4_nodes_with_value_error():
    builder = DHCPv6ServerBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match="^dhcpv6-server subnet address-range is not supported on this device$"):
        builder.set_subnet_addr_range_start_stop("LAN", "2001:db8::/64", "2001:db8::10", "2001:db8::20")
    with pytest.raises(ValueError, match="^dhcpv6-server prefix-delegation start is not supported on this device$"):
        builder.delete_subnet_pd_start("LAN", "2001:db8::/64", "2001:db8:10::")
    assert builder.get_operations() == []


@pytest.mark.parametrize(
    "version, method, args, detail",
    [
        ("1.4", "set_network_capwap_controller", ("LAN", "2001:db8::6"),
         "dhcpv6-server shared-network option capwap-controller is not supported on this device"),
        ("1.4", "set_subnet_info_refresh_time", ("LAN", "2001:db8::/64", "3600"),
         "dhcpv6-server subnet option info-refresh-time is not supported on this device"),
        ("1.4", "delete_static_mapping_time_zone", ("LAN", "2001:db8::/64", "h1"),
         "dhcpv6-server static-mapping option time-zone is not supported on this device"),
        ("1.4", "set_subnet_range_name_server", ("LAN", "2001:db8::/64", "r1", "2001:db8::53"),
         "dhcpv6-server range option name-server is not supported on this device"),
    ],
)
def test_option_leaf_the_device_lacks_is_a_value_error(version, method, args, detail):
    builder = DHCPv6ServerBatchBuilder(version=version)
    with pytest.raises(ValueError, match=f"^{detail}$"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def test_option_containers_follow_the_lab():
    assert DHCPv6ServerMapperV1_4.OPTION_CONTAINERS == {"shared_network": ("common-options",), "subnet": ()}
    assert DHCPv6ServerMapperV1_5.OPTION_CONTAINERS == {
        "shared_network": ("option",),
        "subnet": ("option",),
        "range": ("option",),
        "static_mapping": ("option",),
    }
    assert DHCPv6ServerMapperV1_4.DUID_LEAF == "identifier"
    assert DHCPv6ServerMapperV1_5.DUID_LEAF == "duid"


def test_value_lists_are_tuples_for_the_vrf_prefix_wrapper():
    """PathPrefixMapper prefixes every all-string list a method returns."""
    from vyos_builders.vrf.vrf_protocol import _install_prefix

    builder = DHCPv6ServerBatchBuilder(version="1.5")
    _install_prefix(builder, ["vrf", "name", "blue"])
    caps = builder.get_capabilities()
    assert caps["values"]["log_level"] == ["fatal", "error", "warn", "info", "debug"]
    assert caps["options"]["subnet"][0] == "captive-portal"
    assert "vrf" not in caps["multi_options"]
    builder.set_subnet_name_server("LAN", "2001:db8::/64", "2001:db8::53")
    assert builder.get_operations()[-1]["path"][:5] == ["vrf", "name", "blue", "service", "dhcpv6-server"]


def test_subnet_disable_is_not_a_lab_leaf():
    mapper = get_dhcpv6_server_mapper("1.5")
    assert not hasattr(mapper, "get_subnet_disable")
    assert not hasattr(DHCPv6ServerBatchBuilder, "set_subnet_disable")
    assert not hasattr(DHCPv6ServerBatchBuilder, "delete_subnet_disable")
