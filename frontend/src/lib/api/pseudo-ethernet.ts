/**
 * Pseudo-ethernet (MACVLAN) interface API service: capabilities, config and
 * the batch write. Each level has the ethernet sub-interface shape, and the
 * builder takes the ethernet op names for every shared leaf, so the shared
 * VLAN dialogs drive this service directly. Every save goes through
 * `batchConfigure`, which posts nothing for an empty diff and throws a
 * rejected commit's error.
 */

import { apiClient } from "./client";
import { rejectedCommit } from "./ethernet";
import { wireOperations } from "./ethernet-save-ops";
import {
  pseudoEthernetDeleteOps,
  pseudoEthernetSaveOps,
  type PseudoEthernetForm,
} from "./pseudo-ethernet-save-ops";
import type {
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
// Config (GET /vyos/pseudo-ethernet/config)
// ============================================================================

export interface PseudoEthernetInterface extends SubInterfaceConfig {
  name: string;
  type: string;
  source_interface: string | null;
  mode: string | null;
  anycast_gateway: boolean;
  vif: VIFConfig[];
  vif_s: VIFSConfig[];
}

export interface PseudoEthernetConfigResponse {
  interfaces: PseudoEthernetInterface[];
  total: number;
}

// ============================================================================
// Capabilities (GET /vyos/pseudo-ethernet/capabilities)
// ============================================================================

/** Leaves only some VyOS versions have; every other leaf exists on both. */
export type PseudoEthernetFeature =
  | "anycast_gateway"
  | "dhcpv6_no_request_dns"
  | "dhcpv6_no_request_domain_name"
  | "ipv6_interface_identifier";

export interface PseudoEthernetCapabilities {
  version: string;
  features: Record<PseudoEthernetFeature, { supported: boolean; description: string }>;
  values: SubInterfaceValueLists & { mode: string[] };
  ranges: Record<SubInterfaceRangeKey, NumberRange>;
  /** The value the device uses while the leaf is unset. */
  defaults: { mode: string; vif_s_protocol: string };
}

// ============================================================================
// API Service
// ============================================================================

const NO_CHANGES: VyOSResponse = { success: true };

class PseudoEthernetService implements VlanBatchService {
  async getCapabilities(): Promise<PseudoEthernetCapabilities> {
    return apiClient.get<PseudoEthernetCapabilities>("/vyos/pseudo-ethernet/capabilities");
  }

  /** Every pseudo-ethernet interface; `refresh` re-reads the device instead of the cached config. */
  async getConfig(refresh = false): Promise<PseudoEthernetConfigResponse> {
    return apiClient.get<PseudoEthernetConfigResponse>("/vyos/pseudo-ethernet/config", {
      refresh: refresh.toString(),
    });
  }

  /**
   * Commit one batch on `interfaceName`; each op's arguments are joined with
   * `:` as the router splits them. An empty list posts nothing. A rejected
   * commit (HTTP 200 with `success: false`) throws its error as an ApiError.
   */
  async batchConfigure(interfaceName: string, operations: EthernetOp[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/pseudo-ethernet/batch", {
      interface: interfaceName,
      operations: wireOperations(operations, ":"),
    });
    if (!result.success) throw rejectedCommit(result);
    return result;
  }

  /** Create (`original` null) or edit an interface: only the changed leaves are sent. */
  async saveInterface(
    original: PseudoEthernetInterface | null,
    form: PseudoEthernetForm,
    caps: PseudoEthernetCapabilities | null,
  ): Promise<VyOSResponse> {
    const name = original ? original.name : form.name.trim();
    return this.batchConfigure(name, pseudoEthernetSaveOps(original, form, caps));
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, pseudoEthernetDeleteOps());
  }
}

export const pseudoEthernetService = new PseudoEthernetService();

/** A pseudo-ethernet interface as the parent of its VLANs in the shared VLAN dialogs. */
export function pseudoEthernetAsVlanParent(iface: PseudoEthernetInterface): VlanParent {
  return {
    name: iface.name,
    description: iface.description,
    mtu: iface.mtu,
    vif: iface.vif,
    vif_s: iface.vif_s,
  };
}
