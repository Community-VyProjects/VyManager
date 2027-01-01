// DHCP per-entity schemas: shared-network → subnet → range/static-mapping,
// plus client-classes. DHCP server is VyOS 1.5+ (capability dhcp_server).

import type { VrfDhcpRangeKey } from "@/lib/api/vrf";
import { clientClassCheck, clientClassDeleteCheck, staticMappingCheck } from "@/lib/api/vrf-dhcp-checks";
import { EntityGroupSpec, FieldKind, FieldSpec } from "./types";

/** Number options and the served bounds of each. */
const NUM_OPTS = new Map<string, VrfDhcpRangeKey>([
  ["bootfile-size", "bootfile_size"],
  ["client-prefix-length", "client_prefix_length"],
  ["interface-mtu", "interface_mtu"],
  ["ipv6-only-preferred", "ipv6_only_preferred"],
]);
const MULTI_OPTS = new Set(["name-server", "ntp-server", "domain-search", "smtp-server", "pop-server", "time-server", "wins-server"]);
const VALUE_OPTIONS = [
  "default-router", "domain-name", "name-server", "domain-search", "ntp-server",
  "pop-server", "smtp-server", "time-server", "wins-server", "server-identifier",
  "bootfile-name", "bootfile-server", "bootfile-size", "tftp-server-name",
  "time-zone", "time-offset", "client-prefix-length", "captive-portal",
  "capwap-controller", "interface-mtu", "ipv6-only-preferred", "wpad-url",
];

function optionKind(opt: string): FieldKind<VrfDhcpRangeKey> {
  const rangeKey = NUM_OPTS.get(opt);
  if (rangeKey) return { type: "number", rangeKey };
  if (opt === "time-offset") return { type: "signed" };
  if (opt === "time-zone") return { type: "select", valuesKey: "time_zone" };
  return { type: MULTI_OPTS.has(opt) ? "list" : "text" };
}

// Generic option fields for a DHCP scope: all share the scope's generic option
// op, differentiated by `args` (the option name).
function optionFields(genericOp: string): FieldSpec<VrfDhcpRangeKey>[] {
  return VALUE_OPTIONS.map((opt) => ({
    op: genericOp,
    args: [opt],
    label: opt,
    ...optionKind(opt),
    path: ["option", opt],
  }));
}

const RANGE_GROUP: EntityGroupSpec<VrfDhcpRangeKey> = {
  label: "Range",
  rawKey: "range",
  createOp: "vrf_dhcp_subnet_range",
  idPlaceholder: "Range name",
  schema: [
    {
      title: "Range",
      fields: [
        { op: "vrf_dhcp_subnet_range_start", label: "Start", type: "text", path: ["start"], required: true },
        { op: "vrf_dhcp_subnet_range_stop", label: "Stop", type: "text", path: ["stop"], required: true },
        { op: "vrf_dhcp_subnet_range_client_class", label: "Client class", type: "text", path: ["client-class"], clientClass: true },
      ],
    },
    { title: "Options", fields: optionFields("vrf_dhcp_subnet_range_option") },
  ],
};

const STATIC_MAPPING_GROUP: EntityGroupSpec<VrfDhcpRangeKey> = {
  label: "Static Mapping",
  rawKey: "static-mapping",
  createOp: "vrf_dhcp_static_mapping",
  idPlaceholder: "host-name",
  schema: [
    {
      title: "Mapping",
      check: staticMappingCheck,
      fields: [
        { op: "vrf_dhcp_static_mapping_ip_address", label: "IP address", type: "text", path: ["ip-address"] },
        { op: "vrf_dhcp_static_mapping_mac_address", label: "MAC address", type: "text", path: ["mac"] },
        { op: "vrf_dhcp_static_mapping_duid", label: "DUID", type: "text", path: ["duid"] },
        { op: "vrf_dhcp_static_mapping_description", label: "Description", type: "text", path: ["description"] },
        { op: "vrf_dhcp_static_mapping_disable", label: "Disable", type: "toggle", path: ["disable"] },
        { op: "vrf_dhcp_static_mapping_option_ip_forwarding", label: "IP forwarding", type: "toggle", path: ["option", "ip-forwarding"] },
      ],
    },
    { title: "Options", fields: optionFields("vrf_dhcp_static_mapping_option") },
  ],
};

const SUBNET_GROUP: EntityGroupSpec<VrfDhcpRangeKey> = {
  label: "Subnet",
  rawKey: "subnet",
  createOp: "vrf_dhcp_subnet",
  idPlaceholder: "10.0.0.0/24",
  schema: [
    {
      title: "Subnet",
      fields: [
        { op: "vrf_dhcp_subnet_description", label: "Description", type: "text", path: ["description"] },
        { op: "vrf_dhcp_subnet_disable", label: "Disable", type: "toggle", path: ["disable"] },
        { op: "vrf_dhcp_subnet_id", label: "Subnet ID", type: "number", rangeKey: "subnet_id", path: ["subnet-id"], required: true },
        { op: "vrf_dhcp_subnet_client_class", label: "Client class", type: "text", path: ["client-class"], clientClass: true },
        { op: "vrf_dhcp_subnet_ignore_client_id", label: "Ignore client ID", type: "toggle", path: ["ignore-client-id"] },
        { op: "vrf_dhcp_subnet_ping_check", label: "Ping check", type: "toggle", path: ["ping-check"] },
        { op: "vrf_dhcp_subnet_option_ip_forwarding", label: "IP forwarding", type: "toggle", path: ["option", "ip-forwarding"] },
      ],
    },
    {
      title: "Lease",
      fields: [
        { op: "vrf_dhcp_subnet_lease_default", label: "Lease", type: "number", rangeKey: "lease", path: ["lease"] },
      ],
    },
    { title: "Options", fields: optionFields("vrf_dhcp_subnet_option") },
  ],
  children: [RANGE_GROUP, STATIC_MAPPING_GROUP],
};

export const DHCP_SHARED_NETWORK_GROUP: EntityGroupSpec<VrfDhcpRangeKey> = {
  label: "Shared Network",
  rawKey: "shared-network-name",
  createOp: "vrf_dhcp_shared_network",
  idPlaceholder: "LAN",
  schema: [
    {
      title: "Network",
      fields: [
        { op: "vrf_dhcp_shared_network_description", label: "Description", type: "text", path: ["description"] },
        { op: "vrf_dhcp_shared_network_authoritative", label: "Authoritative", type: "toggle", path: ["authoritative"] },
        { op: "vrf_dhcp_shared_network_disable", label: "Disable", type: "toggle", path: ["disable"] },
        { op: "vrf_dhcp_shared_network_ping_check", label: "Ping check", type: "toggle", path: ["ping-check"] },
        { op: "vrf_dhcp_shared_network_option_ip_forwarding", label: "IP forwarding", type: "toggle", path: ["option", "ip-forwarding"] },
      ],
    },
    { title: "Options", fields: optionFields("vrf_dhcp_shared_network_option") },
  ],
  children: [SUBNET_GROUP],
};

export const DHCP_CLIENT_CLASS_GROUP: EntityGroupSpec<VrfDhcpRangeKey> = {
  label: "Client Class",
  rawKey: "client-class",
  createOp: "vrf_dhcp_client_class",
  deleteCheck: clientClassDeleteCheck,
  idPlaceholder: "class-name",
  schema: [
    {
      title: "Client Class",
      check: clientClassCheck,
      fields: [
        { op: "vrf_dhcp_client_class_disable", label: "Disable", type: "toggle", path: ["disable"] },
        { op: "vrf_dhcp_client_class_relay_agent_information_circuit_id", label: "Relay circuit-id", type: "text", path: ["relay-agent-information", "circuit-id"] },
        { op: "vrf_dhcp_client_class_relay_agent_information_remote_id", label: "Relay remote-id", type: "text", path: ["relay-agent-information", "remote-id"] },
      ],
    },
  ],
};
