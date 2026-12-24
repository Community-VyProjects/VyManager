/**
 * TypeScript types for Firewall Groups API
 */

import type { NumberRange } from "@/lib/validators/number-range";

export type GroupType =
  | "address-group"
  | "ipv6-address-group"
  | "network-group"
  | "ipv6-network-group"
  | "port-group"
  | "interface-group"
  | "mac-group"
  | "domain-group"
  | "remote-group"
  | "dynamic-address-group"
  | "dynamic-ipv6-address-group";

export interface FirewallGroup {
  name: string;
  type: GroupType;
  description?: string | null;
  /** A remote group's one URL (credentials masked) is its only member; a dynamic group has none. */
  members: string[];
  included_groups: string[];
  /** Update interval, only ever set on a remote group. */
  interval: string | null;
}

export interface GroupsConfigResponse {
  address_groups: FirewallGroup[];
  ipv6_address_groups: FirewallGroup[];
  network_groups: FirewallGroup[];
  ipv6_network_groups: FirewallGroup[];
  port_groups: FirewallGroup[];
  interface_groups: FirewallGroup[];
  mac_groups: FirewallGroup[];
  domain_groups: FirewallGroup[];
  remote_groups: FirewallGroup[];
  dynamic_address_groups: FirewallGroup[];
  dynamic_ipv6_address_groups: FirewallGroup[];
  total: number;
  by_type: Record<string, number>;
}

export interface GroupTypeInfo {
  supported: boolean;
  description: string;
  /** Null for a dynamic group. */
  member_type: string | null;
  /** Whether a group of this type can include others of its type. */
  include: boolean;
  /** The names this type commits with (a pattern for the whole name). */
  name_pattern: string;
}

export interface FirewallGroupsCapabilities {
  version: string;
  group_types: {
    address_group: GroupTypeInfo;
    ipv6_address_group: GroupTypeInfo;
    network_group: GroupTypeInfo;
    ipv6_network_group: GroupTypeInfo;
    port_group: GroupTypeInfo;
    interface_group: GroupTypeInfo;
    mac_group: GroupTypeInfo;
    domain_group: GroupTypeInfo;
    remote_group: GroupTypeInfo;
    dynamic_address_group: GroupTypeInfo;
    dynamic_ipv6_address_group: GroupTypeInfo;
  };
  features: {
    /** An interface group member may be a pattern such as `eth*`. */
    interface_patterns: boolean;
  };
  ranges: {
    /** Seconds; absent where the device has no remote groups. */
    remote_group_interval?: NumberRange;
  };
  operations: Record<string, string[]>;
  statistics: {
    total_group_types: number;
    total_operations: number;
  };
  instance_name?: string;
  instance_id?: string;
}

export interface GroupBatchOperation {
  op: string;
  value?: string;
}

/** One commit on one group. */
export interface GroupBatchRequest {
  group_name: string;
  operations: GroupBatchOperation[];
}
