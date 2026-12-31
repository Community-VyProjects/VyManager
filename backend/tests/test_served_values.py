"""The fixed values the screens offer come from the mapper through ``get_capabilities()``.

The frontend lock is ``frontend/src/lib/validators/served-values.test.ts``: no picker may
write its own list. These are the lists that moved off the screens; the expected values are
the ``allowed:`` lines and validators of the lab ``node.def`` files.
"""

import pytest

from vyos_builders.igmp_proxy.igmp_proxy_batch_builder import IgmpProxyBatchBuilder
from vyos_builders.interfaces.tunnel import TunnelInterfaceBuilderMixin
from vyos_builders.interfaces.vxlan import VxlanInterfaceBuilderMixin
from vyos_builders.load_balancing.load_balancing_batch_builder import LoadBalancingBatchBuilder
from vyos_builders.nat.nat_batch_builder import NATBatchBuilder
from vyos_builders.nat66.nat66_batch_builder import NAT66BatchBuilder
from vyos_builders.ndp_proxy.ndp_proxy_batch_builder import NdpProxyBatchBuilder
from vyos_builders.rip.rip_batch_builder import RipBatchBuilder
from vyos_builders.route.route_batch_builder import RouteBatchBuilder
from vyos_builders.route_map.route_map_batch_builder import RouteMapBatchBuilder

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
]


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("builder, keys, expected", SERVED, ids=[f"{b.__name__}-{k[-1]}" for b, k, _ in SERVED])
def test_the_lab_values_are_served(version, builder, keys, expected):
    served = builder(version=version).get_capabilities()
    for key in keys:
        served = served[key]
    assert served == expected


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
