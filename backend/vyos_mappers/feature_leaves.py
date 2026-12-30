"""Leaves the global feature builders do not already expose.

PathPrefixMapper adds ``vrf name <vrf>`` when the VRF builder queues one of
these through the feature builder. They are not mixed into the live DHCP
mapper classes, because several names already exist there with a different
signature.
"""
from typing import List, Tuple

from vyos_builders.value_checks import choice

# Lab-checked 1.5 nodes. A caller-supplied name is not a path segment.
DHCP_OPTIONS: Tuple[str, ...] = (
    "default-router", "domain-name", "name-server", "domain-search", "ntp-server",
    "pop-server", "smtp-server", "time-server", "wins-server", "server-identifier",
    "bootfile-name", "bootfile-server", "bootfile-size", "tftp-server-name",
    "time-zone", "time-offset", "client-prefix-length", "captive-portal",
    "capwap-controller", "interface-mtu", "ipv6-only-preferred", "wpad-url",
)
DHCPV6_OPTIONS: Tuple[str, ...] = (
    "name-server", "domain-search", "captive-portal", "capwap-controller",
    "info-refresh-time", "nis-domain", "nis-server", "nisplus-domain",
    "nisplus-server", "sip-server", "sntp-server",
)
DDNS_FIELDS: Tuple[str, ...] = (
    "send-updates", "conflict-resolution", "ttl-percent", "update-on-renew",
    "generated-prefix", "qualifying-suffix", "replace-client-name",
    "override-client-update", "override-no-update",
    "hostname-char-set", "hostname-char-replacement",
)


class StaticExtraLeaves:

    def get_root_delete(self) -> List[str]:
        return ['protocols', 'static']

class FailoverExtraLeaves:

    def get_root_delete(self) -> List[str]:
        return ['protocols', 'failover']

class RpkiExtraLeaves:

    def get_root(self) -> List[str]:
        return ['protocols', 'rpki']

    def get_root_delete(self) -> List[str]:
        return ['protocols', 'rpki']

class DhcpExtraLeaves:

    def get_root_delete(self) -> List[str]:
        return ['service', 'dhcp-server']

    def get_client_class_relay_agent_information_circuit_id_delete(self, client_class) -> List[str]:
        return ['service', 'dhcp-server', 'client-class', client_class, 'relay-agent-information', 'circuit-id']

    def get_client_class_relay_agent_information_remote_id_delete(self, client_class) -> List[str]:
        return ['service', 'dhcp-server', 'client-class', client_class, 'relay-agent-information', 'remote-id']

    def get_ddns_domain_dns_server_address_delete(self, kind, domain, server_id) -> List[str]:
        return ['service', 'dhcp-server', 'dynamic-dns-update', kind, domain, 'dns-server', server_id, 'address']

    def get_ddns_domain_dns_server_port_delete(self, kind, domain, server_id) -> List[str]:
        return ['service', 'dhcp-server', 'dynamic-dns-update', kind, domain, 'dns-server', server_id, 'port']

    def get_ddns_field_delete(self, field) -> List[str]:
        return ['service', 'dhcp-server', 'dynamic-dns-update', choice("dynamic-dns-update field", field, DDNS_FIELDS)]

    def get_dynamic_dns_update_dns_server_delete(self) -> List[str]:
        return ['service', 'dhcp-server', 'dynamic-dns-update', 'dns-server']

    def get_dynamic_dns_update_domain_name_delete(self) -> List[str]:
        return ['service', 'dhcp-server', 'dynamic-dns-update', 'domain-name']

    def get_global_parameters_delete(self, value) -> List[str]:
        return ['service', 'dhcp-server', 'global-parameters', value]

    def get_shared_network_ddns_field_delete(self, network_name, field) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'dynamic-dns-update', choice("dynamic-dns-update field", field, DDNS_FIELDS)]

    def get_shared_network_ntp_server_delete(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'ntp-server', value]

    def get_shared_network_option_delete(self, network_name, option) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', choice("option", option, DHCP_OPTIONS)]

    def get_shared_network_option_bootfile_name_delete(self, network_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'bootfile-name']

    def get_shared_network_option_bootfile_server_delete(self, network_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'bootfile-server']

    def get_shared_network_option_bootfile_size_delete(self, network_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'bootfile-size']

    def get_shared_network_option_client_prefix_length_delete(self, network_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'client-prefix-length']

    def get_shared_network_option_default_router_delete(self, network_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'default-router']

    def get_shared_network_option_domain_name_delete(self, network_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'domain-name']

    def get_shared_network_option_domain_search_delete(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'domain-search', value]

    def get_shared_network_option_ip_forwarding_delete(self, network_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'ip-forwarding']

    def get_shared_network_option_name_server_delete(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'name-server', value]

    def get_shared_network_option_ntp_server_delete(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'ntp-server', value]

    def get_shared_network_option_pop_server_delete(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'pop-server', value]

    def get_shared_network_option_smtp_server_delete(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'smtp-server', value]

    def get_shared_network_option_static_route_delete(self, network_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'static-route']

    def get_shared_network_option_static_route_next_hop_delete(self, network_name, destination) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'static-route', destination]

    def get_shared_network_option_tftp_server_name_delete(self, network_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'tftp-server-name']

    def get_shared_network_option_time_offset_delete(self, network_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'time-offset']

    def get_shared_network_option_time_server_delete(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'time-server', value]

    def get_shared_network_option_time_zone_delete(self, network_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'time-zone']

    def get_shared_network_option_unifi_controller_delete(self, network_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'vendor-option', 'ubiquiti', 'unifi-controller']

    def get_shared_network_option_vendor_option_delete(self, network_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'vendor-option']

    def get_shared_network_option_wins_server_delete(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'wins-server', value]

    def get_shared_network_option_wpad_url_delete(self, network_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'wpad-url']

    def get_static_mapping_option_delete(self, network_name, subnet, mapping_name, option) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', choice("option", option, DHCP_OPTIONS)]

    def get_static_mapping_option_bootfile_name_delete(self, network_name, subnet, mapping_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'bootfile-name']

    def get_static_mapping_option_bootfile_server_delete(self, network_name, subnet, mapping_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'bootfile-server']

    def get_static_mapping_option_bootfile_size_delete(self, network_name, subnet, mapping_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'bootfile-size']

    def get_static_mapping_option_client_prefix_length_delete(self, network_name, subnet, mapping_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'client-prefix-length']

    def get_static_mapping_option_default_router_delete(self, network_name, subnet, mapping_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'default-router']

    def get_static_mapping_option_domain_name_delete(self, network_name, subnet, mapping_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'domain-name']

    def get_static_mapping_option_domain_search_delete(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'domain-search', value]

    def get_static_mapping_option_ip_forwarding_delete(self, network_name, subnet, mapping_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'ip-forwarding']

    def get_static_mapping_option_name_server_delete(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'name-server', value]

    def get_static_mapping_option_ntp_server_delete(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'ntp-server', value]

    def get_static_mapping_option_pop_server_delete(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'pop-server', value]

    def get_static_mapping_option_smtp_server_delete(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'smtp-server', value]

    def get_static_mapping_option_static_route_delete(self, network_name, subnet, mapping_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'static-route']

    def get_static_mapping_option_static_route_next_hop_delete(self, network_name, subnet, mapping_name, destination) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'static-route', destination]

    def get_static_mapping_option_tftp_server_name_delete(self, network_name, subnet, mapping_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'tftp-server-name']

    def get_static_mapping_option_time_offset_delete(self, network_name, subnet, mapping_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'time-offset']

    def get_static_mapping_option_time_server_delete(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'time-server', value]

    def get_static_mapping_option_time_zone_delete(self, network_name, subnet, mapping_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'time-zone']

    def get_static_mapping_option_unifi_controller_delete(self, network_name, subnet, mapping_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'vendor-option', 'ubiquiti', 'unifi-controller']

    def get_static_mapping_option_vendor_option_delete(self, network_name, subnet, mapping_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'vendor-option']

    def get_static_mapping_option_wins_server_delete(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'wins-server', value]

    def get_static_mapping_option_wpad_url_delete(self, network_name, subnet, mapping_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'wpad-url']

    def get_subnet_client_class_delete(self, network_name, subnet) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'client-class']

    def get_subnet_ddns_field_delete(self, network_name, subnet, field) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'dynamic-dns-update', choice("dynamic-dns-update field", field, DDNS_FIELDS)]

    def get_subnet_id_delete(self, network_name, subnet) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'subnet-id']

    def get_subnet_ignore_client_id_delete(self, network_name, subnet) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'ignore-client-id']

    def get_subnet_option_delete(self, network_name, subnet, option) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', choice("option", option, DHCP_OPTIONS)]

    def get_subnet_option_bootfile_name_delete(self, network_name, subnet) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'bootfile-name']

    def get_subnet_option_bootfile_server_delete(self, network_name, subnet) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'bootfile-server']

    def get_subnet_option_bootfile_size_delete(self, network_name, subnet) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'bootfile-size']

    def get_subnet_option_client_prefix_length_delete(self, network_name, subnet) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'client-prefix-length']

    def get_subnet_option_default_router_delete(self, network_name, subnet) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'default-router']

    def get_subnet_option_domain_name_delete(self, network_name, subnet) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'domain-name']

    def get_subnet_option_domain_search_delete(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'domain-search', value]

    def get_subnet_option_ip_forwarding_delete(self, network_name, subnet) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'ip-forwarding']

    def get_subnet_option_name_server_delete(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'name-server', value]

    def get_subnet_option_ntp_server_delete(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'ntp-server', value]

    def get_subnet_option_pop_server_delete(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'pop-server', value]

    def get_subnet_option_smtp_server_delete(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'smtp-server', value]

    def get_subnet_option_static_route_delete(self, network_name, subnet) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'static-route']

    def get_subnet_option_static_route_next_hop_delete(self, network_name, subnet, destination) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'static-route', destination]

    def get_subnet_option_tftp_server_name_delete(self, network_name, subnet) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'tftp-server-name']

    def get_subnet_option_time_offset_delete(self, network_name, subnet) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'time-offset']

    def get_subnet_option_time_server_delete(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'time-server', value]

    def get_subnet_option_time_zone_delete(self, network_name, subnet) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'time-zone']

    def get_subnet_option_unifi_controller_delete(self, network_name, subnet) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'vendor-option', 'ubiquiti', 'unifi-controller']

    def get_subnet_option_vendor_option_delete(self, network_name, subnet) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'vendor-option']

    def get_subnet_option_wins_server_delete(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'wins-server', value]

    def get_subnet_option_wpad_url_delete(self, network_name, subnet) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'wpad-url']

    def get_subnet_range_client_class_delete(self, network_name, subnet, range_id) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'range', range_id, 'client-class']

    def get_subnet_range_option_delete(self, network_name, subnet, range_id, option) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'range', range_id, 'option', choice("option", option, DHCP_OPTIONS)]

    def get_subnet_range_option_static_route_next_hop_delete(self, network_name, subnet, range_id, destination) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'range', range_id, 'option', 'static-route', destination]

    def get_subnet_range_option_unifi_controller_delete(self, network_name, subnet, range_id) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'range', range_id, 'option', 'vendor-option', 'ubiquiti', 'unifi-controller']

    def get_root(self) -> List[str]:
        return ['service', 'dhcp-server']

    def get_client_class_relay_agent_information_circuit_id(self, client_class, value) -> List[str]:
        return ['service', 'dhcp-server', 'client-class', client_class, 'relay-agent-information', 'circuit-id', value]

    def get_client_class_relay_agent_information_remote_id(self, client_class, value) -> List[str]:
        return ['service', 'dhcp-server', 'client-class', client_class, 'relay-agent-information', 'remote-id', value]

    def get_ddns_field(self, field, value) -> List[str]:
        return ['service', 'dhcp-server', 'dynamic-dns-update', choice("dynamic-dns-update field", field, DDNS_FIELDS), value]

    def get_dynamic_dns_update_dns_server(self, value) -> List[str]:
        return ['service', 'dhcp-server', 'dynamic-dns-update', 'dns-server', value]

    def get_dynamic_dns_update_domain_name(self, value) -> List[str]:
        return ['service', 'dhcp-server', 'dynamic-dns-update', 'domain-name', value]

    def get_global_parameters(self, value) -> List[str]:
        return ['service', 'dhcp-server', 'global-parameters', value]

    def get_shared_network_ddns_field(self, network_name, field, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'dynamic-dns-update', choice("dynamic-dns-update field", field, DDNS_FIELDS), value]

    def get_shared_network_ntp_server(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'ntp-server', value]

    def get_shared_network_option(self, network_name, option, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', choice("option", option, DHCP_OPTIONS), value]

    def get_shared_network_option_bootfile_name(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'bootfile-name', value]

    def get_shared_network_option_bootfile_server(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'bootfile-server', value]

    def get_shared_network_option_bootfile_size(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'bootfile-size', value]

    def get_shared_network_option_client_prefix_length(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'client-prefix-length', value]

    def get_shared_network_option_default_router(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'default-router', value]

    def get_shared_network_option_domain_name(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'domain-name', value]

    def get_shared_network_option_domain_search(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'domain-search', value]

    def get_shared_network_option_ip_forwarding(self, network_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'ip-forwarding']

    def get_shared_network_option_name_server(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'name-server', value]

    def get_shared_network_option_ntp_server(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'ntp-server', value]

    def get_shared_network_option_pop_server(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'pop-server', value]

    def get_shared_network_option_smtp_server(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'smtp-server', value]

    def get_shared_network_option_static_route(self, network_name, destination) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'static-route', destination]

    def get_shared_network_option_static_route_next_hop(self, network_name, destination, next_hop) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'static-route', destination, 'next-hop', next_hop]

    def get_shared_network_option_tftp_server_name(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'tftp-server-name', value]

    def get_shared_network_option_time_offset(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'time-offset', value]

    def get_shared_network_option_time_server(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'time-server', value]

    def get_shared_network_option_time_zone(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'time-zone', value]

    def get_shared_network_option_unifi_controller(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'vendor-option', 'ubiquiti', 'unifi-controller', value]

    def get_shared_network_option_vendor_option(self, network_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'vendor-option']

    def get_shared_network_option_wins_server(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'wins-server', value]

    def get_shared_network_option_wpad_url(self, network_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'option', 'wpad-url', value]

    def get_static_mapping_option(self, network_name, subnet, mapping_name, option, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', choice("option", option, DHCP_OPTIONS), value]

    def get_static_mapping_option_bootfile_name(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'bootfile-name', value]

    def get_static_mapping_option_bootfile_server(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'bootfile-server', value]

    def get_static_mapping_option_bootfile_size(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'bootfile-size', value]

    def get_static_mapping_option_client_prefix_length(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'client-prefix-length', value]

    def get_static_mapping_option_default_router(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'default-router', value]

    def get_static_mapping_option_domain_name(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'domain-name', value]

    def get_static_mapping_option_domain_search(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'domain-search', value]

    def get_static_mapping_option_ip_forwarding(self, network_name, subnet, mapping_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'ip-forwarding']

    def get_static_mapping_option_name_server(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'name-server', value]

    def get_static_mapping_option_ntp_server(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'ntp-server', value]

    def get_static_mapping_option_pop_server(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'pop-server', value]

    def get_static_mapping_option_smtp_server(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'smtp-server', value]

    def get_static_mapping_option_static_route(self, network_name, subnet, mapping_name, destination) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'static-route', destination]

    def get_static_mapping_option_static_route_next_hop(self, network_name, subnet, mapping_name, destination, next_hop) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'static-route', destination, 'next-hop', next_hop]

    def get_static_mapping_option_tftp_server_name(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'tftp-server-name', value]

    def get_static_mapping_option_time_offset(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'time-offset', value]

    def get_static_mapping_option_time_server(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'time-server', value]

    def get_static_mapping_option_time_zone(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'time-zone', value]

    def get_static_mapping_option_unifi_controller(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'vendor-option', 'ubiquiti', 'unifi-controller', value]

    def get_static_mapping_option_vendor_option(self, network_name, subnet, mapping_name) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'vendor-option']

    def get_static_mapping_option_wins_server(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'wins-server', value]

    def get_static_mapping_option_wpad_url(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'wpad-url', value]

    def get_subnet_client_class(self, network_name, subnet, client_class) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'client-class', client_class]

    def get_subnet_ddns_field(self, network_name, subnet, field, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'dynamic-dns-update', choice("dynamic-dns-update field", field, DDNS_FIELDS), value]

    def get_subnet_id(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'subnet-id', value]

    def get_subnet_ignore_client_id(self, network_name, subnet) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'ignore-client-id']

    def get_subnet_option(self, network_name, subnet, option, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', choice("option", option, DHCP_OPTIONS), value]

    def get_subnet_option_bootfile_name(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'bootfile-name', value]

    def get_subnet_option_bootfile_server(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'bootfile-server', value]

    def get_subnet_option_bootfile_size(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'bootfile-size', value]

    def get_subnet_option_client_prefix_length(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'client-prefix-length', value]

    def get_subnet_option_default_router(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'default-router', value]

    def get_subnet_option_domain_name(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'domain-name', value]

    def get_subnet_option_domain_search(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'domain-search', value]

    def get_subnet_option_ip_forwarding(self, network_name, subnet) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'ip-forwarding']

    def get_subnet_option_name_server(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'name-server', value]

    def get_subnet_option_ntp_server(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'ntp-server', value]

    def get_subnet_option_pop_server(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'pop-server', value]

    def get_subnet_option_smtp_server(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'smtp-server', value]

    def get_subnet_option_static_route(self, network_name, subnet, destination) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'static-route', destination]

    def get_subnet_option_static_route_next_hop(self, network_name, subnet, destination, next_hop) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'static-route', destination, 'next-hop', next_hop]

    def get_subnet_option_tftp_server_name(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'tftp-server-name', value]

    def get_subnet_option_time_offset(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'time-offset', value]

    def get_subnet_option_time_server(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'time-server', value]

    def get_subnet_option_time_zone(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'time-zone', value]

    def get_subnet_option_unifi_controller(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'vendor-option', 'ubiquiti', 'unifi-controller', value]

    def get_subnet_option_vendor_option(self, network_name, subnet) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'vendor-option']

    def get_subnet_option_wins_server(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'wins-server', value]

    def get_subnet_option_wpad_url(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'wpad-url', value]

    def get_subnet_range_client_class(self, network_name, subnet, range_id, client_class) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'range', range_id, 'client-class', client_class]

    def get_subnet_range_option(self, network_name, subnet, range_id, option, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'range', range_id, 'option', choice("option", option, DHCP_OPTIONS), value]

    def get_subnet_range_option_static_route_next_hop(self, network_name, subnet, range_id, destination, next_hop) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'range', range_id, 'option', 'static-route', destination, 'next-hop', next_hop]

    def get_subnet_range_option_unifi_controller(self, network_name, subnet, range_id, value) -> List[str]:
        return ['service', 'dhcp-server', 'shared-network-name', network_name, 'subnet', subnet, 'range', range_id, 'option', 'vendor-option', 'ubiquiti', 'unifi-controller', value]

class Dhcpv6ExtraLeaves:

    def get_root_delete(self) -> List[str]:
        return ['service', 'dhcpv6-server']

    def get_global_parameters_delete(self) -> List[str]:
        return ['service', 'dhcpv6-server', 'global-parameters']

    def get_shared_network_option_delete(self, network_name, option) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'option', choice("option", option, DHCPV6_OPTIONS)]

    def get_shared_network_option_domain_search_delete(self, network_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'option', 'domain-search', value]

    def get_shared_network_option_name_server_delete(self, network_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'option', 'name-server', value]

    def get_shared_network_option_nis_domain_delete(self, network_name) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'option', 'nis-domain']

    def get_shared_network_option_nis_server_delete(self, network_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'option', 'nis-server', value]

    def get_shared_network_option_nisplus_domain_delete(self, network_name) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'option', 'nisplus-domain']

    def get_shared_network_option_nisplus_server_delete(self, network_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'option', 'nisplus-server', value]

    def get_shared_network_option_sip_server_delete(self, network_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'option', 'sip-server', value]

    def get_shared_network_option_sntp_server_delete(self, network_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'option', 'sntp-server', value]

    def get_shared_network_option_vendor_cisco_tftp_server_delete(self, network_name) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'option', 'vendor-option', 'cisco', 'tftp-server']

    def get_static_mapping_option_delete(self, network_name, subnet, mapping_name, option) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', choice("option", option, DHCPV6_OPTIONS)]

    def get_static_mapping_option_vendor_cisco_tftp_server_delete(self, network_name, subnet, mapping_name) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'vendor-option', 'cisco', 'tftp-server']

    def get_subnet_description_delete(self, network_name, subnet) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'description']

    def get_subnet_option_delete(self, network_name, subnet, option) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', choice("option", option, DHCPV6_OPTIONS)]

    def get_subnet_option_vendor_cisco_tftp_server_delete(self, network_name, subnet) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'vendor-option', 'cisco', 'tftp-server']

    def get_subnet_pd_prefix_prefix_length_delete(self, network_name, subnet, prefix) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'prefix-delegation', 'prefix', prefix, 'prefix-length']

    def get_subnet_range_option_delete(self, network_name, subnet, range_id, option) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'range', range_id, 'option', choice("option", option, DHCPV6_OPTIONS)]

    def get_subnet_range_option_vendor_cisco_tftp_server_delete(self, network_name, subnet, range_id) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'range', range_id, 'option', 'vendor-option', 'cisco', 'tftp-server']

    def get_subnet_static_mapping_description_delete(self, network_name, subnet, mapping_name) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'description']

    def get_subnet_static_mapping_identifier_duid_delete(self, network_name, subnet, mapping_name) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'identifier', 'duid']

    def get_subnet_static_mapping_option_domain_search_delete(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'domain-search', value]

    def get_subnet_static_mapping_option_name_server_delete(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'name-server', value]

    def get_subnet_static_mapping_option_nis_domain_delete(self, network_name, subnet, mapping_name) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'nis-domain']

    def get_subnet_static_mapping_option_nis_server_delete(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'nis-server', value]

    def get_subnet_static_mapping_option_nisplus_domain_delete(self, network_name, subnet, mapping_name) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'nisplus-domain']

    def get_subnet_static_mapping_option_nisplus_server_delete(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'nisplus-server', value]

    def get_subnet_static_mapping_option_sip_server_delete(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'sip-server', value]

    def get_subnet_static_mapping_option_sntp_server_delete(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'sntp-server', value]

    def get_root(self) -> List[str]:
        return ['service', 'dhcpv6-server']

    def get_global_parameters(self, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'global-parameters', value]

    def get_shared_network_option(self, network_name, option, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'option', choice("option", option, DHCPV6_OPTIONS), value]

    def get_shared_network_option_domain_search(self, network_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'option', 'domain-search', value]

    def get_shared_network_option_name_server(self, network_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'option', 'name-server', value]

    def get_shared_network_option_nis_domain(self, network_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'option', 'nis-domain', value]

    def get_shared_network_option_nis_server(self, network_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'option', 'nis-server', value]

    def get_shared_network_option_nisplus_domain(self, network_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'option', 'nisplus-domain', value]

    def get_shared_network_option_nisplus_server(self, network_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'option', 'nisplus-server', value]

    def get_shared_network_option_sip_server(self, network_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'option', 'sip-server', value]

    def get_shared_network_option_sntp_server(self, network_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'option', 'sntp-server', value]

    def get_shared_network_option_vendor_cisco_tftp_server(self, network_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'option', 'vendor-option', 'cisco', 'tftp-server', value]

    def get_static_mapping_option(self, network_name, subnet, mapping_name, option, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', choice("option", option, DHCPV6_OPTIONS), value]

    def get_static_mapping_option_vendor_cisco_tftp_server(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'vendor-option', 'cisco', 'tftp-server', value]

    def get_subnet_description(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'description', value]

    def get_subnet_option(self, network_name, subnet, option, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', choice("option", option, DHCPV6_OPTIONS), value]

    def get_subnet_option_vendor_cisco_tftp_server(self, network_name, subnet, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'option', 'vendor-option', 'cisco', 'tftp-server', value]

    def get_subnet_pd_prefix_prefix_length(self, network_name, subnet, prefix, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'prefix-delegation', 'prefix', prefix, 'prefix-length', value]

    def get_subnet_range_option(self, network_name, subnet, range_id, option, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'range', range_id, 'option', choice("option", option, DHCPV6_OPTIONS), value]

    def get_subnet_range_option_vendor_cisco_tftp_server(self, network_name, subnet, range_id, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'range', range_id, 'option', 'vendor-option', 'cisco', 'tftp-server', value]

    def get_subnet_static_mapping_description(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'description', value]

    def get_subnet_static_mapping_identifier_duid(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'identifier', 'duid', value]

    def get_subnet_static_mapping_option_domain_search(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'domain-search', value]

    def get_subnet_static_mapping_option_name_server(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'name-server', value]

    def get_subnet_static_mapping_option_nis_domain(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'nis-domain', value]

    def get_subnet_static_mapping_option_nis_server(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'nis-server', value]

    def get_subnet_static_mapping_option_nisplus_domain(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'nisplus-domain', value]

    def get_subnet_static_mapping_option_nisplus_server(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'nisplus-server', value]

    def get_subnet_static_mapping_option_sip_server(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'sip-server', value]

    def get_subnet_static_mapping_option_sntp_server(self, network_name, subnet, mapping_name, value) -> List[str]:
        return ['service', 'dhcpv6-server', 'shared-network-name', network_name, 'subnet', subnet, 'static-mapping', mapping_name, 'option', 'sntp-server', value]
