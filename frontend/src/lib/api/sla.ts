import { apiClient } from "./client";
import type { ApiError } from "@/lib/types/api";
import { slaDeleteOps, slaSaveOps } from "./sla-save-ops";

export interface SLAServerConfig {
  enabled: boolean;
  port: number | null;
}

export interface SLAConfig {
  /** `service sla` exists (a bare node left after the last server counts). */
  configured: boolean;
  owamp_server: SLAServerConfig;
  twamp_server: SLAServerConfig;
}

/** The two servers the settings modal edits. */
export type SLAServers = Pick<SLAConfig, "owamp_server" | "twamp_server">;

/** A type alias (not an interface) so it passes as ICU message values. */
export type PortRange = {
  min: number;
  max: number;
};

/** A measurement server: the lab val_help port range and the default port the lab uses when unset. */
export interface SLAServerFlag {
  supported: boolean;
  description: string;
  default: number;
  range: PortRange;
}

export interface SLACapabilities {
  version: string;
  features: {
    sla: { supported: boolean; description: string };
    owamp_server: SLAServerFlag;
    twamp_server: SLAServerFlag;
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

class SLAService {
  async getCapabilities(): Promise<SLACapabilities> {
    return apiClient.get<SLACapabilities>("/vyos/sla/capabilities");
  }

  async getConfig(refresh = false): Promise<SLAConfig> {
    return apiClient.get<SLAConfig>("/vyos/sla/config", {
      refresh: refresh.toString(),
    });
  }

  /** Post one batch (none when empty); a rejected commit throws an `ApiError`. */
  async batchConfigure(operations: BatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/sla/batch", { operations });
    if (!result.success) {
      const error: ApiError = { message: result.error || "" };
      throw error;
    }
    return result;
  }

  async updateSettings(original: SLAServers, updated: SLAServers): Promise<VyOSResponse> {
    return this.batchConfigure(slaSaveOps(original, updated));
  }

  /** `delete service sla`: both servers and the bare node. */
  async deleteService(): Promise<VyOSResponse> {
    return this.batchConfigure(slaDeleteOps());
  }
}

export const slaService = new SLAService();
