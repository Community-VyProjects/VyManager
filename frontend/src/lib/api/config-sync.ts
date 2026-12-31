import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import { configSyncDeleteOps, configSyncOps, type ConfigSyncDraft } from "./config-sync-save-ops";
import type { NumberRange } from "@/lib/validators/number-range";

export interface ConfigSyncSecondary {
  address: string | null;
  /** "***" when a key is set; the key itself is never returned. */
  key: string | null;
  port: number | null;
  timeout: number | null;
}

export interface ConfigSyncConfig {
  /** `service config-sync` exists (a bare node with every leaf deleted counts). */
  configured: boolean;
  mode: string | null;
  secondary: ConfigSyncSecondary;
  /** Section name -> the children that narrow it; an empty list syncs all of it. */
  sections: Record<string, string[]>;
}

export type ConfigSyncRangeKey = "port" | "timeout";

export type ConfigSyncRanges = Record<ConfigSyncRangeKey, NumberRange>;

export interface ConfigSyncCapabilities {
  version: string;
  ranges: ConfigSyncRanges;
  features: {
    config_sync: { supported: boolean; description: string };
    mode: { supported: boolean; description: string; values: string[] };
    secondary: {
      supported: boolean;
      description: string;
      port: { default: number };
      timeout: { default: number };
    };
    /** Every section this device has and the children that narrow each. */
    sections: { supported: boolean; description: string; tree: Record<string, string[]> };
  };
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

export interface BatchOperation {
  op: string;
  value?: string | null;
}

const NO_CHANGES: VyOSResponse = { success: true };

class ConfigSyncService {
  async getCapabilities(): Promise<ConfigSyncCapabilities> {
    return apiClient.get<ConfigSyncCapabilities>("/vyos/config-sync/capabilities");
  }

  async getConfig(refresh = false): Promise<ConfigSyncConfig> {
    return apiClient.get<ConfigSyncConfig>("/vyos/config-sync/config", {
      refresh: refresh.toString(),
    });
  }

  /** Post one batch (none when empty); a rejected commit throws an `ApiError`. */
  async batchConfigure(operations: BatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/config-sync/batch", { operations });
    return throwIfFailed(result);
  }

  async saveConfig(original: ConfigSyncConfig, draft: ConfigSyncDraft): Promise<VyOSResponse> {
    return this.batchConfigure(configSyncOps(original, draft));
  }

  /** `delete service config-sync`: every leaf and the node itself. */
  async deleteConfigSync(): Promise<VyOSResponse> {
    return this.batchConfigure(configSyncDeleteOps());
  }
}

export const configSyncService = new ConfigSyncService();
