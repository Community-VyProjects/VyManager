import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import { mdnsDeleteOps, mdnsOps, type MdnsDraft } from "./mdns-save-ops";
import type { NumberRange } from "@/lib/validators/number-range";

export interface MdnsConfig {
  /** `service mdns` exists (a bare node a refused commit left behind counts). */
  configured: boolean;
  /** `service mdns repeater` exists. */
  repeater_configured: boolean;
  disable: boolean;
  vrrp_disable: boolean;
  interfaces: string[];
  allow_services: string[];
  browse_domains: string[];
  /** Unset leaves are null: the device defaults are served by capabilities. */
  cache_entries: string | null;
  ip_version: string | null;
}

export interface MdnsCapabilities {
  values: { ip_versions: string[] };
  ranges: { cache_entries: NumberRange };
  defaults: { cache_entries: string; ip_version: string };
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

class MdnsService {
  async getCapabilities(): Promise<MdnsCapabilities> {
    return apiClient.get<MdnsCapabilities>("/vyos/mdns/capabilities");
  }

  async getConfig(refresh = false): Promise<MdnsConfig> {
    return apiClient.get<MdnsConfig>("/vyos/mdns/config", {
      refresh: refresh.toString(),
    });
  }

  /** Post one batch (none when empty); a rejected commit throws an `ApiError`. */
  async batchConfigure(operations: BatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/mdns/batch", {
      operations,
    });
    return throwIfFailed(result);
  }

  async updateSettings(original: MdnsConfig, draft: MdnsDraft): Promise<VyOSResponse> {
    return this.batchConfigure(mdnsOps(original, draft));
  }

  /** `delete service mdns`: the repeater and the node itself. */
  async deleteService(): Promise<VyOSResponse> {
    return this.batchConfigure(mdnsDeleteOps());
  }
}

export const mdnsService = new MdnsService();
