import { apiClient } from "./client";
import type { ApiError } from "@/lib/types/api";
import {
  interfaceDeleteGroups,
  interfaceSaveGroups,
  routerAdvertDeleteGroups,
} from "./router-advert-save-ops";

export interface RAPrefix {
  prefix: string;
  base_interface: string | null;
  decrement_lifetime: boolean;
  deprecate_prefix: boolean;
  no_autonomous_flag: boolean;
  no_on_link_flag: boolean;
  preferred_lifetime: string | null;
  valid_lifetime: string | null;
}

export interface NAT64Prefix {
  prefix: string;
  valid_lifetime: string | null;
}

export interface RARoute {
  route: string;
  no_remove_route: boolean;
  route_preference: string | null;
  valid_lifetime: string | null;
}

export interface RouterAdvertInterface {
  name: string;
  auto_ignore: string[];
  captive_portal: string | null;
  default_lifetime: string | null;
  default_preference: string | null;
  dnssl: string[];
  hop_limit: number | null;
  interval_max: number | null;
  interval_min: number | null;
  link_mtu: number | null;
  managed_flag: boolean;
  name_server: string[];
  name_server_lifetime: number | null;
  nat64_prefixes: NAT64Prefix[];
  no_send_advert: boolean;
  no_send_interval: boolean;
  other_config_flag: boolean;
  prefixes: RAPrefix[];
  reachable_time: number | null;
  retrans_timer: number | null;
  routes: RARoute[];
  source_address: string[];
}

export interface RouterAdvertConfig {
  /** `service router-advert` exists (a bare node left after the last interface counts). */
  configured: boolean;
  interfaces: RouterAdvertInterface[];
}

/** A type alias (not an interface) so it passes as ICU message values. */
export type NumericRange = {
  min: number;
  max: number;
};

export type RouterAdvertRangeKey =
  | "default_lifetime"
  | "hop_limit"
  | "interval_max"
  | "interval_min"
  | "link_mtu"
  | "reachable_time"
  | "retrans_timer"
  | "prefix_preferred_lifetime"
  | "prefix_valid_lifetime"
  | "route_valid_lifetime"
  | "nat64prefix_valid_lifetime"
  | "name_server_lifetime";

export type RouterAdvertDefaultKey =
  | "default_preference"
  | "hop_limit"
  | "interval_max"
  | "reachable_time"
  | "retrans_timer"
  | "prefix_preferred_lifetime"
  | "prefix_valid_lifetime"
  | "route_preference"
  | "route_valid_lifetime"
  | "nat64prefix_valid_lifetime";

/** Version-only leaves this device has (true only where the mapper has the path). */
export interface RouterAdvertFeatures {
  captive_portal: boolean;
  prefix_base_interface: boolean;
}

export interface RouterAdvertCapabilities {
  version: string;
  features: RouterAdvertFeatures;
  values: {
    preferences: string[];
    lifetime_keywords: string[];
    nat64_prefix_lengths: number[];
    max_name_servers: number;
  };
  ranges: Record<RouterAdvertRangeKey, NumericRange>;
  defaults: Record<RouterAdvertDefaultKey, string>;
  instance_name?: string;
  instance_id?: string;
}

export interface BatchOperation {
  op: string;
  value?: string;
}

export interface RouterAdvertBatchGroup {
  interface?: string | null;
  prefix?: string | null;
  nat64prefix?: string | null;
  route?: string | null;
  operations: BatchOperation[];
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

const NO_CHANGES: VyOSResponse = { success: true };

class RouterAdvertService {
  async getCapabilities(): Promise<RouterAdvertCapabilities> {
    return apiClient.get<RouterAdvertCapabilities>("/vyos/router-advert/capabilities");
  }

  async getConfig(refresh = false): Promise<RouterAdvertConfig> {
    return apiClient.get<RouterAdvertConfig>("/vyos/router-advert/config", {
      refresh: refresh.toString(),
    });
  }

  /** Post one batch (none when empty); a rejected commit throws an `ApiError`. */
  async batchConfigure(groups: RouterAdvertBatchGroup[]): Promise<VyOSResponse> {
    if (groups.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/router-advert/batch", { groups });
    if (!result.success) {
      const error: ApiError = { message: result.error || "" };
      throw error;
    }
    return result;
  }

  /** Create (`original` null) or edit one interface; only changed leaves are sent. */
  async saveInterface(
    original: RouterAdvertInterface | null,
    updated: RouterAdvertInterface,
    features: RouterAdvertFeatures
  ): Promise<VyOSResponse> {
    return this.batchConfigure(interfaceSaveGroups(original, updated, features));
  }

  /** Delete one interface; the last configured one removes the whole service so no bare node is left. */
  async deleteInterface(name: string, configuredNames: readonly string[]): Promise<VyOSResponse> {
    return this.batchConfigure(interfaceDeleteGroups(name, configuredNames));
  }

  /** `delete service router-advert`: every interface and the bare node. */
  async deleteService(): Promise<VyOSResponse> {
    return this.batchConfigure(routerAdvertDeleteGroups());
  }
}

export const routerAdvertService = new RouterAdvertService();
