import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import { saltMinionDeleteOps, saltMinionOps, type SaltMinionDraft } from "./salt-minion-save-ops";
import type { NumberRange } from "@/lib/validators/number-range";

export interface SaltMinionConfig {
  /** `service salt-minion` exists (a bare node with every leaf deleted counts). */
  configured: boolean;
  hash: string | null;
  id: string | null;
  interval: number | null;
  master_key: string | null;
  masters: string[];
  source_interface: string | null;
}

export interface SaltMinionCapabilities {
  version: string;
  /** Empty where the device has no salt-minion service (1.5). */
  ranges: { interval?: NumberRange };
  features: {
    salt_minion: { supported: boolean; description: string };
    hash: { supported: boolean; description: string; values: string[]; default: string };
    id: { supported: boolean; description: string };
    interval: { supported: boolean; description: string; default: number };
    master_key: { supported: boolean; description: string };
    master: { supported: boolean; description: string; multi_value: boolean };
    source_interface: { supported: boolean; description: string };
  };
}

export interface BatchOperation {
  op: string;
  value?: string | null;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

const NO_CHANGES: VyOSResponse = { success: true };

class SaltMinionService {
  async getCapabilities(): Promise<SaltMinionCapabilities> {
    return apiClient.get<SaltMinionCapabilities>("/vyos/salt-minion/capabilities");
  }

  async getConfig(refresh = false): Promise<SaltMinionConfig> {
    return apiClient.get<SaltMinionConfig>("/vyos/salt-minion/config", {
      refresh: refresh.toString(),
    });
  }

  /** Post one batch (none when empty); a rejected commit throws an `ApiError`. */
  async batchConfigure(operations: BatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/salt-minion/batch", {
      operations,
    });
    return throwIfFailed(result);
  }

  async updateSettings(original: SaltMinionConfig, draft: SaltMinionDraft): Promise<VyOSResponse> {
    return this.batchConfigure(saltMinionOps(original, draft));
  }

  /** `delete service salt-minion`: every leaf and the node itself. */
  async deleteService(): Promise<VyOSResponse> {
    return this.batchConfigure(saltMinionDeleteOps());
  }
}

export const saltMinionService = new SaltMinionService();
