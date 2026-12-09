import { apiClient } from "./client";
import { buildOps, type SuricataConfig, type SuricataOp } from "./suricata-save-ops";
import type { ApiError } from "@/lib/types/api";

export interface SuricataCapabilities {
  features: {
    suricata: { supported: boolean };
    eve_log: {
      filetypes: string[];
      types: string[];
    };
  };
  instance_name?: string;
  instance_id?: string;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

const NO_CHANGES: VyOSResponse = { success: true };

class SuricataService {
  async getCapabilities(): Promise<SuricataCapabilities> {
    return apiClient.get<SuricataCapabilities>("/vyos/suricata/capabilities");
  }

  async getConfig(refresh = false): Promise<SuricataConfig> {
    return apiClient.get<SuricataConfig>("/vyos/suricata/config", {
      refresh: refresh ? "true" : "false",
    });
  }

  /** Posts the ops; a refused commit (`success: false`) throws its device error. */
  async batchConfigure(operations: SuricataOp[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/suricata/batch", { operations });
    if (!result.success) {
      const error: ApiError = { message: result.error || "" };
      throw error;
    }
    return result;
  }

  async save(original: SuricataConfig, updated: SuricataConfig): Promise<VyOSResponse> {
    return this.batchConfigure(buildOps(original, updated));
  }

  async remove(): Promise<VyOSResponse> {
    return this.batchConfigure([{ op: "delete_suricata" }]);
  }
}

export const suricataService = new SuricataService();
