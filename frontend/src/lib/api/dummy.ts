import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import type { NumberRange } from "@/lib/validators/number-range";
import { dummyCreateOps, dummyDeleteOps, dummyUpdateOps, type DummyForm } from "./dummy-save-ops";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

export interface DummyInterface {
  name: string;
  type: string;
  addresses: string[];
  description: string | null;
  vrf: string | null;
  mtu: string | null;
  disable: boolean;
  ip_disable_forwarding: boolean;
  ip_source_validation: string | null;
  ipv6_disable_forwarding: boolean;
  ipv6_address_eui64: string[];
  ipv6_address_no_default_link_local: boolean;
  /** True when the `mirror` node exists, even with no leaf under it. */
  mirror_configured: boolean;
  mirror_ingress: string | null;
  mirror_egress: string | null;
  redirect: string | null;
  mac: string | null;
  netns: string | null;
}

export interface DummyConfigResponse {
  interfaces: DummyInterface[];
  total: number;
  by_type: Record<string, number>;
  by_vrf: Record<string, number>;
  /** Configured `netns name` entries, the values `netns` may take. */
  netns_names: string[];
}

/** The numeric leaves whose bounds the capabilities serve. */
export type DummyRangeKey = "mtu";

export type DummyRanges = Record<DummyRangeKey, NumberRange>;

export interface DummyCapabilities {
  version: string;
  features: Record<string, { supported: boolean; description: string }>;
  /** Fixed values of a leaf. */
  values: { source_validation: string[] };
  ranges: DummyRanges;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

export interface DummyBatchOperation {
  op: string;
  value?: string;
}

const NO_CHANGES: VyOSResponse = { success: true };

// ============================================================================
// API Service
// ============================================================================

class DummyService {
  async getCapabilities(): Promise<DummyCapabilities> {
    return apiClient.get<DummyCapabilities>("/vyos/dummy/capabilities");
  }

  async getConfig(refresh: boolean = false): Promise<DummyConfigResponse> {
    return apiClient.get<DummyConfigResponse>("/vyos/dummy/config", {
      refresh: refresh.toString(),
    });
  }

  /**
   * Commit one batch; a rejected commit throws its error as an ApiError. An
   * empty op list has nothing to send, so no POST is made. The page reloads
   * the config after every save.
   */
  async batchConfigure(
    interfaceName: string,
    operations: DummyBatchOperation[]
  ): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/dummy/batch", {
      interface: interfaceName,
      operations,
    });
    return throwIfFailed(result);
  }

  /** Create an interface from the form in one batch. */
  async createInterface(form: DummyForm, caps: DummyCapabilities | null): Promise<VyOSResponse> {
    return this.batchConfigure(form.name.trim(), dummyCreateOps(form, caps));
  }

  /** Edit an interface: only the leaves the form changed are sent. */
  async updateInterface(
    original: DummyInterface,
    form: DummyForm,
    caps: DummyCapabilities | null
  ): Promise<VyOSResponse> {
    return this.batchConfigure(original.name, dummyUpdateOps(original, form, caps));
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, dummyDeleteOps());
  }
}

export const dummyService = new DummyService();
