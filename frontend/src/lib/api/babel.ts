import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import type { NumberRange } from "@/lib/validators/number-range";
import {
  babelDeleteOps,
  babelDistributeListGlobalsOps,
  babelDistributeListInterfaceOps,
  babelInterfaceOps,
  babelParametersOps,
  babelRedistributeOps,
  type BabelAddressFamily,
  type BabelDistributeListGlobalsDraft,
  type BabelInterfaceDraft,
  type BabelParametersDraft,
} from "./babel-save-ops";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

export interface BabelInterface {
  name: string;
  type?: string | null;
  channel?: string | null;
  hello_interval?: number | null;
  update_interval?: number | null;
  rxcost?: number | null;
  split_horizon?: string | null;
  enable_timestamps: boolean;
  max_rtt_penalty?: number | null;
  rtt_decay?: number | null;
  rtt_min?: number | null;
  rtt_max?: number | null;
}

export interface BabelParameters {
  diversity: boolean;
  diversity_factor?: number | null;
  resend_delay?: number | null;
  smoothing_half_life?: number | null;
}

export interface BabelRedistribute {
  ipv4: string[];
  ipv6: string[];
}

export interface DistributeListFilter {
  access_list_in?: string | null;
  access_list_out?: string | null;
  prefix_list_in?: string | null;
  prefix_list_out?: string | null;
}

export interface DistributeListInterfaceFilter extends DistributeListFilter {
  interface: string;
}

export interface BabelDistributeList {
  ipv4: DistributeListFilter;
  ipv6: DistributeListFilter;
  ipv4_interfaces: DistributeListInterfaceFilter[];
  ipv6_interfaces: DistributeListInterfaceFilter[];
}

export interface BabelConfig {
  /** True when a `protocols babel` node exists, even a bare one. */
  configured: boolean;
  interfaces: BabelInterface[];
  parameters: BabelParameters;
  redistribute: BabelRedistribute;
  distribute_list: BabelDistributeList;
}

/** Keys of the mapper RANGES table served in capabilities. */
export type BabelRangeKey =
  | "interval"
  | "rxcost"
  | "max_rtt_penalty"
  | "decay"
  | "rtt"
  | "smoothing_half_life"
  | "channel"
  | "access_list";

export interface BabelCapabilities {
  version: string;
  features: {
    interfaces: {
      supported: boolean;
      description: string;
      type_values: string[];
      split_horizon_values: string[];
      channel_keywords: string[];
    };
    parameters: { supported: boolean; description: string };
    redistribute: {
      supported: boolean;
      description: string;
      protocols: { ipv4: string[]; ipv6: string[] };
    };
    distribute_list: { supported: boolean; description: string };
  };
  ranges: Partial<Record<BabelRangeKey, NumberRange>>;
  instance_name?: string;
  instance_id?: string;
}

export interface BabelBatchOperation {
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
// API Service. Op building lives in babel-save-ops.ts; this only posts.
// ============================================================================

class BabelService {
  async getCapabilities(): Promise<BabelCapabilities> {
    return apiClient.get<BabelCapabilities>("/vyos/babel/capabilities");
  }

  async getConfig(refresh = false): Promise<BabelConfig> {
    return apiClient.get<BabelConfig>("/vyos/babel/config", {
      refresh: refresh.toString(),
    });
  }

  /** POST one batch. An unchanged form sends nothing; a rejected commit throws the device error. */
  async batchConfigure(operations: BabelBatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/babel/batch", { operations });
    return throwIfFailed(result);
  }

  async deleteBabel(): Promise<VyOSResponse> {
    return this.batchConfigure(babelDeleteOps.all());
  }

  async createInterface(config: BabelInterfaceDraft): Promise<VyOSResponse> {
    return this.batchConfigure(babelInterfaceOps(null, config));
  }

  async updateInterface(original: BabelInterface, updated: BabelInterfaceDraft): Promise<VyOSResponse> {
    return this.batchConfigure(babelInterfaceOps(original, updated));
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(babelDeleteOps.interface(name));
  }

  async updateParameters(original: BabelParameters, updated: BabelParametersDraft): Promise<VyOSResponse> {
    return this.batchConfigure(babelParametersOps(original, updated));
  }

  async updateRedistribute(original: BabelRedistribute, updated: BabelRedistribute): Promise<VyOSResponse> {
    return this.batchConfigure(babelRedistributeOps(original, updated));
  }

  /** IPv4 and IPv6 global filters in one commit. */
  async updateDistributeListGlobals(
    original: BabelDistributeList,
    updated: BabelDistributeListGlobalsDraft,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(babelDistributeListGlobalsOps(original, updated));
  }

  async createDistributeListInterface(
    family: BabelAddressFamily,
    entry: DistributeListInterfaceFilter,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(babelDistributeListInterfaceOps(family, null, entry));
  }

  async updateDistributeListInterface(
    family: BabelAddressFamily,
    original: DistributeListInterfaceFilter,
    updated: DistributeListInterfaceFilter,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(babelDistributeListInterfaceOps(family, original, updated));
  }

  async deleteDistributeListInterface(family: BabelAddressFamily, iface: string): Promise<VyOSResponse> {
    return this.batchConfigure(babelDeleteOps.interfaceFilter(family, iface));
  }
}

export const babelService = new BabelService();
