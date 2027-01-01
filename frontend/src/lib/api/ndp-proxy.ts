import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import {
  interfaceDeleteGroups,
  interfaceSaveGroups,
  ndpProxyDeleteGroups,
  routeRefreshGroups,
} from "./ndp-proxy-save-ops";
import type { NumberRange } from "../validators/number-range";

export interface NdpProxyPrefix {
  prefix: string;
  disabled: boolean;
  mode: string | null;
  interface: string | null;
}

export interface NdpProxyInterface {
  name: string;
  disabled: boolean;
  enable_router_bit: boolean;
  timeout: number | null;
  ttl: number | null;
  prefixes: NdpProxyPrefix[];
}

export interface NdpProxyConfig {
  /** `service ndp-proxy` exists (a bare node left after the last interface counts). */
  configured: boolean;
  route_refresh: number | null;
  interfaces: NdpProxyInterface[];
}

interface FeatureFlag {
  supported: boolean;
  description: string;
}

/** A numeric leaf and the default the lab applies when unset. */
export interface NumericLeafFlag extends FeatureFlag {
  default: number;
}

export type NdpProxyRangeKey = "route_refresh" | "interface_timeout" | "interface_ttl";

export type NdpProxyRanges = Record<NdpProxyRangeKey, NumberRange>;

export interface NdpProxyCapabilities {
  version: string;
  values: { prefix_mode: string[] };
  ranges: NdpProxyRanges;
  features: {
    ndp_proxy: FeatureFlag;
    route_refresh: NumericLeafFlag;
    interface: FeatureFlag;
    interface_disable: FeatureFlag;
    interface_enable_router_bit: FeatureFlag;
    interface_timeout: NumericLeafFlag;
    interface_ttl: NumericLeafFlag;
    prefix: FeatureFlag;
    prefix_disable: FeatureFlag;
    prefix_mode: FeatureFlag;
    prefix_interface: FeatureFlag;
  };
}

export interface BatchOperation {
  op: string;
  value?: string | null;
}

export interface NdpProxyBatchGroup {
  interface?: string | null;
  prefix?: string | null;
  operations: BatchOperation[];
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

const NO_CHANGES: VyOSResponse = { success: true };

class NdpProxyService {
  async getCapabilities(): Promise<NdpProxyCapabilities> {
    return apiClient.get<NdpProxyCapabilities>("/vyos/ndp-proxy/capabilities");
  }

  async getConfig(refresh = false): Promise<NdpProxyConfig> {
    return apiClient.get<NdpProxyConfig>("/vyos/ndp-proxy/config", {
      refresh: refresh.toString(),
    });
  }

  /** Post one batch (none when empty); a rejected commit throws an `ApiError`. */
  async batchConfigure(groups: NdpProxyBatchGroup[]): Promise<VyOSResponse> {
    if (groups.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/ndp-proxy/batch", { groups });
    return throwIfFailed(result);
  }

  async setRouteRefresh(original: NdpProxyConfig, routeRefresh: number | null): Promise<VyOSResponse> {
    return this.batchConfigure(routeRefreshGroups(original.route_refresh, routeRefresh));
  }

  async saveInterface(
    original: NdpProxyInterface | null,
    updated: NdpProxyInterface
  ): Promise<VyOSResponse> {
    return this.batchConfigure(interfaceSaveGroups(original, updated));
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(interfaceDeleteGroups(name));
  }

  /** `delete service ndp-proxy`: every interface, the global settings, and the bare node. */
  async deleteService(): Promise<VyOSResponse> {
    return this.batchConfigure(ndpProxyDeleteGroups());
  }
}

export const ndpProxyService = new NdpProxyService();
