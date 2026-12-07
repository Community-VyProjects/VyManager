import { apiClient } from "./client";
import type { ApiError } from "../types/api";
import {
  nhrpDeleteDynamicMapOps,
  nhrpDeleteMapOps,
  nhrpDeleteNhsOps,
  nhrpDeleteShortcutTargetOps,
  nhrpDeleteTunnelOps,
  nhrpDynamicMapOps,
  nhrpMapOps,
  nhrpNhsOps,
  nhrpRemoveOps,
  nhrpShortcutTargetOps,
  nhrpTunnelOps,
  type NhrpDynamicMapDraft,
  type NhrpMapDraft,
  type NhrpNhsDraft,
  type NhrpShortcutTargetDraft,
  type NhrpTunnelDraft,
} from "./nhrp-save-ops";

// ============================================================================
// Response / Config Types
// ============================================================================

export interface NhrpMapEntry {
  tunnel_ip: string;
  nbma_address: string | null;
  cisco: boolean;
  register: boolean;
}

export interface NhrpDynamicMap {
  network: string;
  nbma_domain_name: string | null;
}

export interface NhrpNhsEntry {
  tunnel_ip: string;
  nbma_addresses: string[];
}

export interface NhrpShortcutTarget {
  target: string;
  holding_time: string | null;
}

export interface NhrpTunnel {
  name: string;
  /** `***` when a pass phrase is stored, else null. */
  authentication: string | null;
  holding_time: string | null;
  maps: NhrpMapEntry[];
  dynamic_maps: NhrpDynamicMap[];
  nhs_entries: NhrpNhsEntry[];
  multicast: string[];
  mtu: string | null;
  network_id: string | null;
  redirect: boolean;
  registration_no_unique: boolean;
  shortcut: boolean;
  non_caching: boolean;
  shortcut_destination: boolean;
  shortcut_targets: NhrpShortcutTarget[];
}

export interface NhrpConfig {
  /** `protocols nhrp` exists (key membership, a bare node counts). */
  configured: boolean;
  tunnels: NhrpTunnel[];
}

interface Feature {
  supported: boolean;
  description: string;
}

export type NhrpFeatureKey =
  | "nhrp"
  | "authentication"
  | "holding_time"
  | "map"
  | "map_cisco"
  | "map_register"
  | "dynamic_map"
  | "nhs"
  | "mtu"
  | "network_id"
  | "registration_no_unique"
  | "multicast"
  | "redirect"
  | "shortcut"
  | "non_caching"
  | "shortcut_destination"
  | "shortcut_target";

export type NhrpRangeKey = "holding_time" | "mtu" | "network_id";

export interface NhrpRange {
  min: number;
  max: number;
}

export interface NhrpCapabilities {
  version: string;
  features: Record<NhrpFeatureKey, Feature>;
  values: {
    /** Keywords `multicast` takes. */
    multicast: string[];
    /** Keywords the map NBMA leaf takes beside an address. */
    map_nbma: string[];
    /** Keywords `nhs tunnel-ip` takes beside an address. */
    nhs_tunnel_ip: string[];
  };
  /** `multicast` holds several values. */
  multicast_multi: boolean;
  /** `multicast` also takes an address. */
  multicast_address: boolean;
  /** A map commits only with its NBMA leaf. */
  map_nbma_required: boolean;
  /** The map tunnel IP may carry a prefix length. */
  map_prefix_length: boolean;
  /** The lab validates the map NBMA address; otherwise it is free text. */
  typed_addresses: boolean;
  /** Integer ranges the lab enforces; a field without one is unchecked text. */
  ranges: Partial<Record<NhrpRangeKey, NhrpRange>>;
  instance_name?: string;
  instance_id?: string;
}

export interface NhrpBatchOperation {
  op: string;
  value?: string;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

const NO_CHANGES: VyOSResponse = { success: true };

// ============================================================================
// Service
// ============================================================================

class NhrpService {
  async getCapabilities(): Promise<NhrpCapabilities> {
    return apiClient.get<NhrpCapabilities>("/vyos/nhrp/capabilities");
  }

  async getConfig(refresh = false): Promise<NhrpConfig> {
    return apiClient.get<NhrpConfig>("/vyos/nhrp/config", {
      refresh: refresh.toString(),
    });
  }

  /** Post one batch (none when empty); a rejected commit throws an `ApiError`. */
  async batchConfigure(operations: NhrpBatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/nhrp/batch", { operations });
    if (!result.success) {
      const error: ApiError = { message: result.error || "" };
      throw error;
    }
    return result;
  }

  /** Create (`original` null) or edit a tunnel. */
  async saveTunnel(
    original: NhrpTunnel | null,
    draft: NhrpTunnelDraft,
    capabilities: NhrpCapabilities,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(nhrpTunnelOps(original, draft, capabilities));
  }

  /** The last tunnel goes with `delete protocols nhrp`. */
  async deleteTunnel(config: NhrpConfig, name: string): Promise<VyOSResponse> {
    return this.batchConfigure(nhrpDeleteTunnelOps(config, name));
  }

  /** `delete protocols nhrp`. */
  async removeNhrp(): Promise<VyOSResponse> {
    return this.batchConfigure(nhrpRemoveOps());
  }

  async saveMap(
    tunnel: string,
    original: NhrpMapEntry | null,
    draft: NhrpMapDraft,
    capabilities: NhrpCapabilities,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(nhrpMapOps(tunnel, original, draft, capabilities));
  }

  /** The last map of a tunnel goes with the `map` node. */
  async deleteMap(tunnel: NhrpTunnel, tunnelIp: string): Promise<VyOSResponse> {
    return this.batchConfigure(nhrpDeleteMapOps(tunnel, tunnelIp));
  }

  async saveNhs(
    tunnel: string,
    original: NhrpNhsEntry | null,
    draft: NhrpNhsDraft,
    capabilities: NhrpCapabilities,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(nhrpNhsOps(tunnel, original, draft, capabilities));
  }

  /** The last NHS of a tunnel goes with the `nhs` node. */
  async deleteNhs(tunnel: NhrpTunnel, tunnelIp: string): Promise<VyOSResponse> {
    return this.batchConfigure(nhrpDeleteNhsOps(tunnel, tunnelIp));
  }

  async saveDynamicMap(
    tunnel: string,
    original: NhrpDynamicMap | null,
    draft: NhrpDynamicMapDraft,
    capabilities: NhrpCapabilities,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(nhrpDynamicMapOps(tunnel, original, draft, capabilities));
  }

  async deleteDynamicMap(tunnel: string, network: string): Promise<VyOSResponse> {
    return this.batchConfigure(nhrpDeleteDynamicMapOps(tunnel, network));
  }

  async saveShortcutTarget(
    tunnel: string,
    original: NhrpShortcutTarget | null,
    draft: NhrpShortcutTargetDraft,
    capabilities: NhrpCapabilities,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(nhrpShortcutTargetOps(tunnel, original, draft, capabilities));
  }

  async deleteShortcutTarget(tunnel: string, target: string): Promise<VyOSResponse> {
    return this.batchConfigure(nhrpDeleteShortcutTargetOps(tunnel, target));
  }
}

export const nhrpService = new NhrpService();
