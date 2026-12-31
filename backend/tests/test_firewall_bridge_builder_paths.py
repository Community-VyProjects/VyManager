"""Golden (method, args, op, expected_path) cases for BridgeFirewallBatchBuilder.

Paths are leaves of ``find .../templates/firewall/bridge -name node.def`` on
the 1.4 and 1.5 labs. Sample values are lab-valid (``allowed:`` / val_help).
Shared ops are in COMMON_CASES and run on both versions; 1.5-only ops are in
V15_ONLY_CASES and raise ValueError on 1.4.
"""

import inspect

import pytest

from vyos_builders.firewall.bridge_batch_builder import BridgeFirewallBatchBuilder


COMMON_CASES = [
    ('delete_chain', ('forward',), 'delete', ['firewall', 'bridge', 'forward', 'filter']),
    ('delete_chain_default_action', ('forward',), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'default-action']),
    ('delete_chain_default_jump_target', ('NAMED',), 'delete', ['firewall', 'bridge', 'name', 'NAMED', 'default-jump-target']),
    ('delete_chain_default_log', ('forward',), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'default-log']),
    ('delete_chain_description', ('forward',), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'description']),
    ('delete_rule', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10']),
    ('delete_rule_action', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'action']),
    ('delete_rule_destination', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'destination']),
    ('delete_rule_destination_mac', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'destination', 'mac-address']),
    ('delete_rule_disable', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'disable']),
    ('delete_rule_inbound_interface', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'inbound-interface']),
    ('delete_rule_inbound_interface_group', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'inbound-interface', 'group']),
    ('delete_rule_inbound_interface_name', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'inbound-interface', 'name']),
    ('delete_rule_jump_target', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'jump-target']),
    ('delete_rule_log', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'log']),
    ('delete_rule_log_options', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'log-options']),
    ('delete_rule_log_options_group', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'log-options', 'group']),
    ('delete_rule_log_options_level', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'log-options', 'level']),
    ('delete_rule_log_options_queue_threshold', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'log-options', 'queue-threshold']),
    ('delete_rule_log_options_snapshot_length', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'log-options', 'snapshot-length']),
    ('delete_rule_outbound_interface', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'outbound-interface']),
    ('delete_rule_outbound_interface_group', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'outbound-interface', 'group']),
    ('delete_rule_outbound_interface_name', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'outbound-interface', 'name']),
    ('delete_rule_queue', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'queue']),
    ('delete_rule_queue_options', ('forward', 10, 'bypass'), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'queue-options', 'bypass']),
    ('delete_rule_source', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'source']),
    ('delete_rule_source_mac', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'source', 'mac-address']),
    ('delete_rule_vlan', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'vlan']),
    ('delete_rule_vlan_id', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'vlan', 'id']),
    ('delete_rule_vlan_priority', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'vlan', 'priority']),
    ('set_chain', ('forward',), 'set', ['firewall', 'bridge', 'forward', 'filter']),
    ('set_chain_default_action', ('forward', 'accept'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'default-action', 'accept']),
    ('set_chain_default_jump_target', ('NAMED', 'CHAIN2'), 'set', ['firewall', 'bridge', 'name', 'NAMED', 'default-jump-target', 'CHAIN2']),
    ('set_chain_default_log', ('forward',), 'set', ['firewall', 'bridge', 'forward', 'filter', 'default-log']),
    ('set_chain_description', ('forward', 'd'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'description', 'd']),
    ('set_rule', ('forward', 10), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10']),
    ('set_rule_action', ('forward', 10, 'accept'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'action', 'accept']),
    ('set_rule_destination_mac', ('forward', 10, '00:11:22:33:44:55'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'destination', 'mac-address', '00:11:22:33:44:55']),
    ('set_rule_disable', ('forward', 10), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'disable']),
    ('set_rule_inbound_interface_group', ('forward', 10, 'G1'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'inbound-interface', 'group', 'G1']),
    ('set_rule_inbound_interface_name', ('forward', 10, 'eth1'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'inbound-interface', 'name', 'eth1']),
    ('set_rule_jump_target', ('forward', 10, 'CHAIN2'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'jump-target', 'CHAIN2']),
    ('set_rule_log', ('forward', 10), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'log']),
    ('set_rule_log_options_group', ('forward', 10, 'G1'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'log-options', 'group', 'G1']),
    ('set_rule_log_options_level', ('forward', 10, 'info'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'log-options', 'level', 'info']),
    ('set_rule_log_options_queue_threshold', ('forward', 10, '10'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'log-options', 'queue-threshold', '10']),
    ('set_rule_log_options_snapshot_length', ('forward', 10, '10'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'log-options', 'snapshot-length', '10']),
    ('set_rule_outbound_interface_group', ('forward', 10, 'G1'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'outbound-interface', 'group', 'G1']),
    ('set_rule_outbound_interface_name', ('forward', 10, 'eth1'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'outbound-interface', 'name', 'eth1']),
    ('set_rule_queue', ('forward', 10, '0'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'queue', '0']),
    ('set_rule_queue_options', ('forward', 10, 'bypass'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'queue-options', 'bypass']),
    ('set_rule_source_mac', ('forward', 10, '00:11:22:33:44:55'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'source', 'mac-address', '00:11:22:33:44:55']),
    ('set_rule_vlan_id', ('forward', 10, '10'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'vlan', 'id', '10']),
    ('set_rule_vlan_priority', ('forward', 10, '3'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'vlan', 'priority', '3']),
]

V15_ONLY_CASES = [
    ('delete_rule_connection_mark', ('forward', 10, '5'), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'connection-mark', '5']),
    ('delete_rule_connection_status', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'connection-status']),
    ('delete_rule_connection_status_nat', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'connection-status', 'nat']),
    ('delete_rule_description', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'description']),
    ('delete_rule_destination_address', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'destination', 'address']),
    ('delete_rule_destination_address_mask', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'destination', 'address-mask']),
    ('delete_rule_destination_group', ('forward', 10, 'mac-group'), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'destination', 'group', 'mac-group']),
    ('delete_rule_destination_groups', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'destination', 'group']),
    ('delete_rule_destination_mac_mask', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'destination', 'mac-address-mask']),
    ('delete_rule_destination_port', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'destination', 'port']),
    ('delete_rule_dscp', ('forward', 10, '10'), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'dscp', '10']),
    ('delete_rule_dscp_exclude', ('forward', 10, '10'), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'dscp-exclude', '10']),
    ('delete_rule_ethernet_type', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'ethernet-type']),
    ('delete_rule_fragment', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'fragment']),
    ('delete_rule_fragment_match_frag', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'fragment', 'match-frag']),
    ('delete_rule_fragment_match_non_frag', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'fragment', 'match-non-frag']),
    ('delete_rule_hop_limit', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'hop-limit']),
    ('delete_rule_hop_limit_eq', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'hop-limit', 'eq']),
    ('delete_rule_hop_limit_gt', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'hop-limit', 'gt']),
    ('delete_rule_hop_limit_lt', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'hop-limit', 'lt']),
    ('delete_rule_icmp', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'icmp']),
    ('delete_rule_icmp_code', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'icmp', 'code']),
    ('delete_rule_icmp_type', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'icmp', 'type']),
    ('delete_rule_icmp_type_name', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'icmp', 'type-name']),
    ('delete_rule_icmpv6', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'icmpv6']),
    ('delete_rule_icmpv6_code', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'icmpv6', 'code']),
    ('delete_rule_icmpv6_type', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'icmpv6', 'type']),
    ('delete_rule_icmpv6_type_name', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'icmpv6', 'type-name']),
    ('delete_rule_ipsec', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'ipsec']),
    ('delete_rule_ipsec_match_ipsec_in', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'ipsec', 'match-ipsec-in']),
    ('delete_rule_ipsec_match_ipsec_out', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'ipsec', 'match-ipsec-out']),
    ('delete_rule_ipsec_match_none_in', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'ipsec', 'match-none-in']),
    ('delete_rule_ipsec_match_none_out', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'ipsec', 'match-none-out']),
    ('delete_rule_last_used', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'last-used']),
    ('delete_rule_limit', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'limit']),
    ('delete_rule_limit_burst', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'limit', 'burst']),
    ('delete_rule_limit_rate', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'limit', 'rate']),
    ('delete_rule_mark', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'mark']),
    ('delete_rule_packet_length', ('forward', 10, '100'), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'packet-length', '100']),
    ('delete_rule_packet_length_exclude', ('forward', 10, '100'), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'packet-length-exclude', '100']),
    ('delete_rule_packet_type', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'packet-type']),
    ('delete_rule_protocol', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'protocol']),
    ('delete_rule_set', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'set']),
    ('delete_rule_set_connection_mark', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'set', 'connection-mark']),
    ('delete_rule_set_dscp', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'set', 'dscp']),
    ('delete_rule_set_hop_limit', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'set', 'hop-limit']),
    ('delete_rule_set_mark', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'set', 'mark']),
    ('delete_rule_set_tcp_mss', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'set', 'tcp-mss']),
    ('delete_rule_set_ttl', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'set', 'ttl']),
    ('delete_rule_source_address', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'source', 'address']),
    ('delete_rule_source_address_mask', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'source', 'address-mask']),
    ('delete_rule_source_group', ('forward', 10, 'ipv4-address-group'), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'source', 'group', 'ipv4-address-group']),
    ('delete_rule_source_groups', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'source', 'group']),
    ('delete_rule_source_mac_mask', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'source', 'mac-address-mask']),
    ('delete_rule_source_port', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'source', 'port']),
    ('delete_rule_state', ('forward', 10, 'established'), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'state', 'established']),
    ('delete_rule_tcp', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'tcp']),
    ('delete_rule_tcp_flag', ('forward', 10, 'syn'), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'tcp', 'flags', 'syn']),
    ('delete_rule_tcp_flag_not', ('forward', 10, 'syn'), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'tcp', 'flags', 'not', 'syn']),
    ('delete_rule_tcp_flags', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'tcp', 'flags']),
    ('delete_rule_tcp_flags_not', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'tcp', 'flags', 'not']),
    ('delete_rule_tcp_mss', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'tcp', 'mss']),
    ('delete_rule_time', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'time']),
    ('delete_rule_time_startdate', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'time', 'startdate']),
    ('delete_rule_time_starttime', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'time', 'starttime']),
    ('delete_rule_time_stopdate', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'time', 'stopdate']),
    ('delete_rule_time_stoptime', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'time', 'stoptime']),
    ('delete_rule_time_weekdays', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'time', 'weekdays']),
    ('delete_rule_ttl', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'ttl']),
    ('delete_rule_ttl_eq', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'ttl', 'eq']),
    ('delete_rule_ttl_gt', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'ttl', 'gt']),
    ('delete_rule_ttl_lt', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'ttl', 'lt']),
    ('delete_rule_vlan_ethernet_type', ('forward', 10), 'delete', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'vlan', 'ethernet-type']),
    ('set_rule_connection_mark', ('forward', 10, '5'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'connection-mark', '5']),
    ('set_rule_connection_status_nat', ('forward', 10, 'destination'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'connection-status', 'nat', 'destination']),
    ('set_rule_description', ('forward', 10, 'd'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'description', 'd']),
    ('set_rule_destination_address', ('forward', 10, '10.0.0.1'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'destination', 'address', '10.0.0.1']),
    ('set_rule_destination_address_mask', ('forward', 10, '255.255.255.0'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'destination', 'address-mask', '255.255.255.0']),
    ('set_rule_destination_group', ('forward', 10, 'mac-group', 'T-MAC'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'destination', 'group', 'mac-group', 'T-MAC']),
    ('set_rule_destination_mac_mask', ('forward', 10, 'ff:ff:ff:00:00:00'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'destination', 'mac-address-mask', 'ff:ff:ff:00:00:00']),
    ('set_rule_destination_port', ('forward', 10, '80'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'destination', 'port', '80']),
    ('set_rule_dscp', ('forward', 10, '10'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'dscp', '10']),
    ('set_rule_dscp_exclude', ('forward', 10, '10'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'dscp-exclude', '10']),
    ('set_rule_ethernet_type', ('forward', 10, 'ipv4'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'ethernet-type', 'ipv4']),
    ('set_rule_fragment_match_frag', ('forward', 10), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'fragment', 'match-frag']),
    ('set_rule_fragment_match_non_frag', ('forward', 10), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'fragment', 'match-non-frag']),
    ('set_rule_hop_limit_eq', ('forward', 10, '10'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'hop-limit', 'eq', '10']),
    ('set_rule_hop_limit_gt', ('forward', 10, '10'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'hop-limit', 'gt', '10']),
    ('set_rule_hop_limit_lt', ('forward', 10, '10'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'hop-limit', 'lt', '10']),
    ('set_rule_icmp_code', ('forward', 10, '0'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'icmp', 'code', '0']),
    ('set_rule_icmp_type', ('forward', 10, '8'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'icmp', 'type', '8']),
    ('set_rule_icmp_type_name', ('forward', 10, 'echo-request'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'icmp', 'type-name', 'echo-request']),
    ('set_rule_icmpv6_code', ('forward', 10, '0'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'icmpv6', 'code', '0']),
    ('set_rule_icmpv6_type', ('forward', 10, '8'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'icmpv6', 'type', '8']),
    ('set_rule_icmpv6_type_name', ('forward', 10, 'echo-request'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'icmpv6', 'type-name', 'echo-request']),
    ('set_rule_ipsec_match_ipsec_in', ('forward', 10), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'ipsec', 'match-ipsec-in']),
    ('set_rule_ipsec_match_ipsec_out', ('forward', 10), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'ipsec', 'match-ipsec-out']),
    ('set_rule_ipsec_match_none_in', ('forward', 10), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'ipsec', 'match-none-in']),
    ('set_rule_ipsec_match_none_out', ('forward', 10), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'ipsec', 'match-none-out']),
    ('set_rule_last_used', ('forward', 10), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'last-used']),
    ('set_rule_limit_burst', ('forward', 10, '5'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'limit', 'burst', '5']),
    ('set_rule_limit_rate', ('forward', 10, '5/minute'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'limit', 'rate', '5/minute']),
    ('set_rule_mark', ('forward', 10, '5'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'mark', '5']),
    ('set_rule_packet_length', ('forward', 10, '100'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'packet-length', '100']),
    ('set_rule_packet_length_exclude', ('forward', 10, '100'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'packet-length-exclude', '100']),
    ('set_rule_packet_type', ('forward', 10, 'broadcast'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'packet-type', 'broadcast']),
    ('set_rule_protocol', ('forward', 10, 'tcp'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'protocol', 'tcp']),
    ('set_rule_set_connection_mark', ('forward', 10, '5'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'set', 'connection-mark', '5']),
    ('set_rule_set_dscp', ('forward', 10, '10'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'set', 'dscp', '10']),
    ('set_rule_set_hop_limit', ('forward', 10, '64'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'set', 'hop-limit', '64']),
    ('set_rule_set_mark', ('forward', 10, '5'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'set', 'mark', '5']),
    ('set_rule_set_tcp_mss', ('forward', 10, '600'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'set', 'tcp-mss', '600']),
    ('set_rule_set_ttl', ('forward', 10, '64'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'set', 'ttl', '64']),
    ('set_rule_source_address', ('forward', 10, '10.0.0.1'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'source', 'address', '10.0.0.1']),
    ('set_rule_source_address_mask', ('forward', 10, '255.255.255.0'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'source', 'address-mask', '255.255.255.0']),
    ('set_rule_source_group', ('forward', 10, 'ipv4-address-group', 'T-G4'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'source', 'group', 'ipv4-address-group', 'T-G4']),
    ('set_rule_source_mac_mask', ('forward', 10, 'ff:ff:ff:00:00:00'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'source', 'mac-address-mask', 'ff:ff:ff:00:00:00']),
    ('set_rule_source_port', ('forward', 10, '80'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'source', 'port', '80']),
    ('set_rule_state', ('forward', 10, 'established'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'state', 'established']),
    ('set_rule_tcp_flag', ('forward', 10, 'syn'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'tcp', 'flags', 'syn']),
    ('set_rule_tcp_flag_not', ('forward', 10, 'syn'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'tcp', 'flags', 'not', 'syn']),
    ('set_rule_tcp_mss', ('forward', 10, '600'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'tcp', 'mss', '600']),
    ('set_rule_time_startdate', ('forward', 10, '2026-01-01'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'time', 'startdate', '2026-01-01']),
    ('set_rule_time_starttime', ('forward', 10, '08:00:00'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'time', 'starttime', '08:00:00']),
    ('set_rule_time_stopdate', ('forward', 10, '2026-01-01'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'time', 'stopdate', '2026-01-01']),
    ('set_rule_time_stoptime', ('forward', 10, '08:00:00'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'time', 'stoptime', '08:00:00']),
    ('set_rule_time_weekdays', ('forward', 10, 'Monday'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'time', 'weekdays', 'Monday']),
    ('set_rule_ttl_eq', ('forward', 10, '10'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'ttl', 'eq', '10']),
    ('set_rule_ttl_gt', ('forward', 10, '10'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'ttl', 'gt', '10']),
    ('set_rule_ttl_lt', ('forward', 10, '10'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'ttl', 'lt', '10']),
    ('set_rule_vlan_ethernet_type', ('forward', 10, 'ipv4'), 'set', ['firewall', 'bridge', 'forward', 'filter', 'rule', '10', 'vlan', 'ethernet-type', 'ipv4']),
]


def _run(version, method, args, op, expected_path):
    builder = BridgeFirewallBatchBuilder(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]


@pytest.mark.parametrize("method, args, op, expected_path", COMMON_CASES)
@pytest.mark.parametrize("version", ["1.4", "1.5", "2026.09.23-0027-rolling"])
def test_bridge_common_paths(method, args, op, expected_path, version):
    _run(version, method, args, op, expected_path)


@pytest.mark.parametrize("method, args, op, expected_path", V15_ONLY_CASES)
@pytest.mark.parametrize("version", ["1.5", "2026.09.23-0027-rolling"])
def test_bridge_v1_5_only_paths(method, args, op, expected_path, version):
    _run(version, method, args, op, expected_path)


def _ops():
    return {
        name for name, _ in inspect.getmembers(BridgeFirewallBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_"))
    }


def test_every_builder_op_has_one_golden_row():
    names = [c[0] for c in COMMON_CASES + V15_ONLY_CASES]
    assert len(names) == len(set(names))
    assert _ops() == set(names)


def test_every_set_op_has_a_delete():
    ops = _ops()
    for name in ops:
        if name.startswith("set_"):
            assert "delete_" + name[len("set_"):] in ops, name


def test_custom_chain_ops_are_gone():
    """set_chain* / delete_chain* already resolve a named chain (#1270)."""
    assert not [name for name in _ops() if "custom_chain" in name]
    assert not [name for name in dir(BridgeFirewallBatchBuilder(version="1.5")._m()) if "custom_chain" in name]
    _run("1.4", "set_chain", ("MYCHAIN",), "set", ["firewall", "bridge", "name", "MYCHAIN"])
    _run("1.4", "set_chain_default_action", ("MYCHAIN", "jump"), "set",
         ["firewall", "bridge", "name", "MYCHAIN", "default-action", "jump"])


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("chain, action", [("forward", "reject"), ("forward", "jump"), ("MYCHAIN", "bogus")])
def test_chain_default_action_outside_lab_list_raises(version, chain, action):
    builder = BridgeFirewallBatchBuilder(version=version)
    with pytest.raises(ValueError, match="not supported"):
        builder.set_chain_default_action(chain, action)
    assert builder.get_operations() == []


def _emits(version, method, args):
    builder = BridgeFirewallBatchBuilder(version=version)
    try:
        getattr(builder, method)(*args)
    except ValueError as exc:
        assert "not supported" in str(exc) or "has no" in str(exc), str(exc)
        assert builder.get_operations() == []
        return False
    return True


@pytest.mark.parametrize("method, args", [(c[0], c[1]) for c in V15_ONLY_CASES])
def test_bridge_v1_5_only_ops_rejected_on_v1_4(method, args):
    builder = BridgeFirewallBatchBuilder(version="1.4.3")
    with pytest.raises(ValueError, match="is not supported on this device"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


# Per-chain rule node availability on 1.5 (find of node.def and
# ``[x] is not valid`` on set).
@pytest.mark.parametrize("method, args", [
    ("set_rule_set_dscp", ("input", 10, "10")),
    ("set_rule_set_dscp", ("MYCHAIN", 10, "10")),
    ("delete_rule_set", ("MYCHAIN", 10)),
    ("set_rule_outbound_interface_name", ("input", 10, "eth1")),
    ("set_rule_inbound_interface_name", ("output", 10, "eth1")),
    ("set_rule_inbound_interface_group", ("output", 10, "G1")),
    ("set_rule_state", ("prerouting", 10, "established")),
    ("set_rule_connection_mark", ("prerouting", 10, "5")),
    ("set_rule_connection_status_nat", ("prerouting", 10, "destination")),
    ("set_rule_outbound_interface_name", ("prerouting", 10, "eth1")),
    # prerouting has ``set`` but not ``set connection-mark``.
    ("set_rule_set_connection_mark", ("prerouting", 10, "5")),
    ("delete_rule_set_connection_mark", ("prerouting", 10)),
])
def test_bridge_chain_excluded_nodes_raise_on_v1_5(method, args):
    builder = BridgeFirewallBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match=f"Bridge firewall {args[0]} chain has no rule "):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


@pytest.mark.parametrize("method, args", [
    ("set_rule_set_dscp", ("output", 10, "10")),
    ("set_rule_set_dscp", ("prerouting", 10, "10")),
    ("set_rule_set_mark", ("prerouting", 10, "5")),
    ("delete_rule_set", ("prerouting", 10)),
    ("set_rule_inbound_interface_name", ("input", 10, "eth1")),
    ("set_rule_outbound_interface_name", ("output", 10, "eth1")),
    ("set_rule_state", ("input", 10, "established")),
    ("set_rule_connection_status_nat", ("MYCHAIN", 10, "source")),
])
def test_bridge_chain_kept_nodes_emit_on_v1_5(method, args):
    assert _emits("1.5", method, args) is True


def test_bridge_input_chain_raises_on_v1_4():
    builder = BridgeFirewallBatchBuilder(version="1.4")
    with pytest.raises(ValueError, match="^Bridge firewall chain input is not supported on this device$"):
        builder.set_rule("input", 10)
    assert builder.get_operations() == []


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("chain", ["forward", "input"])
def test_default_jump_target_on_a_base_chain_raises(version, chain):
    builder = BridgeFirewallBatchBuilder(version=version)
    with pytest.raises(ValueError, match="has no default-jump-target"):
        builder.set_chain_default_jump_target(chain, "CHAIN2")
    with pytest.raises(ValueError, match="has no default-jump-target"):
        builder.delete_chain_default_jump_target(chain)
    assert builder.get_operations() == []


@pytest.mark.parametrize("group_type", ["address-group", "network-group", "domain-group", "bogus"])
def test_bad_group_type_raises(group_type):
    builder = BridgeFirewallBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match="group type"):
        builder.set_rule_source_group("forward", 10, group_type, "G")
    with pytest.raises(ValueError, match="group type"):
        builder.delete_rule_destination_group("forward", 10, group_type)
    assert builder.get_operations() == []


@pytest.mark.parametrize("group_type", [
    "ipv4-address-group", "ipv4-network-group", "ipv6-address-group",
    "ipv6-network-group", "mac-group", "port-group",
])
def test_every_lab_group_type_emits(group_type):
    builder = BridgeFirewallBatchBuilder(version="1.5")
    builder.set_rule_destination_group("forward", 10, group_type, "G")
    assert builder.get_operations()[0]["path"][-4:] == ["destination", "group", group_type, "G"]
    assert builder.get_capabilities()["group_types"] == [
        "ipv4-address-group", "ipv4-network-group", "ipv6-address-group",
        "ipv6-network-group", "mac-group", "port-group",
    ]


ARGS = {method: args for method, args, *_ in COMMON_CASES + V15_ONLY_CASES}

# Capability flag -> builder ops that emit the paths it advertises.
FEATURE_METHODS = {
    'rule_description': ['set_rule_description', 'delete_rule_description'],
    'ethernet_type_matching': ['set_rule_ethernet_type', 'delete_rule_ethernet_type'],
    'vlan_ethernet_type': ['set_rule_vlan_ethernet_type', 'delete_rule_vlan_ethernet_type'],
    'packet_modifications': [
        'set_rule_set_dscp', 'set_rule_set_mark', 'set_rule_set_connection_mark', 'set_rule_set_ttl',
        'set_rule_set_hop_limit', 'set_rule_set_tcp_mss', 'delete_rule_set', 'delete_rule_set_dscp',
        'delete_rule_set_mark', 'delete_rule_set_connection_mark', 'delete_rule_set_ttl',
        'delete_rule_set_hop_limit', 'delete_rule_set_tcp_mss',
    ],
    'protocol_matching': ['set_rule_protocol', 'delete_rule_protocol'],
    'ip_matching': [
        'set_rule_source_address', 'delete_rule_source_address',
        'set_rule_destination_address', 'delete_rule_destination_address',
    ],
    'address_mask': [
        'set_rule_source_address_mask', 'delete_rule_source_address_mask',
        'set_rule_destination_address_mask', 'delete_rule_destination_address_mask',
    ],
    'mac_address_mask': [
        'set_rule_source_mac_mask', 'delete_rule_source_mac_mask',
        'set_rule_destination_mac_mask', 'delete_rule_destination_mac_mask',
    ],
    'port_matching': [
        'set_rule_source_port', 'delete_rule_source_port',
        'set_rule_destination_port', 'delete_rule_destination_port',
    ],
    'firewall_groups': [
        'set_rule_source_group', 'delete_rule_source_group',
        'set_rule_destination_group', 'delete_rule_destination_group',
        'delete_rule_source_groups', 'delete_rule_destination_groups',
    ],
    'icmp_matching': [
        'set_rule_icmp_type', 'set_rule_icmp_code', 'set_rule_icmp_type_name',
        'set_rule_icmpv6_type', 'set_rule_icmpv6_code', 'set_rule_icmpv6_type_name',
        'delete_rule_icmp', 'delete_rule_icmpv6',
    ],
    'tcp_flags': [
        'set_rule_tcp_flag', 'set_rule_tcp_flag_not', 'set_rule_tcp_mss', 'delete_rule_tcp_flag',
        'delete_rule_tcp_flags', 'delete_rule_tcp_flags_not', 'delete_rule_tcp',
    ],
    'rate_limiting': ['set_rule_limit_rate', 'set_rule_limit_burst', 'delete_rule_limit'],
    'time_based': [
        'set_rule_time_startdate', 'set_rule_time_stopdate', 'set_rule_time_starttime',
        'set_rule_time_stoptime', 'set_rule_time_weekdays', 'delete_rule_time',
    ],
    'mark_matching': ['set_rule_mark', 'delete_rule_mark', 'set_rule_connection_mark', 'delete_rule_connection_mark'],
    'connection_status_nat': [
        'set_rule_connection_status_nat', 'delete_rule_connection_status_nat', 'delete_rule_connection_status',
    ],
    'state_matching': ['set_rule_state', 'delete_rule_state'],
    'last_used': ['set_rule_last_used', 'delete_rule_last_used'],
    'dscp_matching': ['set_rule_dscp', 'set_rule_dscp_exclude'],
    'fragment_matching': ['set_rule_fragment_match_frag', 'set_rule_fragment_match_non_frag', 'delete_rule_fragment'],
    'ttl_matching': [
        'set_rule_ttl_eq', 'set_rule_ttl_gt', 'set_rule_ttl_lt',
        'set_rule_hop_limit_eq', 'set_rule_hop_limit_gt', 'set_rule_hop_limit_lt',
        'delete_rule_ttl', 'delete_rule_hop_limit',
    ],
    'packet_type': ['set_rule_packet_type', 'delete_rule_packet_type'],
    'packet_length': ['set_rule_packet_length', 'delete_rule_packet_length'],
    'packet_length_exclude': ['set_rule_packet_length_exclude', 'delete_rule_packet_length_exclude'],
}

# Ops both versions emit on the forward chain with no capability flag: the
# screen shows these controls on every version.
ALWAYS_EMITTED = [
    'set_chain_default_log', 'delete_chain_default_log',
    'set_rule_source_mac', 'set_rule_destination_mac', 'set_rule_vlan_id', 'set_rule_vlan_priority',
    'set_rule_inbound_interface_name', 'set_rule_inbound_interface_group', 'delete_rule_inbound_interface',
    'set_rule_outbound_interface_name', 'set_rule_outbound_interface_group', 'delete_rule_outbound_interface',
    'set_rule_queue_options', 'set_rule_log_options_level', 'delete_rule_log_options',
]

# 1.5 lab leaves whose paths stay but the screen never emits: each ipsec
# match alone fails at apply on the 1.5 lab. No capability flag covers them.
NEVER_EMITTED = [
    'set_rule_ipsec_match_ipsec_in', 'set_rule_ipsec_match_ipsec_out',
    'set_rule_ipsec_match_none_in', 'set_rule_ipsec_match_none_out', 'delete_rule_ipsec',
]

CAPABILITY_KEYS = {
    "version", "features", "supported_chains", "supported_actions", "chain_actions",
    "chain_excluded_rule_nodes", "base_default_actions", "custom_default_actions",
    "tcp_flag_names", "packet_type_values", "ethernet_type_values", "icmp_type_names",
    "icmpv6_type_names", "log_level_values", "queue_option_values", "state_values",
    "connection_status_nat_values", "group_types", "protocol_values", "ranges",
    "limit_rate_units", "weekdays",
}


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_bridge_capability_flags_match_mapper_paths(version):
    caps = BridgeFirewallBatchBuilder(version=version).get_capabilities()["features"]
    assert set(caps) == set(FEATURE_METHODS)
    for flag, methods in FEATURE_METHODS.items():
        supported = caps[flag]["supported"]
        for method in methods:
            assert _emits(version, method, ARGS[method]) is supported, (version, flag, method)


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_unflagged_ops_emit_on_both_versions(version):
    for method in ALWAYS_EMITTED:
        assert _emits(version, method, ARGS[method]) is True, method


@pytest.mark.parametrize("version", ["1.4", "1.5", "2026.09.23-0027-rolling"])
def test_ipsec_ops_stay_without_a_flag(version):
    builder = BridgeFirewallBatchBuilder(version=version)
    caps = builder.get_capabilities()
    assert not [k for k in caps["features"] if "ipsec" in k]
    assert not hasattr(builder._m(), "usable_ipsec_matches")
    for method in NEVER_EMITTED:
        assert _emits(version, method, ARGS[method]) is ("1.4" not in version)


def test_bridge_capability_flags_follow_the_device_tree():
    caps14 = BridgeFirewallBatchBuilder(version="1.4").get_capabilities()
    caps15 = BridgeFirewallBatchBuilder(version="1.5").get_capabilities()
    for caps in (caps14, caps15):
        assert set(caps) == CAPABILITY_KEYS
    assert not [k for k, v in caps14["features"].items() if v["supported"]]
    assert all(v["supported"] for v in caps15["features"].values())
    assert caps14["chain_excluded_rule_nodes"] == {"forward": [], "name": []}
    assert caps15["chain_excluded_rule_nodes"] == {
        "forward": [],
        "input": ["outbound-interface", "set"],
        "output": ["inbound-interface"],
        "prerouting": [
            "connection-mark", "connection-status", "outbound-interface", "set connection-mark", "state",
        ],
        "name": ["set"],
    }
    for caps in (caps14, caps15):
        assert caps["queue_option_values"] == ["bypass", "fanout"]
        assert caps["custom_default_actions"] == ["drop", "jump", "reject", "return", "accept", "continue"]
        assert caps["base_default_actions"] == ["drop", "accept"]
    assert caps14["state_values"] == []
    assert caps14["connection_status_nat_values"] == []
    assert caps14["group_types"] == []
    assert caps14["limit_rate_units"] == caps14["weekdays"] == []
    assert caps15["limit_rate_units"] == ["second", "minute", "hour", "day"]
    assert caps15["weekdays"] == ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
    assert caps15["state_values"] == ["established", "invalid", "new", "related"]
    assert caps15["connection_status_nat_values"] == ["destination", "source"]


BASE_CHAINS = ["forward", "input", "output", "prerouting"]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("chain", BASE_CHAINS)
def test_bridge_supported_chains_match_mapper_paths(version, chain):
    caps = BridgeFirewallBatchBuilder(version=version).get_capabilities()
    supported = chain in caps["supported_chains"]
    for method, args in [
        ("set_chain", (chain,)),
        ("set_chain_default_action", (chain, "accept")),
        ("set_rule", (chain, 10)),
        ("set_rule_action", (chain, 10, "accept")),
    ]:
        assert _emits(version, method, args) is supported, (method, chain)
    assert supported is (version == "1.5" or chain == "forward")


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_bridge_custom_chains_on_both_versions(version):
    assert _emits(version, "set_rule_action", ("MYCHAIN", 10, "drop")) is True


ALL_ACTIONS = ["accept", "continue", "jump", "return", "drop", "queue", "notrack", "reject"]
BASE_ACTIONS = ["accept", "continue", "jump", "return", "drop", "queue"]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("chain", BASE_CHAINS + ["MYCHAIN"])
@pytest.mark.parametrize("action", ALL_ACTIONS)
def test_bridge_rule_actions_match_mapper(version, chain, action):
    caps = BridgeFirewallBatchBuilder(version=version).get_capabilities()
    if chain not in caps["supported_chains"] and chain != "MYCHAIN":
        assert chain not in caps["chain_actions"]
        return
    listed = caps["chain_actions"].get(chain, caps["supported_actions"])
    assert _emits(version, "set_rule_action", (chain, 10, action)) is (action in listed)
    # Rule action node.def: every chain takes the base six; only the 1.5
    # prerouting chain adds notrack and reject.
    prerouting_extra = version == "1.5" and chain == "prerouting" and action in ("notrack", "reject")
    assert (action in listed) is (action in BASE_ACTIONS or prerouting_extra)


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_bridge_action_lists(version):
    caps = BridgeFirewallBatchBuilder(version=version).get_capabilities()
    assert caps["supported_actions"] == BASE_ACTIONS
    assert sorted(caps["chain_actions"]) == sorted(caps["supported_chains"])
    has_notrack = any("notrack" in actions for actions in caps["chain_actions"].values())
    assert has_notrack is (version == "1.5")


# 1.5 verify rejects an empty plain container under a rule ("Configuration
# node <x> may not be empty"), so the screen deletes the container instead of
# its last child. Every plain container needs a node-delete op.
CONTAINER_DELETES = [
    ("delete_rule_source", ["source"], False),
    ("delete_rule_destination", ["destination"], False),
    ("delete_rule_source_groups", ["source", "group"], True),
    ("delete_rule_destination_groups", ["destination", "group"], True),
    ("delete_rule_vlan", ["vlan"], False),
    ("delete_rule_inbound_interface", ["inbound-interface"], False),
    ("delete_rule_outbound_interface", ["outbound-interface"], False),
    ("delete_rule_log_options", ["log-options"], False),
    ("delete_rule_time", ["time"], True),
    ("delete_rule_limit", ["limit"], True),
    ("delete_rule_tcp", ["tcp"], True),
    ("delete_rule_tcp_flags", ["tcp", "flags"], True),
    ("delete_rule_tcp_flags_not", ["tcp", "flags", "not"], True),
    ("delete_rule_icmp", ["icmp"], True),
    ("delete_rule_icmpv6", ["icmpv6"], True),
    ("delete_rule_set", ["set"], True),
    ("delete_rule_ttl", ["ttl"], True),
    ("delete_rule_hop_limit", ["hop-limit"], True),
    ("delete_rule_fragment", ["fragment"], True),
    ("delete_rule_ipsec", ["ipsec"], True),
    ("delete_rule_connection_status", ["connection-status"], True),
]


@pytest.mark.parametrize("method, tail, v15_only", CONTAINER_DELETES)
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_every_rule_container_has_a_node_delete(method, tail, v15_only, version):
    rule = ["firewall", "bridge", "forward", "filter", "rule", "10"]
    if v15_only and version == "1.4":
        assert _emits(version, method, ("forward", 10)) is False
        return
    _run(version, method, ("forward", 10), "delete", rule + tail)


@pytest.mark.parametrize("prefix", ["inbound", "outbound"])
def test_interface_name_and_node_are_separate_ops(prefix):
    builder = BridgeFirewallBatchBuilder(version="1.4")
    getattr(builder, f"delete_rule_{prefix}_interface_name")("forward", 10)
    getattr(builder, f"delete_rule_{prefix}_interface")("forward", 10)
    assert [op["path"][-2:] for op in builder.get_operations()] == [
        [f"{prefix}-interface", "name"], ["10", f"{prefix}-interface"],
    ]
    assert not hasattr(builder, f"set_rule_{prefix}_interface")
