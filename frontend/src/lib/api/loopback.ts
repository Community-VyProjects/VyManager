import { throwIfFailed } from "@/lib/api-error";
import { apiClient } from "./client";
import {
  LOOPBACK_NAME,
  loopbackCreateOps,
  loopbackDeleteOps,
  loopbackUpdateOps,
  type LoopbackForm,
} from "./loopback-save-ops";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

export interface LoopbackInterface {
  name: string;
  type: string;
  addresses: string[];
  description: string | null;
  ip_source_validation: string | null;
  /** True when the `mirror` node exists, even with no leaf under it. */
  mirror_configured: boolean;
  mirror_ingress: string | null;
  mirror_egress: string | null;
  redirect: string | null;
}

export interface LoopbackConfigResponse {
  interfaces: LoopbackInterface[];
  total: number;
}

export interface LoopbackCapabilities {
  version: string;
  features: Record<string, { supported: boolean; description: string }>;
  /** Fixed values of a leaf. */
  values: { source_validation: string[] };
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

export interface LoopbackBatchOperation {
  op: string;
  value?: string;
}

const NO_CHANGES: VyOSResponse = { success: true };

// ============================================================================
// API Service
// ============================================================================

class LoopbackService {
  async getCapabilities(): Promise<LoopbackCapabilities> {
    return apiClient.get<LoopbackCapabilities>("/vyos/loopback/capabilities");
  }

  async getConfig(refresh: boolean = false): Promise<LoopbackConfigResponse> {
    return apiClient.get<LoopbackConfigResponse>("/vyos/loopback/config", {
      refresh: refresh.toString(),
    });
  }

  /**
   * Commit one batch; a refused commit throws its device error. An empty op
   * list has nothing to send, so no POST is made. The page reloads the config
   * after every save.
   */
  async batchConfigure(
    interfaceName: string,
    operations: LoopbackBatchOperation[]
  ): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/loopback/batch", {
      interface: interfaceName,
      operations,
    });
    return throwIfFailed(result);
  }

  /** Create the interface from the form in one batch. */
  async createInterface(form: LoopbackForm): Promise<VyOSResponse> {
    return this.batchConfigure(LOOPBACK_NAME, loopbackCreateOps(form));
  }

  /** Edit the interface: only the leaves the form changed are sent. */
  async updateInterface(original: LoopbackInterface, form: LoopbackForm): Promise<VyOSResponse> {
    return this.batchConfigure(original.name, loopbackUpdateOps(original, form));
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, loopbackDeleteOps());
  }
}

export const loopbackService = new LoopbackService();
