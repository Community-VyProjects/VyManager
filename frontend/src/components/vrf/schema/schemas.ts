// Declarative field schemas for VRF protocol/service global settings.
// Each `op` must have matching backend `set_<op>` / `delete_<op>` batch methods.

import type { VrfDhcpRangeKey, VrfDhcpv6RangeKey } from "@/lib/api/vrf";
import type { SchemaFieldKind } from "@/lib/api/vrf-schema-save-ops";
import { FieldSpec, SectionSpec } from "./types";

const DDNS_TOGGLES = ["send-updates", "conflict-resolution", "update-on-renew", "override-client-update", "override-no-update"];

function ddnsKind(leaf: string): SchemaFieldKind<VrfDhcpRangeKey> & Pick<FieldSpec<VrfDhcpRangeKey>, "valuesKey"> {
  if (leaf === "ttl-percent") return { type: "number", rangeKey: "ddns_ttl_percent" };
  if (leaf === "replace-client-name") return { type: "select", valuesKey: "ddns_replace_client_name" };
  return DDNS_TOGGLES.includes(leaf) ? { type: "select", valuesKey: "ddns_toggle" } : { type: "text" };
}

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
      { op: "vrf_dhcp_ha_ca_certificate", label: "CA certificate", type: "text", path: ["high-availability", "ca-certificate"], pki: "cas" },
      { op: "vrf_dhcp_ha_certificate", label: "Certificate", type: "text", path: ["high-availability", "certificate"], pki: "storedCertificates" },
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
        ...ddnsKind(f),
        path: ["dynamic-dns-update", f],
      })),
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
