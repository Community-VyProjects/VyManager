"""Golden (method, args, op, expected_path) cases for PppoeInterfaceBuilderMixin.

The COMMON_CASES rows were committed on 1.4.3 (100.64.64.4) and 1.5 rolling
(100.64.64.5), the V15_ONLY_CASES rows on 1.5 only (1.4 has no such leaves),
with these sample values (dummies dum91-dum93 and VRF T-red as prerequisites),
except the required-leaf deletes VyOS refuses alone: ``delete_source_interface``
and the single ``authentication`` leaf deletes. Edit the tables directly if the
mapper changes.
"""

import inspect

import pytest

from vyos_builders.interfaces.pppoe import PppoeInterfaceBuilderMixin


def _run(version, method, args, op, expected_path):
    builder = PppoeInterfaceBuilderMixin(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]


COMMON_CASES = [
    ('delete_access_concentrator', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'access-concentrator']),
    ('delete_authentication', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'authentication']),
    ('delete_authentication_password', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'authentication', 'password']),
    ('delete_authentication_username', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'authentication', 'username']),
    ('delete_connect_on_demand', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'connect-on-demand']),
    ('delete_default_route_distance', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'default-route-distance']),
    ('delete_dhcpv6_duid', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'duid']),
    ('delete_dhcpv6_no_release', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'no-release']),
    ('delete_dhcpv6_options', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options']),
    ('delete_dhcpv6_parameters_only', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'parameters-only']),
    ('delete_dhcpv6_pd', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'pd']),
    ('delete_dhcpv6_pd_instance', ('pppoe0', '0'), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'pd', '0']),
    ('delete_dhcpv6_pd_interface', ('pppoe0', '0', 'dum92'), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum92']),
    ('delete_dhcpv6_pd_interface_address', ('pppoe0', '0', 'dum92'), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum92', 'address']),
    ('delete_dhcpv6_pd_interface_sla_id', ('pppoe0', '0', 'dum92'), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum92', 'sla-id']),
    ('delete_dhcpv6_pd_length', ('pppoe0', '0'), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'pd', '0', 'length']),
    ('delete_dhcpv6_rapid_commit', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'rapid-commit']),
    ('delete_dhcpv6_temporary', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'temporary']),
    ('delete_holdoff', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'holdoff']),
    ('delete_host_uniq', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'host-uniq']),
    ('delete_idle_timeout', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'idle-timeout']),
    ('delete_interface', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0']),
    ('delete_interface_description', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'description']),
    ('delete_interface_disable', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'disable']),
    ('delete_ip_adjust_mss', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'ip', 'adjust-mss']),
    ('delete_ip_disable_forwarding', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'ip', 'disable-forwarding']),
    ('delete_ip_settings', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'ip']),
    ('delete_ip_source_validation', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'ip', 'source-validation']),
    ('delete_ipv6_address', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'ipv6', 'address']),
    ('delete_ipv6_address_autoconf', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'ipv6', 'address', 'autoconf']),
    ('delete_ipv6_adjust_mss', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'ipv6', 'adjust-mss']),
    ('delete_ipv6_disable_forwarding', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'ipv6', 'disable-forwarding']),
    ('delete_ipv6_settings', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'ipv6']),
    ('delete_local_address', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'local-address']),
    ('delete_mirror', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'mirror']),
    ('delete_mirror_egress', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'mirror', 'egress']),
    ('delete_mirror_ingress', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'mirror', 'ingress']),
    ('delete_mru', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'mru']),
    ('delete_mtu', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'mtu']),
    ('delete_no_default_route', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'no-default-route']),
    ('delete_no_peer_dns', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'no-peer-dns']),
    ('delete_redirect', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'redirect']),
    ('delete_remote_address', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'remote-address']),
    ('delete_service_name', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'service-name']),
    ('delete_source_interface', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'source-interface']),
    ('delete_vrf', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'vrf']),
    ('set_access_concentrator', ('pppoe0', 'ac-1_x'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'access-concentrator', 'ac-1_x']),
    ('set_authentication_password', ('pppoe0', 'secret'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'authentication', 'password', 'secret']),
    ('set_authentication_username', ('pppoe0', 'user1'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'authentication', 'username', 'user1']),
    ('set_connect_on_demand', ('pppoe0',), 'set', ['interfaces', 'pppoe', 'pppoe0', 'connect-on-demand']),
    ('set_default_route_distance', ('pppoe0', '10'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'default-route-distance', '10']),
    ('set_dhcpv6_duid', ('pppoe0', '00:01:00:01:27:71:db:f0:00:50:56:bf:c5:6d'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'duid', '00:01:00:01:27:71:db:f0:00:50:56:bf:c5:6d']),
    ('set_dhcpv6_no_release', ('pppoe0',), 'set', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'no-release']),
    ('set_dhcpv6_parameters_only', ('pppoe0',), 'set', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'parameters-only']),
    ('set_dhcpv6_pd_instance', ('pppoe0', '0'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'pd', '0']),
    ('set_dhcpv6_pd_interface', ('pppoe0', '0', 'dum92'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum92']),
    ('set_dhcpv6_pd_interface_address', ('pppoe0', '0', 'dum92', '1'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum92', 'address', '1']),
    ('set_dhcpv6_pd_interface_sla_id', ('pppoe0', '0', 'dum92', '1'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'pd', '0', 'interface', 'dum92', 'sla-id', '1']),
    ('set_dhcpv6_pd_length', ('pppoe0', '0', '56'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'pd', '0', 'length', '56']),
    ('set_dhcpv6_rapid_commit', ('pppoe0',), 'set', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'rapid-commit']),
    ('set_dhcpv6_temporary', ('pppoe0',), 'set', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'temporary']),
    ('set_holdoff', ('pppoe0', '30'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'holdoff', '30']),
    ('set_host_uniq', ('pppoe0', 'cafe'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'host-uniq', 'cafe']),
    ('set_idle_timeout', ('pppoe0', '300'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'idle-timeout', '300']),
    ('set_interface_description', ('pppoe0', 'uplink'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'description', 'uplink']),
    ('set_interface_disable', ('pppoe0',), 'set', ['interfaces', 'pppoe', 'pppoe0', 'disable']),
    ('set_ip_adjust_mss', ('pppoe0', '1400'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'ip', 'adjust-mss', '1400']),
    ('set_ip_disable_forwarding', ('pppoe0',), 'set', ['interfaces', 'pppoe', 'pppoe0', 'ip', 'disable-forwarding']),
    ('set_ip_source_validation', ('pppoe0', 'strict'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'ip', 'source-validation', 'strict']),
    ('set_ipv6_address_autoconf', ('pppoe0',), 'set', ['interfaces', 'pppoe', 'pppoe0', 'ipv6', 'address', 'autoconf']),
    ('set_ipv6_adjust_mss', ('pppoe0', '1400'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'ipv6', 'adjust-mss', '1400']),
    ('set_ipv6_disable_forwarding', ('pppoe0',), 'set', ['interfaces', 'pppoe', 'pppoe0', 'ipv6', 'disable-forwarding']),
    ('set_local_address', ('pppoe0', '192.0.2.1'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'local-address', '192.0.2.1']),
    ('set_mirror_egress', ('pppoe0', 'dum93'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'mirror', 'egress', 'dum93']),
    ('set_mirror_ingress', ('pppoe0', 'dum92'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'mirror', 'ingress', 'dum92']),
    ('set_mru', ('pppoe0', '1492'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'mru', '1492']),
    ('set_mtu', ('pppoe0', '1492'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'mtu', '1492']),
    ('set_no_default_route', ('pppoe0',), 'set', ['interfaces', 'pppoe', 'pppoe0', 'no-default-route']),
    ('set_no_peer_dns', ('pppoe0',), 'set', ['interfaces', 'pppoe', 'pppoe0', 'no-peer-dns']),
    ('set_redirect', ('pppoe0', 'dum93'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'redirect', 'dum93']),
    ('set_remote_address', ('pppoe0', '192.0.2.2'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'remote-address', '192.0.2.2']),
    ('set_service_name', ('pppoe0', 'svc1'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'service-name', 'svc1']),
    ('set_source_interface', ('pppoe0', 'dum91'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'source-interface', 'dum91']),
    ('set_vrf', ('pppoe0', 'T-red'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'vrf', 'T-red']),
]

V15_ONLY_CASES = [
    ('delete_address', ('pppoe0', 'dhcpv6'), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'address', 'dhcpv6']),
    ('delete_addresses', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'address']),
    ('delete_dhcpv6_no_request_dns', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'no-request-dns']),
    ('delete_dhcpv6_no_request_domain_name', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'no-request-domain-name']),
    ('delete_ipv6_address_interface_identifier', ('pppoe0',), 'delete', ['interfaces', 'pppoe', 'pppoe0', 'ipv6', 'address', 'interface-identifier']),
    ('set_address', ('pppoe0', 'dhcpv6'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'address', 'dhcpv6']),
    ('set_dhcpv6_no_request_dns', ('pppoe0',), 'set', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'no-request-dns']),
    ('set_dhcpv6_no_request_domain_name', ('pppoe0',), 'set', ['interfaces', 'pppoe', 'pppoe0', 'dhcpv6-options', 'no-request-domain-name']),
    ('set_ipv6_address_interface_identifier', ('pppoe0', '::1'), 'set', ['interfaces', 'pppoe', 'pppoe0', 'ipv6', 'address', 'interface-identifier', '::1']),
]


@pytest.mark.parametrize("method, args, op, expected_path", COMMON_CASES)
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_pppoe_common_paths(method, args, op, expected_path, version):
    _run(version, method, args, op, expected_path)


@pytest.mark.parametrize("method, args, op, expected_path", V15_ONLY_CASES)
def test_pppoe_v1_5_only_paths(method, args, op, expected_path):
    _run("1.5", method, args, op, expected_path)


@pytest.mark.parametrize("method, args, op, expected_path", V15_ONLY_CASES)
def test_pppoe_v1_5_only_ops_are_refused_on_1_4(method, args, op, expected_path):
    builder = PppoeInterfaceBuilderMixin(version="1.4")
    with pytest.raises(ValueError, match="not supported on this device"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def test_every_builder_op_has_a_golden_row():
    ops = {
        name
        for name, _member in inspect.getmembers(PppoeInterfaceBuilderMixin("1.5"), inspect.ismethod)
        if name.startswith(("set_", "delete_", "create_"))
    }
    covered = {row[0] for row in COMMON_CASES + V15_ONLY_CASES}
    assert ops == covered


def test_every_op_takes_the_interface_first():
    """The shared interface batch binds the request's interface to the first parameter."""
    for name, member in inspect.getmembers(PppoeInterfaceBuilderMixin("1.5"), inspect.ismethod):
        if name.startswith(("set_", "delete_", "create_")):
            assert list(inspect.signature(member).parameters)[0] == "interface", name
