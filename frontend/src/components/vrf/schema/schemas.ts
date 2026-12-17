// Declarative field schemas for VRF protocol/service global settings.
// Each `op` must have matching backend `set_<op>` / `delete_<op>` batch methods.

import { SectionSpec } from "./types";

export const OSPFV3_SCHEMA: SectionSpec[] = [
  {
    title: "Parameters",
    fields: [
      { op: "vrf_ospfv3_router_id", label: "Router ID", type: "text", path: ["parameters", "router-id"] },
      { op: "vrf_ospfv3_auto_cost_reference_bandwidth", label: "Auto-cost ref bandwidth", type: "number", path: ["auto-cost", "reference-bandwidth"] },
      { op: "vrf_ospfv3_log_adjacency_changes", label: "Log adjacency changes", type: "toggle", path: ["log-adjacency-changes"] },
    ],
  },
  {
    title: "Graceful restart",
    fields: [
      { op: "vrf_ospfv3_graceful_restart", label: "Graceful restart", type: "toggle", path: ["graceful-restart"] },
      { op: "vrf_ospfv3_graceful_restart_grace_period", label: "Grace period", type: "number", path: ["graceful-restart", "grace-period"] },
      { op: "vrf_ospfv3_graceful_restart_helper_enable", label: "Helper enable", type: "toggle", path: ["graceful-restart", "helper", "enable"] },
      { op: "vrf_ospfv3_graceful_restart_helper_planned_only", label: "Helper planned-only", type: "toggle", path: ["graceful-restart", "helper", "planned-only"] },
      { op: "vrf_ospfv3_graceful_restart_helper_lsa_check_disable", label: "Helper lsa-check-disable", type: "toggle", path: ["graceful-restart", "helper", "lsa-check-disable"] },
      { op: "vrf_ospfv3_graceful_restart_helper_supported_grace_time", label: "Helper supported grace time", type: "number", path: ["graceful-restart", "helper", "supported-grace-time"] },
    ],
  },
];

export const DHCP_SCHEMA: SectionSpec[] = [
  {
    title: "Server",
    fields: [
      { op: "vrf_dhcp_disable", label: "Disable", type: "toggle", path: ["disable"] },
      { op: "vrf_dhcp_hostfile_update", label: "Hostfile update", type: "toggle", path: ["hostfile-update"] },
    ],
  },
  {
    title: "High availability",
    fields: [
      { op: "vrf_dhcp_ha_mode", label: "Mode", type: "select", path: ["high-availability", "mode"], options: [
        { value: "active-active", label: "Active-active" }, { value: "active-passive", label: "Active-passive" },
      ] },
      { op: "vrf_dhcp_ha_status", label: "Status", type: "select", path: ["high-availability", "status"], options: [
        { value: "primary", label: "Primary" }, { value: "secondary", label: "Secondary" },
      ] },
      { op: "vrf_dhcp_ha_name", label: "Name", type: "text", path: ["high-availability", "name"] },
      { op: "vrf_dhcp_ha_remote", label: "Remote", type: "text", path: ["high-availability", "remote"] },
      { op: "vrf_dhcp_ha_source_address", label: "Source address", type: "text", path: ["high-availability", "source-address"] },
      { op: "vrf_dhcp_ha_ca_certificate", label: "CA certificate", type: "text", path: ["high-availability", "ca-certificate"] },
      { op: "vrf_dhcp_ha_certificate", label: "Certificate", type: "text", path: ["high-availability", "certificate"] },
    ],
  },
  {
    title: "Dynamic DNS update",
    fields: [
      ...[
        "send-updates", "conflict-resolution", "ttl-percent", "update-on-renew",
        "generated-prefix", "qualifying-suffix", "replace-client-name",
        "override-client-update", "override-no-update",
        "hostname-char-set", "hostname-char-replacement",
      ].map((f) => ({
        op: "vrf_dhcp_ddns_field",
        args: [f],
        label: f,
        type: "text" as const,
        path: ["dynamic-dns-update", f],
      })),
    ],
  },
];

export const DHCPV6_SCHEMA: SectionSpec[] = [
  {
    title: "Server",
    fields: [
      { op: "vrf_dhcpv6_disable", label: "Disable", type: "toggle", path: ["disable"] },
      { op: "vrf_dhcpv6_disable_route_autoinstall", label: "Disable route auto-install", type: "toggle", path: ["disable-route-autoinstall"] },
      { op: "vrf_dhcpv6_preference", label: "Preference", type: "number", path: ["preference"] },
    ],
  },
];
