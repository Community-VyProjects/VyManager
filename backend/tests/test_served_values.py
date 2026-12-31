"""The fixed values the screens offer come from the mapper through ``get_capabilities()``.

The frontend lock is ``frontend/src/lib/validators/served-values.test.ts``: no picker may
write its own list. These are the lists that moved off the screens; the expected values are
the ``allowed:`` lines and validators of the lab ``node.def`` files.
"""

import pytest

from vyos_builders.bgp.bgp_batch_builder import BgpBatchBuilder
from vyos_builders.dns_dynamic.dns_dynamic_batch_builder import DNSDynamicBatchBuilder
from vyos_builders.failover.failover_batch_builder import FailoverBatchBuilder
from vyos_builders.igmp_proxy.igmp_proxy_batch_builder import IgmpProxyBatchBuilder
from vyos_builders.interfaces.tunnel import TunnelInterfaceBuilderMixin
from vyos_builders.interfaces.vxlan import VxlanInterfaceBuilderMixin
from vyos_builders.lldp.lldp_batch_builder import LLDPBatchBuilder
from vyos_builders.load_balancing.load_balancing_batch_builder import LoadBalancingBatchBuilder
from vyos_builders.local_route.local_route_batch_builder import LocalRouteBatchBuilder
from vyos_builders.nat.nat_batch_builder import NATBatchBuilder
from vyos_builders.nat66.nat66_batch_builder import NAT66BatchBuilder
from vyos_builders.ndp_proxy.ndp_proxy_batch_builder import NdpProxyBatchBuilder
from vyos_builders.ntp.ntp_batch_builder import NTPBatchBuilder
from vyos_builders.pppoe_server.pppoe_server_batch_builder import PPPoEServerBatchBuilder
from vyos_builders.rip.rip_batch_builder import RipBatchBuilder
from vyos_builders.ripng.ripng_batch_builder import RipNgBatchBuilder
from vyos_builders.route.route_batch_builder import RouteBatchBuilder
from vyos_builders.route_map.route_map_batch_builder import RouteMapBatchBuilder
from vyos_builders.service_monitoring.service_monitoring_batch_builder import ServiceMonitoringBatchBuilder
from vyos_builders.snmp.snmp_batch_builder import SNMPBatchBuilder
from vyos_builders.ssh.ssh_batch_builder import SSHBatchBuilder
from vyos_builders.static_routes.static_routes_batch_builder import StaticRoutesBatchBuilder
from vyos_builders.system.system_batch_builder import SystemBatchBuilder
from vyos_builders.vrf.vrf_batch_builder import VrfBatchBuilder

VERSIONS = ["1.4.3", "2026.09.23-0027-rolling"]

SERVED = [
    (RipBatchBuilder, ("values", "version"), ["1", "2"]),
    (NdpProxyBatchBuilder, ("values", "prefix_mode"), ["static", "auto", "interface"]),
    (IgmpProxyBatchBuilder, ("values", "role"), ["upstream", "downstream", "disabled"]),
    (RouteBatchBuilder, ("values", "tables"), ["main"]),
    (RouteMapBatchBuilder, ("values", "ip_nexthop_keywords"), ["peer-address", "unchanged"]),
    (LoadBalancingBatchBuilder, ("values", "wan_nexthop_keywords"), ["dhcp"]),
    (TunnelInterfaceBuilderMixin, ("values", "encaplimit_keywords"), ["none"]),
    (TunnelInterfaceBuilderMixin, ("values", "flowlabel_keywords"), ["inherit"]),
    (VxlanInterfaceBuilderMixin, ("values", "flowlabel_keywords"), ["inherit"]),
    (NATBatchBuilder, ("values", "source_translation_keywords"), ["masquerade"]),
    (NAT66BatchBuilder, ("source_translation_keywords",), ["masquerade"]),
    (NATBatchBuilder, ("values", "static_inbound_interface_keywords"), ["any"]),
    (LoadBalancingBatchBuilder, ("values", "wan_inbound_interface_keywords"), ["any"]),
    (SystemBatchBuilder, ("values", "conntrack_inbound_interface_keywords"), ["any"]),
    (PPPoEServerBatchBuilder, ("values", "pado_delay_keywords"), ["disable"]),
    (LLDPBatchBuilder, ("values", "interface_keywords"), ["all"]),
    (RipBatchBuilder, ("values", "passive_interface_keywords"), ["default"]),
    (RipNgBatchBuilder, ("values", "passive_interface_keywords"), ["default"]),
    (BgpBatchBuilder, ("values", "import_vrf_keywords"), ["default"]),
    (RouteMapBatchBuilder, ("values", "source_vrf_keywords"), ["default"]),
    (StaticRoutesBatchBuilder, ("values", "vrf_keywords"), ["default"]),
    (VrfBatchBuilder, ("static", "values", "vrf_keywords"), ["default"]),
    (SSHBatchBuilder, ("values", "vrf_keywords"), ["default"]),
    (SNMPBatchBuilder, ("values", "vrf_keywords"), ["default"]),
    (NTPBatchBuilder, ("values", "vrf_keywords"), ["default"]),
    (DNSDynamicBatchBuilder, ("values", "vrf_keywords"), ["default"]),
    (ServiceMonitoringBatchBuilder, ("values", "vrf_keywords"), ["default"]),
]


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("builder, keys, expected", SERVED, ids=[f"{b.__name__}-{k[-1]}" for b, k, _ in SERVED])
def test_the_lab_values_are_served(version, builder, keys, expected):
    served = builder(version=version).get_capabilities()
    for key in keys:
        served = served[key]
    assert served == expected


# Leaves only 1.5 has: 1.4 serves an empty list.
SERVED_V1_5 = [
    (LocalRouteBatchBuilder, "vrf_keywords", ["default"]),
    (RouteBatchBuilder, "vrf_keywords", ["default"]),
    (FailoverBatchBuilder, "target_vrf_keywords", ["default"]),
    (NTPBatchBuilder, "timestamp_interface_keywords", ["all"]),
]


@pytest.mark.parametrize("builder, key, expected", SERVED_V1_5, ids=[f"{b.__name__}-{k}" for b, k, _ in SERVED_V1_5])
def test_the_values_of_a_1_5_leaf_are_empty_on_1_4(builder, key, expected):
    served = [builder(version=version).get_capabilities()["values"][key] for version in VERSIONS]
    assert served == [[], expected]


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize(
    "builder, op, args, values",
    [
        (RipBatchBuilder, "set_version", (), ["1", "2"]),
        (NdpProxyBatchBuilder, "set_prefix_mode", ("eth0", "2001:db8::/64"), ["static", "auto", "interface"]),
        (IgmpProxyBatchBuilder, "set_interface_role", ("eth0",), ["upstream", "downstream", "disabled"]),
    ],
)
def test_the_builder_takes_the_served_values_and_no_other(version, builder, op, args, values):
    for value in values:
        commands = builder(version=version)
        getattr(commands, op)(*args, value)
        assert commands.get_operations()[-1]["path"][-1] == value
    with pytest.raises(ValueError):
        getattr(builder(version=version), op)(*args, "other")
