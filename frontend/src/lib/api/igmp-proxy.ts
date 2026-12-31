import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import type { NumberRange } from "@/lib/validators/number-range";
import {
  igmpDeleteAllGroups,
  igmpDeleteInterfaceGroups,
  igmpInterfaceGroups,
  igmpSetupGroups,
  igmpToggleGroups,
} from "./igmp-proxy-save-ops";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

export interface IgmpProxyInterface {
  name: string;
  role: string | null;
  threshold: number | null;
  alt_subnets: string[];
  whitelists: string[];
}

export interface IgmpProxyConfig {
  /** True when a `protocols igmp-proxy` node exists, even a bare one. */
  configured: boolean;
  disabled: boolean;
  disable_quickleave: boolean;
  interfaces: IgmpProxyInterface[];
}

/** The numeric leaves whose bounds the capabilities serve. */
export type IgmpProxyRangeKey = "threshold";

export type IgmpProxyRanges = Record<IgmpProxyRangeKey, NumberRange>;

export interface IgmpProxyCapabilities {
  version: string;
  features: Record<string, { supported: boolean; description: string }>;
  values: { role: string[] };
  ranges: IgmpProxyRanges;
  instance_name?: string;
  instance_id?: string;
}

export interface IgmpProxyBatchOperation {
  op: string;
  value?: string;
}

export interface IgmpProxyBatchGroup {
  interface?: string;
  operations: IgmpProxyBatchOperation[];
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

const NO_CHANGES: VyOSResponse = { success: true, data: null };

// ============================================================================
// API Service. Op building lives in igmp-proxy-save-ops.ts; this only posts.
// ============================================================================

class IgmpProxyService {
  async getCapabilities(): Promise<IgmpProxyCapabilities> {
    return apiClient.get<IgmpProxyCapabilities>("/vyos/igmp-proxy/capabilities");
  }

  async getConfig(refresh = false): Promise<IgmpProxyConfig> {
    return apiClient.get<IgmpProxyConfig>("/vyos/igmp-proxy/config", {
      refresh: refresh.toString(),
    });
  }

  /** POST one atomic batch. An unchanged form sends nothing; a rejected commit throws the device error. */
  async batchConfigure(groups: IgmpProxyBatchGroup[]): Promise<VyOSResponse> {
    const nonEmpty = groups.filter((group) => group.operations.length > 0);
    if (nonEmpty.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/igmp-proxy/batch", { groups: nonEmpty });
    return throwIfFailed(result);
  }

  /** `disabled` is the state of the `disable` flag after the save. */
  async setDisabled(disabled: boolean): Promise<VyOSResponse> {
    return this.batchConfigure(igmpToggleGroups("disable", disabled));
  }

  /** `disabled` is the state of the `disable-quickleave` flag after the save. */
  async setDisableQuickleave(disabled: boolean): Promise<VyOSResponse> {
    return this.batchConfigure(igmpToggleGroups("quickleave", disabled));
  }

  /** Set up several interfaces in one commit (the lab needs one upstream and a downstream together). */
  async setupInterfaces(interfaces: IgmpProxyInterface[]): Promise<VyOSResponse> {
    return this.batchConfigure(igmpSetupGroups(interfaces));
  }

  async createInterface(iface: IgmpProxyInterface): Promise<VyOSResponse> {
    return this.batchConfigure(igmpInterfaceGroups(null, iface));
  }

  async updateInterface(original: IgmpProxyInterface, updated: IgmpProxyInterface): Promise<VyOSResponse> {
    return this.batchConfigure(igmpInterfaceGroups(original, updated));
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(igmpDeleteInterfaceGroups(name));
  }

  async deleteProxy(): Promise<VyOSResponse> {
    return this.batchConfigure(igmpDeleteAllGroups());
  }
}

export const igmpProxyService = new IgmpProxyService();
