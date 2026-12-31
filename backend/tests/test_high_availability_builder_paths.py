"""Golden (method, args, op, expected_path) cases for HighAvailabilityBatchBuilder.

Paths checked with validateTmplPath on 1.4 (100.64.64.50) and 1.5 (100.64.64.5).
Generated for issue #719; edit the tables directly if the mapper changes.
"""

import inspect

import pytest

from tests.value_check_rows import argument_rows, check_refused_argument, named, number_refusal
from vyos_builders.high_availability import HighAvailabilityBatchBuilder
from vyos_mappers.high_availability import HighAvailabilityMapper


def _run(version, method, args, op, expected_path):
    builder = HighAvailabilityBatchBuilder(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]

COMMON_CASES = [
    ('delete_ha_disable', ('G0',), 'delete', ['high-availability', 'disable']),
    ('delete_virtual_server', ('G0',), 'delete', ['high-availability', 'virtual-server', 'G0']),
    ('delete_virtual_server_algorithm', ('G0',), 'delete', ['high-availability', 'virtual-server', 'G0', 'algorithm']),
    ('delete_virtual_server_delay_loop', ('G0',), 'delete', ['high-availability', 'virtual-server', 'G0', 'delay-loop']),
    ('delete_virtual_server_forward_method', ('G0',), 'delete', ['high-availability', 'virtual-server', 'G0', 'forward-method']),
    ('delete_virtual_server_fwmark', ('G0',), 'delete', ['high-availability', 'virtual-server', 'G0', 'fwmark']),
    ('delete_virtual_server_persistence_timeout', ('G0',), 'delete', ['high-availability', 'virtual-server', 'G0', 'persistence-timeout']),
    ('delete_virtual_server_port', ('G0',), 'delete', ['high-availability', 'virtual-server', 'G0', 'port']),
    ('delete_virtual_server_protocol', ('G0',), 'delete', ['high-availability', 'virtual-server', 'G0', 'protocol']),
    ('delete_virtual_server_real_server', ('G0', '192.0.2.1'), 'delete', ['high-availability', 'virtual-server', 'G0', 'real-server', '192.0.2.1']),
    ('delete_vrrp_global_garp_interval', ('G0',), 'delete', ['high-availability', 'vrrp', 'global-parameters', 'garp', 'interval']),
    ('delete_vrrp_global_garp_master_delay', ('G0',), 'delete', ['high-availability', 'vrrp', 'global-parameters', 'garp', 'master-delay']),
    ('delete_vrrp_global_garp_master_refresh', ('G0',), 'delete', ['high-availability', 'vrrp', 'global-parameters', 'garp', 'master-refresh']),
    ('delete_vrrp_global_garp_master_refresh_repeat', ('G0',), 'delete', ['high-availability', 'vrrp', 'global-parameters', 'garp', 'master-refresh-repeat']),
    ('delete_vrrp_global_garp_master_repeat', ('G0',), 'delete', ['high-availability', 'vrrp', 'global-parameters', 'garp', 'master-repeat']),
    ('delete_vrrp_global_startup_delay', ('G0',), 'delete', ['high-availability', 'vrrp', 'global-parameters', 'startup-delay']),
    ('delete_vrrp_global_version', ('G0',), 'delete', ['high-availability', 'vrrp', 'global-parameters', 'version']),
    ('delete_vrrp_group', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0']),
    ('delete_vrrp_group_address', ('G0', '192.0.2.1'), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'address', '192.0.2.1']),
    ('delete_vrrp_group_address_interface', ('G0', '192.0.2.1'), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'address', '192.0.2.1', 'interface']),
    ('delete_vrrp_group_auth', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'authentication']),
    ('delete_vrrp_group_description', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'description']),
    ('delete_vrrp_group_disable', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'disable']),
    ('delete_vrrp_group_excluded_address', ('G0', '192.0.2.1'), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'excluded-address', '192.0.2.1']),
    ('delete_vrrp_group_garp', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'garp']),
    ('delete_vrrp_group_health_check', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'health-check']),
    ('delete_vrrp_group_hello_source_address', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'hello-source-address']),
    ('delete_vrrp_group_no_preempt', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'no-preempt']),
    ('delete_vrrp_group_peer_address', ('G0', '192.0.2.2'), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'peer-address', '192.0.2.2']),
    ('delete_vrrp_group_preempt_delay', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'preempt-delay']),
    ('delete_vrrp_group_rfc3768_compatibility', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'rfc3768-compatibility']),
    ('delete_vrrp_group_track', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'track']),
    ('delete_vrrp_group_track_exclude_vrrp_interface', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'track', 'exclude-vrrp-interface']),
    ('delete_vrrp_group_track_interface', ('G0', 'eth0'), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'track', 'interface', 'eth0']),
    ('delete_vrrp_group_transition_script', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'transition-script']),
    ('delete_vrrp_snmp', ('G0',), 'delete', ['high-availability', 'vrrp', 'snmp']),
    ('delete_vrrp_sync_group', ('G0',), 'delete', ['high-availability', 'vrrp', 'sync-group', 'G0']),
    ('delete_vrrp_sync_group_health_check', ('G0',), 'delete', ['high-availability', 'vrrp', 'sync-group', 'G0', 'health-check']),
    ('delete_vrrp_sync_group_member', ('G0', 'G0'), 'delete', ['high-availability', 'vrrp', 'sync-group', 'G0', 'member', 'G0']),
    ('delete_vrrp_sync_group_transition_script', ('G0',), 'delete', ['high-availability', 'vrrp', 'sync-group', 'G0', 'transition-script']),
    ('set_ha_disable', ('G0',), 'set', ['high-availability', 'disable']),
    ('set_virtual_server_address', ('G0', '192.0.2.1'), 'set', ['high-availability', 'virtual-server', 'G0', 'address', '192.0.2.1']),
    ('set_virtual_server_algorithm', ('G0', 'round-robin'), 'set', ['high-availability', 'virtual-server', 'G0', 'algorithm', 'round-robin']),
    ('set_virtual_server_delay_loop', ('G0', '5'), 'set', ['high-availability', 'virtual-server', 'G0', 'delay-loop', '5']),
    ('set_virtual_server_forward_method', ('G0', 'nat'), 'set', ['high-availability', 'virtual-server', 'G0', 'forward-method', 'nat']),
    ('set_virtual_server_fwmark', ('G0', '5'), 'set', ['high-availability', 'virtual-server', 'G0', 'fwmark', '5']),
    ('set_virtual_server_persistence_timeout', ('G0', '5'), 'set', ['high-availability', 'virtual-server', 'G0', 'persistence-timeout', '5']),
    ('set_virtual_server_port', ('G0', '8080'), 'set', ['high-availability', 'virtual-server', 'G0', 'port', '8080']),
    ('set_virtual_server_protocol', ('G0', 'tcp'), 'set', ['high-availability', 'virtual-server', 'G0', 'protocol', 'tcp']),
    ('set_virtual_server_real_server', ('G0', '192.0.2.1'), 'set', ['high-availability', 'virtual-server', 'G0', 'real-server', '192.0.2.1']),
    ('set_virtual_server_real_server_connection_timeout', ('G0', '192.0.2.10', '5'), 'set', ['high-availability', 'virtual-server', 'G0', 'real-server', '192.0.2.10', 'connection-timeout', '5']),
    ('set_virtual_server_real_server_health_check_script', ('G0', '192.0.2.10', '/config/scripts/x.sh'), 'set', ['high-availability', 'virtual-server', 'G0', 'real-server', '192.0.2.10', 'health-check', 'script', '/config/scripts/x.sh']),
    ('set_virtual_server_real_server_port', ('G0', '192.0.2.10', '8080'), 'set', ['high-availability', 'virtual-server', 'G0', 'real-server', '192.0.2.10', 'port', '8080']),
    ('set_vrrp_global_garp_interval', ('G0', '5'), 'set', ['high-availability', 'vrrp', 'global-parameters', 'garp', 'interval', '5']),
    ('set_vrrp_global_garp_master_delay', ('G0', '5'), 'set', ['high-availability', 'vrrp', 'global-parameters', 'garp', 'master-delay', '5']),
    ('set_vrrp_global_garp_master_refresh', ('G0', '5'), 'set', ['high-availability', 'vrrp', 'global-parameters', 'garp', 'master-refresh', '5']),
    ('set_vrrp_global_garp_master_refresh_repeat', ('G0', '5'), 'set', ['high-availability', 'vrrp', 'global-parameters', 'garp', 'master-refresh-repeat', '5']),
    ('set_vrrp_global_garp_master_repeat', ('G0', '5'), 'set', ['high-availability', 'vrrp', 'global-parameters', 'garp', 'master-repeat', '5']),
    ('set_vrrp_global_startup_delay', ('G0', '5'), 'set', ['high-availability', 'vrrp', 'global-parameters', 'startup-delay', '5']),
    ('set_vrrp_global_version', ('G0', '3'), 'set', ['high-availability', 'vrrp', 'global-parameters', 'version', '3']),
    ('set_vrrp_group_address', ('G0', '192.0.2.1'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'address', '192.0.2.1']),
    ('set_vrrp_group_address_interface', ('G0', '192.0.2.1', 'eth0'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'address', '192.0.2.1', 'interface', 'eth0']),
    ('set_vrrp_group_advertise_interval', ('G0', '5'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'advertise-interval', '5']),
    ('set_vrrp_group_auth_password', ('G0', 'secret'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'authentication', 'password', 'secret']),
    ('set_vrrp_group_auth_type', ('G0', 'plaintext-password'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'authentication', 'type', 'plaintext-password']),
    ('set_vrrp_group_description', ('G0', 'lab'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'description', 'lab']),
    ('set_vrrp_group_disable', ('G0',), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'disable']),
    ('set_vrrp_group_excluded_address', ('G0', '192.0.2.1'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'excluded-address', '192.0.2.1']),
    ('set_vrrp_group_excluded_address_interface', ('G0', '192.0.2.1', 'eth0'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'excluded-address', '192.0.2.1', 'interface', 'eth0']),
    ('set_vrrp_group_garp_interval', ('G0', '5'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'garp', 'interval', '5']),
    ('set_vrrp_group_garp_master_delay', ('G0', '5'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'garp', 'master-delay', '5']),
    ('set_vrrp_group_garp_master_refresh', ('G0', '5'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'garp', 'master-refresh', '5']),
    ('set_vrrp_group_garp_master_refresh_repeat', ('G0', '5'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'garp', 'master-refresh-repeat', '5']),
    ('set_vrrp_group_garp_master_repeat', ('G0', '5'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'garp', 'master-repeat', '5']),
    ('set_vrrp_group_health_check_failure_count', ('G0', '5'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'health-check', 'failure-count', '5']),
    ('set_vrrp_group_health_check_interval', ('G0', '5'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'health-check', 'interval', '5']),
    ('set_vrrp_group_health_check_ping', ('G0', '192.0.2.1'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'health-check', 'ping', '192.0.2.1']),
    ('set_vrrp_group_health_check_script', ('G0', '/config/scripts/check.sh'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'health-check', 'script', '/config/scripts/check.sh']),
    ('set_vrrp_group_hello_source_address', ('G0', '192.0.2.1'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'hello-source-address', '192.0.2.1']),
    ('set_vrrp_group_interface', ('G0', 'eth0'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'interface', 'eth0']),
    ('set_vrrp_group_no_preempt', ('G0',), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'no-preempt']),
    ('set_vrrp_group_peer_address', ('G0', '192.0.2.2'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'peer-address', '192.0.2.2']),
    ('set_vrrp_group_preempt_delay', ('G0', '5'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'preempt-delay', '5']),
    ('set_vrrp_group_priority', ('G0', '5'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'priority', '5']),
    ('set_vrrp_group_rfc3768_compatibility', ('G0',), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'rfc3768-compatibility']),
    ('set_vrrp_group_track_exclude_vrrp_interface', ('G0',), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'track', 'exclude-vrrp-interface']),
    ('set_vrrp_group_track_interface', ('G0', 'eth0'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'track', 'interface', 'eth0']),
    ('set_vrrp_group_transition_script_backup', ('G0', '/config/scripts/x.sh'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'transition-script', 'backup', '/config/scripts/x.sh']),
    ('set_vrrp_group_transition_script_fault', ('G0', '/config/scripts/x.sh'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'transition-script', 'fault', '/config/scripts/x.sh']),
    ('set_vrrp_group_transition_script_master', ('G0', '/config/scripts/x.sh'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'transition-script', 'master', '/config/scripts/x.sh']),
    ('set_vrrp_group_transition_script_stop', ('G0', '/config/scripts/x.sh'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'transition-script', 'stop', '/config/scripts/x.sh']),
    ('set_vrrp_group_vrid', ('G0', '10'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'vrid', '10']),
    ('set_vrrp_snmp', ('G0',), 'set', ['high-availability', 'vrrp', 'snmp']),
    ('set_vrrp_sync_group_health_check_failure_count', ('G0', '5'), 'set', ['high-availability', 'vrrp', 'sync-group', 'G0', 'health-check', 'failure-count', '5']),
    ('set_vrrp_sync_group_health_check_interval', ('G0', '5'), 'set', ['high-availability', 'vrrp', 'sync-group', 'G0', 'health-check', 'interval', '5']),
    ('set_vrrp_sync_group_health_check_ping', ('G0', '192.0.2.1'), 'set', ['high-availability', 'vrrp', 'sync-group', 'G0', 'health-check', 'ping', '192.0.2.1']),
    ('set_vrrp_sync_group_health_check_script', ('G0', '/config/scripts/check.sh'), 'set', ['high-availability', 'vrrp', 'sync-group', 'G0', 'health-check', 'script', '/config/scripts/check.sh']),
    ('set_vrrp_sync_group_member', ('G0', 'G0'), 'set', ['high-availability', 'vrrp', 'sync-group', 'G0', 'member', 'G0']),
    ('set_vrrp_sync_group_transition_script_backup', ('G0', '/config/scripts/x.sh'), 'set', ['high-availability', 'vrrp', 'sync-group', 'G0', 'transition-script', 'backup', '/config/scripts/x.sh']),
    ('set_vrrp_sync_group_transition_script_fault', ('G0', '/config/scripts/x.sh'), 'set', ['high-availability', 'vrrp', 'sync-group', 'G0', 'transition-script', 'fault', '/config/scripts/x.sh']),
    ('set_vrrp_sync_group_transition_script_master', ('G0', '/config/scripts/x.sh'), 'set', ['high-availability', 'vrrp', 'sync-group', 'G0', 'transition-script', 'master', '/config/scripts/x.sh']),
    ('set_vrrp_sync_group_transition_script_stop', ('G0', '/config/scripts/x.sh'), 'set', ['high-availability', 'vrrp', 'sync-group', 'G0', 'transition-script', 'stop', '/config/scripts/x.sh']),
    ('delete_vrrp_global_garp', ('G0',), 'delete', ['high-availability', 'vrrp', 'global-parameters', 'garp']),
    ('delete_vrrp_global_parameters', ('G0',), 'delete', ['high-availability', 'vrrp', 'global-parameters']),
    ('delete_vrrp_group_priority', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'priority']),
    ('delete_vrrp_group_advertise_interval', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'advertise-interval']),
    ('delete_vrrp_group_excluded_address_interface', ('G0', '192.0.2.1'), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'excluded-address', '192.0.2.1', 'interface']),
    ('delete_vrrp_group_garp_interval', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'garp', 'interval']),
    ('delete_vrrp_group_garp_master_delay', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'garp', 'master-delay']),
    ('delete_vrrp_group_garp_master_refresh', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'garp', 'master-refresh']),
    ('delete_vrrp_group_garp_master_refresh_repeat', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'garp', 'master-refresh-repeat']),
    ('delete_vrrp_group_garp_master_repeat', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'garp', 'master-repeat']),
    ('delete_vrrp_group_health_check_failure_count', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'health-check', 'failure-count']),
    ('delete_vrrp_group_health_check_interval', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'health-check', 'interval']),
    ('delete_vrrp_group_health_check_ping', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'health-check', 'ping']),
    ('delete_vrrp_group_health_check_script', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'health-check', 'script']),
    ('delete_vrrp_group_transition_script_backup', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'transition-script', 'backup']),
    ('delete_vrrp_group_transition_script_fault', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'transition-script', 'fault']),
    ('delete_vrrp_group_transition_script_master', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'transition-script', 'master']),
    ('delete_vrrp_group_transition_script_stop', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'transition-script', 'stop']),
    ('delete_vrrp_sync_group_health_check_failure_count', ('G0',), 'delete', ['high-availability', 'vrrp', 'sync-group', 'G0', 'health-check', 'failure-count']),
    ('delete_vrrp_sync_group_health_check_interval', ('G0',), 'delete', ['high-availability', 'vrrp', 'sync-group', 'G0', 'health-check', 'interval']),
    ('delete_vrrp_sync_group_health_check_ping', ('G0',), 'delete', ['high-availability', 'vrrp', 'sync-group', 'G0', 'health-check', 'ping']),
    ('delete_vrrp_sync_group_health_check_script', ('G0',), 'delete', ['high-availability', 'vrrp', 'sync-group', 'G0', 'health-check', 'script']),
    ('delete_vrrp_sync_group_transition_script_backup', ('G0',), 'delete', ['high-availability', 'vrrp', 'sync-group', 'G0', 'transition-script', 'backup']),
    ('delete_vrrp_sync_group_transition_script_fault', ('G0',), 'delete', ['high-availability', 'vrrp', 'sync-group', 'G0', 'transition-script', 'fault']),
    ('delete_vrrp_sync_group_transition_script_master', ('G0',), 'delete', ['high-availability', 'vrrp', 'sync-group', 'G0', 'transition-script', 'master']),
    ('delete_vrrp_sync_group_transition_script_stop', ('G0',), 'delete', ['high-availability', 'vrrp', 'sync-group', 'G0', 'transition-script', 'stop']),
    ('delete_virtual_server_address', ('G0',), 'delete', ['high-availability', 'virtual-server', 'G0', 'address']),
    ('delete_virtual_server_real_server_connection_timeout', ('G0', '192.0.2.10'), 'delete', ['high-availability', 'virtual-server', 'G0', 'real-server', '192.0.2.10', 'connection-timeout']),
    ('delete_virtual_server_real_server_health_check', ('G0', '192.0.2.10'), 'delete', ['high-availability', 'virtual-server', 'G0', 'real-server', '192.0.2.10', 'health-check']),
    ('create_vrrp_group', ('G0',), 'set', ['high-availability', 'vrrp', 'group', 'G0']),
    ('create_vrrp_sync_group', ('G0',), 'set', ['high-availability', 'vrrp', 'sync-group', 'G0']),
    ('create_virtual_server', ('G0',), 'set', ['high-availability', 'virtual-server', 'G0']),
]


# Leaves only the 1.5 lab has (vrrp snmp trap, health-check timeout).
V15_ONLY_CASES = [
    ('set_vrrp_snmp_trap', ('G0',), 'set', ['high-availability', 'vrrp', 'snmp', 'trap']),
    ('delete_vrrp_snmp_trap', ('G0',), 'delete', ['high-availability', 'vrrp', 'snmp', 'trap']),
    ('set_vrrp_group_health_check_timeout', ('G0', '5'), 'set', ['high-availability', 'vrrp', 'group', 'G0', 'health-check', 'timeout', '5']),
    ('delete_vrrp_group_health_check_timeout', ('G0',), 'delete', ['high-availability', 'vrrp', 'group', 'G0', 'health-check', 'timeout']),
    ('set_vrrp_sync_group_health_check_timeout', ('G0', '5'), 'set', ['high-availability', 'vrrp', 'sync-group', 'G0', 'health-check', 'timeout', '5']),
    ('delete_vrrp_sync_group_health_check_timeout', ('G0',), 'delete', ['high-availability', 'vrrp', 'sync-group', 'G0', 'health-check', 'timeout']),
]


@pytest.mark.parametrize("method, args, op, expected_path", COMMON_CASES)
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_high_availability_common_paths(method, args, op, expected_path, version):
    _run(version, method, args, op, expected_path)


@pytest.mark.parametrize("method, args, op, expected_path", V15_ONLY_CASES)
@pytest.mark.parametrize("version", ["1.5", "VyOS 1.5-rolling-202511", "2025.11.01-0019-rolling"])
def test_high_availability_v15_only_paths(method, args, op, expected_path, version):
    _run(version, method, args, op, expected_path)


@pytest.mark.parametrize("method, args, _op, _expected_path", V15_ONLY_CASES)
def test_high_availability_v15_only_ops_raise_on_1_4(method, args, _op, _expected_path):
    builder = HighAvailabilityBatchBuilder(version="1.4.3")
    with pytest.raises(ValueError, match="not supported on this device"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def test_every_builder_op_has_a_golden_row():
    ops = {
        name
        for name, _ in inspect.getmembers(HighAvailabilityBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    covered = {row[0] for row in COMMON_CASES + V15_ONLY_CASES}
    assert ops - covered == set()
    assert covered - ops == set()


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_forward_method_dr_is_rejected(version):
    builder = HighAvailabilityBatchBuilder(version=version)
    with pytest.raises(ValueError, match="^forward-method must be one of: direct, nat, tunnel$"):
        builder.set_virtual_server_forward_method("G0", "dr")
    assert builder.get_operations() == []


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("method", ["direct", "nat", "tunnel"])
def test_forward_method_allowlist_emits_the_token(version, method):
    builder = HighAvailabilityBatchBuilder(version=version)
    builder.set_virtual_server_forward_method("G0", method)
    assert builder.get_operations() == [{
        "op": "set",
        "path": ["high-availability", "virtual-server", "G0", "forward-method", method],
    }]


@pytest.mark.parametrize("key,method", [
    ("forward_methods", "forward_methods"),
    ("algorithms", "algorithms"),
    ("protocols", "protocols"),
    ("auth_types", "auth_types"),
    ("vrrp_versions", "vrrp_versions"),
])
def test_capabilities_read_the_mapper_value_lists(monkeypatch, key, method):
    """A second handwritten list in get_capabilities() would ignore this."""
    monkeypatch.setattr(HighAvailabilityMapper, method, lambda self: ["only"])
    for version in ("1.4", "1.5"):
        caps = HighAvailabilityBatchBuilder(version=version).get_capabilities()
        assert caps[key] == ["only"]


def test_value_lists_match_the_lab_allowed_lines():
    mapper = HighAvailabilityMapper("1.4")
    assert mapper.forward_methods() == ["direct", "nat", "tunnel"]
    assert mapper.algorithms() == [
        "round-robin", "weighted-round-robin", "least-connection",
        "weighted-least-connection", "source-hashing", "destination-hashing",
        "locality-based-least-connection",
    ]
    assert mapper.protocols() == ["tcp", "udp"]
    assert mapper.auth_types() == ["plaintext-password", "ah"]
    assert mapper.vrrp_versions() == ["2", "3"]


def test_capabilities_gate_on_the_mapper_allowlist(monkeypatch):
    """A handwritten version check in get_capabilities() would ignore this."""
    monkeypatch.setattr(HighAvailabilityMapper, "versioned_nodes", lambda self: frozenset({"vrrp snmp trap"}))
    features = HighAvailabilityBatchBuilder(version="1.5").get_capabilities()["features"]
    assert features["vrrp_snmp_trap"]["supported"] is True
    assert features["health_check_timeout"]["supported"] is False
    assert features["sync_group_health_check_timeout"]["supported"] is False


@pytest.mark.parametrize("version,expected", [("1.4", False), ("1.5", True), ("2025.11.01-0019-rolling", True)])
def test_capabilities_follow_the_version_subclass(version, expected):
    caps = HighAvailabilityBatchBuilder(version=version).get_capabilities()
    features = caps["features"]
    assert {key: value["supported"] for key, value in features.items()} == {
        "vrrp_snmp_trap": expected,
        "health_check_timeout": expected,
        "sync_group_health_check_timeout": expected,
        "address_ipv6_network": expected,
    }
    # persistence-timeout validator: 1-86400 on 1.4, 0-86400 on 1.5.
    assert caps["ranges"]["persistence_timeout"] == {"min": 0 if expected else 1, "max": 86400}


HA_RANGES_1_4 = {
    "vrid": {"min": 1, "max": 255},
    "priority": {"min": 1, "max": 255},
    "advertise_interval": {"min": 1, "max": 255},
    "preempt_delay": {"min": 0, "max": 1000},
    "startup_delay": {"min": 1, "max": 600},
    "garp_interval": {"min": 0, "max": 1000},
    "garp_master_delay": {"min": 1, "max": 1000},
    "garp_master_refresh": {"min": 1, "max": 255},
    "garp_master_refresh_repeat": {"min": 1, "max": 255},
    "garp_master_repeat": {"min": 1, "max": 255},
    "health_check_failure_count": {"min": 1, "max": 4294967295},
    "health_check_interval": {"min": 1, "max": 4294967295},
    "port": {"min": 0, "max": 65535},
    "delay_loop": {"min": 1, "max": 3600},
    "fwmark": {"min": 1, "max": 2147483647},
    "connection_timeout": {"min": 1, "max": 86400},
    "persistence_timeout": {"min": 1, "max": 86400},
}


def test_ranges_match_the_lab_validators():
    assert HighAvailabilityBatchBuilder(version="1.4").m.ranges() == HA_RANGES_1_4
    assert HighAvailabilityBatchBuilder(version="1.5").m.ranges() == {
        **HA_RANGES_1_4,
        "health_check_timeout": {"min": 1, "max": 4294967295},
        "persistence_timeout": {"min": 0, "max": 86400},
    }


def test_capabilities_serve_the_mapper_ranges(monkeypatch):
    monkeypatch.setattr(HighAvailabilityMapper, "ranges", lambda self: {"vrid": {"min": 7, "max": 9}})
    caps = HighAvailabilityBatchBuilder(version="1.4").get_capabilities()
    assert caps["ranges"] == {"vrid": {"min": 7, "max": 9}}
    assert "persistence_timeout" not in caps


# ---------------------------------------------------------------------------
# Value checks
# ---------------------------------------------------------------------------

VERSIONS = ("1.4", "1.5")
# The words of an op that end in a numeric leaf -> its label and its key in ranges().
NUMBERS = {
    "_vrid": ("vrid", "vrid"),
    "_priority": ("priority", "priority"),
    "_advertise_interval": ("advertise-interval", "advertise_interval"),
    "_preempt_delay": ("preempt-delay", "preempt_delay"),
    "_startup_delay": ("startup-delay", "startup_delay"),
    "_garp_master_delay": ("garp master-delay", "garp_master_delay"),
    "_garp_master_refresh": ("garp master-refresh", "garp_master_refresh"),
    "_garp_master_refresh_repeat": ("garp master-refresh-repeat", "garp_master_refresh_repeat"),
    "_garp_master_repeat": ("garp master-repeat", "garp_master_repeat"),
    "_health_check_failure_count": ("health-check failure-count", "health_check_failure_count"),
    "_health_check_interval": ("health-check interval", "health_check_interval"),
    "_health_check_timeout": ("health-check timeout", "health_check_timeout"),
    "_port": ("port", "port"),
    "_delay_loop": ("delay-loop", "delay_loop"),
    "_fwmark": ("fwmark", "fwmark"),
    "_connection_timeout": ("connection-timeout", "connection_timeout"),
    "_persistence_timeout": ("persistence-timeout", "persistence_timeout"),
}


def _number_rows():
    rows = []
    for version, cases in (("1.4", COMMON_CASES), ("1.5", COMMON_CASES + V15_ONLY_CASES)):
        for method, args, op, _path in cases:
            leaf = next((words for words in NUMBERS if method.endswith(words)), None)
            if op == "set" and leaf:
                rows.append((version, method, args, *NUMBERS[leaf]))
    return rows


def test_every_range_has_a_numeric_op():
    for version in VERSIONS:
        keys = {row[4] for row in _number_rows() if row[0] == version}
        assert keys == set(HighAvailabilityBatchBuilder(version).m.ranges()) - {"garp_interval"}


@pytest.mark.parametrize("version,method,args,label,key", _number_rows())
def test_a_number_outside_the_served_range_is_refused(version, method, args, label, key):
    bounds = HighAvailabilityBatchBuilder(version).m.ranges()[key]
    low, high = bounds["min"], bounds["max"]
    bad = [str(low - 1), str(high + 1), "", "x", "1.5", "+1", "0" + args[-1], "1 "]
    check_refused_argument(
        lambda: HighAvailabilityBatchBuilder(version), method, args, len(args) - 1, bad, number_refusal(label, low, high)
    )
    for edge in (low, high):
        builder = HighAvailabilityBatchBuilder(version)
        getattr(builder, method)(*args[:-1], str(edge))
        assert builder.get_operations()[0]["path"][-1] == str(edge)


def test_a_number_is_checked_against_the_mapper_ranges(monkeypatch):
    monkeypatch.setattr(HighAvailabilityMapper, "ranges", lambda self: {"vrid": {"min": 7, "max": 9}})
    with pytest.raises(ValueError, match="^vrid must be a number from 7 to 9$"):
        HighAvailabilityBatchBuilder("1.4").set_vrrp_group_vrid("G0", "10")


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("method,args", [
    ("set_vrrp_global_garp_interval", ("G0",)),
    ("set_vrrp_group_garp_interval", ("G0",)),
])
def test_garp_interval_is_a_decimal(version, method, args):
    # Both labs commit more than 3 decimals and a leading zero.
    for value in ("0", "0.5", "0.1234", "0.1234567", "01.50", "1000", "1000.000"):
        builder = HighAvailabilityBatchBuilder(version)
        getattr(builder, method)(*args, value)
        assert builder.get_operations()[0]["path"][-1] == value
    check_refused_argument(
        lambda: HighAvailabilityBatchBuilder(version), method, (*args, "1"), len(args),
        ["", ".5", "1.", "1e3", "+1", "-1", "1000.001", "1001", "1 ", "\u0661", "1\n"],
        "^garp interval must be a decimal number from 0 to 1000$",
    )


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("method,refusal", [
    ("set_virtual_server_algorithm", "^algorithm must be one of: round-robin, "),
    ("set_virtual_server_protocol", "^protocol must be one of: tcp, udp$"),
    ("set_vrrp_group_auth_type", "^authentication type must be one of: plaintext-password, ah$"),
    ("set_vrrp_global_version", "^version must be one of: 2, 3$"),
])
def test_a_value_outside_the_served_list_is_refused(version, method, refusal):
    for bad in ("", "x", "4", "TCP"):
        builder = HighAvailabilityBatchBuilder(version)
        with pytest.raises(ValueError, match=refusal):
            getattr(builder, method)("G0", bad)
        assert builder.get_operations() == []


HOSTS = named("address")
# (value, 1.4, 1.5) as the lab `ip-address` and `ip-host` validators answer.
HOST_VALUES = [
    ("192.0.2.1", True, True),
    ("192.0.2.1/24", True, True),
    ("192.0.2.255/24", True, True),
    ("192.0.2.0/31", True, True),
    ("192.0.2.0/32", True, True),
    ("192.0.2.1/0", True, True),
    ("2001:DB8::1/64", True, True),
    ("2001:db8::/127", True, True),
    ("2001:db8::1/0", True, True),
    ("fe80::1/64", True, True),
    ("2001:db8::/64", False, True),
    ("2001:db8::/126", False, True),
    ("::/1", False, True),
    ("::/0", False, False),
    ("192.0.2.0/24", False, False),
    ("0.0.0.0/0", False, False),
    ("192.0.2.1/33", False, False),
    ("192.0.2.1/024", False, False),
    ("192.0.2.1/255.255.255.0", False, False),
    ("192.0.2.1/", False, False),
    ("192.0.2.1/24/1", False, False),
    ("192.0.02.1", False, False),
    ("2001:db8::1/129", False, False),
    ("2001:db8::1/064", False, False),
    ("fe80::1%eth0", False, False),
    ("fe80::1%eth0/64", False, False),
    ("::ffff:1.2.3.4", False, False),
    ("host", False, False),
    ("", False, False),
    ("192.0.2.1 ", False, False),
]
VRRP_ADDRESS_ROWS = [
    row for row in argument_rows(HighAvailabilityBatchBuilder, COMMON_CASES, HOSTS, VERSIONS) if "_vrrp_group_" in row[1]
]


def test_every_virtual_address_op_is_a_row():
    assert len({row[1] for row in VRRP_ADDRESS_ROWS}) == 8


@pytest.mark.parametrize("version,method,args,index", VRRP_ADDRESS_ROWS)
def test_a_virtual_address_is_what_the_lab_takes(version, method, args, index):
    label = "excluded-address" if "excluded" in method else "address"
    for value, on_1_4, on_1_5 in HOST_VALUES:
        builder = HighAvailabilityBatchBuilder(version)
        call = [*args[:index], value, *args[index + 1:]]
        if on_1_4 if version == "1.4" else on_1_5:
            getattr(builder, method)(*call)
            assert value in builder.get_operations()[0]["path"], value
        else:
            with pytest.raises(
                ValueError,
                match=f"^{label} must be the IPv4 or IPv6 address of a host, with or without a prefix length$",
            ):
                getattr(builder, method)(*call)
            assert builder.get_operations() == [], value


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("method,label", [
    ("set_vrrp_group_peer_address", "peer-address"),
    ("delete_vrrp_group_peer_address", "peer-address"),
    ("set_vrrp_group_hello_source_address", "hello-source-address"),
    ("set_vrrp_group_health_check_ping", "health-check ping"),
    ("set_vrrp_sync_group_health_check_ping", "health-check ping"),
    ("set_virtual_server_address", "address"),
    ("set_virtual_server_real_server", "real-server"),
])
def test_an_address_leaf_takes_one_address(version, method, label):
    for good in ("192.0.2.1", "2001:db8::1"):
        builder = HighAvailabilityBatchBuilder(version)
        getattr(builder, method)("G0", good)
        assert builder.get_operations()[0]["path"][-1] == good
    check_refused_argument(
        lambda: HighAvailabilityBatchBuilder(version), method, ("G0", "192.0.2.1"), 1,
        ["", "web1", "192.0.2.1/24", "fe80::1%eth0", "::ffff:1.2.3.4", "192.0.02.1"],
        f"^{label} must be an IPv4 or IPv6 address$",
    )


def test_a_stored_real_server_that_is_no_address_can_be_edited_and_deleted():
    """The lab commits ``real-server web1``: only a new one is checked."""
    builder = HighAvailabilityBatchBuilder("1.5")
    builder.set_virtual_server_real_server_port("V0", "web1", "81")
    builder.delete_virtual_server_real_server_health_check("V0", "web1")
    builder.delete_virtual_server_real_server("V0", "web1")
    assert [item["path"][4] for item in builder.get_operations()] == ["web1"] * 3


@pytest.mark.parametrize("version", VERSIONS)
def test_the_password_limit_counts_bytes(version):
    for good in ("a", "12345678", "a b", "\u00e9" * 4, "\u4e2d\u4e2d"):
        builder = HighAvailabilityBatchBuilder(version)
        builder.set_vrrp_group_auth_password("G0", good)
        assert builder.get_operations()[0]["path"][-1] == good
    for bad in ("", "123456789", "\u00e9" * 5, "\u4e2d" * 3, "a\nb", "a\tb", "a\ud800"):
        builder = HighAvailabilityBatchBuilder(version)
        with pytest.raises(ValueError, match="^authentication password must be 1 to 8 bytes without control characters$"):
            builder.set_vrrp_group_auth_password("G0", bad)
        assert builder.get_operations() == []
    for quote in ("'", '"'):
        with pytest.raises(ValueError, match="^authentication password must not contain a quote character$"):
            HighAvailabilityBatchBuilder(version).set_vrrp_group_auth_password("G0", f"a{quote}b")


def test_the_description_is_checked():
    with pytest.raises(ValueError, match="^description must be one line of at most 255 bytes$"):
        HighAvailabilityBatchBuilder("1.5").set_vrrp_group_description("G0", "a" * 256)


def test_the_ipv6_network_flag_comes_from_the_mapper(monkeypatch):
    monkeypatch.setattr(HighAvailabilityMapper, "address_allows_ipv6_network", lambda self: True)
    builder = HighAvailabilityBatchBuilder("1.4")
    assert builder.get_capabilities()["features"]["address_ipv6_network"]["supported"] is True
    builder.set_vrrp_group_address("G0", "2001:db8::/64")
    assert builder.get_operations()
