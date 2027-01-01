"""Golden (method, args, op, expected_path) cases for WirelessInterfaceBatchBuilder.

Every set/delete op of the builder has one row. COMMON_CASES run on 1.4 and
1.5; V14_ONLY_CASES is the leaf only the 1.4 lab has (country-code) and raises
ValueError on 1.5; V15_ONLY_CASES are the leaves only the 1.5 lab has (bssid,
security wpa username, and on every level dhcpv6 no-request-dns /
no-request-domain-name and ipv6 address interface-identifier) and raise ValueError on 1.4. Paths were walked
against both labs' node.def lists (1.4.3 and rolling); sample values are ones
the lab validators accept.
"""

import inspect
import re
from pathlib import Path

import pytest

from vyos_builders.interfaces.ethernet import EthernetInterfaceBuilderMixin
from vyos_builders.interfaces.wireless import WirelessInterfaceBatchBuilder
from vyos_builders.interfaces.wwan import WwanInterfaceBatchBuilder

ROLLING = "2026.09.23-0027-rolling"
BUILDER = Path(__file__).resolve().parents[1] / "vyos_builders/interfaces/wireless.py"
BASE = ["interfaces", "wireless", "wlan0"]


def _run(version, method, args, op, expected_path):
    builder = WirelessInterfaceBatchBuilder(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]


def _ops(cls):
    """Every set_/delete_/create_ op of a builder with its parameter names."""
    return {
        name: [p for p in inspect.signature(fn).parameters if p != "self"]
        for name, fn in inspect.getmembers(cls, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }


COMMON_CASES = [
    ('delete_cap_he', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'he']),
    ('delete_cap_he_antenna_pattern_fixed', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'he', 'antenna-pattern-fixed']),
    ('delete_cap_he_beamform', ('wlan0', 'multi-user-beamformer'), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'he', 'beamform', 'multi-user-beamformer']),
    ('delete_cap_he_beamform_all', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'he', 'beamform']),
    ('delete_cap_he_bss_color', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'he', 'bss-color']),
    ('delete_cap_he_center_channel_freq', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'he', 'center-channel-freq']),
    ('delete_cap_he_center_channel_freq_1', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'he', 'center-channel-freq', 'freq-1']),
    ('delete_cap_he_center_channel_freq_2', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'he', 'center-channel-freq', 'freq-2']),
    ('delete_cap_he_channel_set_width', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'he', 'channel-set-width']),
    ('delete_cap_he_coding_scheme', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'he', 'coding-scheme']),
    ('delete_cap_ht', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht']),
    ('delete_cap_ht_40mhz_incapable', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', '40mhz-incapable']),
    ('delete_cap_ht_auto_powersave', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'auto-powersave']),
    ('delete_cap_ht_channel_set_width', ('wlan0', 'ht40+'), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'channel-set-width', 'ht40+']),
    ('delete_cap_ht_channel_set_width_all', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'channel-set-width']),
    ('delete_cap_ht_delayed_block_ack', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'delayed-block-ack']),
    ('delete_cap_ht_dsss_cck_40', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'dsss-cck-40']),
    ('delete_cap_ht_greenfield', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'greenfield']),
    ('delete_cap_ht_ldpc', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'ldpc']),
    ('delete_cap_ht_lsig_protection', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'lsig-protection']),
    ('delete_cap_ht_max_amsdu', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'max-amsdu']),
    ('delete_cap_ht_short_gi', ('wlan0', '40'), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'short-gi', '40']),
    ('delete_cap_ht_short_gi_all', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'short-gi']),
    ('delete_cap_ht_smps', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'smps']),
    ('delete_cap_ht_stbc', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'stbc']),
    ('delete_cap_ht_stbc_rx', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'stbc', 'rx']),
    ('delete_cap_ht_stbc_tx', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'stbc', 'tx']),
    ('delete_cap_require_he', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'require-he']),
    ('delete_cap_require_ht', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'require-ht']),
    ('delete_cap_require_vht', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'require-vht']),
    ('delete_cap_vht', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht']),
    ('delete_cap_vht_antenna_count', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'antenna-count']),
    ('delete_cap_vht_antenna_pattern_fixed', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'antenna-pattern-fixed']),
    ('delete_cap_vht_beamform', ('wlan0', 'single-user-beamformee'), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'beamform', 'single-user-beamformee']),
    ('delete_cap_vht_beamform_all', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'beamform']),
    ('delete_cap_vht_center_channel_freq', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'center-channel-freq']),
    ('delete_cap_vht_center_channel_freq_1', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'center-channel-freq', 'freq-1']),
    ('delete_cap_vht_center_channel_freq_2', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'center-channel-freq', 'freq-2']),
    ('delete_cap_vht_channel_set_width', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'channel-set-width']),
    ('delete_cap_vht_ldpc', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'ldpc']),
    ('delete_cap_vht_link_adaptation', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'link-adaptation']),
    ('delete_cap_vht_max_mpdu', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'max-mpdu']),
    ('delete_cap_vht_max_mpdu_exp', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'max-mpdu-exp']),
    ('delete_cap_vht_short_gi', ('wlan0', '80'), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'short-gi', '80']),
    ('delete_cap_vht_short_gi_all', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'short-gi']),
    ('delete_cap_vht_stbc', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'stbc']),
    ('delete_cap_vht_stbc_rx', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'stbc', 'rx']),
    ('delete_cap_vht_stbc_tx', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'stbc', 'tx']),
    ('delete_cap_vht_tx_powersave', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'tx-powersave']),
    ('delete_cap_vht_vht_cf', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'vht-cf']),
    ('delete_capabilities', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'capabilities']),
    ('delete_dhcp_options', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'dhcp-options']),
    ('delete_dhcp_options_client_id', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'dhcp-options', 'client-id']),
    ('delete_dhcp_options_default_route_distance', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'dhcp-options', 'default-route-distance']),
    ('delete_dhcp_options_host_name', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'dhcp-options', 'host-name']),
    ('delete_dhcp_options_mtu', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'dhcp-options', 'mtu']),
    ('delete_dhcp_options_no_default_route', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'dhcp-options', 'no-default-route']),
    ('delete_dhcp_options_reject', ('wlan0', '192.0.2.1'), 'delete', ['interfaces', 'wireless', 'wlan0', 'dhcp-options', 'reject', '192.0.2.1']),
    ('delete_dhcp_options_user_class', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'dhcp-options', 'user-class']),
    ('delete_dhcp_options_vendor_class_id', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'dhcp-options', 'vendor-class-id']),
    ('delete_dhcpv6_options', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options']),
    ('delete_dhcpv6_options_duid', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'duid']),
    ('delete_dhcpv6_options_no_release', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'no-release']),
    ('delete_dhcpv6_options_parameters_only', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'parameters-only']),
    ('delete_dhcpv6_options_pd', ('wlan0', '0'), 'delete', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'pd', '0']),
    ('delete_dhcpv6_options_pd_interface', ('wlan0', '0', 'eth1'), 'delete', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'pd', '0', 'interface', 'eth1']),
    ('delete_dhcpv6_options_pd_interface_address', ('wlan0', '0', 'eth1'), 'delete', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'pd', '0', 'interface', 'eth1', 'address']),
    ('delete_dhcpv6_options_pd_interface_sla_id', ('wlan0', '0', 'eth1'), 'delete', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'pd', '0', 'interface', 'eth1', 'sla-id']),
    ('delete_dhcpv6_options_pd_length', ('wlan0', '0'), 'delete', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'pd', '0', 'length']),
    ('delete_dhcpv6_options_rapid_commit', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'rapid-commit']),
    ('delete_dhcpv6_options_temporary', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'temporary']),
    ('delete_disable_broadcast_ssid', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'disable-broadcast-ssid']),
    ('delete_disable_link_detect', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'disable-link-detect']),
    ('delete_enable_bf_protection', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'enable-bf-protection']),
    ('delete_expunge_failing_stations', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'expunge-failing-stations']),
    ('delete_interface', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0']),
    ('delete_interface_address', ('wlan0', '192.0.2.1/24'), 'delete', ['interfaces', 'wireless', 'wlan0', 'address', '192.0.2.1/24']),
    ('delete_interface_channel', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'channel']),
    ('delete_interface_description', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'description']),
    ('delete_interface_disable', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'disable']),
    ('delete_interface_hw_id', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'hw-id']),
    ('delete_interface_mac', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'mac']),
    ('delete_interface_mode', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'mode']),
    ('delete_interface_physical_device', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'physical-device']),
    ('delete_interface_ssid', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ssid']),
    ('delete_interface_type', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'type']),
    ('delete_interface_vrf', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'vrf']),
    ('delete_ip', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ip']),
    ('delete_ip_adjust_mss', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ip', 'adjust-mss']),
    ('delete_ip_arp_cache_timeout', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ip', 'arp-cache-timeout']),
    ('delete_ip_disable_arp_filter', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ip', 'disable-arp-filter']),
    ('delete_ip_disable_forwarding', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ip', 'disable-forwarding']),
    ('delete_ip_enable_arp_accept', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ip', 'enable-arp-accept']),
    ('delete_ip_enable_arp_announce', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ip', 'enable-arp-announce']),
    ('delete_ip_enable_arp_ignore', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ip', 'enable-arp-ignore']),
    ('delete_ip_enable_directed_broadcast', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ip', 'enable-directed-broadcast']),
    ('delete_ip_enable_proxy_arp', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ip', 'enable-proxy-arp']),
    ('delete_ip_proxy_arp_pvlan', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ip', 'proxy-arp-pvlan']),
    ('delete_ip_source_validation', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ip', 'source-validation']),
    ('delete_ipv6', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ipv6']),
    ('delete_ipv6_accept_dad', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ipv6', 'accept-dad']),
    ('delete_ipv6_address', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ipv6', 'address']),
    ('delete_ipv6_address_autoconf', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ipv6', 'address', 'autoconf']),
    ('delete_ipv6_address_eui64', ('wlan0', '2001:db8:1::/64'), 'delete', ['interfaces', 'wireless', 'wlan0', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('delete_ipv6_address_no_default_link_local', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ipv6', 'address', 'no-default-link-local']),
    ('delete_ipv6_adjust_mss', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ipv6', 'adjust-mss']),
    ('delete_ipv6_base_reachable_time', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ipv6', 'base-reachable-time']),
    ('delete_ipv6_disable_forwarding', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ipv6', 'disable-forwarding']),
    ('delete_ipv6_dup_addr_detect_transmits', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ipv6', 'dup-addr-detect-transmits']),
    ('delete_ipv6_source_validation', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ipv6', 'source-validation']),
    ('delete_isolate_stations', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'isolate-stations']),
    ('delete_max_stations', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'max-stations']),
    ('delete_mgmt_frame_protection', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'mgmt-frame-protection']),
    ('delete_mirror', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'mirror']),
    ('delete_mirror_egress', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'mirror', 'egress']),
    ('delete_mirror_ingress', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'mirror', 'ingress']),
    ('delete_per_client_thread', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'per-client-thread']),
    ('delete_redirect', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'redirect']),
    ('delete_reduce_transmit_power', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'reduce-transmit-power']),
    ('delete_security', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'security']),
    ('delete_security_station_accept', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'security', 'station-address', 'accept']),
    ('delete_security_station_accept_mac', ('wlan0', '00:11:22:33:44:55'), 'delete', ['interfaces', 'wireless', 'wlan0', 'security', 'station-address', 'accept', 'mac', '00:11:22:33:44:55']),
    ('delete_security_station_address', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'security', 'station-address']),
    ('delete_security_station_address_mode', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'security', 'station-address', 'mode']),
    ('delete_security_station_deny', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'security', 'station-address', 'deny']),
    ('delete_security_station_deny_mac', ('wlan0', '00:11:22:33:44:66'), 'delete', ['interfaces', 'wireless', 'wlan0', 'security', 'station-address', 'deny', 'mac', '00:11:22:33:44:66']),
    ('delete_security_wep', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'security', 'wep']),
    ('delete_security_wep_key_all', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'security', 'wep', 'key']),
    ('delete_security_wpa', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa']),
    ('delete_security_wpa_cipher', ('wlan0', 'CCMP'), 'delete', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'cipher', 'CCMP']),
    ('delete_security_wpa_cipher_all', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'cipher']),
    ('delete_security_wpa_group_cipher', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'group-cipher']),
    ('delete_security_wpa_group_mgmt_cipher', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'group-mgmt-cipher']),
    ('delete_security_wpa_mode', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'mode']),
    ('delete_security_wpa_passphrase', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'passphrase']),
    ('delete_security_wpa_radius', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'radius']),
    ('delete_security_wpa_radius_server', ('wlan0', '192.0.2.1'), 'delete', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'radius', 'server', '192.0.2.1']),
    ('delete_security_wpa_radius_server_accounting', ('wlan0', '192.0.2.1'), 'delete', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'radius', 'server', '192.0.2.1', 'accounting']),
    ('delete_security_wpa_radius_server_disable', ('wlan0', '192.0.2.1'), 'delete', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'radius', 'server', '192.0.2.1', 'disable']),
    ('delete_security_wpa_radius_server_port', ('wlan0', '192.0.2.1'), 'delete', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'radius', 'server', '192.0.2.1', 'port']),
    ('delete_security_wpa_radius_source_address', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'radius', 'source-address']),
    ('delete_stationary_ap', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'stationary-ap']),
    ('set_cap_he', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'he']),
    ('set_cap_he_antenna_pattern_fixed', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'he', 'antenna-pattern-fixed']),
    ('set_cap_he_beamform', ('wlan0', 'multi-user-beamformer'), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'he', 'beamform', 'multi-user-beamformer']),
    ('set_cap_he_bss_color', ('wlan0', '13'), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'he', 'bss-color', '13']),
    ('set_cap_he_center_channel_freq_1', ('wlan0', '7'), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'he', 'center-channel-freq', 'freq-1', '7']),
    ('set_cap_he_center_channel_freq_2', ('wlan0', '23'), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'he', 'center-channel-freq', 'freq-2', '23']),
    ('set_cap_he_channel_set_width', ('wlan0', '131'), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'he', 'channel-set-width', '131']),
    ('set_cap_he_coding_scheme', ('wlan0', '2'), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'he', 'coding-scheme', '2']),
    ('set_cap_ht', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht']),
    ('set_cap_ht_40mhz_incapable', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', '40mhz-incapable']),
    ('set_cap_ht_auto_powersave', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'auto-powersave']),
    ('set_cap_ht_channel_set_width', ('wlan0', 'ht40+'), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'channel-set-width', 'ht40+']),
    ('set_cap_ht_delayed_block_ack', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'delayed-block-ack']),
    ('set_cap_ht_dsss_cck_40', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'dsss-cck-40']),
    ('set_cap_ht_greenfield', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'greenfield']),
    ('set_cap_ht_ldpc', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'ldpc']),
    ('set_cap_ht_lsig_protection', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'lsig-protection']),
    ('set_cap_ht_max_amsdu', ('wlan0', '7935'), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'max-amsdu', '7935']),
    ('set_cap_ht_short_gi', ('wlan0', '40'), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'short-gi', '40']),
    ('set_cap_ht_smps', ('wlan0', 'static'), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'smps', 'static']),
    ('set_cap_ht_stbc_rx', ('wlan0', '12'), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'stbc', 'rx', '12']),
    ('set_cap_ht_stbc_tx', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'ht', 'stbc', 'tx']),
    ('set_cap_require_he', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'require-he']),
    ('set_cap_require_ht', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'require-ht']),
    ('set_cap_require_vht', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'require-vht']),
    ('set_cap_vht', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht']),
    ('set_cap_vht_antenna_count', ('wlan0', '4'), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'antenna-count', '4']),
    ('set_cap_vht_antenna_pattern_fixed', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'antenna-pattern-fixed']),
    ('set_cap_vht_beamform', ('wlan0', 'single-user-beamformee'), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'beamform', 'single-user-beamformee']),
    ('set_cap_vht_center_channel_freq_1', ('wlan0', '42'), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'center-channel-freq', 'freq-1', '42']),
    ('set_cap_vht_center_channel_freq_2', ('wlan0', '58'), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'center-channel-freq', 'freq-2', '58']),
    ('set_cap_vht_channel_set_width', ('wlan0', '1'), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'channel-set-width', '1']),
    ('set_cap_vht_ldpc', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'ldpc']),
    ('set_cap_vht_link_adaptation', ('wlan0', 'both'), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'link-adaptation', 'both']),
    ('set_cap_vht_max_mpdu', ('wlan0', '11454'), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'max-mpdu', '11454']),
    ('set_cap_vht_max_mpdu_exp', ('wlan0', '7'), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'max-mpdu-exp', '7']),
    ('set_cap_vht_short_gi', ('wlan0', '80'), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'short-gi', '80']),
    ('set_cap_vht_stbc_rx', ('wlan0', '1234'), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'stbc', 'rx', '1234']),
    ('set_cap_vht_stbc_tx', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'stbc', 'tx']),
    ('set_cap_vht_tx_powersave', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'tx-powersave']),
    ('set_cap_vht_vht_cf', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities', 'vht', 'vht-cf']),
    ('set_capabilities', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'capabilities']),
    ('set_dhcp_options_client_id', ('wlan0', 'client1'), 'set', ['interfaces', 'wireless', 'wlan0', 'dhcp-options', 'client-id', 'client1']),
    ('set_dhcp_options_default_route_distance', ('wlan0', '10'), 'set', ['interfaces', 'wireless', 'wlan0', 'dhcp-options', 'default-route-distance', '10']),
    ('set_dhcp_options_host_name', ('wlan0', 'host1'), 'set', ['interfaces', 'wireless', 'wlan0', 'dhcp-options', 'host-name', 'host1']),
    ('set_dhcp_options_mtu', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'dhcp-options', 'mtu']),
    ('set_dhcp_options_no_default_route', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'dhcp-options', 'no-default-route']),
    ('set_dhcp_options_reject', ('wlan0', '192.0.2.1'), 'set', ['interfaces', 'wireless', 'wlan0', 'dhcp-options', 'reject', '192.0.2.1']),
    ('set_dhcp_options_user_class', ('wlan0', 'class1'), 'set', ['interfaces', 'wireless', 'wlan0', 'dhcp-options', 'user-class', 'class1']),
    ('set_dhcp_options_vendor_class_id', ('wlan0', 'vendor1'), 'set', ['interfaces', 'wireless', 'wlan0', 'dhcp-options', 'vendor-class-id', 'vendor1']),
    ('set_dhcpv6_options_duid', ('wlan0', '00:01:00:01'), 'set', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'duid', '00:01:00:01']),
    ('set_dhcpv6_options_no_release', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'no-release']),
    ('set_dhcpv6_options_parameters_only', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'parameters-only']),
    ('set_dhcpv6_options_pd', ('wlan0', '0'), 'set', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'pd', '0']),
    ('set_dhcpv6_options_pd_interface', ('wlan0', '0', 'eth1'), 'set', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'pd', '0', 'interface', 'eth1']),
    ('set_dhcpv6_options_pd_interface_address', ('wlan0', '0', 'eth1', '1'), 'set', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'pd', '0', 'interface', 'eth1', 'address', '1']),
    ('set_dhcpv6_options_pd_interface_sla_id', ('wlan0', '0', 'eth1', '2'), 'set', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'pd', '0', 'interface', 'eth1', 'sla-id', '2']),
    ('set_dhcpv6_options_pd_length', ('wlan0', '0', '56'), 'set', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'pd', '0', 'length', '56']),
    ('set_dhcpv6_options_rapid_commit', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'rapid-commit']),
    ('set_dhcpv6_options_temporary', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'temporary']),
    ('set_disable_broadcast_ssid', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'disable-broadcast-ssid']),
    ('set_disable_link_detect', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'disable-link-detect']),
    ('set_enable_bf_protection', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'enable-bf-protection']),
    ('set_expunge_failing_stations', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'expunge-failing-stations']),
    ('set_interface_address', ('wlan0', '192.0.2.1/24'), 'set', ['interfaces', 'wireless', 'wlan0', 'address', '192.0.2.1/24']),
    ('set_interface_channel', ('wlan0', '36'), 'set', ['interfaces', 'wireless', 'wlan0', 'channel', '36']),
    ('set_interface_description', ('wlan0', 'uplink'), 'set', ['interfaces', 'wireless', 'wlan0', 'description', 'uplink']),
    ('set_interface_disable', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'disable']),
    ('set_interface_hw_id', ('wlan0', '02:00:00:00:00:00'), 'set', ['interfaces', 'wireless', 'wlan0', 'hw-id', '02:00:00:00:00:00']),
    ('set_interface_mac', ('wlan0', '02:00:00:aa:bb:cc'), 'set', ['interfaces', 'wireless', 'wlan0', 'mac', '02:00:00:aa:bb:cc']),
    ('set_interface_mode', ('wlan0', 'ac'), 'set', ['interfaces', 'wireless', 'wlan0', 'mode', 'ac']),
    ('set_interface_physical_device', ('wlan0', 'phy0'), 'set', ['interfaces', 'wireless', 'wlan0', 'physical-device', 'phy0']),
    ('set_interface_ssid', ('wlan0', 'T-AP'), 'set', ['interfaces', 'wireless', 'wlan0', 'ssid', 'T-AP']),
    ('set_interface_type', ('wlan0', 'access-point'), 'set', ['interfaces', 'wireless', 'wlan0', 'type', 'access-point']),
    ('set_interface_vrf', ('wlan0', 'red'), 'set', ['interfaces', 'wireless', 'wlan0', 'vrf', 'red']),
    ('set_ip_adjust_mss', ('wlan0', '1400'), 'set', ['interfaces', 'wireless', 'wlan0', 'ip', 'adjust-mss', '1400']),
    ('set_ip_arp_cache_timeout', ('wlan0', '300'), 'set', ['interfaces', 'wireless', 'wlan0', 'ip', 'arp-cache-timeout', '300']),
    ('set_ip_disable_arp_filter', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'ip', 'disable-arp-filter']),
    ('set_ip_disable_forwarding', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'ip', 'disable-forwarding']),
    ('set_ip_enable_arp_accept', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'ip', 'enable-arp-accept']),
    ('set_ip_enable_arp_announce', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'ip', 'enable-arp-announce']),
    ('set_ip_enable_arp_ignore', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'ip', 'enable-arp-ignore']),
    ('set_ip_enable_directed_broadcast', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'ip', 'enable-directed-broadcast']),
    ('set_ip_enable_proxy_arp', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'ip', 'enable-proxy-arp']),
    ('set_ip_proxy_arp_pvlan', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'ip', 'proxy-arp-pvlan']),
    ('set_ip_source_validation', ('wlan0', 'strict'), 'set', ['interfaces', 'wireless', 'wlan0', 'ip', 'source-validation', 'strict']),
    ('set_ipv6_accept_dad', ('wlan0', '2'), 'set', ['interfaces', 'wireless', 'wlan0', 'ipv6', 'accept-dad', '2']),
    ('set_ipv6_address_autoconf', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'ipv6', 'address', 'autoconf']),
    ('set_ipv6_address_eui64', ('wlan0', '2001:db8:1::/64'), 'set', ['interfaces', 'wireless', 'wlan0', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('set_ipv6_address_no_default_link_local', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'ipv6', 'address', 'no-default-link-local']),
    ('set_ipv6_adjust_mss', ('wlan0', 'clamp-mss-to-pmtu'), 'set', ['interfaces', 'wireless', 'wlan0', 'ipv6', 'adjust-mss', 'clamp-mss-to-pmtu']),
    ('set_ipv6_base_reachable_time', ('wlan0', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'ipv6', 'base-reachable-time', '30']),
    ('set_ipv6_disable_forwarding', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'ipv6', 'disable-forwarding']),
    ('set_ipv6_dup_addr_detect_transmits', ('wlan0', '1'), 'set', ['interfaces', 'wireless', 'wlan0', 'ipv6', 'dup-addr-detect-transmits', '1']),
    ('set_ipv6_source_validation', ('wlan0', 'loose'), 'set', ['interfaces', 'wireless', 'wlan0', 'ipv6', 'source-validation', 'loose']),
    ('set_isolate_stations', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'isolate-stations']),
    ('set_max_stations', ('wlan0', '10'), 'set', ['interfaces', 'wireless', 'wlan0', 'max-stations', '10']),
    ('set_mgmt_frame_protection', ('wlan0', 'optional'), 'set', ['interfaces', 'wireless', 'wlan0', 'mgmt-frame-protection', 'optional']),
    ('set_mirror_egress', ('wlan0', 'eth2'), 'set', ['interfaces', 'wireless', 'wlan0', 'mirror', 'egress', 'eth2']),
    ('set_mirror_ingress', ('wlan0', 'eth1'), 'set', ['interfaces', 'wireless', 'wlan0', 'mirror', 'ingress', 'eth1']),
    ('set_per_client_thread', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'per-client-thread']),
    ('set_redirect', ('wlan0', 'eth3'), 'set', ['interfaces', 'wireless', 'wlan0', 'redirect', 'eth3']),
    ('set_reduce_transmit_power', ('wlan0', '3'), 'set', ['interfaces', 'wireless', 'wlan0', 'reduce-transmit-power', '3']),
    ('set_security_station_accept_mac', ('wlan0', '00:11:22:33:44:55'), 'set', ['interfaces', 'wireless', 'wlan0', 'security', 'station-address', 'accept', 'mac', '00:11:22:33:44:55']),
    ('set_security_station_address_mode', ('wlan0', 'deny'), 'set', ['interfaces', 'wireless', 'wlan0', 'security', 'station-address', 'mode', 'deny']),
    ('set_security_station_deny_mac', ('wlan0', '00:11:22:33:44:66'), 'set', ['interfaces', 'wireless', 'wlan0', 'security', 'station-address', 'deny', 'mac', '00:11:22:33:44:66']),
    ('set_security_wep_key', ('wlan0', '0123456789'), 'set', ['interfaces', 'wireless', 'wlan0', 'security', 'wep', 'key', '0123456789']),
    ('set_security_wpa_cipher', ('wlan0', 'CCMP'), 'set', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'cipher', 'CCMP']),
    ('set_security_wpa_group_cipher', ('wlan0', 'GCMP'), 'set', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'group-cipher', 'GCMP']),
    ('set_security_wpa_group_mgmt_cipher', ('wlan0', 'AES-128-CMAC'), 'set', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'group-mgmt-cipher', 'AES-128-CMAC']),
    ('set_security_wpa_mode', ('wlan0', 'wpa2'), 'set', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'mode', 'wpa2']),
    ('set_security_wpa_passphrase', ('wlan0', '12345678'), 'set', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'passphrase', '12345678']),
    ('set_security_wpa_radius_server', ('wlan0', '192.0.2.1'), 'set', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'radius', 'server', '192.0.2.1']),
    ('set_security_wpa_radius_server_accounting', ('wlan0', '192.0.2.1'), 'set', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'radius', 'server', '192.0.2.1', 'accounting']),
    ('set_security_wpa_radius_server_disable', ('wlan0', '192.0.2.1'), 'set', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'radius', 'server', '192.0.2.1', 'disable']),
    ('set_security_wpa_radius_server_key', ('wlan0', '192.0.2.1', 'secret1'), 'set', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'radius', 'server', '192.0.2.1', 'key', 'secret1']),
    ('set_security_wpa_radius_server_port', ('wlan0', '192.0.2.1', '1813'), 'set', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'radius', 'server', '192.0.2.1', 'port', '1813']),
    ('set_security_wpa_radius_source_address', ('wlan0', '192.0.2.9'), 'set', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'radius', 'source-address', '192.0.2.9']),
    ('set_stationary_ap', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'stationary-ap']),
    ('delete_vif', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100']),
    ('delete_vif_address', ('wlan0', '100', '192.0.2.1/24'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'address', '192.0.2.1/24']),
    ('delete_vif_c', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30']),
    ('delete_vif_c_address', ('wlan0', '200', '30', '192.0.2.1/24'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'address', '192.0.2.1/24']),
    ('delete_vif_c_description', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'description']),
    ('delete_vif_c_dhcp_options', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options']),
    ('delete_vif_c_dhcp_options_client_id', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'client-id']),
    ('delete_vif_c_dhcp_options_default_route_distance', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'default-route-distance']),
    ('delete_vif_c_dhcp_options_host_name', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'host-name']),
    ('delete_vif_c_dhcp_options_mtu', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'mtu']),
    ('delete_vif_c_dhcp_options_no_default_route', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'no-default-route']),
    ('delete_vif_c_dhcp_options_reject', ('wlan0', '200', '30', '192.0.2.1'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'reject', '192.0.2.1']),
    ('delete_vif_c_dhcp_options_user_class', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'user-class']),
    ('delete_vif_c_dhcp_options_vendor_class_id', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'vendor-class-id']),
    ('delete_vif_c_dhcpv6_options', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options']),
    ('delete_vif_c_dhcpv6_options_duid', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'duid']),
    ('delete_vif_c_dhcpv6_options_no_release', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-release']),
    ('delete_vif_c_dhcpv6_options_parameters_only', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'parameters-only']),
    ('delete_vif_c_dhcpv6_options_pd', ('wlan0', '200', '30', '0'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0']),
    ('delete_vif_c_dhcpv6_options_pd_interface', ('wlan0', '200', '30', '0', 'dum0'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('delete_vif_c_dhcpv6_options_pd_interface_address', ('wlan0', '200', '30', '0', 'dum0'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address']),
    ('delete_vif_c_dhcpv6_options_pd_interface_sla_id', ('wlan0', '200', '30', '0', 'dum0'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id']),
    ('delete_vif_c_dhcpv6_options_pd_length', ('wlan0', '200', '30', '0'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'length']),
    ('delete_vif_c_dhcpv6_options_rapid_commit', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'rapid-commit']),
    ('delete_vif_c_dhcpv6_options_temporary', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'temporary']),
    ('delete_vif_c_disable', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'disable']),
    ('delete_vif_c_disable_link_detect', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'disable-link-detect']),
    ('delete_vif_c_ip', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ip']),
    ('delete_vif_c_ip_adjust_mss', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ip', 'adjust-mss']),
    ('delete_vif_c_ip_arp_cache_timeout', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ip', 'arp-cache-timeout']),
    ('delete_vif_c_ip_disable_arp_filter', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ip', 'disable-arp-filter']),
    ('delete_vif_c_ip_disable_forwarding', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ip', 'disable-forwarding']),
    ('delete_vif_c_ip_enable_arp_accept', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-accept']),
    ('delete_vif_c_ip_enable_arp_announce', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-announce']),
    ('delete_vif_c_ip_enable_arp_ignore', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-ignore']),
    ('delete_vif_c_ip_enable_directed_broadcast', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-directed-broadcast']),
    ('delete_vif_c_ip_enable_proxy_arp', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-proxy-arp']),
    ('delete_vif_c_ip_proxy_arp_pvlan', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ip', 'proxy-arp-pvlan']),
    ('delete_vif_c_ip_source_validation', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ip', 'source-validation']),
    ('delete_vif_c_ipv6', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ipv6']),
    ('delete_vif_c_ipv6_accept_dad', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'accept-dad']),
    ('delete_vif_c_ipv6_address', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address']),
    ('delete_vif_c_ipv6_address_autoconf', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'autoconf']),
    ('delete_vif_c_ipv6_address_eui64', ('wlan0', '200', '30', '2001:db8:1::/64'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('delete_vif_c_ipv6_address_no_default_link_local', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'no-default-link-local']),
    ('delete_vif_c_ipv6_adjust_mss', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'adjust-mss']),
    ('delete_vif_c_ipv6_base_reachable_time', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'base-reachable-time']),
    ('delete_vif_c_ipv6_disable_forwarding', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'disable-forwarding']),
    ('delete_vif_c_ipv6_dup_addr_detect_transmits', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'dup-addr-detect-transmits']),
    ('delete_vif_c_ipv6_source_validation', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'source-validation']),
    ('delete_vif_c_mac', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'mac']),
    ('delete_vif_c_mirror', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'mirror']),
    ('delete_vif_c_mirror_egress', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'mirror', 'egress']),
    ('delete_vif_c_mirror_ingress', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'mirror', 'ingress']),
    ('delete_vif_c_mtu', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'mtu']),
    ('delete_vif_c_redirect', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'redirect']),
    ('delete_vif_c_vrf', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'vrf']),
    ('delete_vif_description', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'description']),
    ('delete_vif_dhcp_options', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcp-options']),
    ('delete_vif_dhcp_options_client_id', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcp-options', 'client-id']),
    ('delete_vif_dhcp_options_default_route_distance', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcp-options', 'default-route-distance']),
    ('delete_vif_dhcp_options_host_name', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcp-options', 'host-name']),
    ('delete_vif_dhcp_options_mtu', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcp-options', 'mtu']),
    ('delete_vif_dhcp_options_no_default_route', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcp-options', 'no-default-route']),
    ('delete_vif_dhcp_options_reject', ('wlan0', '100', '192.0.2.1'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcp-options', 'reject', '192.0.2.1']),
    ('delete_vif_dhcp_options_user_class', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcp-options', 'user-class']),
    ('delete_vif_dhcp_options_vendor_class_id', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcp-options', 'vendor-class-id']),
    ('delete_vif_dhcpv6_options', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options']),
    ('delete_vif_dhcpv6_options_duid', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options', 'duid']),
    ('delete_vif_dhcpv6_options_no_release', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options', 'no-release']),
    ('delete_vif_dhcpv6_options_parameters_only', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options', 'parameters-only']),
    ('delete_vif_dhcpv6_options_pd', ('wlan0', '100', '0'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options', 'pd', '0']),
    ('delete_vif_dhcpv6_options_pd_interface', ('wlan0', '100', '0', 'dum0'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('delete_vif_dhcpv6_options_pd_interface_address', ('wlan0', '100', '0', 'dum0'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address']),
    ('delete_vif_dhcpv6_options_pd_interface_sla_id', ('wlan0', '100', '0', 'dum0'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id']),
    ('delete_vif_dhcpv6_options_pd_length', ('wlan0', '100', '0'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'length']),
    ('delete_vif_dhcpv6_options_rapid_commit', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options', 'rapid-commit']),
    ('delete_vif_dhcpv6_options_temporary', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options', 'temporary']),
    ('delete_vif_disable', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'disable']),
    ('delete_vif_disable_link_detect', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'disable-link-detect']),
    ('delete_vif_egress_qos', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'egress-qos']),
    ('delete_vif_ingress_qos', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ingress-qos']),
    ('delete_vif_ip', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ip']),
    ('delete_vif_ip_adjust_mss', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ip', 'adjust-mss']),
    ('delete_vif_ip_arp_cache_timeout', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ip', 'arp-cache-timeout']),
    ('delete_vif_ip_disable_arp_filter', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ip', 'disable-arp-filter']),
    ('delete_vif_ip_disable_forwarding', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ip', 'disable-forwarding']),
    ('delete_vif_ip_enable_arp_accept', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ip', 'enable-arp-accept']),
    ('delete_vif_ip_enable_arp_announce', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ip', 'enable-arp-announce']),
    ('delete_vif_ip_enable_arp_ignore', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ip', 'enable-arp-ignore']),
    ('delete_vif_ip_enable_directed_broadcast', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ip', 'enable-directed-broadcast']),
    ('delete_vif_ip_enable_proxy_arp', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ip', 'enable-proxy-arp']),
    ('delete_vif_ip_proxy_arp_pvlan', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ip', 'proxy-arp-pvlan']),
    ('delete_vif_ip_source_validation', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ip', 'source-validation']),
    ('delete_vif_ipv6', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ipv6']),
    ('delete_vif_ipv6_accept_dad', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ipv6', 'accept-dad']),
    ('delete_vif_ipv6_address', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ipv6', 'address']),
    ('delete_vif_ipv6_address_autoconf', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ipv6', 'address', 'autoconf']),
    ('delete_vif_ipv6_address_eui64', ('wlan0', '100', '2001:db8:1::/64'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('delete_vif_ipv6_address_no_default_link_local', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ipv6', 'address', 'no-default-link-local']),
    ('delete_vif_ipv6_adjust_mss', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ipv6', 'adjust-mss']),
    ('delete_vif_ipv6_base_reachable_time', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ipv6', 'base-reachable-time']),
    ('delete_vif_ipv6_disable_forwarding', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ipv6', 'disable-forwarding']),
    ('delete_vif_ipv6_dup_addr_detect_transmits', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ipv6', 'dup-addr-detect-transmits']),
    ('delete_vif_ipv6_source_validation', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ipv6', 'source-validation']),
    ('delete_vif_mac', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'mac']),
    ('delete_vif_mirror', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'mirror']),
    ('delete_vif_mirror_egress', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'mirror', 'egress']),
    ('delete_vif_mirror_ingress', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'mirror', 'ingress']),
    ('delete_vif_mtu', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'mtu']),
    ('delete_vif_redirect', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'redirect']),
    ('delete_vif_s', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200']),
    ('delete_vif_s_address', ('wlan0', '200', '192.0.2.1/24'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'address', '192.0.2.1/24']),
    ('delete_vif_s_description', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'description']),
    ('delete_vif_s_dhcp_options', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcp-options']),
    ('delete_vif_s_dhcp_options_client_id', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcp-options', 'client-id']),
    ('delete_vif_s_dhcp_options_default_route_distance', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcp-options', 'default-route-distance']),
    ('delete_vif_s_dhcp_options_host_name', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcp-options', 'host-name']),
    ('delete_vif_s_dhcp_options_mtu', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcp-options', 'mtu']),
    ('delete_vif_s_dhcp_options_no_default_route', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcp-options', 'no-default-route']),
    ('delete_vif_s_dhcp_options_reject', ('wlan0', '200', '192.0.2.1'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcp-options', 'reject', '192.0.2.1']),
    ('delete_vif_s_dhcp_options_user_class', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcp-options', 'user-class']),
    ('delete_vif_s_dhcp_options_vendor_class_id', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcp-options', 'vendor-class-id']),
    ('delete_vif_s_dhcpv6_options', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options']),
    ('delete_vif_s_dhcpv6_options_duid', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options', 'duid']),
    ('delete_vif_s_dhcpv6_options_no_release', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options', 'no-release']),
    ('delete_vif_s_dhcpv6_options_parameters_only', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options', 'parameters-only']),
    ('delete_vif_s_dhcpv6_options_pd', ('wlan0', '200', '0'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0']),
    ('delete_vif_s_dhcpv6_options_pd_interface', ('wlan0', '200', '0', 'dum0'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('delete_vif_s_dhcpv6_options_pd_interface_address', ('wlan0', '200', '0', 'dum0'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address']),
    ('delete_vif_s_dhcpv6_options_pd_interface_sla_id', ('wlan0', '200', '0', 'dum0'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id']),
    ('delete_vif_s_dhcpv6_options_pd_length', ('wlan0', '200', '0'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'length']),
    ('delete_vif_s_dhcpv6_options_rapid_commit', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options', 'rapid-commit']),
    ('delete_vif_s_dhcpv6_options_temporary', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options', 'temporary']),
    ('delete_vif_s_disable', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'disable']),
    ('delete_vif_s_disable_link_detect', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'disable-link-detect']),
    ('delete_vif_s_ip', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ip']),
    ('delete_vif_s_ip_adjust_mss', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ip', 'adjust-mss']),
    ('delete_vif_s_ip_arp_cache_timeout', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ip', 'arp-cache-timeout']),
    ('delete_vif_s_ip_disable_arp_filter', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ip', 'disable-arp-filter']),
    ('delete_vif_s_ip_disable_forwarding', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ip', 'disable-forwarding']),
    ('delete_vif_s_ip_enable_arp_accept', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ip', 'enable-arp-accept']),
    ('delete_vif_s_ip_enable_arp_announce', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ip', 'enable-arp-announce']),
    ('delete_vif_s_ip_enable_arp_ignore', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ip', 'enable-arp-ignore']),
    ('delete_vif_s_ip_enable_directed_broadcast', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ip', 'enable-directed-broadcast']),
    ('delete_vif_s_ip_enable_proxy_arp', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ip', 'enable-proxy-arp']),
    ('delete_vif_s_ip_proxy_arp_pvlan', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ip', 'proxy-arp-pvlan']),
    ('delete_vif_s_ip_source_validation', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ip', 'source-validation']),
    ('delete_vif_s_ipv6', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ipv6']),
    ('delete_vif_s_ipv6_accept_dad', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ipv6', 'accept-dad']),
    ('delete_vif_s_ipv6_address', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ipv6', 'address']),
    ('delete_vif_s_ipv6_address_autoconf', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ipv6', 'address', 'autoconf']),
    ('delete_vif_s_ipv6_address_eui64', ('wlan0', '200', '2001:db8:1::/64'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('delete_vif_s_ipv6_address_no_default_link_local', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ipv6', 'address', 'no-default-link-local']),
    ('delete_vif_s_ipv6_adjust_mss', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ipv6', 'adjust-mss']),
    ('delete_vif_s_ipv6_base_reachable_time', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ipv6', 'base-reachable-time']),
    ('delete_vif_s_ipv6_disable_forwarding', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ipv6', 'disable-forwarding']),
    ('delete_vif_s_ipv6_dup_addr_detect_transmits', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ipv6', 'dup-addr-detect-transmits']),
    ('delete_vif_s_ipv6_source_validation', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ipv6', 'source-validation']),
    ('delete_vif_s_mac', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'mac']),
    ('delete_vif_s_mirror', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'mirror']),
    ('delete_vif_s_mirror_egress', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'mirror', 'egress']),
    ('delete_vif_s_mirror_ingress', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'mirror', 'ingress']),
    ('delete_vif_s_mtu', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'mtu']),
    ('delete_vif_s_protocol', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'protocol']),
    ('delete_vif_s_redirect', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'redirect']),
    ('delete_vif_s_vrf', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vrf']),
    ('delete_vif_vrf', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'vrf']),
    ('set_vif', ('wlan0', '100'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100']),
    ('set_vif_address', ('wlan0', '100', '192.0.2.1/24'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'address', '192.0.2.1/24']),
    ('set_vif_c', ('wlan0', '200', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30']),
    ('set_vif_c_address', ('wlan0', '200', '30', '192.0.2.1/24'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'address', '192.0.2.1/24']),
    ('set_vif_c_description', ('wlan0', '200', '30', 'uplink'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'description', 'uplink']),
    ('set_vif_c_dhcp_options_client_id', ('wlan0', '200', '30', 'client1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'client-id', 'client1']),
    ('set_vif_c_dhcp_options_default_route_distance', ('wlan0', '200', '30', '10'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'default-route-distance', '10']),
    ('set_vif_c_dhcp_options_host_name', ('wlan0', '200', '30', 'host1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'host-name', 'host1']),
    ('set_vif_c_dhcp_options_mtu', ('wlan0', '200', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'mtu']),
    ('set_vif_c_dhcp_options_no_default_route', ('wlan0', '200', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'no-default-route']),
    ('set_vif_c_dhcp_options_reject', ('wlan0', '200', '30', '192.0.2.1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'reject', '192.0.2.1']),
    ('set_vif_c_dhcp_options_user_class', ('wlan0', '200', '30', 'class1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'user-class', 'class1']),
    ('set_vif_c_dhcp_options_vendor_class_id', ('wlan0', '200', '30', 'vendor1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcp-options', 'vendor-class-id', 'vendor1']),
    ('set_vif_c_dhcpv6_options_duid', ('wlan0', '200', '30', '00:01'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'duid', '00:01']),
    ('set_vif_c_dhcpv6_options_no_release', ('wlan0', '200', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-release']),
    ('set_vif_c_dhcpv6_options_parameters_only', ('wlan0', '200', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'parameters-only']),
    ('set_vif_c_dhcpv6_options_pd_interface', ('wlan0', '200', '30', '0', 'dum0'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('set_vif_c_dhcpv6_options_pd_interface_address', ('wlan0', '200', '30', '0', 'dum0', '1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address', '1']),
    ('set_vif_c_dhcpv6_options_pd_interface_sla_id', ('wlan0', '200', '30', '0', 'dum0', '2'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id', '2']),
    ('set_vif_c_dhcpv6_options_pd_length', ('wlan0', '200', '30', '0', '56'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'pd', '0', 'length', '56']),
    ('set_vif_c_dhcpv6_options_rapid_commit', ('wlan0', '200', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'rapid-commit']),
    ('set_vif_c_dhcpv6_options_temporary', ('wlan0', '200', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'temporary']),
    ('set_vif_c_disable', ('wlan0', '200', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'disable']),
    ('set_vif_c_disable_link_detect', ('wlan0', '200', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'disable-link-detect']),
    ('set_vif_c_ip_adjust_mss', ('wlan0', '200', '30', '1400'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ip', 'adjust-mss', '1400']),
    ('set_vif_c_ip_arp_cache_timeout', ('wlan0', '200', '30', '300'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ip', 'arp-cache-timeout', '300']),
    ('set_vif_c_ip_disable_arp_filter', ('wlan0', '200', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ip', 'disable-arp-filter']),
    ('set_vif_c_ip_disable_forwarding', ('wlan0', '200', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ip', 'disable-forwarding']),
    ('set_vif_c_ip_enable_arp_accept', ('wlan0', '200', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-accept']),
    ('set_vif_c_ip_enable_arp_announce', ('wlan0', '200', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-announce']),
    ('set_vif_c_ip_enable_arp_ignore', ('wlan0', '200', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-arp-ignore']),
    ('set_vif_c_ip_enable_directed_broadcast', ('wlan0', '200', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-directed-broadcast']),
    ('set_vif_c_ip_enable_proxy_arp', ('wlan0', '200', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ip', 'enable-proxy-arp']),
    ('set_vif_c_ip_proxy_arp_pvlan', ('wlan0', '200', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ip', 'proxy-arp-pvlan']),
    ('set_vif_c_ip_source_validation', ('wlan0', '200', '30', 'strict'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ip', 'source-validation', 'strict']),
    ('set_vif_c_ipv6_accept_dad', ('wlan0', '200', '30', '1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'accept-dad', '1']),
    ('set_vif_c_ipv6_address_autoconf', ('wlan0', '200', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'autoconf']),
    ('set_vif_c_ipv6_address_eui64', ('wlan0', '200', '30', '2001:db8:1::/64'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('set_vif_c_ipv6_address_no_default_link_local', ('wlan0', '200', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'no-default-link-local']),
    ('set_vif_c_ipv6_adjust_mss', ('wlan0', '200', '30', '1400'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'adjust-mss', '1400']),
    ('set_vif_c_ipv6_base_reachable_time', ('wlan0', '200', '30', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'base-reachable-time', '30']),
    ('set_vif_c_ipv6_disable_forwarding', ('wlan0', '200', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'disable-forwarding']),
    ('set_vif_c_ipv6_dup_addr_detect_transmits', ('wlan0', '200', '30', '1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'dup-addr-detect-transmits', '1']),
    ('set_vif_c_ipv6_source_validation', ('wlan0', '200', '30', 'strict'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'source-validation', 'strict']),
    ('set_vif_c_mac', ('wlan0', '200', '30', '00:53:00:00:00:01'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'mac', '00:53:00:00:00:01']),
    ('set_vif_c_mirror_egress', ('wlan0', '200', '30', 'eth2'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'mirror', 'egress', 'eth2']),
    ('set_vif_c_mirror_ingress', ('wlan0', '200', '30', 'eth2'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'mirror', 'ingress', 'eth2']),
    ('set_vif_c_mtu', ('wlan0', '200', '30', '1500'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'mtu', '1500']),
    ('set_vif_c_redirect', ('wlan0', '200', '30', 'eth2'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'redirect', 'eth2']),
    ('set_vif_c_vrf', ('wlan0', '200', '30', 'red'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'vrf', 'red']),
    ('set_vif_description', ('wlan0', '100', 'uplink'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'description', 'uplink']),
    ('set_vif_dhcp_options_client_id', ('wlan0', '100', 'client1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcp-options', 'client-id', 'client1']),
    ('set_vif_dhcp_options_default_route_distance', ('wlan0', '100', '10'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcp-options', 'default-route-distance', '10']),
    ('set_vif_dhcp_options_host_name', ('wlan0', '100', 'host1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcp-options', 'host-name', 'host1']),
    ('set_vif_dhcp_options_mtu', ('wlan0', '100'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcp-options', 'mtu']),
    ('set_vif_dhcp_options_no_default_route', ('wlan0', '100'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcp-options', 'no-default-route']),
    ('set_vif_dhcp_options_reject', ('wlan0', '100', '192.0.2.1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcp-options', 'reject', '192.0.2.1']),
    ('set_vif_dhcp_options_user_class', ('wlan0', '100', 'class1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcp-options', 'user-class', 'class1']),
    ('set_vif_dhcp_options_vendor_class_id', ('wlan0', '100', 'vendor1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcp-options', 'vendor-class-id', 'vendor1']),
    ('set_vif_dhcpv6_options_duid', ('wlan0', '100', '00:01'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options', 'duid', '00:01']),
    ('set_vif_dhcpv6_options_no_release', ('wlan0', '100'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options', 'no-release']),
    ('set_vif_dhcpv6_options_parameters_only', ('wlan0', '100'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options', 'parameters-only']),
    ('set_vif_dhcpv6_options_pd_interface', ('wlan0', '100', '0', 'dum0'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('set_vif_dhcpv6_options_pd_interface_address', ('wlan0', '100', '0', 'dum0', '1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address', '1']),
    ('set_vif_dhcpv6_options_pd_interface_sla_id', ('wlan0', '100', '0', 'dum0', '2'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id', '2']),
    ('set_vif_dhcpv6_options_pd_length', ('wlan0', '100', '0', '56'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options', 'pd', '0', 'length', '56']),
    ('set_vif_dhcpv6_options_rapid_commit', ('wlan0', '100'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options', 'rapid-commit']),
    ('set_vif_dhcpv6_options_temporary', ('wlan0', '100'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options', 'temporary']),
    ('set_vif_disable', ('wlan0', '100'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'disable']),
    ('set_vif_disable_link_detect', ('wlan0', '100'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'disable-link-detect']),
    ('set_vif_egress_qos', ('wlan0', '100', '0:1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'egress-qos', '0:1']),
    ('set_vif_ingress_qos', ('wlan0', '100', '0:1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ingress-qos', '0:1']),
    ('set_vif_ip_adjust_mss', ('wlan0', '100', '1400'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ip', 'adjust-mss', '1400']),
    ('set_vif_ip_arp_cache_timeout', ('wlan0', '100', '300'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ip', 'arp-cache-timeout', '300']),
    ('set_vif_ip_disable_arp_filter', ('wlan0', '100'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ip', 'disable-arp-filter']),
    ('set_vif_ip_disable_forwarding', ('wlan0', '100'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ip', 'disable-forwarding']),
    ('set_vif_ip_enable_arp_accept', ('wlan0', '100'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ip', 'enable-arp-accept']),
    ('set_vif_ip_enable_arp_announce', ('wlan0', '100'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ip', 'enable-arp-announce']),
    ('set_vif_ip_enable_arp_ignore', ('wlan0', '100'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ip', 'enable-arp-ignore']),
    ('set_vif_ip_enable_directed_broadcast', ('wlan0', '100'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ip', 'enable-directed-broadcast']),
    ('set_vif_ip_enable_proxy_arp', ('wlan0', '100'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ip', 'enable-proxy-arp']),
    ('set_vif_ip_proxy_arp_pvlan', ('wlan0', '100'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ip', 'proxy-arp-pvlan']),
    ('set_vif_ip_source_validation', ('wlan0', '100', 'strict'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ip', 'source-validation', 'strict']),
    ('set_vif_ipv6_accept_dad', ('wlan0', '100', '1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ipv6', 'accept-dad', '1']),
    ('set_vif_ipv6_address_autoconf', ('wlan0', '100'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ipv6', 'address', 'autoconf']),
    ('set_vif_ipv6_address_eui64', ('wlan0', '100', '2001:db8:1::/64'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('set_vif_ipv6_address_no_default_link_local', ('wlan0', '100'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ipv6', 'address', 'no-default-link-local']),
    ('set_vif_ipv6_adjust_mss', ('wlan0', '100', '1400'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ipv6', 'adjust-mss', '1400']),
    ('set_vif_ipv6_base_reachable_time', ('wlan0', '100', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ipv6', 'base-reachable-time', '30']),
    ('set_vif_ipv6_disable_forwarding', ('wlan0', '100'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ipv6', 'disable-forwarding']),
    ('set_vif_ipv6_dup_addr_detect_transmits', ('wlan0', '100', '1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ipv6', 'dup-addr-detect-transmits', '1']),
    ('set_vif_ipv6_source_validation', ('wlan0', '100', 'strict'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ipv6', 'source-validation', 'strict']),
    ('set_vif_mac', ('wlan0', '100', '00:53:00:00:00:01'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'mac', '00:53:00:00:00:01']),
    ('set_vif_mirror_egress', ('wlan0', '100', 'eth2'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'mirror', 'egress', 'eth2']),
    ('set_vif_mirror_ingress', ('wlan0', '100', 'eth2'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'mirror', 'ingress', 'eth2']),
    ('set_vif_mtu', ('wlan0', '100', '1500'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'mtu', '1500']),
    ('set_vif_redirect', ('wlan0', '100', 'eth2'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'redirect', 'eth2']),
    ('set_vif_s', ('wlan0', '200'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200']),
    ('set_vif_s_address', ('wlan0', '200', '192.0.2.1/24'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'address', '192.0.2.1/24']),
    ('set_vif_s_description', ('wlan0', '200', 'uplink'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'description', 'uplink']),
    ('set_vif_s_dhcp_options_client_id', ('wlan0', '200', 'client1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcp-options', 'client-id', 'client1']),
    ('set_vif_s_dhcp_options_default_route_distance', ('wlan0', '200', '10'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcp-options', 'default-route-distance', '10']),
    ('set_vif_s_dhcp_options_host_name', ('wlan0', '200', 'host1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcp-options', 'host-name', 'host1']),
    ('set_vif_s_dhcp_options_mtu', ('wlan0', '200'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcp-options', 'mtu']),
    ('set_vif_s_dhcp_options_no_default_route', ('wlan0', '200'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcp-options', 'no-default-route']),
    ('set_vif_s_dhcp_options_reject', ('wlan0', '200', '192.0.2.1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcp-options', 'reject', '192.0.2.1']),
    ('set_vif_s_dhcp_options_user_class', ('wlan0', '200', 'class1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcp-options', 'user-class', 'class1']),
    ('set_vif_s_dhcp_options_vendor_class_id', ('wlan0', '200', 'vendor1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcp-options', 'vendor-class-id', 'vendor1']),
    ('set_vif_s_dhcpv6_options_duid', ('wlan0', '200', '00:01'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options', 'duid', '00:01']),
    ('set_vif_s_dhcpv6_options_no_release', ('wlan0', '200'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options', 'no-release']),
    ('set_vif_s_dhcpv6_options_parameters_only', ('wlan0', '200'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options', 'parameters-only']),
    ('set_vif_s_dhcpv6_options_pd_interface', ('wlan0', '200', '0', 'dum0'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0']),
    ('set_vif_s_dhcpv6_options_pd_interface_address', ('wlan0', '200', '0', 'dum0', '1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'address', '1']),
    ('set_vif_s_dhcpv6_options_pd_interface_sla_id', ('wlan0', '200', '0', 'dum0', '2'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'interface', 'dum0', 'sla-id', '2']),
    ('set_vif_s_dhcpv6_options_pd_length', ('wlan0', '200', '0', '56'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options', 'pd', '0', 'length', '56']),
    ('set_vif_s_dhcpv6_options_rapid_commit', ('wlan0', '200'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options', 'rapid-commit']),
    ('set_vif_s_dhcpv6_options_temporary', ('wlan0', '200'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options', 'temporary']),
    ('set_vif_s_disable', ('wlan0', '200'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'disable']),
    ('set_vif_s_disable_link_detect', ('wlan0', '200'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'disable-link-detect']),
    ('set_vif_s_ip_adjust_mss', ('wlan0', '200', '1400'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ip', 'adjust-mss', '1400']),
    ('set_vif_s_ip_arp_cache_timeout', ('wlan0', '200', '300'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ip', 'arp-cache-timeout', '300']),
    ('set_vif_s_ip_disable_arp_filter', ('wlan0', '200'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ip', 'disable-arp-filter']),
    ('set_vif_s_ip_disable_forwarding', ('wlan0', '200'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ip', 'disable-forwarding']),
    ('set_vif_s_ip_enable_arp_accept', ('wlan0', '200'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ip', 'enable-arp-accept']),
    ('set_vif_s_ip_enable_arp_announce', ('wlan0', '200'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ip', 'enable-arp-announce']),
    ('set_vif_s_ip_enable_arp_ignore', ('wlan0', '200'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ip', 'enable-arp-ignore']),
    ('set_vif_s_ip_enable_directed_broadcast', ('wlan0', '200'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ip', 'enable-directed-broadcast']),
    ('set_vif_s_ip_enable_proxy_arp', ('wlan0', '200'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ip', 'enable-proxy-arp']),
    ('set_vif_s_ip_proxy_arp_pvlan', ('wlan0', '200'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ip', 'proxy-arp-pvlan']),
    ('set_vif_s_ip_source_validation', ('wlan0', '200', 'strict'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ip', 'source-validation', 'strict']),
    ('set_vif_s_ipv6_accept_dad', ('wlan0', '200', '1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ipv6', 'accept-dad', '1']),
    ('set_vif_s_ipv6_address_autoconf', ('wlan0', '200'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ipv6', 'address', 'autoconf']),
    ('set_vif_s_ipv6_address_eui64', ('wlan0', '200', '2001:db8:1::/64'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ipv6', 'address', 'eui64', '2001:db8:1::/64']),
    ('set_vif_s_ipv6_address_no_default_link_local', ('wlan0', '200'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ipv6', 'address', 'no-default-link-local']),
    ('set_vif_s_ipv6_adjust_mss', ('wlan0', '200', '1400'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ipv6', 'adjust-mss', '1400']),
    ('set_vif_s_ipv6_base_reachable_time', ('wlan0', '200', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ipv6', 'base-reachable-time', '30']),
    ('set_vif_s_ipv6_disable_forwarding', ('wlan0', '200'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ipv6', 'disable-forwarding']),
    ('set_vif_s_ipv6_dup_addr_detect_transmits', ('wlan0', '200', '1'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ipv6', 'dup-addr-detect-transmits', '1']),
    ('set_vif_s_ipv6_source_validation', ('wlan0', '200', 'strict'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ipv6', 'source-validation', 'strict']),
    ('set_vif_s_mac', ('wlan0', '200', '00:53:00:00:00:01'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'mac', '00:53:00:00:00:01']),
    ('set_vif_s_mirror_egress', ('wlan0', '200', 'eth2'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'mirror', 'egress', 'eth2']),
    ('set_vif_s_mirror_ingress', ('wlan0', '200', 'eth2'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'mirror', 'ingress', 'eth2']),
    ('set_vif_s_mtu', ('wlan0', '200', '1500'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'mtu', '1500']),
    ('set_vif_s_protocol', ('wlan0', '200', '802.1q'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'protocol', '802.1q']),
    ('set_vif_s_redirect', ('wlan0', '200', 'eth2'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'redirect', 'eth2']),
    ('set_vif_s_vrf', ('wlan0', '200', 'red'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vrf', 'red']),
    ('set_vif_vrf', ('wlan0', '100', 'red'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'vrf', 'red']),
]

V14_ONLY_CASES = [
    ('delete_country_code', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'country-code']),
    ('set_country_code', ('wlan0', 'de'), 'set', ['interfaces', 'wireless', 'wlan0', 'country-code', 'de']),
]

V15_ONLY_CASES = [
    ('delete_bssid', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'bssid']),
    ('delete_dhcpv6_options_no_request_dns', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'no-request-dns']),
    ('delete_dhcpv6_options_no_request_domain_name', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'no-request-domain-name']),
    ('delete_ipv6_address_interface_identifier', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'ipv6', 'address', 'interface-identifier']),
    ('delete_security_wpa_username', ('wlan0',), 'delete', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'username']),
    ('set_bssid', ('wlan0', '00:11:22:33:44:77'), 'set', ['interfaces', 'wireless', 'wlan0', 'bssid', '00:11:22:33:44:77']),
    ('set_dhcpv6_options_no_request_dns', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'no-request-dns']),
    ('set_dhcpv6_options_no_request_domain_name', ('wlan0',), 'set', ['interfaces', 'wireless', 'wlan0', 'dhcpv6-options', 'no-request-domain-name']),
    ('set_ipv6_address_interface_identifier', ('wlan0', '::1'), 'set', ['interfaces', 'wireless', 'wlan0', 'ipv6', 'address', 'interface-identifier', '::1']),
    ('set_security_wpa_username', ('wlan0', 'user1'), 'set', ['interfaces', 'wireless', 'wlan0', 'security', 'wpa', 'username', 'user1']),
    ('delete_vif_c_dhcpv6_options_no_request_dns', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-request-dns']),
    ('delete_vif_c_dhcpv6_options_no_request_domain_name', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-request-domain-name']),
    ('delete_vif_c_ipv6_address_interface_identifier', ('wlan0', '200', '30'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'interface-identifier']),
    ('delete_vif_dhcpv6_options_no_request_dns', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options', 'no-request-dns']),
    ('delete_vif_dhcpv6_options_no_request_domain_name', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options', 'no-request-domain-name']),
    ('delete_vif_ipv6_address_interface_identifier', ('wlan0', '100'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ipv6', 'address', 'interface-identifier']),
    ('delete_vif_s_dhcpv6_options_no_request_dns', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options', 'no-request-dns']),
    ('delete_vif_s_dhcpv6_options_no_request_domain_name', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options', 'no-request-domain-name']),
    ('delete_vif_s_ipv6_address_interface_identifier', ('wlan0', '200'), 'delete', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ipv6', 'address', 'interface-identifier']),
    ('set_vif_c_dhcpv6_options_no_request_dns', ('wlan0', '200', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-request-dns']),
    ('set_vif_c_dhcpv6_options_no_request_domain_name', ('wlan0', '200', '30'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'dhcpv6-options', 'no-request-domain-name']),
    ('set_vif_c_ipv6_address_interface_identifier', ('wlan0', '200', '30', '::1:2'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'vif-c', '30', 'ipv6', 'address', 'interface-identifier', '::1:2']),
    ('set_vif_dhcpv6_options_no_request_dns', ('wlan0', '100'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options', 'no-request-dns']),
    ('set_vif_dhcpv6_options_no_request_domain_name', ('wlan0', '100'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'dhcpv6-options', 'no-request-domain-name']),
    ('set_vif_ipv6_address_interface_identifier', ('wlan0', '100', '::1:2'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif', '100', 'ipv6', 'address', 'interface-identifier', '::1:2']),
    ('set_vif_s_dhcpv6_options_no_request_dns', ('wlan0', '200'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options', 'no-request-dns']),
    ('set_vif_s_dhcpv6_options_no_request_domain_name', ('wlan0', '200'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'dhcpv6-options', 'no-request-domain-name']),
    ('set_vif_s_ipv6_address_interface_identifier', ('wlan0', '200', '::1:2'), 'set', ['interfaces', 'wireless', 'wlan0', 'vif-s', '200', 'ipv6', 'address', 'interface-identifier', '::1:2']),
]


ALL_CASES = COMMON_CASES + V14_ONLY_CASES + V15_ONLY_CASES


@pytest.mark.parametrize("method, args, op, expected_path", COMMON_CASES, ids=[row[0] for row in COMMON_CASES])
@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_wireless_common_paths(method, args, op, expected_path, version):
    _run(version, method, args, op, expected_path)


@pytest.mark.parametrize("method, args, op, expected_path", V14_ONLY_CASES, ids=[row[0] for row in V14_ONLY_CASES])
def test_wireless_v1_4_only_paths(method, args, op, expected_path):
    _run("1.4.3", method, args, op, expected_path)


@pytest.mark.parametrize("method, args, op, expected_path", V14_ONLY_CASES, ids=[row[0] for row in V14_ONLY_CASES])
@pytest.mark.parametrize("version", ["1.5", ROLLING])
def test_wireless_v1_4_only_ops_raise_on_1_5(method, args, op, expected_path, version):
    builder = WirelessInterfaceBatchBuilder(version=version)
    with pytest.raises(ValueError, match=r"wireless country-code is not supported on this device"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


@pytest.mark.parametrize("method, args, op, expected_path", V15_ONLY_CASES, ids=[row[0] for row in V15_ONLY_CASES])
def test_wireless_v1_5_only_paths(method, args, op, expected_path):
    _run(ROLLING, method, args, op, expected_path)


@pytest.mark.parametrize("method, args, op, expected_path", V15_ONLY_CASES, ids=[row[0] for row in V15_ONLY_CASES])
@pytest.mark.parametrize("version", ["1.4", "1.4.3"])
def test_wireless_v1_5_only_ops_raise_on_1_4(method, args, op, expected_path, version):
    builder = WirelessInterfaceBatchBuilder(version=version)
    with pytest.raises(ValueError, match=r"wireless .+ is not supported on this device"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def test_every_op_has_exactly_one_golden_row():
    rows = [row[0] for row in ALL_CASES]
    assert len(rows) == len(set(rows))
    assert set(rows) == set(_ops(WirelessInterfaceBatchBuilder))


def test_the_version_only_ops_are_the_lab_leaves():
    assert {row[0] for row in V14_ONLY_CASES} == {"set_country_code", "delete_country_code"}
    assert {row[0] for row in V15_ONLY_CASES} == {
        "set_bssid", "delete_bssid",
        "set_security_wpa_username", "delete_security_wpa_username",
        "set_dhcpv6_options_no_request_dns", "delete_dhcpv6_options_no_request_dns",
        "set_dhcpv6_options_no_request_domain_name", "delete_dhcpv6_options_no_request_domain_name",
        "set_ipv6_address_interface_identifier", "delete_ipv6_address_interface_identifier",
    } | {
        f"{verb}_{level}_{leaf}"
        for verb in ("set", "delete")
        for level in ("vif", "vif_s", "vif_c")
        for leaf in (
            "dhcpv6_options_no_request_dns", "dhcpv6_options_no_request_domain_name",
            "ipv6_address_interface_identifier",
        )
    }


def test_every_row_is_under_the_wireless_tag_node():
    for method, args, _op, path in ALL_CASES:
        assert args[0] == "wlan0" and path[:3] == BASE, method


# ==================== Op names: the ethernet save-op names for every shared leaf ====================

# WWAN ops with no wireless counterpart: ``mtu`` (not in the wireless tree at
# the interface level) and wwan's own leaves.
WWAN_ONLY = {
    "set_interface_mtu", "delete_interface_mtu",
    "set_apn", "delete_apn",
    "set_authentication_username", "delete_authentication_username",
    "set_authentication_password", "delete_authentication_password",
    "delete_authentication",
    "set_connect_on_demand", "delete_connect_on_demand",
}
OWN_PREFIXES = (
    "set_interface_mac", "delete_interface_mac",
    "set_interface_type", "delete_interface_type", "set_interface_mode", "delete_interface_mode",
    "set_interface_ssid", "delete_interface_ssid", "set_interface_channel", "delete_interface_channel",
    "set_interface_hw_id", "delete_interface_hw_id",
    "set_interface_physical_device", "delete_interface_physical_device",
    "set_country_code", "delete_country_code", "set_bssid", "delete_bssid",
    "set_disable_broadcast_ssid", "delete_disable_broadcast_ssid",
    "set_expunge_failing_stations", "delete_expunge_failing_stations",
    "set_isolate_stations", "delete_isolate_stations", "set_max_stations", "delete_max_stations",
    "set_mgmt_frame_protection", "delete_mgmt_frame_protection",
    "set_per_client_thread", "delete_per_client_thread",
    "set_reduce_transmit_power", "delete_reduce_transmit_power",
    "set_stationary_ap", "delete_stationary_ap", "set_enable_bf_protection", "delete_enable_bf_protection",
    "set_security", "delete_security", "set_cap", "delete_cap",
)


def _is_own(name):
    return name.startswith(OWN_PREFIXES)


def _is_vlan(name):
    return name.startswith(("set_vif", "delete_vif"))


def test_shared_leaves_use_the_wwan_op_names_and_signatures():
    """The screen drives the shared leaves through the ethernet save-ops WWAN uses."""
    own = _ops(WirelessInterfaceBatchBuilder)
    wwan = _ops(WwanInterfaceBatchBuilder)
    shared = {name for name in own if not _is_own(name) and not _is_vlan(name)}
    assert shared == set(wwan) - WWAN_ONLY
    for name in shared:
        assert own[name] == wwan[name], name
    assert "delete_interface" in own and "set_interface" not in own


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_shared_ops_emit_the_wwan_path_under_wireless(version):
    wwan_ops = _ops(WwanInterfaceBatchBuilder)
    checked = 0
    for method, args, op, expected_path in COMMON_CASES + (V15_ONLY_CASES if version == ROLLING else []):
        if method not in wwan_ops:
            continue
        builder = WwanInterfaceBatchBuilder(version=version)
        getattr(builder, method)(*args)
        (item,) = builder.get_operations()
        assert item["op"] == op
        assert item["path"] == ["interfaces", "wwan"] + expected_path[2:], method
        checked += 1
    assert checked == len(wwan_ops) - len(WWAN_ONLY) - (0 if version == ROLLING else 6)


def test_vlan_ops_are_the_ethernet_ops():
    """Both labs: the wireless vif, vif-s and vif-c trees are ethernet's; the shared VLAN dialogs drive them."""
    own = {name: params for name, params in _ops(WirelessInterfaceBatchBuilder).items() if _is_vlan(name)}
    ethernet = {name: params for name, params in _ops(EthernetInterfaceBuilderMixin).items() if _is_vlan(name)}
    assert own and own == ethernet


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_vlan_ops_emit_the_ethernet_path_under_wireless(version):
    cases = [row for row in COMMON_CASES + (V15_ONLY_CASES if version == ROLLING else []) if _is_vlan(row[0])]
    assert cases
    for method, args, op, expected_path in cases:
        builder = EthernetInterfaceBuilderMixin(version=version)
        getattr(builder, method)(*args)
        (item,) = builder.get_operations()
        assert item["op"] == op
        assert item["path"] == ["interfaces", "ethernet"] + expected_path[2:], method


@pytest.mark.parametrize("name", [
    # Beta's names for leaves that now use the ethernet op names or were renamed.
    "delete_ipv6_address_eui64_all", "delete_security_station_accept_all", "delete_security_station_deny_all",
    # Leaves the wireless tree does not have at the interface level on either lab.
    "set_interface_mtu", "delete_interface_mtu", "set_interface",
    # A RADIUS server commits only with its key, and the stored WEP keys are masked.
    "delete_security_wpa_radius_server_key", "delete_security_wep_key",
])
def test_beta_names_and_foreign_leaves_are_not_ops(name):
    assert not hasattr(WirelessInterfaceBatchBuilder, name)


def test_multi_leaves_are_deleted_one_value_at_a_time_or_as_a_whole():
    own = _ops(WirelessInterfaceBatchBuilder)
    for leaf, param in [
        ("security_wpa_cipher", "cipher"),
        ("cap_ht_channel_set_width", "width"),
        ("cap_ht_short_gi", "width"),
        ("cap_vht_beamform", "mode"),
        ("cap_vht_short_gi", "width"),
    ]:
        assert own[f"set_{leaf}"] == ["interface", param]
        assert own[f"delete_{leaf}"] == ["interface", param]
        assert own[f"delete_{leaf}_all"] == ["interface"]
    for leaf in ("security_station_accept", "security_station_deny"):
        assert own[f"set_{leaf}_mac"] == ["interface", "mac"]
        assert own[f"delete_{leaf}_mac"] == ["interface", "mac"]
        assert own[f"delete_{leaf}"] == ["interface"]
    assert own["delete_interface_address"] == ["interface", "address"]
    assert own["delete_dhcp_options_reject"] == ["interface", "address"]
    assert own["delete_ipv6_address_eui64"] == ["interface", "prefix"]


def test_reduce_transmit_power_is_a_value_leaf():
    """Lab (both versions): ``reduce-transmit-power`` takes 0-255; the bare node is rejected."""
    own = _ops(WirelessInterfaceBatchBuilder)
    assert own["set_reduce_transmit_power"] == ["interface", "dbm"]
    assert own["delete_reduce_transmit_power"] == ["interface"]
    builder = WirelessInterfaceBatchBuilder(version="1.4.3")
    builder.set_reduce_transmit_power("wlan0", "3").delete_reduce_transmit_power("wlan0")
    assert [(item["op"], item["path"]) for item in builder.get_operations()] == [
        ("set", BASE + ["reduce-transmit-power", "3"]),
        ("delete", BASE + ["reduce-transmit-power"]),
    ]


def test_dhcp_options_mtu_is_a_valueless_flag():
    own = _ops(WirelessInterfaceBatchBuilder)
    assert own["set_dhcp_options_mtu"] == ["interface"]
    assert own["delete_dhcp_options_mtu"] == ["interface"]


# ==================== Own leaves ====================


def test_radius_server_ops_carry_the_server_first():
    builder = WirelessInterfaceBatchBuilder(version="1.4.3")
    builder.set_security_wpa_radius_server_key("wlan0", "192.0.2.1", "a:b c")
    builder.set_security_wpa_radius_server_port("wlan0", "192.0.2.1", "1813")
    builder.delete_security_wpa_radius_server_port("wlan0", "192.0.2.1")
    builder.delete_security_wpa_radius_server("wlan0", "192.0.2.1")
    radius = BASE + ["security", "wpa", "radius", "server", "192.0.2.1"]
    assert [(item["op"], item["path"]) for item in builder.get_operations()] == [
        ("set", radius + ["key", "a:b c"]),
        ("set", radius + ["port", "1813"]),
        ("delete", radius + ["port"]),
        ("delete", radius),
    ]


def test_wep_keys_are_replaced_as_a_whole():
    """The stored keys are masked, so the client cannot name one to delete."""
    builder = WirelessInterfaceBatchBuilder(version="1.4.3")
    builder.delete_security_wep_key_all("wlan0").set_security_wep_key("wlan0", "0123456789")
    assert [(item["op"], item["path"]) for item in builder.get_operations()] == [
        ("delete", BASE + ["security", "wep", "key"]),
        ("set", BASE + ["security", "wep", "key", "0123456789"]),
    ]


@pytest.mark.parametrize("mode", ["multi-user-beamformer", "single-user-beamformee", "single-user-beamformer"])
def test_he_beamform_modes_are_the_valueless_children(mode):
    builder = WirelessInterfaceBatchBuilder(version="1.4.3")
    builder.set_cap_he_beamform("wlan0", mode).delete_cap_he_beamform("wlan0", mode)
    path = BASE + ["capabilities", "he", "beamform", mode]
    assert [(item["op"], item["path"]) for item in builder.get_operations()] == [("set", path), ("delete", path)]


@pytest.mark.parametrize("mode", ["multi-user-beamformee", "", "x", "single-user-beamformer extra"])
@pytest.mark.parametrize("method", ["set_cap_he_beamform", "delete_cap_he_beamform"])
def test_he_beamform_refuses_a_name_that_is_not_a_child(method, mode):
    """``multi-user-beamformee`` is a VHT value; ``capabilities he beamform`` has no such child."""
    builder = WirelessInterfaceBatchBuilder(version=ROLLING)
    with pytest.raises(
        ValueError,
        match="^capabilities he beamform must be one of: multi-user-beamformer, single-user-beamformee, single-user-beamformer$",
    ):
        getattr(builder, method)("wlan0", mode)
    assert builder.get_operations() == []


@pytest.mark.parametrize("method,leaf", [
    ("delete_dhcp_options", ["dhcp-options"]),
    ("delete_dhcpv6_options", ["dhcpv6-options"]),
    ("delete_ip", ["ip"]),
    ("delete_ipv6", ["ipv6"]),
    ("delete_ipv6_address", ["ipv6", "address"]),
    ("delete_mirror", ["mirror"]),
    ("delete_security", ["security"]),
    ("delete_security_wpa", ["security", "wpa"]),
    ("delete_security_wpa_radius", ["security", "wpa", "radius"]),
    ("delete_security_wep", ["security", "wep"]),
    ("delete_security_station_address", ["security", "station-address"]),
    ("delete_security_station_accept", ["security", "station-address", "accept"]),
    ("delete_security_station_deny", ["security", "station-address", "deny"]),
    ("delete_capabilities", ["capabilities"]),
    ("delete_cap_ht", ["capabilities", "ht"]),
    ("delete_cap_ht_stbc", ["capabilities", "ht", "stbc"]),
    ("delete_cap_vht", ["capabilities", "vht"]),
    ("delete_cap_vht_stbc", ["capabilities", "vht", "stbc"]),
    ("delete_cap_vht_center_channel_freq", ["capabilities", "vht", "center-channel-freq"]),
    ("delete_cap_he", ["capabilities", "he"]),
    ("delete_cap_he_beamform_all", ["capabilities", "he", "beamform"]),
    ("delete_cap_he_center_channel_freq", ["capabilities", "he", "center-channel-freq"]),
])
def test_every_container_has_a_section_delete(method, leaf):
    """Deleting the last leaf leaves a bare container; the screen removes it with these."""
    builder = WirelessInterfaceBatchBuilder(version="1.4.3")
    getattr(builder, method)("wlan0")
    assert builder.get_operations() == [{"op": "delete", "path": BASE + leaf}]


# ==================== Shape ====================


def test_every_op_has_a_one_line_docstring():
    for name in _ops(WirelessInterfaceBatchBuilder):
        doc = inspect.getdoc(getattr(WirelessInterfaceBatchBuilder, name))
        assert doc and doc.splitlines()[0].strip(), name
        assert len(doc.splitlines()) == 1, name


def test_builder_has_no_version_string_checks():
    source = BUILDER.read_text()
    for needle in ("version_info", "is_1_5", "is_v15", '"1.5"', '"1.4"', '"latest"', "in self.version",
                   "self.mappers[self.interface_mapper_key]."):
        assert needle not in source, needle
    assert source.count("self.mappers[self.interface_mapper_key]") == 1  # inside the cast in _mapper()
    code = re.sub(r'""".*?"""', "", source, flags=re.S)
    assert not re.search(r"1\.5|1\.4", code)
