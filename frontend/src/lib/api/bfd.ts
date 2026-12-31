import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import type { NumberRange } from "@/lib/validators/number-range";
import {
  bfdDeleteOps,
  bfdPeerOps,
  bfdProfileOps,
  type BfdPeerFields,
  type BfdProfileFields,
} from "./bfd-save-ops";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

export interface BfdInterval {
  echo_interval: number | null;
  multiplier: number | null;
  receive: number | null;
  transmit: number | null;
}

export interface BfdSource {
  address: string | null;
  interface: string | null;
}

export interface BfdPeer {
  address: string;
  echo_mode: boolean;
  interval: BfdInterval;
  minimum_ttl: number | null;
  multihop: boolean;
  passive: boolean;
  profile: string | null;
  shutdown: boolean;
  source: BfdSource;
  vrf: string | null;
}

export interface BfdProfile {
  name: string;
  echo_mode: boolean;
  interval: BfdInterval;
  minimum_ttl: number | null;
  passive: boolean;
  shutdown: boolean;
}

export interface BfdConfig {
  peers: BfdPeer[];
  profiles: BfdProfile[];
}

export interface BfdPeerStatus {
  peer: string;
  peer_type: string | null;        // "configured" | "dynamic"
  status: string | null;           // "up" | "down"
  multihop: boolean;
  passive: boolean;
  local_address: string | null;
  vrf: string | null;
  interface: string | null;
  uptime: string | null;
  downtime: string | null;
  diagnostic: string | null;
  remote_diagnostic: string | null;
  minimum_ttl: number | null;
  detect_multiplier: number | null;
  receive_interval: number | null;
  transmit_interval: number | null;
  echo_receive_interval: number | null;
}

export interface BfdStatusResponse {
  peers: BfdPeerStatus[];
}

/** The numeric leaves whose bounds the capabilities serve. */
export type BfdRangeKey = "transmit" | "receive" | "echo_interval" | "multiplier" | "minimum_ttl";

export type BfdRanges = Record<BfdRangeKey, NumberRange>;

export interface BfdCapabilities {
  version: string;
  features: {
    peers: { supported: boolean; description: string };
    profiles: { supported: boolean; description: string };
    echo_mode: { supported: boolean; description: string };
    multihop: { supported: boolean; description: string };
    vrf: { supported: boolean; description: string };
  };
  ranges: BfdRanges;
  instance_name?: string;
  instance_id?: string;
}

export interface BfdBatchOperation {
  op: string;
  value?: string;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

const NO_CHANGES: VyOSResponse = { success: true, data: null };

// ============================================================================
// API Service. Op building and save checks live in bfd-save-ops.ts; this only posts.
// ============================================================================

class BfdService {
  async getCapabilities(): Promise<BfdCapabilities> {
    return apiClient.get<BfdCapabilities>("/vyos/bfd/capabilities");
  }

  async getConfig(refresh = false): Promise<BfdConfig> {
    return apiClient.get<BfdConfig>("/vyos/bfd/config", {
      refresh: refresh.toString(),
    });
  }

  async getStatus(): Promise<BfdStatusResponse> {
    return apiClient.get<BfdStatusResponse>("/vyos/bfd/status");
  }

  /** POST one batch. An unchanged form sends nothing; a rejected commit throws the device error. */
  async batchConfigure(operations: BfdBatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/bfd/batch", { operations });
    return throwIfFailed(result);
  }

  async createPeer(fields: BfdPeerFields): Promise<VyOSResponse> {
    return this.batchConfigure(bfdPeerOps(null, fields));
  }

  async updatePeer(original: BfdPeer, fields: BfdPeerFields): Promise<VyOSResponse> {
    return this.batchConfigure(bfdPeerOps(original, fields));
  }

  async deletePeer(address: string): Promise<VyOSResponse> {
    return this.batchConfigure(bfdDeleteOps.peer(address));
  }

  async createProfile(fields: BfdProfileFields): Promise<VyOSResponse> {
    return this.batchConfigure(bfdProfileOps(null, fields));
  }

  async updateProfile(original: BfdProfile, fields: BfdProfileFields): Promise<VyOSResponse> {
    return this.batchConfigure(bfdProfileOps(original, fields));
  }

  async deleteProfile(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(bfdDeleteOps.profile(name));
  }
}

export const bfdService = new BfdService();
