import { throwIfFailed } from "@/lib/api-error";
import { apiClient } from "./client";
import { leaf, multi } from "@/lib/save-ops";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

export interface LoopbackInterface {
  name: string;
  type: string;
  addresses: string[];
  description: string | null;
  ip_source_validation: string | null;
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

  /** Sends the ops in one commit. A refused commit throws its device error. */
  async batchConfigure(
    interfaceName: string,
    operations: LoopbackBatchOperation[]
  ): Promise<VyOSResponse> {
    const result = await apiClient.post<VyOSResponse>("/vyos/loopback/batch", {
      interface: interfaceName,
      operations,
    });
    return throwIfFailed(result);
  }

  async createInterface(config: {
    name: string;
    description?: string;
    addresses?: string[];
    ip_source_validation?: string;
    mirror_ingress?: string;
    mirror_egress?: string;
    redirect?: string;
  }): Promise<VyOSResponse> {
    const operations: LoopbackBatchOperation[] = [{ op: "set_interface" }];

    if (config.description) operations.push({ op: "set_interface_description", value: config.description });
    if (config.addresses) {
      for (const addr of config.addresses) {
        operations.push({ op: "set_interface_address", value: addr });
      }
    }
    if (config.ip_source_validation) operations.push({ op: "set_ip_source_validation", value: config.ip_source_validation });
    if (config.mirror_ingress) operations.push({ op: "set_mirror_ingress", value: config.mirror_ingress });
    if (config.mirror_egress) operations.push({ op: "set_mirror_egress", value: config.mirror_egress });
    if (config.redirect) operations.push({ op: "set_redirect", value: config.redirect });

    return this.batchConfigure(config.name, operations);
  }

  async updateInterface(
    name: string,
    current: LoopbackInterface,
    updated: {
      description?: string | null;
      addresses?: string[];
      ip_source_validation?: string | null;
      mirror_ingress?: string | null;
      mirror_egress?: string | null;
      redirect?: string | null;
    }
  ): Promise<VyOSResponse> {
    const operations: LoopbackBatchOperation[] = [];

    // A field left out of `updated` is not edited.
    const { description, addresses, ip_source_validation, mirror_ingress, mirror_egress, redirect } = updated;
    if (description !== undefined) {
      leaf(operations, "set_interface_description", "delete_interface_description", current.description, description);
    }
    if (ip_source_validation !== undefined) {
      leaf(operations, "set_ip_source_validation", "delete_ip_source_validation",
        current.ip_source_validation, ip_source_validation);
    }
    if (mirror_ingress !== undefined) {
      leaf(operations, "set_mirror_ingress", "delete_mirror_ingress", current.mirror_ingress, mirror_ingress);
    }
    if (mirror_egress !== undefined) {
      leaf(operations, "set_mirror_egress", "delete_mirror_egress", current.mirror_egress, mirror_egress);
    }
    if (redirect !== undefined) leaf(operations, "set_redirect", "delete_redirect", current.redirect, redirect);
    if (addresses !== undefined) {
      multi(operations, "set_interface_address", "delete_interface_address", current.addresses, addresses);
    }

    if (operations.length === 0) return { success: true };
    return this.batchConfigure(name, operations);
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, [{ op: "delete_interface" }]);
  }
}

export const loopbackService = new LoopbackService();
