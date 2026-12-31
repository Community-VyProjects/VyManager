// Declarative field schemas for VRF protocol/service global settings.
// Each `op` must have matching backend `set_<op>` / `delete_<op>` batch methods.

import type { VrfDhcpRangeKey, VrfDhcpv6RangeKey } from "@/lib/api/vrf";
import { highAvailabilityCheck } from "@/lib/api/vrf-dhcp-checks";
import { SectionSpec } from "./types";

export const DHCP_SCHEMA: SectionSpec<VrfDhcpRangeKey>[] = [
  {
    title: "Server",
    fields: [
      { op: "vrf_dhcp_disable", label: "Disable", type: "toggle", path: ["disable"] },
      { op: "vrf_dhcp_hostfile_update", label: "Hostfile update", type: "toggle", path: ["hostfile-update"] },
    ],
  },
  {
    title: "High availability",
    check: highAvailabilityCheck,
    fields: [
      { op: "vrf_dhcp_ha_mode", label: "Mode", type: "select", valuesKey: "ha_mode", path: ["high-availability", "mode"] },
      { op: "vrf_dhcp_ha_status", label: "Status", type: "select", valuesKey: "ha_status", path: ["high-availability", "status"] },
      { op: "vrf_dhcp_ha_name", label: "Name", type: "text", path: ["high-availability", "name"] },
      { op: "vrf_dhcp_ha_remote", label: "Remote", type: "text", path: ["high-availability", "remote"] },
      { op: "vrf_dhcp_ha_source_address", label: "Source address", type: "text", path: ["high-availability", "source-address"] },
      { op: "vrf_dhcp_ha_ca_certificate", label: "CA certificate", type: "text", path: ["high-availability", "ca-certificate"], pki: "cas" },
      { op: "vrf_dhcp_ha_certificate", label: "Certificate", type: "text", path: ["high-availability", "certificate"], pki: "storedCertificates" },
    ],
  },
];

export const DHCPV6_SCHEMA: SectionSpec<VrfDhcpv6RangeKey>[] = [
  {
    title: "Server",
    fields: [
      { op: "vrf_dhcpv6_disable", label: "Disable", type: "toggle", path: ["disable"] },
      { op: "vrf_dhcpv6_disable_route_autoinstall", label: "Disable route auto-install", type: "toggle", path: ["disable-route-autoinstall"] },
      { op: "vrf_dhcpv6_preference", label: "Preference", type: "number", rangeKey: "preference", path: ["preference"] },
    ],
  },
];
