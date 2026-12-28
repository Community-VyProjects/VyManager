import { throwIfFailed } from "@/lib/api-error";
import { apiClient } from "./client";
import { flag, leaf } from "@/lib/save-ops";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

export interface InputInterface {
  name: string;
  type: string;
  description: string | null;
  disable: boolean | null;
  redirect: string | null;
}

export interface InputConfigResponse {
  interfaces: InputInterface[];
  total: number;
  by_type: Record<string, number>;
}

export interface InputCapabilities {
  version: string;
  features: Record<string, { supported: boolean; description: string }>;
  instance_name?: string;
  instance_id?: string;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

export interface InputBatchOperation {
  op: string;
  value?: string;
}

// ============================================================================
// API Service
// ============================================================================

class InputService {
  async getCapabilities(): Promise<InputCapabilities> {
    return apiClient.get<InputCapabilities>("/vyos/input/capabilities");
  }

  async getConfig(refresh: boolean = false): Promise<InputConfigResponse> {
    return apiClient.get<InputConfigResponse>("/vyos/input/config", {
      refresh: refresh.toString(),
    });
  }

  /** Sends the ops in one commit. A refused commit throws its device error. */
  async batchConfigure(
    interfaceName: string,
    operations: InputBatchOperation[]
  ): Promise<VyOSResponse> {
    const result = await apiClient.post<VyOSResponse>("/vyos/input/batch", {
      interface: interfaceName,
      operations,
    });
    return throwIfFailed(result);
  }

  async createInterface(config: {
    name: string;
    description?: string;
    redirect?: string;
    disabled?: boolean;
  }): Promise<VyOSResponse> {
    const operations: InputBatchOperation[] = [{ op: "set_interface" }];

    if (config.description) operations.push({ op: "set_interface_description", value: config.description });
    if (config.redirect) operations.push({ op: "set_redirect", value: config.redirect });
    if (config.disabled) operations.push({ op: "set_interface_disable" });

    return this.batchConfigure(config.name, operations);
  }

  async updateInterface(
    name: string,
    current: InputInterface,
    updated: {
      description?: string | null;
      redirect?: string | null;
      disabled?: boolean | null;
    }
  ): Promise<VyOSResponse> {
    const operations: InputBatchOperation[] = [];

    // A field left out of `updated` is not edited.
    const { description, redirect } = updated;
    if (description !== undefined) {
      leaf(operations, "set_interface_description", "delete_interface_description", current.description, description);
    }
    if (redirect !== undefined) leaf(operations, "set_redirect", "delete_redirect", current.redirect, redirect);
    if (updated.disabled !== undefined) {
      flag(operations, "set_interface_disable", "delete_interface_disable", current.disable, updated.disabled);
    }

    if (operations.length === 0) return { success: true };
    return this.batchConfigure(name, operations);
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, [{ op: "delete_interface" }]);
  }
}

export const inputService = new InputService();
