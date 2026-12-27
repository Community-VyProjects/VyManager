/**
 * Lease filtering for the DHCP server page's leases tab.
 *
 * A lease's `pool` is the shared-network name on both VyOS versions (1.4 ISC
 * reads `shared-networkname`; 1.5 lists leases per Kea shared network). It is
 * never a subnet CIDR, so the subnet a lease belongs to is derived from its IP.
 */

import type { DHCPLease } from "@/lib/api/dhcp-server";
import { isIPInSubnet } from "./dhcp-server-form";

/** The part of a shared network the lease filters read. */
export interface LeaseNetwork {
  name: string;
  subnets: ReadonlyArray<{ subnet: string }>;
}

type LeaseRef = Pick<DHCPLease, "ip_address" | "pool">;

/**
 * Known lease states: 1.4 (ISC) active, free, expired, released, abandoned,
 * reset, backup; 1.5 (Kea) adds rejected. Any other value is shown raw.
 */
const LEASE_STATE_LABEL_KEYS = {
  active: "page.active",
  free: "page.leaseStates.free",
  expired: "page.expired",
  released: "page.leaseStates.released",
  abandoned: "page.leaseStates.abandoned",
  reset: "page.leaseStates.reset",
  backup: "page.leaseStates.backup",
  rejected: "page.leaseStates.rejected",
} as const;

export type LeaseStateLabelKey = (typeof LEASE_STATE_LABEL_KEYS)[keyof typeof LEASE_STATE_LABEL_KEYS];

export const KNOWN_LEASE_STATES = Object.keys(LEASE_STATE_LABEL_KEYS) as ReadonlyArray<
  keyof typeof LEASE_STATE_LABEL_KEYS
>;

/** Message key (dhcpServer namespace) for a lease state, or null for an unknown state. */
export function leaseStateLabelKey(state: string): LeaseStateLabelKey | null {
  return Object.hasOwn(LEASE_STATE_LABEL_KEYS, state)
    ? LEASE_STATE_LABEL_KEYS[state as keyof typeof LEASE_STATE_LABEL_KEYS]
    : null;
}

/** Every known state, then each other state present in the leases (once, in first-seen order). */
export function leaseStateFilterOptions(leases: ReadonlyArray<Pick<DHCPLease, "state">>): string[] {
  const options: string[] = [...KNOWN_LEASE_STATES];
  for (const lease of leases) {
    if (lease.state && !options.includes(lease.state)) options.push(lease.state);
  }
  return options;
}

/** The network's subnet that holds the lease's IP, or null when none does. */
export function leaseSubnet(lease: Pick<DHCPLease, "ip_address">, network: LeaseNetwork | null | undefined): string | null {
  if (!network) return null;
  return network.subnets.find((s) => isIPInSubnet(lease.ip_address, s.subnet))?.subnet ?? null;
}

/** Leases of a network: pool is the network name, or the IP falls in one of its subnets. */
export function networkLeases<T extends LeaseRef>(leases: ReadonlyArray<T>, network: LeaseNetwork | null | undefined): T[] {
  if (!network) return [];
  return leases.filter((lease) => lease.pool === network.name || leaseSubnet(lease, network) !== null);
}

/** Subnet filter of the leases tab; "all" keeps every lease. */
export function leaseMatchesSubnetFilter(lease: Pick<DHCPLease, "ip_address">, subnetFilter: string): boolean {
  return subnetFilter === "all" || isIPInSubnet(lease.ip_address, subnetFilter);
}

/**
 * A tab filter's value while it is still offered, else "all". A filter keeps
 * its state across a network switch or a refresh, so a subnet or state that is
 * gone would otherwise empty the table under a blank Select.
 */
export function effectiveFilter(value: string, options: ReadonlyArray<string>): string {
  return value !== "all" && options.includes(value) ? value : "all";
}
