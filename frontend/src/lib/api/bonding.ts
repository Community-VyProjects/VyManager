/**
 * Bonding (link aggregation) interface API service: capabilities, config and
 * the batch write. The interface level has ethernet's shared leaves plus the
 * bond's own, and each VLAN level has the ethernet sub-interface shape; the
 * builder takes the ethernet op names for every shared leaf, so the shared
 * VLAN dialogs drive this service directly. Every save goes through
 * `batchConfigure`, which posts nothing for an empty diff and throws a
 * rejected commit's error.
 */

import { apiClient } from "./client";
import { rejectedCommit } from "./ethernet";
import { wireOperations } from "./ethernet-save-ops";
import { bondingDeleteOps, bondingSaveOps, type BondingForm } from "./bonding-save-ops";
import type {
  EAPoLConfig,
  EthernetOp,
  SubInterfaceConfig,
  SubInterfaceRangeKey,
  SubInterfaceValueLists,
  VIFConfig,
  VIFSConfig,
  VlanBatchService,
  VlanParent,
  VyOSResponse,
} from "./types/ethernet";
import type { NumberRange } from "../validators/number-range";

// ============================================================================
// Config (GET /vyos/bonding/config)
// ============================================================================

export interface BondingArpMonitor {
  interval: string | null;
  targets: string[];
}

export interface BondingEvpn {
  es_df_pref: string | null;
  es_id: string | null;
  es_sys_mac: string | null;
  uplink: boolean;
}

export interface BondingInterface extends SubInterfaceConfig {
  name: string;
  type: string;
  mode: string | null;
  hash_policy: string | null;
  lacp_rate: string | null;
  min_links: string | null;
  mii_mon_interval: string | null;
  primary: string | null;
  system_mac: string | null;
  members: string[];
  arp_monitor: BondingArpMonitor;
  evpn: BondingEvpn;
  /** The passphrase is `"***"` when the device holds one; the value is never returned. */
  eapol: EAPoLConfig;
  vif: VIFConfig[];
  vif_s: VIFSConfig[];
}

export interface BondingConfigResponse {
  interfaces: BondingInterface[];
  total: number;
}

// ============================================================================
// Capabilities (GET /vyos/bonding/capabilities)
// ============================================================================

/** Leaves only some VyOS versions have; every other leaf exists on both. */
export type BondingFeature =
  | "address_ipv6_network"
  | "eapol"
  | "dhcpv6_no_request_dns"
  | "dhcpv6_no_request_domain_name"
  | "ipv6_interface_identifier";

/** Bounds of the bond's own leaves. */
export type BondingRangeKey =
  | "min_links"
  | "mii_mon_interval"
  | "mii_mon_interval_disabled"
  | "arp_monitor_interval"
  | "arp_monitor_targets"
  | "evpn_es_df_pref"
  | "evpn_es_id";

export interface BondingCapabilities {
  version: string;
  features: Record<BondingFeature, { supported: boolean; description: string }>;
  values: SubInterfaceValueLists & { mode: string[]; hash_policy: string[]; lacp_rate: string[] };
  ranges: Record<SubInterfaceRangeKey | BondingRangeKey, NumberRange>;
  /** The value the device uses while the leaf is unset. */
  defaults: { mtu: string; mode: string; hash_policy: string; lacp_rate: string };
}

// ============================================================================
// API Service
// ============================================================================

const NO_CHANGES: VyOSResponse = { success: true };

class BondingService implements VlanBatchService {
  async getCapabilities(): Promise<BondingCapabilities> {
    return apiClient.get<BondingCapabilities>("/vyos/bonding/capabilities");
  }

  /** Every bonding interface; `refresh` re-reads the device instead of the cached config. */
  async getConfig(refresh = false): Promise<BondingConfigResponse> {
    return apiClient.get<BondingConfigResponse>("/vyos/bonding/config", {
      refresh: refresh.toString(),
    });
  }

  /**
   * Commit one batch on `interfaceName` (the bond itself or the parent of a
   * VLAN); each op's arguments are joined with `:` as the router splits them.
   * An empty list posts nothing. A rejected commit (HTTP 200 with
   * `success: false`) throws its error as an ApiError.
   */
  async batchConfigure(interfaceName: string, operations: EthernetOp[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/bonding/batch", {
      interface: interfaceName,
      operations: wireOperations(operations, ":"),
    });
    if (!result.success) throw rejectedCommit(result);
    return result;
  }

  /** Create (`original` null) or edit an interface: only the changed leaves are sent. */
  async saveInterface(
    original: BondingInterface | null,
    form: BondingForm,
    caps: BondingCapabilities | null,
  ): Promise<VyOSResponse> {
    const name = original ? original.name : form.name.trim();
    return this.batchConfigure(name, bondingSaveOps(original, form, caps));
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, bondingDeleteOps());
  }
}

export const bondingService = new BondingService();

/** A bond as the parent of its VLANs in the shared VLAN dialogs. */
export function bondAsVlanParent(bond: BondingInterface): VlanParent {
  return {
    name: bond.name,
    description: bond.description,
    mtu: bond.mtu,
    vif: bond.vif,
    vif_s: bond.vif_s,
  };
}
