import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import { slaDeleteOps, slaSaveOps } from "./sla-save-ops";
import type { NumberRange } from "../validators/number-range";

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

/** A measurement server and the default port the lab uses when unset. */
export interface SLAServerFlag {
  supported: boolean;
  description: string;
  default: number;
}

export type SLARangeKey = "owamp_port" | "twamp_port";

export type SLARanges = Record<SLARangeKey, NumberRange>;

export interface SLACapabilities {
  version: string;
  ranges: SLARanges;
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
    return throwIfFailed(result);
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
