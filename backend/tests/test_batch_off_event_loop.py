"""Named async routes must not call blocking VyOS I/O on the event loop.

Same rule as NTP and BFD: execute_batch goes through run_in_threadpool.
generate_openvpn_shared_secret has no execute_batch; its blocking call is
device.generate, and that call is offloaded the same way.
get_full_config on the named config handlers is offloaded the same way.
"""

import ast
import functools
from pathlib import Path

import pytest

from tests.backend_sources import BACKEND, backend_trees, parsed

# handler, file, blocking attribute, expected offload count
OFFLOADED = [
    ("wireguard_batch", "routers/wireguard/wireguard.py", "execute_batch", 1),
    ("container_batch_configure", "routers/container/container.py", "execute_batch", 1),
    ("console_server_batch_configure", "routers/console_server/console_server.py", "execute_batch", 1),
    ("tftp_server_batch_configure", "routers/tftp_server/tftp_server.py", "execute_batch", 1),
    ("nhrp_batch_configure", "routers/nhrp/nhrp.py", "execute_batch", 1),
    ("rpki_batch_configure", "routers/rpki/rpki.py", "execute_batch", 1),
    ("service_monitoring_batch_configure", "routers/service_monitoring/service_monitoring.py", "execute_batch", 1),
    ("broadcast_relay_batch_configure", "routers/broadcast_relay/broadcast_relay.py", "execute_batch", 1),
    ("ntp_batch_configure", "routers/ntp/ntp.py", "execute_batch", 1),
    ("event_handler_batch_configure", "routers/event_handler/event_handler.py", "execute_batch", 1),
    ("batch_configure_nat", "routers/nat/nat.py", "execute_batch", 1),
    ("reorder_nat_rules", "routers/nat/nat.py", "get_full_config", 1),
    ("reorder_nat_rules", "routers/nat/nat.py", "execute_batch", 1),
    ("batch_configure", "routers/high_availability/high_availability.py", "execute_batch", 1),
]

# Same offload, added for the remaining config readers and the batch
# handlers in those files. Ids include the path so they stay unique.
REMAINING_OFFLOADED = [
    ("get_nat_config", "routers/nat/nat.py", "get_full_config", 1),
    ("get_config", "routers/nat64/nat64.py", "get_full_config", 1),
    ("batch_configure", "routers/nat64/nat64.py", "execute_batch", 1),
    ("reorder_nat64_rules", "routers/nat64/nat64.py", "get_full_config", 1),
    ("reorder_nat64_rules", "routers/nat64/nat64.py", "execute_batch", 1),
    ("get_config", "routers/nat66/nat66.py", "get_full_config", 1),
    ("batch_configure", "routers/nat66/nat66.py", "execute_batch", 1),
    ("reorder_nat66_rules", "routers/nat66/nat66.py", "get_full_config", 1),
    ("reorder_nat66_rules", "routers/nat66/nat66.py", "execute_batch", 1),
    ("get_l2tp_config", "routers/l2tp/l2tp.py", "get_full_config", 1),
    ("l2tp_batch_configure", "routers/l2tp/l2tp.py", "execute_batch", 1),
    ("get_ipsec_config", "routers/ipsec/ipsec.py", "get_full_config", 1),
    ("ipsec_batch_configure", "routers/ipsec/ipsec.py", "execute_batch", 1),
    ("get_config", "routers/load_balancing/load_balancing.py", "get_full_config", 1),
    ("batch_configure", "routers/load_balancing/load_balancing.py", "execute_batch", 1),
    ("get_available_ethernet_interfaces", "routers/show.py", "get_full_config", 1),
    ("get_available_ethernet_interfaces", "routers/show.py", "show", 1),
    ("get_interface_counters", "routers/show.py", "show", 1),
    ("get_system_updates", "routers/show.py", "read_system_updates", 1),
    ("get_all_interfaces", "routers/show.py", "get_full_config", 1),
    ("get_all_interfaces", "routers/show.py", "show", 1),
    ("get_dhcp_config", "routers/dhcp_server/dhcp_server.py", "get_full_config", 1),
    ("dhcp_batch_configure", "routers/dhcp_server/dhcp_server.py", "execute_batch", 1),
    ("get_webproxy_config", "routers/webproxy/webproxy.py", "get_full_config", 1),
    ("webproxy_batch_configure", "routers/webproxy/webproxy.py", "execute_batch", 1),
    ("get_isis_config", "routers/isis/isis.py", "get_full_config", 1),
    ("isis_batch_configure", "routers/isis/isis.py", "execute_batch", 1),
    ("get_local_route_config", "routers/local_route/local_route.py", "get_full_config", 1),
    ("local_route_batch_configure", "routers/local_route/local_route.py", "execute_batch", 1),
    ("local_route_reorder_rules", "routers/local_route/local_route.py", "get_full_config", 1),
    ("local_route_reorder_rules", "routers/local_route/local_route.py", "execute_batch", 1),
    ("get_groups_config", "routers/firewall/groups.py", "get_full_config", 1),
    ("configure_group_batch", "routers/firewall/groups.py", "execute_batch", 1),
]

# Firewall family batch and reorder. Ids include the path so batch_configure
# does not collide with the same handler name in other files.
FIREWALL_FAMILY_OFFLOADED = [
    ("get_config", "routers/firewall/family.py", "get_full_config", 1),
    ("reorder_rules", "routers/firewall/family.py", "get_full_config", 1),
    ("batch_configure", "routers/firewall/family.py", "execute_batch", 1),
    ("reorder_rules", "routers/firewall/family.py", "execute_batch", 1),
]

FIREWALL_FLOWTABLES_OFFLOADED = [
    ("get_flowtables_config", "routers/firewall/flowtables.py", "get_full_config", 1),
    ("batch_configure_flowtable", "routers/firewall/flowtables.py", "execute_batch", 1),
]

FIREWALL_ZONES_OFFLOADED = [
    ("get_config", "routers/firewall/zones.py", "get_full_config", 1),
    ("batch_configure", "routers/firewall/zones.py", "execute_batch", 1),
    ("provision_zone", "routers/firewall/zones.py", "execute_batch", 1),
    ("provision_zone", "routers/firewall/zones.py", "get_full_config", 1),
    ("deprovision_zone", "routers/firewall/zones.py", "execute_batch", 1),
    ("deprovision_zone", "routers/firewall/zones.py", "get_full_config", 1),
]

FIREWALL_BRIDGE_OFFLOADED = [
    ("configure_bridge_batch", "routers/firewall/bridge.py", "execute_batch", 1),
    ("reorder_bridge_rules", "routers/firewall/bridge.py", "get_full_config", 1),
    ("reorder_bridge_rules", "routers/firewall/bridge.py", "execute_batch", 1),
    ("get_bridge_config", "routers/firewall/bridge.py", "get_full_config", 1),
]

BABEL_OFFLOADED = [
    ("babel_batch_configure", "routers/babel/babel.py", "execute_batch", 1),
]

BGP_OFFLOADED = [
    ("get_bgp_config", "routers/bgp/bgp.py", "get_full_config", 1),
    ("bgp_batch_configure", "routers/bgp/bgp.py", "execute_batch", 1),
]

CONNTRACK_SYNC_OFFLOADED = [
    ("get_conntrack_sync_config", "routers/conntrack_sync/conntrack_sync.py", "get_full_config", 1),
    ("conntrack_sync_batch_configure", "routers/conntrack_sync/conntrack_sync.py", "execute_batch", 1),
]

SURICATA_OFFLOADED = [
    ("get_suricata_config", "routers/suricata/suricata.py", "get_full_config", 1),
    ("suricata_batch_configure", "routers/suricata/suricata.py", "execute_batch", 1),
]

CONFIG_SAVE_OFFLOADED = [
    # Save and discard run whole under the router's write lock (#1702).
    ("save_config", "routers/config/config.py", "save_boot_config", 1),
    ("discard_config", "routers/config/config.py", "_discard_unsaved", 1),
]

HTTPS_OFFLOADED = [
    ("get_https_config", "routers/https/https.py", "get_full_config", 1),
    ("https_batch_configure", "routers/https/https.py", "execute_batch", 1),
]

OSPF_OFFLOADED = [
    ("get_ospf_config", "routers/ospf/ospf.py", "get_full_config", 1),
    ("ospf_batch_configure", "routers/ospf/ospf.py", "execute_batch", 1),
]

OSPFV3_OFFLOADED = [
    ("get_ospfv3_config", "routers/ospfv3/ospfv3.py", "get_full_config", 1),
    ("ospfv3_batch_configure", "routers/ospfv3/ospfv3.py", "execute_batch", 1),
]

IPOE_SERVER_OFFLOADED = [
    ("get_ipoe_config", "routers/ipoe_server/ipoe_server.py", "get_full_config", 1),
    ("ipoe_batch_configure", "routers/ipoe_server/ipoe_server.py", "execute_batch", 1),
]

POLICY_LIST_OFFLOADED = [
    ("get_config", "routers/policy_list/policy_list.py", "get_full_config", 1),
    ("batch_configure", "routers/policy_list/policy_list.py", "execute_batch", 1),
    ("reorder_rules", "routers/policy_list/policy_list.py", "get_full_config", 1),
    ("reorder_rules", "routers/policy_list/policy_list.py", "execute_batch", 1),
]

SEGMENT_ROUTING_OFFLOADED = [
    ("get_segment_routing_config", "routers/segment_routing/segment_routing.py", "get_full_config", 1),
    ("segment_routing_batch_configure", "routers/segment_routing/segment_routing.py", "execute_batch", 1),
]

VRF_OFFLOADED = [
    ("get_vrf_config", "routers/vrf/vrf.py", "get_full_config", 1),
    ("vrf_batch_configure", "routers/vrf/vrf.py", "execute_batch", 1),
]

STATIC_ROUTES_OFFLOADED = [
    ("get_static_routes_config", "routers/static_routes/static_routes.py", "get_full_config", 1),
    ("static_routes_batch_configure", "routers/static_routes/static_routes.py", "execute_batch", 1),
]

BFD_OFFLOADED = [
    ("get_bfd_config", "routers/bfd/bfd.py", "get_full_config", 1),
    ("bfd_batch_configure", "routers/bfd/bfd.py", "execute_batch", 1),
    ("get_bfd_status", "routers/bfd/bfd.py", "show", 1),
]

WIREGUARD_OFFLOADED = [
    ("generate_keypair", "routers/wireguard/wireguard.py", "generate", 1),
    ("generate_psk", "routers/wireguard/wireguard.py", "generate", 1),
    ("get_interface_status", "routers/wireguard/wireguard.py", "show", 1),
    ("get_interface_public_key", "routers/wireguard/wireguard.py", "show", 1),
]

RIP_OFFLOADED = [
    ("get_rip_config", "routers/rip/rip.py", "get_full_config", 1),
    ("rip_batch_configure", "routers/rip/rip.py", "execute_batch", 1),
]

RIPNG_OFFLOADED = [
    ("get_ripng_config", "routers/ripng/ripng.py", "get_full_config", 1),
    ("ripng_batch_configure", "routers/ripng/ripng.py", "execute_batch", 1),
]

PIM_OFFLOADED = [
    ("get_pim_config", "routers/pim/pim.py", "get_full_config", 1),
    ("pim_batch_configure", "routers/pim/pim.py", "execute_batch", 1),
]

PIM6_OFFLOADED = [
    ("get_pim6_config", "routers/pim6/pim6.py", "get_full_config", 1),
    ("pim6_batch_configure", "routers/pim6/pim6.py", "execute_batch", 1),
]

PREFIX_LIST_OFFLOADED = [
    ("get_prefix_list_config", "routers/prefix_list/prefix_list.py", "get_full_config", 1),
    ("prefix_list_batch_configure", "routers/prefix_list/prefix_list.py", "execute_batch", 1),
    ("reorder_prefix_list_rules", "routers/prefix_list/prefix_list.py", "get_full_config", 1),
    ("reorder_prefix_list_rules", "routers/prefix_list/prefix_list.py", "execute_batch", 1),
]

ACCESS_LIST_OFFLOADED = [
    ("get_access_list_config", "routers/access_list/access_list.py", "get_full_config", 1),
    ("access_list_batch_configure", "routers/access_list/access_list.py", "execute_batch", 1),
    ("reorder_access_list_rules", "routers/access_list/access_list.py", "get_full_config", 1),
    ("reorder_access_list_rules", "routers/access_list/access_list.py", "execute_batch", 1),
]

ROUTE_MAP_OFFLOADED = [
    ("get_route_map_config", "routers/route_map/route_map.py", "get_full_config", 1),
    ("route_map_batch_configure", "routers/route_map/route_map.py", "execute_batch", 1),
    ("reorder_route_map_rules", "routers/route_map/route_map.py", "get_full_config", 1),
    ("reorder_route_map_rules", "routers/route_map/route_map.py", "execute_batch", 1),
]

TRAFFIC_ENGINEERING_OFFLOADED = [
    ("get_te_config", "routers/traffic_engineering/traffic_engineering.py", "get_full_config", 1),
    ("te_batch_configure", "routers/traffic_engineering/traffic_engineering.py", "execute_batch", 1),
]

CONSOLE_SERVER_OFFLOADED = [
    ("get_console_server_config", "routers/console_server/console_server.py", "get_full_config", 1),
]

TFTP_SERVER_OFFLOADED = [
    ("get_tftp_server_config", "routers/tftp_server/tftp_server.py", "get_full_config", 1),
]

NDP_PROXY_OFFLOADED = [
    ("get_ndp_proxy_config", "routers/ndp_proxy/ndp_proxy.py", "get_full_config", 1),
]

SLA_OFFLOADED = [
    ("get_sla_config", "routers/sla/sla.py", "get_full_config", 1),
]

DHCP_RELAY_OFFLOADED = [
    ("get_dhcp_relay_config", "routers/dhcp_relay/dhcp_relay.py", "get_full_config", 1),
    ("get_dhcpv6_relay_config", "routers/dhcpv6_relay/dhcpv6_relay.py", "get_full_config", 1),
]

SNMP_OFFLOADED = [
    ("get_snmp_config", "routers/snmp/snmp.py", "get_full_config", 1),
]

DNS_DYNAMIC_OFFLOADED = [
    ("get_dns_dynamic_config", "routers/dns_dynamic/dns_dynamic.py", "get_full_config", 1),
]

MPLS_OFFLOADED = [
    ("get_mpls_config", "routers/mpls/mpls.py", "get_full_config", 1),
]

QOS_OFFLOADED = [
    ("get_qos_config", "routers/qos/qos.py", "get_full_config", 1),
]

SALT_MINION_OFFLOADED = [
    ("get_salt_minion_config", "routers/salt_minion/salt_minion.py", "get_full_config", 1),
]

LLDP_OFFLOADED = [
    ("get_lldp_config", "routers/lldp/lldp.py", "get_full_config", 1),
]

MDNS_OFFLOADED = [
    ("get_mdns_config", "routers/mdns/mdns.py", "get_full_config", 1),
]

IGMP_PROXY_OFFLOADED = [
    ("get_igmp_proxy_config", "routers/igmp_proxy/igmp_proxy.py", "get_full_config", 1),
]

SSH_OFFLOADED = [
    ("get_ssh_config", "routers/ssh/ssh.py", "get_full_config", 1),
]

OPENFABRIC_OFFLOADED = [
    ("get_config", "routers/openfabric/openfabric.py", "get_full_config", 1),
]

DNS_FORWARDING_OFFLOADED = [
    ("get_dns_forwarding_config", "routers/dns_forwarding/dns_forwarding.py", "get_full_config", 1),
]

DHCPV6_SERVER_OFFLOADED = [
    ("get_dhcpv6_server_config", "routers/dhcpv6_server/dhcpv6_server.py", "get_full_config", 1),
]

SYSTEM_OFFLOADED = [
    ("list_archive_files_endpoint", "routers/system/system.py", "get_full_config", 1),
    ("get_archive_diff", "routers/system/system.py", "get_full_config", 1),
    ("restore_config", "routers/system/system.py", "get_full_config", 1),
    ("restore_config", "routers/system/system.py", "load_config_file", 1),
    ("get_system_config", "routers/system/system.py", "get_full_config", 1),
    ("system_batch_configure", "routers/system/system.py", "get_full_config", 1),
    ("system_batch_configure", "routers/system/system.py", "execute_batch", 1),
    ("reorder_conntrack_rules", "routers/system/system.py", "get_full_config", 1),
    ("reorder_conntrack_rules", "routers/system/system.py", "execute_batch", 1),
    ("get_system_info", "routers/system/system.py", "get_full_config", 1),
]

DUMMY_OFFLOADED = [
    ("get_config", "routers/interfaces/dummy.py", "get_full_config", 1),
]

GENEVE_OFFLOADED = [
    ("get_config", "routers/interfaces/geneve.py", "get_full_config", 1),
]

L2TPV3_OFFLOADED = [
    ("get_config", "routers/interfaces/l2tpv3.py", "get_full_config", 1),
]

TUNNEL_OFFLOADED = [
    ("get_config", "routers/interfaces/tunnel.py", "get_full_config", 1),
]

OPENVPN_INTERFACE_OFFLOADED = [
    ("get_config", "routers/interfaces/openvpn.py", "get_full_config", 1),
    ("get_export_options", "routers/interfaces/openvpn.py", "get_full_config", 1),
    ("client_export", "routers/interfaces/openvpn.py", "get_full_config", 1),
    ("client_export", "routers/interfaces/openvpn.py", "generate", 1),
]

PPPOE_INTERFACE_OFFLOADED = [
    ("get_config", "routers/interfaces/pppoe.py", "get_full_config", 1),
]

PSEUDO_ETHERNET_OFFLOADED = [
    ("get_config", "routers/interfaces/pseudo_ethernet.py", "get_full_config", 1),
]

BONDING_OFFLOADED = [
    ("get_bonding_config", "routers/interfaces/bonding.py", "get_full_config", 1),
]

BRIDGE_OFFLOADED = [
    ("get_bridge_config", "routers/interfaces/bridge.py", "get_full_config", 1),
]

VIRTUAL_ETHERNET_OFFLOADED = [
    ("get_config", "routers/interfaces/virtual_ethernet.py", "get_full_config", 1),
]

WIRELESS_OFFLOADED = [
    ("get_config", "routers/interfaces/wireless.py", "get_full_config", 1),
]

WWAN_OFFLOADED = [
    ("get_config", "routers/interfaces/wwan.py", "get_full_config", 1),
]

ETHERNET_OFFLOADED = [
    ("get_ethernet_config", "routers/interfaces/ethernet.py", "get_full_config", 1),
    ("get_ethernet_transceiver", "routers/interfaces/ethernet.py", "show", 1),
]

VPP_OFFLOADED = [
    ("get_config", "routers/interfaces/vpp.py", "get_full_config", 1),
]

CONFIG_SYNC_OFFLOADED = [
    ("get_config_sync_config", "routers/config_sync/config_sync.py", "get_full_config", 1),
    ("config_sync_batch_configure", "routers/config_sync/config_sync.py", "execute_batch", 1),
]

NHRP_OFFLOADED = [
    ("get_nhrp_config", "routers/nhrp/nhrp.py", "get_full_config", 1),
]

RPKI_OFFLOADED = [
    ("get_rpki_config", "routers/rpki/rpki.py", "get_full_config", 1),
]

SERVICE_MONITORING_OFFLOADED = [
    ("get_service_monitoring_config", "routers/service_monitoring/service_monitoring.py", "get_full_config", 1),
]

BROADCAST_RELAY_OFFLOADED = [
    ("get_broadcast_relay_config", "routers/broadcast_relay/broadcast_relay.py", "get_full_config", 1),
]

NTP_OFFLOADED = [
    ("get_ntp_config", "routers/ntp/ntp.py", "get_full_config", 1),
]

PPPOE_SERVER_OFFLOADED = [
    ("get_pppoe_config", "routers/pppoe_server/pppoe_server.py", "get_full_config", 1),
    ("reset_pppoe_session", "routers/pppoe_server/pppoe_server.py", "reset", 1),
    ("pppoe_batch_configure", "routers/pppoe_server/pppoe_server.py", "execute_batch", 1),
]

VXLAN_OFFLOADED = [
    ("get_config", "routers/interfaces/vxlan.py", "get_full_config", 1),
]

FAILOVER_OFFLOADED = [
    ("get_failover_config", "routers/failover/failover.py", "get_full_config", 1),
    ("failover_batch_configure", "routers/failover/failover.py", "execute_batch", 1),
]

FIREWALL_GLOBAL_OPTIONS_OFFLOADED = [
    ("get_firewall_global_options_config", "routers/firewall_global_options/firewall_global_options.py", "get_full_config", 1),
    ("firewall_global_options_batch_configure", "routers/firewall_global_options/firewall_global_options.py", "execute_batch", 1),
]

ROUTE_POLICY_OFFLOADED = [
    ("get_route_config", "routers/route/route.py", "get_full_config", 1),
    ("route_batch_configure", "routers/route/route.py", "execute_batch", 1),
    ("reorder_rules", "routers/route/route.py", "get_full_config", 1),
    ("reorder_rules", "routers/route/route.py", "execute_batch", 1),
]

PKI_OFFLOADED = [
    # Each generate route reads the config once (409 check), runs key or DH
    # generation off the loop (RSA and EC branches count twice) and commits once.
    ("get_pki_config", "routers/pki/pki.py", "get_full_config", 1),
    ("reveal_pki_value", "routers/pki/pki.py", "get_full_config", 1),
    ("pki_batch_configure", "routers/pki/pki.py", "execute_batch", 1),
    ("generate_ca", "routers/pki/pki.py", "get_full_config", 1),
    ("generate_ca", "routers/pki/pki.py", "generate_private_key", 2),
    ("generate_ca", "routers/pki/pki.py", "execute_batch", 1),
    ("generate_key_pair", "routers/pki/pki.py", "get_full_config", 1),
    ("generate_key_pair", "routers/pki/pki.py", "generate_private_key", 2),
    ("generate_key_pair", "routers/pki/pki.py", "execute_batch", 1),
    ("generate_dh", "routers/pki/pki.py", "get_full_config", 1),
    ("generate_dh", "routers/pki/pki.py", "generate_parameters", 1),
    ("generate_dh", "routers/pki/pki.py", "execute_batch", 1),
    ("generate_certificate", "routers/pki/pki.py", "get_full_config", 1),
    ("generate_certificate", "routers/pki/pki.py", "generate_private_key", 2),
    ("generate_certificate", "routers/pki/pki.py", "execute_batch", 1),
    ("generate_openvpn_shared_secret", "routers/pki/pki.py", "get_full_config", 1),
    ("generate_openvpn_shared_secret", "routers/pki/pki.py", "generate", 1),
    ("generate_openvpn_shared_secret", "routers/pki/pki.py", "execute_batch", 1),
    ("generate_openssh", "routers/pki/pki.py", "get_full_config", 1),
    ("generate_openssh", "routers/pki/pki.py", "generate_private_key", 1),
    ("generate_openssh", "routers/pki/pki.py", "execute_batch", 1),
]

CONTAINER_OFFLOADED = [
    ("get_container_config", "routers/container/container.py", "get_full_config", 1),
    ("_configured_container_image", "routers/container/container.py", "get_full_config", 1),
    ("_show_output", "routers/container/container.py", "show", 1),
]

# reboot_system and poweroff_system send through _run_power_action.
POWER_OFFLOADED = [
    ("_run_power_action", "routers/power/power.py", "reboot", 1),
    ("_run_power_action", "routers/power/power.py", "poweroff", 1),
    ("get_scheduled_power_status", "routers/power/power.py", "show", 1),
    ("get_vyos_timezone", "routers/power/power.py", "get_full_config", 1),
]

# handler, file, blocking attribute, expected offload count
CONFIG_OFFLOADED = [
    ("get_wireguard_config", "routers/wireguard/wireguard.py", "get_full_config", 1),
    ("get_config", "routers/high_availability/high_availability.py", "get_full_config", 1),
]

# The last handlers that committed on the event loop.
LAST_BATCH_OFFLOADED = [
    ("dhcp_relay_batch_configure", "routers/dhcp_relay/dhcp_relay.py", "execute_batch", 1),
    ("dhcpv6_relay_batch_configure", "routers/dhcpv6_relay/dhcpv6_relay.py", "execute_batch", 1),
    ("dhcpv6_server_batch_configure", "routers/dhcpv6_server/dhcpv6_server.py", "execute_batch", 1),
    ("dns_dynamic_batch_configure", "routers/dns_dynamic/dns_dynamic.py", "execute_batch", 1),
    ("dns_forwarding_batch_configure", "routers/dns_forwarding/dns_forwarding.py", "execute_batch", 1),
    ("igmp_proxy_batch_configure", "routers/igmp_proxy/igmp_proxy.py", "execute_batch", 1),
    ("lldp_batch_configure", "routers/lldp/lldp.py", "execute_batch", 1),
    ("mdns_batch_configure", "routers/mdns/mdns.py", "execute_batch", 1),
    ("mpls_batch_configure", "routers/mpls/mpls.py", "execute_batch", 1),
    ("ndp_proxy_batch_configure", "routers/ndp_proxy/ndp_proxy.py", "execute_batch", 1),
    ("openfabric_batch_configure", "routers/openfabric/openfabric.py", "execute_batch", 1),
    ("qos_batch_configure", "routers/qos/qos.py", "execute_batch", 1),
    ("router_advert_batch_configure", "routers/router_advert/router_advert.py", "execute_batch", 1),
    ("salt_minion_batch_configure", "routers/salt_minion/salt_minion.py", "execute_batch", 1),
    ("sla_batch_configure", "routers/sla/sla.py", "execute_batch", 1),
    ("snmp_batch_configure", "routers/snmp/snmp.py", "execute_batch", 1),
    ("ssh_batch_configure", "routers/ssh/ssh.py", "execute_batch", 1),
]

# Interface types whose batch commits inside the shared helper.
INTERFACE_HELPER_OFFLOADED = [
    ("configure_bonding_batch", "routers/interfaces/bonding.py", "run_interface_batch", 1),
    ("configure_bridge_batch", "routers/interfaces/bridge.py", "run_interface_batch", 1),
    ("batch_configure", "routers/interfaces/dummy.py", "run_interface_batch", 1),
    ("configure_interface_batch", "routers/interfaces/ethernet.py", "run_interface_batch", 1),
    ("batch_configure", "routers/interfaces/geneve.py", "run_interface_batch", 1),
    ("batch_configure", "routers/interfaces/l2tpv3.py", "run_interface_batch", 1),
    ("batch_configure", "routers/interfaces/openvpn.py", "run_interface_batch", 1),
    ("batch_configure", "routers/interfaces/pppoe.py", "run_interface_batch", 1),
    ("batch_configure", "routers/interfaces/pseudo_ethernet.py", "run_interface_batch", 1),
    ("batch_configure", "routers/interfaces/tunnel.py", "run_interface_batch", 1),
    ("batch_configure", "routers/interfaces/virtual_ethernet.py", "run_interface_batch", 1),
    ("batch_configure", "routers/interfaces/vpp.py", "run_interface_batch", 1),
    ("batch_configure", "routers/interfaces/vxlan.py", "run_interface_batch", 1),
    ("batch_configure", "routers/interfaces/wireless.py", "run_interface_batch", 1),
    ("batch_configure", "routers/interfaces/wwan.py", "run_interface_batch", 1),
]


def _handler(path: Path, name: str) -> ast.AsyncFunctionDef:
    tree = ast.parse(path.read_text())
    return next(
        node
        for node in ast.walk(tree)
        if isinstance(node, ast.AsyncFunctionDef) and node.name == name
    )


def _direct_calls(handler: ast.AST, attr: str) -> list[ast.Call]:
    return [
        node
        for node in ast.walk(handler)
        if isinstance(node, ast.Call)
        # service.execute_batch(...) or a helper called by its bare name.
        and attr in (getattr(node.func, "attr", None), getattr(node.func, "id", None))
    ]


def _offloaded(handler: ast.AST, attr: str) -> list[ast.Await]:
    found = []
    for node in ast.walk(handler):
        if not isinstance(node, ast.Await):
            continue
        call = node.value
        if not isinstance(call, ast.Call):
            continue
        func = call.func
        if not (isinstance(func, ast.Name) and func.id == "run_in_threadpool"):
            continue
        target = call.args[0] if call.args else None
        if (
            (isinstance(target, ast.Attribute) and target.attr == attr)
            # A module-level helper that does the device I/O under a lock.
            or (isinstance(target, ast.Name) and target.id == attr)
        ):
            found.append(node)
    return found


@pytest.mark.parametrize(
    "name,rel,attr,count",
    OFFLOADED,
    ids=[row[0] for row in OFFLOADED],
)
def test_named_handler_runs_blocking_io_off_the_event_loop(name, rel, attr, count):
    handler = _handler(BACKEND / rel, name)
    assert not _direct_calls(handler, attr), f"{attr} must not run on the event loop"
    assert len(_offloaded(handler, attr)) == count, (
        f"{attr} must go through run_in_threadpool"
    )


@pytest.mark.parametrize(
    "name,rel,attr,count",
    CONFIG_OFFLOADED,
    ids=[row[0] for row in CONFIG_OFFLOADED],
)
def test_named_config_handler_reads_config_off_the_event_loop(name, rel, attr, count):
    handler = _handler(BACKEND / rel, name)
    assert not _direct_calls(handler, attr), f"{attr} must not run on the event loop"
    assert len(_offloaded(handler, attr)) == count, (
        f"{attr} must go through run_in_threadpool"
    )


@pytest.mark.parametrize(
    "name,rel,attr,count",
    REMAINING_OFFLOADED + FIREWALL_FAMILY_OFFLOADED + FIREWALL_FLOWTABLES_OFFLOADED + FIREWALL_ZONES_OFFLOADED + FIREWALL_BRIDGE_OFFLOADED + BABEL_OFFLOADED + BGP_OFFLOADED + CONNTRACK_SYNC_OFFLOADED + SURICATA_OFFLOADED + CONFIG_SAVE_OFFLOADED + HTTPS_OFFLOADED + OSPF_OFFLOADED + IPOE_SERVER_OFFLOADED + POLICY_LIST_OFFLOADED + SEGMENT_ROUTING_OFFLOADED + STATIC_ROUTES_OFFLOADED + VRF_OFFLOADED + POWER_OFFLOADED + BFD_OFFLOADED + WIREGUARD_OFFLOADED + RIP_OFFLOADED + CONSOLE_SERVER_OFFLOADED + CONTAINER_OFFLOADED + TFTP_SERVER_OFFLOADED + NDP_PROXY_OFFLOADED + SLA_OFFLOADED + DHCP_RELAY_OFFLOADED + SNMP_OFFLOADED + DNS_DYNAMIC_OFFLOADED + MPLS_OFFLOADED + NHRP_OFFLOADED + RPKI_OFFLOADED + SERVICE_MONITORING_OFFLOADED + BROADCAST_RELAY_OFFLOADED + NTP_OFFLOADED + PPPOE_SERVER_OFFLOADED + VXLAN_OFFLOADED + FAILOVER_OFFLOADED + FIREWALL_GLOBAL_OPTIONS_OFFLOADED + ROUTE_POLICY_OFFLOADED + PKI_OFFLOADED + OSPFV3_OFFLOADED + RIPNG_OFFLOADED + PIM_OFFLOADED + PIM6_OFFLOADED + PREFIX_LIST_OFFLOADED + ACCESS_LIST_OFFLOADED + ROUTE_MAP_OFFLOADED + TRAFFIC_ENGINEERING_OFFLOADED + QOS_OFFLOADED + SALT_MINION_OFFLOADED + LLDP_OFFLOADED + MDNS_OFFLOADED + IGMP_PROXY_OFFLOADED + SSH_OFFLOADED + OPENFABRIC_OFFLOADED + DNS_FORWARDING_OFFLOADED + DHCPV6_SERVER_OFFLOADED + SYSTEM_OFFLOADED + DUMMY_OFFLOADED + GENEVE_OFFLOADED + L2TPV3_OFFLOADED + TUNNEL_OFFLOADED + OPENVPN_INTERFACE_OFFLOADED + PPPOE_INTERFACE_OFFLOADED + PSEUDO_ETHERNET_OFFLOADED + BONDING_OFFLOADED + BRIDGE_OFFLOADED + VIRTUAL_ETHERNET_OFFLOADED + WIRELESS_OFFLOADED + WWAN_OFFLOADED + ETHERNET_OFFLOADED + VPP_OFFLOADED + CONFIG_SYNC_OFFLOADED,
    ids=[f"{row[1]}:{row[0]}:{row[2]}" for row in REMAINING_OFFLOADED + FIREWALL_FAMILY_OFFLOADED + FIREWALL_FLOWTABLES_OFFLOADED + FIREWALL_ZONES_OFFLOADED + FIREWALL_BRIDGE_OFFLOADED + BABEL_OFFLOADED + BGP_OFFLOADED + CONNTRACK_SYNC_OFFLOADED + SURICATA_OFFLOADED + CONFIG_SAVE_OFFLOADED + HTTPS_OFFLOADED + OSPF_OFFLOADED + IPOE_SERVER_OFFLOADED + POLICY_LIST_OFFLOADED + SEGMENT_ROUTING_OFFLOADED + STATIC_ROUTES_OFFLOADED + VRF_OFFLOADED + POWER_OFFLOADED + BFD_OFFLOADED + WIREGUARD_OFFLOADED + RIP_OFFLOADED + CONSOLE_SERVER_OFFLOADED + CONTAINER_OFFLOADED + TFTP_SERVER_OFFLOADED + NDP_PROXY_OFFLOADED + SLA_OFFLOADED + DHCP_RELAY_OFFLOADED + SNMP_OFFLOADED + DNS_DYNAMIC_OFFLOADED + MPLS_OFFLOADED + NHRP_OFFLOADED + RPKI_OFFLOADED + SERVICE_MONITORING_OFFLOADED + BROADCAST_RELAY_OFFLOADED + NTP_OFFLOADED + PPPOE_SERVER_OFFLOADED + VXLAN_OFFLOADED + FAILOVER_OFFLOADED + FIREWALL_GLOBAL_OPTIONS_OFFLOADED + ROUTE_POLICY_OFFLOADED + PKI_OFFLOADED + OSPFV3_OFFLOADED + RIPNG_OFFLOADED + PIM_OFFLOADED + PIM6_OFFLOADED + PREFIX_LIST_OFFLOADED + ACCESS_LIST_OFFLOADED + ROUTE_MAP_OFFLOADED + TRAFFIC_ENGINEERING_OFFLOADED + QOS_OFFLOADED + SALT_MINION_OFFLOADED + LLDP_OFFLOADED + MDNS_OFFLOADED + IGMP_PROXY_OFFLOADED + SSH_OFFLOADED + OPENFABRIC_OFFLOADED + DNS_FORWARDING_OFFLOADED + DHCPV6_SERVER_OFFLOADED + SYSTEM_OFFLOADED + DUMMY_OFFLOADED + GENEVE_OFFLOADED + L2TPV3_OFFLOADED + TUNNEL_OFFLOADED + OPENVPN_INTERFACE_OFFLOADED + PPPOE_INTERFACE_OFFLOADED + PSEUDO_ETHERNET_OFFLOADED + BONDING_OFFLOADED + BRIDGE_OFFLOADED + VIRTUAL_ETHERNET_OFFLOADED + WIRELESS_OFFLOADED + WWAN_OFFLOADED + ETHERNET_OFFLOADED + VPP_OFFLOADED + CONFIG_SYNC_OFFLOADED],
)
def test_remaining_config_io_runs_off_the_event_loop(name, rel, attr, count):
    handler = _handler(BACKEND / rel, name)
    assert not _direct_calls(handler, attr), f"{attr} must not run on the event loop"
    assert len(_offloaded(handler, attr)) == count, (
        f"{attr} must go through run_in_threadpool"
    )


@pytest.mark.parametrize(
    "name,rel,attr,count",
    LAST_BATCH_OFFLOADED + INTERFACE_HELPER_OFFLOADED,
    ids=[f"{row[1]}:{row[0]}" for row in LAST_BATCH_OFFLOADED + INTERFACE_HELPER_OFFLOADED],
)
def test_last_batch_handlers_commit_off_the_event_loop(name, rel, attr, count):
    handler = _handler(BACKEND / rel, name)
    assert not _direct_calls(handler, attr), f"{attr} must not run on the event loop"
    assert len(_offloaded(handler, attr)) == count, (
        f"{attr} must go through run_in_threadpool"
    )


# ---------------------------------------------------------------------------
# The whole backend: nothing on the event loop waits for the router.
# ---------------------------------------------------------------------------

# VyOSService and VyDevice methods that wait for the router. In an async
# function each one blocks every other request and SSE stream for the whole
# round trip. These names are VyOS-only, so any receiver counts.
ROUTER_CALLS = {
    "execute_batch", "execute_batch_with_confirm", "commit_operations", "confirm_commit",
    "load_config_file", "get_full_config", "config_file_save", "config_file_load",
    "configure_multiple_op", "configure_set", "configure_delete",
    "retrieve_show_config", "retrieve_return_values", "image_add", "image_delete",
    "reboot", "poweroff", "_post_api", "_config_file_call", "_api_request", "_execute_request",
}
# Method names other objects have too: counted only on a VyOS receiver.
GENERIC_ROUTER_CALLS = {"show", "generate", "reset"}
VYOS_RECEIVERS = {"service", "vyos_service", "svc", "device", "vyos", "get_session_vyos_service"}
# Calls that run their first argument on a worker thread.
OFFLOADERS = {"run_in_threadpool", "to_thread", "run_in_executor"}


def _call_name(node: ast.AST):
    if not isinstance(node, ast.Call):
        return None
    return getattr(node.func, "attr", None) or getattr(node.func, "id", None)


def _is_router_call(node: ast.AST) -> bool:
    if not (isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)):
        return False
    if node.func.attr in ROUTER_CALLS:
        return True
    # The receiver's own name: `service`, `x.device`, `get_session_vyos_service(request)`.
    receiver = node.func.value
    if isinstance(receiver, ast.Call):
        receiver = receiver.func
    name = getattr(receiver, "attr", None) or getattr(receiver, "id", None)
    return node.func.attr in GENERIC_ROUTER_CALLS and name in VYOS_RECEIVERS


def _own_nodes(function: ast.AST):
    """The nodes of a function body, without the bodies of functions defined inside it."""
    todo = list(function.body)
    while todo:
        node = todo.pop()
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        yield node
        todo.extend(ast.iter_child_nodes(node))


def blocking_helpers(trees: list[ast.AST]) -> set[str]:
    """Names of the sync functions, anywhere in trees, that reach a router call.

    By name only: a call ``x.name(...)`` or ``name(...)`` counts as a call of
    every function called ``name``. The generic names are left out, since
    other objects have them too; _is_router_call covers them by receiver.
    """
    functions = [node for tree in trees for node in ast.walk(tree) if isinstance(node, ast.FunctionDef)]
    names: set[str] = set()
    grew = True
    while grew:
        grew = False
        for function in functions:
            if function.name in names or function.name in GENERIC_ROUTER_CALLS:
                continue
            if any(_is_router_call(node) or _call_name(node) in names for node in _own_nodes(function)):
                names.add(function.name)
                grew = True
    return names


def blocking_calls_on_the_event_loop(tree: ast.AST, helpers: set[str], label: str = "<source>") -> list[str]:
    """Every router call an async function makes on the loop, directly or through a sync helper.

    Only a lambda handed to an offloader runs elsewhere. Everything else in
    the function body runs on the loop, including the arguments of an awaited
    call and a lambda used as a callback. A function defined inside is judged
    where it is called: by its name, like any other helper.

    A helper imported under another name is followed in a tree from
    ``parsed``, which reads it by its own.

    Not followed: a sync function handed around as a value and called on the
    loop elsewhere, a class whose ``__init__`` reads the router, and a
    property that does.
    """
    found = []
    for function in ast.walk(tree):
        if not isinstance(function, ast.AsyncFunctionDef):
            continue
        nodes = list(_own_nodes(function))
        deferred = {
            id(inner)
            for node in nodes
            if _call_name(node) in OFFLOADERS
            for argument in [*node.args, *(keyword.value for keyword in node.keywords)]
            if isinstance(argument, ast.Lambda)
            for inner in ast.walk(argument)
        }
        for node in nodes:
            if id(node) in deferred or not isinstance(node, ast.Call):
                continue
            if _is_router_call(node) or _call_name(node) in helpers:
                found.append(f"{label}:{function.name}:{node.lineno} {ast.unparse(node.func)}")
    return found


@functools.lru_cache(maxsize=None)
def _backend_trees() -> dict[str, ast.AST]:
    # pyvyos is the device client itself: every call in it is a router call.
    return {name: tree for name, tree in backend_trees() if not name.startswith("pyvyos/")}


def test_nothing_on_the_event_loop_waits_for_the_router():
    trees = _backend_trees()
    helpers = blocking_helpers(list(trees.values()))

    found = [hit for label, tree in trees.items() for hit in blocking_calls_on_the_event_loop(tree, helpers, label)]

    assert found == []
    # Not vacuous: the scan read the routers and the event-loop code beside them,
    # and knows the helpers that commit.
    assert len([label for label in trees if label.startswith("routers/")]) > 100
    assert {"app.py", "dashboard_broadcaster.py", "session_vyos_service.py", "vyos_service.py"} <= set(trees)
    assert {"run_interface_batch", "execute_batch", "get_full_config", "_record_managed_config"} <= helpers
    assert not helpers & GENERIC_ROUTER_CALLS


def test_every_vyos_service_method_that_calls_the_device_is_known_to_the_scan():
    trees = _backend_trees()
    helpers = blocking_helpers(list(trees.values()))
    service = next(
        node for node in ast.walk(trees["vyos_service.py"])
        if isinstance(node, ast.ClassDef) and node.name == "VyOSService"
    )

    unknown = []
    for method in service.body:
        if not isinstance(method, ast.FunctionDef):
            continue
        touches_device = any(
            (isinstance(node, ast.Attribute) and node.attr in ("device", "_post_api"))
            or (isinstance(node, ast.Name) and node.id == "_requests")
            for node in ast.walk(method)
        )
        if touches_device and method.name not in helpers | ROUTER_CALLS | GENERIC_ROUTER_CALLS | {"__init__"}:
            unknown.append(method.name)

    assert unknown == []


def test_every_pyvyos_method_that_sends_a_request_is_known_to_the_scan():
    # pyvyos is not scanned for event-loop code (it has none), but its methods
    # are what the scan looks for: a new one must be added to the lists.
    sends = {"_api_request", "_execute_request"}
    unknown = []
    for name in ("pyvyos/core/device.py", "pyvyos/core/rest_client.py"):
        for owner in ast.walk(ast.parse((BACKEND / name).read_text())):
            if not isinstance(owner, ast.ClassDef):
                continue
            for method in owner.body:
                if not isinstance(method, ast.FunctionDef):
                    continue
                reaches = method.name in sends or any(_call_name(node) in sends for node in ast.walk(method))
                uses_requests = any(
                    isinstance(node, ast.Call) and ast.unparse(node.func).startswith("requests.")
                    for node in ast.walk(method)
                )
                if (reaches or uses_requests) and method.name not in ROUTER_CALLS | GENERIC_ROUTER_CALLS:
                    unknown.append(f"{owner.name}.{method.name}")

    assert unknown == []
    assert sends <= ROUTER_CALLS


PRELUDE = (
    "def _commit(service, builder):\n    return service.execute_batch(builder)\n"
    "def _outer(service, builder):\n    return _commit(service, builder)\n"
)


def _scan(source: str) -> list[str]:
    tree = parsed(PRELUDE + source)
    return blocking_calls_on_the_event_loop(tree, blocking_helpers([tree]) | {"run_interface_batch"})


@pytest.mark.parametrize(
    "body",
    [
        "response = service.execute_batch(builder)",
        "return vyos_service.get_full_config(refresh=True)",
        "service.device.reboot()",
        "x = [service.config_file_save() for _ in range(1)]",
        "from router_writes import _commit as write\n    write(service, builder)",
        # every commit path and device call, on any receiver
        "svc = service; return svc.execute_batch(builder)",
        "return get_session_vyos_service(request).commit_operations([])",
        "return service.confirm_commit('i')",
        "return service.load_config_file('f')",
        "return service.execute_batch_with_confirm(builder, 'i')",
        "return service.device.configure_multiple_op(op_path=[])",
        "return service.device.config_file_load(file='f')",
        "return service.device.retrieve_return_values(['x'])",
        "return vyos.show(['version'])",
        "return get_session_vyos_service(request).show(['version'])",
        "return self.service.device.generate(path=['x'])",
        "return service.device._api_request(command='show', op='show', path=['x'])",
        # through a helper: by name, as an attribute, two levels down
        "return run_interface_batch(service, builder, request)",
        "return interface_batch.run_interface_batch(service, builder, request)",
        "return _commit(service, builder)",
        "return self._commit(service, builder)",
        "return _outer(service, builder)",
        # an argument is evaluated on the loop even when the call is awaited
        "return await run_in_threadpool(service.execute_batch(builder))",
        "return await something(service.device.show(['x']))",
        # a callback runs on the loop
        "return sorted(items, key=lambda item: service.show(['x']))",
        "work = lambda: service.execute_batch(builder)\n    return work()",
        # a function defined inside and called on the loop
        "def work():\n        return service.execute_batch(builder)\n    return work()",
    ],
)
def test_the_scan_flags_a_router_call_on_the_event_loop(body):
    source = f"async def handler(self, service, vyos_service, vyos, builder, request, items):\n    {body}\n"

    assert len(_scan(source)) == 1, body


@pytest.mark.parametrize(
    "body",
    [
        "return await run_in_threadpool(service.execute_batch, builder)",
        "return await run_in_threadpool(lambda: service.get_full_config(refresh=True))",
        "return await asyncio.to_thread(service.config_file_save)",
        "return await run_in_threadpool(func=lambda: service.execute_batch(builder))",
        "return await loop.run_in_executor(None, lambda: service.device.show(['x']))",
        "return await run_in_threadpool(run_interface_batch, service, builder, request)",
        "return await run_in_threadpool(_commit, service, builder)",
        "def work():\n        return service.execute_batch(builder)\n    return await run_in_threadpool(work)",
        # other objects' methods with the generic names
        "return table.show()",
        "return user_service_registry.count()",
        "return Ed25519PrivateKey.generate()",
        "return counter.reset()",
        "return user_service.reset()",
        "return service_registry.show()",
        "return get_session_vyos_service(request).get_version()",
    ],
)
def test_the_scan_accepts_offloaded_and_unrelated_calls(body):
    source = f"async def handler(service, builder, request, table, loop, counter):\n    {body}\n"

    assert _scan(source) == [], body


def test_a_sync_function_may_call_the_router():
    assert _scan("def helper(service, builder):\n    return service.execute_batch(builder)\n") == []


def _handler_names(exc):
    names = set()
    etype = exc.type
    if isinstance(etype, ast.Name):
        names.add(etype.id)
    elif isinstance(etype, ast.Tuple):
        names.update(e.id for e in etype.elts if isinstance(e, ast.Name))
    return names


# handler, file: ValueError (a missing leaf) is HTTP 400 around the op loop;
# an empty batch ValueError from execute_batch stays a 500.
VALUE_ERROR_SCOPED = [
    ("batch_configure", "routers/load_balancing/load_balancing.py"),
    ("local_route_batch_configure", "routers/local_route/local_route.py"),
    ("configure_group_batch", "routers/firewall/groups.py"),
]

FIREWALL_FAMILY_VALUE_ERROR = [
    ("batch_configure", "routers/firewall/family.py"),
    ("reorder_rules", "routers/firewall/family.py"),
]

FIREWALL_BRIDGE_VALUE_ERROR = [
    ("configure_bridge_batch", "routers/firewall/bridge.py"),
    ("reorder_bridge_rules", "routers/firewall/bridge.py"),
]

FIREWALL_FLOWTABLES_VALUE_ERROR = [
    ("batch_configure_flowtable", "routers/firewall/flowtables.py"),
]

BABEL_VALUE_ERROR = [
    ("babel_batch_configure", "routers/babel/babel.py"),
]

BGP_VALUE_ERROR = [
    ("bgp_batch_configure", "routers/bgp/bgp.py"),
]

SURICATA_VALUE_ERROR = [
    ("suricata_batch_configure", "routers/suricata/suricata.py"),
]

HTTPS_VALUE_ERROR = [
    ("https_batch_configure", "routers/https/https.py"),
]

OSPF_VALUE_ERROR = [
    ("ospf_batch_configure", "routers/ospf/ospf.py"),
]

OSPFV3_VALUE_ERROR = [
    ("ospfv3_batch_configure", "routers/ospfv3/ospfv3.py"),
]

SNMP_VALUE_ERROR = [
    ("snmp_batch_configure", "routers/snmp/snmp.py"),
]

L2TP_VALUE_ERROR = [
    ("l2tp_batch_configure", "routers/l2tp/l2tp.py"),
]

NAT_VALUE_ERROR = [
    ("batch_configure_nat", "routers/nat/nat.py"),
    ("reorder_nat_rules", "routers/nat/nat.py"),
    ("reorder_nat64_rules", "routers/nat64/nat64.py"),
]

NAT66_VALUE_ERROR = [
    ("batch_configure", "routers/nat66/nat66.py"),
    ("reorder_nat66_rules", "routers/nat66/nat66.py"),
]

IPOE_SERVER_VALUE_ERROR = [
    ("ipoe_batch_configure", "routers/ipoe_server/ipoe_server.py"),
]

STATIC_ROUTES_VALUE_ERROR = [
    ("static_routes_batch_configure", "routers/static_routes/static_routes.py"),
]

VRF_VALUE_ERROR = [
    ("vrf_batch_configure", "routers/vrf/vrf.py"),
]

RIP_VALUE_ERROR = [
    ("rip_batch_configure", "routers/rip/rip.py"),
]

RIPNG_VALUE_ERROR = [
    ("ripng_batch_configure", "routers/ripng/ripng.py"),
]

PIM_VALUE_ERROR = [
    ("pim_batch_configure", "routers/pim/pim.py"),
]

PIM6_VALUE_ERROR = [
    ("pim6_batch_configure", "routers/pim6/pim6.py"),
]

POLICY_LIST_VALUE_ERROR = [
    ("batch_configure", "routers/policy_list/policy_list.py"),
    ("reorder_rules", "routers/policy_list/policy_list.py"),
]

PREFIX_LIST_VALUE_ERROR = [
    ("prefix_list_batch_configure", "routers/prefix_list/prefix_list.py"),
    ("reorder_prefix_list_rules", "routers/prefix_list/prefix_list.py"),
]

ACCESS_LIST_VALUE_ERROR = [
    ("access_list_batch_configure", "routers/access_list/access_list.py"),
    ("reorder_access_list_rules", "routers/access_list/access_list.py"),
]

ROUTE_MAP_VALUE_ERROR = [
    ("route_map_batch_configure", "routers/route_map/route_map.py"),
    ("reorder_route_map_rules", "routers/route_map/route_map.py"),
]

TRAFFIC_ENGINEERING_VALUE_ERROR = [
    ("te_batch_configure", "routers/traffic_engineering/traffic_engineering.py"),
]

CONNTRACK_SYNC_VALUE_ERROR = [
    ("conntrack_sync_batch_configure", "routers/conntrack_sync/conntrack_sync.py"),
]

FIREWALL_ZONES_VALUE_ERROR = [
    ("batch_configure", "routers/firewall/zones.py"),
]

CONTAINER_VALUE_ERROR = [
    ("container_batch_configure", "routers/container/container.py"),
]

RPKI_VALUE_ERROR = [
    ("rpki_batch_configure", "routers/rpki/rpki.py"),
]

SERVICE_MONITORING_VALUE_ERROR = [
    ("service_monitoring_batch_configure", "routers/service_monitoring/service_monitoring.py"),
]

NTP_VALUE_ERROR = [
    ("ntp_batch_configure", "routers/ntp/ntp.py"),
]

SALT_MINION_VALUE_ERROR = [
    ("salt_minion_batch_configure", "routers/salt_minion/salt_minion.py"),
]

LLDP_VALUE_ERROR = [
    ("lldp_batch_configure", "routers/lldp/lldp.py"),
]

MDNS_VALUE_ERROR = [
    ("mdns_batch_configure", "routers/mdns/mdns.py"),
]

SSH_VALUE_ERROR = [
    ("ssh_batch_configure", "routers/ssh/ssh.py"),
]

OPENFABRIC_VALUE_ERROR = [
    ("openfabric_batch_configure", "routers/openfabric/openfabric.py"),
]

DNS_FORWARDING_VALUE_ERROR = [
    ("dns_forwarding_batch_configure", "routers/dns_forwarding/dns_forwarding.py"),
]

NHRP_VALUE_ERROR = [
    ("nhrp_batch_configure", "routers/nhrp/nhrp.py"),
]

DHCPV6_SERVER_VALUE_ERROR = [
    ("dhcpv6_server_batch_configure", "routers/dhcpv6_server/dhcpv6_server.py"),
]

CONFIG_SYNC_VALUE_ERROR = [
    ("config_sync_batch_configure", "routers/config_sync/config_sync.py"),
]

QOS_VALUE_ERROR = [
    ("qos_batch_configure", "routers/qos/qos.py"),
]

PPPOE_SERVER_VALUE_ERROR = [
    ("pppoe_batch_configure", "routers/pppoe_server/pppoe_server.py"),
]

FAILOVER_VALUE_ERROR = [
    ("failover_batch_configure", "routers/failover/failover.py"),
]

FIREWALL_GLOBAL_OPTIONS_VALUE_ERROR = [
    ("firewall_global_options_batch_configure", "routers/firewall_global_options/firewall_global_options.py"),
]

ROUTE_POLICY_VALUE_ERROR = [
    ("route_batch_configure", "routers/route/route.py"),
]

PKI_VALUE_ERROR = [
    ("pki_batch_configure", "routers/pki/pki.py"),
]

BFD_VALUE_ERROR = [
    ("bfd_batch_configure", "routers/bfd/bfd.py"),
]

IGMP_PROXY_VALUE_ERROR = [
    ("igmp_proxy_batch_configure", "routers/igmp_proxy/igmp_proxy.py"),
]

SEGMENT_ROUTING_VALUE_ERROR = [
    ("segment_routing_batch_configure", "routers/segment_routing/segment_routing.py"),
]

MPLS_VALUE_ERROR = [
    ("mpls_batch_configure", "routers/mpls/mpls.py"),
]

ISIS_VALUE_ERROR = [
    ("isis_batch_configure", "routers/isis/isis.py"),
]

DNS_DYNAMIC_VALUE_ERROR = [
    ("dns_dynamic_batch_configure", "routers/dns_dynamic/dns_dynamic.py"),
]
RELAY_VALUE_ERROR = [
    ("broadcast_relay_batch_configure", "routers/broadcast_relay/broadcast_relay.py"),
    ("dhcp_relay_batch_configure", "routers/dhcp_relay/dhcp_relay.py"),
    ("dhcpv6_relay_batch_configure", "routers/dhcpv6_relay/dhcpv6_relay.py"),
]
CONSOLE_SERVER_VALUE_ERROR = [
    ("console_server_batch_configure", "routers/console_server/console_server.py"),
]
NDP_PROXY_VALUE_ERROR = [
    ("ndp_proxy_batch_configure", "routers/ndp_proxy/ndp_proxy.py"),
]


@pytest.mark.parametrize(
    "name,rel",
    VALUE_ERROR_SCOPED + FIREWALL_FAMILY_VALUE_ERROR + FIREWALL_BRIDGE_VALUE_ERROR + FIREWALL_FLOWTABLES_VALUE_ERROR + BABEL_VALUE_ERROR + BGP_VALUE_ERROR + SURICATA_VALUE_ERROR + HTTPS_VALUE_ERROR + OSPF_VALUE_ERROR + IPOE_SERVER_VALUE_ERROR + L2TP_VALUE_ERROR + NAT_VALUE_ERROR + NAT66_VALUE_ERROR + STATIC_ROUTES_VALUE_ERROR + VRF_VALUE_ERROR + RIP_VALUE_ERROR + CONNTRACK_SYNC_VALUE_ERROR + FIREWALL_ZONES_VALUE_ERROR + CONTAINER_VALUE_ERROR + RPKI_VALUE_ERROR + SERVICE_MONITORING_VALUE_ERROR + NTP_VALUE_ERROR + PPPOE_SERVER_VALUE_ERROR + FAILOVER_VALUE_ERROR + FIREWALL_GLOBAL_OPTIONS_VALUE_ERROR + ROUTE_POLICY_VALUE_ERROR + PKI_VALUE_ERROR + OSPFV3_VALUE_ERROR + RIPNG_VALUE_ERROR + PIM_VALUE_ERROR + PIM6_VALUE_ERROR + PREFIX_LIST_VALUE_ERROR + ACCESS_LIST_VALUE_ERROR + ROUTE_MAP_VALUE_ERROR + TRAFFIC_ENGINEERING_VALUE_ERROR + SNMP_VALUE_ERROR + QOS_VALUE_ERROR + SALT_MINION_VALUE_ERROR + LLDP_VALUE_ERROR + MDNS_VALUE_ERROR + SSH_VALUE_ERROR + OPENFABRIC_VALUE_ERROR + DNS_FORWARDING_VALUE_ERROR + NHRP_VALUE_ERROR + DHCPV6_SERVER_VALUE_ERROR + CONFIG_SYNC_VALUE_ERROR + POLICY_LIST_VALUE_ERROR + BFD_VALUE_ERROR + IGMP_PROXY_VALUE_ERROR + SEGMENT_ROUTING_VALUE_ERROR + MPLS_VALUE_ERROR + ISIS_VALUE_ERROR + DNS_DYNAMIC_VALUE_ERROR + RELAY_VALUE_ERROR + CONSOLE_SERVER_VALUE_ERROR + NDP_PROXY_VALUE_ERROR,
    ids=[f"{row[1]}:{row[0]}" for row in VALUE_ERROR_SCOPED + FIREWALL_FAMILY_VALUE_ERROR + FIREWALL_BRIDGE_VALUE_ERROR + FIREWALL_FLOWTABLES_VALUE_ERROR + BABEL_VALUE_ERROR + BGP_VALUE_ERROR + SURICATA_VALUE_ERROR + HTTPS_VALUE_ERROR + OSPF_VALUE_ERROR + IPOE_SERVER_VALUE_ERROR + L2TP_VALUE_ERROR + NAT_VALUE_ERROR + NAT66_VALUE_ERROR + STATIC_ROUTES_VALUE_ERROR + VRF_VALUE_ERROR + RIP_VALUE_ERROR + CONNTRACK_SYNC_VALUE_ERROR + FIREWALL_ZONES_VALUE_ERROR + CONTAINER_VALUE_ERROR + RPKI_VALUE_ERROR + SERVICE_MONITORING_VALUE_ERROR + NTP_VALUE_ERROR + PPPOE_SERVER_VALUE_ERROR + FAILOVER_VALUE_ERROR + FIREWALL_GLOBAL_OPTIONS_VALUE_ERROR + ROUTE_POLICY_VALUE_ERROR + PKI_VALUE_ERROR + OSPFV3_VALUE_ERROR + RIPNG_VALUE_ERROR + PIM_VALUE_ERROR + PIM6_VALUE_ERROR + PREFIX_LIST_VALUE_ERROR + ACCESS_LIST_VALUE_ERROR + ROUTE_MAP_VALUE_ERROR + TRAFFIC_ENGINEERING_VALUE_ERROR + SNMP_VALUE_ERROR + QOS_VALUE_ERROR + SALT_MINION_VALUE_ERROR + LLDP_VALUE_ERROR + MDNS_VALUE_ERROR + SSH_VALUE_ERROR + OPENFABRIC_VALUE_ERROR + DNS_FORWARDING_VALUE_ERROR + NHRP_VALUE_ERROR + DHCPV6_SERVER_VALUE_ERROR + CONFIG_SYNC_VALUE_ERROR + POLICY_LIST_VALUE_ERROR + BFD_VALUE_ERROR + IGMP_PROXY_VALUE_ERROR + SEGMENT_ROUTING_VALUE_ERROR + MPLS_VALUE_ERROR + ISIS_VALUE_ERROR + DNS_DYNAMIC_VALUE_ERROR + RELAY_VALUE_ERROR + CONSOLE_SERVER_VALUE_ERROR + NDP_PROXY_VALUE_ERROR],
)
def test_value_error_does_not_wrap_execute_batch(name, rel):
    """A missing leaf is HTTP 400. An empty batch ValueError stays a 500."""
    handler = _handler(BACKEND / rel, name)
    value_error_tries = []
    for node in ast.walk(handler):
        if not isinstance(node, ast.Try):
            continue
        for exc in node.handlers:
            if isinstance(exc, ast.ExceptHandler) and "ValueError" in _handler_names(exc):
                value_error_tries.append(node)

    assert value_error_tries, f"{name} must catch ValueError"
    for try_node in value_error_tries:
        for call in ast.walk(try_node):
            if not isinstance(call, ast.Call):
                continue
            func = call.func
            called = getattr(func, "attr", None) or getattr(func, "id", None)
            assert called != "execute_batch", "ValueError handler must not wrap execute_batch"

    offloaded = _offloaded(handler, "execute_batch")
    assert len(offloaded) == 1
    covered = set()
    for try_node in value_error_tries:
        covered.update(range(try_node.lineno, (try_node.end_lineno or try_node.lineno) + 1))
    for node in offloaded:
        assert node.lineno not in covered
